import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLANK, eraseDigit, filled, pressDigit, slotsWith, swapped } from '../src/engine/typing.ts';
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
  const slots = slotsWith(['cash']);
  let now: Typing = { typed: empty, slot: 'regular' };
  for (const key of '309289') now = pressDigit(now.typed, now.slot ?? 'regular', key, false, slots);
  assert.equal(now.typed.regular, '309');
  assert.equal(now.typed.regularCash, '289');
  assert.equal(now.slot, 'midgrade');
  assert.equal(eraseDigit(now.typed, 'midgrade', slots).slot, 'regularCash');
});

test('with only the Nitro prices of a sign in sight, those are asked for one after another', () => {
  const slots = slotsWith(['nitro']);
  let now: Typing = { typed: empty, slot: 'regularNitro' };
  for (const key of '284') now = pressDigit(now.typed, now.slot ?? 'regular', key, false, slots);
  assert.deepEqual([now.typed.regularNitro, now.slot], ['284', 'midgradeNitro']);
});

test('what was typed is only right with whole prices, and the lower ones a little under the normal ones', () => {
  const none = { prices: {}, cash: {}, nitro: {}, wrong: null };
  assert.deepEqual(filled({ regular: '309', regularCash: '289', diesel: '459' }), { ...none, prices: { regular: 3099, diesel: 4599 }, cash: { regular: 2899 } });
  assert.deepEqual(filled({ regular: '309', diesel: '4?9' }).wrong, { slot: 'diesel', why: 'gap' });
  assert.deepEqual(filled({ regular: '309', regularCash: '319' }).wrong, { slot: 'regularCash', why: 'over' }, 'more than by card');
  assert.deepEqual(filled({ regular: '309', regularCash: '109' }).wrong, { slot: 'regularCash', why: 'over' }, 'far too little');
  assert.deepEqual(filled({ regularCash: '289' }).wrong, { slot: 'regularCash', why: 'alone' }, 'no card price');
  assert.deepEqual(filled({ regular: '309', regularNitro: '294', dieselNitro: '444' }), { ...none, prices: { regular: 3099 }, nitro: { regular: 2949, diesel: 4449 } }, 'a sign that takes turns can show just this one');
  assert.deepEqual(filled({ regular: '309', regularNitro: '309' }).wrong, { slot: 'regularNitro', why: 'over' });
  // Kept on the phone by a copy of the page from before there were cash or Nitro prices.
  assert.deepEqual(filled({ regular: '309', midgrade: '', premium: '', diesel: '' }), { ...none, prices: { regular: 3099 } });
  assert.deepEqual(filled({}), none);
});

test('prices that turn out to be the ones with Nitro move over', () => {
  const typed = swapped({ ...empty, regular: '294', diesel: '444' }, 'nitro');
  assert.deepEqual([typed.regular, typed.regularNitro, typed.diesel, typed.dieselNitro], ['', '294', '', '444']);
});
