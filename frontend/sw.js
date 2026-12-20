/**
 * Service worker: makes the app installable and fast to open. It caches only static files (THINKING, PWA):
 * - files of this site: network first (always the latest version when online), cache when offline;
 * - versioned libraries and fonts from CDNs: cache first, refreshed in the background;
 * - everything else (the Apps Script API, Google login, team crests) is never touched.
 * Change VERSION to drop old caches.
 */
const VERSION = 'v1';
const CACHE = `psa-${VERSION}`;
const CORE = ['./', 'index.html', 'config.js', 'css/app.css', 'js/app.js', 'js/api.js', 'icons/ball.svg', 'icons/icon-192.png', 'manifest.webmanifest'];
const CDN = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('psa-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const TIMEOUT_MS = 4000; // weak network: after this, use the cached copy (the download continues and updates the cache)

const networkFirst = async (request) => {
  const cache = await caches.open(CACHE);
  const fromCache = async () => (await cache.match(request, { ignoreSearch: request.mode === 'navigate' }))
    || (request.mode === 'navigate' ? await cache.match('index.html') : undefined);
  const network = fetch(request, { cache: 'no-cache' }).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  network.catch(() => {}); // handled below
  const timeout = new Promise((resolve) => { setTimeout(() => resolve(null), TIMEOUT_MS); });
  try {
    const response = await Promise.race([network, timeout]);
    if (response) return response;
    return (await fromCache()) || (await network);
  } catch (e) {
    return (await fromCache()) || Response.error();
  }
};

const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fresh = fetch(request).then((r) => { if (r.ok || r.type === 'opaque') cache.put(request, r.clone()); return r; }).catch(() => null);
  return cached || (await fresh) || Response.error();
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) event.respondWith(networkFirst(request));
  else if (CDN.includes(url.hostname)) event.respondWith(cacheFirst(request));
});
