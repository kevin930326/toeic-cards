import { profileStorage, profileKey, profileIsCurrent } from './profile-storage.js';
import { randomId } from './device-id.js';
import {stampWord,versionCeiling,birthClock,clockToken,mergeTabWords} from './word-versions.js';
// 資料儲存：所有單字和設定都存在瀏覽器的 localStorage
import { normalizeWord } from './parse.js';
import { readWordList } from './salvage.js';
import { normalizeSetName, sanitizeSets, mergeSets, filterSetWords, scopeIds, UNFILED } from './word-sets.js?v=dictionary-scale-1';

const WORDS_KEY = 'toeic-cards:words';
const SETTINGS_KEY = 'toeic-cards:settings';

const DEFAULT_SETTINGS = {
  theme: 'system',      // 'system' | 'light' | 'dark'
  cardMode: 'zh',       // 'zh'（背面顯示中文）| 'en'（背面顯示英文解釋）
  cardFilter: 'all',    // 'all' | 'unfamiliar'
  accent: 'en-US',      // 發音口音：'en-US' | 'en-GB'
  speechRate: 0.9,      // 發音速度
  llmModel: '',         // Gemini 模型（空白＝用預設）
  llmRpm: 5,            // 每分鐘最多送幾個請求（免費額度保守值）
  autoGenerate: true,   // 新增單字後自動用 AI 生成
  newPerDay: 20,        // 每天最多學幾個新字
  quizScope: 'all',     // 測驗範圍：'all' | 'unfamiliar' | 'hard'（常忘的字）
  quizCount: 10,        // 每次測驗題數
  part5Fresh: false,    // Part 5 每次都出新題目（會用 AI 額度）
  aiPrefetch: true,     // 有金鑰時在背景先準備 AI 題目（Part 5、詞性變化、短文閱讀；只存在這台裝置）
  aiPrefetchDaily: 24,  // 背景備題每天最多幾次請求：12 | 24 | 40
  statsDays: 30,        // 統計頁的期間：7 | 30 | 90
  dailyGoal: 20,        // 每日目標：複習＋測驗合計題數，達標才算打卡
  activeSetId: '',      // 本機目前選的單字集：空字串全部、unfiled 未分類；多選時以逗號串起（a,b）
  examDate: '',         // 多益考試日期 'YYYY-MM-DD'（空字串＝沒設定），用來倒數和建議每天新字數
};

const listeners = new Set();

function readJSON(key, fallback) {
  try {
    const raw = profileStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.warn('讀取資料失敗', key, e);
    return fallback;
  }
}

function writeJSON(key, value) { writeText(key, JSON.stringify(value)); }
function writeText(key, text) {
  try {
    profileStorage.setItem(key, text);
  } catch (e) {
    console.error('儲存資料失敗', key, e);
    throw new Error('瀏覽器儲存空間不足或被封鎖，資料沒有存到。');
  }
}

// ---- 字卡資料損壞 ----
// 讀不出來時不能當成「沒有字卡」，否則下次存檔就把原資料蓋掉。
//   能讀的卡片逐張救回；原文另存一份讓使用者下載；登入的人下次同步會重新下載全部單字
const DAMAGED_KEY = 'toeic-cards:wordsDamaged';
export const REPULL_KEY = 'toeic-cards:repull';
let savedText = profileStorage.getItem(WORDS_KEY);   // 這個分頁上次看到的存檔內容，用來發現別的分頁存過
const loaded = readWordList(savedText);
let damagedText = profileStorage.getItem(DAMAGED_KEY) || '';
if (loaded.damaged) keepDamagedCopy(savedText);
let words = loaded.words;

function keepDamagedCopy(text) {
  damagedText = text;
  const save = () => { profileStorage.setItem(DAMAGED_KEY, text); profileStorage.setItem(REPULL_KEY, 'true'); };
  try { save(); } catch {
    // 空間放不下兩份：改成搬移，搬不成就放回原位
    try { profileStorage.removeItem(WORDS_KEY); save(); savedText = null; } catch {
      try { profileStorage.setItem(WORDS_KEY, text); } catch { /* 記憶體裡還有，提示使用者下載 */ }
    }
  }
}
export function damagedWords() { return damagedText; }
export function discardDamagedWords() {
  profileStorage.removeItem(DAMAGED_KEY);
  damagedText = '';
}
const revisionActor=randomId();
let revisionCounter=Math.max(0,...words.map(versionCeiling),...Object.values(readJSON('toeic-cards:deleted',{})));
function nextRevision(known=0) {revisionCounter=Math.max(revisionCounter,known)+1;return revisionCounter;}
// id → 字卡的對照表：用 id 找字一步完成（原本每次從頭找，複習佇列幾百個字 × 3,000 張卡就很慢）
// words 換成新陣列（刪除、整批取代）時重建；新增時順便加入
let byId = new Map();
function reindex() {
  byId = new Map(words.map((w) => [w.id, w]));
}
reindex();
let settings = { ...DEFAULT_SETTINGS, ...readJSON(SETTINGS_KEY, {}) };
// 第 48 步的開關叫 part5Prefetch（只管 Part 5）；關掉過的人沿用「關閉」
if (settings.part5Prefetch === false && readJSON(SETTINGS_KEY, {}).aiPrefetch === undefined) settings.aiPrefetch = false;
delete settings.part5Prefetch;
const SETS_KEY = 'toeic-cards:wordSets';
let wordSets = sanitizeSets(readJSON(SETS_KEY, []));

// external：變動來自同一個瀏覽器的另一個分頁（那個分頁會負責上傳，這裡只需要更新畫面）
function emit({ external = false } = {}) {
  for (const fn of listeners) fn({ external });
}

// 存字卡：先通知畫面更新，等畫面畫好再存（字卡多時整份轉成文字要幾十毫秒，不要卡在點擊和畫面之間）
//   - 50 毫秒內的多次修改合併成一次存檔
//   - 關閉頁面、切到背景、離開前一定會先存完（flushWords）
//   - 存檔失敗（例如空間不足）時送出 toeic:save-error 事件，由 app.js 顯示提示
//     （用事件而不是新增匯出的函式：舊版快取的 store.js 沒有新函式，匯入它會讓整個網站打不開）
const SAVE_DELAY = 50;
let saveTimer = null;
let wordsDirty = false;
if (loaded.damaged) { wordsDirty = true; saveTimer = setTimeout(flushWords, SAVE_DELAY); }   // 把救回的卡片存成完整的格式

export function flushWords() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!wordsDirty) return true;
  try {
    const { adopted } = mergeStoredWords();   // 別的分頁可能剛存過，先合併才不會整份蓋掉
    const text = JSON.stringify(words);
    writeText(WORDS_KEY, text);
    savedText = text;
    wordsDirty = false;   // 只有存成功才清除；暫時失敗後，離頁／切背景仍可重試。
    if (adopted) emit({ external: true });
    return true;
  } catch (e) {
    window.dispatchEvent(new CustomEvent('toeic:save-error', { detail: { message: e.message } }));
    return false;
  }
}

function saveWords() {
  wordsDirty = true;
  emit();
  if (!saveTimer) saveTimer = setTimeout(flushWords, SAVE_DELAY);
}

// ---- 同一個瀏覽器同時開多個分頁 ----
// 每個分頁各有一份記憶體資料，存檔又是整份寫入，所以存檔前、以及別的分頁存檔後都要先合併。
function mergeStoredWords() {
  const text = profileStorage.getItem(WORDS_KEY);
  if (!text || text === savedText) return { adopted: false, unsaved: false };
  let stored;
  try { stored = JSON.parse(text); } catch { stored = null; }
  if (!Array.isArray(stored)) return { adopted: false, unsaved: false };
  savedText = text;
  const tombs = getTombstones();
  const result = mergeTabWords(stored, words, tombs, getTombRevisions());
  words = result.words;
  revisionCounter = Math.max(revisionCounter, ...words.map(versionCeiling), ...Object.values(tombs));
  reindex();
  return result;
}

function adoptStoredWords() {
  const { adopted, unsaved } = mergeStoredWords();
  if (unsaved) {
    wordsDirty = true;
    if (!saveTimer) saveTimer = setTimeout(flushWords, SAVE_DELAY);
  }
  return adopted;
}

// 目前選的單字集是「這個分頁正在練的範圍」，不跟著別的分頁切換
const storedSettings = () => ({ ...settings, ...readJSON(SETTINGS_KEY, {}), activeSetId: settings.activeSetId });

function adoptOtherTab() {
  if (!profileIsCurrent()) return;   // 帳號已切換，由 profile-storage 重新載入
  const nextSets = mergeSets(wordSets, readJSON(SETS_KEY, []));
  const nextSettings = storedSettings();
  const changed = [
    adoptStoredWords(),
    JSON.stringify(nextSets) !== JSON.stringify(mergeSets([], wordSets)),
    JSON.stringify(nextSettings) !== JSON.stringify(settings),
  ].some(Boolean);
  wordSets = nextSets;
  settings = nextSettings;
  if (changed) emit({ external: true });
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushWords);
  window.addEventListener('toeic:profile-leave', e => { if (!flushWords()) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushWords();
    else adoptOtherTab();   // 在背景被系統凍結時收不到通知，回來時再對一次
  });
  const shared = new Set([WORDS_KEY, SETS_KEY, SETTINGS_KEY].map((key) => profileKey(key)));
  window.addEventListener('storage', (e) => {
    if (e.key === profileKey('toeic-cards:restoreIntent') && e.newValue) {
      // 別的分頁用備份「整份取代」：這裡的舊資料不能再合併回去，直接重新載入
      wordsDirty = false;
      location.reload();
    } else if (shared.has(e.key) && e.newValue !== null) adoptOtherTab();
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// normalizeWord 放在 parse.js（純函式、可單獨測試），這裡轉出去給其他模組用
export { normalizeWord };

function newId() {
  return randomId();
}

export function createWord(word) {
  const n=nextRevision();
  return {
    _rev:{birth:[n,revisionActor],fields:{}},
    id: newId(),
    word: normalizeWord(word),
    phonetic: '',
    pos: '',
    zh: '',
    en: '',
    examples: [],       // [{ en, zh }]
    collocations: [],
    forms: [],
    synonyms: [],
    unfamiliar: false,
    src: {},            // 每個欄位的來源：'dict' | 'freedict' | 'llm' | 'user'
    lookup: {},         // 查詢紀錄，例如 { dictAt: 時間 }
    createdAt: Date.now(),
    updatedAt: n,
  };
}

export function getWords() {
  return words;
}

export function getWord(id) {
  const hit = byId.get(id);
  if (hit && hit.id === id) return hit;
  // 保險：對照表萬一沒跟上（理論上不會），退回逐一尋找並重建
  const found = words.find((w) => w.id === id);
  if (found) reindex();
  return found;
}

export function hasWord(word) {
  const n = normalizeWord(word);
  return words.some((w) => w.word === n);
}

// 回傳 { added, skipped }；skipped 是重複或已存在的字
export function addWords(list, { autoGenerate = true, initialData = new Map() } = {}) {
  const added = [];
  const skipped = [];
  const seen = new Set(words.map((w) => w.word));
  const tombs = getTombstones();   // 只讀一次（原本每加一個字就重新讀一次）
  const revisions = getTombRevisions();
  let tombsChanged = false;
  // 同一批的字時間各差 1 毫秒，讓「新字」照貼上的順序出現在複習裡
  const base = Date.now();
  for (const raw of list) {
    const n = normalizeWord(raw);
    if (!n) continue;
    if (seen.has(n)) {
      skipped.push(n);
      continue;
    }
    seen.add(n);
    const w = createWord(n);
    if (tombs[n]) {   // 刪掉後又加回來
      w._rev.after = supersededDeletion(n, tombs, revisions);
      delete tombs[n];
      tombsChanged = true;
    }
    const prepared = initialData.get(n);
    // 只允許預填內容欄位，id、建立時間與學習進度仍由儲存模組管理。
    if (prepared) for (const key of ['phonetic', 'pos', 'zh', 'en', 'examples', 'collocations', 'forms', 'synonyms', 'src', 'lookup', 'pack']) {
      if (Object.hasOwn(prepared, key)) w[key] = structuredClone(prepared[key]);
    }
    if (!autoGenerate) w.autoGenerate = false;
    w.createdAt = base + added.length;
    words.unshift(w);
    byId.set(w.id, w);
    added.push(w);
  }
  if (tombsChanged) setTombstones(tombs);
  if (added.length) saveWords();
  return { added, skipped };
}

export function updateWord(id, patch) {
  const w = getWord(id);
  if (!w) return null;
  if (patch.word !== undefined) {
    const n = normalizeWord(patch.word);
    if (!n) throw new Error('英文單字不能空白');
    if (n !== w.word && hasWord(n)) throw new Error(`「${n}」已經在字卡裡了`);
    // 改拼字時保留原本的分類；這是同一張卡，不建立第二份進度。
    if (n !== w.word) {
      const now = nextSetTime();
      for (const set of wordSets) {
        if (!set.deleted && set.members[w.word]?.present) {
          set.members[w.word] = { present: false, at: now };
          set.members[n] = { present: true, at: now };
        }
      }
      saveSets(wordSets);
      renameIdentity(w, n);
    }
    patch = { ...patch, word: n };
  }
  Object.assign(w, stampWord(w,patch,nextRevision(versionCeiling(w)),revisionActor));
  saveWords();
  return w;
}

// 雲端和其他裝置以拼字辨認單字，所以改拼字＝刪掉舊拼字＋用新拼字建立（內容與進度照搬）。
// 沒留下舊拼字的刪除紀錄，其他裝置會兩個字都留著。
function renameIdentity(w, nextWord) {
  const tombs = getTombstones();
  const revisions = getTombRevisions();
  const after = supersededDeletion(nextWord, tombs, revisions);
  const n = nextRevision(versionCeiling(w));
  tombs[w.word] = n;
  revisions[w.word] = [n, revisionActor, clockToken(birthClock(w))];
  delete tombs[nextWord];
  setTombRevisions(revisions);
  setTombstones(tombs);
  w._rev = { birth: [nextRevision(), revisionActor], fields: {}, ...(after ? { after } : {}) };
}

// 這個拼字上次被刪除的版本；重新建立時記在卡片上，合併時才知道要取代舊的那一代
function supersededDeletion(word, tombs, revisions) {
  if (tombs[word] === undefined) return null;
  return revisions[word] || [tombs[word], 'legacy'];
}

// 一次更新多個字、只存一次檔（批次處理時比較快）。patches: [[id, patch], ...]
export function updateWords(patches) {
  let changed = 0;
  for (const [id, patch] of patches) {
    const w = getWord(id);
    if (!w) continue;
    Object.assign(w,stampWord(w,patch,nextRevision(versionCeiling(w)),revisionActor));
    changed++;
  }
  if (changed) saveWords();
  return changed;
}

export function deleteWord(id) {
  return deleteWords([id]);
}

// 一次處理選取範圍：單次掃描、單次刪除紀錄寫入、單次畫面通知。
export function deleteWords(ids) {
  const selected = new Set(ids);
  const targets = words.filter(w => selected.has(w.id));
  if (!targets.length) return 0;
  // 留下「刪除紀錄」，同步時其他裝置也會跟著刪掉
  const tombs = getTombstones();
  const revisions=getTombRevisions();
  for (const target of targets) {
    const n=nextRevision(versionCeiling(target));tombs[target.word]=n;
    revisions[target.word]=[n,revisionActor,clockToken(birthClock(target))];
  }
  setTombRevisions(revisions);
  // 寫入失敗時先拋錯，保留目前字卡，不先刪記憶體資料。
  setTombstones(tombs);
  words = words.filter(w => !selected.has(w.id));
  for (const target of targets) byId.delete(target.id);
  saveWords();
  return targets.length;
}

// ---- 刪除紀錄（跨裝置同步用）：{ 單字: 刪除時間 } ----
const TOMB_KEY = 'toeic-cards:deleted';
export function getTombRevisions() {return readJSON('toeic-cards:tombRevisions',{});}
export function setTombRevisions(map) {writeJSON('toeic-cards:tombRevisions',map||{});}
export function getTombstones() {
  return readJSON(TOMB_KEY, {});
}
export function setTombstones(map) {
  writeJSON(TOMB_KEY, map || {});
  revisionCounter=Math.max(revisionCounter,...Object.values(map||{}));
}

export function toggleUnfamiliar(id, value) {
  const w = getWord(id);
  if (!w) return;
  updateWord(id, { unfamiliar: value === undefined ? !w.unfamiliar : !!value });
}

// 匯入備份：整批換掉
export function replaceWords(list) {
  words = Array.isArray(list) ? list : [];
  revisionCounter=Math.max(revisionCounter,...words.map(versionCeiling));
  reindex();
  saveWords();
}

export function replaceSettings(obj) {
  settings = { ...DEFAULT_SETTINGS, ...(obj || {}) };
  writeJSON(SETTINGS_KEY, settings);
  emit();
}

export function getDefaultSettings() {
  return { ...DEFAULT_SETTINGS };
}

export function getSettings() {
  return settings;
}

// 會跨裝置同步的設定（要和 sync-core.js 的 SYNCED_SETTINGS 一致；這裡不 import 它，避免互相依賴）
const SYNCED_KEYS = ['dailyGoal', 'newPerDay', 'cardMode', 'autoGenerate', 'quizScope', 'quizCount', 'part5Fresh', 'examDate'];
const SETTINGS_AT_KEY = 'toeic-cards:settingsAt';

export function updateSettings(patch, { fromSync = false } = {}) {
  settings = storedSettings();   // 先帶入別的分頁剛改的設定，才不會用舊值整份蓋掉
  const changedSynced = SYNCED_KEYS.some((k) => k in patch && patch[k] !== settings[k]);
  settings = { ...settings, ...patch };
  // 記下「要同步的設定」最後修改的時間；從雲端套用時不算本機修改
  if (changedSynced && !fromSync) {try {writeJSON(SETTINGS_AT_KEY, Date.now());}catch { /* 保留待重試時間 */ }}
  try {writeJSON(SETTINGS_KEY, settings);}catch {emit();return false;}
  emit();
}

export function settingsUpdatedAt() {
  return Number(readJSON(SETTINGS_AT_KEY, 0)) || 0;
}
export function setSettingsUpdatedAt(t) {
  writeJSON(SETTINGS_AT_KEY, t);
}

// ---- 自訂單字集：獨立於卡片內容、共用同一張卡的複習進度 ----
export function getSetRecords() { return wordSets; }
export function getWordSets() { return wordSets.filter((s) => !s.deleted); }
// 只留下還存在的單字集，並依選單順序排好，同樣的選擇永遠得到同樣的字串
export function activeSetId() {
  const ids = scopeIds(settings.activeSetId);
  return [UNFILED, ...getWordSets().map((s) => s.id)].filter((id) => ids.includes(id)).join(',');
}
export function scopedWords() { return filterSetWords(words, wordSets, activeSetId()); }

function nextSetTime(records = wordSets) {
  // 同一毫秒連續加入／移出也必須能分辨先後。
  return records.reduce((latest, s) => Object.values(s.members)
    .reduce((t, m) => Math.max(t, m.at + 1), Math.max(latest, s.updatedAt + 1)), Date.now());
}

export function replaceSetRecords(list) {
  saveSets(list);
  emit();
}
// 和已存的合併後再寫，別的分頁剛改的分類不會被蓋掉
function saveSets(list) {
  const next = mergeSets(list, readJSON(SETS_KEY, []));
  writeJSON(SETS_KEY, next);
  wordSets = next;
}

export function mergeSetRecords(list) { replaceSetRecords(mergeSets(wordSets, list)); }

// 「取代備份」是新的本機操作：留下被取代的刪除／移出紀錄，避免下次同步復活。
export function restoreSetRecords(list) {
  const incoming = mergeSets([], list);
  const now = nextSetTime([...wordSets, ...incoming]);
  const restored = new Map(incoming.map((s) => [s.id, s]));
  const ids = new Set([...wordSets, ...incoming].map((s) => s.id));
  replaceSetRecords([...ids].map((id) => {
    const old = wordSets.find((s) => s.id === id);
    const next = restored.get(id);
    const members = Object.create(null);
    for (const word of Object.keys(old?.members || {})) members[word] = { at: now, present: false };
    for (const [word, m] of Object.entries(next?.members || {})) members[word] = { at: now, present: m.present };
    return { ...(next || old), updatedAt: now, deleted: next ? next.deleted : true, members };
  }));
}

function checkedSetName(raw, exceptId = '') {
  const name = normalizeSetName(raw);
  if (!name) throw new Error('請輸入單字集名稱');
  if (name.length > 60) throw new Error('單字集名稱最多 60 個字元');
  if (getWordSets().some((s) => s.id !== exceptId && s.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new Error('已經有同名的單字集，請換個名稱');
  }
  return name;
}

export function createWordSet(raw) {
  const set = { id: newId(), name: checkedSetName(raw), updatedAt: nextSetTime(), deleted: false, members: {} };
  replaceSetRecords([...wordSets, set]);
  return set;
}

export function renameWordSet(id, raw) {
  const name = checkedSetName(raw, id);
  const now = nextSetTime();
  replaceSetRecords(wordSets.map((s) => s.id === id && !s.deleted ? { ...s, name, updatedAt: now } : s));
}

export function deleteWordSet(id) {
  const now = nextSetTime();
  replaceSetRecords(wordSets.map((s) => s.id === id ? { ...s, deleted: true, updatedAt: now } : s));
}

export function assignWordSet(ids, setId, present = true) {
  const set = getWordSets().find((s) => s.id === setId);
  if (!set) throw new Error('請先選擇單字集');
  const selected = new Set(ids);
  const changed = words.filter((w) => selected.has(w.id) && !!set.members[w.word]?.present !== present);
  if (!changed.length) return 0;
  const now = nextSetTime();
  const members = Object.assign(Object.create(null), set.members);
  for (const w of changed) members[w.word] = { at: now, present };
  replaceSetRecords(wordSets.map((s) => s.id === setId ? { ...s, members } : s));
  return changed.length;
}
