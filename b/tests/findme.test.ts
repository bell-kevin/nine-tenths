import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Me } from '../src/engine/geo.ts';
import { findMe } from '../src/lib/findme.ts';

/** A phone that says what it's told to, and knows whether its GPS is still on. */
function phone() {
  let say: PositionCallback = () => {};
  let fail: PositionErrorCallback = () => {};
  const it = {
    on: false,
    watchPosition(ok: PositionCallback, bad?: PositionErrorCallback | null) {
      [say, fail, it.on] = [ok, bad ?? fail, true];
      return 7;
    },
    clearWatch(id: number) {
      if (id === 7) it.on = false;
    },
    /** "accuracy" is in metres, the way phones say it. */
    at: (latitude: number, longitude: number, accuracy: number) => say({ coords: { latitude, longitude, accuracy }, timestamp: Date.now() } as GeolocationPosition),
    sorry: (code: number) => fail({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError),
  };
  return it;
}
const listen = (hold = false) => {
  const gps = phone();
  const heard: Me[] = [];
  const ended: (number | null)[] = [];
  const stop = findMe({ onFix: (me) => heard.push(me), onEnd: (error) => ended.push(error?.code ?? null), hold }, gps);
  return { gps, heard, ended, stop: () => stop?.() };
};

test('the dot follows the answer as it gets better, and then the GPS rests', () => {
  const { gps, heard, ended } = listen();
  gps.at(40.008, -90, 1400);
  gps.at(40.001, -90, 120);
  assert.equal(gps.on, true);
  gps.at(40, -90, 15);
  assert.deepEqual(heard.map((m) => m.lat), [40.008, 40.001, 40]);
  assert.equal(gps.on, false);
  assert.deepEqual(ended, [null]);
});

test('a rougher answer about the same place changes nothing, but one from far off does', () => {
  const { gps, heard } = listen();
  gps.at(40, -90, 100);
  gps.at(40.005, -90, 1500);
  assert.equal(heard.length, 1);
  gps.at(40.1, -90, 1500);
  assert.equal(heard.length, 2);
});

test('a phone that only gives a rough location is not asked forever', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { gps, heard, ended } = listen();
  gps.at(40, -90, 2000);
  mock.timers.tick(11_000);
  assert.equal(gps.on, true);
  mock.timers.tick(1_500);
  assert.equal(gps.on, false);
  assert.equal(heard.length, 1);
  assert.deepEqual(ended, [null]);
  mock.timers.reset();
});

test('looking again later says nothing until the answer is good, or as good as it gets', () => {
  const quick = listen(true);
  quick.gps.at(40.008, -90, 1400);
  assert.equal(quick.heard.length, 0);
  quick.gps.at(40, -90, 15);
  assert.deepEqual(quick.heard.map((m) => m.lat), [40]);
  const stopped = listen(true);
  stopped.gps.at(40.008, -90, 1400);
  stopped.stop();
  assert.equal(stopped.heard.length, 1);
  assert.equal(stopped.gps.on, false);
});

test('no answer at all says why', () => {
  const { gps, heard, ended, stop } = listen();
  gps.sorry(1);
  stop();
  assert.deepEqual([heard.length, ended, gps.on], [0, [1], false]);
  const late = listen();
  late.gps.at(40, -90, 400);
  late.gps.sorry(3);
  assert.deepEqual([late.ended, late.gps.on], [[null], false], 'it had an answer before');
});

test('a phone that loses itself for a moment is listened to a little longer', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { gps, heard, ended } = listen();
  gps.at(40.008, -90, 1400);
  gps.sorry(2);
  gps.at(40, -90, 15);
  assert.deepEqual([heard.length, ended, gps.on], [2, [null], false]);
  const slow = listen();
  slow.gps.sorry(2);
  mock.timers.tick(1_000);
  slow.gps.at(40, -90, 15);
  assert.deepEqual([slow.heard.length, slow.ended], [1, [null]]);
  const lost = listen();
  lost.gps.sorry(2);
  assert.equal(lost.gps.on, true);
  mock.timers.tick(3_500);
  assert.deepEqual([lost.ended, lost.gps.on], [[2], false]);
  mock.timers.reset();
});
