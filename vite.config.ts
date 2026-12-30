import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Writes sw.js from src/sw.js once the site is built, filling in the list of
 * files to keep on the phone and a version made from what's in them. The open
 * data and the sign reader are left out: they're large, and the phone keeps the
 * parts it uses.
 */
function offlineCopy(): Plugin {
  let out = 'dist';
  let root = '.';
  return {
    name: 'nine-tenths-offline',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      out = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js')
        .map((f) => join(f.parentPath, f.name).slice(out.length + 1).replaceAll('\\', '/'))
        // Letters outside English fall back to loading when they're needed.
        .filter((f) => !f.startsWith('data/') && !f.startsWith('reader/') && !/-(cyrillic|vietnamese|extra)/.test(f))
        .sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const source = readFileSync(join(root, 'src/sw.js'), 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace("['__FILES__']", JSON.stringify(files.map((f) => `./${f}`)));
      writeFileSync(join(out, 'sw.js'), source);
    },
  };
}

const READER = 'public/reader';
const ENGINE = 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm';

/**
 * The sign reader: two text models from public/reader and the engine that runs
 * them, all packed. The engine comes from its npm package, so the two can't
 * drift apart. Nothing loads until someone uses the camera button.
 */
function signReader(): Plugin {
  const root = import.meta.dirname;
  let engine: Buffer | undefined;
  const packed = () => (engine ??= gzipSync(readFileSync(join(root, ENGINE)), { level: 9 }));
  return {
    name: 'nine-tenths-reader',
    config() {
      const files = [packed(), ...readdirSync(join(root, READER)).filter((f) => f.endsWith('.gz')).sort().map((f) => readFileSync(join(root, READER, f)))];
      const hash = createHash('sha256');
      for (const f of files) hash.update(f);
      return {
        define: {
          __READER_SIZE__: files.reduce((sum, f) => sum + f.length, 0),
          __READER_VERSION__: JSON.stringify(hash.digest('hex').slice(0, 10)),
        },
      };
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.includes('/reader/run.wasm.gz')) return next();
        res.setHeader('content-type', 'application/octet-stream');
        res.end(packed());
      });
    },
    generateBundle(_, bundle) {
      // The engine's own unpacked copy, 15 MB, would never be used.
      for (const name of Object.keys(bundle)) if (name.endsWith('.wasm')) delete bundle[name];
    },
    writeBundle(options) {
      if (options.dir) writeFileSync(join(options.dir, 'reader/run.wasm.gz'), packed());
    },
  };
}

/** This many stations with one name make it a known one. */
const KNOWN = 5;

/**
 * Two small files made from the station files. data/names.json has the names
 * that several stations share, from the most common down, to pick from when
 * someone adds a station. data/open-stations.json says which station file holds each station that the road
 * cameras and the operators' pages give prices for. A price file names only the
 * station, which is all a phone needs nearby. Zoomed out, this saves it from
 * loading the whole country to find out where they are.
 */
function fromStations(): Plugin {
  const root = import.meta.dirname;
  const make = (): Record<string, string> => {
    // Any station named in the list counts, wherever in it that is.
    const wanted = new Set([...readFileSync(join(root, 'cameras/cameras.json'), 'utf8').matchAll(/\b[nwr]\d{4,}\b/g)].map(([id]) => id));
    const found: Record<string, string> = {};
    const count = new Map<string, number>();
    const files = join(root, 'public/data/stations');
    for (const f of existsSync(files) ? readdirSync(files) : []) {
      for (const [id, , , name] of JSON.parse(readFileSync(join(files, f), 'utf8')) as [string, number, number, string?][]) {
        if (wanted.has(id)) found[id] = f.replace('.json', '');
        if (name) count.set(name, (count.get(name) ?? 0) + 1);
      }
    }
    const names = [...count].filter(([, n]) => n >= KNOWN).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([name]) => name);
    return { 'data/open-stations.json': JSON.stringify(found), 'data/names.json': JSON.stringify(names) };
  };
  return {
    name: 'nine-tenths-from-stations',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = /\/(data\/(?:open-stations|names)\.json)/.exec(req.url ?? '')?.[1];
        if (!file) return next();
        res.setHeader('content-type', 'application/json');
        res.end(make()[file]);
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(make())) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}

export default defineConfig({
  plugins: [react(), fromStations(), signReader(), offlineCopy()],
  // Relative asset paths, so the same build works at
  // bell-kevin.github.io/nine-tenths/ or at a domain's root.
  base: './',
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1200 },
});
