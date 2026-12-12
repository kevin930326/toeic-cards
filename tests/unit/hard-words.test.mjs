import { test } from 'node:test';
import assert from 'node:assert/strict';
import { againCount, isHard, hardWords, againLabel, wordsInQuizScope } from '../../js/hard-words.js';
import { grade } from '../../js/srs.js';

const NOW = new Date(2026, 11, 13, 15).getTime();
const after = (...ratings) => ratings.reduce((srs, r, i) => grade(srs, r, NOW + i * 1000), null);
const word = (id, srs, extra = {}) => ({ id, word: id, srs, unfamiliar: false, ...extra });

test('按不熟的次數可以從 ease 反推，答會不影響', () => {
  assert.equal(againCount(null), 0);
  assert.equal(againCount(after('good', 'good')), 0);
  assert.equal(againCount(after('again', 'again', 'good', 'again')), 3);
  assert.equal(againLabel(after('again', 'good')), '1 次');
  assert.equal(againLabel(after(...Array(9).fill('again'))), '6 次以上');
});

test('不熟 3 次或學會又忘記 2 次才算常忘；新字不算', () => {
  assert.equal(isHard(word('new', null)), false);
  assert.equal(isHard(word('two', after('again', 'again'))), false);
  assert.equal(isHard(word('three', after('again', 'again', 'again'))), true);
  assert.equal(isHard(word('relapse', after('good', 'again', 'good', 'again'))), true);
});

test('連續答會 4 次離開，之後再忘會回來', () => {
  const bad = ['again', 'again', 'again'];
  assert.equal(isHard(word('a', after(...bad, 'good', 'good', 'good'))), true);
  assert.equal(isHard(word('a', after(...bad, 'good', 'good', 'good', 'good'))), false);
  assert.equal(isHard(word('a', after(...bad, 'good', 'good', 'good', 'good', 'again'))), true);
});

test('最常忘的排前面；測驗範圍共用同一份規則，不認得的值當成全部', () => {
  const words = [word('three', after('again', 'again', 'again')), word('ok', after('good'), { unfamiliar: true }),
    word('five', after(...Array(5).fill('again')))];
  assert.deepEqual(hardWords(words).map((w) => w.id), ['five', 'three']);
  assert.deepEqual(wordsInQuizScope(words, 'hard').map((w) => w.id), ['five', 'three']);
  assert.deepEqual(wordsInQuizScope(words, 'unfamiliar').map((w) => w.id), ['ok']);
  assert.equal(wordsInQuizScope(words, 'x').length, 3);
});

test('匯入的舊資料缺欄位不會出錯', () => {
  assert.equal(isHard(word('x', {})), false);
  assert.equal(isHard(word('x', { lapses: 3 })), true);
});
