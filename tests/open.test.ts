import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOpenPrices, withOpen } from '../src/engine/open.ts';
import type { OpenPrice } from '../src/engine/open.ts';
import { standing } from '../src/engine/trust.ts';
import type { Shown } from '../src/engine/trust.ts';

const NOW = 1_800_000_000;
const HOUR = 3600;
const source = { kind: 'camera' as const, name: 'Road Department', link: 'https://example.gov/cameras' };
const price = (tenths: number, hoursAgo: number): OpenPrice => ({ tenths, at: NOW - hoursAgo * HOUR, until: NOW + 12 * HOUR, source });
const person = (tenths: number, hoursAgo: number, more: Partial<Shown> = {}): Shown => ({ tenths, at: NOW - hoursAgo * HOUR, reports: 1, odd: false, rival: null, ...more });
const file = (over: object = {}) => ({
  v: 1,
  made: NOW,
  sources: { dot: { kind: 'camera', name: 'Road Department', link: 'https://example.gov/cameras' } },
  stations: { n1: { source: 'dot', place: 'Main St', prices: { regular: { tenths: 2699, at: NOW - 300, until: NOW + 86400, looks: 5 } } } },
  ...over,
});

test('the file comes in as written', () => {
  const prices = readOpenPrices(file());
  assert.deepEqual(prices.get('n1')?.regular, { tenths: 2699, at: NOW - 300, until: NOW + 86400, source });
});

test('a broken, newer or empty file reads as no prices, and never throws', () => {
  for (const bad of [null, undefined, 'x', 7, [], {}, file({ v: 2 }), file({ stations: null }), file({ sources: {} }), { v: 1 }]) assert.equal(readOpenPrices(bad).size, 0);
  const mixed = file({
    stations: {
      n1: { source: 'dot', prices: { regular: { tenths: 'cheap', at: 1, until: 2 }, diesel: { tenths: 3599, at: NOW, until: NOW + 1 }, jet: { tenths: 2000, at: 1, until: 2 } } },
      n2: { source: 'nobody', prices: { regular: { tenths: 2699, at: 1, until: 2 } } },
      n3: 'nothing',
    },
  });
  const prices = readOpenPrices(mixed);
  assert.deepEqual([...prices.keys()], ['n1']);
  assert.deepEqual(Object.keys(prices.get('n1') ?? {}), ['diesel']);
  assert.equal(readOpenPrices(file({ sources: { dot: { kind: 'camera', name: 'X', link: 'javascript:alert(1)' } } })).get('n1')?.regular?.source.link, '');
});

test('with no person’s price, the camera’s shows, marked as one', () => {
  const shown = withOpen(null, price(2699, 1), 2800, NOW);
  assert.equal(shown?.tenths, 2699);
  assert.equal(shown?.open?.kind, 'camera');
});

test('an old, future or far-from-normal reading never shows', () => {
  assert.equal(withOpen(null, { ...price(2699, 1), until: NOW - 1 }, 2800, NOW), null);
  assert.equal(withOpen(null, price(2699, -2), 2800, NOW), null);
  assert.equal(withOpen(null, price(1699, 1), 2800, NOW), null);
  // What the station's own operator posts is what it charges, however odd.
  const posted = { ...price(4499, 1), source: { ...source, kind: 'published' as const } };
  assert.equal(withOpen(null, posted, 2800, NOW)?.tenths, 4499);
});

test('a person’s newer price wins', () => {
  assert.equal(withOpen(person(2599, 1), price(2699, 2), 2800, NOW)?.tenths, 2599);
});

test('a camera that looked later only questions a person’s recent price', () => {
  const shown = withOpen(person(2599, 3), price(2699, 1), 2800, NOW);
  assert.equal(shown?.tenths, 2599);
  assert.equal(shown?.rival?.tenths, 2699);
  assert.ok(shown?.rival?.open);
  assert.equal(withOpen(person(2699, 3), price(2699, 1), 2800, NOW)?.rival, null);
});

test('a camera’s fresh price replaces a person’s from yesterday', () => {
  assert.equal(withOpen(person(2599, 26), price(2699, 1), 2800, NOW)?.tenths, 2699);
});

test('a camera’s price beats an unconfirmed odd one', () => {
  assert.equal(withOpen(person(999, 1, { odd: true }), price(2699, 2), 2800, NOW)?.tenths, 2699);
});

test('a camera’s price ages like a person’s: today, then older, then unsure', () => {
  for (const [hours, name] of [[5, 'today'], [30, 'older'], [80, 'unsure']] as const) {
    assert.equal(standing(withOpen(null, price(2699, hours), 2800, NOW), NOW), name);
    assert.equal(standing(person(2699, hours), NOW), name);
  }
});
