import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { geohash } from '../src/engine/geo.ts';
import { KEEP_SECONDS, KIND, aboutStation, makeChange, makeReport, makeWithdrawal, newKey, nitroAt, readChange, readReport, zeroBits } from '../src/engine/post.ts';
import type { RelayEvent } from '../src/engine/post.ts';
import { NOW } from './helpers.ts';

// Real reports take about a second of work; eight bits keep the tests quick.
const BITS = 8;
const { secret, key } = newKey();
const made = makeReport(secret, 'n123', '9q8y', { regular: 2899, diesel: 3599 }, NOW, BITS);
const change = (part: Partial<RelayEvent>): RelayEvent => ({ ...structuredClone(made), ...part });

test('a report survives the trip and says only what it should', () => {
  assert.deepEqual(readReport(JSON.parse(JSON.stringify(made)), NOW, BITS), {
    station: 'n123',
    prices: { regular: 2899, diesel: 3599 },
    cash: {},
    at: NOW,
    key,
    id: made.id,
    cell: '9q8y',
  });
  assert.equal(made.kind, KIND);
  assert.deepEqual(made.tags.map((t) => t[0]), ['d', 'g', 'alt', 'expiration', 'nonce']);
  assert.equal(made.content, '{"regular":2.899,"diesel":3.599}');
});

test('a cash price goes along as a tag, which copies of the page from before it just skip', () => {
  const both = makeReport(secret, 'n123', '9q8y', { regular: 3099, diesel: 3599 }, NOW, BITS, { regular: 2899, diesel: 3699, premium: 3299 });
  assert.equal(both.content, '{"regular":3.099,"diesel":3.599}', 'the card prices stay where they always were');
  assert.deepEqual(both.tags.filter((t) => t[0] === 'cash'), [['cash', 'regular', '2.899']], 'only a lower price, for a fuel that has a card price');
  assert.deepEqual(readReport(both, NOW, BITS)?.cash, { regular: 2899 });
  /** The same report with a tag of its own, properly signed: relays carry whatever anyone writes. */
  const odd = (tag: string[]) => {
    const tags = [...made.tags, tag];
    const id = sha256(utf8ToBytes(JSON.stringify([0, key, NOW, KIND, tags, both.content])));
    return readReport({ ...both, tags, id: bytesToHex(id), sig: bytesToHex(schnorr.sign(id, hexToBytes(secret))) }, NOW, 0);
  };
  for (const tag of [['cash'], ['cash', 'regular'], ['cash', 'kerosene', '2.899'], ['cash', 'regular', '-1'], ['cash', 'regular', '0.899'], ['cash', 'regular', '3.199']]) {
    assert.deepEqual(odd(tag)?.prices, { regular: 3099, diesel: 3599 }, `${tag} leaves the rest alone`);
    assert.deepEqual(odd(tag)?.cash, {}, `${tag} is no cash price`);
  }
});

test('the prices with Nitro go in a report of their own, which older copies of the page skip', () => {
  const nitro = makeReport(secret, nitroAt('n123'), '9q8y', { regular: 2849, diesel: 3449 }, NOW, BITS);
  const { cash, ...rest } = readReport(made, NOW, BITS) ?? {};
  assert.deepEqual(cash, {});
  assert.deepEqual(readReport(nitro, NOW, BITS), { ...rest, prices: { regular: 2849, diesel: 3449 }, nitro: true, id: nitro.id });
  // Before there was such a thing, a report was for what stood in its "d" tag, and that had to be a station.
  const slots = [made, nitro].map((e) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '');
  assert.deepEqual(slots.map((slot) => /^[nwr]\d{1,14}$/.test(slot)), [true, false]);
  // A relay keeps the newest one for each key, kind and "d" tag, so neither ever replaces the other.
  assert.notEqual(slots[0], slots[1]);
  assert.equal(readReport(makeReport(secret, nitroAt('x1'), '9q8y', { regular: 2849 }, NOW, BITS), NOW, BITS), null);
  const [empty, gone] = makeWithdrawal(secret, nitroAt('n123'), '9q8y', nitro.id, NOW + 5);
  assert.deepEqual([readReport(empty, NOW + 5, BITS)?.prices, readReport(empty, NOW + 5, BITS)?.nitro], [{}, true]);
  assert.deepEqual(gone.tags[1], ['a', `${KIND}:${key}:nitro:n123`]);
});

test('changing anything after signing makes it worthless', () => {
  assert.equal(readReport(change({ content: '{"regular":0.999}' }), NOW, BITS), null);
  assert.equal(readReport(change({ created_at: NOW - 1 }), NOW, BITS), null);
  assert.equal(readReport(change({ pubkey: newKey().key }), NOW, BITS), null);
  assert.equal(readReport(change({ sig: '0'.repeat(128) }), NOW, BITS), null);
  assert.equal(readReport(change({ tags: made.tags.map((t) => (t[0] === 'd' ? ['d', 'n999'] : t)) }), NOW, BITS), null);
});

test('a report without enough work is ignored', () => {
  assert.equal(readReport(made, NOW, 24), null);
  const lazy = makeReport(secret, 'n123', '9q8y', { regular: 2899 }, NOW, 0);
  assert.equal(readReport(lazy, NOW, BITS), null);
});

test('the real amount of work is there when asked for', () => {
  const real = makeReport(secret, 'w5', '9q8y', { premium: 3399 }, NOW);
  assert.ok(zeroBits(Buffer.from(real.id, 'hex')) >= 17);
  assert.deepEqual(readReport(real, NOW)?.prices, { premium: 3399 });
});

test('reports from the future or from last week are ignored', () => {
  assert.equal(readReport(made, NOW - 3600, BITS), null);
  assert.equal(readReport(made, NOW + KEEP_SECONDS + 1, BITS), null);
  assert.ok(readReport(made, NOW + KEEP_SECONDS - 60, BITS));
});

test('odd content is ignored: text, unknown fuels, silly prices, wrong places', () => {
  const sneaky = (station: string, cell: string, content: string) => {
    // Signed properly, by someone who writes their own software.
    const event = makeReport(secret, station, cell, { regular: 2899 }, NOW, BITS);
    return readReport({ ...event, content }, NOW, BITS);
  };
  assert.equal(sneaky('n1', '9q8y', '{"regular":"visit my site"}'), null);
  assert.equal(readReport(makeReport(secret, '<b>hi</b>', '9q8y', { regular: 2899 }, NOW, BITS), NOW, BITS), null);
  assert.equal(readReport(makeReport(secret, 'n1', 'aaaa', { regular: 2899 }, NOW, BITS), NOW, BITS), null);
  assert.equal(readReport(makeReport(secret, 'n1', '9q8y', { regular: 10 }, NOW, BITS), NOW, BITS), null);
  for (const junk of [null, 7, 'hello', [], {}, { ...made, tags: 'no' }, { ...made, content: 'not json' }]) assert.equal(readReport(junk, NOW, BITS), null);
});

test('taking a report back leaves an empty one and a delete note, both signed by the same key', () => {
  const [empty, gone] = makeWithdrawal(secret, 'n123', '9q8y', made.id, NOW + 5);
  const read = readReport(empty, NOW + 5, BITS);
  assert.deepEqual(read?.prices, {});
  assert.equal(read?.key, key);
  assert.equal(gone.kind, 5);
  assert.deepEqual(gone.tags[1], ['a', `${KIND}:${key}:n123`]);
});

test('two keys are never the same', () => {
  assert.notEqual(newKey().secret, newKey().secret);
});

const NEW = 'n80000000000001';
const SPOT = { lat: 37.77493, lng: -122.41942 };
const CELL = geohash(SPOT);

test('a note about a station survives the trip, and is no price report', () => {
  const added = makeChange(secret, NEW, CELL, { name: 'Chevron', spot: SPOT }, NOW, BITS);
  assert.deepEqual(readChange(added, NOW, BITS), { station: NEW, name: 'Chevron', spot: SPOT, at: NOW, key, id: added.id, cell: CELL });
  assert.equal(readReport(added, NOW, BITS), null, 'copies of the page from before there were any skip it');
  assert.equal(readChange(made, NOW, BITS), null);
  const renamed = makeChange(secret, 'n123', '9q8y', { name: 'Sinclair', spot: null }, NOW, BITS);
  assert.equal(readChange(renamed, NOW + 300 * 24 * 3600, BITS)?.name, 'Sinclair', 'it lasts longer than a price');
  assert.equal(readChange(renamed, NOW + 366 * 24 * 3600, BITS), null);
  assert.equal(readChange(makeChange(secret, 'n123', '9q8y', { name: '', spot: null }, NOW, BITS), NOW, BITS)?.name, '');
});

test('a note about a station with anything odd in it is ignored', () => {
  const odd = (station: string, name: string, spot: typeof SPOT | null, cell = CELL) => readChange(makeChange(secret, station, cell, { name, spot }, NOW, BITS), NOW, BITS);
  assert.equal(odd('n123', 'visit www.example.com', null), null);
  assert.equal(odd('n123', ' Shell', null), null, 'written another way than it can be shown');
  assert.equal(odd('n123', 'Shell', SPOT), null, 'moving a station that is on the map');
  assert.equal(odd(NEW, 'Shell', null), null, 'a new station without a place');
  assert.equal(odd(NEW, 'Shell', SPOT, 'dr5r'), null, 'a place in another square');
  assert.equal(odd('x123', 'Shell', null), null);
  assert.equal(readChange(makeChange(secret, 'n123', CELL, { name: 'Shell', spot: null }, NOW, 1), NOW, 30), null, 'too little work');
});

test('taking a note about a station back leaves its prices alone', () => {
  const [empty, gone] = makeWithdrawal(secret, aboutStation(NEW), CELL, 'a'.repeat(64), NOW);
  assert.equal(readChange(empty, NOW, BITS)?.name, null);
  assert.equal(readReport(empty, NOW, BITS), null);
  assert.ok(gone.tags.some((t) => t[0] === 'a' && t[1] === `${KIND}:${key}:about:${NEW}`));
});
