import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLANK, SLOTS, eraseDigit, filled, pressDigit } from '../src/engine/typing.ts';
import type { Typing } from '../src/engine/typing.ts';

const empty = BLANK;
const typeAll = (keys: string, start: Typing, fromPhoto = false) => [...keys].reduce((t, k) => pressDigit(t.typed, t.slot ?? 'regular', k, fromPhoto), start);

test('three taps fill a price and move to the next empty fuel', () => {
  const after = typeAll('289', { typed: empty, slot: 'regular' });
  assert.equal(after.typed.regular, '289');
  assert.equal(after.slot, 'midgrade');
  assert.equal(typeAll('289', { typed: { ...empty, midgrade: '309' }, slot: 'regular' }).slot, 'premium');
});

test('typing over a finished price starts it again', () => {
  assert.equal(pressDigit({ ...empty, diesel: '359' }, 'diesel', '4', false).typed.diesel, '4');
});

test('digits go into the gaps a photo left, then on to the next gap, then the pad is done', () => {
  let now: Typing = { typed: { ...empty, regular: '2?9', diesel: '???' }, slot: 'regular' };
  now = pressDigit(now.typed, 'regular', '8', true);
  assert.equal(now.typed.regular, '289');
  assert.equal(now.slot, 'diesel');
  now = typeAll('359', now, true);
  assert.equal(now.typed.diesel, '359');
  assert.equal(now.slot, null);
});

test('erasing takes off a digit, a whole price with gaps, or steps back', () => {
  assert.equal(eraseDigit({ ...empty, regular: '28' }, 'regular').typed.regular, '2');
  assert.equal(eraseDigit({ ...empty, regular: '2?9' }, 'regular').typed.regular, '');
  const back = eraseDigit({ ...empty, regular: '289' }, 'midgrade');
  assert.equal(back.slot, 'regular');
  assert.equal(back.typed.regular, '28');
  assert.deepEqual(eraseDigit(empty, 'regular'), { typed: empty, slot: 'regular' });
});

test('with cash prices too, each fuel asks for its card price and then its cash price', () => {
  let now: Typing = { typed: empty, slot: 'regular' };
  for (const key of '309289') now = pressDigit(now.typed, now.slot ?? 'regular', key, false, SLOTS);
  assert.equal(now.typed.regular, '309');
  assert.equal(now.typed.regularCash, '289');
  assert.equal(now.slot, 'midgrade');
  assert.equal(eraseDigit(now.typed, 'midgrade', SLOTS).slot, 'regularCash');
});

test('what was typed is only right with whole prices, and cash a little under the card price', () => {
  assert.deepEqual(filled({ regular: '309', regularCash: '289', diesel: '459' }), { prices: { regular: 3099, diesel: 4599 }, cash: { regular: 2899 }, wrong: null });
  assert.deepEqual(filled({ regular: '309', diesel: '4?9' }).wrong, { slot: 'diesel', why: 'gap' });
  assert.deepEqual(filled({ regular: '309', regularCash: '319' }).wrong, { slot: 'regularCash', why: 'cash' }, 'more than by card');
  assert.deepEqual(filled({ regular: '309', regularCash: '109' }).wrong, { slot: 'regularCash', why: 'cash' }, 'far too little');
  assert.deepEqual(filled({ regularCash: '289' }).wrong, { slot: 'regularCash', why: 'cash' }, 'no card price');
  assert.deepEqual(filled({}), { prices: {}, cash: {}, wrong: null });
});
