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

test('an island is found by any of its names, and helps to find its towns', () => {
  assert.deepEqual(readQuery('British Virgin Islands'), { text: 'british virgin islands', state: '', file: 'b' });
  assert.deepEqual(readQuery('Guam'), { text: 'guam', state: '', file: 'g' });
  assert.deepEqual(readQuery('U.S. Virgin Islands'), { text: 'us virgin islands', state: '', file: 'u' });
  assert.deepEqual(readQuery('Road Town, BVI'), { text: 'road town', state: 'VG', file: 'r' });
  assert.deepEqual(readQuery('east end british virgin islands'), { text: 'east end', state: 'VG', file: 'e' });
  assert.deepEqual(readQuery('Grand Turk, Turks and Caicos Islands'), { text: 'grand turk', state: 'TC', file: 'g' });
  assert.deepEqual(readQuery('Dededo GU'), { text: 'dededo', state: 'GU', file: 'd' });

  const rows: PlaceRow[] = [['Guam', 'GU', 13.48, 144.79], ['East End', 'VG', 18.43, -64.56], ['East End', 'VI', 18.34, -64.67], ['Hagåtña', 'GU', 13.475, 144.75], ['Fagaʻitua', 'AS', -14.27, -170.62]];
  const labels = (text: string) => findPlaces(readQuery(text)!, rows, null).map((p) => p.label);
  assert.deepEqual(labels('guam'), ['Guam']);
  assert.deepEqual(labels('East End'), ['East End, BVI', 'East End, USVI']);
  assert.deepEqual(labels('east end usvi'), ['East End, USVI']);
  assert.deepEqual(labels('hagatna'), ['Hagåtña, GU']);
  assert.deepEqual(labels('fagaitua'), ['Fagaʻitua, AS']);
});
