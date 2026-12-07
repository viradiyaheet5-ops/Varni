/*
 * Varni CRM service worker.
 * Network-first for pages and API calls (data is never served stale),
 * cache-first for static assets (icons, fonts, hashed bundles).
 * No offline database claims: when offline, the app shows a clear
 * offline state instead of pretending data is current.
 */
const CACHE = 'varni-static-v1';
const STATIC_ASSETS = ['/pwa-192.png', '/pwa-512.png', '/pwa-maskable-512.png', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (event.request.method !== 'GET') return;

  // Never cache API traffic or auth — data must always be live.
  if (url.pathname.includes('/rest/') || url.pathname.includes('/auth/') || url.pathname.includes('/functions/')) return;
  if (url.origin !== self.location.origin && !url.hostname.includes('supabase')) return;

  // Supabase storage files: network, no cache (documents are private, signed).
  if (url.hostname.includes('supabase')) return;

  // Navigations: network first, fall back to cached shell only for static host.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Same-origin static assets: cache-first (hashed filenames make this safe).
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then(
        (hit) =>
          hit ||
          fetch(event.request).then((res) => {
            if (res.ok && (url.pathname.startsWith('/assets/') || STATIC_ASSETS.includes(url.pathname))) {
              const copy = res.clone();
              caches.open(CACHE).then((cache) => cache.put(event.request, copy));
            }
            return res;
          })
      )
    );
  }
});
