// Part 5 與詞性變化題共用的 AI 出題流程：出題 → 覆核 → 存在字卡上，分批進行、邊考邊補
//
// 兩種題型只差在：提示詞、格式檢查、存在哪個欄位（part5／formQs），由 part5.js 和 forms-quiz.js 傳進來。
import { getWord, updateWords } from './store.js';
import { generateJSON, LlmError } from './llm.js';
import { reviewGenerated } from './question-review.js';
import { normalizeWord } from './parse.js';
import { randomId } from './device-id.js';

const FIRST_BATCH_SIZE = 5;   // 第一批小一點，出好就先開考
export const BATCH_SIZE = 10;
const MAX_PER_WORD = 3;       // 每個字最多存幾題

export function splitBatches(list, first = FIRST_BATCH_SIZE, size = BATCH_SIZE) {
  const out = [];
  if (list.length) out.push(list.slice(0, first));
  for (let i = first; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// 一批字：出題 → 覆核，兩次請求；回傳 { ok: 成功存題的字 id, rejected: 被格式檢查或覆核刷掉的題數 }
//   normalize(raw, word)：檢查 AI 回傳的一題，不合格回傳 null
//   onPhase('generate' | 'review')：讓畫面顯示目前在哪個階段
export async function generateQuestions(words, { field, prompt, schema, normalize, signal, onPhase }) {
  onPhase?.('generate');
  const { data } = await generateJSON({ prompt, schema, signal, temperature: 0.8 });   // 高一點，每次出的句子比較不一樣
  const list = Array.isArray(data?.questions) ? data.questions : [];
  // 先用單字對應；對不到而題數剛好一樣，才照順序對應
  const byTarget = new Map(list.map((q) => [normalizeWord(q?.target), q]));
  const normalized = words.map((w, i) => normalize(byTarget.get(normalizeWord(w.word)) || (list.length === words.length ? list[i] : null), w));
  onPhase?.('review');
  const approved = await reviewGenerated(normalized.filter(Boolean), signal);
  const now = Date.now();
  const patches = [];
  const ok = [];
  words.forEach((word, i) => {
    const q = approved.get(normalized[i]);
    const w = getWord(word.id);   // 等待期間可能被刪除
    if (!q || !w) return;
    patches.push([w.id, { [field]: [...(w[field] || []), { id: randomId(), ...q, at: now, usedAt: 0 }].slice(-MAX_PER_WORD) }]);
    ok.push(w.id);
  });
  updateWords(patches);
  return { ok, rejected: words.length - ok.length };
}

// 從存題挑一題（newest：用最新的，否則用最久沒考過的），附上「記下使用時間」要寫回字卡的內容
export function takeSaved(saved, newest, now = Date.now()) {
  if (!saved.length) return null;
  const question = newest ? saved[saved.length - 1] : [...saved].sort((a, b) => (a.usedAt || 0) - (b.usedAt || 0))[0];
  return { question, used: saved.map((x) => (x.id === question.id ? { ...x, usedAt: now } : x)) };
}

// 依序替 need 裡的字出題，每批完成就呼叫 onReady(成功的字)，讓畫面不必等全部出完
//   hasQuestions()：是否已經有題目在考；有的話，額度用完等嚴重錯誤只停止補題，不打斷測驗
// 回傳 { failed, rejected, error? }；還沒有任何題目時，嚴重錯誤會直接丟出 LlmError
export async function generateInBatches(need, { generate, onReady, onProgress, hasQuestions, label }) {
  const batches = splitBatches(need);
  const failed = [];
  let rejected = 0;
  let done = 0;
  const progress = (extra) => onProgress?.({ done, total: need.length, batches: batches.length, ...extra });
  progress({ batch: 0, phase: 'generate' });
  for (const [n, batch] of batches.entries()) {
    let ok = [];
    try {
      const r = await generate(batch, (phase) => progress({ batch: n + 1, phase }));
      ok = r.ok;
      rejected += r.rejected;
    } catch (err) {
      if (err instanceof LlmError && ['key', 'model', 'quota', 'aborted'].includes(err.kind)) {
        if (!hasQuestions() || err.kind === 'aborted') throw err;
        failed.push(...batches.slice(n).flat().map((w) => w.id));
        return { failed, rejected, error: err.message };
      }
      console.warn(`${label}出題失敗`, err);   // 這一批失敗，其他批繼續
    }
    failed.push(...batch.filter((w) => !ok.includes(w.id)).map((w) => w.id));
    done += batch.length;
    progress({ batch: n + 1, phase: 'done' });
    onReady(batch.filter((w) => ok.includes(w.id)));
  }
  return { failed, rejected };
}
