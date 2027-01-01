import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byPrice, judge, latestByKey, pricesShown, standing, usualPrice } from '../src/engine/trust.ts';
import type { Shown } from '../src/engine/trust.ts';
import { HOUR, NOW, report } from './helpers.ts';

const USUAL = 2950;

test('nothing posted, nothing shown', () => {
  assert.equal(judge([], 'regular', USUAL), null);
  assert.equal(judge([report(1, { diesel: 3599 })], 'regular', USUAL), null);
  assert.equal(standing(null, NOW), 'none');
});

test('the newest report counts', () => {
  const shown = judge([report(5, { regular: 2999 }), report(1, { regular: 2899 })], 'regular', USUAL);
  assert.equal(shown?.tenths, 2899);
  assert.equal(shown?.reports, 1);
  assert.equal(shown?.odd, false);
});

test('reports within two cents of each other agree', () => {
  assert.equal(judge([report(1, { regular: 2899 }), report(2, { regular: 2899 }), report(3, { regular: 2879 })], 'regular', USUAL)?.reports, 3);
  assert.equal(judge([report(1, { regular: 2899 }), report(2, { regular: 2799 })], 'regular', USUAL)?.reports, 1);
  assert.equal(judge([report(1, { regular: 2899 }), report(30, { regular: 2899 })], 'regular', USUAL)?.reports, 1, 'a day apart is too long to back each other up');
});

test('a lone price far below normal is not trusted until a second report agrees', () => {
  const prank = report(0.1, { regular: 999 });
  const alone = judge([prank], 'regular', USUAL);
  assert.equal(alone?.odd, true);
  assert.equal(standing(alone, NOW), 'unsure');
  const backed = judge([prank, report(0, { regular: 999 })], 'regular', USUAL);
  assert.equal(backed?.odd, false);
  assert.equal(standing(backed, NOW), 'today');
});

test('a discount station and a highway station are not odd', () => {
  assert.equal(judge([report(1, { regular: 2499 })], 'regular', USUAL)?.odd, false);
  assert.equal(judge([report(1, { regular: 3899 })], 'regular', USUAL)?.odd, false);
});

test('one report cannot push aside a price two others just agreed on', () => {
  const settled = [report(1, { regular: 2899 }), report(2, { regular: 2899 })];
  const shown = judge([...settled, report(0, { regular: 2499 })], 'regular', USUAL);
  assert.equal(shown?.tenths, 2899);
  assert.equal(shown?.reports, 2);
  assert.equal(shown?.rival?.tenths, 2499);
});

test('but it can once a second report agrees with it', () => {
  const settled = [report(1, { regular: 2899 }), report(2, { regular: 2899 })];
  const shown = judge([...settled, report(0.2, { regular: 2499 }), report(0, { regular: 2499 })], 'regular', USUAL);
  assert.equal(shown?.tenths, 2499);
  assert.equal(shown?.rival, null);
});

test('an ordinary change of a few cents goes straight through', () => {
  const settled = [report(1, { regular: 2899 }), report(2, { regular: 2899 })];
  assert.equal(judge([...settled, report(0, { regular: 2959 })], 'regular', USUAL)?.tenths, 2959);
});

test('and so does any change once the old price is more than six hours old', () => {
  const settled = [report(8, { regular: 2899 }), report(9, { regular: 2899 })];
  assert.equal(judge([...settled, report(0, { regular: 2499 })], 'regular', USUAL)?.tenths, 2499);
});

test('one key has one voice, and an empty report removes it', () => {
  const first = report(3, { regular: 2899 }, { key: 'same' });
  const second = report(1, { regular: 2949 }, { key: 'same' });
  assert.deepEqual(latestByKey([second, first]), [second]);
  assert.deepEqual(latestByKey([first, second, report(0, {}, { key: 'same' })]), []);
  assert.deepEqual(latestByKey([report(0, {}, { key: 'other' }), first]), [first], "nobody can remove someone else's");
});

test('normal comes from the neighbors once there are four, but they cannot drag it far', () => {
  assert.equal(usualPrice([2899, 2899, 2899], USUAL), USUAL);
  assert.equal(usualPrice([2799, 2899, 2999, 3099], USUAL), 2949);
  assert.equal(usualPrice([999, 999, 999, 999, 999], USUAL), USUAL * 0.75);
  assert.equal(usualPrice([2799, 2899, 2999, 3099], null), 2949);
  assert.equal(usualPrice([], null), null);
});

test('the list runs from today, to older, to unsure, to none', () => {
  const row = (shown: Shown | null, distance: number) => ({ standing: standing(shown, NOW), tenths: shown?.tenths ?? 0, distance });
  const price = (tenths: number, hours: number, odd = false): Shown => ({ tenths, at: NOW - hours * HOUR, reports: 1, odd, rival: null });
  const rows = [row(null, 0.1), row(price(999, 0, true), 1), row(price(2799, 40), 1), row(price(2999, 2), 1), row(price(2899, 2), 5), row(price(2899, 3), 2), row(price(2599, 100), 1), row(null, 0.05)];
  assert.deepEqual(rows.sort(byPrice).map((r) => [r.standing, r.tenths, r.distance]), [
    ['today', 2899, 2],
    ['today', 2899, 5],
    ['today', 2999, 1],
    ['older', 2799, 1],
    ['unsure', 999, 1],
    ['unsure', 2599, 1],
    ['none', 0, 0.05],
    ['none', 0, 0.1],
  ]);
});

test('"still right" repeats only prices that are trusted', () => {
  const shown = { regular: judge([report(1, { regular: 2899 })], 'regular', USUAL), diesel: judge([report(1, { diesel: 999 })], 'diesel', 3600) };
  assert.deepEqual(pricesShown(shown), { prices: { regular: 2899 }, cash: {}, nitro: {} });
});

test('the cash price comes from the newest report that agrees and has one', () => {
  const both = { ...report(3, { regular: 3099 }), cash: { regular: 2899 } };
  const shown = judge([both, report(1, { regular: 3099 })], 'regular', USUAL);
  assert.equal(shown?.cash, 2899, 'someone who only typed the card price takes nothing away');
  assert.deepEqual(pricesShown({ regular: shown }), { prices: { regular: 3099 }, cash: { regular: 2899 }, nitro: {} });
  assert.equal(judge([both, report(1, { regular: 2999 })], 'regular', USUAL)?.cash, undefined, 'a new price needs a new cash price');
});
