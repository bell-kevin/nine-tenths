import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSign } from '../src/reader/signs.ts';
import { clash, readTogether, vote } from '../src/reader/together.ts';
import { line, sign } from './helpers.ts';

const read = (name: string, rows: [string, string][]) => readSign(sign(name, rows));
const prices = (pictures: ReturnType<typeof read>[]) => Object.fromEntries(readTogether(pictures).reading.prices.map((p) => [p.fuel, p.digits]));

test('a digit that one picture misses comes from another', () => {
  const pictures = [read('Shell', [['Regular', '2.?99'], ['Diesel', '3.499']]), read('Shell', [['Regular', '2.899'], ['Diesel', '3.4?9']]), read('Shell', [['Regular', '2.899'], ['Diesel', '3.499']])];
  assert.deepEqual(prices(pictures), { regular: '289', diesel: '349' });
  assert.equal(readTogether(pictures).agreed, true);
});

test('a price behind a pole in one picture comes from another', () => {
  const pictures = [read('Shell', [['Regular', '2.899'], ['Plus', '3.199']]), read('Shell', [['Regular', '2.899'], ['Plus', '3.199'], ['Diesel', '3.499']])];
  assert.deepEqual(prices(pictures), { regular: '289', midgrade: '319', diesel: '349' });
});

test('two pictures against one: a shaky slip is outvoted, a sure one is left to the person', () => {
  const digit = (d: string, sure: number) => ({ digit: d, sure });
  assert.equal(vote([digit('8', 0.98), digit('6', 0.6), digit('8', 0.97)]), '8');
  assert.equal(vote([digit('8', 0.98), digit('6', 0.98), digit('8', 0.97)]), '?');
  assert.equal(vote([digit('8', 0.98), digit('6', 0.98)]), '?');
  assert.equal(vote([]), '?');
});

test('two pictures that disagree about a digit leave it to the person', () => {
  const pictures = [read('Shell', [['Regular', '2.899'], ['Plus', '3.199'], ['Diesel', '3.499']]), read('Shell', [['Regular', '2.699'], ['Plus', '3.199'], ['Diesel', '3.499']])];
  assert.deepEqual(prices(pictures), { regular: '2?9', midgrade: '319', diesel: '349' });
});

test('signs of two different stations never mix', () => {
  const shell = read('Shell', [['Regular', '2.899'], ['Diesel', '3.499']]);
  const chevron = read('Chevron', [['Regular', '2.999'], ['Plus', '3.299'], ['Diesel', '3.599']]);
  assert.ok(clash(shell, chevron));
  const both = readTogether([shell, chevron, shell]);
  assert.deepEqual(both.used.length, 2);
  assert.equal(both.agreed, false);
  assert.deepEqual(prices([shell, chevron, shell]), { regular: '289', diesel: '349' });
  // Neighbors often charge the same for regular. The name on the sign keeps them apart.
  const same = read('Chevron', [['Regular', '2.899'], ['Plus', '3.299']]);
  assert.deepEqual(prices([shell, same]), { regular: '289', diesel: '349' });
});

test('two signs with no name in the picture: other prices keep them apart', () => {
  const one = read('', [['Regular', '2.899'], ['Diesel', '3.499']]);
  const other = read('', [['Regular', '2.999'], ['Plus', '3.299'], ['Diesel', '3.599']]);
  assert.deepEqual(prices([one, other]), { regular: '299', midgrade: '329', diesel: '359' });
  assert.equal(readTogether([one, other]).agreed, false);
});

test('one price in common is not enough to hand over another', () => {
  const one = read('', [['Regular', '2.899'], ['Plus', '3.199']]);
  const other = read('', [['Regular', '2.899'], ['Diesel', '3.499']]);
  assert.equal('diesel' in prices([one, other]) && 'midgrade' in prices([one, other]), false);
});

test('one picture is read just as it was', () => {
  const only = read('Shell', [['Regular', '2.899'], ['Diesel', '3.4?9']]);
  assert.deepEqual(readTogether([only]).reading, only);
  assert.equal(readTogether([only]).agreed, true);
});

test('blank pictures beside a good one: its prices stand, but the person looks', () => {
  const good = read('Shell', [['Regular', '2.899'], ['Diesel', '3.499']]);
  const result = readTogether([read('', []), good, read('', [])]);
  assert.equal(result.best, 1);
  assert.deepEqual(result.reading.prices.map((p) => p.digits), ['289', '349']);
  assert.equal(result.agreed, false);
});

const both = (card: string) => readSign([line('CASH', 300, 40, 30), line('CREDIT', 600, 40, 30), line('Regular', 0, 100, 40), line('2.899', 300, 100, 80), line(card, 600, 100, 80), line('Diesel', 0, 200, 40), line('3.499', 300, 200, 80), line('3.599', 600, 200, 80)]);

test('cash prices are put together like the others, and never mixed up with them', () => {
  const together = readTogether([both('2.9?9'), both('2.999')]).reading;
  assert.deepEqual([together.prices, together.cash].map((all) => Object.fromEntries(all.map((p) => [p.fuel, p.digits]))), [{ regular: '299', diesel: '359' }, { regular: '289', diesel: '349' }]);
  // A picture with a pole over the card prices sees only the cash ones, and nothing that says so.
  const half = read('', [['Regular', '2.899'], ['Diesel', '3.499']]);
  assert.deepEqual(prices([half, both('2.999')]), { regular: '299', diesel: '359' });
});
