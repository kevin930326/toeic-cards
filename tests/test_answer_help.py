from onboarding_helpers import existing_user
from shots import doc_shot
"""答案畫面的說明：五種測驗、結果頁、錯題本、短文閱讀都有中文意思／翻譯與點字；作答前都沒有。"""
import json, os, sys
from playwright.sync_api import sync_playwright, expect

URL = os.environ.get('BASE_URL', 'http://127.0.0.1:8123/')
errors, prompts = [], []

def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: errors.append(msg)

# 用單字包的五個形容詞＋一個自己加的字（英文解釋沒有預先翻好）
SEED = """async () => {
  const { loadWordPack, initialPackData } = await import('/js/word-packs.js');
  const pack = await loadWordPack();
  const words = ['verbal', 'managerial', 'enthusiastic', 'deficient'].map((name, i) => ({ id: name, word: name, unfamiliar: false, llm: null, srs: null,
    createdAt: i + 1, updatedAt: 1, ...initialPackData(pack.entries.find((e) => e.word === name)) }));
  localStorage.setItem('toeic-cards:words', JSON.stringify(words));
  localStorage.setItem('toeic-cards:settings', JSON.stringify({ quizCount: 10, aiPrefetch: false }));
}"""
# 每種題型各放一題到錯題本，重做就能走過所有題型（part5 要有通過檢查的簽章）
MISTAKES = """async ({ part5 }) => {
  const { questionSignature } = await import('/js/question-policy.js');
  const bank = (await (await fetch('/data/packs/toeic-1000-forms.json')).json()).questions.find((q) => q.review !== 'pending');
  const p5 = { ...part5, policy: 2, source: 'ai', review: 'ai-checked' };
  const Q = (mode, prompt, options, extra) => ({ key: mode, chosen: 1, count: 1, at: 1, question: { mode, wordId: 'verbal', word: 'verbal', prompt, options, answerIndex: 0, extra } });
  localStorage.setItem('toeic-cards:mistakes', JSON.stringify([
    Q('zh2en', '口頭的', ['verbal', 'managerial', 'enthusiastic', 'deficient']),
    Q('en2word', 'spoken rather than written', ['verbal', 'managerial', 'enthusiastic', 'deficient']),
    Q('listen', 'verbal', ['口頭的', '管理的', '熱情的', '不足的；有缺陷的']),
    Q('part5', p5.sentence, [p5.answer, ...p5.distractors], { ...p5, qid: 'p5', signature: questionSignature(p5), optionReasons: ['符合句意的理由', '不符合句意理由', '不符合句意理由', '不符合句意理由'] }),
    Q('forms', bank.sentence, [bank.answer, ...bank.distractors], { translation: bank.translation, explanation: bank.explanation, qid: bank.id, policy: bank.policy, source: bank.source, revision: bank.revision, review: bank.review }),
  ]));
  return bank;
}"""
PART5 = {'id': 'p5', 'sentence': 'The team will _____ out the plan by Friday.', 'answer': 'carry', 'distractors': ['verbal', 'deficient', 'managerial'],
         'translation': '團隊會在星期五前執行計畫。', 'explanation': 'carry out 是執行。'}
PARA = ['Dear staff, our office will relocate to the new building next month, and every team must confirm its schedule before Friday so that the movers can plan the work without any delay or confusion.',
        'Please send the finance department an invoice for any extra boxes. The manager will approve the budget as soon as all of the forms have been received, checked and signed by the team leaders.']
READING = [{'id': 'r1', 'type': 'email', 'title': 'Office Move', 'paragraphs': PARA, 'translation': ['搬辦公室。', '請款。'], 'targets': [], 'answers': [], 'at': 1,
  'questions': [{'question': 'What is the purpose of the email?', 'options': ['To announce a move', 'To hire staff', 'To sell boxes', 'To cancel a meeting'], 'answer': 0, 'explanation': '第一段。',
                 'questionZh': '這封電子郵件的目的是什麼？', 'optionsZh': ['宣布搬遷', '招募員工', '販售箱子', '取消會議']},
                *[{'question': f'Who checks the forms {i}?', 'options': ['Team leaders', 'Movers', 'Customers', 'Visitors'], 'answer': 0, 'explanation': '第二段。'} for i in (1, 2)]]}]

def gemini(route):
    prompt = json.loads(route.request.post_data)['contents'][0]['parts'][0]['text']
    prompts.append(prompt)
    texts = json.loads(prompt.split('Texts JSON:\n')[1])
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'candidates': [{'content': {'parts': [{'text':
        json.dumps({'translations': [f'譯文{i + 1}' for i in range(len(texts))]})}]}, 'finishReason': 'STOP'}]}))

def context(b, **kw):
    ctx = b.new_context(service_workers='block', **kw)
    existing_user(ctx)
    ctx.add_init_script('window.__toeicFirebaseConfig = null; window.__spoken = []; if (window.speechSynthesis) speechSynthesis.speak = (u) => window.__spoken.push(u.text);')
    ctx.route('https://api.dictionaryapi.dev/**', lambda r: r.fulfill(status=404, body='{}'))
    ctx.route('https://generativelanguage.googleapis.com/**', gemini)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.goto(URL); pg.evaluate(SEED)
    return ctx, pg

def look(pg, target, word):
    target.click()
    expect(pg.locator('#lookupDialog')).to_have_attribute('open', '')
    ok = pg.locator('#lookupInput').input_value() == word
    pg.keyboard.press('Escape')
    expect(pg.locator('#lookupDialog[open]')).to_have_count(0)
    return ok

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    ctx, pg = context(b, viewport={'width': 900, 'height': 900})
    bank = pg.evaluate(MISTAKES, {'part5': PART5})
    pg.goto(URL + '#/quiz'); pg.reload(); pg.wait_for_selector('.mistake-entry:not(.reading-entry)')
    pg.locator('.mistake-entry:not(.reading-entry)').first.click()
    expect(pg.locator('.mistake-trans').first).to_be_visible()
    text = pg.locator('.mistake-list').inner_text()
    check('用說的，而不是用寫的' in text and '團隊會在星期五前執行計畫' in text and 'managerial（adj. 管理的）' in text and '管理的（managerial）' in text,
          '錯題本：題目有翻譯，選項有中文（聽力題有英文）')
    check(look(pg, pg.locator('.mistake-prompt [data-lookup-word=spoken]'), 'spoken'), '錯題本可以點字')

    pg.click('#redoAll')
    seen = {}
    for _ in range(5):
        mode = pg.evaluate("() => [...document.querySelector('.question').classList].find((c) => c.startsWith('q-')).slice(2)")
        check(pg.locator('.page-quiz :is(.lookup-token, .gloss, .sentence-zh)').count() == 0, f'{mode}：作答前不能點字、沒有提示')
        opts = pg.locator('.option-text').all_inner_texts()
        answer = {'listen': '口頭的', 'part5': 'carry', 'forms': bank['answer']}.get(mode, 'verbal')
        pg.locator('button.option').nth((opts.index(answer) + 1) % 4).click()
        expect(pg.locator('.option-body .gloss:not(:empty)')).to_have_count(4)
        seen[mode] = pg.locator('.option').all_inner_texts()
        check(len(pg.locator('.option .lookup-token').all()) >= 4, f'{mode}：四個選項都有說明也能點字 {[s.split(chr(10))[1:] for s in seen[mode]]}')
        if mode == 'en2word':
            expect(pg.locator('.q-trans .sentence-zh')).to_have_text('用說的，而不是用寫的')
            check(look(pg, pg.locator('.q-en [data-lookup-word=rather]'), 'rather'), 'en2word：英文解釋有翻譯，可以點字')
            pg.evaluate('window.scrollTo(0, 0)'); pg.screenshot(path=doc_shot('65-answer-help.png'))
        if mode == 'part5':
            pg.locator('.q-sentence [data-lookup-word=out]').click()
            expect(pg.locator('#lookupPhrases')).to_contain_text('carry out')
            check(True, 'part5：完整句子可點字，跨空格的片語 carry out 也認得')
            pg.keyboard.press('Escape')
        if mode == 'forms':
            check(look(pg, pg.locator('.q-sentence .blank.filled').first, bank['answer'].lower()), 'forms：填入的答案可以點')
            # 滑鼠查完字後 Enter 仍是下一題；用鍵盤移到字上時 Enter 是查字
        n = pg.locator('.quiz-progress strong').inner_text() if pg.locator('.quiz-progress').count() else ''
        if mode == 'zh2en':
            pg.locator('.option .lookup-token').first.focus(); pg.keyboard.press('Enter')
            expect(pg.locator('#lookupDialog')).to_have_attribute('open', '')
            check(pg.locator('.quiz-progress strong').inner_text() == n, '鍵盤移到字上按 Enter 是查字，不會跳下一題')
            pg.keyboard.press('Escape')
            pg.locator('#next').focus()
        if mode == 'listen':
            check(any('managerial' in s for s in seen[mode]), '聽力：中文選項補上英文單字')
            look(pg, pg.locator('.option .lookup-token').first, '')
        pg.keyboard.press('Enter')
    check(set(seen) == {'zh2en', 'en2word', 'listen', 'part5', 'forms'}, '五種題型都檢查過')
    check(pg.locator('.result-state').count() == 1, '滑鼠查完字後按 Enter 仍會到下一題／結果')
    expect(pg.locator('.result-row .gloss:not(:empty)').first).to_be_visible()
    check('verbal（adj. 口頭的）' in pg.locator('.result-list').inner_text(), '結果頁的選項也有意思')

    # 自己加的字：沒有金鑰只提示，有金鑰按一次才翻、翻過就存起來
    pg.evaluate("""() => { const list = JSON.parse(localStorage.getItem('toeic-cards:words'));
      list[0].en = 'using your own voice'; list[0].src.en = 'user'; localStorage.setItem('toeic-cards:words', JSON.stringify(list));
      localStorage.setItem('toeic-cards:mistakes', JSON.stringify([{ key: 'a', chosen: 1, count: 1, at: 1, question: { mode: 'en2word', wordId: 'verbal', word: 'verbal', prompt: 'using your own voice', options: ['verbal', 'managerial', 'enthusiastic', 'deficient'], answerIndex: 0 } }])); }""")
    def answer_one():
        pg.reload(); pg.locator('.mistake-entry:not(.reading-entry)').first.click(); pg.click('#redoAll')
        opts = pg.locator('.option-text').all_inner_texts()
        pg.locator('button.option').nth((opts.index('verbal') + 1) % 4).click()
    answer_one()
    expect(pg.locator('.q-trans')).to_contain_text('還沒有中文翻譯')
    check(pg.locator('.q-trans button').count() == 0, '沒有金鑰：說明原因，不顯示翻譯按鈕')
    pg.evaluate("localStorage.setItem('toeic-cards:gemini-key', 'fake')")
    answer_one()
    pg.locator('.q-trans button').wait_for()
    check(prompts == [], '沒按翻譯前不會用 AI')
    pg.click('.q-trans button')
    expect(pg.locator('.q-trans .sentence-zh')).to_have_text('譯文1')
    answer_one()
    expect(pg.locator('.q-trans .sentence-zh')).to_have_text('譯文1')
    check(len(prompts) == 1 and 'verbal' not in prompts[0], '翻過就存起來，不重複用額度')

    # 短文閱讀：題目答完才有翻譯與點字；舊短文一次翻完一題
    pg.evaluate("(r) => localStorage.setItem('toeic-cards:readings', JSON.stringify(r))", READING)
    pg.goto(URL + '#/reading'); pg.reload(); pg.locator('.reading-item').click()
    check(pg.locator('.reading-questions .lookup-token').count() == 0, '短文題目：作答前不能點字')
    pg.locator('[data-q="0"] [data-o="1"]').click()
    q0 = pg.locator('[data-q="0"]')
    check('這封電子郵件的目的是什麼' in q0.inner_text() and '招募員工' in q0.inner_text() and q0.locator('[data-translate-slot] button').count() == 0, '短文題目與選項顯示附帶的翻譯')
    check(look(pg, q0.locator('[data-lookup-word=purpose]'), 'purpose') and pg.locator('[data-q="1"] .lookup-token').count() == 0, '答完的那題可以點字，其他題還不行')
    pg.locator('[data-q="1"] [data-o="0"]').click()
    pg.locator('[data-q="1"] [data-translate-slot] button').click()
    expect(pg.locator('[data-q="1"] .option .sentence-zh').last).to_have_text('譯文5')
    check(len(prompts) == 2, '舊短文按一次就翻完題目和四個選項')
    ctx.close()

    # 手機與深色
    ctx, mp = context(b, viewport={'width': 360, 'height': 780}, has_touch=True, is_mobile=True, color_scheme='dark')
    mp.goto(URL + '#/quiz'); mp.reload(); mp.locator('.mode-btn[data-mode=en2word]').tap()
    mp.locator('button.option').first.tap()
    expect(mp.locator('.option-body .gloss:not(:empty)')).to_have_count(4)
    check(mp.evaluate('document.documentElement.scrollWidth <= innerWidth'), '手機沒有橫向捲動')
    mp.evaluate('window.scrollTo(0, 0)'); mp.screenshot(path=doc_shot('65-answer-help-mobile.png'))
    ctx.close(); b.close()

print('\nERRORS:' if errors else '\nALL PASSED', *errors, sep='\n')
sys.exit(1 if errors else 0)
