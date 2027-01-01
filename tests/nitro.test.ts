import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMaverik, nitroFor, nitroText } from '../src/engine/nitro.ts';
import { readOpenPrices } from '../src/engine/open.ts';
import type { OpenPrice } from '../src/engine/open.ts';
import type { Report } from '../src/engine/post.ts';
import type { Station } from '../src/engine/stations.ts';
import { judge, pricesShown } from '../src/engine/trust.ts';
import { judgeAll, judgeNitro } from '../src/hooks/useRows.ts';
import type { AllPrices } from '../src/hooks/useRows.ts';
import { HOUR, NOW, report } from './helpers.ts';

const nitro = (hoursAgo: number, tenths: number): Report => report(hoursAgo, { regular: tenths }, { nitro: true });
const normal = (hoursAgo: number, tenths: number) => judge([report(hoursAgo, { regular: tenths })], 'regular', null);
const show = (reports: Report[], price = normal(1, 2999), open?: OpenPrice) => nitroFor(reports, open, price, 'regular', 2900, NOW)?.tenths;

test('a Maverik by its name, also where the map has a slip in it', () => {
  const names: [string, string, boolean][] = [['Maverik', 'IL', true], ['Maverik Adventure’s First Stop', 'NV', true], ['Maverick', 'WY', true], ['Maverick', 'TN', false], ['Kum & Go', 'IA', false], ['Nitro Fuel', 'WV', false]];
  for (const [name, state, is] of names) assert.equal(isMaverik({ name, state }), is, `${name}, ${state}`);
});

test('a price with Nitro shows beside the normal one only when the two can go together', () => {
  assert.equal(show([nitro(1, 2849)]), 2849);
  assert.equal(show([nitro(20, 2859), nitro(2, 2849)]), 2849, 'the newest one');
  assert.equal(show([nitro(1, 2999)]), undefined, 'not lower');
  assert.equal(show([nitro(1, 1999)]), undefined, 'far too low');
  assert.equal(show([nitro(30, 2849)]), undefined, 'from a day before the normal one');
  assert.equal(show([]), undefined);
});

test('without a normal price it shows by itself, for as long as a price is any use', () => {
  assert.equal(show([nitro(5, 2849)], null), 2849);
  assert.equal(show([nitro(80, 2849)], null), undefined);
  assert.equal(show([nitro(5, 999)], null), undefined, 'far from normal around there');
});

test('it says when it was seen, unless the normal price was seen along with it', () => {
  assert.equal(nitroText({ tenths: 2849, at: NOW - HOUR }, normal(1, 2999), NOW), '$2.84 with Nitro card');
  assert.equal(nitroText({ tenths: 2849, at: NOW - 5 * HOUR }, normal(1, 2999), NOW), '$2.84 with Nitro card, 5 hours ago');
  assert.equal(nitroText({ tenths: 2849, at: NOW - 5 * HOUR }, null, NOW), '$2.84 with Nitro card, 5 hours ago');
});

const price = { tenths: 2999, at: NOW - HOUR, until: NOW + HOUR };
const file = (regular: object) => ({ v: 1, sources: { dot: { kind: 'camera', name: 'Road Department', link: 'https://example.gov/' } }, stations: { n1: { source: 'dot', prices: { regular } } } });

test('a camera that knows both prices of a sign says so, and its lower one goes only with its own normal one', () => {
  const both = readOpenPrices(file({ ...price, nitro: 2849 })).get('n1')?.regular;
  assert.equal(both?.nitro, 2849);
  assert.equal('nitro' in (readOpenPrices(file({ ...price, nitro: 'cheap' })).get('n1')?.regular ?? {}), false);
  assert.equal(show([], normal(1, 2999), both), 2849);
  assert.equal(show([], normal(0, 3059), both), undefined, 'somebody saw another normal price since');
  assert.equal(show([nitro(0, 2839)], normal(1, 2999), both), 2839, 'somebody saw it later');
});

const station = (id: string, name: string, miles: number): Station => ({ id, name, lat: 40 + miles / 69, lng: -90, street: '', town: 'Springfield', state: 'IL', diesel: true, allDay: false, e85: false, ethanolfree: false, members: false, base: false, hours: '' });

test('prices with Nitro have no say in what the normal ones are, or in which is the lowest', () => {
  const reports: [Station, Report[], Report[]][] = [
    [station('n1', 'Maverik', 0), [report(1, { regular: 2999 })], [nitro(1, 2849)]],
    [station('n2', 'Sinclair', 1), [report(1, { regular: 2949 })], []],
    // Junk: no other chain has such a card.
    [station('n3', 'Shell', 2), [report(1, { regular: 3099 })], [nitro(1, 2899)]],
    [station('n4', 'Maverik', 3), [], [nitro(1, 2859)]],
  ];
  const all = reports.map(([s, usual, less]) => ({ station: s, reports: usual, nitro: less }));
  const without = judgeAll(all.map((a) => ({ ...a, nitro: [] })), new Map(), 'regular', null, NOW);
  const shown = judgeAll(all, new Map(), 'regular', null, NOW);
  assert.deepEqual(shown, without);
  assert.equal(shown.has('n4'), false);
  const prices = { regular: shown, midgrade: new Map(), premium: new Map(), diesel: new Map(), ethanolfree: new Map() } as AllPrices;
  const less = judgeNitro(all, new Map(), prices, null, NOW);
  assert.deepEqual([...less].map(([id, here]) => [id, here.regular?.tenths]), [['n1', 2849], ['n4', 2859]]);
  assert.deepEqual(pricesShown({ regular: shown.get('n1') }, less.get('n1')), { prices: { regular: 2999 }, cash: {}, nitro: { regular: 2849 } });
});
