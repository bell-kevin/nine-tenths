import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closerLooks, sharperPart } from '../src/reader/picture.ts';
import type { Line } from '../src/reader/ocr.ts';

const line = (text: string, x: number, y: number, height: number): Line => ({
  text,
  box: { x, y, width: height * text.length * 0.6, height, angle: 0 },
  characters: [...text].map((c, i) => ({ text: c, sure: 0.99, at: (i + 0.5) / text.length })),
});

test('a closer look takes all four quarters first, then the middle, and never leaves the picture', () => {
  for (const [width, height] of [[3840, 2160], [2160, 3840], [2000, 1500]]) {
    const rounds = closerLooks(width, height);
    assert.equal(rounds[0].length, 4, 'a sign can lie across two of them');
    const inOne = (x: number, y: number) => rounds[0].some((b) => Math.abs(b.x - x) < b.width / 2 + 1 && Math.abs(b.y - y) < b.height / 2 + 1);
    for (const x of [0, 0.5, 1]) for (const y of [0, 0.5, 1]) assert.ok(inOne(x * width, y * height));
    for (const b of rounds.flat()) {
      assert.ok(b.x - b.width / 2 > -1 && b.y - b.height / 2 > -1 && b.x + b.width / 2 < width + 1 && b.y + b.height / 2 < height + 1);
    }
  }
  const [, middle] = closerLooks(3840, 2160);
  assert.deepEqual(middle.map((b) => [b.x, b.y]), [[1920, 1080]]);
  assert.equal(closerLooks(1000, 700).length, 0, 'the first look already saw all there is');
  assert.ok(closerLooks(3840, 2160).length > closerLooks(2000, 1500).length);
});

test('a sharper copy is only looked at where it can help', () => {
  assert.equal(sharperPart([line('3.459', 900, 700, 80)], 3000, 2000), null);
  const near = sharperPart([line('Regular', 800, 700, 18), line('3.459', 900, 700, 22), line('3.859', 900, 740, 22)], 3000, 2000);
  assert.ok(near && near.width < 900 && near.x < 800 && near.x + near.width > 950);
  assert.deepEqual(sharperPart([line('Main St', 900, 700, 40)], 3000, 2000), { x: 600, y: 400, width: 1800, height: 1200 });
});
