import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tileOf } from '../scripts/data/lib.mjs';
import { readTable, townName } from '../scripts/data/places.mjs';
import { corner, metresTo, shorten } from '../scripts/data/streets.mjs';
import { corrected, osmId, toStation, withoutDuplicates } from '../scripts/data/stations.mjs';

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

test('a correction holds until the map says something else', () => {
  const at = (id, lat, name) => ({ id, lat, lng: -90, name, street: '', town: '', state: 'IL', flags: 2, hours: '' });
  const renamed = { id: 'n1', was: 'Old Name', name: 'New Name', diesel: true };
  assert.deepEqual(corrected([at('n1', 40, 'Old Name')], [renamed]).map((s) => [s.name, s.flags]), [['New Name', 3]]);
  assert.deepEqual(corrected([at('n1', 40, 'Newest Name')], [renamed]).map((s) => [s.name, s.flags]), [['Newest Name', 2]]);
  assert.deepEqual(corrected([], [renamed]), []);

  const missing = { id: 'n90000000000001', name: 'Fuel Stop', lat: 40, lng: -90, street: '1 Main St', town: 'Springfield', state: 'IL' };
  assert.deepEqual(corrected([at('n1', 40, 'Other Gas')], [missing]).map((s) => s.id), ['n1', 'n90000000000001']);
  assert.deepEqual(corrected([at('n1', 40.0005, 'Fuel Stop')], [missing]).map((s) => s.id), ['n1']);
});

test('every correction in the list is complete, and in the data', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const list = read('../scripts/data/corrections.json');
  assert.equal(new Set(list.map((c) => c.id)).size, list.length);
  for (const c of list) {
    assert.ok(c.name && (c.was ? /^[nwr]\d+$/ : /^n9\d{13}$/).test(c.id), c.id);
    if (c.was) continue;
    assert.ok(c.street && c.town && c.state);
    const row = read(`../public/data/stations/${tileOf(c.lat, c.lng)}.json`).find((r) => r[0] === c.id);
    assert.deepEqual(row?.slice(0, 7), [c.id, c.lat, c.lng, c.name, c.street, c.town, c.state]);
  }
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

test('street names are written the way signs write them', () => {
  const names = { 'South State Street': 'S State St', '9700 Montview Boulevard': '9700 Montview Blvd', 'East 700 South': 'E 700 S', '700 South': '700 S', '9th Street': '9th St', '10B West 9th Street': '10B W 9th St', 'North Avenue': 'North Ave', 'South Street': 'South St', 'Avenue D': 'Avenue D', Broadway: 'Broadway', '12 Peachtree Street Northeast': '12 Peachtree St NE', 'US 40': 'US 40', '1 Main St': '1 Main St' };
  for (const [long, short] of Object.entries(names)) assert.equal(shorten(long), short);
});

test('a station without an address gets its corner', () => {
  const road = (name, away, kind) => ({ name, away, kind });
  assert.equal(corner([road('Quebec Street', 40, 'primary'), road('East Colfax Avenue', 30, 'primary'), road('Ulster Way', 28, 'residential')]), 'E Colfax Ave & Quebec St');
  assert.equal(corner([road('East Colfax Avenue', 30, 'primary'), road('West Colfax Avenue', 60, 'primary')]), 'E Colfax Ave');
  assert.equal(corner([road('US 40', 20, 'trunk')]), 'US 40');
  assert.equal(corner([]), '');
});

test('distance to a road is measured to the nearest part of it, not its ends', () => {
  const away = metresTo(40, -90, [-90.01, 40.001], [-89.99, 40.001]);
  assert.ok(Math.abs(away - 111.2) < 1, String(away));
  assert.ok(Math.abs(metresTo(40, -90, [-90, 40.002], [-90, 40.004]) - 222.4) < 1);
});
