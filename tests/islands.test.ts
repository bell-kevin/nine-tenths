import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asSigned, endsInNine, stateText } from '../src/engine/islands.ts';

test('where signs have no small nine, three digits are the whole price', () => {
  const typed = { regular: 7709, diesel: 8009 };
  assert.deepEqual(asSigned(typed, 'TC'), { regular: 7700, diesel: 8000 });
  assert.deepEqual(asSigned(typed, 'GU'), typed);
  assert.deepEqual(asSigned(typed, 'UT'), typed);
  assert.deepEqual(asSigned(typed, ''), typed, 'a station whose state nobody knows is taken for one in the states');
  assert.deepEqual(asSigned({}, 'TC'), {});
  assert.deepEqual([endsInNine('VI'), endsInNine('MH')], [true, false]);
});

test('towns are written the way people there write them', () => {
  assert.deepEqual(['IL', 'GU', 'VI', 'MP'].map(stateText), ['IL', 'GU', 'USVI', 'CNMI']);
});
