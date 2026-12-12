from onboarding_helpers import existing_user
from shots import doc_shot
"""點字查詢時列出句子裡的片語：電腦與手機、變化形、收藏片語、離線重用。"""
import os, sys
from playwright.sync_api import sync_playwright, expect

URL = os.environ.get('BASE_URL', 'http://127.0.0.1:8123/')
errors = []

def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: errors.append(msg)

SEED = """async () => {
  const s = await import('/js/store.js');
  s.addWords(['plan'], { autoGenerate: false });
  const w = s.getWords()[0];
  s.updateWord(w.id, { pos: 'n.', zh: 'n. 計畫', en: 'what someone is in charge of doing',
    examples: [{ en: 'The team carried out the plan. Please sign up for the workshop.', zh: '團隊執行了計畫。請報名工作坊。' }],
    lookup: { dictAt: 1, enDone: true } });
  s.updateSettings({ cardMode: 'en' });
}"""

def setup(browser, mobile=False):
    ctx = browser.new_context(viewport={'width': 360, 'height': 760} if mobile else {'width': 1000, 'height': 900},
                              has_touch=mobile, is_mobile=mobile, service_workers='block')
    existing_user(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig = null; if (window.speechSynthesis) speechSynthesis.speak = () => {};')
    ctx.route('https://api.dictionaryapi.dev/**', lambda r: r.fulfill(status=404, body='{}'))
    ai = []
    ctx.route('https://generativelanguage.googleapis.com/**', lambda r: (ai.append(1), r.fulfill(status=403, body='{}')))
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.goto(URL + '#/cards'); pg.wait_for_load_state('networkidle')
    pg.evaluate(SEED)
    pg.locator('.ex-en [data-lookup-word=carried]').wait_for()
    return ctx, pg, ai

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    ctx, pg, ai = setup(b)
    chips = pg.locator('#lookupPhrases [data-phrase]')

    pg.click('.ex-en [data-lookup-word=carried]')
    expect(chips).to_have_text(['carried', 'carry out'])
    expect(pg.locator('#lookupResult h3')).to_have_text('carried')
    check(chips.nth(0).get_attribute('aria-pressed') == 'true', '點 carried：先顯示單字本身，並列出片語 carry out')
    chips.nth(1).click()
    expect(pg.locator('#lookupResult h3')).to_have_text('carry out')
    check('執行' in pg.locator('.lookup-meaning').inner_text() and chips.nth(1).get_attribute('aria-pressed') == 'true', '點片語顯示中文「執行」，按鈕標示目前項目')
    pg.screenshot(path=doc_shot('63-phrase-lookup.png'))
    chips.nth(0).click()
    expect(pg.locator('#lookupResult h3')).to_have_text('carried')
    check(True, '可以點回原本的單字')

    chips.nth(1).click()
    expect(pg.locator('#lookupResult h3')).to_have_text('carry out')
    pg.click('#lookupSave')
    expect(pg.locator('#lookupSaveStatus')).to_contain_text('已加入')
    saved = pg.evaluate("async () => (await import('/js/store.js')).getWords().map((w) => [w.word, w.zh])")
    check(any(w == 'carry out' and '執行' in zh for w, zh in saved), '片語可以收藏成字卡')

    # 手動輸入別的字：片語列收起來
    pg.fill('#lookupInput', 'invoice')
    expect(pg.locator('#lookupPhrases')).to_be_hidden()
    check(True, '改查別的字時不留著上一句的片語')
    pg.click('[aria-label="關閉查單字"]')

    # 收藏後清單可能換到新字卡，選回 plan
    pg.locator('.explore-item').filter(has_text='計畫').first.click()
    pg.click('.ex-en [data-lookup-word=sign]')
    expect(chips).to_have_text(['sign', 'sign up for'])
    chips.nth(1).click()
    expect(pg.locator('.lookup-meaning')).to_contain_text('報名')
    check(True, '字典沒收的 sign up for 由補充表提供「報名」')
    pg.press('#lookupInput', 'Escape')
    pg.click('.back-en [data-lookup-word=charge]')
    expect(chips).to_have_text(['charge', 'in charge of'])
    check(True, '英文解釋裡的片語也認得')
    pg.press('#lookupInput', 'Escape')
    pg.click('.ex-en [data-lookup-word=team]')
    expect(pg.locator('#lookupResult h3')).to_have_text('team')
    pg.wait_for_timeout(400)
    check(pg.locator('#lookupPhrases').is_hidden(), '沒有片語的字不多顯示東西')
    pg.press('#lookupInput', 'Escape')

    pg.click('#openLookup')
    check(pg.locator('#lookupPhrases').is_hidden(), '直接開查單字沒有片語列')
    pg.press('#lookupInput', 'Escape')
    check(not ai, '全程沒有使用 AI 額度')
    ctx.close()

    # 手機
    ctx, mp, _ = setup(b, True)
    mp.locator('.ex-en [data-lookup-word=out]').tap()
    chips = mp.locator('#lookupPhrases [data-phrase]')
    expect(chips).to_have_text(['out', 'carry out'])
    chips.nth(1).tap()
    expect(mp.locator('#lookupResult h3')).to_have_text('carry out')
    check(chips.nth(1).bounding_box()['height'] >= 44, '手機片語按鈕高度至少 44px')
    check(mp.evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('#lookupDialog').scrollWidth <= document.querySelector('#lookupDialog').clientWidth"), '手機沒有橫向溢出')
    mp.screenshot(path=doc_shot('63-phrase-lookup-mobile.png'))
    ctx.close()

    # 離線：查過一次後，重新整理仍能用（Service Worker 快取）；清單載入失敗時仍可查單字
    ctx = b.new_context(); existing_user(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig = null;')
    pg = ctx.new_page(); pg.goto(URL + '#/cards'); pg.wait_for_load_state('networkidle')
    pg.evaluate("() => navigator.serviceWorker.ready.then(() => true)")
    pg.reload(); pg.wait_for_load_state('networkidle')
    pg.evaluate(SEED)
    chips = pg.locator('#lookupPhrases [data-phrase]')
    pg.click('.back-en [data-lookup-word=charge]')
    expect(chips).to_have_text(['charge', 'in charge of'])
    pg.wait_for_timeout(500)
    check(pg.evaluate("caches.match('data/dict/phrases-v1.json').then((r) => !!r)"), '片語清單會存進離線快取')
    ctx.set_offline(True)
    pg.reload()
    pg.locator('.back-en [data-lookup-word=charge]').click()
    expect(chips).to_have_text(['charge', 'in charge of'])
    check(True, '離線重新整理後仍認得片語')
    ctx.close()
    b.close()

print('\nERRORS:' if errors else '\nALL PASSED', *errors, sep='\n')
sys.exit(1 if errors else 0)
