import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compress,decompress,packWords,packText,unpackText,PACK_FROM} from '../../js/word-codec.js';
import {readWordList} from '../../js/salvage.js';
const pack=JSON.parse(readFileSync(new URL('../../data/packs/toeic-1000/'+'01.json',import.meta.url),'utf8').toString());
const samples=Array.isArray(pack)?pack:(pack.words||Object.values(pack).find(Array.isArray));
const cards=n=>Array.from({length:n},(_,i)=>({id:`card-${i}`,...samples[i%samples.length],word:`word${i}`,srs:{reps:i%7,interval:i,last:1797859256310+i}}));
const plain=x=>JSON.stringify(x);

test('任何文字壓縮後都能完整還原',()=>{
 let seed=7;const rnd=n=>(seed=(seed*1103515245+12345)>>>0)%n;
 const cases=['','a','aaaaaaaaaaaaaaaa','ababababab','核准','核准核准核准核准，approve','\n\n\u0000\u00ff\uffff','😀😀 半個\ud83d字元',plain(cards(150))];
 for(let k=0;k<300;k++)cases.push(Array.from({length:rnd(400)},()=>String.fromCharCode([97+rnd(3),rnd(256),0x4e00+rnd(5),rnd(65536)][rnd(4)])).join(''));
 cases.push(Array.from({length:60000},()=>String.fromCharCode(0x4e00+rnd(9000))).join(''));
 for(const text of cases){
  const packed=compress(text);
  assert.ok(decompress(packed)===text,`長度 ${text.length} 還原失敗`);
  assert.ok(/^[\u0020-\u801f]*$/.test(packed),'只使用安全的字元，不含分隔用的換行');
 }
});
test('少量字卡維持一般 JSON；大量時壓縮到三分之一以下且完整還原',()=>{
 const few=cards(50);assert.equal(packWords(few),plain(few));assert.equal(packWords([]),'[]');
 const many=cards(3000),text=packWords(many);
 assert.ok(plain(many).length>PACK_FROM&&text.length<plain(many).length/3,`${plain(many).length} → ${text.length}`);
 assert.equal(unpackText(text),plain(many));
 assert.equal(unpackText(packText('長'.repeat(PACK_FROM+5))),'長'.repeat(PACK_FROM+5));
 assert.equal(unpackText(null),null);assert.equal(unpackText('[1]'),'[1]');
});
test('改一張、加一張或刪一張，只有少數段落改變',()=>{
 const base=cards(3000),before=new Set(packWords(base).split('\n'));
 const changed=list=>packWords(list).split('\n').filter(p=>!before.has(p)).length;
 assert.ok(before.size>12);
 assert.ok(changed(base.map((c,i)=>i===1500?{...c,zh:'改過'}:c))<=1);
 assert.ok(changed([{id:'new',word:'new'},...base])<=2);
 assert.ok(changed(base.filter((_,i)=>i!==1500))<=2);
});
test('壓縮資料只剩半份：斷掉之前的卡片都救回',()=>{
 const many=cards(3000),text=packWords(many);
 const r=readWordList(unpackText(text.slice(0,Math.floor(text.length/2))));
 assert.equal(r.damaged,true);
 assert.ok(r.words.length>1000,String(r.words.length));
 assert.deepEqual(r.words,many.slice(0,r.words.length));
});
