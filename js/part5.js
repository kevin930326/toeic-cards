import {currentSavedQuestion} from './question-policy.js';
import {questionEnabled} from './question-reports.js';
// 多益 Part 5 句子填空：用 Gemini 出題，題目存在單字上重複使用
//
// word.part5 = [{ id, sentence, answer, distractors, translation, explanation, at, usedAt }]
//   - 每個字最多存 3 題
//   - 出題時優先用「最久沒考過」的存檔題目；沒有存檔（或選了「出新題目」）才呼叫 Gemini
//   - 錯誤選項優先從使用者字卡裡的其他字挑（同詞性優先），由 Gemini 改成和答案一樣的詞形
//
// 為了不讓使用者乾等（每批要「出題＋覆核」兩次請求）：
//   - 挑字時先挑「已備好、還沒考過」的題目和不熟的字，再挑要 AI 出題的字，最後才重考考過的題目
//   - 第一批只出 5 題，出好就先開考，其餘邊考邊補（onQuestions）
//   - ai-stock.js 會在背景把「還沒考過的題目」補到題數的 3 倍（part5StockNeed／fillPart5）
import { getWord, updateWords } from './store.js';
import { BATCH_SIZE, generateQuestions, generateInBatches, takeSaved } from './ai-questions.js';
import { beginForeground } from './ai-prefetch.js';
import { buildPart5Prompt, PART5_SCHEMA, normalizePart5, pickDistractors, part5Question, pickTargets, pickInTiers, checkMode } from './quiz.js?v=forms-1';

// 被使用者停用的題目不算存題，否則這個字會一直被當成「有題目」而不再出新題
const savedQuestions = (w) => (w.part5 || []).filter((q) => currentSavedQuestion(q) && questionEnabled(part5Question(w, q)));
export function cachedCount(word) {
  return savedQuestions(word).length;
}
// 有還沒考過的存題（背景備好、或上次出了沒用到）
export const hasUnusedPart5 = (w) => savedQuestions(w).some((q) => !q.usedAt);

// 這次要考哪些字：
//   1. 有還沒考過的存題、或不熟而且有存題 → 馬上能考
//   2. 還沒有題目的字 → 要 AI 出題（排在後面，邊考邊補）
//   3. 有存題但都考過了 → 最後才重考，讓單字輪流被考到
// 出新題目（fresh）時每個字都要重出，不分先後
export function pickPart5Targets(targets, count, { fresh = false, rng = Math.random } = {}) {
  if (fresh) return pickTargets('part5', targets, count, rng);
  return pickInTiers('part5', targets, count, [
    (w) => hasUnusedPart5(w) || (w.unfamiliar && cachedCount(w) > 0),
    (w) => !cachedCount(w),
    () => true,
  ], rng);
}

// 一批字：出題 → 覆核 → 存檔（流程見 ai-questions.js）；挑不到三個錯誤選項的字不出題
async function generateBatch(batch, pool, signal, onPhase) {
  const items = batch.map((w) => ({
    word: w,
    target: w.word,
    distractors: pickDistractors(w, pool, 3).map((d) => d.word),
  })).filter((it) => it.distractors.length === 3);
  if (!items.length) return { ok: [], rejected: 0 };
  return generateQuestions(items.map((it) => it.word), {
    field: 'part5', prompt: buildPart5Prompt(items), schema: PART5_SCHEMA, normalize: (raw) => normalizePart5(raw), signal, onPhase,
  });
}

// 從存題挑一題給這次測驗，並記下使用時間：出新題目時用最新的，否則用最久沒考過的
function takeQuestions(words, fresh, now = Date.now()) {
  const questions = [];
  const patches = [];
  for (const t of words) {
    const w = getWord(t.id);
    const taken = w && takeSaved(savedQuestions(w), fresh, now);
    if (!taken) continue;
    questions.push(part5Question(w, taken.question));
    patches.push([w.id, { part5: taken.used }]);
  }
  updateWords(patches);
  return questions;
}

// 準備 Part 5 測驗題目
//   targets：要考的字（用 pickPart5Targets 挑好）；pool：可以當錯誤選項的字
//   fresh：true 時全部重新出題
//   onProgress({ done, total, phase, batch, batches })：生成進度（只算需要呼叫 AI 的字）
//   onQuestions(questions)：每有一批題目可以考就通知一次（已存的題目最先通知），讓畫面不必等全部出完
// 回傳 { questions, failed, rejected, error? }；還沒有任何題目時，金鑰／額度等嚴重錯誤會直接丟出 LlmError
export async function preparePart5(targets, pool, { fresh = false, signal, onProgress, onQuestions } = {}) {
  const end = beginForeground();
  try {
    const need = targets.filter((w) => fresh || !cachedCount(w));
    const all = [];
    const emit = (qs) => { if (qs.length) { all.push(...qs); onQuestions?.(qs); } };
    emit(takeQuestions(targets.filter((w) => !need.includes(w)), false));

    const result = await generateInBatches(need, {
      label: 'Part 5 ',
      generate: (batch, onPhase) => generateBatch(batch, pool, signal, onPhase),
      onReady: (words) => emit(takeQuestions(words, fresh)),
      hasQuestions: () => all.length > 0,
      onProgress,
    });
    return { questions: all, ...result };
  } finally {
    end();
  }
}

// ---- 背景補題（由 ai-stock.js 排程、扣每日額度）----

// 目前範圍還要不要補：還沒考過的題目少於 goal，而且還有沒題目的字 → 回傳下一批要出題的字
export function part5StockNeed(all, targets, goal) {
  if (!checkMode('part5', all, targets).ok) return null;
  const ready = targets.filter(hasUnusedPart5).length;
  if (ready >= Math.min(goal, targets.length)) return null;
  const batch = pickTargets('part5', targets.filter((w) => !cachedCount(w)), BATCH_SIZE);
  return batch.length ? batch : null;
}

export function fillPart5(batch, pool, signal) {
  return generateBatch(batch, pool, signal);
}
