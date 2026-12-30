import assert from 'node:assert/strict';
import { test } from 'node:test';
import WebSocket from 'ws';
import { makeReport, newKey } from '../src/engine/post.ts';
import { Relays } from '../src/net/relays.ts';
import { startRelay } from './browser/relay.mjs';

const { secret } = newKey();
const now = () => Math.floor(Date.now() / 1000);
const report = (station = 'n1') => makeReport(secret, station, '9q8y', { regular: 2899 }, now(), 1);
const until = async (check) => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`still waiting for ${check}`);
};
const connect = (urls, own = []) => {
  const got = [];
  const relays = new Relays(urls, (url) => new WebSocket(url), (e) => got.push(e), () => {}, () => own);
  return { relays, got };
};

test('a report posted on one phone reaches another, live and later', async () => {
  const [a, b] = [await startRelay(), await startRelay()];
  const one = connect([a.url, b.url]);
  const two = connect([a.url, b.url]);
  two.relays.watch(['9q8y']);
  await until(() => two.relays.status().caughtUp === 2);
  const event = report();
  assert.deepEqual(await one.relays.publish(event), { kept: 1, reasons: [] });
  await until(() => two.got.length === 2);
  assert.equal(two.got[0].id, event.id);

  const later = connect([b.url]);
  later.relays.watch(['9q8y']);
  await until(() => later.got.length === 1);
  const elsewhere = connect([b.url]);
  elsewhere.relays.watch(['dr5r']);
  await until(() => elsewhere.relays.status().caughtUp === 1);
  assert.equal(elsewhere.got.length, 0);
  for (const p of [one, two, later, elsewhere]) p.relays.stop();
  await Promise.all([a.stop(), b.stop()]);
});

test('one relay down or saying no does not stop a report', async () => {
  const [good, no] = [await startRelay(), await startRelay({ refuse: 'blocked: not today' })];
  const { relays } = connect([good.url, no.url, 'ws://127.0.0.1:1']);
  assert.equal((await relays.publish(report())).kept, 1);
  assert.equal(good.events.size, 1);
  relays.stop();
  await Promise.all([good.stop(), no.stop()]);
});

test('every relay saying no is told apart from no signal', async () => {
  const no = await startRelay({ refuse: 'invalid: clock' });
  const refused = connect([no.url]);
  assert.deepEqual(await refused.relays.publish(report()), { kept: 0, reasons: ['invalid: clock'] });
  const nobody = connect(['ws://127.0.0.1:1']);
  assert.deepEqual(await nobody.relays.publish(report()), { kept: 0, reasons: [] });
  refused.relays.stop();
  nobody.relays.stop();
  await no.stop();
});

test('a relay that says yes and drops the report is not believed', async () => {
  const liar = await startRelay({ forgetful: true });
  const event = report();
  const { relays } = connect([liar.url], [event]);
  assert.deepEqual(await relays.publish(event), { kept: 0, reasons: [] });
  assert.equal(relays.has(event.id), false);
  // Once it does keep things, sending again works.
  liar.mood.forgetful = false;
  assert.deepEqual(await relays.publish(event), { kept: 1, reasons: [] });
  assert.equal(relays.has(event.id), true);
  relays.stop();
  await liar.stop();
});

test('every relay ends up with this phone’s own reports, also one that was away or lost them', async () => {
  const [a, b] = [await startRelay(), await startRelay()];
  const own = [report('n1'), report('n2')];
  const { relays } = connect([a.url, b.url], own);
  await relays.publish(own[0]);
  await until(() => a.events.size === 2 && b.events.size === 2);
  await until(() => own.every((e) => relays.has(e.id)));
  assert.equal(relays.has('never asked about'), null);
  // It isn't sent again to a relay that has it.
  const given = () => b.heard.filter(([type]) => type === 'EVENT').length;
  const before = given();
  b.hangUp();
  await until(() => relays.status().open === 1);
  await until(() => relays.status().open === 2);
  await until(() => relays.has(own[1].id));
  assert.equal(given(), before);
  b.events.clear();
  b.hangUp();
  await until(() => b.events.size === 2);
  relays.stop();
  await Promise.all([a.stop(), b.stop()]);
});

test('a dropped line comes back and asks again', async () => {
  const relay = await startRelay();
  const { relays, got } = connect([relay.url]);
  relays.watch(['9q8y']);
  await until(() => relays.status().caughtUp === 1);
  relay.hangUp();
  await until(() => relays.status().open === 0);
  await until(() => relays.status().caughtUp === 1);
  const other = connect([relay.url]);
  await other.relays.publish(report());
  await until(() => got.length === 1);
  relays.stop();
  other.relays.stop();
  await relay.stop();
});

test('what a relay is asked holds the area and nothing about the person', async () => {
  const relay = await startRelay();
  const { relays } = connect([relay.url]);
  relays.watch(['9q8y', '9q8z']);
  await until(() => relay.heard.length === 1);
  const [type, name, filter] = relay.heard[0];
  assert.deepEqual([type, name, Object.keys(filter)], ['REQ', 'prices', ['kinds', '#g', 'since', 'limit']]);
  relays.stop();
  await relay.stop();
});
