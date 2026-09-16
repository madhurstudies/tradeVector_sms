/*
 * TradeVector service worker (Charter §14). Deliberately small:
 *  - the app shell's hashed static assets are cache-first (their names change
 *    when their contents do);
 *  - page navigations are network-first with /offline as the fallback, so a
 *    dead connection shows a page that says so instead of the browser's error;
 *  - everything else — /api, /dev, server actions, quotes — is never cached.
 *    A stale price or a replayed order would be worse than no page at all.
 */

const VERSION = 'tv-v1';
const SHELL = `${VERSION}-shell`;
const STATIC = `${VERSION}-static`;
const OFFLINE_URL = '/offline';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isStaticAsset(url) {
  return url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest';
}

function neverCache(url) {
  return url.pathname.startsWith('/api/') || url.pathname.startsWith('/dev') || url.pathname.startsWith('/_next/webpack-hmr');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || neverCache(url)) return;

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(STATIC).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((res) => {
              if (res.ok) cache.put(request, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(SHELL).then((cache) => cache.match(OFFLINE_URL))));
  }
});
