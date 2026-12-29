// Keeps a copy of the app on the phone, so it opens with a weak signal or none.
// The build fills in the version and the file list (see vite.config.ts).
const PREFIX = 'nine-tenths-';
const CACHE = PREFIX + '__VERSION__';
// Stations, averages and towns, kept as they're used. They change far less often than the app.
const DATA = PREFIX + 'data';
const FILES = ['__FILES__'];
const PATIENCE_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // Other apps on the same site have their own caches; only clear old copies of this one.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(newest(request, CACHE, './index.html'));
  else if (url.pathname.endsWith('/data/averages.json')) event.respondWith(newest(request, DATA, request));
  else if (url.pathname.includes('/data/')) event.respondWith(savedFirst(event));
  else event.respondWith(caches.open(CACHE).then((cache) => cache.match(request)).then((saved) => saved ?? fetch(request)));
});

/** The newest copy if the network answers soon, the saved one if not. */
async function newest(request, cacheName, savedAs) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(savedAs);
  // Ask the site itself, not the browser's own cache, which can be ten minutes behind.
  const fresh = fetch(request, { cache: 'no-cache' }).then((res) => {
    if (res.ok && cacheName === DATA) void cache.put(request, res.clone());
    return res;
  });
  if (!saved) return fresh;
  const late = new Promise((resolve) => setTimeout(() => resolve(saved), PATIENCE_MS));
  return Promise.race([fresh.then((res) => (res.ok ? res : saved)).catch(() => saved), late]);
}

/** Stations and towns change once a month: use the saved copy now and refresh it for next time. */
async function savedFirst(event) {
  const cache = await caches.open(DATA);
  const saved = await cache.match(event.request);
  const fresh = fetch(event.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) void cache.put(event.request, res.clone());
    return res;
  });
  if (!saved) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  return saved;
}
