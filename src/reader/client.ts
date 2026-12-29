/** The page's side of the sign reader: hands over a picture, passes back what it says. */
import type { Pixels } from './image.ts';
import type { Line } from './ocr.ts';
import type { FromReader, ToReader } from './worker.ts';

/** Enough detail for a sign across the road, without filling a phone's memory. */
const MOST_PIXELS = 7_000_000;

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

async function pixelsOf(file: Blob): Promise<Pixels> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new ReaderError('picture');
  }
  const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (image.width * image.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new ReaderError('picture');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = 0;
  return { data, width, height };
}

export interface PictureText {
  lines: Line[];
  /** The size of the picture the lines' boxes are measured in. */
  width: number;
  height: number;
}

/** Reads the text in a picture, on this phone. */
export async function readText(file: Blob, progress: Progress): Promise<PictureText> {
  onProgress = progress;
  const picture = await pixelsOf(file);
  const { width, height } = picture;
  const id = next++;
  const lines = await new Promise<Line[]>((done, failed) => {
    waiting.set(id, { done, failed });
    send({ kind: 'read', id, picture }, [picture.data.buffer as ArrayBuffer]);
  });
  return { lines, width, height };
}
