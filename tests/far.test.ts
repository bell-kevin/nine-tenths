import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { cellBox, geohash, inBox, milesText, tileBox, tilesIn, touch } from '../src/engine/geo.ts';
import type { Station } from '../src/engine/stations.ts';
import { isBest, judgeAll, otherAt, otherFuel, together } from '../src/hooks/useRows.ts';
import type { AllPrices, Row } from '../src/hooks/useRows.ts';

const NOW = 1_800_000_000;
const station = (id: string, lat: number, lng: number, name = 'Fuel Stop'): Station => ({ id, lat, lng, name, street: '', town: 'Springfield', state: 'IL', diesel: false, allDay: false, e85: false, ethanolfree: false, members: false, base: false, hours: '' });
const row = (id: string, tenths: number | null, more: { name?: string; owner?: string; camera?: boolean } = {}): Row => ({
  station: station(id, 40, -90, more.name),
  distance: 1,
  standing: tenths === null ? 'none' : 'today',
  shown: tenths === null ? null : { tenths, at: NOW, reports: 0, odd: false, rival: null, open: more.owner ? { kind: more.camera ? 'camera' : 'published', name: more.owner, link: '' } : null },
});

test('a geohash turns back into the box around the spot it came from', () => {
  for (const spot of [{ lat: 39.7817, lng: -89.6501 }, { lat: 21.3, lng: -157.86 }, { lat: 64.84, lng: -147.72 }]) {
    const box = cellBox(geohash(spot));
    assert.ok(inBox(spot, box));
    assert.ok(Math.abs(box.north - box.south - 180 / 1024) < 1e-9 && Math.abs(box.east - box.west - 360 / 1024) < 1e-9);
    const files = tilesIn(box);
    assert.ok(files.includes(`${Math.floor(spot.lat * 2)}_${Math.floor(spot.lng * 2)}`));
    assert.ok(files.length <= 4 && files.every((f) => touch(tileBox(f), box)));
  }
});

test('long distances read easily', () => assert.equal(milesText(1834.4), '1,834 mi'));

test('stops with one owner and one price become one group, and nothing else does', () => {
  const pike = { name: 'Pike Fuel', owner: 'Pike Authority' };
  const rows = [row('a', 3399), row('b', 3479, pike), row('c', 3479), row('d', 3479, pike), row('e', 3479, { ...pike, camera: true }), row('f', 3479, pike), row('g', 3499, pike), row('h', null)];
  assert.deepEqual(together(rows).map((g) => g.map((r) => r.station.id).join('')), ['a', 'bdf', 'c', 'e', 'g', 'h']);
  // Two are as easy to read apart.
  assert.deepEqual(together(rows.slice(0, 4)).map((g) => g.length), [1, 1, 1, 1]);
});

test('every station that ties for the lowest price is marked, and only from the last day', () => {
  const rows = [row('a', 3479), row('b', 3479), row('c', 3499)];
  assert.deepEqual(rows.map((r) => isBest(r, rows)), [true, true, false]);
  assert.equal(isBest({ ...rows[0], standing: 'older' }, [{ ...rows[0], standing: 'older' }]), false);
});

test('prices across the country say nothing about what is normal here', () => {
  const report = (id: string, tenths: number) => ({ station: id, prices: { regular: tenths }, at: NOW, key: id, id, cell: '' });
  const near = station('here', 40, -90);
  const far = [0, 1, 2, 3, 4].map((i) => station(`far${i}`, 34, -118 + i / 100));
  const all = [{ station: near, reports: [report('here', 2499)] }, ...far.map((s) => ({ station: s, reports: [report(s.id, 4899)] }))];
  assert.equal(judgeAll(all, new Map(), 'regular', null, NOW).get('here')?.odd, false);
});

test('every station a camera or an operator gives a price for is in the open data', () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const wanted = new Set([...read('cameras/cameras.json').matchAll(/"([nwr]\d{4,})"/g)].map((m) => m[1]));
  assert.ok(wanted.size > 0);
  for (const file of readdirSync(new URL('../public/data/stations', import.meta.url))) for (const [id] of JSON.parse(read(`public/data/stations/${file}`)) as [string][]) wanted.delete(id);
  assert.deepEqual([...wanted], []);
});

test('a price for another fuel is never passed off as no price at all', () => {
  const shown = (tenths: number) => ({ tenths, at: NOW, reports: 1, odd: false, rival: null });
  const prices: AllPrices = { regular: new Map(), midgrade: new Map(), premium: new Map([['n1', shown(4649)]]), diesel: new Map([['n1', shown(4999)], ['n2', shown(5099)]]), ethanolfree: new Map() };
  const rows = [row('n1', null), row('n2', null), row('n3', null)];
  assert.deepEqual(otherAt(prices, 'regular', 'n1'), { fuel: 'premium', shown: shown(4649) });
  assert.equal(otherAt(prices, 'regular', 'n3'), undefined);
  assert.deepEqual(otherFuel(rows, prices, 'regular'), { fuel: 'diesel', count: 2 }, 'the one with the most to show');
  assert.equal(otherFuel([...rows, row('n4', 3099)], prices, 'regular'), null, 'there is a price to look at already');
  assert.equal(otherFuel([row('n3', null)], prices, 'regular'), null);
});
