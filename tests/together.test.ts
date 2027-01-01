import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSign } from '../src/reader/signs.ts';
import { clash, readTogether, readTurns, vote } from '../src/reader/together.ts';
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

const digitsOf = (all: { fuel: string; digits: string }[]) => Object.fromEntries(all.map((p) => [p.fuel, p.digits]));
/** What a Maverik's sign shows for a few seconds: a word, and the prices that go with it. */
const turn = (word: string, rows: [string, string][]) => readSign([...sign('Maverik', rows), ...(word ? [line(word, 600, 50, 40)] : [])]);
const CREDIT: [string, string][] = [['Unleaded', '3.169'], ['Diesel', '4.169']];
const NITRO: [string, string][] = [['Unleaded', '3.019'], ['Diesel', '4.019']];
const turns = (pictures: ReturnType<typeof turn>[]) => {
  const { reading, agreed, nitro, best, used } = readTurns(pictures);
  return { prices: digitsOf(reading.prices), nitro: digitsOf(reading.nitro), lit: reading.lit, agreed, best, second: nitro?.best ?? null, used: [...used].sort() };
};

test('a Maverik sign under each of its words: two prices for a fuel, and no clash', () => {
  const both = { prices: { regular: '316', diesel: '416' }, nitro: { regular: '301', diesel: '401' }, lit: 'nitro', agreed: true };
  assert.deepEqual(turns([turn('NITRO', NITRO), turn('CREDIT', CREDIT)]), { ...both, best: 1, second: 0, used: [0, 1] });
  // One word is enough to tell what the other picture has.
  assert.deepEqual(turns([turn('', CREDIT), turn('NITRO', NITRO)]), { ...both, best: 0, second: 1, used: [0, 1] });
  assert.deepEqual(turns([turn('', NITRO), turn('CREDIT', CREDIT), turn('', CREDIT)]), { ...both, best: 1, second: 0, used: [0, 1, 2] });
});

test('only one of its prices in the picture goes where the word says', () => {
  assert.deepEqual(turns([turn('NITRO', NITRO)]), { prices: {}, nitro: { regular: '301', diesel: '401' }, lit: 'nitro', agreed: true, best: 0, second: null, used: [0] });
  assert.deepEqual(turns([turn('CREDIT', CREDIT)]), { prices: { regular: '316', diesel: '416' }, nitro: {}, lit: 'credit', agreed: true, best: 0, second: null, used: [0] });
  assert.equal(turns([turn('', CREDIT)]).lit, null, 'nobody knows which one it is');
  assert.equal(turns([turn('', CREDIT), turn('', CREDIT)]).lit, null);
});

test('two pictures without a word: the lower prices are the ones with Nitro, and the person looks', () => {
  const { prices: normal, nitro, agreed } = turns([turn('', NITRO), turn('', CREDIT)]);
  assert.deepEqual([normal, nitro, agreed], [{ regular: '316', diesel: '416' }, { regular: '301', diesel: '401' }, false]);
});

test('each of its prices can have a fuel that the other picture misses', () => {
  const { prices: normal, nitro, agreed } = turns([turn('NITRO', NITRO), turn('', [['Diesel', '4.169']])]);
  assert.deepEqual([normal, nitro, agreed], [{ diesel: '416' }, { regular: '301', diesel: '401' }, true]);
});

test('a neighbor’s prices never pass for a Maverik’s normal ones', () => {
  const shell = read('Shell', [['Regular', '3.169'], ['Diesel', '4.169']]);
  const named = turns([turn('NITRO', NITRO), shell]);
  assert.deepEqual([named.prices, named.agreed], [{}, false]);
  // One price a little higher and the other a lot: not this sign.
  const other = turns([turn('NITRO', NITRO), read('', [['Regular', '3.169'], ['Diesel', '5.169']])]);
  assert.deepEqual([other.prices, other.agreed], [{}, false]);
});

test('other chains’ signs are read as ever', () => {
  const pictures = [read('Shell', [['Regular', '2.899']]), read('Shell', [['Regular', '2.749']])];
  assert.deepEqual(readTogether(pictures).reading.nitro, []);
  assert.equal(readTogether(pictures).agreed, false);
});
