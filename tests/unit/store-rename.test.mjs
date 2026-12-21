// 改拼字：雲端與其他裝置以拼字辨認單字，必須留下舊拼字的刪除紀錄。
import {test} from 'node:test';
import assert from 'node:assert/strict';
const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const store=await import('../../js/store.js');
const {applyRemoteWords,pendingChanges,remoteVersion,toRemoteWord}=await import('../../js/sync-core.js');
const cloudOf=()=>structuredClone(store.getWords().map(toRemoteWord));
const sync=(device,docs)=>applyRemoteWords(device.words,device.tombstones,docs,device.tombRevisions);

test('改拼字後其他裝置只剩新拼字，內容與進度照舊；舊文件再下載也不會復活',()=>{
 store.addWords(['recieve','budget'],{autoGenerate:false});
 const w=store.getWords().find(x=>x.word==='recieve');
 store.updateWord(w.id,{zh:'收到',srs:{reps:2,interval:3,ease:2.5,lapses:0,due:9,last:5}});
 const before=cloudOf();
 const pushed=Object.fromEntries(before.map(d=>[d.word,remoteVersion(d)]));
 let other=sync({words:[],tombstones:{},tombRevisions:{}},before);
 store.updateWord(w.id,{word:'receive'});
 const pending=structuredClone(pendingChanges(store.getWords(),store.getTombstones(),pushed,store.getTombRevisions()));
 assert.deepEqual(pending.map(p=>[p.word,p.deleted]).sort(),[['receive',false],['recieve',true]]);
 other=sync(other,pending);
 assert.deepEqual(other.words.map(x=>x.word).sort(),['budget','receive']);
 const moved=other.words.find(x=>x.word==='receive');
 assert.equal(moved.zh,'收到');assert.equal(moved.srs.reps,2);
 const again=applyRemoteWords(store.getWords(),store.getTombstones(),before,store.getTombRevisions());
 assert.deepEqual(again.words.map(x=>x.word).sort(),['budget','receive']);
});
test('改回原本的拼字也能同步，不會被自己的刪除紀錄刪掉',()=>{
 const w=store.getWords().find(x=>x.word==='receive');
 const stale=cloudOf();
 store.updateWord(w.id,{word:'recieve'});
 assert.deepEqual(Object.keys(store.getTombstones()),['receive']);
 const pending=structuredClone(pendingChanges(store.getWords(),store.getTombstones(),{},store.getTombRevisions()));
 const other=sync(sync({words:[],tombstones:{},tombRevisions:{}},stale),pending);
 assert.deepEqual(other.words.map(x=>x.word).sort(),['budget','recieve']);
});
test('只改內容（拼字相同）不會產生刪除紀錄',()=>{
 const w=store.getWords().find(x=>x.word==='budget');
 const before=JSON.stringify(store.getTombstones());
 store.updateWord(w.id,{word:'budget',zh:'預算'});
 assert.equal(JSON.stringify(store.getTombstones()),before);
});
