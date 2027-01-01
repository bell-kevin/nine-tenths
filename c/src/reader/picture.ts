/** From a picture to lines of text: finds the text, then reads it. What it means is worked out in signs.ts. */
import { signArea } from './area.ts';
import type { Box, Pixels } from './image.ts';
import { findText, readLine } from './ocr.ts';
import type { Line, Models } from './ocr.ts';
import { anyPrices, expected, looksLikePrice, nameOf, signsIn } from './signs.ts';

/** Pixels along the longer side when looking for text: at the whole picture, then at the sign. More finds smaller text and takes longer. */
const FIRST_LOOK = 960;
const SECOND_LOOK = 1120;
/** A sign that fills less of the picture than this gets a second, closer look. */
const SMALL = 0.62;
/** Letters this few pixels tall are hardly more than a guess. */
const TINY = 24;

const boxOf = (x: number, y: number, width: number, height: number): Box => ({ x: x + width / 2, y: y + height / 2, width, height, angle: 0 });

/** True when two boxes are around the same text. */
const sameBox = (a: Box, b: Box) =>
  Math.hypot(a.x - b.x, a.y - b.y) < b.height * 0.3 && Math.abs(a.width - b.width) < b.width * 0.15 && Math.abs(a.height - b.height) < b.height * 0.25;

/** "known" is what an earlier look read. Words it was certain of aren't read twice. */
async function look(models: Models, picture: Pixels, area: Box, pixels: number, known: Line[] = []): Promise<Line[]> {
  const lines: Line[] = [];
  for (const box of await findText(models, picture, area, pixels)) {
    const before = known.find((l) => sameBox(l.box, box) && !/\d/.test(l.text) && l.characters.every((c) => c.sure > 0.95));
    const line = before ?? (await readLine(models, picture, box));
    if (line.text !== '') lines.push(line);
  }
  return lines;
}

/** Reads the same number again, cut a little closer and a little wider. */
async function readAgain(models: Models, picture: Pixels, line: Line): Promise<Line> {
  const { box } = line;
  const closer = await readLine(models, picture, { ...box, width: box.width - box.height * 0.1, height: box.height * 0.85 });
  const wider = await readLine(models, picture, { ...box, width: box.width + box.height * 0.3 });
  return settle([line, closer, wider]);
}

/**
 * Three readings of one number. Keeps the one with the most behind it, and
 * lowers the certainty of any digit that the others read differently.
 */
export function settle(readings: Line[]): Line {
  const votes = readings.map((line) => {
    const prices = anyPrices(line);
    const places = prices.flatMap((p) => p.places);
    return { line, places, digits: places.map((i) => line.characters[i].text).join(''), sure: places.length === 0 ? 0 : Math.min(...places.map((i) => line.characters[i].sure)) };
  });
  const backing = (digits: string) => votes.reduce((sum, v) => sum + (v.digits === digits ? 0.2 + v.sure : 0), 0);
  const read = votes.filter((v) => v.digits !== '');
  if (read.length === 0) return readings[0];
  const best = read.reduce((a, b) => (backing(b.digits) > backing(a.digits) || (b.digits === a.digits && b.sure > a.sure) ? b : a));
  const characters = best.line.characters.map((c) => ({ ...c }));
  best.places.forEach((place, i) => {
    const same: number[] = [];
    let against = 0;
    for (const v of votes) {
      if (v.places.length !== best.places.length) continue;
      const { sure } = v.line.characters[v.places[i]];
      if (v.digits[i] === best.digits[i]) same.push(sure);
      else against = Math.max(against, sure);
    }
    const mean = same.reduce((sum, x) => sum + x, 0) / same.length;
    const agreed = same.length === 3 ? Math.max(mean, Math.min(...same) > 0.55 ? 0.8 : 0) : same.length === 2 ? mean - against * 0.25 : mean * 0.9 - against * 0.5;
    // Tiny digits can be read wrong the same way three times.
    characters[place].sure = best.line.box.height < TINY ? agreed * 0.88 : agreed;
  });
  return { ...best.line, characters };
}

/**
 * Small letters right behind a price, in two lines, end up in one box with it and can't be read that way. Reads what's
 * behind the price by itself, then its upper and lower half, and keeps what belongs to a fuel's name.
 */
async function behindPrices(models: Models, picture: Pixels, lines: Line[]): Promise<Line[]> {
  const found: Line[] = [];
  for (const line of lines) {
    const { box } = line;
    if (anyPrices(line).length !== 1 || /[A-Z]{2}/i.test(line.text)) continue;
    const [cos, sin] = [Math.cos(box.angle), Math.sin(box.angle)];
    /** How far along the box the last digit ends, from its middle. */
    const from = (Math.max(...line.characters.map((c) => c.at)) - 0.46) * box.width;
    const width = box.width / 2 - from;
    if (width < box.height * 1.1) continue;
    const part = (up: number, height: number): Box => ({ ...box, x: box.x + (from + width / 2) * cos - up * sin, y: box.y + (from + width / 2) * sin + up * cos, width, height });
    for (const piece of [part(-box.height / 4, box.height * 0.55), part(box.height / 4, box.height * 0.55)]) {
      const read = await readLine(models, picture, piece);
      if (/^\W*(FREE|NON?|ETHANOL)\W*$/i.test(read.text) || nameOf(read.text)) found.push(read);
    }
  }
  return found;
}

/** Digits this tall don't get any easier to read in a sharper picture. */
const PLENTY = 44;

/**
 * Which part of a picture to look at again when there's a sharper copy of it: around the prices when they're small,
 * the middle when none were found, and nothing when they're big enough as they are.
 */
export function sharperPart(lines: Line[], width: number, height: number): { x: number; y: number; width: number; height: number } | null {
  const boxes = lines.flatMap(anyPrices).map((p) => p.box);
  if (boxes.length === 0) return { x: width * 0.2, y: height * 0.2, width: width * 0.6, height: height * 0.6 };
  return Math.max(...boxes.map((b) => b.height)) < PLENTY ? signArea(boxes, width, height, 2.2) : null;
}

/** Puts a closer look together with an earlier one: the new lines, and any old ones it missed. */
const merge = (before: Line[], after: Line[]) => [...before.filter((old) => !after.some((l) => inside(l.box, old.box) || inside(old.box, l.box))), ...after];

const inside = (area: Box, { x, y }: Box) => Math.abs(x - area.x) < area.width / 2 && Math.abs(y - area.y) < area.height / 2;

/**
 * Where to look when the whole picture showed no price, one round after another until one does. First at each quarter,
 * and all four of them, because a sign can lie across two. Then around the middle, where people aim, at almost every
 * pixel there is.
 */
export function closerLooks(width: number, height: number): Box[][] {
  const part = (left: number, top: number, size: number) => boxOf(left * width, top * height, size * width, size * height);
  const detail = Math.max(width, height) / FIRST_LOOK;
  return [
    ...(detail > 1.2 ? [[[0, 0], [0.42, 0], [0, 0.42], [0.42, 0.42]].map(([x, y]) => part(x, y, 0.58))] : []),
    ...(detail > 2.2 ? [[part(0.35, 0.35, 0.3)], [[0.2, 0.2], [0.47, 0.2], [0.2, 0.47], [0.47, 0.47]].map(([x, y]) => part(x, y, 0.33))] : []),
  ];
}

/**
 * Looks at the whole picture, then closer: at the sign if one turned up (or two), or at
 * one part after another if none did. Then reads the prices three times.
 */
export async function readPicture(models: Models, picture: Pixels): Promise<Line[]> {
  const { width, height } = picture;
  let lines = await look(models, picture, boxOf(0, 0, width, height), FIRST_LOOK);
  for (const round of closerLooks(width, height)) {
    if (lines.some(looksLikePrice)) break;
    for (const part of round) lines = merge(lines, await look(models, picture, part, FIRST_LOOK));
  }
  const signs = signsIn(lines.flatMap(anyPrices))
    .map((prices) => ({ prices, size: prices.reduce((sum, p) => sum + p.height, 0) }))
    .sort((a, b) => b.size - a.size);
  for (const { prices, size } of signs.slice(0, 2)) {
    const near = signArea(
      prices.map((p) => p.box),
      width,
      height,
      2.2,
    );
    if (size < signs[0].size / 2 || (near.width > width * SMALL && near.height > height * SMALL)) continue;
    lines = merge(lines, await look(models, picture, boxOf(near.x, near.y, near.width, near.height), SECOND_LOOK, lines));
  }

  lines.push(...(await behindPrices(models, picture, lines)));
  for (const box of expected(lines)) {
    const line = await readLine(models, picture, box);
    if (looksLikePrice(line) && !lines.some((l) => looksLikePrice(l) && inside(l.box, box))) lines.push(line);
  }

  // Everything hangs on the digits, so read those again.
  const tallest = Math.max(0, ...lines.filter(looksLikePrice).map((l) => l.box.height));
  const out: Line[] = [];
  for (const line of lines) {
    const digits = line.characters.filter((c) => /\d/.test(c.text)).length;
    out.push(line.box.height > tallest * 0.4 && digits >= 2 && digits * 2 >= line.text.length ? await readAgain(models, picture, line) : line);
  }
  return out;
}
