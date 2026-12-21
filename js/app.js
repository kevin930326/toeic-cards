import { profileStorage } from './profile-storage.js';
import {initStorageNotice} from './storage-notice.js';
// 主程式：依網址的 #/xxx 切換頁面
import { getWords, getSettings, updateSettings, subscribe, damagedWords } from './store.js';
import { renderReview, reviewBadgeCount } from './views/review.js?v=exam-1';
import { renderFreeCards } from './views/free-cards.js?v=dictionary-scale-1';
import { renderHardWords } from './views/hard-words.js';
import { renderCards } from './views/cards.js?v=perf-1';
import { renderQuiz } from './views/quiz.js?v=ai-stock-1';
import { initAiStock } from './ai-stock.js';
import { renderReading } from './views/reading.js?v=ai-stock-1';
import { renderStats } from './views/stats.js?v=review-fixes-1';
import { pruneMistakes } from './mistakes.js';
import { onLogChange, todayProgress, getLog, currentGoal } from './log.js';
import { streak } from './stats.js?v=stats-progress-1';
import { dayKey } from './srs.js';
import { toast } from './ui.js';
import { initPWA } from './pwa.js';
import { initSync } from './sync.js';
import { hasApiKey } from './llm.js';
import { renderWords } from './views/words.js?v=tour-overlap-1';
import { renderSettings } from './views/settings.js?v=ai-stock-1';
import { renderHelp } from './views/help.js?v=tour-overlap-1';
import { initOnboarding } from './onboarding.js?v=tour-overlap-1';
import { lookupMissing } from './dictionary.js?v=dictionary-scale-1';
import { onRateWait } from './llm.js';
import { setWaiting, generateMissing } from './generate.js?v=dictionary-scale-1';
import { initWordLookup } from './word-lookup.js?v=tour-overlap-1';

const routes = {
  review: renderReview,
  free: renderFreeCards,
  hard: renderHardWords,
  cards: renderCards,
  quiz: renderQuiz,
  reading: renderReading,
  stats: renderStats,
  words: renderWords,
  settings: renderSettings,
  help: renderHelp,
};

const view = document.getElementById('view');
initStorageNotice();
initWordLookup();
let cleanup = null;

function currentRoute() {
  const name = location.hash.replace(/^#\/?/, '').split('?')[0];
  return routes[name] ? name : 'review';
}

const pageFadeOff = matchMedia('(prefers-reduced-motion: reduce), (max-width: 720px), (pointer: coarse)');

function render(animate = false) {
  const name = currentRoute();
  if (cleanup) cleanup();
  cleanup = routes[name](view) || null;
  // 換頁時輕輕淡入（只動 opacity；同頁重畫不會重播）。用 Web Animations，不必強制重新排版。
  // 手機不做：整頁淡入要先把整頁畫成一張圖層，長頁面在手機上反而會卡一下
  if (animate && !pageFadeOff.matches) view.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2, .7, .2, 1)' });
  document.querySelectorAll('a[data-route]').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === name);
    if (a.dataset.route === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.getElementById('reviewNav').classList.toggle('active', ['review', 'free', 'hard'].includes(name));
  for (const link of document.querySelectorAll('#reviewChoices a')) {
    if (link.hash === `#/${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  closeReviewChoices();
}

// 字卡在背景存檔失敗（例如瀏覽器空間不足）時提示，不然使用者不知道資料沒存到
window.addEventListener('toeic:save-error', (e) => toast(e.detail?.message || '資料沒有存到', 'error'));

function closeReviewChoices() {
  document.getElementById('reviewChoices').hidden = true;
  document.getElementById('reviewMenuToggle').setAttribute('aria-expanded', 'false');
}
document.getElementById('reviewMenuToggle').addEventListener('click', () => {
  const panel = document.getElementById('reviewChoices');
  panel.hidden = !panel.hidden;
  document.getElementById('reviewMenuToggle').setAttribute('aria-expanded', String(!panel.hidden));
});
document.getElementById('reviewChoices').addEventListener('click', e => { if (e.target.closest('a')) closeReviewChoices(); });
document.getElementById('reviewNav').addEventListener('keydown', e => {
  // 選單中的方向鍵與文字鍵不能穿透到複習評分或自由換字。
  if (!document.getElementById('reviewChoices').hidden && e.key !== 'Escape') e.stopPropagation();
});
document.addEventListener('click', e => { if (!e.target.closest('#reviewNav')) closeReviewChoices(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('reviewChoices').hidden) {
    closeReviewChoices(); document.getElementById('reviewMenuToggle').focus();
  }
});

// ---- 深色模式 ----
const media = window.matchMedia('(prefers-color-scheme: dark)');

export function applyTheme() {
  const t = getSettings().theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : media.matches;
}

document.getElementById('themeToggle').addEventListener('click', () => {
  updateSettings({ theme: isDark() ? 'light' : 'dark' });
  applyTheme();
});
media.addEventListener('change', applyTheme);
subscribe(applyTheme);

// 導覽列「複習」旁邊顯示今天還有幾張
function updateBadge() {
  const el = document.getElementById('reviewBadge');
  const n = reviewBadgeCount();
  el.textContent = n > 99 ? '99+' : String(n);
  el.hidden = n === 0;
}
subscribe(updateBadge);
// 單字被刪掉時，錯題本裡相關的題目也一起清掉
// （字卡資料損壞、還沒處理完時先不清，那些字可能會從備份或雲端補回來）
subscribe(() => { if (!damagedWords()) pruneMistakes(getWords().map((w) => w.id)); });

// 達成每日目標時跳出慶祝訊息（每天只跳一次；復原到目標以下再達標也不會重複）
const CELEBRATED_KEY = 'toeic-cards:celebrated';
onLogChange(() => {
  const t = todayProgress();
  if (!t.met) return;
  const today = dayKey(Date.now());
  let last = '';
  try { last = profileStorage.getItem(CELEBRATED_KEY) || ''; } catch (e) { /* 讀不到就當作還沒慶祝 */ }
  if (last === today) return;
  try { profileStorage.setItem(CELEBRATED_KEY, today); } catch (e) { /* 寫不進去頂多再跳一次 */ }
  const days = streak(getLog(), Date.now(), currentGoal()).days;
  toast(`🎉 今日目標達成！連續打卡 ${days} 天`, 'success');
});

window.addEventListener('hashchange', () => { render(true); updateBadge(); });
// 複習數字也會隨時間改變（「不熟」的字 10 分鐘後到期），每分鐘更新一次
setInterval(updateBadge, 60000);
applyTheme();
render();
updateBadge();
initOnboarding();
lookupMissing();
onRateWait(setWaiting);

// 跨裝置同步（有設定 Firebase、而且登入過才會連線）
initSync();

// 有金鑰時在背景先準備 AI 題目（Part 5、詞性變化、下一篇短文），點進去不用等（設定可關閉，每天有上限）
initAiStock();

// PWA：離線使用、安裝到主畫面。重新連上網路時，補查字典、繼續 AI 生成
initPWA({
  onBackOnline: () => {
    toast('已重新連上網路');
    lookupMissing();
    if (hasApiKey() && getSettings().autoGenerate) generateMissing({ automatic: true });
  },
});
