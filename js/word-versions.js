// 字卡欄位的邏輯版本。計數只依已觀察版本遞增，與裝置時鐘無關。
export const WORD_FIELDS=['phonetic','pos','zh','en','examples','collocations','forms','synonyms','unfamiliar','lookup','llm','srs','part5','formQs','autoGenerate','pack',
  ...['pos','zh','en','examples','collocations','forms','synonyms'].map(k=>'src.'+k)];
const value=(w,k)=>k.startsWith('src.') ? w.src?.[k.slice(4)] : w[k];
const put=(w,k,v)=>{if(k.startsWith('src.')) {w.src={...w.src,[k.slice(4)]:v};} else w[k]=v;};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const clockToken=c=>c ? `${c[0]}:${c[1]}` : '';
export function compareClock(a=[0,''],b=[0,'']) {return a[0]-b[0] || (String(a[1])===String(b[1])?0:String(a[1])>String(b[1])?1:-1);}
export function birthClock(w) {return w?._rev?.birth || [Number(w?.createdAt)||Number(w?.updatedAt)||0,'legacy'];}
export function fieldClock(w,k) {return w?._rev?.fields?.[k] || (w?._rev ? birthClock(w) : [Number(w?.updatedAt)||0,'legacy']);}
export function versionCeiling(w) {return Math.max(w?.updatedAt||0,birthClock(w)[0],...Object.values(w?._rev?.fields||{}).map(c=>c[0]));}
export function stampWord(w,patch,n,actor) {
  const next={...w,...patch,src:patch.src||w.src};
  const rev=structuredClone(w._rev || {birth:birthClock(w),fields:{}});
  if(patch._conflicts?.length===0 && w._conflicts?.length) rev.resolved=[...new Set([...(rev.resolved||[]),...w._conflicts.map(c=>c.key)])].sort().slice(-300);
  for(const k of WORD_FIELDS) if(!equal(value(w,k),value(next,k)) || (patch._conflicts?.length===0 && w._conflicts?.some(c=>c.field===k))) rev.fields[k]=[n,actor,clockToken(fieldClock(w,k))];
  return {...next,_rev:rev,updatedAt:n};
}
// 複習紀錄（排程與「不熟」）不請使用者手動選：兩台在同步前都複習了同一張卡時，以最後一次複習（srs.last）為準。
// 只有同時、各自改過（互不知道對方）才這樣處理；一般的先後修改（例如復原）仍照版本先後。
const REVIEW_FIELDS=['srs','unfamiliar'];
function concurrentChange(a,b,k) {
  const ca=fieldClock(a,k),cb=fieldClock(b,k);
  return compareClock(ca,cb)!==0 && !equal(value(a,k),value(b,k)) && ca[1]!=='legacy' && cb[1]!=='legacy' && ca[2]!==clockToken(cb) && cb[2]!==clockToken(ca);
}

// ---- 不同「出生」的兩張卡 ----
// _rev.after：這張卡是在哪一次刪除（或還原、改拼字）之後建立的。
// 有這個證據，而且另一張卡比那次刪除更早出生，才整張取代。
const supersedes=(newer,older)=>!!newer._rev?.after && compareClock(birthClock(older),newer._rev.after)<=0;
function afterOf(a,b) {
  const list=[a._rev?.after,b._rev?.after].filter(Boolean).sort(compareClock);
  return list.length ? {after:list.at(-1)} : {};
}

const CONTENT_FIELDS=['pos','zh','en','examples','collocations','forms','synonyms'];
const OTHER_FIELDS=['phonetic','lookup','llm','part5','formQs','autoGenerate','pack'];
const isFilled=v=>v!==undefined && v!==null && v!=='' && !(typeof v==='object' && !Object.keys(v).length);

// 兩台裝置（或兩個分頁）在同步前各自加了同一個字：
//   - 內容：使用者親自改的 > 有內容的 > 空白；一樣好時用版本較新的。兩邊都親自改過且不同，兩份都留給使用者選
//   - 複習進度與「不熟」：以最後一次複習的那張為準（同 REVIEW_FIELDS 的規則）
// 合併順序不影響結果，合併結果再和任一邊合併也不會再改變。
function mergeIndependentCards(a,b) {
  const newer=compareClock(birthClock(a),birthClock(b))>0 ? a : b;
  const birth=birthClock(newer);
  const resolved=[...new Set([...(a._rev?.resolved||[]),...(b._rev?.resolved||[])])].sort().slice(-300);
  const out={...a,createdAt:Math.min(Number(a.createdAt)||0,Number(b.createdAt)||0),
    _rev:{birth,fields:{},...afterOf(a,b),...(resolved.length?{resolved}:{})}};
  const conflicts=new Map([...(a._conflicts||[]),...(b._conflicts||[])].map(c=>[c.key,c]));

  // rank 高的勝出；同分用版本較新的（版本也相同時用內容決定，兩台結果才會一樣）
  const pick=(k,rankA,rankB)=>{
    if(rankA!==rankB) return rankA>rankB ? a : b;
    const byClock=compareClock(fieldClock(a,k),fieldClock(b,k));
    if(byClock) return byClock>0 ? a : b;
    return String(JSON.stringify(value(a,k)))>=String(JSON.stringify(value(b,k))) ? a : b;
  };
  const take=(k,winner)=>{
    const loser=winner===a ? b : a;
    const cw=fieldClock(winner,k),cl=fieldClock(loser,k);
    let clock=compareClock(cw,cl)>=0 ? cw : cl;
    // 選了較舊那張的內容時換新的版本號，之後和原本任一張合併才不會被蓋回去
    if(!equal(value(a,k),value(b,k)) && !(winner===newer && clock===cw)) clock=[clock[0]+1,cw[1],clockToken(fieldClock(newer,k))];
    put(out,k,value(winner,k));
    if(compareClock(clock,birth)!==0) out._rev.fields[k]=clock;   // 和出生版本相同就不必記，省儲存空間
  };

  for(const k of CONTENT_FIELDS) {
    const rank=w=>w.src?.[k]==='user' ? 2 : isFilled(w[k]) ? 1 : 0;
    const winner=pick(k,rank(a),rank(b));
    take(k,winner);take('src.'+k,winner);
    if(rank(a)===2 && rank(b)===2 && !equal(a[k],b[k])) {
      const pair=[a,b].map(w=>({clock:fieldClock(w,k),value:w[k]})).sort((x,y)=>compareClock(x.clock,y.clock));
      const tokens=pair.map(x=>clockToken(x.clock));
      const settled=resolved.some(r=>{const [field,...seen]=r.split('|');return field===k && tokens.some(t=>seen.includes(t));});
      const key=k+'|'+tokens.join('|');
      if(!settled) conflicts.set(key,{key,field:k,alternatives:pair});
    }
  }
  for(const k of OTHER_FIELDS) {
    const rank=w=>k==='llm' && w.llm?.status==='done' ? 2 : isFilled(w[k]) ? 1 : 0;
    take(k,pick(k,rank(a),rank(b)));
  }
  const reviewed=pick('srs',a.srs?.last||0,b.srs?.last||0);
  take('srs',reviewed);
  take('unfamiliar',a.srs || b.srs ? reviewed : pick('unfamiliar',Number(!!a.unfamiliar),Number(!!b.unfamiliar)));

  out._conflicts=[...conflicts.values()].filter(c=>!resolved.includes(c.key) && !REVIEW_FIELDS.includes(c.field)).sort((x,y)=>x.key<y.key?-1:x.key>y.key?1:0).slice(-30);
  if(!out._conflicts.length && !a._conflicts) delete out._conflicts;   // 內容沒變時不多一個空欄位，才不會被算成「有更新」
  out.updatedAt=Math.max(versionCeiling(a),versionCeiling(b),versionCeiling(out));
  return out;
}

export function mergeVersionedWords(a,b) {
  if(!a?._rev && !b?._rev) return (b.updatedAt||0)>(a.updatedAt||0) ? {...b,id:a.id} : a;
  const order=compareClock(birthClock(a),birthClock(b));
  if(order) {
    const [newer,older]=order>0 ? [a,b] : [b,a];
    // 刪後重新建立是另一代卡片，不能把舊進度重新拼回；其餘是兩邊各自加了同一個字，兩份都要保留。
    return supersedes(newer,older) ? {...newer,id:a.id} : mergeIndependentCards(a,b);
  }
  const resolved=[...new Set([...(a._rev?.resolved||[]),...(b._rev?.resolved||[])])].sort().slice(-300);
  const out={...a,_rev:{birth:birthClock(a),fields:{...a._rev?.fields},...afterOf(a,b),...(resolved.length?{resolved}: {})}};
  if(a.createdAt && b.createdAt) out.createdAt=Math.min(a.createdAt,b.createdAt);   // 兩邊各自加過的字，建立時間統一取較早的
  const conflicts=new Map([...(a._conflicts||[]),...(b._conflicts||[])].map(c=>[c.key,c]));
  for(const k of WORD_FIELDS) {
    const ca=fieldClock(a,k),cb=fieldClock(b,k),cmp=compareClock(ca,cb);
    if(cmp<0) {put(out,k,value(b,k));out._rev.fields[k]=cb;}
    if(!['lookup','llm','part5','formQs',...REVIEW_FIELDS].includes(k) && !k.startsWith('src.') && cmp && !equal(value(a,k),value(b,k)) && ca[1]!=='legacy' && cb[1]!=='legacy' && ca[2]!==clockToken(cb) && cb[2]!==clockToken(ca)) {
      const pair=[{clock:ca,value:value(a,k)},{clock:cb,value:value(b,k)}].sort((x,y)=>compareClock(x.clock,y.clock));
      const key=k+'|'+pair.map(x=>clockToken(x.clock)).join('|');
      conflicts.set(key,{key,field:k,alternatives:pair});
    }
  }
  if(concurrentChange(a,b,'srs')) {
    const ca=fieldClock(a,'srs'),cb=fieldClock(b,'srs'),la=a.srs?.last||0,lb=b.srs?.last||0;
    const winner=la!==lb ? (lb>la?b:a) : (compareClock(cb,ca)>0?b:a);
    const top=compareClock(ca,cb)>0?ca:cb;
    // 新版本號比兩邊都大，兩台各自合併也會得到一樣的結果，下次同步不會再分歧
    const clock=[top[0]+1,fieldClock(winner,'srs')[1],clockToken(top)];
    for(const k of REVIEW_FIELDS) {put(out,k,value(winner,k));out._rev.fields[k]=clock;}
  }
  out._conflicts=[...conflicts.values()].filter(c=>!resolved.includes(c.key) && !REVIEW_FIELDS.includes(c.field)).sort((x,y)=>x.key<y.key?-1:x.key>y.key?1:0).slice(-30);
  out.updatedAt=Math.max(versionCeiling(a),versionCeiling(b),versionCeiling(out));
  return out;
}
export function sanitizeVersions(raw) {
  const clock=c=>Array.isArray(c)&&Number.isSafeInteger(c[0])&&c[0]>=0&&typeof c[1]==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(c[1]) ? [c[0],c[1],String(c[2]||'').slice(0,100)] : null;
  const birth=clock(raw?.birth);if(!birth)return undefined;
  const fields={};
  for(const k of WORD_FIELDS) {const c=clock(raw.fields?.[k]);if(c)fields[k]=c;}
  const after=clock(raw.after);
  return {birth,fields,...(after?{after}:{}),...(Array.isArray(raw.resolved)?{resolved:raw.resolved.filter(x=>typeof x==='string').map(x=>x.slice(0,300)).sort().slice(-300)}:{})};
}

// ---- 同一個瀏覽器的多個分頁 ----
const versionKey=w=>w._rev ? JSON.stringify([w._rev.birth,WORD_FIELDS.map(k=>clockToken(fieldClock(w,k))),w._rev.after,w._rev.resolved||[],(w._conflicts||[]).map(c=>c.key)])
  : `legacy:${w.updatedAt||0}`;
const isDeleted=(w,time,revision)=>revision&&w._rev ? compareClock(birthClock(w),revision)<=0 : time!==undefined && (w.updatedAt||0)<=time;

// 把另一個分頁存好的字卡（stored）和這個分頁記憶體裡的（mine）合在一起。
//   tombs／revisions：共用的刪除紀錄，用來分辨「對方刪掉了」和「對方還不知道我剛加的」
// 回傳 { words, adopted, unsaved }：adopted＝這個分頁的內容變了；unsaved＝合併結果有儲存區還沒有的東西
export function mergeTabWords(stored,mine,tombs={},revisions={}) {
  const mineByWord=new Map(mine.map(w=>[w.word,w]));
  const storedWords=new Set(stored.map(w=>w.word));
  let adopted=false,unsaved=false;
  const kept=[];
  for(const theirs of stored) {
    const own=mineByWord.get(theirs.word);
    if(!own) {
      if(isDeleted(theirs,tombs[theirs.word],revisions[theirs.word])) {unsaved=true;continue;}   // 這個分頁剛刪掉
      kept.push(theirs);adopted=true;continue;
    }
    const mineKey=versionKey(own),theirKey=versionKey(theirs);
    if(mineKey===theirKey && own.id===theirs.id) {kept.push(own);continue;}
    const merged=mineKey===theirKey ? theirs : mergeVersionedWords(theirs,own);
    const mergedKey=versionKey(merged);
    if(mergedKey!==theirKey) unsaved=true;
    if(mergedKey!==mineKey || merged.id!==own.id) adopted=true;
    kept.push(mergedKey===mineKey && merged.id===own.id ? own : merged);
  }
  const added=[];
  for(const own of mine) if(!storedWords.has(own.word)) {
    if(isDeleted(own,tombs[own.word],revisions[own.word])) adopted=true;
    else {added.push(own);unsaved=true;}
  }
  return {words:[...added,...kept],adopted,unsaved};
}
