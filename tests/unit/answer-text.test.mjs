import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { shortMeaning, dictionaryMeaning, wordForMeaning, validTranslations, buildTranslatePrompt } from '../../js/answer-text.js';
import { firstMeaning } from '../../js/quiz.js';

test('選項意思只取第一個詞性、最多三個意思，並帶上詞性', () => {
  assert.equal(shortMeaning([{ pos: '', text: '口頭的' }], 'adj.'), 'adj. 口頭的');
  assert.equal(shortMeaning([{ pos: 'v.', text: '核准；批准；贊成；同意' }, { pos: 'n.', text: '別的' }]), 'v. 核准；批准；贊成');
  assert.equal(shortMeaning([{ pos: '', text: '[電] 電路' }, { pos: 'n.', text: '巡迴' }]), 'n. 巡迴');
  assert.equal(shortMeaning([]), '');
});

test('字典的字列出前兩個不同詞性，vt. 和 vi. 算同一個', () => {
  assert.equal(dictionaryMeaning([{ pos: 'n.', text: '進位；射程' }, { pos: 'vt.', text: '攜帶' }, { pos: 'vi.', text: '搬運' }]), 'n. 進位；射程／vt. 攜帶');
  assert.equal(dictionaryMeaning([{ pos: '', text: '費用' }], 'n.'), 'n. 費用');
});

test('聽力選項可以找回英文字，同義時優先同詞性', () => {
  const words = [{ word: 'ban', pos: 'n.', zh: '禁止' }, { word: 'forbid', pos: 'v.', zh: '禁止' }, { word: 'fee', pos: 'n.', zh: 'n. 費用' }];
  assert.equal(wordForMeaning('費用', words, firstMeaning), 'fee');
  assert.equal(wordForMeaning('禁止', words, firstMeaning, 'v.'), 'forbid');
  assert.equal(wordForMeaning('沒有', words, firstMeaning), '');
});

test('AI 翻譯數量不對或不是中文就整批不用', () => {
  assert.deepEqual(validTranslations({ translations: [' 費用 ', '公司'] }, 2), ['費用', '公司']);
  assert.equal(validTranslations({ translations: ['費用'] }, 2), null);
  assert.equal(validTranslations({ translations: ['費用', 'company'] }, 2), null);
  assert.equal(validTranslations(null, 1), null);
  assert.match(buildTranslatePrompt(['a "b"']), /exactly 1 items/);
});

test('單字包每一句英文解釋都有翻譯', () => {
  const dir = new URL('../../data/packs/', import.meta.url);
  const { items } = JSON.parse(readFileSync(new URL('toeic-1000-en-zh.json', dir), 'utf8'));
  const missing = readdirSync(new URL('toeic-1000/', dir)).flatMap((f) =>
    JSON.parse(readFileSync(new URL(`toeic-1000/${f}`, dir), 'utf8')).entries).filter((e) => !items[e.en]);
  assert.deepEqual(missing.map((e) => e.word), []);
});
