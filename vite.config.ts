import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Writes sw.js from src/sw.js once the site is built, filling in the list of
 * files to keep on the phone and a version made from what's in them. The open
 * data is left out: it's large, and the phone keeps the parts it uses.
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
        .filter((f) => !f.startsWith('data/') && !/-(cyrillic|vietnamese|extra)/.test(f))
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

export default defineConfig({
  plugins: [react(), offlineCopy()],
  // Relative asset paths, so the same build works at
  // bell-kevin.github.io/nine-tenths/ or at a domain's root.
  base: './',
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1200 },
});
