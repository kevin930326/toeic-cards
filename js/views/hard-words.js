// 「常忘的字」專區：集中讀一直忘的字，再針對它們測驗。只閱讀，不評分、不改複習排程。
import { scopedWords, activeSetId, updateSettings, subscribe } from '../store.js';
import { esc, openEditor, zhLines } from '../ui.js';
import { speak, canSpeak, speakerIcon } from '../speech.js';
import { backHTML } from '../cardview.js?v=dictionary-scale-1';
import { setScopeHTML, bindSetScope } from '../set-ui.js?v=dictionary-scale-1';
import { hardWords, againLabel, HARD_AGAINS, HARD_LAPSES, GRADUATE_REPS } from '../hard-words.js';

const CHUNK = 20;   // 一次只列 20 個：太多反而讀不完，也避免一次畫太多

export function renderHardWords(root) {
  const opened = new Set();   // 展開中的字；資料更新重畫時保留
  let limit = CHUNK;
  let scope = activeSetId();

  function itemHTML(w) {
    const { lapses = 0, reps = 0 } = w.srs;
    const open = opened.has(w.id);
    return `<li class="panel hard-item"><button class="hard-toggle" type="button" data-id="${esc(w.id)}" aria-expanded="${open}">
        <span class="hard-word" lang="en">${esc(w.word)}</span>
        <span class="hard-meaning">${esc(zhLines(w.zh)[0]?.text || '尚無中文')}</span>
        <span class="hard-count">按過不熟 ${againLabel(w.srs)}${lapses ? `・學會又忘 ${Number(lapses)} 次` : ''}・連續答會 ${Math.min(Number(reps) || 0, GRADUATE_REPS)}/${GRADUATE_REPS}</span>
      </button>${open ? detailHTML(w) : ''}</li>`;
  }
  const detailHTML = (w) => `<div class="hard-detail explore-reading">
      <div class="hard-tools">${canSpeak() ? `<button class="btn btn-ghost btn-sm" type="button" data-say="${esc(w.word)}">${speakerIcon} 發音</button>` : ''}
        <button class="btn btn-ghost btn-sm" type="button" data-edit="${esc(w.id)}">編輯內容</button></div>
      ${backHTML(w, 'both')}</div>`;

  function draw() {
    if (scope !== activeSetId()) { scope = activeSetId(); limit = CHUNK; opened.clear(); }
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const focusId = active?.dataset.id;
    const words = hardWords(scopedWords());
    const rest = words.length - limit;
    root.innerHTML = `<section class="page page-hard">
      <p class="eyebrow">FOCUS ON WEAK SPOTS</p><h1 class="page-title">常忘的字</h1>
      <p class="hint-text">按過「不熟」${HARD_AGAINS} 次以上，或學會後又忘記 ${HARD_LAPSES} 次以上的字。複習時連續答「會」${GRADUATE_REPS} 次就會離開這裡。</p>
      ${setScopeHTML()}
      ${words.length ? `<div class="hard-head"><p><strong id="hardCount">${words.length}</strong> 個字，最常忘的排前面</p>
          <button class="btn btn-primary" type="button" id="hardQuiz">用這些字測驗</button></div>
        <p class="hint-text">一直忘的字，光重複翻卡效果有限。點開讀例句和搭配詞，把字記在句子裡，再去測驗。</p>
        <ul class="hard-list">${words.slice(0, limit).map(itemHTML).join('')}</ul>
        ${rest > 0 ? `<button class="btn btn-ghost" type="button" id="hardMore">顯示更多（還有 ${rest} 個）</button>` : ''}`
      : `<div class="empty-state"><h2 class="empty-title">目前沒有常忘的字</h2><p>${scopedWords().length ? '很好！複習時一直按「不熟」的字會自動出現在這裡。' : '這個範圍還沒有字卡，可以切換單字集或到單字庫加入單字。'}</p>
          <a class="btn btn-primary" href="#/review">今日複習</a></div>`}
      <p class="hint-text">在這裡閱讀不會更動複習排程，也不計入每日目標。</p>
    </section>`;
    bindSetScope(root);
    root.querySelector('#hardMore')?.addEventListener('click', () => {
      const first = limit;
      limit += CHUNK;
      draw();
      root.querySelectorAll('.hard-toggle')[first]?.focus();
    });
    root.querySelector('#hardQuiz')?.addEventListener('click', () => {
      updateSettings({ quizScope: 'hard' });
      location.hash = '#/quiz';
    });
    if (focusId) root.querySelector(`.hard-toggle[data-id="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
  }

  function onClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('.hard-toggle')) {
      // 只更新這一張，不整頁重畫，捲動位置才不會跳
      const word = scopedWords().find((w) => w.id === button.dataset.id);
      if (!word) return;
      const open = !opened.has(word.id);
      if (open) opened.add(word.id); else opened.delete(word.id);
      button.setAttribute('aria-expanded', String(open));
      if (open) button.insertAdjacentHTML('afterend', detailHTML(word));
      else button.nextElementSibling?.remove();
    } else if (button.dataset.say) speak(button.dataset.say);
    else if (button.dataset.speakText) speak(button.dataset.speakText);
    else if (button.dataset.edit) openEditor(button.dataset.edit);
  }
  draw();
  root.addEventListener('click', onClick);
  const unsub = subscribe(draw);
  return () => { unsub(); root.removeEventListener('click', onClick); };
}
