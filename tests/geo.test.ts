import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellsNear, geohash, inBox, measureFrom, miles, milesText, nearest, tileBox, tilesNear, touch } from '../src/engine/geo.ts';
import { tileOf } from '../scripts/data/lib.mjs';

const PARK = { lat: 40.7826, lng: -73.9656 };

test('geohash matches the published examples', () => {
  assert.equal(geohash({ lat: 57.64911, lng: 10.40744 }, 11), 'u4pruydqqvj');
  assert.equal(geohash({ lat: 42.605, lng: -5.603 }, 5), 'ezs42');
  assert.equal(geohash({ lat: 40.6892, lng: -74.0445 }, 8), 'dr5r7p4r');
});

test('distance between two known cities is right to a mile', () => {
  const d = miles({ lat: 40.7128, lng: -74.006 }, { lat: 34.0522, lng: -118.2437 });
  assert.ok(Math.abs(d - 2446) < 2, String(d));
});

test('the squares asked for cover every spot in the circle', () => {
  for (const spot of [PARK, { lat: 64.84, lng: -147.72 }, { lat: 21.31, lng: -157.86 }]) {
    const cells = new Set(cellsNear(spot, 25));
    const tiles = new Set(tilesNear(spot, 25));
    for (let i = 0; i < 400; i++) {
      const angle = i * 0.7;
      const reach = (i / 400) * 24.9;
      const at = {
        lat: spot.lat + (reach / 69.05) * Math.sin(angle),
        lng: spot.lng + (reach / 69.05 / Math.cos((spot.lat * Math.PI) / 180)) * Math.cos(angle),
      };
      assert.ok(cells.has(geohash(at)), `missing ${geohash(at)}`);
      assert.ok(tiles.has(tileOf(at.lat, at.lng)), `missing ${tileOf(at.lat, at.lng)}`);
    }
    assert.ok(cells.size <= 60, `${cells.size} squares is too many to ask for`);
  }
});

test('a map that reaches over the 180th meridian finds both sides', () => {
  // The middle is near Guam, so Hawaii is at 202 and Pago Pago at 189.
  const pacific = { south: -30, north: 40, west: 100, east: 210 };
  for (const spot of [{ lat: 13.48, lng: 144.8 }, { lat: 21.3, lng: -157.86 }, { lat: -14.28, lng: -170.7 }]) {
    assert.ok(inBox(spot, pacific));
    assert.ok(touch(tileBox(tileOf(spot.lat, spot.lng)), pacific));
  }
  assert.ok(!inBox(PARK, pacific));
  assert.ok(!touch(tileBox(tileOf(PARK.lat, PARK.lng)), pacific));
  // The same from Hawaii's side, where Guam is at -215.
  assert.ok(inBox({ lat: 13.48, lng: 144.8 }, { south: -30, north: 40, west: -220, east: -110 }));
});

test('distances read naturally', () => {
  assert.equal(milesText(0.04, true), 'right here');
  assert.equal(milesText(0.04), 'under 0.1 mi', 'the middle of a map is not where anyone is');
  assert.equal(milesText(1.24), '1.2 mi');
  assert.equal(milesText(9.97), '10 mi');
  assert.equal(milesText(12.4), '12 mi');
});

test('the list holds what is in reach, and stretches where there is little', () => {
  const at = (id: number, north: number) => ({ id, lat: 43 + north / 69.05, lng: -107 });
  const spot = { lat: 43, lng: -107 };
  const all = [at(1, 40), at(2, 3), at(3, 60), at(4, 5), at(5, 9)];
  assert.deepEqual(nearest(all, spot, 6, 1).map((s) => s.id), [2, 4]);
  assert.deepEqual(nearest(all, spot, 6, 4).map((s) => s.id), [2, 4, 5, 1]);
  assert.deepEqual(nearest([], spot, 6, 4), []);
});

test('distances start from the person while they are around, and say so when they do not', () => {
  const me = { lat: 39.78, lng: -89.65, accuracy: 0.01, at: 0 };
  const acrossTown = { lat: 39.8, lng: -89.62 };
  const chicago = { lat: 41.88, lng: -87.63 };
  assert.deepEqual(measureFrom(me, acrossTown, null), { spot: me, is: 'me', exact: true });
  assert.deepEqual(measureFrom({ ...me, accuracy: 1.2 }, acrossTown, null).exact, false, 'a rough location is never "right here"');
  assert.deepEqual(measureFrom(null, acrossTown, null), { spot: acrossTown, is: 'map', exact: false });
  assert.deepEqual(measureFrom(me, chicago, null), { spot: chicago, is: 'away', exact: false });
  assert.equal(measureFrom(me, chicago, { south: 36, north: 43, west: -92, east: -87 }).is, 'me', 'both are on the map');
});
