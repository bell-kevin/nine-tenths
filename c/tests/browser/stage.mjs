/** What every browser test needs: the built site with a made-up town in it, two stand-in relays, and eyes for trouble. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { startRelay } from './relay.mjs';
import { moveIn } from './town.mjs';

const root = join(import.meta.dirname, '../..');
const dist = join(root, 'dist-test');
const out = join(root, 'test-results');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const ALLOWED = new Set(['127.0.0.1:7800', 'tiles.openfreemap.org']);

export const SITE = 'http://127.0.0.1:7800/nine-tenths/';

export async function openStage(stations) {
  mkdirSync(out, { recursive: true });
  const relays = [await startRelay({ port: 7801 }), await startRelay({ port: 7802 })];
  const built = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-test', '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, VITE_RELAYS: relays.map((r) => r.url).join(' '), VITE_OPEN_PRICES: './open-prices.json' },
  });
  assert.equal(built.status, 0);
  moveIn(dist, stations);

  const file = (name) => join(out, `${name}.png`);
  const stage = {
    relays,
    /** The road cameras' prices. Missing at first, which the app has to take in its stride. */
    openPrices: null,
    /** How long the site takes to answer when it's asked for stations. */
    slowMs: 0,
    /** Puts other stations on the site, the way a new version of it would. */
    moveIn: (stations) => moveIn(dist, stations),
    file,
    picture: (page, name) => page.screenshot({ path: file(name) }),
    close: () => {
      server.close();
      return Promise.all(relays.map((r) => r.stop()));
    },
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/^\/nine-tenths\//, '') || 'index.html';
    if (path === 'open-prices.json') return stage.openPrices ? res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(stage.openPrices)) : res.writeHead(404).end();
    const wanted = join(dist, path);
    if (!wanted.startsWith(dist) || !existsSync(wanted)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(wanted)] ?? 'application/octet-stream' });
    setTimeout(() => createReadStream(wanted).pipe(res), path.startsWith('data/') ? stage.slowMs : 0);
  });
  await new Promise((r) => server.listen(7800, '127.0.0.1', r));
  return stage;
}

/** Collects what goes wrong on a page, so one run shows all of it. */
export function spotProblems() {
  const axe = readFileSync(join(root, 'node_modules/axe-core/axe.min.js'), 'utf8');
  const problems = [];
  return {
    problems,
watch: (page, who) => {
      page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource|WebSocket|offline/i.test(m.text())) problems.push(`${who} console: ${m.text()}`);
      });
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (url.protocol.startsWith('http') && !ALLOWED.has(url.host)) problems.push(`${who} called ${url.host}`);
      });
    },
    checkAccess: async (page, what) => {
      await page.evaluate(axe);
      const found = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }));
      for (const v of found.violations) problems.push(`${what}: ${v.id} on ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
    },
    fits: async (page, what) => {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (wide > 0) problems.push(`${what}: ${wide}px wider than the screen`);
    },
  };
}
