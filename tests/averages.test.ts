import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutUsual, averageFor, areasFor } from '../src/engine/averages.ts';
import { ISLANDS } from '../src/engine/islands.ts';
import type { Averages } from '../src/engine/averages.ts';

const averages: Averages = {
  weeks: ['2026-12-07', '2026-12-14', '2026-12-21'],
  areas: {
    NUS: { regular: [2.9, 2.91, 2.92], diesel: [3.5, 3.51, null] },
    R40: { regular: [2.8, 2.85, 2.81] },
    SCO: { regular: [2.7, 2.7, 2.75] },
    YDEN: { regular: [2.6, null, 2.65] },
  },
};
/** So many days after the newest Monday. */
const after = (days: number) => Date.parse('2026-12-21T12:00:00Z') / 1000 + days * 86400;
const NOW = after(8);
const DENVER = { lat: 39.74, lng: -104.99 };

test('the closest area wins: city, then state, then region, then country', () => {
  assert.deepEqual(averageFor(averages, 'regular', DENVER, 'CO', NOW), { tenths: 2650, change: null, week: '2026-12-21', day: '', area: 'Denver' });
  assert.deepEqual(averageFor(averages, 'regular', { lat: 37.27, lng: -107.88 }, 'CO', NOW), { tenths: 2750, change: 5, week: '2026-12-21', day: '', area: 'Colorado' });
  assert.deepEqual(averageFor(averages, 'regular', { lat: 43.48, lng: -110.76 }, 'WY', NOW), { tenths: 2810, change: -4, week: '2026-12-21', day: '', area: 'Rocky Mountain' });
});

test('a week that is not out yet falls back to the one before', () => {
  assert.deepEqual(averageFor(averages, 'diesel', DENVER, 'CO', after(2)), { tenths: 3510, change: 1, week: '2026-12-14', day: '', area: 'US' });
});

test('no numbers, no average', () => {
  assert.equal(averageFor(null, 'regular', DENVER, 'CO'), null);
  assert.equal(averageFor(averages, 'premium', DENVER, 'CO', NOW), null);
});

test('the islands have no average, because the country’s says nothing about them', () => {
  for (const state of Object.keys(ISLANDS)) assert.equal(averageFor(averages, 'diesel', { lat: 13.48, lng: 144.8 }, state, NOW), null, state);
});

test('every state is in a region', () => {
  const states = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY';
  for (const state of states.split(' ')) assert.ok(areasFor({ lat: 0, lng: 0 }, state).some(([code]) => code.startsWith('R')), state);
});

test('an average that should have been replaced says what day it is from, and is gone after three weeks', () => {
  const day = (days: number) => averageFor(averages, 'regular', DENVER, 'CO', after(days))?.day;
  assert.deepEqual([0, 9.5, 10.5, 20.5, 21.5].map(day), ['', '', 'Dec 21', 'Dec 21', undefined]);
  // It can still tell a slip from a price a while longer.
  assert.deepEqual([21.5, 41.5, 42.5].map((days) => aboutUsual(averages, 'regular', DENVER, 'CO', after(days))), [2650, 2650, null]);
});
