// 共用閱讀內容；翻面字卡用於複習，探索頁直接顯示雙語內容。
import { esc, zhLines } from './ui.js';
import { canSpeak, speakerIcon, speak } from './speech.js';
import { isLookingUp } from './dictionary.js?v=dictionary-scale-1';
import { isGenerating } from './generate.js?v=dictionary-scale-1';
import { wordTokens } from './word-tokens.js';
import { altLineHTML, openAltDialog } from './alt-meaning-ui.js';

// 英文字變成可以點來查的按鈕（字卡、測驗答案、短文共用）；cls 可加額外樣式
export const lookupText = (text, enabled = true, cls = '') => !enabled ? esc(text) : wordTokens(text).map((part) => part.word
  ? `<button class="lookup-token${cls ? ` ${cls}` : ''}" type="button" data-lookup-word="${esc(part.word)}" aria-label="查詢 ${esc(part.text)}">${esc(part.text)}</button>`
  : esc(part.text)).join('');

const chips = (list) => `<p class="chips">${list.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</p>`;

// 可以點來發音的搭配詞（按鈕）
const speakChips = (list) => canSpeak()
  ? `<p class="chips">${list.map((c) => `<button type="button" class="chip chip-speak" data-speak-text="${esc(c)}" aria-label="播放「${esc(c)}」">${esc(c)}<span class="chip-icon" aria-hidden="true">${speakerIcon}</span></button>`).join('')}</p>`
  : chips(list);

const miniSpeak = (text) => canSpeak()
  ? `<button type="button" class="mini-speak" data-speak-text="${esc(text)}" aria-label="播放例句">${speakerIcon}</button>`
  : '';

// 卡片被點一下時：點到發音按鈕就發音，否則翻面（「複習」和「字卡」頁共用）
export function handleCardTap(target, word, flip) {
  const lookup = target.closest('[data-lookup-word]');
  if (lookup) {
    lookup.dispatchEvent(new CustomEvent('toeic:lookup-word', { bubbles: true, detail: { word: lookup.dataset.lookupWord, trigger: lookup } }));
    return;
  }
  const sp = target.closest('[data-speak-text]');
  if (sp) { speak(sp.dataset.speakText); return; }
  if (target.closest('[data-speak]')) { speak(word.word); return; }
  const altAdd = target.closest('[data-alt-add]');
  if (altAdd) { openAltDialog(altAdd.dataset.altAdd, altAdd); return; }   // 「＋ 我背的譯法」不翻面
  if (target.closest('[data-lookup-only="true"]')) return;
  flip();
}

export function backHTML(w, mode, { lookupEnabled = true } = {}) {
  const empty = isLookingUp(w.id) || isGenerating(w.id)
    ? `<p class="back-empty">${isGenerating(w.id) ? 'AI 生成中…' : '查字典中…'}</p>`
    : mode === 'both' ? '<p class="hint-text">尚無中文詞義，可用「編輯內容」補充。</p>'
      : '<p class="back-empty">還沒有資料<br><span>點下方「編輯」手動填寫</span></p>';
  const lines = zhLines(w.zh);
  const inlinePos = lines.some((l) => l.pos);
  const zhHTML = () => `${mode !== 'both' && !inlinePos && w.pos ? `<p class="back-pos">${esc(w.pos)}</p>` : ''}
         <div class="back-zh ${lines.length > 1 ? 'multi' : ''}">${lines.map((l) => `
           <p>${l.pos || (mode === 'both' && !inlinePos && w.pos) ? `<span class="zh-pos">${esc(l.pos || w.pos)}</span>` : ''}${esc(l.text)}</p>`).join('')}</div>${w.id ? altLineHTML(w) : ''}`;
  const enHTML = () => `${w.pos ? `<p class="back-pos">${esc(w.pos)}</p>` : ''}<p class="back-en">${lookupText(w.en, lookupEnabled)}</p>`;
  // 目前模式的內容還沒有、另一種有時，先顯示另一種並註明，不要整張空白（例如英文版但只查到中文）
  const fallbackNote = (text) => `<p class="back-fallback hint-text">${text}</p>`;
  let main;
  if (mode === 'both') main = lines.length ? zhHTML() : empty;
  else if (mode === 'zh') main = lines.length ? zhHTML() : w.en ? `${fallbackNote('還沒有中文意思，先顯示英文解釋')}${enHTML()}` : empty;
  else main = w.en ? enHTML() : lines.length ? `${fallbackNote('還沒有英文解釋，先顯示中文意思')}${zhHTML()}` : empty;
  if (mode === 'both') main = `<div class="explore-definition"><h3>中文詞義</h3>${main}</div>
    <div class="explore-definition"><h3>英文解釋</h3>${w.en ? `<p class="back-en" lang="en">${w.pos ? `<span class="zh-pos">${esc(w.pos)}</span>` : ''}${lookupText(w.en, lookupEnabled)}</p>` : '<p class="hint-text">尚無英文解釋，可用「編輯內容」補充。</p>'}</div>`;
  const extras = [];
  if (w.examples.length) {
    extras.push(`<div class="extra"><h3>例句</h3>${w.examples.map((e) => `
      <p class="ex-en">${lookupText(e.en, lookupEnabled)}${miniSpeak(e.en)}</p>${e.zh ? `<p class="ex-zh">${esc(e.zh)}</p>` : ''}`).join('')}</div>`);
  }
  if (w.collocations.length) extras.push(`<div class="extra"><h3>常見搭配</h3>${speakChips(w.collocations)}</div>`);
  if (w.forms.length || w.synonyms.length) {
    extras.push(`<div class="extra">
      ${w.forms.length ? `<h3>詞性變化</h3>${chips(w.forms)}` : ''}
      ${w.synonyms.length ? `<h3>同義詞</h3>${chips(w.synonyms)}` : ''}
    </div>`);
  }
  return `<div class="back-main">${main}</div>${extras.length ? `<div class="extras">${extras.join('')}</div>` : ''}`;
}

// 一張完整的卡片（含正反面）。corner：正面左上角的小字
export function flashcardHTML(w, { flipped, mode, corner, hint = '點一下翻面', lookupEnabled = true, lookupOnly = false, showUnfamiliar = true }) {
  return `
    <div class="flashcard ${flipped ? 'is-flipped' : ''} " id="card"
      role="group" aria-roledescription="可翻面的單字卡" tabindex="0" data-word="${esc(w.word)}" data-lookup-only="${lookupOnly}" aria-label="${esc(w.word)}，${lookupOnly ? '點字查詢模式' : flipped?'背面，按空白鍵翻面':'正面，按空白鍵翻面'}">
      <div class="card-face card-front" aria-hidden="${flipped}" ${flipped?'inert':''}>
        <span class="card-corner">${esc(corner)}</span>
        ${w.unfamiliar && showUnfamiliar ? '<span class="stamp">不熟</span>' : ''}
        <p class="headword">${esc(w.word)}</p>
        ${w.phonetic ? `<p class="phonetic">${esc(w.phonetic)}</p>` : ''}
        ${canSpeak() ? `<button class="icon-btn speak-btn" type="button" data-speak aria-label="播放 ${esc(w.word)} 的發音" title="發音">${speakerIcon}</button>` : ''}
        <button class="hint card-flip" type="button" aria-label="翻到背面">${esc(hint)}</button>
      </div>
      <div class="card-face card-back" aria-hidden="${!flipped}" ${!flipped?'inert':''}>
        <span class="card-corner">${esc(w.word)}</span>
        ${backHTML(w, mode, { lookupEnabled })}
        ${lookupOnly?'':'<button class="hint card-flip" type="button">翻回正面</button>'}
      </div>
    </div>`;
}
export function setCardFlipped(card,flipped) {
  if(!card)return;
  card.classList.toggle('is-flipped',flipped);
  const front=card.querySelector('.card-front'),back=card.querySelector('.card-back');
  front.inert=flipped;back.inert=!flipped;
  if((flipped?front:back).contains(document.activeElement))card.focus({preventScroll:true});
  front.setAttribute('aria-hidden',String(flipped));back.setAttribute('aria-hidden',String(!flipped));
  card.setAttribute('aria-label',`${card.dataset.word}，${flipped?'背面':'正面'}，按空白鍵翻面`);
}

// 滑卡時浮現的「會／不熟」標籤（放在卡片外層，翻面時才不會跟著鏡像）
export const swipeLabelsHTML = `
  <div class="swipe-label swipe-good" aria-hidden="true">會 ✓</div>
  <div class="swipe-label swipe-again" aria-hidden="true">✗ 不熟</div>`;

export function modeToggleHTML(cardMode) {
  return `
    <div class="segmented" role="radiogroup" aria-label="背面顯示">
      <label class="seg"><input type="radio" name="mode" value="zh" ${cardMode === 'zh' ? 'checked' : ''}><span>中文</span></label>
      <label class="seg"><input type="radio" name="mode" value="en" ${cardMode === 'en' ? 'checked' : ''}><span>English</span></label>
    </div>`;
}
