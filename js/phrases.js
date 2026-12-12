// 點句子裡的字時，找出包含這個字的片語（例如點 carried 找到 carry out）。
// findPhrases、sentenceTokens 以外沒有畫面邏輯；片語清單按需載入，中文仍由字典查詢。
import { createJsonCache } from './dictionary-data.js';
import { PHRASE_ENTRIES } from './phrase-extra.js';

const MAX_WORDS = 5;
const MAX_RESULTS = 3;
const POSSESSIVE = new Set(['my', 'your', 'his', 'her', 'its', 'our', 'their']);

// 片語清單放在字典目錄，和常用字典共用離線快取（見 sw.js 的 DICT_CACHE）
const loadList = createJsonCache(async (path) => {
  const response = await fetch(path);
  if (!response.ok) return null;
  const data = await response.json();
  return { phrases: new Set(data.phrases.split('\n')), forms: data.forms };
}, 1);

// tokens：[{ word, joined }]，joined＝和前一個字之間只有空白（有標點就不是同一個片語）
// 回傳包含第 index 個字的片語，長的優先；被更長片語包住的（in charge ⊂ in charge of）不重複列
export function findPhrases(tokens, index, { phrases, forms = {}, own = new Set() }) {
  const known = (text) => Object.hasOwn(PHRASE_ENTRIES, text) || own.has(text) || phrases.has(text);
  const found = [];
  for (let size = MAX_WORDS; size >= 2; size--) {
    for (let start = Math.max(0, index - size + 1); start <= index && start + size <= tokens.length; start++) {
      const part = tokens.slice(start, start + size);
      if (part.slice(1).some((token) => !token.joined)) continue;
      const end = start + size;
      if (found.some((f) => f.start <= start && f.end >= end)) continue;
      const words = part.map((token) => token.word);
      const base = Object.hasOwn(forms, words[0]) ? forms[words[0]] : words[0];
      const general = words.map((word, i) => i && POSSESSIVE.has(word) ? "one's" : word);
      // 先找句子裡原本的寫法（based on），再把開頭的變化形換成原形（carried out → carry out）
      const phrase = [words, [base, ...words.slice(1)], general, [base, ...general.slice(1)]]
        .map((list) => list.join(' ')).find(known);
      if (phrase && !found.some((f) => f.phrase === phrase)) found.push({ phrase, start, end });
    }
  }
  return found.slice(0, MAX_RESULTS).map((f) => f.phrase);
}

// 從被點的字讀出整句的字；只看同一層，詞性標籤、發音按鈕等其他元素會隔開片語
export function sentenceTokens(trigger) {
  const tokens = [];
  let gap = '';
  let index = -1;
  for (const node of trigger?.parentElement?.childNodes || []) {
    if (node.nodeType === 1 && node.matches('[data-lookup-word]')) {
      if (node === trigger) index = tokens.length;
      tokens.push({ word: node.dataset.lookupWord, joined: tokens.length > 0 && /^\s+$/.test(gap) });
      gap = '';
    } else gap += node.nodeType === 3 ? node.textContent : '|';
  }
  return { tokens, index };
}

// 離線又還沒快取清單時，仍能認出補充表和自己收藏的片語
export async function phrasesAround({ tokens, index }, ownWords = []) {
  if (index < 0 || tokens.length < 2) return [];
  const data = await loadList('data/dict/phrases-v1.json');
  return findPhrases(tokens, index, { phrases: data?.phrases || new Set(), forms: data?.forms,
    own: new Set(ownWords.filter((word) => word.includes(' '))) });
}
