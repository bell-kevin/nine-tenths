/**
 * Finds text in a picture and reads it, with two small open models that run on
 * the phone: one marks where text is, the other reads one line at a time.
 */
import { boxAround, cut } from './image.ts';
import type { Box, Pixels, Point } from './image.ts';

/** Runs a model: a block of numbers in, a block of numbers out. */
export type Run = (input: Float32Array, shape: number[]) => Promise<{ data: Float32Array; shape: readonly number[] }>;

export interface Models {
  find: Run;
  read: Run;
  /** The letters the reading model knows, in its own order. */
  letters: string[];
}

export interface Character {
  text: string;
  /** 0 to 1. */
  sure: number;
  /** Where along the line it is, 0 to 1. */
  at: number;
}

export interface Line {
  box: Box;
  text: string;
  characters: Character[];
}

const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];
const HALF = [0.5, 0.5, 0.5];
const INK = 0.3;
const LEAST_SURE = 0.5;
const GROW = 1.7;
const LINE_HEIGHT = 48;
const LONGEST_LINE = 480;
const ALLOWED = /^[0-9A-Za-z.$¢/%+\-&° ]$/;

/** Marks text in one part of the picture, looked at with its longer side this many pixels. */
export async function findText(models: Models, image: Pixels, area: Box, longest: number): Promise<Box[]> {
  const scale = Math.min(longest / Math.max(area.width, area.height), 2);
  const width = Math.max(32, Math.round((area.width * scale) / 32) * 32);
  const height = Math.max(32, Math.round((area.height * scale) / 32) * 32);
  const { data } = await models.find(cut(image, area, width, height, MEAN, SPREAD), [1, 3, height, width]);
  const toX = area.width / width;
  const toY = area.height / height;
  const left = area.x - area.width / 2;
  const top = area.y - area.height / 2;
  return blobs(data, width, height).map((b) => ({
    x: left + b.x * toX,
    y: top + b.y * toY,
    width: b.width * toX,
    height: b.height * toY,
    angle: b.angle,
  }));
}

/** Groups touching marked pixels and draws a box around each group. */
export function blobs(map: Float32Array, width: number, height: number): Box[] {
  const seen = new Uint8Array(width * height);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < map.length; start++) {
    if (seen[start] || map[start] < INK) continue;
    const edge: Point[] = [];
    let sum = 0;
    let count = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const i = stack.pop() as number;
      const x = i % width;
      const y = (i - x) / width;
      sum += map[i];
      count++;
      let inside = 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (map[n] < INK) continue;
        inside++;
        if (seen[n]) continue;
        seen[n] = 1;
        stack.push(n);
      }
      if (inside < 4) edge.push({ x, y }, { x: x + 1, y: y + 1 });
    }
    if (count < 12 || sum / count < LEAST_SURE) continue;
    const box = boxAround(edge);
    // The model marks the heart of each line; grow it back to the whole letters.
    const grow = ((box.width * box.height) / (box.width + box.height)) * (GROW / 2);
    boxes.push({ ...box, width: box.width + grow * 2, height: box.height + grow * 2 });
  }
  return boxes;
}

/** Reads one line of text. */
export async function readLine(models: Models, image: Pixels, box: Box): Promise<Line> {
  const width = Math.min(LONGEST_LINE, Math.max(48, Math.ceil((LINE_HEIGHT * box.width) / box.height / 8) * 8));
  const { data, shape } = await models.read(cut(image, box, width, LINE_HEIGHT, HALF, HALF), [1, 3, LINE_HEIGHT, width]);
  const characters = decode(data, shape[1], shape[2], models.letters);
  return { box, characters, text: characters.map((c) => c.text).join('').trim() };
}

const allowedFor = new WeakMap<string[], [number, string][]>();

/** Turns the model's scores into letters, looking only at letters a price sign can have. */
export function decode(scores: Float32Array, steps: number, classes: number, letters: string[]): Character[] {
  let allowed = allowedFor.get(letters);
  if (!allowed) {
    allowed = letters.map((l, i): [number, string] => [i + 1, l]).filter(([, l]) => ALLOWED.test(l));
    allowedFor.set(letters, allowed);
  }
  const out: Character[] = [];
  let before = 0;
  for (let t = 0; t < steps; t++) {
    const row = t * classes;
    let best = 0;
    let score = scores[row];
    let text = '';
    for (const [i, letter] of allowed) {
      if (scores[row + i] > score) {
        score = scores[row + i];
        best = i;
        text = letter;
      }
    }
    if (best !== 0 && best !== before) out.push({ text, sure: score, at: (t + 0.5) / steps });
    else if (best !== 0) out[out.length - 1].sure = Math.max(out[out.length - 1].sure, score);
    before = best;
  }
  return out;
}
