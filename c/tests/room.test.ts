import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PageEnd } from '../src/lib/room.ts';

// A phone 953 pixels tall: 42 for the status bar, 24 for the bar at the bottom, 64 for the browser's address bar.
const [screenHeight, whole, short] = [953, 953 - 42 - 24, 953 - 42 - 24 - 64];
const [shown, hidden] = [42 + 64, 42];
/** A finger that comes down at one height of the screen and leaves at another, with the page beginning at "top" when it does. */
const touch = (end: PageEnd, height: number, top: number, { from = 400, to = 400 } = {}) => {
  end.start({ screenY: from, clientY: from - top });
  return end.isCutOff({ screenY: to, clientY: to - top }, height);
};
const phone = () => new PageEnd(screenHeight);

test('a page pushed down by the address bar is cut off, and only then', () => {
  assert.equal(touch(phone(), whole, shown), true);
  assert.equal(touch(phone(), whole, hidden), false);
  assert.equal(touch(phone(), short, shown), false);
  assert.equal(touch(phone(), short, hidden), false);
});

test('a drag down brings the address bar back after the finger is gone', () => {
  const end = phone();
  assert.equal(touch(end, short, shown), false);
  assert.equal(touch(end, whole, hidden, { from: 600, to: 400 }), false, 'dragging up hides it');
  assert.equal(touch(end, whole, hidden, { from: 400, to: 600 }), true, 'dragging down shows it');
  assert.equal(touch(end, short, hidden, { from: 400, to: 600 }), false, 'a page laid out for the bar fits with it');
  assert.equal(touch(end, whole, hidden, { from: 400, to: 405 }), false, 'a tap changes nothing');
});

test('the browser changes the height of the page some time after the bar has moved', () => {
  const end = phone();
  assert.equal(end.isCutOffNow(short), null, 'nobody has touched it yet, so who knows');
  touch(end, short, shown);
  assert.equal(end.isCutOffNow(short), false, 'short enough whatever the bar does');
  touch(end, short, shown, { from: 600, to: 400 });
  assert.equal(end.isCutOffNow(whole), null, 'it grows because the bar went away');
  assert.equal(touch(end, short + 20, hidden, { from: 400, to: 600 }), false, 'halfway through');
  assert.equal(end.isCutOffNow(whole), true, 'tall again, and the bar is back');
  assert.equal(end.isCutOffNow(short), false);
});

test('the full map brings the address bar back, and nobody dragged', () => {
  const end = phone();
  touch(end, short, shown, { from: 600, to: 400 });
  assert.equal(touch(end, whole, hidden), false);
  end.stopped();
  assert.equal(end.isCutOffNow(whole), true);
  assert.equal(end.isCutOffNow(short), false);
});

test('three buttons at the bottom of the phone hide nothing', () => {
  const end = () => new PageEnd(800);
  assert.equal(touch(end(), 800 - 24 - 48, 24 + 64), true);
  assert.equal(touch(end(), 800 - 24 - 48, 24), false);
});

test('an answer that makes no sense is no answer', () => {
  for (const top of [0, -80, 600, NaN]) assert.equal(touch(phone(), whole, top), null);
});

test('a page that fits knows how far it is from the end of the screen', () => {
  const end = phone();
  assert.equal(touch(end, short, shown), false);
  assert.equal(end.spare(short), 24, 'the bar at the bottom of the phone is there');
  touch(end, whole, hidden);
  assert.equal(end.spare(whole), 24);
  assert.equal(end.spare(953), 0);
});
