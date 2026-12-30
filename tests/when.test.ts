import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whenChoices } from '../src/components/when.ts';

const at = (text: string) => new Date(text).getTime();
const names = (text: string) => whenChoices(at(text)).map((c) => c.name);

test('when a picture was taken takes one tap, newest first', () => {
  assert.deepEqual(names('2026-12-29T22:50'), ['In the last hour', 'Earlier this evening', 'This afternoon', 'This morning', 'Overnight', 'Yesterday']);
  assert.deepEqual(names('2026-12-29T17:30'), ['In the last hour', 'This afternoon', 'This morning', 'Overnight', 'Yesterday']);
  assert.deepEqual(names('2026-12-29T01:10'), ['In the last hour', 'Yesterday']);
});

test('each stands for the start of its time, so no price looks fresher than it is', () => {
  const now = at('2026-12-29T22:50');
  const choices = whenChoices(now);
  assert.deepEqual(choices.map((c) => c.at), ['2026-12-29T21:50', '2026-12-29T17:00', '2026-12-29T12:00', '2026-12-29T05:00', '2026-12-29T00:00', '2026-12-28T05:00'].map(at));
  for (let hour = 0; hour < 24; hour++) {
    const then = now + hour * 3600_000;
    const times = whenChoices(then).map((c) => c.at);
    assert.ok(times.every((t, i) => t < then && (i === 0 || t < times[i - 1])), new Date(then).toString());
  }
});
