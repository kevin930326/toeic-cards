import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readWordList} from '../../js/salvage.js';
const card=(word,extra={})=>({id:'id-'+word,word,zh:'測試',...extra});
const names=r=>r.words.map(w=>w.word);

test('正常與空白的資料照常讀取，不算損壞',()=>{
 assert.deepEqual(readWordList(null),{words:[],damaged:false});
 assert.deepEqual(readWordList('[]'),{words:[],damaged:false});
 const ok=readWordList(JSON.stringify([card('approve')]));
 assert.deepEqual(names(ok),['approve']);assert.equal(ok.damaged,false);
});
test('只剩半份：斷掉那張之前的卡片都救回，含大括號與跳脫引號的內容不會誤切',()=>{
 const text=JSON.stringify([card('approve',{en:'say "yes" } {',srs:{reps:3}}),card('budget',{zh:'反斜線 \\'}),card('invoice')]);
 const r=readWordList(text.slice(0,-12));
 assert.deepEqual(names(r),['approve','budget']);assert.equal(r.damaged,true);
 assert.equal(r.words[0].en,'say "yes" } {');assert.equal(r.words[0].srs.reps,3);
});
test('中間一張壞掉：前後的卡片都保留',()=>{
 const text='['+JSON.stringify(card('approve'))+',{"id":"x","word":oops},'+JSON.stringify(card('invoice'))+']';
 assert.deepEqual(names(readWordList(text)),['approve','invoice']);
});
test('不是字卡清單、或混入不是字卡的項目：算損壞，不會讓網站當掉',()=>{
 for(const text of ['null','{}','"abc"','完全不是 JSON'])assert.deepEqual(readWordList(text),{words:[],damaged:true},text);
 const mixed=readWordList(JSON.stringify([card('approve'),null,{zh:'沒有字'}]));
 assert.deepEqual(names(mixed),['approve']);assert.equal(mixed.damaged,true);
});
