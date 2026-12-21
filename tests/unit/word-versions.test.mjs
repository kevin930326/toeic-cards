import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stampWord,mergeVersionedWords,mergeTabWords} from '../../js/word-versions.js';
import {mergeRemoteRecord,toRemoteWord,toRemoteTombstone,applyRemoteWords} from '../../js/sync-core.js';
const base={id:'w',word:'approve',zh:'原字義',en:'original',src:{zh:'dict',en:'dict'},createdAt:1,updatedAt:1,_rev:{birth:[1,'origin'],fields:{}}};
test('兩邊改不同內容欄位與進度，全部保留',()=>{
 const a=stampWord(base,{zh:'新字義',src:{...base.src,zh:'user'}},2,'a');
 const b=stampWord(base,{en:'new English',srs:{reps:1,interval:1},src:{...base.src,en:'user'}},2,'b');
 const m=mergeVersionedWords(a,b);
 assert.equal(m.zh,'新字義');assert.equal(m.en,'new English');assert.equal(m.srs.reps,1);
 assert.deepEqual(m.src,{zh:'user',en:'user'});
 assert.equal(m._conflicts.length,0);
});
test('同欄位並行修改保留兩份；合併順序一致且重複套用不累增',()=>{
 const a=stampWord(base,{zh:'甲'},2,'a'),b=stampWord(base,{zh:'乙'},2,'b');
 const m=mergeVersionedWords(a,b);
 assert.equal(m.zh,'乙');assert.equal(m._conflicts[0].alternatives.length,2);
 assert.deepEqual(mergeVersionedWords(b,a),m);
 assert.deepEqual(mergeVersionedWords(m,a),m);
});
test('觀察前版之後修改為因果更新，不是假衝突；時鐘差異不參與版本排序',()=>{
 const a=stampWord(base,{zh:'甲'},2,'a');const b=stampWord(a,{zh:'乙'},3,'b');
 assert.equal(mergeVersionedWords(a,b)._conflicts.length,0);
 assert.equal(mergeVersionedWords(a,b).zh,'乙');
});
test('刪除優先於同一代的離線修改；明確重建新一代才恢復',()=>{
 const offline=stampWord(base,{en:'late offline'},99,'a');
 const dead=toRemoteTombstone('approve',2,[2,'b','1:origin']);
 assert.equal(mergeRemoteRecord(toRemoteWord(offline),dead).deleted,true);
 const added={...base,_rev:{birth:[3,'a'],fields:{}},updatedAt:3};
 assert.equal(mergeRemoteRecord(dead,toRemoteWord(added)).deleted,false);
 const applied=applyRemoteWords([offline],{},[dead]);assert.equal(applied.words.length,0);
});
test('兩台同步前都複習同一張卡：以最後一次複習為準，不跳衝突；兩邊合併結果一樣且之後不再分歧',()=>{
 const learned=stampWord(base,{srs:{reps:1,interval:1,due:10,last:5},unfamiliar:false},2,'origin');
 const phone=stampWord(learned,{srs:{reps:0,interval:0,due:700,last:100},unfamiliar:true},3,'phone');   // 手機先按「不熟」
 const pc=stampWord(learned,{srs:{reps:2,interval:3,due:900,last:200},unfamiliar:false},3,'pc');       // 電腦較晚按「會」
 const m=mergeVersionedWords(phone,pc);
 assert.equal(m._conflicts.length,0);
 assert.equal(m.srs.last,200);assert.equal(m.srs.interval,3);assert.equal(m.unfamiliar,false);   // 不熟跟著同一次複習
 assert.deepEqual(mergeVersionedWords(pc,phone),m);
 // 各自拿到合併結果後再合併：不會再改變、不產生衝突
 assert.deepEqual(mergeVersionedWords(phone,m).srs,m.srs);
 assert.deepEqual(mergeVersionedWords(m,pc).srs,m.srs);
 assert.equal(mergeVersionedWords(pc,m)._conflicts.length,0);
});
test('看過對方版本後的復原（較舊的複習時間）照版本先後，不被「最後一次複習」蓋掉',()=>{
 const learned=stampWord(base,{srs:{reps:1,interval:1,due:10,last:5}},2,'origin');
 const rated=stampWord(learned,{srs:{reps:2,interval:3,due:900,last:200}},3,'pc');
 const undone=stampWord(rated,{srs:{reps:1,interval:1,due:10,last:5}},4,'pc');
 assert.equal(mergeVersionedWords(rated,undone).srs.last,5);
});
test('舊資料裡已存在的複習衝突不再顯示',()=>{
 const old={...base,_conflicts:[{key:'srs|1:a|1:b',field:'srs',alternatives:[{clock:[1,'a'],value:{}},{clock:[1,'b'],value:{}}]}]};
 assert.equal(mergeVersionedWords(old,base)._conflicts.length,0);
});

// ---- 兩台裝置各自加了同一個字（出生版本不同）----
const card=(birth,actor,extra={})=>({id:'id-'+actor,word:'invoice',phonetic:'',pos:'',zh:'',en:'',examples:[],collocations:[],forms:[],synonyms:[],unfamiliar:false,src:{},lookup:{},createdAt:birth,updatedAt:birth,_rev:{birth:[birth,actor],fields:{}},...extra});
const srs=(reps,last)=>({reps,interval:reps*10,ease:2.5,lapses:0,due:last+reps,last});
const strip=({id,...w})=>JSON.parse(JSON.stringify({...w,_conflicts:w._conflicts||[]}));
const both=(a,b)=>{
 const merged=mergeVersionedWords(a,b),m={...merged,_conflicts:merged._conflicts||[]};
 assert.deepEqual(strip(mergeVersionedWords(b,a)),strip(m),'合併順序不影響結果');
 for(const w of [a,b]) for(const again of [mergeVersionedWords(m,w),mergeVersionedWords(w,m)]) assert.deepEqual(strip(again),strip(m),'再合併一次不會改變');
 return m;
};
test('各自加了同一個字：複習進度保留，不會因為另一台較晚加入就變回新字',()=>{
 const phone=stampWord(card(5,'phone',{zh:'發票',src:{zh:'dict'}}),{srs:srs(5,1000)},6,'phone');
 const laptop=card(900,'laptop',{zh:'發票',src:{zh:'dict'}});
 const m=both(phone,laptop);
 assert.equal(m.srs.reps,5);assert.equal(m._conflicts.length,0);
 assert.equal(both(laptop,stampWord(card(5,'phone'),{unfamiliar:true},6,'phone')).unfamiliar,true);
});
test('各自加了同一個字：兩邊都複習過時以最後一次複習為準，「不熟」跟著同一次',()=>{
 const phone=stampWord(card(5,'phone'),{srs:srs(5,1000),unfamiliar:false},6,'phone');
 const laptop=stampWord(card(900,'laptop'),{srs:srs(0,2000),unfamiliar:true},901,'laptop');
 const m=both(phone,laptop);
 assert.equal(m.srs.last,2000);assert.equal(m.unfamiliar,true);
});
test('各自加了同一個字：有內容的勝過空白，使用者改過的勝過自動內容',()=>{
 const phone=card(5,'phone',{zh:'我的翻譯',en:'a bill',src:{zh:'user',en:'llm'},llm:{status:'done',at:1}});
 const laptop=card(900,'laptop',{zh:'字典翻譯',src:{zh:'dict'},llm:{status:'failed',at:2}});
 const m=both(phone,laptop);
 assert.equal(m.zh,'我的翻譯');assert.equal(m.src.zh,'user');assert.equal(m.en,'a bill');assert.equal(m.llm.status,'done');
 assert.equal(m._conflicts.length,0);
});
test('各自加了同一個字又都親自改過：兩份都留給使用者選，選過後不再出現',()=>{
 const phone=card(5,'phone',{zh:'甲',src:{zh:'user'}}),laptop=card(900,'laptop',{zh:'乙',src:{zh:'user'}});
 const m=both(phone,laptop);
 assert.deepEqual(m._conflicts.map(c=>c.field),['zh']);
 const chosen=stampWord(m,{zh:'甲',_conflicts:[]},m.updatedAt+1,'laptop');
 const back=mergeVersionedWords(phone,chosen);
 assert.equal(back.zh,'甲');assert.equal((back._conflicts||[]).length,0);
});
test('刪掉後重新加入（有 after 紀錄）才整張取代，不拼回舊進度；同步後紀錄仍在',()=>{
 const old=stampWord(card(5,'phone'),{srs:srs(5,1000)},6,'phone');
 const fresh=card(8,'laptop');fresh._rev.after=[7,'laptop','5:phone'];
 assert.equal(both(old,fresh).srs,undefined);
 const cloud=toRemoteWord(fresh);
 const applied=applyRemoteWords([old],{},[cloud]);
 assert.equal(applied.words[0].srs,null);assert.deepEqual(applied.words[0]._rev.after,[7,'laptop','5:phone']);
});

// ---- 同一個瀏覽器的多個分頁 ----
test('多分頁合併：雙方新增都保留，刪除不會被舊分頁加回來',()=>{
 const a={...card(1,'x'),word:'approve'},b={...card(2,'x'),word:'budget',id:'b'},c={...card(3,'y'),word:'deadline',id:'c'};
 let r=mergeTabWords([b,a],[c,a]);
 assert.deepEqual(r.words.map(w=>w.word),['deadline','budget','approve']);assert.ok(r.adopted&&r.unsaved);
 assert.equal(r.words[2],a,'沒變的字沿用同一個物件');
 r=mergeTabWords([b],[a,b],{approve:4},{approve:[4,'x','1:x']});
 assert.deepEqual(r.words.map(w=>w.word),['budget']);assert.equal(r.unsaved,false);
 r=mergeTabWords([b,a],[b,a]);assert.equal(r.adopted||r.unsaved,false);
});
test('多分頁合併：不同欄位的修改都保留，合併完再通知一次就停止',()=>{
 const base2=card(1,'x',{zh:'原'});
 const mine=stampWord(base2,{srs:srs(1,50)},2,'t1'),theirs=stampWord(base2,{zh:'新'},2,'t2');
 const r=mergeTabWords([theirs],[mine]);
 assert.equal(r.words[0].zh,'新');assert.equal(r.words[0].srs.reps,1);assert.ok(r.unsaved);
 const settled=mergeTabWords(JSON.parse(JSON.stringify(r.words)),[theirs]);
 assert.equal(settled.unsaved,false);assert.equal(settled.adopted,true);
});
test('合併沒有帶來新內容時，結果和原本的卡片完全相同（匯入預覽才會算「保留」）',()=>{
 const mine=card(900,'laptop',{zh:'發票',src:{zh:'dict'}});
 assert.deepEqual(JSON.parse(JSON.stringify(mergeVersionedWords(mine,{...card(5,'phone',{zh:'發票',src:{zh:'dict'}}),createdAt:900}))),JSON.parse(JSON.stringify(mine)));
});
