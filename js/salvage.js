// 字卡資料損壞時（例如存檔中斷、只剩半份），把還完整的卡片逐張救回來。純函式，可單獨測試。
const isCard = (w) => !!w && typeof w === 'object' && !Array.isArray(w)
  && typeof w.word === 'string' && !!w.word && typeof w.id === 'string' && !!w.id;

// 回傳 { words, damaged }：damaged 為 true 代表原文有讀不出來的部分
export function readWordList(text) {
  if (!text) return { words: [], damaged: false };
  try {
    const value = JSON.parse(text);
    if (Array.isArray(value)) {
      const words = value.filter(isCard);
      return { words, damaged: words.length !== value.length };
    }
  } catch { /* 下面逐張救回 */ }
  return { words: salvageCards(text), damaged: true };
}

// 逐字掃描最外層的 { … }，每一段各自解析；壞掉的那一張略過，其餘保留
function salvageCards(text) {
  const found = new Map();
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') { if (depth++ === 0) start = i; }
    else if (c === '}' && depth > 0 && --depth === 0) {
      try {
        const card = JSON.parse(text.slice(start, i + 1));
        if (isCard(card) && !found.has(card.word)) found.set(card.word, card);
      } catch { /* 這張壞了 */ }
    }
  }
  return [...found.values()];
}
