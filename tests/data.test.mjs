import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTable, townName } from '../scripts/data/places.mjs';
import { osmId, toStation, withoutDuplicates } from '../scripts/data/stations.mjs';

const feature = (properties, id = 'n1', geometry = { type: 'Point', coordinates: [-90, 40] }) => ({ id, geometry, properties: { amenity: 'fuel', ...properties } });

test('outlines get their own OpenStreetMap number back', () => {
  assert.equal(osmId('n12'), 'n12');
  assert.equal(osmId('a24'), 'w12');
  assert.equal(osmId('a25'), 'r12');
});

test('a station keeps its brand, address and what it sells', () => {
  const s = toStation(feature({ brand: 'Fuel Stop', name: 'Fuel Stop #12', 'addr:housenumber': '1', 'addr:street': 'Main St', 'addr:city': 'Springfield', 'fuel:diesel': 'yes', 'fuel:octane_87': 'yes', opening_hours: '24/7' }), 'IL');
  assert.deepEqual(s, { id: 'n1', lat: 40, lng: -90, name: 'Fuel Stop', street: '1 Main St', town: 'Springfield', state: 'IL', flags: 3, hours: '' });
  const outline = toStation(feature({}, 'a24', { type: 'MultiPolygon', coordinates: [[[[-90, 40], [-90.002, 40], [-90.002, 40.002], [-90, 40.002], [-90, 40]]]] }), 'IL');
  assert.deepEqual([outline.id, outline.lat, outline.lng], ['w12', 40.001, -90.001]);
});

test('places a driver cannot use are left out', () => {
  for (const tags of [{ access: 'private' }, { aeroway: 'fuel' }, { boat: 'yes' }, { 'fuel:lpg': 'yes' }, { 'fuel:propane': 'yes' }, { disused: 'yes' }]) {
    assert.equal(toStation(feature(tags), 'IL'), null, JSON.stringify(tags));
  }
  assert.ok(toStation(feature({ access: 'customers' }), 'IL'));
  assert.ok(toStation(feature({ 'fuel:lpg': 'yes', 'fuel:octane_91': 'yes' }), 'IL'));
});

test('a station drawn twice is kept once; two real neighbors both stay', () => {
  const at = (id, lat, name, street = '') => ({ id, lat, lng: -90, name, street, town: '' });
  assert.deepEqual(withoutDuplicates([at('n1', 40, ''), at('w2', 40.0002, 'Fuel Stop', '1 Main St')]).map((s) => s.id), ['w2']);
  assert.equal(withoutDuplicates([at('n1', 40, 'Fuel Stop'), at('w2', 40.0002, 'Other Gas')]).length, 2);
  assert.equal(withoutDuplicates([at('n1', 40, 'Fuel Stop'), at('w2', 40.002, 'Fuel Stop')]).length, 2);
});

test('Census names become the names people use', () => {
  const names = { 'Clearwater city': 'Clearwater', 'Nashville-Davidson metropolitan government (balance)': 'Nashville', 'Oklahoma City city': 'Oklahoma City', 'Brookline town': 'Brookline', 'Holladay CDP': 'Holladay', 'Boise City city': 'Boise' };
  for (const [raw, name] of Object.entries(names)) assert.equal(townName(raw), name);
});

test('both ways the Census separates its columns are read', () => {
  for (const sep of ['|', '\t']) {
    const [row] = readTable(['USPS', 'GEOID', 'NAME', 'INTPTLAT  '].join(sep) + '\n' + ['IL', '17', 'Springfield city', ' 39.7 '].join(sep) + '\n');
    assert.deepEqual(row, { USPS: 'IL', GEOID: '17', NAME: 'Springfield city', INTPTLAT: '39.7' });
  }
});
