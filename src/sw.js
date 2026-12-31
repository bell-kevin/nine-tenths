// Keeps a copy of the app on the phone, so it opens with a weak signal or none.
// The build fills in the version and the file list (see vite.config.ts).
const PREFIX = 'nine-tenths-';
const CACHE = PREFIX + '__VERSION__';
// Stations, averages and towns, kept as they're used. They change far less often than the app.
const DATA = PREFIX + 'data';
const FILES = ['__FILES__'];
// The sign reader, kept the first time someone uses the camera.
const READER = PREFIX + 'reader';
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && ![CACHE, DATA, READER].includes(k)).map((k) => caches.delete(k))))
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
  else if (url.pathname.includes('/reader/')) event.respondWith(kept(request, url));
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

/** The saved copy right away, marked as one. The page then asks for the newest (see src/net/files.ts). */
async function savedFirst(event) {
  const { request } = event;
  const cache = await caches.open(DATA);
  const saved = request.headers.has('x-newest') ? undefined : await cache.match(request);
  if (saved) return new Response(saved.body, { headers: { 'content-type': 'application/json', 'x-saved': '1' } });
  const res = await fetch(request.url, { cache: 'no-cache' });
  if (res.ok) event.waitUntil(cache.put(request.url, res.clone()));
  return res;
}

/** The reader's address changes when the reader does, so a saved copy is always right, and an older one can go. */
async function kept(request, url) {
  const cache = await caches.open(READER);
  const saved = await cache.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok) {
    for (const old of await cache.keys()) if (new URL(old.url).pathname === url.pathname) await cache.delete(old);
    void cache.put(request, res.clone()).catch(() => {});
  }
  return res;
}
