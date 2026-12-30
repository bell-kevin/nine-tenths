/** The page's side of the sign reader: hands over a picture, passes back what it says. */
import type { Pixels, Point } from './image.ts';
import type { Line } from './ocr.ts';
import { sharperPart } from './picture.ts';
import { looksLikePrice } from './signs.ts';
import type { FromReader, ToReader } from './worker.ts';

/** All of a 4K picture, which is enough detail for a sign across the road without filling a phone's memory. */
const MOST_PIXELS = 3840 * 2160;
/** A picture with this much more in it than that gets a second look, at a part of it with everything it has. */
const SHARPER = 1.1;

export type Progress = (part: number) => void;

/** "loading": the reader itself couldn't be fetched. "picture": the file isn't a picture this browser can open. */
export class ReaderError extends Error {
  why: 'loading' | 'picture' | 'reading';
  constructor(why: 'loading' | 'picture' | 'reading') {
    super(why);
    this.why = why;
  }
}

interface Waiting {
  done: (lines: Line[]) => void;
  failed: (error: ReaderError) => void;
}

let worker: Worker | null = null;
let next = 1;
let onProgress: Progress = () => {};
const waiting = new Map<number, Waiting>();

const failAll = (why: 'loading' | 'reading') => {
  for (const w of waiting.values()) w.failed(new ReaderError(why));
  waiting.clear();
};

function reader(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<FromReader>) => {
    if (data.kind === 'progress') onProgress(data.part);
    else if (data.kind === 'ready') onProgress(1);
    else if (data.kind === 'done') {
      waiting.get(data.id)?.done(data.lines);
      waiting.delete(data.id);
    } else if (data.id !== undefined) {
      waiting.get(data.id)?.failed(new ReaderError(data.why));
      waiting.delete(data.id);
    }
  };
  worker.onerror = () => {
    // Most likely out of memory, or a browser too old for it. Start clean next time.
    worker?.terminate();
    worker = null;
    failAll('reading');
  };
  return worker;
}

const send = (message: ToReader, hand: Transferable[] = []) => reader().postMessage(message, hand);

/** Starts fetching the reader while the person is still pointing their camera. */
export const warmUp = () => send({ kind: 'load' });

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pixels in one part of a picture, made smaller if there are too many. */
function pixelsOf(image: ImageBitmap, { x, y, width, height }: Area): Pixels {
  const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new ReaderError('picture');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = 0;
  return { data: pixels.data, width: pixels.width, height: pixels.height };
}

export interface PictureText {
  lines: Line[];
  /** The size of the picture the lines' boxes are measured in. */
  width: number;
  height: number;
}

const linesIn = (picture: Pixels) =>
  new Promise<Line[]>((done, failed) => {
    const id = next++;
    waiting.set(id, { done, failed });
    send({ kind: 'read', id, picture }, [picture.data.buffer as ArrayBuffer]);
  });

/** How much of a picture to look at around the spot someone pointed at, closest first. */
const AROUND = [0.28, 0.5];

/** Reads one part of a picture at full sharpness. "scale" is how much smaller the whole picture's own copy is. */
async function linesNear(image: ImageBitmap, { x, y, width, height }: Area, scale: number): Promise<Line[]> {
  const near = pixelsOf(image, { x: x / scale, y: y / scale, width: width / scale, height: height / scale });
  const back = width / near.width;
  // Back to where it all is in the whole picture.
  return (await linesIn(near)).map((l) => ({ ...l, box: { ...l.box, x: x + l.box.x * back, y: y + l.box.y * back, width: l.box.width * back, height: l.box.height * back } }));
}

/** Reads the text in a picture, on this phone. "sign" is where the person says the sign is, from 0 to 1 across and down. */
export async function readText(file: Blob, progress: Progress, sign?: Point): Promise<PictureText> {
  onProgress = progress;
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new ReaderError('picture');
  }
  try {
    if (sign) {
      const { width, height } = image;
      let lines: Line[] = [];
      for (const share of AROUND) {
        const [w, h] = [Math.min(width, Math.max(width, height) * share), Math.min(height, Math.max(width, height) * share)];
        const between = (middle: number, size: number, most: number) => Math.max(0, Math.min(most - size, middle - size / 2));
        lines = await linesNear(image, { x: between(sign.x * width, w, width), y: between(sign.y * height, h, height), width: w, height: h }, 1);
        if (lines.some(looksLikePrice)) break;
      }
      return { lines, width, height };
    }
    const picture = pixelsOf(image, { x: 0, y: 0, width: image.width, height: image.height });
    const { width, height } = picture;
    const lines = await linesIn(picture);
    const part = image.width > width * SHARPER ? sharperPart(lines, width, height) : null;
    const again = part ? await linesNear(image, part, width / image.width) : [];
    if (!part || !again.some(looksLikePrice)) return { lines, width, height };
    const outside = lines.filter(({ box }) => box.x < part.x || box.y < part.y || box.x > part.x + part.width || box.y > part.y + part.height);
    return { lines: [...outside, ...again], width, height };
  } finally {
    image.close();
  }
}
