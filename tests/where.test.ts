import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toStation } from '../src/engine/stations.ts';
import { namedOnSign, otherBrand, whichStation } from '../src/engine/where.ts';

const at = (id: string, name: string, lat: number, lng: number) => toStation([id, lat, lng, name]);
// A thousandth of a degree of latitude is about 0.07 miles.
const here = { lat: 40, lng: -90 };

test('the only station in sight is the one', () => {
  const list = [at('n1', 'Prairie Gas', 40.001, -90), at('n2', 'Far Gas', 40.02, -90)];
  const guess = whichStation(list, here, 0.01, ['REGULAR', 'DIESEL']);
  assert.equal(guess.station?.id, 'n1');
  assert.deepEqual(guess.choices.map((s) => s.id), ['n1', 'n2']);
});

test('two stations across the road from each other: the name on the sign settles it', () => {
  const list = [at('n1', 'Shell', 40.001, -90), at('n2', 'Chevron', 40.0012, -90.0005)];
  assert.equal(whichStation(list, here, 0.01, ['Chevron', 'Food Mart', 'Regular']).station?.id, 'n2');
  assert.equal(whichStation(list, here, 0.01, ['CHEVR0N', 'Regular']).station?.id, 'n2');
});

test('two stations and no name on the sign: the person says', () => {
  const list = [at('n1', 'Shell', 40.001, -90), at('n2', 'Chevron', 40.0012, -90.0005)];
  const guess = whichStation(list, here, 0.01, ['Regular']);
  assert.equal(guess.station, null);
  assert.equal(guess.choices.length, 2);
});

test('two stations of the same name in sight: the person says', () => {
  const list = [at('n1', 'Shell', 40.001, -90), at('n2', 'Shell', 40.003, -90)];
  assert.equal(whichStation(list, here, 0.01, ['Shell']).station, null);
});

test('a sign with another name than the only station nearby is not that station', () => {
  const list = [at('n1', 'Shell', 40.001, -90)];
  assert.equal(whichStation(list, here, 0.01, ['SINCLAIR', 'Regular']).station, null);
  // The map often has a station without its name; ask then, too.
  assert.equal(whichStation([at('n1', '', 40.001, -90)], here, 0.01, ['SINCLAIR']).station, null);
});

test('standing at one station with the next one down the road', () => {
  const list = [at('n1', 'Prairie Gas', 40.0005, -90), at('n2', 'Corner Fuel', 40.004, -90)];
  assert.equal(whichStation(list, here, 0.01, []).station?.id, 'n1');
  // A phone that only knows its location to a quarter mile can't tell.
  assert.equal(whichStation(list, here, 0.25, []).station, null);
});

test('nothing in sight still offers what is close', () => {
  const guess = whichStation([at('n1', 'Shell', 40.012, -90)], here, 0.01, []);
  assert.equal(guess.station, null);
  assert.equal(guess.choices.length, 1);
  assert.deepEqual(whichStation([], here, 0.01, []), { station: null, choices: [] });
});

test('names on signs', () => {
  assert.ok(namedOnSign({ name: 'Circle K' }, ['CIRCLE K']));
  assert.ok(namedOnSign({ name: 'Kwik Trip' }, ['KWIKTRIP']));
  assert.ok(namedOnSign({ name: "Love's" }, ['LOVES', 'Travel Stop']));
  assert.ok(namedOnSign({ name: '7-Eleven' }, ['ELEVEN']));
  assert.ok(namedOnSign({ name: '76' }, ['76']));
  assert.ok(namedOnSign({ name: 'BP' }, ['bp']));
  // Words on every sign say nothing about which station it is.
  assert.ok(!namedOnSign({ name: 'Food Mart Gas' }, ['FOOD MART', 'GAS']));
  assert.ok(!namedOnSign({ name: '76' }, ['3.76', 'Regular']));
});

test('a sign of another chain is noticed, and only when that is plain', () => {
  assert.equal(otherBrand({ name: 'Phillips 66' }, ['Sinclair', 'Regular', '2.89']), 'Sinclair');
  assert.equal(otherBrand({ name: 'Chevron' }, ['Chevron', 'Sinetan', 'Sinclair']), null);
  assert.equal(otherBrand({ name: 'Chevron' }, ['Regular', '3.09']), null);
  // A small station can sell a big brand's gas.
  assert.equal(otherBrand({ name: 'Steve and Walts' }, ['Sinclair']), null);
});
