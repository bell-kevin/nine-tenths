import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTaken, takenOf } from '../src/reader/exif.ts';
import { tagBytes, tagged } from './tags.ts';

const EMPTY = Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
const place = { lat: 39.7817, lng: -89.6501 };
const close = (a: { lat: number; lng: number } | null, b: { lat: number; lng: number }) => assert.ok(a && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4);

test('a picture says when and where it was taken, in either byte order', () => {
  for (const little of [false, true]) {
    const got = readTaken(tagged(EMPTY, { taken: '2026:12:28 17:20:00', zone: '-06:00', place, heard: '2026:12:28 23:19:50', little }));
    assert.equal(got.at, Date.UTC(2026, 11, 28, 23, 20, 0));
    close(got.place, place);
    assert.ok((got.place?.accuracy ?? 1) < 0.1);
    assert.equal(got.hidden, false);
  }
});

test('south and east count too', () => close(readTaken(tagged(EMPTY, { place: { lat: -33.8688, lng: 151.2093 } })).place, { lat: -33.8688, lng: 151.2093 }));

test('a place that Android took out is told apart from one that never was there, and the time stays', () => {
  const blanked = readTaken(tagged(EMPTY, { taken: '2026:12:28 17:20:00', zone: '-06:00', place, blanked: true }));
  assert.deepEqual([blanked.at, blanked.place, blanked.hidden], [Date.UTC(2026, 11, 28, 23, 20, 0), null, true]);
  const never = readTaken(tagged(EMPTY, { taken: '2026:12:28 17:20:00', zone: '-06:00' }));
  assert.deepEqual([never.place, never.hidden], [null, false]);
});

test('a location from farther back on the road only says which town', () => {
  const got = readTaken(tagged(EMPTY, { taken: '2026:12:28 17:20:00', zone: '-06:00', place, heard: '2026:12:28 23:09:00' }));
  assert.equal(got.place?.accuracy, 1);
});

test('without a time zone, the time is on this phone’s own clock', () => assert.equal(readTaken(tagged(EMPTY, { taken: '2026:12:28 17:20:00' })).at, new Date(2026, 11, 28, 17, 20, 0).getTime()));

test('pictures that say nothing, are damaged or are of another kind never stop it', async () => {
  const nothing = { at: null, place: null, hidden: false };
  for (const bytes of [new Uint8Array(0), EMPTY, tagged(EMPTY, { taken: '2026:12:28 17:20:00' }).subarray(0, 40), tagged(EMPTY, { taken: '0000:00:00 00:00:00' })]) assert.deepEqual(readTaken(bytes), nothing);
  // In an iPhone's own kind of picture, the tags are somewhere in the middle.
  const heic = Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, ...new Array(300).fill(7), ...tagBytes({ taken: '2026:12:28 17:20:00', zone: '-06:00', place })]);
  const got = await takenOf(new Blob([heic]));
  assert.equal(got.at, Date.UTC(2026, 11, 28, 23, 20, 0));
  close(got.place, place);
});
