from onboarding_helpers import existing_user
from shots import doc_shot
"""今日複習的順序要隨機：連續按「不熟」不會照同樣順序循環，重新開始一輪也不會照同樣順序出現。"""
import os, sys
from playwright.sync_api import sync_playwright

URL = os.environ.get('BASE_URL', 'http://127.0.0.1:8123/')
errors = []

def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: errors.append(msg)

# 20 張同一時間到期的舊字＋5 個新字
SEED = """() => {
  const now = Date.now();
  const word = (id, createdAt, srs) => ({ id, word: id, phonetic: '', pos: 'n.', zh: 'n. ' + id + '的意思', en: 'meaning of ' + id,
    examples: [], collocations: [], forms: [], synonyms: [], unfamiliar: false, src: {}, lookup: { dictAt: 1, enDone: true },
    llm: null, srs, createdAt, updatedAt: createdAt });
  const letters = 'abcdefghijklmnopqrst'.split('');
  const words = [
    ...letters.map((c, i) => word('old' + c, i, { reps: 1, interval: 1, ease: 2.5, lapses: 0, due: now - 60000, last: now - 86400000 })),
    ...letters.slice(0, 5).map((c, i) => word('new' + c, 100 + i, null)),
  ];
  localStorage.setItem('toeic-cards:words', JSON.stringify(words));
  localStorage.removeItem('toeic-cards:log');
}"""

def head(page):
    return page.locator('.card-front .headword').inner_text()

def press(page, key):
    page.keyboard.press(key)
    page.wait_for_timeout(350)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={'width': 1000, 'height': 900}, service_workers='block')
    existing_user(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig = null; if (window.speechSynthesis) speechSynthesis.speak = () => {};')
    ctx.route('https://api.dictionaryapi.dev/**', lambda r: r.fulfill(status=404, body='{}'))
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.goto(URL)
    page.evaluate(SEED)

    # 重新開始一輪：第一張不會每次都一樣（20 張裡連續 6 次抽到同一張的機率約三百萬分之一）
    firsts = []
    for _ in range(6):
        page.goto(URL + '#/review'); page.reload(); page.wait_for_load_state('networkidle')
        firsts.append(head(page))
    check(len(set(firsts)) > 1, f'每次開始的順序不同 {firsts}')
    check(all(w.startswith('old') for w in firsts), '仍然先複習到期的舊字')
    check(page.locator('#remain').inner_text() == '25', '待複習張數不變（到期 20＋新字 5）')

    # 全部按「不熟」：至少隔 5 張才再出現，而且後面接的卡會變
    seen = []
    for _ in range(40):
        seen.append(head(page))
        press(page, 'ArrowLeft')
    gaps, last = [], {}
    for i, w in enumerate(seen):
        if w in last: gaps.append(i - last[w] - 1)
        last[w] = i
    print('出現順序', seen)
    check(gaps and min(gaps) >= 5, f'不熟的卡隔 5 張以上才再出現（間隔 {gaps}）')
    check(len(set(gaps)) > 1, '間隔張數不固定')
    followers = {}
    for a, b in zip(seen, seen[1:]): followers.setdefault(a, []).append(b)
    changed = [w for w, f in followers.items() if len(set(f)) > 1]
    check(len(changed) >= 3, f'同一張卡後面接的卡會變 {changed}')
    check(page.locator('#remain').inner_text() == '25', '按不熟的卡都留在這一輪')

    # 復原：回到上一張，佇列也還原
    before = head(page)
    press(page, 'ArrowLeft'); press(page, 'z')
    check(head(page) == before, '復原後回到原本那張')
    page.screenshot(path=doc_shot('60-random-review-order.png'))

    # 全部按「會」可以正常做完；只剩兩張時按「不熟」不會馬上又是同一張
    while int(page.locator('#remain').inner_text()) > 2: press(page, 'ArrowRight')
    a = head(page); press(page, 'ArrowLeft')
    check(head(page) != a, '剩兩張時不會馬上又出現同一張')
    press(page, 'ArrowRight'); press(page, 'ArrowRight')
    check(page.locator('.done-state').count() == 1, '可以正常完成這一輪')
    browser.close()

print('\nERRORS:' if errors else '\nALL PASSED', *errors, sep='\n')
sys.exit(1 if errors else 0)
