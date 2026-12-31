import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pileUp } from '../src/engine/piles.ts';
import type { Bubble } from '../src/engine/piles.ts';

const at = (id: string, x: number, y: number): Bubble => ({ id, x, y, half: 44, high: 41 });
const [TOP, BOTTOM] = [80, 800];

test('a price counts for the shown one nearest to its station, not for the one that covers it', () => {
  // A phone zoomed out to the whole country. The bubble by the lake is cheaper, and reaches all the way to the coast.
  const lake = at('lake', 283, 526);
  const coast = Array.from({ length: 22 }, (_, i) => at(`coast${i}`, 368 + (i % 8) * 2, 540 + (i % 5) * 3));
  const { hidden, piles } = pileUp([lake, ...coast], TOP, BOTTOM);
  const [first, ...others] = [...piles.keys()].filter((id) => id !== 'lake');
  assert.deepEqual(others, [], 'one bubble for the whole coast');
  assert.ok(coast.findIndex((c) => c.id === first) > 0, 'the first few lie under the one by the lake');
  assert.deepEqual(piles.get('lake'), []);
  assert.equal(piles.get(first)?.length, 21);
  assert.equal(hidden.size, 21);
});

test('every price is on the map or counted exactly once', () => {
  const bubbles = Array.from({ length: 300 }, (_, i) => at(`n${i}`, (i * 137) % 400, 130 + ((i * 89) % 660)));
  const { hidden, piles } = pileUp(bubbles, TOP, BOTTOM);
  const seen = [...piles].flatMap(([id, more]) => [id, ...more]);
  assert.equal(new Set(seen).size, seen.length);
  assert.deepEqual(new Set([...piles.values()].flat()), hidden);
  assert.equal(seen.length, 300);
});

test('one that only the search box or the bottom edge covers is hidden, and counts for no other', () => {
  const { hidden, piles } = pileUp([at('free', 200, 300), at('high', 210, 100), at('low', 200, 799)], TOP, BOTTOM);
  assert.deepEqual([...hidden], ['high', 'low']);
  assert.deepEqual([...piles], [['free', []]]);
  assert.deepEqual([...pileUp([at('high', 210, 100)], TOP, BOTTOM).piles], []);
});

test('with room for all of them, nothing waits', () => {
  const { hidden, piles } = pileUp([at('a', 100, 300), at('b', 200, 300), at('c', 100, 400)], TOP, BOTTOM);
  assert.equal(hidden.size, 0);
  assert.equal(piles.size, 3);
});
