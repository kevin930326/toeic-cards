// 字卡的存檔格式：少量時是一般 JSON；資料大時分組壓縮，約剩五分之一。純函式，可單獨測試。
//
// 為什麼：localStorage 只有約 5 MB，Safari 以每個字元 2 位元組計算，等於約 260 萬字元。
//   有 AI 題目的卡一張約 3,200 字元，不壓縮的話約 800 張就滿了。
// 格式：'LZ1\n' + 每一段壓縮文字，以 '\n' 隔開；全部解開後接起來，就是原本的 JSON 文字。
// 分段：評一張卡只會改到一段，其他段沿用上次的結果，不必整份重壓。
const MAGIC = 'LZ1\n';
export const PACK_FROM = 600000;      // JSON 超過這個字元數才壓縮；小字庫維持看得懂的 JSON
const MAX_CARDS = 200;                // 一段最多幾張卡
const MAX_PIECE = 150000;             // 一段最多幾個字元

// ---- 壓縮（LZW，輸出每個字元放 15 bits，避開換行與不能單獨存在的字元）----
// 代碼：0–255 是字元本身；256 代表後面 16 bits 是第一次出現的字元（例如中文）；257 起是字典
const ESCAPE = 256;
const FIRST_CODE = 257;
const KEY_BASE = 2 ** 24;

export function compress(text) {
  const pairs = new Map();
  const chars = new Map();
  let next = FIRST_CODE;
  let width = 9;
  let out = String.fromCharCode((text.length >> 15) + 32, (text.length & 0x7fff) + 32);
  let acc = 0;
  let filled = 0;
  const put = (value, bits) => {
    for (let i = bits - 1; i >= 0; i--) {
      acc = (acc << 1) | ((value >> i) & 1);
      if (++filled === 15) { out += String.fromCharCode(acc + 32); acc = 0; filled = 0; }
    }
  };
  const take = () => { const code = next++; if (next > 1 << width) width++; return code; };
  let cur = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const code = c < 256 ? c : chars.get(c);
    if (code === undefined) {
      if (cur >= 0) { put(cur, width); take(); }   // 每送出一個代碼都占用一個編號，解壓端才能算出同樣的寬度
      put(ESCAPE, width);
      put(c, 16);
      chars.set(c, take());
      cur = -1;
    } else if (cur < 0) cur = code;
    else {
      const key = cur * KEY_BASE + code;
      const hit = pairs.get(key);
      if (hit !== undefined) cur = hit;
      else { put(cur, width); pairs.set(key, take()); cur = code; }
    }
  }
  if (cur >= 0) put(cur, width);
  if (filled) out += String.fromCharCode((acc << (15 - filled)) + 32);
  return out;
}

// 資料不完整或壞掉時，回傳壞掉之前能解開的部分（由 salvage.js 逐張救回）
export function decompress(packed) {
  const total = ((packed.charCodeAt(0) - 32) << 15) | (packed.charCodeAt(1) - 32);
  const table = [];
  const out = [];
  let length = 0;
  let next = FIRST_CODE;
  let width = 9;
  let at = 2;
  let acc = 0;
  let left = 0;
  const read = (bits) => {
    let value = 0;
    for (let i = 0; i < bits; i++) {
      if (!left) {
        acc = packed.charCodeAt(at++) - 32;
        if (!(acc >= 0 && acc < 32768)) return -1;
        left = 15;
      }
      value = (value << 1) | ((acc >> --left) & 1);
    }
    return value;
  };
  const take = () => { const code = next++; if (next > 1 << width) width++; return code; };
  let prev = '';
  let slot = -1;   // 上一個代碼占用的編號，要等下一個代碼才知道內容
  while (length < total) {
    const code = read(width);
    if (code < 0) break;
    let entry;
    if (code === ESCAPE) {
      const c = read(16);
      if (c < 0) break;
      entry = String.fromCharCode(c);
      table[take()] = entry;
      prev = '';
    } else {
      entry = code < 256 ? String.fromCharCode(code) : code === slot && prev ? prev + prev[0] : table[code];
      if (entry === undefined) break;
      if (prev) table[slot] = prev + entry[0];
      prev = entry;
      slot = take();
    }
    out.push(entry);
    length += entry.length;
  }
  return out.join('');
}

// ---- 分段與快取 ----
let packedOf = new Map();   // 原文 → 壓縮後
let textOf = new Map();     // 壓縮後 → 原文

function remember(pairs) {   // 只留最近一次用到的段落，不會越積越多
  packedOf = new Map(pairs);
  textOf = new Map(pairs.map(([text, packed]) => [packed, text]));
}
function packPieces(pieces) {
  const pairs = pieces.map((text) => [text, packedOf.get(text) ?? compress(text)]);
  remember(pairs);
  return MAGIC + pairs.map(([, packed]) => packed).join('\n');
}

export function unpackText(stored) {
  if (typeof stored !== 'string' || !stored.startsWith(MAGIC)) return stored;
  const pairs = stored.slice(MAGIC.length).split('\n').map((packed) => [textOf.get(packed) ?? decompress(packed), packed]);
  remember(pairs);
  return pairs.map(([text]) => text).join('');
}

export function packText(text) {
  if (text.length <= PACK_FROM) return text;
  const pieces = [];
  for (let i = 0; i < text.length; i += MAX_PIECE) pieces.push(text.slice(i, i + MAX_PIECE));
  return packPieces(pieces);
}

// 用卡片 id 決定哪裡分段（約每 100 張一段）：新增或刪除一張卡，只影響它所在的那一段
function endsPiece(id) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) % 100 === 0;
}

export function packWords(words) {
  const cards = words.map((w) => JSON.stringify(w));
  if (cards.reduce((sum, c) => sum + c.length + 1, 0) <= PACK_FROM) return `[${cards.join(',')}]`;
  const pieces = ['['];
  let group = [];
  let size = 0;
  const close = () => {
    if (group.length) pieces.push((pieces.length > 1 ? ',' : '') + group.join(','));
    group = [];
    size = 0;
  };
  cards.forEach((card, i) => {
    if (size + card.length > MAX_PIECE) close();
    group.push(card);
    size += card.length;
    if (group.length >= MAX_CARDS || endsPiece(String(words[i].id))) close();
  });
  close();
  pieces.push(']');
  return packPieces(pieces);
}
