import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eraseDigit, pressDigit } from '../src/engine/typing.ts';
import type { Typed, Typing } from '../src/engine/typing.ts';

const empty: Typed = { regular: '', midgrade: '', premium: '', diesel: '' };
const typeAll = (keys: string, start: Typing, fromPhoto = false) => [...keys].reduce((t, k) => pressDigit(t.typed, t.fuel ?? 'regular', k, fromPhoto), start);

test('three taps fill a price and move to the next empty fuel', () => {
  const after = typeAll('289', { typed: empty, fuel: 'regular' });
  assert.equal(after.typed.regular, '289');
  assert.equal(after.fuel, 'midgrade');
  assert.equal(typeAll('289', { typed: { ...empty, midgrade: '309' }, fuel: 'regular' }).fuel, 'premium');
});

test('typing over a finished price starts it again', () => {
  assert.equal(pressDigit({ ...empty, diesel: '359' }, 'diesel', '4', false).typed.diesel, '4');
});

test('digits go into the gaps a photo left, then on to the next gap, then the pad is done', () => {
  let now: Typing = { typed: { ...empty, regular: '2?9', diesel: '???' }, fuel: 'regular' };
  now = pressDigit(now.typed, 'regular', '8', true);
  assert.equal(now.typed.regular, '289');
  assert.equal(now.fuel, 'diesel');
  now = typeAll('359', now, true);
  assert.equal(now.typed.diesel, '359');
  assert.equal(now.fuel, null);
});

test('erasing takes off a digit, a whole price with gaps, or steps back', () => {
  assert.equal(eraseDigit({ ...empty, regular: '28' }, 'regular').typed.regular, '2');
  assert.equal(eraseDigit({ ...empty, regular: '2?9' }, 'regular').typed.regular, '');
  const back = eraseDigit({ ...empty, regular: '289' }, 'midgrade');
  assert.equal(back.fuel, 'regular');
  assert.equal(back.typed.regular, '28');
  assert.deepEqual(eraseDigit(empty, 'regular'), { typed: empty, fuel: 'regular' });
});
