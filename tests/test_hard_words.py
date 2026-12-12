from onboarding_helpers import existing_user, keep_review_order
from shots import doc_shot
"""常忘的字：從複習紀錄挑字、閱讀、針對測驗、複習後離開；不改排程。"""
import os, re, sys
from playwright.sync_api import sync_playwright, expect

URL = os.environ.get('BASE_URL', 'http://127.0.0.1:8123/')
errors = []

def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: errors.append(msg)

# approve 按過不熟 6 次以上、invoice 3 次（連續答會 3 次，今天到期）、deadline 學會又忘 2 次、其他正常
SEED = """({ extra }) => {
  const now = Date.now(), day = 864e5;
  const W = (id, zh, srs, i) => ({ id, word: id, phonetic: '', pos: 'n.', zh: 'n. ' + zh, en: 'meaning of ' + id,
    examples: [{ en: `Please check the ${id} today.`, zh: '請今天確認。' }], collocations: ['check the ' + id], forms: [], synonyms: [],
    unfamiliar: false, src: {}, lookup: { dictAt: 1, enDone: true }, llm: null, srs, createdAt: i + 1, updatedAt: 1 });
  const S = (o) => ({ reps: 1, interval: 1, ease: 2.5, lapses: 0, due: now + 5 * day, last: now - day, ...o });
  const words = [W('approve', '核准', S({ ease: 1.3, lapses: 1, reps: 0, interval: 0 }), 0), W('invoice', '發票', S({ ease: 1.9, reps: 3, interval: 4, due: now - 1000 }), 1),
    W('deadline', '期限', S({ ease: 2.1, lapses: 2 }), 2), W('budget', '預算', S({ ease: 2.1 }), 3), W('meeting', '會議', S({}), 4), W('office', '辦公室', null, 5),
    ...Array.from({ length: extra }, (_, i) => W('extra' + String.fromCharCode(97 + i), '多的' + i, S({ ease: 1.7 }), 10 + i))];
  localStorage.setItem('toeic-cards:words', JSON.stringify(words));
  localStorage.setItem('toeic-cards:settings', JSON.stringify({ newPerDay: 10, quizCount: 10 }));
  localStorage.removeItem('toeic-cards:log');
}"""

def setup(b, extra=0, mobile=False):
    ctx = b.new_context(viewport={'width': 360, 'height': 760} if mobile else {'width': 1000, 'height': 900}, has_touch=mobile, is_mobile=mobile, service_workers='block')
    existing_user(ctx); keep_review_order(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig = null; window.__spoken = []; if (window.speechSynthesis) speechSynthesis.speak = (u) => window.__spoken.push(u.text);')
    ctx.route('https://api.dictionaryapi.dev/**', lambda r: r.fulfill(status=404, body='{}'))
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.goto(URL); pg.evaluate(SEED, {'extra': extra})
    pg.reload(); pg.wait_for_load_state('networkidle')
    return ctx, pg

SRS = "async () => JSON.stringify((await import('/js/store.js')).getWords().map((w) => [w.id, w.srs]))"

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    ctx, pg = setup(b)
    pg.click('#reviewMenuToggle'); pg.click('#reviewChoices a[href="#/hard"]')
    expect(pg.locator('.hard-word')).to_have_text(['approve', 'invoice', 'deadline'])
    check('active' in pg.get_attribute('#reviewNav', 'class'), '從複習選單進入，只列常忘的字，最常忘的在前')
    labels = pg.locator('.hard-count').all_inner_texts()
    check('按過不熟 6 次以上' in labels[0] and '連續答會 3/4' in labels[1] and '學會又忘 2 次' in labels[2], f'顯示忘記次數與離開進度 {labels}')

    before = pg.evaluate(SRS)
    pg.click('.hard-toggle >> nth=0')
    check('核准' in pg.locator('.hard-detail').inner_text() and 'Please check the approve today.' in pg.locator('.hard-detail').inner_text(), '點開直接讀中英解釋與例句')
    pg.locator('[data-say]').click()
    check(pg.evaluate('window.__spoken') == ['approve'], '可以發音')
    pg.click('.hard-detail .ex-en [data-lookup-word=check]')
    expect(pg.locator('#lookupResult h3')).to_have_text('check')
    pg.press('#lookupInput', 'Escape')
    check(pg.locator('.hard-detail').count() == 1 and pg.evaluate(SRS) == before, '例句可點字查詢；閱讀不改複習排程')
    pg.evaluate("window.scrollTo(0, 0)")
    pg.screenshot(path=doc_shot('64-hard-words.png'))
    pg.click('.hard-toggle >> nth=0')
    check(pg.locator('.hard-detail').count() == 0, '再點一次收合')

    # 針對常忘的字測驗
    pg.click('#hardQuiz')
    expect(pg.locator('input[name=scope][value=hard]')).to_be_checked()
    check('常忘 3' in pg.locator('.quiz-options').inner_text(), '測驗頁自動選好「常忘 3」')
    pg.click('.mode-btn[data-mode=zh2en]')
    asked = pg.evaluate("() => document.querySelector('.quiz-progress').innerText")
    check(re.search(r'/\s*3', asked) is not None, f'只考這 3 個字（{asked!r}）')
    pg.click('#quit') if pg.locator('#quit').count() else None

    # 複習時連續第 4 次答會 → 離開
    pg.goto(URL + '#/review')
    expect(pg.locator('.card-front .headword')).to_have_text('invoice')
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(500)
    pg.goto(URL + '#/hard')
    expect(pg.locator('.hard-word')).to_have_text(['approve', 'deadline'])
    check(True, '連續答會 4 次後自動離開')
    pg.goto(URL + '#/review')
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(500)
    check('常忘的字 2' in pg.locator('.done-actions').inner_text(), '複習完成畫面提供入口')

    # 切到沒有字的單字集
    pg.evaluate("async () => { const s = await import('/js/store.js'); const id = s.createWordSet('空的').id; s.updateSettings({ activeSetId: id }); }")
    pg.goto(URL + '#/hard')
    check('目前沒有常忘的字' in pg.locator('.empty-state').inner_text(), '沒有符合的字時有說明')
    ctx.close()

    # 手機＋超過 20 個
    ctx, mp = setup(b, extra=24, mobile=True)
    mp.goto(URL + '#/hard')
    check(mp.locator('.hard-item').count() == 20, '一次先列 20 個')
    mp.tap('#hardMore')
    check(mp.locator('.hard-item').count() == 27 and mp.locator('#hardMore').count() == 0, '顯示更多列出全部 27 個')
    mp.locator('.hard-toggle').nth(0).tap()
    check(mp.evaluate('document.documentElement.scrollWidth <= innerWidth'), '手機沒有橫向捲動')
    mp.evaluate('window.scrollTo(0, 0)')
    mp.screenshot(path=doc_shot('64-hard-words-mobile.png'))
    mp.goto(URL + '#/quiz')
    check(mp.evaluate('document.documentElement.scrollWidth <= innerWidth'), '測驗頁三個範圍選項在手機不溢出')
    mp.screenshot(path=doc_shot('64-hard-words-quiz-mobile.png') if not os.environ.get('UPDATE_DOC_IMAGES') else os.path.join('tests', 'screenshots', '64-quiz-mobile.png'))
    ctx.close(); b.close()

print('\nERRORS:' if errors else '\nALL PASSED', *errors, sep='\n')
sys.exit(1 if errors else 0)
