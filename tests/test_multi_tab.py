"""同一個瀏覽器開兩個分頁：雙方的新增、修改、刪除、設定與分類都要保留，不能整份互蓋。"""
import json,os
from playwright.sync_api import sync_playwright
from onboarding_helpers import existing_user
URL=os.environ.get('BASE_URL','http://127.0.0.1:8123/')
def store(page,body,arg=None):
    return page.evaluate(f"async(arg)=>{{const s=await import('/js/store.js');{body}}}",arg)
def saved(page):
    return json.loads(page.evaluate("localStorage.getItem('toeic-cards:words')"))
def wait_words(page,words):
    # wait_for_function 會把 async 函式的 Promise 當成「已成立」，所以自己輪詢
    for _ in range(50):
        now=sorted(store(page,'return s.getWords().map(w=>w.word)'))
        if now==sorted(words):return
        page.wait_for_timeout(100)
    raise AssertionError(f'{now} != {sorted(words)}')
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    ctx=browser.new_context();existing_user(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig=null;')
    ctx.route('https://api.dictionaryapi.dev/**',lambda r:r.fulfill(status=404,body='{}'))
    errors=[]
    def tab():
        page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(URL+'#/words',wait_until='networkidle');return page
    a=tab();store(a,"s.addWords(['approve'],{autoGenerate:false});s.flushWords();")
    b=tab();wait_words(b,['approve'])

    # 各自新增：A 存檔後 B 畫面自動出現；同一瞬間各自存檔也不互蓋
    store(a,"s.addWords(['budget','invoice'],{autoGenerate:false});s.flushWords();")
    b.locator('.word-row',has_text='invoice').wait_for()
    a.evaluate("import('/js/store.js').then(s=>{s.addWords(['agenda'],{autoGenerate:false});})")
    b.evaluate("import('/js/store.js').then(s=>{s.addWords(['deadline'],{autoGenerate:false});})")
    everything=['approve','budget','invoice','agenda','deadline']
    wait_words(a,everything);wait_words(b,everything)
    a.wait_for_timeout(400)
    assert sorted(w['word'] for w in saved(a))==sorted(everything)

    # 同一張卡改不同欄位
    store(a,"s.updateWord(s.getWords().find(w=>w.word==='approve').id,{zh:'核准（A）'});")
    store(b,"s.updateWord(s.getWords().find(w=>w.word==='approve').id,{srs:{reps:3,interval:8,ease:2.5,lapses:0,due:9,last:5}});")
    a.wait_for_timeout(500)
    for page in [a,b]:
        w=store(page,"return s.getWords().find(w=>w.word==='approve')")
        assert w['zh']=='核准（A）' and w['srs']['reps']==3,w
    w=next(x for x in saved(a) if x['word']=='approve');assert w['zh']=='核准（A）' and w['srs']['reps']==3

    # 刪除、改拼字：另一個分頁不會把舊字加回來
    store(a,"s.deleteWord(s.getWords().find(w=>w.word==='budget').id);s.updateWord(s.getWords().find(w=>w.word==='agenda').id,{word:'agendas'});")
    store(b,"s.updateWord(s.getWords().find(w=>w.word==='invoice').id,{zh:'發票'});s.flushWords();")
    left=['approve','invoice','agendas','deadline']
    wait_words(a,left);wait_words(b,left);a.wait_for_timeout(300)
    assert sorted(w['word'] for w in saved(b))==sorted(left)

    # 設定與單字集
    store(a,"s.updateSettings({dailyGoal:33});s.createWordSet('甲');")
    store(b,"s.updateSettings({newPerDay:7});s.createWordSet('乙');")
    a.wait_for_timeout(300)
    for page in [a,b]:
        state=store(page,"return {g:s.getSettings().dailyGoal,n:s.getSettings().newPerDay,sets:s.getWordSets().map(x=>x.name).sort()}")
        assert state=={'g':33,'n':7,'sets':sorted(['甲','乙'])},state

    # 沒有修改時兩個分頁不會互相觸發而一直存檔
    for page in [a,b]:page.evaluate("()=>{window.__writes=0;const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){window.__writes++;return f.call(this,k,v);};}")
    a.wait_for_timeout(1000)
    assert [page.evaluate('window.__writes') for page in [a,b]]==[0,0]

    # 用備份「取代」時，另一個分頁重新載入，不會把被取代的字合併回來
    a.evaluate("""async()=>{const r=await import('/js/restore-data.js');const d=structuredClone(r.currentData());
      d.words=d.words.filter(w=>w.word==='approve');r.restoreBackup(d,true);}""")
    b.wait_for_timeout(500);b.wait_for_load_state('networkidle');wait_words(b,['approve']);wait_words(a,['approve'])
    assert [w['word'] for w in saved(a)]==['approve']
    assert not errors,errors
    ctx.close();browser.close()
print('PASS 兩個分頁的新增、修改、刪除、改拼字、設定、分類與備份取代都正確')
