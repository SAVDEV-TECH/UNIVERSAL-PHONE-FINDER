const CACHE_NAME = 'upt-pwa-v9-0';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/download',
  '/styles.css?v=9.0',
  '/app.js?v=9.0',
  '/api.js',
  '/firebaseAuth.js',
  '/qr.js',
  '/deviceRuntime.js',
  '/mapsView.js',
  '/v8Features.js',
  '/defaultAvatar.js',
  '/manifest.webmanifest?v=9.0',
  '/icon-192.png?v=9.0',
  '/icon-512.png?v=9.0',
  '/hero-gold-globe.jpg?v=8.1',
  '/lematinho-avatar.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never intercept cross-origin requests (e.g. Google Maps JS API, fonts, tiles)
  if (url.origin !== self.location.origin) return;
  // Always hit live network for API, maps config, and health endpoints
  if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/api/') || url.pathname === '/health') return;

  // Network-first with no-store bypass so Chrome never serves stale JS/CSS/icons
  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          return req.mode === 'navigate' ? caches.match('/index.html') : Response.error();
        }),
      ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        return clients[0].focus();
      }
      return self.clients.openWindow('/');
    }),
  );
});
