// 批次生成多益內容：一次把最多 20 個字放進同一個 Gemini 請求
//
// 每個字的 llm 狀態存在 word.llm：
//   { status: 'done', at }                  生成好了，之後翻卡都讀已存的資料
//   { status: 'failed', at, error }         失敗了，可以按「重試」
// 使用者手動改過的欄位（src[欄位] === 'user'）不會被覆蓋。
import { getWord, getWords, updateWords } from './store.js';
import { generateJSON, hasApiKey, LlmError } from './llm.js';
import { enqueueLookup } from './dictionary.js?v=dictionary-scale-1';
import { altMeanings, withAlt, ALT_PREFIX } from './meaning-compare.js';

const BATCH_SIZE = 20;
const FIRST_BATCH_SIZE = 5;   // 第一批少一點，幾秒內就能看到結果，不用等 20 個字全部生成完
const FIELDS = ['pos', 'zh', 'en', 'examples', 'collocations', 'forms', 'synonyms'];

const queue = [];          // 等待生成的字 id
const inQueue = new Set();
let running = false;
let controller = null;
const status = {
  total: 0,         // 這一輪總共幾個字
  done: 0,          // 已成功
  failed: 0,        // 這一輪失敗
  current: 0,       // 正在送出的這批有幾個字
  waiting: 0,       // 限速等待剩餘秒數
  error: null,      // 讓整個佇列停下來的錯誤（金鑰、模型、額度）
};
const listeners = new Set();

export function onGenerateStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function generateStatus() {
  return { ...status, running, queued: queue.length };
}
function emit() {
  const st = generateStatus();
  for (const fn of listeners) fn(st);
}
export function setWaiting(sec) {
  if (status.waiting !== sec) {
    status.waiting = sec;
    emit();
  }
}
export function isGenerating(id) {
  return inQueue.has(id);
}

const hasPackContent = (w) => w.pack?.id === 'toeic-1000' && w.en && w.zh && w.examples?.length && w.collocations?.length;

export function needsGeneration(w) {
  if (hasPackContent(w)) return false;
  return !w.llm || (w.llm.status !== 'done' && w.llm.status !== 'failed');
}

export function countByState() {
  const all = getWords();
  return {
    missing: all.filter(needsGeneration).length,
    failed: all.filter((w) => !hasPackContent(w) && w.llm?.status === 'failed').length,
    done: all.filter((w) => hasPackContent(w) || w.llm?.status === 'done').length,
  };
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    words: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          word: { type: 'STRING' },
          pos: { type: 'STRING' },
          zh: { type: 'STRING' },
          en: { type: 'STRING' },
          examples: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: { en: { type: 'STRING' }, zh: { type: 'STRING' } },
              required: ['en', 'zh'],
            },
          },
          collocations: { type: 'ARRAY', items: { type: 'STRING' } },
          forms: { type: 'ARRAY', items: { type: 'STRING' } },
          synonyms: { type: 'ARRAY', items: { type: 'STRING' } },
          zhAlt: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['word', 'pos', 'zh', 'en', 'examples', 'collocations', 'forms', 'synonyms'],
      },
    },
  },
  required: ['words'],
};

export function buildPrompt(words) {
  return `You are helping a Taiwanese learner prepare for the TOEIC test.
For each English word or phrase below, write a vocabulary card focused on the meaning most commonly tested on TOEIC (business, office, finance, travel, shopping, hiring contexts).

Rules for each item:
- "word": copy the input word exactly.
- "pos": part(s) of speech as abbreviations ("n.", "v.", "adj.", "adv.", "prep.", "conj.", "phr."), most TOEIC-relevant first, separated by " / ".
- "zh": Traditional Chinese as used in Taiwan (繁體中文、台灣用語, never Simplified Chinese). One line per part of speech, formatted like "v. 核准；批准". Put the TOEIC meaning first. At most 3 lines, at most 4 meanings per line. Separate lines with "\\n".
- "en": one simple English explanation (CEFR B1, max 20 words) of the TOEIC meaning, without using the word itself.
- "examples": exactly 2 natural TOEIC-style sentences using the word, each with a Traditional Chinese (Taiwan) translation in "zh".
- "collocations": 2-4 common collocations containing the word.
- "forms": related word-family members with part of speech, e.g. "approval (n.)". Do not repeat the word itself. Empty array if none.
- "synonyms": 1-3 synonyms for the TOEIC meaning.
- "zhAlt": 0-3 other Traditional Chinese (Taiwan) renderings of the SAME first TOEIC meaning that learners often memorize from dictionaries or textbooks (e.g. for "prospective" whose zh is "潛在的；未來可能的": ["預期的", "將來的"]). Do not repeat words already in "zh"; do not list other meanings. Empty array if none.
Return every input word exactly once, in the same order.

Words:
${words.map((w, i) => `${i + 1}. ${w}`).join('\n')}`;
}

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strList = (v, n) => (Array.isArray(v) ? v.map((x) => str(x, 120)).filter(Boolean).slice(0, n) : []);

// 把 LLM 回傳的一筆資料整理成安全的格式
export function sanitizeCard(item) {
  return {
    pos: str(item.pos, 60),
    zh: str(item.zh, 300).replace(/\\n/g, '\n'),
    en: str(item.en, 300),
    examples: (Array.isArray(item.examples) ? item.examples : [])
      .map((e) => ({ en: str(e?.en, 300), zh: str(e?.zh, 300) }))
      .filter((e) => e.en)
      .slice(0, 3),
    collocations: strList(item.collocations, 5),
    forms: strList(item.forms, 6),
    synonyms: strList(item.synonyms, 4),
    // 「也譯作」併在中文意思最後一行（見 meaning-compare.js），不新增欄位
    zhAlt: strList(item.zhAlt, 3).map((s) => s.slice(0, 20)).filter((s) => /[㐀-鿿]/.test(s)),
  };
}

// 把 AI 給的「也譯作」接到中文意思後面；和主要意思重複或太像的會被 altMeanings 拿掉
function zhWithAlt(card) {
  if (!card.zh || !card.zhAlt?.length) return card.zh;
  const terms = altMeanings({ zh: `${card.zh}\n${ALT_PREFIX}${card.zhAlt.join('；')}` });
  return withAlt(card.zh, terms);
}

function mergePatch(w, card) {
  const patch = {};
  const src = { ...(w.src || {}) };
  for (const f of FIELDS) {
    if (src[f] === 'user') continue;             // 使用者改過的不動
    const v = f === 'zh' ? zhWithAlt(card) : card[f];
    if (Array.isArray(v) ? !v.length : !v) continue;  // LLM 沒給就保留原本的
    patch[f] = v;
    src[f] = 'llm';
  }
  patch.src = src;
  patch.llm = { status: 'done', at: Date.now() };
  return patch;
}

// 一批最多送幾次請求：回應讀不出來時會拆小重送，避免全部都失敗時一直消耗額度
const MAX_REQUESTS_PER_BATCH = 10;
// 這些錯誤和單字內容無關，整個佇列要停下來
const STOP_KINDS = ['aborted', 'key', 'model', 'quota', 'network'];

// 送出一批字，結果記在 out：{ ok: [id], failed: [{ id, message }], requests }
// 某一部分失敗不影響已經成功的部分；只有 STOP_KINDS 會往外丟（out 仍保留已完成的）
async function runBatch(ids, signal, out) {
  const words = ids.map((id) => getWord(id)).filter(Boolean);
  if (!words.length) return;
  let result;
  try {
    out.requests++;
    result = await generateJSON({ prompt: buildPrompt(words.map((w) => w.word)), schema: SCHEMA, signal });
  } catch (err) {
    if (STOP_KINDS.includes(err.kind)) throw err;
    // 回應被截斷或被擋下：拆成兩半重送，找出有問題的字，其他字照常完成
    if (err.kind === 'parse' && words.length > 1 && out.requests + 2 <= MAX_REQUESTS_PER_BATCH) {
      const half = Math.ceil(words.length / 2);
      await runBatch(ids.slice(0, half), signal, out);
      await runBatch(ids.slice(half), signal, out);
    } else {
      out.failed.push(...words.map((w) => ({ id: w.id, message: err.message || String(err) })));
    }
    return;
  }
  const items = Array.isArray(result.data?.words) ? result.data.words : [];
  const byWord = new Map(items.map((it) => [str(it?.word).toLowerCase(), it]));
  const patches = [];
  words.forEach((w, i) => {
    // 先用字對應；對不到就用順序對應（LLM 偶爾會改大小寫或加標點）
    let item = byWord.get(w.word);
    if (!item && items.length === words.length) item = items[i];
    const card = item ? sanitizeCard(item) : null;
    const cur = getWord(w.id);
    if (!cur) return;
    if (card && (card.zh || card.en)) {
      patches.push([w.id, mergePatch(cur, card)]);
      out.ok.push(w.id);
    } else {
      out.failed.push({ id: w.id, message: 'Gemini 沒有回傳這個字的資料' });
    }
  });
  updateWords(patches);
}

function markFailed(failed) {
  if (!failed.length) return;
  updateWords(failed.map(({ id, message }) => [id, { llm: { status: 'failed', at: Date.now(), error: message } }]));
  // AI 失敗的字，改用免費字典補英文解釋，卡片才不會一直空白
  enqueueLookup(failed.map((f) => f.id));
}

export function enqueueGenerate(ids) {
  let added = 0;
  for (const id of ids) {
    if (inQueue.has(id)) continue;
    inQueue.add(id);
    queue.push(id);
    added++;
  }
  if (!added) return;
  if (!running) {
    status.total = 0;
    status.done = 0;
    status.failed = 0;
  }
  status.total += added;
  status.error = null;
  emit();
  if (!running) run();
}

// 生成所有還沒生成的字
export function generateMissing({ automatic = false } = {}) {
  enqueueGenerate(getWords().filter((w) => needsGeneration(w) && (!automatic || w.autoGenerate !== false)).map((w) => w.id));
}

// 重試失敗的字（可以傳 id 只重試一個）
export function retryFailed(id) {
  const ids = id ? [id] : getWords().filter((w) => !hasPackContent(w) && w.llm?.status === 'failed').map((w) => w.id);
  updateWords(ids.map((x) => [x, { llm: null }]));
  enqueueGenerate(ids);
}

// 設定頁的「測試 AI」：用 3 個字試生成一次（不會存檔），回傳花費時間與結果
export async function testGeneration(words = ['approve', 'invoice', 'deadline']) {
  const started = performance.now();
  const { data } = await generateJSON({ prompt: buildPrompt(words), schema: SCHEMA });
  const items = Array.isArray(data?.words) ? data.words.map(sanitizeCard) : [];
  return { ms: Math.round(performance.now() - started), cards: items.map((c, i) => ({ word: words[i], ...c })) };
}

export function stopGenerating() {
  controller?.abort();
}

function clearQueue() {
  for (const id of queue) inQueue.delete(id);
  queue.length = 0;
}

async function run() {
  if (!hasApiKey()) {
    status.error = { kind: 'key', message: '還沒有設定 Gemini API 金鑰' };
    clearQueue();
    emit();
    return;
  }
  running = true;
  controller = new AbortController();
  emit();
  let first = true;
  while (queue.length) {
    const batch = queue.splice(0, first ? FIRST_BATCH_SIZE : BATCH_SIZE);
    first = false;
    status.current = batch.length;
    emit();
    const out = { ok: [], failed: [], requests: 0 };
    let stop = null;
    try {
      await runBatch(batch, controller.signal, out);
    } catch (err) {
      const e = err instanceof LlmError ? err : new LlmError('server', err.message || String(err));
      if (STOP_KINDS.includes(e.kind)) stop = e;
      else {
        // 意外錯誤：只把還沒有結果的字標為失敗
        const settled = new Set([...out.ok, ...out.failed.map((f) => f.id)]);
        out.failed.push(...batch.filter((id) => !settled.has(id)).map((id) => ({ id, message: e.message })));
      }
    }
    status.done += out.ok.length;
    status.failed += out.failed.length;
    markFailed(out.failed);
    if (stop) {
      // 金鑰、模型、額度、網路問題或使用者停止：整個佇列停下來（剩下的字不算失敗，之後可再生成）
      batch.forEach((id) => inQueue.delete(id));
      status.error = stop.kind === 'aborted' ? { kind: 'aborted', message: '已停止生成' }
        : { kind: stop.kind, message: stop.message, detail: stop.detail };
      clearQueue();
      break;
    }
    batch.forEach((id) => inQueue.delete(id));
    status.current = 0;
    emit();
  }
  running = false;
  status.current = 0;
  status.waiting = 0;
  controller = null;
  emit();
}
