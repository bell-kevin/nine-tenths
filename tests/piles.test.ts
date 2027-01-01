import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paddingFor, pileUp, wholeView } from '../src/engine/piles.ts';
import type { Bubble, Free } from '../src/engine/piles.ts';

const at = (id: string, x: number, y: number): Bubble => ({ id, x, y, half: 44, high: 41 });
const open: Free = { left: 0, right: 412, top: 80, bottom: 800, blocks: [] };

test('a price counts for the shown one nearest to its station, not for the one that covers it', () => {
  // A phone zoomed out to the whole country. The bubble by the lake is cheaper, and reaches all the way to the coast.
  const lake = at('lake', 283, 526);
  const coast = Array.from({ length: 22 }, (_, i) => at(`coast${i}`, 368 + (i % 8) * 2, 540 + (i % 5) * 3));
  const { hidden, piles, slides } = pileUp([lake, ...coast], open);
  const [first, ...others] = [...piles.keys()].filter((id) => id !== 'lake');
  assert.deepEqual(others, [], 'one bubble for the whole coast');
  assert.deepEqual(piles.get('lake'), []);
  assert.equal(piles.get(first)?.length, 21);
  assert.equal(hidden.size, 21);
  // The one on the coast only fits on the screen where the other one was, so that one moves over.
  assert.deepEqual([...slides], [['lake', -12], [first, -3]]);
});

test('every price is on the map or counted exactly once', () => {
  const bubbles = Array.from({ length: 300 }, (_, i) => at(`n${i}`, (i * 137) % 400 + 5, 130 + ((i * 89) % 660)));
  const { hidden, piles } = pileUp(bubbles, open);
  const seen = [...piles].flatMap(([id, more]) => [id, ...more]);
  assert.equal(new Set(seen).size, seen.length);
  assert.deepEqual(new Set([...piles.values()].flat()), hidden);
  assert.equal(seen.length, 300);
});

test('one that only the search box or the bottom edge covers is hidden, and counts for no other', () => {
  const { hidden, piles } = pileUp([at('free', 200, 300), at('high', 210, 100), at('low', 200, 799)], open);
  assert.deepEqual([...hidden], ['high', 'low']);
  assert.deepEqual([...piles], [['free', []]]);
  assert.deepEqual([...pileUp([at('high', 210, 100)], open).piles], []);
});

test('with room for all of them, nothing waits', () => {
  const { hidden, piles } = pileUp([at('a', 100, 300), at('b', 200, 300), at('c', 100, 400)], open);
  assert.equal(hidden.size, 0);
  assert.equal(piles.size, 3);
});

test('a bubble near the side of the screen moves over until all of it shows, and its tip stays on the station', () => {
  const { slides, hidden } = pileUp([at('west', 20, 300), at('middle', 200, 300), at('east', 405, 300)], open);
  assert.equal(hidden.size, 0);
  assert.deepEqual([...slides], [['west', 27], ['middle', 0], ['east', -40]]);
  assert.deepEqual([...pileUp([at('gone', -5, 300)], open).hidden], ['gone'], 'its station is off the screen');
});

test('a button or a card on the map covers no bubble', () => {
  const card = { left: 10, right: 282, top: 70, bottom: 230 };
  const sideways: Free = { left: 0, right: 883, top: 0, bottom: 314, blocks: [card] };
  const { slides, hidden } = pileUp([at('beside', 300, 200), at('under', 200, 200), at('below', 150, 290), at('just below', 150, 250)], sideways);
  assert.deepEqual([...slides], [['beside', 29], ['below', 0]]);
  assert.deepEqual([...hidden], ['under', 'just below']);
});

test('a count on top of a bubble gets its own room', () => {
  const near = [at('a', 200, 300), at('b', 203, 301), at('above', 200, 245)];
  assert.deepEqual([...pileUp(near, open).slides.keys()], ['a', 'above']);
  const { piles } = pileUp(near, open, 17);
  assert.deepEqual([...piles], [['a', ['b', 'above']]]);
  // Alone there's no count, so nothing changes.
  assert.deepEqual([...pileUp([near[0], near[2]], open, 17).slides.keys()], ['a', 'above']);
});

test('with counts on top, every price is still on the map or counted exactly once', () => {
  const bubbles = Array.from({ length: 100 }, (_, i) => at(`n${i}`, ((i * 137) % 400) + 5, 150 + ((i * 89) % 640)));
  const { hidden, piles } = pileUp(bubbles, open, 17);
  const seen = [...piles].flatMap(([id, more]) => [id, ...more]);
  assert.equal(new Set(seen).size, 100);
  assert.deepEqual(new Set([...piles.values()].flat()), hidden);
});

test('the dot where the person is stays in view, and no price lies on it if it can help it', () => {
  const dotAt = (x: number, y: number) => ({ ...open, me: { left: x - 12, right: x + 12, top: y - 12, bottom: y + 12 } });
  assert.deepEqual([...pileUp([at('here', 200, 300)], dotAt(200, 300)).slides], [['here', 0]], 'at the station itself, only the tip is there');
  assert.deepEqual([...pileUp([at('south', 230, 330)], dotAt(200, 300)).slides], [['south', 29]]);
  assert.deepEqual([...pileUp([at('just south', 200, 330)], dotAt(200, 300)).slides], [['just south', 0]], 'too far to go, so the dot lies on it');
});

test('the middle of the map is the middle of what can be seen', () => {
  const search = { left: 8, right: 230, top: 8, bottom: 56 };
  const snap = { left: 320, right: 419, top: 8, bottom: 56 };
  const card = { left: 8, right: 419, top: 740, bottom: 850 };
  assert.deepEqual(paddingFor([search, snap, card], 427, 860, 860), { top: 56, bottom: 120, left: 0, right: 0 });
  assert.deepEqual(paddingFor([search, snap], 427, 400, 380), { top: 56, bottom: 20, left: 0, right: 0 }, 'the list covers the lowest part');
  const beside = [{ left: 10, right: 280, top: 8, bottom: 56 }, { left: 10, right: 280, top: 66, bottom: 210 }, { left: 780, right: 873, top: 8, bottom: 56 }];
  assert.deepEqual(paddingFor(beside, 883, 314, 314), { top: 0, bottom: 0, left: 280, right: 0 }, 'held sideways');
});

test('a part of a pixel never makes a side less than nothing', () => {
  for (const edge of [314.44, 315, 400]) assert.equal(paddingFor([], 902, 314, edge).bottom, 0);
});

test('a pile with no room for its count under a button is counted on the next price, not lost', () => {
  const button = { left: 340, right: 400, top: 200, bottom: 300 };
  const coast = Array.from({ length: 7 }, (_, i) => at(`coast${i}`, 380 + i, 354));
  const { hidden, piles } = pileUp([at('lake', 200, 354), ...coast], { ...open, blocks: [button] }, 12);
  const seen = [...piles].flatMap(([id, more]) => [id, ...more]);
  assert.equal(new Set(seen).size, 8);
  assert.equal(hidden.size + piles.size, 8);
  // And when nothing else shows, nothing counts them either.
  assert.doesNotThrow(() => pileUp(coast, { ...open, blocks: [button] }, 12));
});

test('zoomed out to about the whole country, the map shows both coasts', () => {
  const whole = { lat: 38, lng: -95.9, zoom: 2.3 };
  const west = { lat: 47, lng: -120 };
  assert.deepEqual(wholeView({ ...west, zoom: 2.5 }, whole, 6), whole, 'a little too close: one coast would be cut off');
  assert.deepEqual(wholeView({ lat: 30, lng: -80, zoom: 1.6 }, whole, 2.3), { ...whole, zoom: 1.6 }, 'further out it stays that far out');
  assert.equal(wholeView({ ...west, zoom: 2.8 }, whole, 6), null, 'somebody who looks at the West stays there');
  assert.equal(wholeView({ lat: 13.4, lng: 144.8, zoom: 1.6 }, whole, 6), null, 'Guam stays in view');
});

test('on the way in, the map stops at the whole country only around its middle', () => {
  const whole = { lat: 38, lng: -95.9, zoom: 2.3 };
  const middle = { lat: 39, lng: -96 };
  assert.deepEqual(wholeView({ ...middle, zoom: 2.5 }, whole, 1.5), whole);
  assert.equal(wholeView({ lat: 41, lng: -80, zoom: 2.5 }, whole, 1.5), null, 'somebody goes to the East');
  assert.equal(wholeView({ ...middle, zoom: 2.6 }, whole, 2.3), null, 'it never pulls back from the whole country');
  assert.equal(wholeView({ ...middle, zoom: 2 }, whole, 1.5), null, 'all of it is on the screen already');
});
