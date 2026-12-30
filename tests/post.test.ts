import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { KEEP_SECONDS, KIND, makeReport, makeWithdrawal, newKey, readReport, zeroBits } from '../src/engine/post.ts';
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
