// 全站查字典：不切換頁面、不使用 Gemini，也不影響學習紀錄。
import { getWords, addWords, assignWordSet, subscribe } from './store.js';
import { normalizeWord } from './parse.js';
import { lookupLocalResult, lookupEnglish, enqueueLookup } from './dictionary.js?v=dictionary-scale-1';
import { esc, toast, zhLines } from './ui.js';
import { setOptions, bindCreateSet, addTargetSet } from './set-ui.js?v=dictionary-scale-1';
import { speak, canSpeak, speakerIcon } from './speech.js';
import { lookupSuggestions } from './dictionary-suggestions.js';
import { lookupReverse, hasChinese, normalizeChinese } from './dictionary-reverse.js';
import { aiReverseLookup } from './reverse-ai.js';
import { hasApiKey } from './llm.js';
import { focusEntryInput } from './input-focus.js';
import { sentenceTokens, phrasesAround } from './phrases.js';

export function initWordLookup() {
  const dialog = document.createElement('dialog');
  dialog.id = 'lookupDialog';
  dialog.className = 'dialog lookup-dialog';
  dialog.setAttribute('aria-labelledby', 'lookupTitle');
  dialog.innerHTML = `<div class="tool-heading"><div><p class="eyebrow">隨手查，不中斷學習</p><h2 id="lookupTitle">查單字</h2></div>
    <button class="icon-btn" type="button" data-close aria-label="關閉查單字">✕</button></div>
    <form id="lookupForm" class="lookup-form"><label class="field grow"><span class="sr-only">想查的英文單字，或用中文找英文</span>
      <input id="lookupInput" type="search" maxlength="80" placeholder="英文或中文，例如 invoice、發票" autocomplete="off" spellcheck="false" autocapitalize="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="lookupSuggestions" required></label>
      <button class="btn btn-primary" type="submit">查詢</button></form>
    <ul id="lookupSuggestions" class="lookup-suggestions" role="listbox" aria-label="候選單字" hidden></ul>
    <p id="lookupSuggestionStatus" class="hint-text" role="status" hidden></p>
    <div id="lookupPhrases" class="lookup-phrases" role="group" aria-labelledby="lookupPhrasesLabel" hidden></div>
    <div id="lookupResult" aria-live="polite"><p class="tool-empty">知道怎麼拼，卻想不起意思？<br><span>查中文、聽發音，也能順手收藏。<br>只記得中文？直接輸入「會議」找英文。</span></p></div>`;
  document.body.append(dialog);
  const result = dialog.querySelector('#lookupResult');
  const input = dialog.querySelector('#lookupInput');
  const phraseRow = dialog.querySelector('#lookupPhrases');
  let phraseSequence = 0;
  const suggestions = dialog.querySelector('#lookupSuggestions');
  const suggestionStatus = dialog.querySelector('#lookupSuggestionStatus');
  let suggestionSequence = 0;
  let suggestionTimer;
  let candidates = [];
  let activeCandidate = -1;
  let composing = false;
  let sequence = 0;
  let controller;
  let current = null;
  let viewingCard = false;
  let manual = { pos: '', zh: '', en: '' };
  let returnTrigger = null;
  // 中文候選的右側小字：詞性＋對到的中文；部分符合另外標示
  const zhLabel = (item) => item.term ? `<span class="lookup-candidate-zh">${item.pos ? `<i lang="en">${esc(item.pos)}</i> ` : ''}${esc(item.term)}${item.partial ? '<em>部分符合</em>' : ''}</span>` : '';
  const saved = (word) => getWords().find((w) => w.word === word);
  function clearSuggestions() {
    suggestionSequence++;
    clearTimeout(suggestionTimer);
    candidates = []; activeCandidate = -1;
    suggestions.hidden = true; suggestions.replaceChildren();
    suggestionStatus.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function highlightCandidate(index) {
    activeCandidate = index;
    for (const [i, option] of [...suggestions.children].entries()) option.setAttribute('aria-selected', String(i === index));
    if (index < 0) input.removeAttribute('aria-activedescendant');
    else {
      input.setAttribute('aria-activedescendant', `lookupSuggestion-${index}`);
      suggestions.children[index]?.scrollIntoView({ block: 'nearest' });
    }
  }
  function scheduleSuggestions() {
    clearSuggestions();
    const prefix = normalizeWord(input.value);
    if (!prefix || composing) return;
    const token = suggestionSequence;
    const chinese = hasChinese(prefix);
    suggestionTimer = setTimeout(async () => {
      suggestionStatus.hidden = false;
      suggestionStatus.textContent = chinese ? '用中文尋找英文單字…' : '尋找候選單字…';
      const response = chinese ? await lookupReverse(prefix, getWords())
        : await lookupSuggestions(prefix, getWords().map((word) => word.word));
      if (token !== suggestionSequence || !dialog.open || normalizeWord(input.value) !== prefix) return;
      candidates = response.words;
      suggestions.innerHTML = candidates.map((item, index) => `<li id="lookupSuggestion-${index}" role="option" tabindex="-1" aria-selected="false" data-candidate="${index}"><span class="lookup-candidate"><span lang="en">${esc(item.word)}</span>${zhLabel(item)}</span>${item.owned ? '<small>已收藏</small>' : ''}</li>`).join('');
      suggestions.hidden = !candidates.length;
      input.setAttribute('aria-expanded', String(!!candidates.length));
      suggestionStatus.textContent = response.status === 'unavailable'
        ? (chinese ? '部分中文索引尚未快取，連網後可補齊。' : '部分候選索引尚未快取，連網後可補齊；仍可直接查詢。')
        : candidates.length ? (chinese ? '點選英文單字看完整解釋，或用上下鍵選擇、Enter 查詢。' : '可點選單字，或用上下鍵選擇、Enter 查詢。')
        : response.status === 'invalid' ? ''
        : chinese ? `字典找不到符合的英文；${hasApiKey() ? '按「查詢」可以用 AI 找。' : '試試較短或常見的說法（例如「會議」）。'}` : '沒有符合的候選字，仍可直接查詢原拼字。';
      suggestionStatus.hidden = !suggestionStatus.textContent;
    }, 150);
  }
  // 從句子點進來時，列出這句裡包含該字的片語；點了就查片語，也能點回原本的字
  function clearPhrases() { phraseSequence++; phraseRow.hidden = true; phraseRow.replaceChildren(); }
  function markPhrase(word) {
    for (const button of phraseRow.querySelectorAll('[data-phrase]')) button.setAttribute('aria-pressed', String(button.dataset.phrase === word));
  }
  async function showPhrases(word, trigger) {
    clearPhrases();
    const token = phraseSequence;
    const context = sentenceTokens(trigger);   // 先讀好：等清單載入時頁面可能重畫
    const list = await phrasesAround(context, getWords().map((w) => w.word));
    if (token !== phraseSequence || !dialog.open || !list.length) return;
    phraseRow.innerHTML = `<p class="eyebrow" id="lookupPhrasesLabel">這句裡的片語</p><div class="lookup-phrase-list">${[word, ...list].map((text) =>
      `<button type="button" class="lookup-phrase" lang="en" data-phrase="${esc(text)}" aria-pressed="false">${esc(text)}</button>`).join('')}</div>`;
    phraseRow.hidden = false;
    markPhrase(normalizeWord(input.value));
  }
  phraseRow.addEventListener('click', (event) => {
    const button = event.target.closest('[data-phrase]');
    if (button) { input.value = button.dataset.phrase; query(button.dataset.phrase); }
  });
  input.addEventListener('input', (event) => {
    stop(); clearPhrases(); current = null;
    result.innerHTML = hasChinese(input.value) ? '<p class="tool-empty">點選英文單字，或按「查詢」列出全部候選。</p>'
      : '<p class="tool-empty">選擇候選單字，或輸入完整拼字後按「查詢」。</p>';
    if (!event.isComposing) scheduleSuggestions();
  });
  input.addEventListener('compositionstart', () => { composing = true; clearSuggestions(); });
  input.addEventListener('compositionend', () => { composing = false; scheduleSuggestions(); });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || composing) return;
    if (['ArrowDown', 'ArrowUp'].includes(event.key) && candidates.length) {
      event.preventDefault(); event.stopPropagation();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlightCandidate(activeCandidate < 0 ? (step > 0 ? 0 : candidates.length - 1) : (activeCandidate + step + candidates.length) % candidates.length);
    } else if (event.key === 'Enter' && activeCandidate >= 0) {
      event.preventDefault(); event.stopPropagation();
      const word = candidates[activeCandidate].word;
      input.value = word; query(word);
    }
  });
  suggestions.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') event.preventDefault();
  });
  suggestions.addEventListener('click', (event) => {
    const option = event.target.closest('[data-candidate]');
    const item = option && candidates[Number(option.dataset.candidate)];
    if (item) { input.value = item.word; input.focus({ preventScroll: true }); query(item.word); }
  });
  dialog.addEventListener('focusout', (event) => {
    if (event.target === input && event.relatedTarget && !suggestions.contains(event.relatedTarget)) clearSuggestions();
  });
  function stop() { sequence++; controller?.abort(); }
  function open(word = '', trigger = null) {
    if (document.querySelector('dialog[open]')) return;
    returnTrigger = trigger;
    clearSuggestions();
    clearPhrases();
    dialog.showModal();
    focusEntryInput(input, { select: true });
    if (word) { input.value = word; query(word); if (trigger) showPhrases(word, trigger); }
  }
  function render() {
    if (!current) return;
    const own = saved(current.word);
    const item = viewingCard && own ? own : current;
    const examples = item.examples || [];
    const lines = zhLines(item.zh);
    const meaning = lines.map((line) => `${line.pos ? `<span class="lookup-pos">${esc(line.pos)}</span>` : ''}${esc(line.text)}`).join('<br>');
    result.innerHTML = `<article class="lookup-card"><div class="lookup-word"><div><p class="eyebrow">${viewingCard && own ? '我的字卡' : own ? '已在我的單字庫' : '字典查詢'}</p>
      <h3 lang="en">${esc(item.word)}</h3>${item.phonetic ? `<p class="phonetic">${esc(item.phonetic)}</p>` : ''}</div>
      ${canSpeak() ? `<button class="icon-btn" type="button" id="lookupSpeak" aria-label="播放單字發音">${speakerIcon}</button>` : ''}</div>
      ${item.zh ? `<p class="lookup-meaning">${!lines.some((line) => line.pos) && item.pos ? `<span class="lookup-pos">${esc(item.pos)}</span>` : ''}${meaning}</p>` : `<p class="hint-text">${current.loadStatus === 'unavailable' ? '暫時沒有可用的中文字義。' : '本機字典沒有這個字的中文。'}</p>`}
      ${!viewingCard && current.lemma ? `<p class="hint-text lookup-form-note">${esc(current.word)} 是 ${esc(current.lemma)} 的${esc(current.form)}；收藏時保留 ${esc(current.word)}。</p>` : ''}
      ${item.en ? `<p class="lookup-en" lang="en">${esc(item.en)}</p>` : ''}
      ${examples.length ? `<div class="lookup-example"><p lang="en">${esc(examples[0].en)}</p><p>${esc(examples[0].zh)}</p></div>` : ''}
      <p class="hint-text">${esc(viewingCard && own ? '來自你已收藏的字卡' : current.source)}</p>
      ${!item.en ? '<button class="btn btn-ghost btn-sm" id="lookupEnglish" type="button">查英文解釋</button><p class="hint-text" id="lookupEnglishStatus" role="status"></p>' : ''}
      ${!own && !current.zh ? `<p class="hint-text">未收錄可能是變化形或拼字差異；仍可保留「${esc(current.word)}」新增字卡，不會自動改成原形。</p>
        <details class="lookup-manual"><summary>手動補上意思（選填）</summary>
          <label class="field"><span>中文意思</span><textarea id="lookupManualZh" rows="2" maxlength="300" placeholder="例如：討論（discuss 的過去式／過去分詞）">${esc(manual.zh)}</textarea></label>
          <label class="field"><span>詞性（選填）</span><input id="lookupManualPos" maxlength="60" value="${esc(manual.pos)}" placeholder="例如 v."></label>
          <label class="field"><span>英文解釋（選填）</span><textarea id="lookupManualEn" rows="2" maxlength="300">${esc(manual.en)}</textarea></label>
        </details>` : ''}
      <div class="lookup-save"><label class="field"><span>${own ? '加入其他單字集' : '收藏到單字集'}</span><select id="lookupSet">${setOptions(addTargetSet(), { create: true })}</select></label>
      <button class="btn btn-primary" id="lookupSave" type="button">${own ? '加入單字集' : '加入我的單字庫'}</button></div>
      ${own ? '<button class="btn btn-ghost" type="button" id="lookupOwn">查看我的字卡</button>' : ''}
      <p class="hint-text" id="lookupSaveStatus" role="status"></p></article>`;
    result.querySelector('#lookupSpeak')?.addEventListener('click', () => speak(current.word));
    result.querySelector('#lookupEnglish')?.addEventListener('click', () => english(current.word));
    result.querySelector('#lookupOwn')?.addEventListener('click', () => { viewingCard = true; render(); });
    for (const [id, key] of [['lookupManualZh', 'zh'], ['lookupManualPos', 'pos'], ['lookupManualEn', 'en']]) {
      result.querySelector('#' + id)?.addEventListener('input', (event) => { manual[key] = event.target.value; });
    }
    const save = result.querySelector('#lookupSave');
    const select = result.querySelector('#lookupSet');
    bindCreateSet(select);
    const refreshSave = () => { save.disabled = !!saved(current.word) && !select.value; };
    select.addEventListener('change', refreshSave);
    refreshSave();
    save.addEventListener('click', () => {
      const setId = select.value;
      try {
        let word = saved(current.word);
        if (!word) {
          const fields = Object.fromEntries(['pos', 'zh', 'en'].map((key) => [key, manual[key].trim() || current[key] || '']));
          const src = {};
          for (const key of ['pos', 'zh', 'en']) if (fields[key]) src[key] = manual[key].trim() ? 'user' : key === 'en' ? 'freedict' : 'dict';
          const initialData = new Map([[current.word, { phonetic: current.phonetic || '', ...fields,
            src,
            // 還沒查到英文解釋時不標成「已查過」，收藏後在背景補查（之前會讓英文版卡片一直空白）
            lookup: { dictAt: Date.now(), enDone: !!fields.en } }]]);
          word = addWords([current.word], { autoGenerate: false, initialData }).added[0];
          if (!fields.en) enqueueLookup([word.id]);
          viewingCard = true;
        }
        if (setId) assignWordSet([word.id], setId);
        render();
        result.querySelector('#lookupSaveStatus').textContent = setId ? '已收藏到指定單字集，原有進度保留。' : '已加入我的單字庫。';
        if (!word.zh && !word.en) result.querySelector('#lookupSaveStatus').textContent += ' 尚無解釋，可在單字庫的編輯模式手動補上，或設定 Gemini 金鑰後使用 AI 內容工具。';
        toast('已收藏單字');
      } catch (err) { result.querySelector('#lookupSaveStatus').textContent = err.message; }
    });
  }
  async function english(word) {
    const token = sequence;
    const status = result.querySelector('#lookupEnglishStatus');
    const button = result.querySelector('#lookupEnglish');
    if (button) button.disabled = true;
    if (status) status.textContent = '正在查英文解釋…';
    controller?.abort(); controller = new AbortController();
    const requestController = controller;
    const timeout = setTimeout(() => requestController.abort(), 8000);
    const response = await lookupEnglish(word, current?.pos || '', { signal: requestController.signal });
    clearTimeout(timeout);
    if (token !== sequence || !dialog.open) return;
    if (response.status === 'ok') {
      current = { ...current, en: response.en, phonetic: current.phonetic || response.phonetic, source: `${current.source} · 英文：Free Dictionary` };
      viewingCard = false;
      render();
    } else {
      if (status) status.textContent = response.status === 'notfound' ? '找不到英文解釋，請確認拼字；也可保留原拼字新增字卡。' : '目前無法連線查英文，仍可新增字卡或手動補意思。';
      if (button) button.disabled = false;
    }
  }
  // 輸入中文按「查詢」：列出可能的英文字，點選後再查完整解釋；字典沒有完整符合時提供 AI 備援
  const reverseList = (words) => `<ul class="lookup-reverse-list">${words.map((item) => `<li><button type="button" class="lookup-reverse-item" data-pick="${esc(item.word)}"><span lang="en">${esc(item.word)}</span>${zhLabel(item)}${item.owned ? '<small>已收藏</small>' : item.ai ? '<small>AI</small>' : ''}</button></li>`).join('')}</ul>`;
  async function reverseQuery(value) {
    clearSuggestions();
    stop();
    const token = sequence;
    current = null;
    const text = normalizeChinese(value);
    result.innerHTML = '<p class="tool-empty" role="status">用中文尋找英文單字…</p>';
    const response = await lookupReverse(text, getWords());
    if (token !== sequence || !dialog.open) return;
    const shown = response.query || text;
    const full = response.words.filter((item) => !item.partial);
    const converted = shown !== text ? `<p class="hint-text">已把簡體「${esc(text)}」轉成「${esc(shown)}」查詢。</p>` : '';
    const ai = hasApiKey()
      ? `<div class="lookup-ai"><button type="button" class="btn btn-ghost btn-sm" id="lookupAi">${full.length ? '都不是想找的？用 AI 找英文' : '用 AI 找英文'}</button>
         <p class="hint-text" id="lookupAiStatus" role="status">會把「${esc(shown)}」送到 Google Gemini（用你的金鑰，算 1 次請求）。</p></div>`
      : !full.length ? '<p class="hint-text">在設定填入 Gemini 金鑰後，字典查不到的說法可以改用 AI 找。</p>' : '';
    if (!response.words.length) {
      result.innerHTML = `<div class="lookup-reverse"><p class="tool-empty" role="status">${response.status === 'unavailable' ? '目前無法載入中文索引，請連網後重試。' : `字典找不到「${esc(shown)}」對應的英文。<br><span>試試較短或常見的說法，例如「開會」改成「會議」。</span>`}</p>${converted}${ai}</div>`;
    } else {
      result.innerHTML = `<div class="lookup-reverse"><p class="eyebrow">${full.length ? `「${esc(shown)}」可能是` : `字典沒有完整的「${esc(shown)}」，以下是部分符合`}</p>
        ${reverseList(response.words)}${converted}
        <p class="hint-text">中文對應來自 ECDICT 字典、多益單字包與常用說法補充表，點選單字看完整解釋與發音。</p>${ai}</div>`;
    }
    result.querySelector('#lookupAi')?.addEventListener('click', () => aiQuery(shown));
  }
  async function aiQuery(text) {
    const token = sequence;
    const button = result.querySelector('#lookupAi');
    const status = result.querySelector('#lookupAiStatus');
    if (button) button.disabled = true;
    if (status) status.textContent = 'AI 正在找英文…';
    controller?.abort(); controller = new AbortController();
    try {
      const words = await aiReverseLookup(text, { signal: controller.signal });
      if (token !== sequence || !dialog.open) return;
      const own = new Set(getWords().map((word) => word.word));
      const box = result.querySelector('.lookup-ai');
      if (!words.length) { if (status) status.textContent = 'AI 也找不到合適的英文，換個說法試試。'; return; }
      box.innerHTML = `<p class="eyebrow">AI 建議</p>${reverseList(words.map((item) => ({ ...item, owned: own.has(item.word.toLowerCase()) })))}
        <p class="hint-text">AI 的建議可能有誤；點選後會用字典顯示中文，請對照確認再收藏。</p>`;
    } catch (err) {
      if (token !== sequence || !dialog.open || err.name === 'AbortError') return;
      if (status) status.textContent = `AI 查詢失敗：${err.message}`;
      if (button) button.disabled = false;
    }
  }
  result.addEventListener('click', (event) => {
    const pick = event.target.closest('[data-pick]');
    if (pick) { input.value = pick.dataset.pick; query(pick.dataset.pick); }
  });
  async function query(value) {
    if (hasChinese(value)) return reverseQuery(value);
    clearSuggestions();
    stop();
    const token = sequence;
    const word = normalizeWord(value);
    markPhrase(word);
    current = null; viewingCard = false; manual = { pos: '', zh: '', en: '' };
    if (!/^[a-zà-öø-ÿ]+(?:[-' ][a-zà-öø-ÿ]+)*$/i.test(word) || word.length > 80) {
      result.innerHTML = '<p class="set-error" role="alert">請輸入一個英文單字或片語。</p>'; return;
    }
    const own = saved(word);
    result.innerHTML = '<p class="tool-empty" role="status">正在查詢…</p>';
    const response = await lookupLocalResult(word);
    const local = response.entry;
    if (token !== sequence || !dialog.open) return;
    current = { word, ...(local || {}), loadStatus: response.status, source: local ? '中文：ECDICT 字典（常用＋擴充，按需載入）'
      : response.status === 'unavailable' ? '目前無法載入所需字典檔，請連網後重試；仍可保留原拼字收藏。'
      : '字典未收錄此字，可查英文解釋或手動補上意思。' };
    if (!local && own) { current = { ...own, source: '來自你已收藏的字卡' }; viewingCard = true; }
    render();
  }
  dialog.querySelector('#lookupForm').addEventListener('submit', (event) => { event.preventDefault(); query(input.value); });
  dialog.querySelector('[data-close]').addEventListener('click', closeLookup);
  dialog.addEventListener('keydown', (event) => {
    if (event.isComposing || composing) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (!suggestions.hidden || !suggestionStatus.hidden) clearSuggestions();
      else closeLookup();
    }
  });
  // 瀏覽器的 close 事件是稍後才觸發。收尾與還原焦點要在關閉當下做完，
  // 否則會搶走使用者剛移到別處的焦點，或中斷馬上又開啟的下一次查詢。
  function closeLookup() {
    dialog.close();
    afterClose();
  }
  // 其他關閉方式（例如手機返回鍵）仍靠 close 事件收尾；事件到達前已經又開啟時不處理。
  dialog.addEventListener('close', () => { if (!dialog.open) afterClose(); });
  function afterClose() {
    clearSuggestions();
    clearPhrases();
    stop();
    if (!returnTrigger) return;
    const trigger = returnTrigger.isConnected ? returnTrigger : [...document.querySelectorAll('[data-lookup-word]')].find((el) => el.dataset.lookupWord === returnTrigger.dataset.lookupWord);
    trigger?.focus({ preventScroll: true });
    returnTrigger = null;
  }
  document.getElementById('openLookup').addEventListener('click', () => open());
  document.addEventListener('toeic:lookup-word', (event) => {
    if (typeof event.detail?.word === 'string') open(event.detail.word, event.detail.trigger);
  });
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-lookup-word]');
    if (!trigger || dialog.contains(trigger)) return;
    event.preventDefault();
    open(trigger.dataset.lookupWord, trigger);
  });
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
  });
  // 分類可能由另一個頁面或同步更新，開啟查詢時重新查即可；關閉時不背景查詢。
  subscribe(() => {
    if (!dialog.open || !current) return;
    const select = result.querySelector('#lookupSet');
    if (select) select.innerHTML = setOptions(select.value, { create: true });
  });
}
