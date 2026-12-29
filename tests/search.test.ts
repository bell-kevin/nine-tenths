import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPlaces, readQuery } from '../src/engine/search.ts';
import type { PlaceRow } from '../src/engine/search.ts';

const S: PlaceRow[] = [
  ['Springfield', 'MO', 37.2, -93.29],
  ['Springfield', 'IL', 39.79, -89.65],
  ['Springfield', 'MA', 42.11, -72.54],
  ['St. George', 'UT', 37.08, -113.58],
  ['Springfield Gardens', 'NY', 40.66, -73.76],
];

test('a town, with or without its state', () => {
  assert.deepEqual(readQuery('Springfield, IL'), { text: 'springfield', state: 'IL', file: 's' });
  assert.deepEqual(readQuery('springfield illinois'), { text: 'springfield', state: 'IL', file: 's' });
  assert.deepEqual(readQuery('salem west virginia'), { text: 'salem', state: 'WV', file: 's' });
  assert.deepEqual(readQuery('New York'), { text: 'new york', state: '', file: 'n' });
  assert.deepEqual(readQuery('st. george'), { text: 'st george', state: '', file: 's' });
});

test('a ZIP code needs three digits, and too little text waits', () => {
  assert.equal(readQuery('62'), null);
  assert.deepEqual(readQuery('627'), { text: '627', state: '', file: '6' });
  assert.deepEqual(readQuery('62701'), { text: '62701', state: '', file: '6' });
  for (const nothing of ['', ' ', 'a', '!!']) assert.equal(readQuery(nothing), null);
});

test('exact names come first, and the state narrows it', () => {
  const all = findPlaces(readQuery('springfield')!, S, null);
  assert.deepEqual(all.map((p) => p.label), ['Springfield, MO', 'Springfield, IL', 'Springfield, MA', 'Springfield Gardens, NY']);
  assert.deepEqual(findPlaces(readQuery('springfield ma')!, S, null).map((p) => p.label), ['Springfield, MA']);
  assert.deepEqual(findPlaces(readQuery('St George')!, S, null).map((p) => p.label), ['St. George, UT']);
});

test('the one nearby comes before the big one far away', () => {
  assert.equal(findPlaces(readQuery('springfield')!, S, { lat: 42.4, lng: -71.1 })[0].label, 'Springfield, MA');
});

test('ZIP codes match from the start', () => {
  const rows: PlaceRow[] = [['62701', 39.8, -89.65], ['62702', 39.82, -89.64], ['60601', 41.88, -87.62]];
  assert.deepEqual(findPlaces(readQuery('627')!, rows, null).map((p) => p.label), ['62701', '62702']);
});
