// 「常忘的字」：從複習排程的紀錄挑出一直忘的字（純函式，不碰畫面、不碰儲存）。
//
// 不另外存資料，所以以前的複習紀錄立刻就能用：
//   - 按「不熟」的次數：每按一次 ease 降 0.2、答「會」不會升回來（見 srs.js），可以反推；
//     ease 最低 1.3，所以最多只算得出 6 次，顯示成「6 次以上」
//   - lapses：已經學會（間隔 1 天以上）又忘記的次數
// 收進來：按過不熟 3 次以上，或學會後又忘記 2 次以上
// 離開：連續答「會」4 次（之後再按不熟會再回來）
import { DEFAULT_EASE, MIN_EASE } from './srs.js';

const EASE_STEP = 0.2;
export const HARD_AGAINS = 3;
export const HARD_LAPSES = 2;
export const GRADUATE_REPS = 4;
export const MAX_COUNTED = Math.round((DEFAULT_EASE - MIN_EASE) / EASE_STEP);

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export function againCount(srs) {
  if (!srs) return 0;
  const byEase = Math.round((DEFAULT_EASE - (num(srs.ease) || DEFAULT_EASE)) / EASE_STEP);
  return Math.max(0, byEase, num(srs.lapses));
}

export function isHard(word) {
  const s = word.srs;
  return !!s && num(s.reps) < GRADUATE_REPS && (againCount(s) >= HARD_AGAINS || num(s.lapses) >= HARD_LAPSES);
}

// 最常忘的排前面；一樣多時，學會又忘記比較多次、最近才複習的優先
export function hardWords(words) {
  return words.filter(isHard).sort((a, b) => againCount(b.srs) - againCount(a.srs)
    || num(b.srs.lapses) - num(a.srs.lapses) || num(b.srs.last) - num(a.srs.last));
}

export function againLabel(srs) {
  const n = againCount(srs);
  return n >= MAX_COUNTED ? `${n} 次以上` : `${n} 次`;
}

// 測驗與背景備題共用的範圍：'all' 全部、'unfamiliar' 不熟、'hard' 常忘的字
export function wordsInQuizScope(words, scope) {
  if (scope === 'unfamiliar') return words.filter((w) => w.unfamiliar);
  return scope === 'hard' ? hardWords(words) : words;
}
