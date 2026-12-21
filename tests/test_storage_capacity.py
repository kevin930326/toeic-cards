"""儲存空間：大量字卡自動壓縮、重新整理與多分頁不遺失、訪客資料可合併、超過原本上限仍存得下。"""
import json,os,sys
from playwright.sync_api import sync_playwright
from onboarding_helpers import existing_user
URL=os.environ.get('BASE_URL','http://127.0.0.1:8123/')
errors=[]
def check(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg)
    if not cond:errors.append(msg)
# 用內建單字包的真實內容組出「有 AI 題目」的卡片
SEED="""async([n,questions])=>{
  const packs=await Promise.all([1,2,3,4,5,6,7,8,9,10].map(i=>fetch(`/data/packs/toeic-1000/${String(i).padStart(2,'0')}.json`).then(r=>r.json())));
  const pool=packs.flatMap(p=>Array.isArray(p)?p:(p.words||Object.values(p).find(Array.isArray)));
  let seed=1;const pick=()=>pool[(seed=(seed*1103515245+12345)>>>0)%pool.length];
  const q=w=>{const a=pick(),b=pick(),c=pick();return {id:crypto.randomUUID(),sentence:a.examples[0].en+' '+b.examples[0].en,answer:w,distractors:[a.word,b.word,c.word],
    translation:a.examples[0].zh+b.examples[0].zh,explanation:c.examples[0].zh+a.en,optionReasons:[a.en,b.en,c.en,a.zh+b.zh],source:'ai',review:'ai-checked',policy:2,signature:'x',at:1,usedAt:0};};
  const s=await import('/js/store.js');
  s.replaceWords(Array.from({length:n},(_,i)=>{const p=pool[i%pool.length];const word=i<pool.length?p.word:p.word+' '+String.fromCharCode(97+Math.floor(i/pool.length));
    return {id:crypto.randomUUID(),phonetic:'',synonyms:[],...p,word,unfamiliar:false,src:{},lookup:{dictAt:1,enDone:true},llm:{status:'done',at:1},srs:{reps:3,interval:9,ease:2.5,lapses:0,due:9e12,last:1},
      createdAt:i,updatedAt:i+1,...(questions?{part5:[q(word),q(word),q(word)],formQs:[q(word),q(word)]}:{})};}));
  const saved=s.flushWords();
  return {saved,plain:JSON.stringify(s.getWords()).length,stored:(localStorage.getItem('toeic-cards:words')||'').length};}"""
READ="import('/js/store.js').then(s=>JSON.stringify(s.getWords()))"
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    ctx=browser.new_context(viewport={'width':1000,'height':900},service_workers='block',bypass_csp=True);existing_user(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig=null;')
    ctx.route('https://api.dictionaryapi.dev/**',lambda r:r.fulfill(status=404,body='{}'))
    def tab():
        pg=ctx.new_page();pg.on('pageerror',lambda e:errors.append(str(e)));pg.goto(URL+'#/settings',wait_until='networkidle');return pg
    a=tab()
    small=a.evaluate(SEED,[50,False])
    check(small['stored']==small['plain'],'少量字卡維持一般 JSON')
    big=a.evaluate(SEED,[2500,True])
    check(big['saved'] and big['plain']>5.3e6 and big['stored']<big['plain']/3,f"2,500 張有 AI 題目的卡存得下：{big['plain']/1e6:.1f} 百萬字元 → {big['stored']/1e6:.1f}")
    before=a.evaluate(READ)
    a.reload(wait_until='networkidle')
    check(a.evaluate(READ)==before,'重新整理後內容完全相同')
    usage=a.locator('#storageUsage')
    check(usage.count()==1 and 'MB' in usage.inner_text(),'設定頁顯示目前用量')
    ms=a.evaluate("""async()=>{const s=await import('/js/store.js');const t=[];for(let i=0;i<5;i++){s.updateWord(s.getWords()[i*400].id,{zh:'n. 改過'+i});const x=performance.now();s.flushWords();t.push(performance.now()-x);}return Math.round(t.sort((x,y)=>x-y)[2]);}""")
    check(ms<400,f'改一張卡的存檔時間 {ms} 毫秒')
    # 兩個分頁
    b=tab()
    a.evaluate("import('/js/store.js').then(s=>{s.addWords(['tabaword'],{autoGenerate:false});s.flushWords();})")
    b.evaluate("import('/js/store.js').then(s=>{s.addWords(['tabbword'],{autoGenerate:false});s.flushWords();})")
    a.wait_for_timeout(1500)
    both=[pg.evaluate("import('/js/store.js').then(s=>[s.getWords().length,s.hasWord('tabaword'),s.hasWord('tabbword')])") for pg in (a,b)]
    check(both==[[2502,True,True]]*2,f'兩個分頁各自新增都保留 {both}')
    # 登入時讀取訪客資料、寫入另一個帳號
    guest=a.evaluate("""async()=>{const p=await import('/js/profile-storage.js');const g=p.readProfile('');p.writeProfile('other',{words:g.words});
      const back=p.readProfile('other');return [p.hasGuestData(),g.words.length,JSON.stringify(back.words)===JSON.stringify(g.words)];}""")
    check(guest==[True,2502,True],f'訪客資料與其他帳號可讀寫壓縮格式 {guest}')
    # 只剩半份
    b.close()
    a.evaluate("()=>{const k='toeic-cards:words',t=localStorage.getItem(k);window.__half=t.slice(0,t.length/2);}")
    half=a.evaluate('window.__half')
    c2=browser.new_context(service_workers='block',bypass_csp=True);existing_user(c2);c2.add_init_script('window.__toeicFirebaseConfig=null;')
    c2.route('https://api.dictionaryapi.dev/**',lambda r:r.fulfill(status=404,body='{}'))
    pg=c2.new_page();pg.goto(URL+'manifest.webmanifest');pg.evaluate("t=>localStorage.setItem('toeic-cards:words',t)",half)
    pg.goto(URL+'#/words',wait_until='networkidle')
    left=pg.evaluate("import('/js/store.js').then(s=>s.getWords().length)")
    check(left>800 and pg.locator('#damagedNotice').is_visible(),f'壓縮資料只剩半份時救回 {left} 張並提示')
    if pg.locator('#damagedNotice').count():
        with pg.expect_download() as dl:pg.click('#downloadDamaged')
        check(open(dl.value.path(),encoding='utf8').read().startswith('[{"'),'下載的原始資料是看得懂的文字')
    c2.close();ctx.close();browser.close()
if errors:print('失敗：',errors);sys.exit(1)
