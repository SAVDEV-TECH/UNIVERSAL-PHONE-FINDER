const CACHE_NAME = 'upt-pwa-v6-3';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css?v=6.3',
  '/app.js?v=6.3',
  '/api.js',
  '/qr.js',
  '/deviceRuntime.js',
  '/mapsView.js',
  '/defaultAvatar.js',
  '/manifest.webmanifest?v=6.3',
  '/icon-192.png?v=6.3',
  '/icon-512.png?v=6.3',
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
      .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html'))),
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
