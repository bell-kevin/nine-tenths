import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Line } from '../src/reader/ocr.ts';
import { settle } from '../src/reader/picture.ts';
import { nameOf, readSign, tiltOf } from '../src/reader/signs.ts';
import { line } from './helpers.ts';

const digits = (lines: Line[], usual = {}) => Object.fromEntries(readSign(lines, usual).prices.map((p) => [p.fuel, p.digits]));

test('names beside their prices', () => {
  const sign = [line('Shell', 100, 50, 60), line('Regular', 100, 200, 40), line('3.499', 400, 200, 80), line('Plus', 100, 300, 40), line('3.799', 400, 300, 80), line('V-Power', 100, 400, 40), line('4.099', 400, 400, 80), line('Diesel', 100, 500, 40), line('3.999', 400, 500, 80)];
  assert.deepEqual(digits(sign), { regular: '349', midgrade: '379', premium: '409', diesel: '399' });
});

test('names above their prices', () => {
  const sign = [line('Unleaded', 100, 100, 30), line('2.89', 100, 170, 90), line('Diesel', 100, 260, 30), line('3.59', 100, 330, 90)];
  assert.deepEqual(digits(sign), { regular: '289', diesel: '359' });
});

test('names under their prices, side by side', () => {
  const sign = [line('2899', 100, 100, 80), line('3199', 400, 100, 80), line('3499', 700, 100, 80), line('REGULAR', 100, 180, 30), line('PLUS', 400, 180, 30), line('PREMIUM', 700, 180, 30)];
  assert.deepEqual(digits(sign), { regular: '289', midgrade: '319', premium: '349' });
});

test('the raised nine in all its shapes', () => {
  for (const text of ['2.899', '2.89', '2.89 9', '2899', '289 9/10', '$2.89 9', '2 89', '2.899/10']) {
    assert.deepEqual(digits([line('Regular', 0, 100, 40), line(text, 300, 100, 80)]), { regular: '289' }, text);
  }
});

test('a digit the reader doubts is left for the person', () => {
  assert.deepEqual(digits([line('Regular', 0, 100, 40), line('2.899', 300, 100, 80, [2])]), { regular: '2?9' });
  // An S where a digit should be is a 5, but never a certain one.
  assert.deepEqual(digits([line('Regular', 0, 100, 40), line('2.S99', 300, 100, 80)]), { regular: '2?9' });
});

test('regular above premium, or far from the area, is not trusted', () => {
  const swapped = [line('Regular', 0, 100, 40), line('3.899', 300, 100, 80), line('Premium', 0, 200, 40), line('3.099', 300, 200, 80)];
  assert.deepEqual(digits(swapped), { regular: '???', premium: '???' });
  assert.deepEqual(digits([line('Regular', 0, 100, 40), line('4.499', 300, 100, 80)], { regular: 2900 }), { regular: '???' });
  assert.deepEqual(digits([line('Regular', 0, 100, 40), line('2.999', 300, 100, 80)], { regular: 2900 }), { regular: '299' });
});

const cash = (lines: Line[]) => Object.fromEntries(readSign(lines).cash.map((p) => [p.fuel, p.digits]));

test('cash and card prices in two columns', () => {
  const sign = [line('CASH', 300, 40, 30), line('CREDIT', 600, 40, 30), line('Regular', 0, 100, 40), line('2.899', 300, 100, 80), line('2.999', 600, 100, 80), line('Diesel', 0, 200, 40), line('3.499', 300, 200, 80), line('3.599', 600, 200, 80)];
  const reading = readSign(sign);
  assert.deepEqual(Object.fromEntries(reading.prices.map((p) => [p.fuel, p.digits])), { regular: '299', diesel: '359' });
  assert.deepEqual(cash(sign), { regular: '289', diesel: '349' });
  assert.equal(reading.twoPrices, false);
  // One line can name both columns.
  assert.deepEqual(cash([line('CASH     CREDIT', 330, 40, 40), ...sign.slice(2)]), { regular: '289', diesel: '349' });
});

test('the cash price over the card price, each under its own words', () => {
  const sign = [line('Fuel Stop', 300, 0, 60), line('Regular', 420, 70, 26), line('Cash/Fuel Stop Card', 300, 105, 26), line('2.899', 330, 160, 70), line('Credit/Debit', 330, 215, 26), line('3.099', 330, 270, 70), line('Diesel', 180, 380, 30), line('4.629', 330, 380, 70)];
  // The sign across the street, small in the back.
  const other = [line('Corner Fuel', 1200, 700, 14), line('2.899', 1220, 740, 20), line('4.629', 1220, 770, 20)];
  assert.deepEqual(digits([...sign, ...other]), { regular: '309', diesel: '462' });
  assert.deepEqual(cash([...sign, ...other]), { regular: '289' });
  assert.equal(readSign(sign).guessedFuels, false);
});

test('two prices for each fuel and no word about cash: the higher ones, and it says so', () => {
  const sign = [line('Regular', 0, 100, 40), line('2.899', 300, 100, 80), line('2.999', 600, 100, 80), line('Diesel', 0, 200, 40), line('3.499', 300, 200, 80), line('3.599', 600, 200, 80)];
  assert.deepEqual(digits(sign), { regular: '299', diesel: '359' });
  assert.deepEqual(cash(sign), {});
  assert.equal(readSign(sign).twoPrices, true);
});

test('a cash price whose card price could not be read is never taken for the card price', () => {
  const sign = [line('CASH', 300, 40, 30), line('CREDIT', 600, 40, 30), line('Regular', 0, 100, 40), line('2.899', 300, 100, 80), line('Diesel', 0, 200, 40), line('3.499', 300, 200, 80), line('3.599', 600, 200, 80)];
  assert.deepEqual(digits(sign), { regular: '???', diesel: '359' });
  assert.deepEqual(cash(sign), { regular: '289', diesel: '349' });
});

test('one price on a sign that mentions cash stays the only price', () => {
  for (const words of ['CASH', 'Cash or credit', 'Debit cards welcome', 'ATM']) {
    const sign = [line(words, 0, 20, 30), line('Regular', 0, 100, 40), line('2.899', 300, 100, 80)];
    assert.deepEqual([digits(sign), cash(sign)], [{ regular: '289' }, {}], words);
  }
});

test('no names: in order, and it says the names are a guess', () => {
  const reading = readSign([line('2.899', 100, 100, 80), line('3.199', 100, 200, 80), line('3.499', 100, 300, 80)]);
  assert.equal(reading.guessedFuels, true);
  assert.deepEqual(reading.prices.map((p) => [p.fuel, p.digits]), [['regular', '289'], ['midgrade', '319'], ['premium', '349']]);
});

test('other numbers on the sign are not prices', () => {
  const sign = [line('Regular', 0, 100, 40), line('2.899', 300, 100, 80), line('Call 555 0134', 0, 400, 25), line('OPEN 24 HOURS', 0, 450, 25), line('E85', 0, 200, 40), line('2.199', 300, 200, 80), line('2 for $5.00', 0, 520, 30)];
  assert.deepEqual(digits(sign), { regular: '289' });
});

test('fuel names, misspelled and mixed', () => {
  const names: [string, string | null][] = [['REGULAR', 'regular'], ['Unleaded', 'regular'], ['UNLEADED PLUS', 'midgrade'], ['Super Unleaded', 'premium'], ['Premium', 'premium'], ['PREMlUM', 'premium'], ['DlESEL', 'diesel'], ['Auto Diesel', 'diesel'], ['Mid-Grade', 'midgrade'], ['87', 'regular'], ['E-85', 'other'], ['Food Mart', null], ['Car Wash', 'other'], ['Kerosene', 'other'], ['0lesel', 'diesel'], ['Phus', 'midgrade'], ['Reguar', 'regular'], ['Lakeside Gas', null], ['Visa', null], ['Open', null], ['Deli', null], ['Pizza', null], ['Propane', 'other'], ['Coffee', null], ['Rewards', null]];
  for (const [text, label] of names) assert.equal(nameOf(text), label, text);
});

test('a sign that leans: turned level before anything is matched', () => {
  const lean = (l: Line, angle: number): Line => {
    const { x, y } = l.box;
    return { ...l, box: { ...l.box, x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle), angle } };
  };
  const straight = [line('Regular', 0, 500, 40), line('2.899', 500, 520, 90), line('Plus', 0, 620, 40), line('3.199', 500, 640, 90), line('Premium', 0, 740, 40), line('3.499', 500, 760, 90)];
  for (const angle of [-0.4, -0.2, 0.2, 0.4]) {
    const sign = straight.map((l) => lean(l, angle));
    assert.ok(Math.abs(tiltOf(sign) - angle) < 1e-9);
    assert.deepEqual(digits(sign), { regular: '289', midgrade: '319', premium: '349' }, String(angle));
  }
});

test('prices that run together over the pump', () => {
  const names = [line('UNLEADED', 0, 100, 30), line('MID-GRADE', 200, 100, 30), line('PREMIUM', 400, 100, 30)];
  const across = (text: string): Line => ({ ...line(text, 0, 180, 80), box: { x: 300, y: 180, width: 600, height: 80, angle: 0 } });
  for (const text of ['4.7995.1995.599', '4.7995.1995.59', '479519559', '479951995599']) assert.deepEqual(digits([...names, across(text)]), { regular: '479', midgrade: '519', premium: '559' }, text);
  // The names can run together too.
  const heading: Line = { ...line('UNLEADED MID-GRADE PREMIUM', 0, 100, 30), box: { x: 300, y: 100, width: 600, height: 30, angle: 0 } };
  assert.deepEqual(digits([heading, across('4.7995.1995.599')]), { regular: '479', midgrade: '519', premium: '559' });
});

test('names in two lines, and brands with names of their own', () => {
  const rows = (names: [string, string][]) => names.flatMap(([a, b], i) => [line(a, 0, 100 + i * 120, 30), line(b, 0, 132 + i * 120, 30), line(`${3 + i}.299`, 300, 116 + i * 120, 90)]);
  assert.deepEqual(digits(rows([['REGULAR', 'UNLEADED'], ['PLUS', 'UNLEADED'], ['SUPREME', 'UNLEADED']])), { regular: '329', midgrade: '429', premium: '529' });
  assert.deepEqual(digits(rows([['Unleaded', 'Plus'], ['Performance', 'Plus'], ['High', 'Performance']])), { regular: '329', midgrade: '429', premium: '529' });
  assert.deepEqual(digits(rows([['Regular', 'Plus'], ['Premium', 'Unleaded']])), { regular: '329', premium: '429' });
});

test('one name missing: worked out, and it says so', () => {
  const reading = readSign([line('Regular', 0, 100, 40), line('2.899', 300, 100, 80), line('Plus', 0, 200, 40), line('3.199', 300, 200, 80), line('3.499', 300, 300, 80)]);
  assert.deepEqual(reading.prices.map((p) => p.digits), ['289', '319', '349']);
  assert.equal(reading.guessedFuels, true);
});

test('two signs in one picture: the one with names beside its prices', () => {
  const sign = [line('271', 0, 100, 60), line('281', 0, 170, 60), line('291', 0, 240, 60), line('Regular', 1000, 500, 25), line('259', 1200, 500, 35), line('Plus', 1000, 560, 25), line('269', 1200, 560, 35)];
  assert.deepEqual(digits(sign), { regular: '259', midgrade: '269' });
});

test('the same price twice in a row, with and without a car wash', () => {
  const sign = [line('With wash', 0, 20, 20), line('Without', 300, 20, 20), line('Regular', 130, 60, 25), line('4.699', 0, 110, 60), line('4.699', 300, 110, 60), line('Plus', 140, 170, 25), line('4.899', 0, 220, 60), line('4.899', 300, 220, 60)];
  assert.deepEqual(digits(sign), { regular: '469', midgrade: '489' });
});

test('milk, phone numbers and half-hidden numbers', () => {
  assert.deepEqual(digits([line('Fresh milk', 0, 20, 30), line('424', 0, 100, 80)]), {});
  assert.deepEqual(digits([line('229-244-0134', 0, 100, 80)]), {});
  assert.deepEqual(digits([line('Regular', 0, 100, 40), line('H469', 300, 100, 80)]), {});
});

test('three readings of one number: agreement counts, disagreement asks', () => {
  const reading = (text: string, sure: number) => ({ ...line(text, 0, 0, 60), characters: line(text, 0, 0, 60).characters.map((c) => ({ ...c, sure })) });
  const ask = (...readings: Line[]) => digits([line('Regular', -300, 0, 40), settle(readings)]).regular;
  assert.equal(ask(reading('2.899', 0.6), reading('2.899', 0.7), reading('2.89', 0.6)), '289');
  assert.equal(ask(reading('2.899', 0.95), reading('2.899', 0.95), reading('2.399', 0.9)), '2?9');
  assert.equal(ask(reading('2.899', 0.6), reading('x', 0.9), reading('x', 0.9)), '???');
});

/** A made-up sign that takes turns, with its two prices side by side under the fuels' names. */
const maverik = (word: string, regular: string, diesel: string) => [line('MAVERIK', 100, 40, 60), line(word, 500, 40, 40), line('UNLEADED', 100, 120, 30), line('DIESEL', 500, 120, 30), line(regular, 100, 190, 80), line(diesel, 500, 190, 80)];

test('the word a Maverik sign has lit, with a slip in it or not', () => {
  const lit = (word: string) => readSign(maverik(word, '3.019', '4.019')).lit;
  for (const word of ['NITRO', 'N1TR0', 'NITR0', 'WITRO', 'nitro']) assert.equal(lit(word), 'nitro', word);
  for (const word of ['CREDIT', 'CREDlT', 'CREOIT', 'CREDI']) assert.equal(lit(word), 'credit', word);
  for (const word of ['METRO', 'EDIT', 'GROCERY', 'CREDIT NITRO']) assert.equal(lit(word), null, word);
  assert.deepEqual(digits(maverik('NITRO', '3.019', '4.019')), { regular: '301', diesel: '401' });
});

test('CREDIT between the names of a Maverik’s two fuels has nothing to do with cash', () => {
  const signs = [
    [line('UNLEADED', 100, 120, 30), line('CREDIT', 330, 120, 30), line('DIESEL', 520, 120, 30)],
    // All of it can come out as one line, too.
    [line('UNLEADED  CREDIT  DIESEL', 100, 120, 42)],
  ];
  for (const names of signs) {
    const reading = readSign([...names, line('3.169', 100, 190, 70), line('4.169', 480, 190, 70)], {}, true);
    assert.deepEqual(Object.fromEntries(reading.prices.map((p) => [p.fuel, p.digits])), { regular: '316', diesel: '416' });
    assert.deepEqual([reading.cash, reading.twoPrices, reading.lit], [[], false, 'credit']);
  }
});

test('two prices in one line, and the point of only one of them came out', () => {
  const names = [line('UNLEADED', 100, 120, 30), line('DIESEL', 330, 120, 30)];
  for (const text of ['302 4.029', '3029 4.029', '3.029 402', '3.029 4029']) assert.deepEqual(digits([...names, line(text, 100, 190, 80)]), { regular: '302', diesel: '402' }, text);
  assert.deepEqual(digits([line('Regular', 0, 100, 40), line('87 2.899', 300, 100, 80)]), { regular: '289' });
});

test('gas without ethanol goes by many names, and none of them is a grade', () => {
  for (const name of ['ETHANOL FREE', 'Ethanol-Free 90', 'NON-ETHANOL', 'NO ETHANOL 91', 'Unleaded Non-Ethanol', 'PREMIUM NON ETHANOL', 'Ethanol Free Premium 91', '87 ethanol-free', 'E0', 'E0 88', 'REC 90', 'REC-90 ETHANOL FREE', 'Rec Fuel', 'RECREATIONAL', 'ZERO ETHANOL', 'CLEAR', 'Clear 91', 'Premium clear', 'NON ETHAN0L', 'ETHANOL FREF']) {
    assert.equal(nameOf(name), 'ethanolfree', name);
  }
  const others: [string, string | null][] = [['E85', 'other'], ['ETHANOL', 'other'], ['10% ETHANOL', 'other'], ['1OETHANOL', 'other'], ['Clear diesel', 'diesel'], ['CLEAR FLEX', 'other'], ['Unleaded 88', 'other'], ['MARINE', 'other'], ['May contain up to 10% ethanol', null], ['Ethanol free gas sold here', null], ['FREE', null], ['FREE COFFEE', null], ['Free air', null], ['Recycling', null]];
  for (const [name, label] of others) assert.equal(nameOf(name), label, name);
});

test('a price for gas without ethanol stands by itself, and the grades keep theirs', () => {
  const grades = [line('Regular', 100, 200, 40), line('2.999', 400, 200, 80), line('Premium', 100, 300, 40), line('3.599', 400, 300, 80), line('Diesel', 100, 400, 40), line('3.499', 400, 400, 80)];
  assert.deepEqual(digits([...grades, line('Non-Ethanol', 100, 500, 40), line('3.899', 420, 500, 80)]), { regular: '299', premium: '359', diesel: '349', ethanolfree: '389' });
  // All it sells of it is premium: that isn't what premium costs.
  assert.deepEqual(digits([...grades.slice(0, 2), line('PREMIUM', 100, 290, 36), line('NON-ETHANOL', 100, 334, 36), line('3.999', 420, 312, 80)]), { regular: '299', ethanolfree: '399' });
  // The name in two pieces, over each other or side by side.
  assert.deepEqual(digits([...grades.slice(0, 2), line('ETHANOL', 100, 290, 36), line('FREE', 100, 334, 36), line('3.999', 420, 312, 80)]), { regular: '299', ethanolfree: '399' });
  assert.deepEqual(digits([...grades.slice(0, 2), line('NON', 20, 312, 40), line('ETHANOL', 110, 312, 40), line('3.999', 420, 312, 80)]), { regular: '299', ethanolfree: '399' });
  // Two grades of it.
  assert.deepEqual(digits([line('87 Ethanol Free', 0, 100, 40), line('3.499', 420, 100, 80), line('91 Ethanol Free', 0, 200, 40), line('3.999', 420, 200, 80)]), { ethanolfree: '349' });
});

test('half the name of gas without ethanol gives no price at all', () => {
  const sign = [line('Regular', 100, 200, 40), line('2.999', 400, 200, 80), line('ETHANOL', 100, 300, 40), line('2.499', 400, 300, 80)];
  assert.deepEqual(digits(sign), { regular: '299' });
});

test('"ethanol-free" in two lines, above its price or beside it', () => {
  const rest = [line('UNLEADED', 100, 100, 26), line('2.999', 100, 170, 80)];
  assert.deepEqual(digits([...rest, line('ETHANOL-', 100, 260, 24), line('FREE', 100, 288, 24), line('3.499', 100, 350, 80)]), { regular: '299', ethanolfree: '349' });
  // The second line is easy to miss, and the hyphen says that there is one.
  assert.deepEqual(digits([...rest, line('ETHANOL-', 100, 260, 24), line('3.499', 100, 350, 80)]), { regular: '299', ethanolfree: '349' });
  const beside = [line('2.999', 100, 100, 60), line('UNLEADED', 320, 100, 24), line('3.499', 100, 180, 60), line('ETHANOL-', 320, 168, 20), line('FREE', 320, 192, 20), line('4.299', 100, 260, 60), line('DIESEL', 320, 260, 24)];
  assert.deepEqual(digits(beside), { regular: '299', ethanolfree: '349', diesel: '429' });
});

test('gas without ethanol for half as much again as regular: one of the two was read wrong', () => {
  const sign = (regular: string, free: string) => [line('Regular', 100, 100, 40), line(regular, 400, 100, 80), line('Ethanol-free', 0, 200, 40), line(free, 400, 200, 80)];
  assert.deepEqual(digits(sign('2.199', '3.499')), { regular: '???', ethanolfree: '???' });
  assert.deepEqual(digits(sign('2.199', '3.499'), { regular: 2950 }), { regular: '???', ethanolfree: '349' });
  assert.deepEqual(digits(sign('2.999', '4.599'), { regular: 2950 }), { regular: '299', ethanolfree: '???' });
});

/** A station's tall sign with its names above the prices, and its small one at the curb with the names beside them. */
const tallSign = (regular: string, free: string, diesel: string, doubt: [number[], number[], number[]] = [[], [], []]) => [line('MAVERIK', 100, 0, 50), line('UNLEADED', 100, 100, 26), line(regular, 100, 170, 80, doubt[0]), line('ETHANOL-FREE', 100, 260, 26), line(free, 100, 330, 80, doubt[1]), line('DIESEL', 100, 420, 26), line(diesel, 100, 490, 80, doubt[2])];
const smallSign = (regular: string, free: string, diesel: string) => [line(regular, 900, 700, 30), line('UNLEADED', 1010, 700, 14), line(free, 900, 742, 30), line('ETHANOL-FREE', 1010, 742, 14), line(diesel, 900, 784, 30), line('DIESEL', 1010, 784, 14)];

test('two signs of one station: a price that is whole on one beats a broken one on the other', () => {
  const whole = { regular: '299', ethanolfree: '349', diesel: '429' };
  assert.deepEqual(digits([...tallSign('2.999', '3.499', '4.299'), ...smallSign('2.999', '3.499', '4.299')]), whole);
  // The lights of the tall one were caught halfway: 2.99 looks like 2.19, and it's not a clean 1.
  assert.deepEqual(digits([...tallSign('2.199', '3.499', '4.299', [[2], [], []]), ...smallSign('2.999', '3.499', '4.299')]), whole);
  assert.deepEqual(digits([...tallSign('2.199', '3.499', '1.299', [[2], [], [0]]), ...smallSign('2.999', '3.499', '4.299')]), whole);
  // By itself it gives the one price that is whole, and asks for the others.
  assert.deepEqual(digits(tallSign('2.199', '3.499', '1.299', [[2], [], [0]])), { regular: '2?9', ethanolfree: '349', diesel: '?29' });
});

test('two signs of one station that are both whole and say different things: the person is asked', () => {
  assert.deepEqual(digits([...tallSign('2.899', '3.499', '4.299'), ...smallSign('2.999', '3.499', '4.299')]), { regular: '???', ethanolfree: '349', diesel: '429' });
});

test('another brand across the street has no say, even with a price in common', () => {
  const across = [line('Chevron', 900, 650, 30), ...smallSign('3.099', '3.499', '4.399')];
  assert.deepEqual(digits([...tallSign('2.999', '3.499', '4.299'), ...across]), { regular: '299', ethanolfree: '349', diesel: '429' });
  assert.deepEqual(digits([...tallSign('2.199', '3.499', '4.299', [[2], [], []]), ...across]), { regular: '2?9', ethanolfree: '349', diesel: '429' });
});

test('the word that a Maverik sign has lit counts for the sign it is on', () => {
  const lit = (word: string, at: [number, number, number]) => readSign([...tallSign('2.999', '3.499', '4.299'), line(word, ...at), ...smallSign('3.149', '3.499', '4.449')], {}, true).lit;
  assert.equal(lit('CREDIT', [100, 560, 40]), 'credit');
  assert.equal(lit('NITRO', [920, 830, 14]), null);
});

test('"Unleaded Plus" as the only name, with a cash and a card price', () => {
  const sign = [line('CASH', 300, 40, 30), line('CREDIT', 600, 40, 30), line('UNLEADED PLUS', 0, 100, 30), line('2.899', 300, 100, 80), line('2.999', 600, 100, 80)];
  assert.deepEqual(digits(sign), { regular: '299' });
  assert.deepEqual(cash(sign), { regular: '289' });
});
