// 作答後的輔助說明（測驗、錯題本、短文閱讀共用）：選項的中文意思、英文解釋與題目的中文翻譯。
//
// 頁面先放空的位置（glossSlot／translationSlot），畫完後呼叫 fillAnswers(root) 填入：
//   - 選項意思：自己的字卡 → 本機字典（變化形會註明是哪一種）
//   - 整句翻譯：單字包預先翻好的 → 這台裝置翻過的 → 有 Gemini 金鑰時按「翻譯」才翻一次並存起來
// 只能用在已經顯示答案的畫面；作答前放出來等於給提示。
import { getWords } from './store.js';
import { esc, zhLines, toast } from './ui.js';
import { normalizeWord } from './parse.js';
import { profileStorage } from './profile-storage.js';
import { lookupLocalResult } from './dictionary.js?v=dictionary-scale-1';
import { generateJSON, hasApiKey } from './llm.js';
import { beginForeground } from './ai-prefetch.js';
import { aiBadge } from './ai-badge.js';
import { shortMeaning, dictionaryMeaning, validTranslations, buildTranslatePrompt, TRANSLATE_SCHEMA } from './answer-text.js';

const CACHE_KEY = 'toeic-cards:en-zh';   // 只是快取：不同步、不備份，刪掉可以再翻
const MAX_CACHE = 300;
let pack = null;
let packLoading = null;

// 翻譯表約 70 KB，第一次看到答案時才讀；讀不到（離線且未快取）下次再試
function loadPack() {
  packLoading ||= fetch(new URL('../data/packs/toeic-1000-en-zh.json', import.meta.url))
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { pack = data?.items && typeof data.items === 'object' ? data.items : null; })
    .catch(() => {})
    .finally(() => { if (!pack) packLoading = null; });
  return packLoading;
}

function readCache() {
  try {
    const list = JSON.parse(profileStorage.getItem(CACHE_KEY) || '[]');
    return new Map(Array.isArray(list) ? list.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string') : []);
  } catch { return new Map(); }
}
function saveCache(pairs) {
  const cache = readCache();
  for (const [en, zh] of pairs) { cache.delete(en); cache.set(en, zh); }
  try { profileStorage.setItem(CACHE_KEY, JSON.stringify([...cache].slice(-MAX_CACHE))); } catch { /* 存不下就下次再翻 */ }
}

// wrap：接在文字後面時用括號包起來
export const glossSlot = (word, { wrap = false } = {}) =>
  `<span class="gloss" data-gloss="${esc(word)}" ${wrap ? 'data-wrap' : ''}></span>`;
// known：題目本身已經附的翻譯
export const translationSlot = (text, known = '') =>
  `<span class="sentence-zh" data-en-zh="${esc(text)}">${esc(known)}</span>`;
// 放在 data-tr-group 裡；同一組有句子沒有翻譯時才會顯示，一次請求翻完整組
export const translateSlot = '<span data-translate-slot></span>';

function setGloss(el, text) {
  if (text) el.textContent = el.hasAttribute('data-wrap') ? `（${text}）` : text;
}

export function fillAnswers(root) {
  const cards = new Map();
  for (const w of getWords()) if (w.zh) cards.set(normalizeWord(w.word), w);
  for (const el of root.querySelectorAll('[data-gloss]')) {
    const word = normalizeWord(el.dataset.gloss);
    const own = cards.get(word);
    if (own) { setGloss(el, shortMeaning(zhLines(own.zh), own.pos)); continue; }
    lookupLocalResult(word).then(({ entry }) => {
      if (!entry || !el.isConnected) return;
      // 變化形優先用自己字卡上的原形意思，和背的一致
      const base = entry.form && cards.get(entry.lemma);
      const text = base ? shortMeaning(zhLines(base.zh), base.pos) : dictionaryMeaning(zhLines(entry.zh), entry.pos);
      // 字典的變化形說明本身已寫「…的過去分詞」，只有換成自己字卡的意思時才補
      setGloss(el, text && base ? `${text}・${entry.form}` : text);
    }).catch(() => {});
  }
  if (!root.querySelector('[data-en-zh]')) return;
  if (pack) fillTranslations(root);
  else loadPack().then(() => fillTranslations(root));
}

function fillTranslations(root) {
  const cache = readCache();
  for (const el of root.querySelectorAll('[data-en-zh]')) {
    const text = el.dataset.enZh;
    if (el.textContent) continue;
    el.textContent = (pack && Object.hasOwn(pack, text) ? pack[text] : cache.get(text)) || '';
  }
  for (const group of root.querySelectorAll('[data-tr-group]')) {
    const slot = group.querySelector('[data-translate-slot]');
    if (!slot) continue;
    const missing = [...group.querySelectorAll('[data-en-zh]')].filter((el) => !el.textContent);
    if (!missing.length) { slot.innerHTML = ''; continue; }
    slot.innerHTML = hasApiKey()
      ? `<button class="btn btn-ghost btn-sm" type="button">翻成中文${aiBadge('required')}</button>`
      : '<span class="hint-text">這句還沒有中文翻譯，可以點字查意思；在設定填 Gemini 金鑰後可以翻譯整句。</span>';
    slot.querySelector('button')?.addEventListener('click', (event) => translate(event.currentTarget, missing, root));
  }
}

async function translate(button, elements, root) {
  button.disabled = true;
  button.textContent = '翻譯中…';
  const texts = [...new Set(elements.map((el) => el.dataset.enZh))];
  const end = beginForeground();
  try {
    const { data } = await generateJSON({ prompt: buildTranslatePrompt(texts), schema: TRANSLATE_SCHEMA, temperature: 0.2, maxRetries: 1 });
    const zh = validTranslations(data, texts.length);
    if (!zh) throw new Error('AI 回傳的翻譯不完整，請再試一次');
    saveCache(texts.map((t, i) => [t, zh[i]]));
    // 直接填入，存檔失敗時這次也看得到
    for (const el of elements) el.textContent = zh[texts.indexOf(el.dataset.enZh)];
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    end();
    if (button.isConnected) fillTranslations(root);
  }
}
