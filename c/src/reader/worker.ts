/// <reference lib="webworker" />
/**
 * Reads price signs away from the screen's own thread, so the page never
 * freezes. The reader is about 8 MB; it loads the first time someone takes a
 * picture and stays on the phone after that. Pictures are never sent anywhere.
 */
import * as ort from 'onnxruntime-web/wasm';
import type { Pixels } from './image.ts';
import type { Line, Models, Run } from './ocr.ts';
import { readPicture } from './picture.ts';
import letters from './letters.json';

export type ToReader = { kind: 'load' } | { kind: 'read'; id: number; picture: Pixels };
export type FromReader =
  | { kind: 'progress'; part: number }
  | { kind: 'ready' }
  | { kind: 'failed'; id?: number; why: 'loading' | 'reading' }
  | { kind: 'done'; id: number; lines: Line[] };

declare const self: DedicatedWorkerGlobalScope;
const say = (message: FromReader) => self.postMessage(message);

// The built worker sits in assets/, next to reader/. While developing, it's served from the source folder.
const base = import.meta.env.DEV ? '/reader/' : '../reader/';
const FILES = ['run.wasm.gz', 'find.onnx.gz', 'read.onnx.gz'];

/** Fetches a packed file and unpacks it, saying how much has arrived along the way. */
async function unpack(response: Response, arrived: (bytes: number) => void): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const stream = (response.body as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    parts.push(value);
    arrived(value.length);
  }
  const whole = new Blob(parts as BlobPart[]);
  // Some servers unpack a .gz file on the way out; look before unpacking it again.
  const [a, b] = [parts[0]?.[0], parts[0]?.[1]];
  if (a !== 0x1f || b !== 0x8b) return new Uint8Array(await whole.arrayBuffer());
  return new Uint8Array(await new Response(whole.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

async function load(): Promise<Models> {
  const responses = await Promise.all(
    FILES.map(async (name) => {
      const res = await fetch(new URL(`${base}${name}?v=${__READER_VERSION__}`, self.location.href));
      if (!res.ok) throw new Error(`${name}: ${res.status}`);
      return res;
    }),
  );
  let had = 0;
  const [engine, find, read] = await Promise.all(
    responses.map((r) =>
      unpack(r, (bytes) => {
        had += bytes;
        say({ kind: 'progress', part: Math.min(1, had / __READER_SIZE__) });
      }),
    ),
  );
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = engine;
  const run = async (model: Uint8Array): Promise<Run> => {
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return async (input, shape) => {
      const tensor = new ort.Tensor('float32', input, shape);
      const out = (await session.run({ [session.inputNames[0]]: tensor }))[session.outputNames[0]];
      return { data: out.data as Float32Array, shape: out.dims };
    };
  };
  return { find: await run(find), read: await run(read), letters };
}

let models: Promise<Models> | null = null;
const ready = () => {
  models ??= load().then(
    (m) => {
      say({ kind: 'ready' });
      return m;
    },
    (error: unknown) => {
      // No signal, most likely. The next picture tries again.
      models = null;
      throw error;
    },
  );
  return models;
};

self.onmessage = async ({ data }: MessageEvent<ToReader>) => {
  const id = data.kind === 'read' ? data.id : undefined;
  let loaded: Models;
  try {
    loaded = await ready();
  } catch {
    say({ kind: 'failed', id, why: 'loading' });
    return;
  }
  if (data.kind !== 'read') return;
  try {
    say({ kind: 'done', id: data.id, lines: await readPicture(loaded, data.picture) });
  } catch {
    say({ kind: 'failed', id, why: 'reading' });
  }
};
