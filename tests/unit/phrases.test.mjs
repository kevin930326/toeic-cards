import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findPhrases } from '../../js/phrases.js';
import { PHRASE_ENTRIES } from '../../js/phrase-extra.js';
import { wordTokens } from '../../js/word-tokens.js';
import { dictionaryShard } from '../../js/dictionary-data.js';

const root = new URL('../../data/dict/', import.meta.url);
const raw = JSON.parse(fs.readFileSync(new URL('phrases-v1.json', root)));
const data = { phrases: new Set(raw.phrases.split('\n')), forms: raw.forms };

// 用和畫面相同的切字規則，模擬點句子裡的某個字
function at(sentence, word, options = data) {
  const tokens = [];
  let gap = '';
  for (const part of wordTokens(sentence)) {
    if (part.word) { tokens.push({ word: part.word, joined: tokens.length > 0 && /^\s+$/.test(gap) }); gap = ''; } else gap += part.text;
  }
  return findPhrases(tokens, tokens.findIndex((t) => t.word === word), options);
}

test('點片語裡任何一個字都找得到，變化形對應到原形', () => {
  for (const word of ['carried', 'out']) assert.deepEqual(at('The team carried out the plan.', word), ['carry out']);
  assert.deepEqual(at('She is in charge of the project.', 'charge'), ['in charge of']);
  assert.deepEqual(at('We look forward to your reply.', 'forward'), ['look forward to']);
  assert.ok(at('Please sign up for the workshop.', 'sign').includes('sign up for'));
  assert.ok(at('The price is based on size.', 'based').includes('based on'));
});

test('只列包含被點字的片語，標點隔開的不算', () => {
  assert.deepEqual(at('She is in charge of the project.', 'project'), []);
  assert.deepEqual(at('Carry, out of habit.', 'carry'), []);
});

test('字面組合與沒幫助的片語不顯示', () => {
  for (const [sentence, word] of [['a person traveling in a vehicle', 'a'], ['We want to go.', 'want'], ['one of the rooms', 'one'], ['It is the same.', 'same']]) {
    assert.deepEqual(at(sentence, word), [], sentence);
  }
});

test('所有格對應 one\'s、認得自己收藏的片語、最多三個', () => {
  const custom = { phrases: new Set(["do one's best", 'a b', 'b c', 'b c d', 'x a b', 'z x a b']), forms: {} };
  assert.deepEqual(at('Please do your best today.', 'best', custom), ["do one's best"]);
  assert.deepEqual(at('the annual report', 'annual', { ...custom, own: new Set(['annual report']) }), ['annual report']);
  assert.ok(at('z x a b c d', 'b', custom).length <= 3);
});

test('清單裡每個片語字典都查得到中文', () => {
  const chunks = new Map();
  for (const phrase of data.phrases) {
    const key = dictionaryShard(phrase);
    if (!chunks.has(key)) chunks.set(key, JSON.parse(fs.readFileSync(new URL(`extended-v1/${key}.json`, root))));
    assert.ok(Object.hasOwn(PHRASE_ENTRIES, phrase) || chunks.get(key)[phrase]?.t, phrase);
  }
  for (const [phrase, entry] of Object.entries(PHRASE_ENTRIES)) assert.match(entry.t, /^[a-z]+\. [^a-z]*[㐀-鿿]/, phrase);
});
