import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutUsual, averageFor } from '../src/engine/averages.ts';
import type { Averages } from '../src/engine/averages.ts';
import { aboutStation, freeAt, makeReport, newKey, nitroAt, readReport, stationOf } from '../src/engine/post.ts';
import { NOW } from './helpers.ts';

const BITS = 4;
const { secret } = newKey();

test('gas without ethanol goes out in a report of its own, so copies that do not know it keep the other prices', () => {
  const report = makeReport(secret, freeAt('n123'), '9q8y', { ethanolfree: 3899 }, NOW, BITS, { ethanolfree: 3799 });
  assert.equal(report.content, '{"ethanolfree":3.899}');
  const read = readReport(report, NOW, BITS);
  assert.deepEqual([read?.station, read?.prices, read?.cash, read?.nitro, read?.free], ['n123', { ethanolfree: 3899 }, { ethanolfree: 3799 }, undefined, true]);
  assert.equal(stationOf(freeAt('w5')), 'w5');
});

test('each report holds only what it is for', () => {
  assert.equal(readReport(makeReport(secret, 'n123', '9q8y', { regular: 2999, ethanolfree: 3899 }, NOW, BITS), NOW, BITS), null);
  assert.equal(readReport(makeReport(secret, freeAt('n123'), '9q8y', { regular: 2999 }, NOW, BITS), NOW, BITS), null);
  assert.equal(readReport(makeReport(secret, freeAt('x1'), '9q8y', { ethanolfree: 3899 }, NOW, BITS), NOW, BITS), null);
});

test('with Nitro it has a place of its own too, apart from what Nitro makes of the grades', () => {
  const report = makeReport(secret, nitroAt(freeAt('n123')), '9q8y', { ethanolfree: 3749 }, NOW, BITS);
  const read = readReport(report, NOW, BITS);
  assert.deepEqual([read?.station, read?.prices, read?.cash, read?.nitro, read?.free], ['n123', { ethanolfree: 3749 }, undefined, true, true]);
  assert.equal(readReport(makeReport(secret, nitroAt('n123'), '9q8y', { regular: 2849, ethanolfree: 3749 }, NOW, BITS), NOW, BITS), null);
  for (const slot of ['n5', freeAt('n5'), nitroAt('n5'), nitroAt(freeAt('n5')), aboutStation('n5')]) assert.equal(stationOf(slot), 'n5');
  // In any other order it's nothing.
  for (const slot of [freeAt(nitroAt('n5')), freeAt(freeAt('n5')), nitroAt(nitroAt('n5')), freeAt(aboutStation('n5'))]) assert.equal(readReport(makeReport(secret, slot, '9q8y', { ethanolfree: 3749 }, NOW, BITS), NOW, BITS), null, slot);
});

test('it has no average to show, and still a price that cannot be right is told', () => {
  const averages: Averages = { weeks: ['2026-12-21'], areas: { NUS: { regular: [3], premium: [3.9] } } };
  const spot = { lat: 40, lng: -90 };
  const now = Date.parse('2026-12-23T12:00:00Z') / 1000;
  assert.equal(averageFor(averages, 'ethanolfree', spot, 'IL', now), null);
  assert.equal(aboutUsual(averages, 'ethanolfree', spot, 'IL', now), 3600);
  assert.equal(aboutUsual(averages, 'premium', spot, 'IL', now), 3900);
  assert.equal(aboutUsual(null, 'ethanolfree', spot, 'IL', now), null);
});
