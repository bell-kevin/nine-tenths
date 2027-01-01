import assert from 'node:assert/strict';
import { test } from 'node:test';
import { againstAverage, ageText, fromDigits, isPrice, plainPrice, signText, toDigits } from '../src/engine/prices.ts';

test('three digits become a price that ends in nine tenths', () => {
  assert.equal(fromDigits('289'), 2899);
  assert.equal(fromDigits('100'), 1009);
  assert.equal(fromDigits('28'), null);
  assert.equal(fromDigits('2890'), null);
  assert.equal(fromDigits('012'), null, 'twelve cents is a slip');
  assert.equal(toDigits(2899), '289');
});

test('a price shows the way the sign does', () => {
  assert.deepEqual(signText(2899), ['2.89', '9']);
  assert.deepEqual(signText(3000), ['3.00', ''], 'a sign in whole cents has no small digit');
  assert.equal(plainPrice(2899), '$2.89');
});

test('nonsense is not a price', () => {
  for (const bad of [0, -1, 28.5, NaN, Infinity, 99999, '2899', null]) assert.equal(isPrice(bad), false, String(bad));
});

test('comparisons with the average are in plain words', () => {
  assert.equal(againstAverage(2899, 2981), '8¢ under the average');
  assert.equal(againstAverage(2999, 2981), '2¢ over the average');
  assert.equal(againstAverage(2989, 2981), 'right at the average');
  assert.equal(againstAverage(4299, 2981), '$1.32 over the average');
  assert.equal(againstAverage(2899, 2981, 'Dec 21'), '8¢ under the Dec 21 average');
  assert.equal(againstAverage(2989, 2981, 'Dec 21'), 'right at the Dec 21 average');
});

test('ages are in plain words', () => {
  assert.equal(ageText(-5), 'just now');
  assert.equal(ageText(12 * 60), '12 min ago');
  assert.equal(ageText(3700), '1 hour ago');
  assert.equal(ageText(5 * 3600), '5 hours ago');
  assert.equal(ageText(30 * 3600), 'yesterday');
  assert.equal(ageText(50 * 3600), '2 days ago');
});
