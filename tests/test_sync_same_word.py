"""真實 Firebase 模擬器：兩台登入前各自加了同一個字、改拼字後，兩台結果一致且不遺失進度。"""
import json,os,time,urllib.request
from playwright.sync_api import sync_playwright
from onboarding_helpers import existing_user
from sync_helpers import sync_state
URL=os.environ.get('BASE_URL','http://127.0.0.1:8123/')
CFG="""window.__toeicFirebaseConfig={apiKey:'demo-key',authDomain:'demo-toeic.firebaseapp.com',projectId:'demo-toeic',appId:'demo-app',emulator:{auth:'http://127.0.0.1:9099',firestoreHost:'127.0.0.1',firestorePort:8090}};"""
email=f'same-word-{time.time_ns()}@test.invalid'
req=urllib.request.Request('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',data=json.dumps({'email':email,'password':'test-password','returnSecureToken':True}).encode(),headers={'Content-Type':'application/json'})
with urllib.request.urlopen(req):pass
def sync(pg):
    pg.evaluate("import('/js/sync.js').then(m=>m.syncNow())")
    end=time.time()+25
    while time.time()<end:
        s=sync_state(pg)
        if s['status']=='error':raise AssertionError(s['error'])
        if s['status']=='idle' and s['lastSyncAt']:return s
        pg.wait_for_timeout(100)
    raise AssertionError('sync timeout')
def words(pg):return pg.evaluate("import('/js/store.js').then(s=>s.getWords())")
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True);contexts=[]
    def device():
        ctx=browser.new_context(bypass_csp=True);contexts.append(ctx);existing_user(ctx);ctx.add_init_script(CFG)
        ctx.route('https://api.dictionaryapi.dev/**',lambda r:r.fulfill(status=404,body='{}'))
        pg=ctx.new_page();pg.goto(URL+'#/settings',wait_until='networkidle')
        pg.fill('#pwEmail',email);pg.fill('#pwPassword','test-password');pg.click('#pwForm button[type=submit]');pg.locator('#signOut').wait_for();sync(pg);return pg
    phone=device();laptop=device()
    # 同步前各自加入 invoice：手機複習過，電腦較晚加入、還沒複習
    phone.evaluate("""import('/js/store.js').then(s=>{s.addWords(['invoice','recieve'],{autoGenerate:false});
      s.updateWord(s.getWords().find(w=>w.word==='invoice').id,{zh:'發票',lookup:{dictAt:1,enDone:true},srs:{reps:5,interval:50,ease:2.5,lapses:0,due:900,last:100}});})""")
    laptop.evaluate("import('/js/store.js').then(s=>{for(let i=0;i<20;i++){const {added:[w]}=s.addWords(['temp'+'x'.repeat(i)],{autoGenerate:false});s.deleteWord(w.id);}s.addWords(['invoice'],{autoGenerate:false});})")
    sync(phone);sync(laptop);sync(phone)
    for pg in [phone,laptop]:
        w=next(x for x in words(pg) if x['word']=='invoice')
        assert w['srs'] and w['srs']['reps']==5 and w['zh']=='發票' and not w.get('_conflicts'),w
    # 兩台 id 不同，也不能因此每次同步都重傳
    assert sync(phone)['summary']['pushed']==0 and sync(laptop)['summary']['pushed']==0
    # 改拼字：另一台只剩新拼字；改回來也一樣
    for old,new in [('recieve','receive'),('receive','recieve')]:
        phone.evaluate("([o,n])=>import('/js/store.js').then(s=>{s.updateWord(s.getWords().find(w=>w.word===o).id,{word:n});})",[old,new])
        sync(phone);sync(laptop);sync(phone)
        for pg in [phone,laptop]:assert sorted(w['word'] for w in words(pg))==sorted(['invoice',new]),[w['word'] for w in words(pg)]
    for ctx in contexts:ctx.close()
    browser.close()
print('PASS 各自加入同一個字保留進度且不重複上傳；改拼字後兩台一致')
