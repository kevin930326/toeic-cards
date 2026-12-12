// 作答說明的純函式：精簡中文意思、翻譯請求與回傳檢查（不碰畫面、不碰儲存）

// 選項旁只放得下一小段：取第一個有內容的詞性，最多三個意思
export function shortMeaning(lines, pos = '') {
  const line = lines.find((l) => l.text && !/^\[[^\]]*\]/.test(l.text)) || lines[0];
  if (!line?.text) return '';
  const terms = line.text.replace(/^\[[^\]]*\]\s*/, '').split(/[；;，,、]/).map((t) => t.trim()).filter(Boolean);
  let text = '';
  for (const term of terms.slice(0, 3)) {
    if (text && text.length + term.length > 16) break;
    text += (text ? '；' : '') + term;
  }
  const label = line.pos || pos;
  return `${label ? `${label} ` : ''}${text.length > 24 ? `${text.slice(0, 24)}…` : text}`;
}

// 字典不知道題目用哪個詞性，而且常把少用的名詞排第一（carry：進位），所以列出前兩個詞性
export function dictionaryMeaning(lines, pos = '') {
  const useful = lines.filter((l) => l.pos && l.text && !/^\[[^\]]*\]/.test(l.text));
  const picked = useful.filter((l, i) => useful.findIndex((x) => x.pos[0] === l.pos[0]) === i).slice(0, 2);
  return picked.length ? picked.map((l) => shortMeaning([l])).join('／') : shortMeaning(lines, pos);
}

// 聽力題的選項是中文：找出是哪個字的意思（答案一定是題目那個字）
export function wordForMeaning(text, words, meaningOf, preferPos = '') {
  const same = words.filter((w) => meaningOf(w.zh) === text);
  return (same.find((w) => w.pos === preferPos) || same[0])?.word || '';
}

export const TRANSLATE_SCHEMA = {
  type: 'OBJECT',
  properties: { translations: { type: 'ARRAY', items: { type: 'STRING' } } },
  required: ['translations'],
};

export function buildTranslatePrompt(texts) {
  return `Translate each English text into natural Traditional Chinese as used in Taiwan, for a TOEIC learner.
Translate the meaning of the whole text; do not add explanations, and do not say which word a definition describes.
"____" marks a hidden word: keep it as "____". Return "translations" with exactly ${texts.length} items in the same order.
Texts JSON:
${JSON.stringify(texts)}`;
}

// 數量要對、每句都要有中文，否則整批不用（避免錯位）
export function validTranslations(data, count) {
  const list = Array.isArray(data?.translations) ? data.translations : [];
  if (list.length !== count) return null;
  const clean = list.map((t) => (typeof t === 'string' ? t.trim().slice(0, 400) : ''));
  return clean.every((t) => /[一-鿿]/.test(t)) ? clean : null;
}
