// 間隔重複演算法的單元測試：node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  grade, againPosition, buildQueue, reconcileQueue, countToday, dayStart, dayKey, previewIntervals, formatInterval,
  DAY, MINUTE, LEARNING_STEP, DEFAULT_EASE, MIN_EASE,
} from '../../js/srs.js';
import { mulberry32 } from '../../js/quiz.js';

// 2026-10-14 15:00（本地時間）
const NOW = new Date(2026, 9, 14, 15, 0, 0).getTime();

test('一天從早上 4 點開始算', () => {
  assert.equal(dayKey(new Date(2026, 9, 14, 15, 0).getTime()), '2026-10-14');
  assert.equal(dayKey(new Date(2026, 9, 15, 1, 30).getTime()), '2026-10-14');  // 半夜 1 點還算前一天
  assert.equal(dayKey(new Date(2026, 9, 15, 4, 0).getTime()), '2026-10-15');
  assert.equal(new Date(dayStart(NOW)).getHours(), 4);
});

test('新字答「會」：1 天 → 3 天 → ×ease', () => {
  let s = grade(null, 'good', NOW);
  assert.equal(s.reps, 1);
  assert.equal(s.interval, 1);
  assert.equal(s.due, dayStart(NOW) + DAY);   // 明天早上 4 點就到期
  s = grade(s, 'good', NOW + DAY);
  assert.equal(s.interval, 3);
  s = grade(s, 'good', NOW + 4 * DAY);
  assert.equal(s.interval, Math.round(3 * DEFAULT_EASE));   // 8 天
  s = grade(s, 'good', NOW + 12 * DAY);
  assert.equal(s.interval, Math.round(8 * DEFAULT_EASE));   // 20 天
  assert.equal(s.ease, DEFAULT_EASE);
});

test('答「不熟」：10 分鐘後到期、連續次數歸零、ease 下降', () => {
  const learned = { reps: 3, interval: 8, ease: 2.5, lapses: 0, due: NOW };
  const s = grade(learned, 'again', NOW);
  assert.equal(s.due, NOW + LEARNING_STEP);
  assert.equal(s.reps, 0);
  assert.equal(s.interval, 0);
  assert.equal(s.ease, 2.3);
  assert.equal(s.lapses, 1);
  // 忘記後再答會，從 1 天重新開始
  assert.equal(grade(s, 'good', NOW + 11 * MINUTE).interval, 1);
});

test('新字第一次就答「不熟」不算遺忘', () => {
  assert.equal(grade(null, 'again', NOW).lapses, 0);
});

test('ease 不會低於 1.3', () => {
  let s = null;
  for (let i = 0; i < 20; i++) s = grade(s, 'again', NOW);
  assert.equal(s.ease, MIN_EASE);
});

test('間隔至少比上次多 1 天（ease 很低時也會前進）', () => {
  const s = grade({ reps: 5, interval: 2, ease: 1.3, lapses: 3 }, 'good', NOW);
  assert.equal(s.interval, 3);
});

test('不接受未知的評分', () => {
  assert.throws(() => grade(null, 'easy', NOW));
});

test('不會改到原本的物件', () => {
  const orig = { reps: 1, interval: 1, ease: 2.5, lapses: 0, due: NOW };
  const copy = { ...orig };
  grade(orig, 'good', NOW);
  assert.deepEqual(orig, copy);
});

const word = (id, srs, createdAt = 0) => ({ id, srs, createdAt });

test('複習清單：挑出到期的舊字，再補新字（越早加入越先挑），新字有上限', () => {
  const words = [
    word('new-late', null, 300),
    word('due-2', { due: NOW - 1000 }),
    word('future', { due: NOW + DAY }),
    word('new-early', null, 100),
    word('due-1', { due: NOW - 5000 }),
    word('new-mid', null, 200),
  ];
  assert.deepEqual(buildQueue(words, NOW, 2).sort(), ['due-1', 'due-2', 'new-early', 'new-mid']);
  assert.deepEqual(buildQueue(words, NOW, 0).sort(), ['due-1', 'due-2']);
  assert.deepEqual(buildQueue(words, NOW, -5).sort(), ['due-1', 'due-2']);
  assert.deepEqual(countToday(words, NOW, 2), { due: 2, fresh: 2, total: 4 });
});

test('按鈕上的間隔預覽與格式', () => {
  const p = previewIntervals(null, NOW);
  assert.equal(formatInterval(p.again), '10 分鐘');
  assert.equal(formatInterval(p.good), '1 天');
  assert.equal(formatInterval(3 * 60 * MINUTE), '3 小時');
  assert.equal(formatInterval(45 * DAY), '2 個月');
  assert.equal(formatInterval(400 * DAY), '1.1 年');
});

test('佇列和同步資料對齊：別處複習過的拿掉、新到期的補上、自己重排的保留', async () => {
  const { reconcileQueue } = await import('../../js/srs.js');
  const due = (id, last, dueAt = NOW - 1000) => ({ id, srs: { due: dueAt, last } });
  const words = [due('a', 1), due('b', 2, NOW + 10 * MINUTE), due('c', 3), due('d', 4), due('e', 50, NOW + 5 * MINUTE)];
  // 佇列 a、b、c、e；b 在別處被複習（last 2→… 這裡已是 2，但 known 記得 1），還沒到期 → 拿掉
  // e 是這台自己按「不熟」重排（known 已更新成 50）→ 保留；d 不在佇列但已到期 → 補上
  const known = new Map([['a', 1], ['b', 1], ['c', 3], ['e', 50]]);
  const r = reconcileQueue(['a', 'b', 'c', 'e'], known, words, NOW);
  assert.deepEqual(r.queue, ['a', 'c', 'e', 'd']);
  assert.equal(r.removed, 1);
  assert.equal(r.added, 1);
  assert.equal(r.known.get('b'), 2);
  // 再對一次沒有變化
  const again = reconcileQueue(r.queue, r.known, words, NOW);
  assert.equal(again.removed + again.added, 0);
});

test('到期的字、新字各自打亂，但仍先舊後新，新字照加入順序挑', () => {
  const due = Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, createdAt: i, srs: { due: NOW - 1000 + i } }));
  const fresh = Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, createdAt: 100 + i }));
  const orders = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const q = buildQueue([...due, ...fresh], NOW, 5, mulberry32(seed));
    assert.deepEqual(q.slice(0, 8).sort(), due.map((w) => w.id));
    assert.deepEqual(q.slice(8).sort(), ['n0', 'n1', 'n2', 'n3', 'n4']);
    orders.add(q.join());
  }
  assert.ok(orders.size > 15);
});

test('不熟的字插回的位置：隔 5～9 張，剩下不多時在後半段，不會馬上又出現', () => {
  const range = (n) => {
    const rng = mulberry32(n + 1);
    const got = new Set(Array.from({ length: 500 }, () => againPosition(n, rng)));
    return [Math.min(...got), Math.max(...got)];
  };
  assert.deepEqual(range(30), [5, 9]);
  assert.deepEqual(range(6), [3, 6]);
  assert.deepEqual(range(3), [2, 3]);
  assert.deepEqual(range(1), [1, 1]);
  assert.deepEqual(range(0), [0, 0]);
});

test('連續一直答「不熟」時，不會照同樣順序循環', () => {
  const rng = mulberry32(7);
  const queue = Array.from({ length: 20 }, (_, i) => i);
  const next = new Map();   // 每張卡後面接過哪些卡
  let prev = null;
  for (let i = 0; i < 200; i++) {
    const id = queue.shift();
    assert.notEqual(id, prev);
    if (prev !== null) next.set(prev, (next.get(prev) || new Set()).add(id));
    queue.splice(againPosition(queue.length, rng), 0, id);
    prev = id;
  }
  for (const [id, followers] of next) if (id < 5) assert.ok(followers.size >= 3, `${id} 後面總是 ${[...followers]}`);
});

test('10 分鐘後補回佇列的字也會打亂', () => {
  const words = Array.from({ length: 8 }, (_, i) => ({ id: `w${i}`, srs: { due: NOW - 1000 + i, last: 1 } }));
  const orders = new Set();
  for (let seed = 1; seed <= 20; seed++) orders.add(reconcileQueue([], new Map(), words, NOW, mulberry32(seed)).queue.join());
  assert.ok(orders.size > 15);
});
