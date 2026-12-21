"""審查第 4～8 項：一字生成失敗不拖累整批、停用的 Part 5 題會換新題、滑卡途中更新仍計分、
字卡資料損壞可救回、離線打開後連上網路會自動重連。"""
import json,os,re,sys
from playwright.sync_api import sync_playwright
from onboarding_helpers import existing_user
from sync_helpers import sync_state
from shots import doc_shot
URL=os.environ.get('BASE_URL','http://127.0.0.1:8123/')
errors=[]
def check(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg)
    if not cond:errors.append(msg)
def card(word,i=0,**extra):
    return {'id':'id-'+word,'word':word,'phonetic':'','pos':'n.','zh':'n. 測試','en':'A test meaning.','examples':[],'collocations':[],'forms':[],'synonyms':[],
            'unfamiliar':False,'src':{},'lookup':{'dictAt':1,'enDone':True},'llm':{'status':'done','at':1},'srs':None,'createdAt':i,'updatedAt':i,**extra}
def words_of(page):return page.evaluate("import('/js/store.js').then(s=>s.getWords())")
def poll(page,fn,msg,seconds=15):
    for _ in range(seconds*10):
        if fn():return True
        page.wait_for_timeout(100)
    print('逾時：',msg);return False

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    def device(storage,config='null',**opts):
        ctx=browser.new_context(viewport={'width':1000,'height':900},service_workers='block',bypass_csp=True,**opts);existing_user(ctx)
        ctx.add_init_script(f'window.__toeicFirebaseConfig={config};')
        ctx.add_init_script("if(!sessionStorage.seeded){sessionStorage.seeded=1;for(const [k,v] of Object.entries("+json.dumps(storage)+"))localStorage.setItem('toeic-cards:'+k,v);}")
        ctx.route('https://fonts.googleapis.com/**',lambda r:r.fulfill(status=200,body=''))
        ctx.route('https://api.dictionaryapi.dev/**',lambda r:r.fulfill(status=404,body='{}'))
        page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));return ctx,page

    # ---- 4. 一個字被擋下，只有那個字失敗 ----
    names=['approve','budget','invoice','agenda','deadline','receipt','warranty','proposal','contract','itinerary','schedule','vendor']
    requests=[];mode={'all':False}
    def reply(route,obj):route.fulfill(status=200,content_type='application/json',body=json.dumps({'candidates':[{'content':{'parts':[{'text':json.dumps(obj)}]},'finishReason':'STOP'}]}))
    def gemini(route):
        if route.request.method!='POST':return route.fulfill(status=200,content_type='application/json',body='{"models":[]}')
        prompt=json.loads(route.request.post_data)['contents'][0]['parts'][0]['text']
        asked=[n for n in names if re.search(rf'\b{n}\b',prompt.split('Words')[-1])]
        requests.append(asked)
        if mode['all'] or 'invoice' in asked:
            return route.fulfill(status=200,content_type='application/json',body='{"promptFeedback":{"blockReason":"SAFETY"}}')
        reply(route,{'words':[{'word':n,'pos':'n.','zh':'生成的意思','en':'Generated.','examples':[],'collocations':[],'forms':[],'synonyms':[]} for n in asked]})
    blank=[card(n,i,zh='',en='',llm=None) for i,n in enumerate(names)]
    settings=json.dumps({'llmRpm':600,'aiPrefetch':False})
    ctx,page=device({'words':json.dumps(blank),'gemini-key':'test-key','settings':settings})
    ctx.route('https://generativelanguage.googleapis.com/**',gemini)
    page.goto(URL+'#/words',wait_until='networkidle')
    generate="import('/js/generate.js').then(async g=>{g.enqueueGenerate((await import('/js/store.js')).getWords().map(w=>w.id));})"
    finished=lambda:all((w.get('llm') or {}).get('status') in('done','failed') for w in words_of(page))
    page.evaluate(generate);poll(page,finished,'生成')
    result={w['word']:(w.get('llm') or {}).get('status') for w in words_of(page)}
    check([n for n,s in result.items() if s!='done']==['invoice'],f'只有被擋下的字失敗：{[n for n,s in result.items() if s!="done"]}')
    ctx.close()
    # 全部都失敗時不能無限拆分、把額度用完
    mode['all']=True;requests.clear()
    ctx,page=device({'words':json.dumps(blank),'gemini-key':'test-key','settings':settings})
    ctx.route('https://generativelanguage.googleapis.com/**',gemini)
    page.goto(URL+'#/words',wait_until='networkidle');page.evaluate(generate);poll(page,finished,'全部失敗')
    check(len(requests)<=20 and all(w['llm']['status']=='failed' for w in words_of(page)),f'全部失敗時請求數有上限（12 個字用了 {len(requests)} 次）')
    ctx.close()

    # ---- 5. 停用唯一的 Part 5 題目後，這個字要能再出新題 ----
    ctx,page=device({'words':json.dumps([card(n,i) for i,n in enumerate(names)])})
    page.goto(URL+'#/words',wait_until='networkidle')
    counts=page.evaluate("""async()=>{
      const s=await import('/js/store.js'),p=await import('/js/part5.js?v=part5-fast-1'),{questionSignature}=await import('/js/question-policy.js');
      const make=id=>{const q={id,sentence:`Please _____ it (${id}).`,answer:'approve',distractors:['budget','agenda','vendor'],translation:'請核准。',explanation:'說明'};
        return {...q,source:'ai',review:'ai-checked',policy:2,optionReasons:['a','b','c','d'],signature:questionSignature(q),at:1,usedAt:0};};
      const w=s.getWords()[0];s.updateWord(w.id,{part5:[make('q1')]});
      const out=[p.cachedCount(s.getWord(w.id))];
      localStorage.setItem('toeic-cards:questionReports',JSON.stringify([{id:'q1',revision:2}]));
      out.push(p.cachedCount(s.getWord(w.id)));
      s.updateWord(w.id,{part5:[make('q1'),make('q2')]});out.push(p.cachedCount(s.getWord(w.id)));return out;}""")
    check(counts==[1,0,1],f'停用的題目不算存題，其他題照常可用：{counts}')
    ctx.close()

    # ---- 6. 滑卡途中背景更新 ----
    ctx,page=device({'words':json.dumps([card(n,i) for i,n in enumerate(names[:4])])})
    page.goto(URL+'#/review',wait_until='networkidle')
    front=lambda:page.locator('.card-front .headword').inner_text().split()[0]
    graded=lambda:sorted(w['word'] for w in words_of(page) if w['srs'])
    def background(zh):   # 模擬同步或查字典：改到別張卡，觸發重畫
        page.evaluate("async z=>{const s=await import('/js/store.js');s.updateWord(s.getWords()[3].id,{zh:z});}",zh)
    done=[]
    for stage in ['按下','拖曳','飛出']:
        word=front();done.append(word)
        page.locator('#swipe').scroll_into_view_if_needed();box=page.locator('#swipe').bounding_box()
        x,y=box['x']+box['width']/2,box['y']+90
        page.mouse.move(x,y);page.mouse.down()
        if stage=='按下':background('n. 按下')
        page.mouse.move(x+80,y)
        if stage=='拖曳':background('n. 拖曳')
        page.mouse.move(x+170,y);page.mouse.up()
        if stage=='飛出':background('n. 飛出')
        page.wait_for_timeout(500)
        check(graded()==sorted(done),f'{stage}時有背景更新，這次滑卡仍計分：{graded()}')
    # 沒滑出去：放開後補上剛才延後的更新
    page.locator('#swipe').scroll_into_view_if_needed();box=page.locator('#swipe').bounding_box();x,y=box['x']+box['width']/2,box['y']+90
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+30,y);page.evaluate("async w=>{const s=await import('/js/store.js');s.updateWord(s.getWords().find(x=>x.word===w).id,{zh:'n. 延後的更新'});}",front());page.wait_for_timeout(700);page.mouse.up();page.wait_for_timeout(200)
    check('延後的更新' in page.locator('#card').text_content() and graded()==sorted(done),'放棄滑動後不計分，並補上延後的更新')
    # 飛出途中這張卡被刪除：評分不能記到下一張
    target=front();page.locator('#swipe').scroll_into_view_if_needed();box=page.locator('#swipe').bounding_box();x,y=box['x']+box['width']/2,box['y']+90
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+80,y);page.mouse.move(x+170,y);page.mouse.up()
    page.evaluate("async w=>{const s=await import('/js/store.js');s.deleteWord(s.getWords().find(x=>x.word===w).id);}",target);page.wait_for_timeout(500)
    check(graded()==sorted(done),'飛出途中卡片被刪除，不會把評分記到別張')
    ctx.close()

    # 自由翻卡共用同一套手勢：拖曳途中更新，仍然換到下一張
    ctx,page=device({'words':json.dumps([card(n,i) for i,n in enumerate(names[:4])])})
    page.goto(URL+'#/free',wait_until='networkidle')
    first=front();box=page.locator('#freeSwipe').bounding_box();x,y=box['x']+box['width']/2,box['y']+90
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-80,y);background('n. 自由翻卡');page.mouse.move(x-170,y);page.mouse.up();page.wait_for_timeout(500)
    check(front()!=first,'自由翻卡拖曳途中有背景更新，仍會換到下一張')
    ctx.close()

    # ---- 7. 字卡資料只剩半份 ----
    whole=json.dumps([card(n,i) for i,n in enumerate(names)],ensure_ascii=False);broken=whole[:-40]
    mistake=json.dumps([{'key':'k','question':{'mode':'zh2en','wordId':'id-vendor','word':'vendor','prompt':'p','options':['a','b','c','d'],'answerIndex':0},'chosen':1,'count':1,'at':1}])
    ctx,page=device({'words':broken,'mistakes':mistake})
    page.goto(URL+'#/words',wait_until='networkidle')
    notice=page.locator('#damagedNotice')
    if notice.count():
        check(len(words_of(page))==11 and '11 個字' in notice.inner_text(),'救回完整的 11 張卡並說明')
        page.screenshot(path=doc_shot('68-damaged-notice.png'))
        with page.expect_download() as dl:page.click('#downloadDamaged')
        check(open(dl.value.path(),encoding='utf8').read()==broken,'可以下載原始資料')
        page.evaluate("import('/js/store.js').then(s=>{s.addWords(['newword'],{autoGenerate:false});s.flushWords();})")
        page.reload(wait_until='networkidle')
        check(len(words_of(page))==12 and notice.is_visible() and page.evaluate("localStorage.getItem('toeic-cards:wordsDamaged')")==broken,'繼續使用並重新整理後，原始資料仍在')
        check('vendor' in page.evaluate("localStorage.getItem('toeic-cards:mistakes')"),'還沒處理完前，不清掉缺字的錯題')
        page.once('dialog',lambda d:d.accept());page.click('#discardDamaged');page.reload(wait_until='networkidle')
        check(notice.count()==0 and len(words_of(page))==12,'處理好後可以刪除原始資料，字卡不受影響')
    else:check(False,f'資料損壞時沒有提示，剩 {len(words_of(page))} 張')
    ctx.close()

    # 登入的人：缺少的字從雲端補回（之前已經同步過，平常不會再下載）
    remote="""export async function createFirebaseRemote(){const user={uid:'u1',email:'x@test.invalid',provider:'password',providers:['password']};
      return {onAuth(f){f(user);},isEmailLink:()=>false,async pullWords(u,since){window.__since=since;return {docs:since?[]:DOCS,maxSyncedAt:9e12};},async pushWords(u,d){return JSON.parse(JSON.stringify(d));},
      async syncLogLedger(u,l){return l;},async getMeta(){return null;},async setMeta(){},async syncWordSets(u,l){return l;}};}"""
    docs=[{'word':n,'updatedAt':i,'deleted':False,'data':card(n,i)} for i,n in enumerate(names)]
    state=json.dumps({'u1':{'lastPullAt':8e12,'pushed':{}}})
    ctx,page=device({'words':broken,'syncActive':'"u1"','sync':state},config="{apiKey:'x'}")
    ctx.route('**/js/firebase-remote.js',lambda r:r.fulfill(content_type='text/javascript',body=remote.replace('DOCS',json.dumps(docs))))
    page.goto(URL+'#/words',wait_until='networkidle')
    check(poll(page,lambda:len(words_of(page))==12,'雲端補回') and page.evaluate("localStorage.getItem('toeic-cards:repull')") is None,f'登入時從雲端補回缺少的字（{sync_state(page)["error"] or "沒有錯誤"}）')
    ctx.close()

    # ---- 8. 離線打開網站，之後連上網路 ----
    online={'on':False}
    sdk={'firebase-app':'export const initializeApp=()=>({});',
         'firebase-auth':"export const getAuth=()=>({});export const onAuthStateChanged=(a,cb)=>cb({uid:'u1',email:'x@test.invalid',providerData:[]});",
         'firebase-firestore':"export const getFirestore=()=>({});"}
    ctx,page=device({'words':json.dumps([card('approve')]),'syncActive':'"u1"'},config="{apiKey:'x'}")
    ctx.route('https://www.gstatic.com/firebasejs/**',lambda r:r.fulfill(content_type='text/javascript',headers={'Access-Control-Allow-Origin':'*'},body=sdk[r.request.url.split('/')[-1].split('.js')[0]]) if online['on'] else r.abort())
    ctx.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>!!window.__online});")
    page.goto(URL+'#/words',wait_until='networkidle')
    check(poll(page,lambda:sync_state(page)['status']=='offline','離線狀態') and not sync_state(page).get('user'),'離線打開時顯示離線，不當成錯誤')
    online['on']=True;page.evaluate("window.__online=true;window.dispatchEvent(new Event('online'))")
    check(poll(page,lambda:(sync_state(page).get('user') or {}).get('uid')=='u1','重新連線',8),'連上網路後自動重新連線，不用重新整理')
    ctx.close();browser.close()
if errors:print('失敗：',errors);sys.exit(1)
