// Velox Play — Service Worker (PWA Offline Shell & Stale-While-Revalidate)
const CACHE_NAME = 'velox-play-v8.1.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './peliculas.html',
  './peliculas_estrenos.html',
  './peliculas_populares.html',
  './filtros_peliculas.html',
  './series.html',
  './series_estrenos.html',
  './series_populares.html',
  './series_filtros.html',
  './canales.html',
  './detalles.html',
  './app.html',
  './vip.html',
  './404.html',
  './manifest.webmanifest',
  './css/styles.css',
  './css/detalles.css',
  './js/config.js',
  './js/ui.js',
  './js/app.js',
  './js/buscador.js',
  './js/catalogo.js',
  './js/detalles.js',
  './js/canales.js',
  './js/hls.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Ignorar llamadas a Supabase REST y videos de streaming (deben ser en vivo)
  if (url.origin.includes('supabase.co') || req.destination === 'video' || url.pathname.endsWith('.m3u8') || url.pathname.endsWith('.ts')) {
    return;
  }

  // Stale-While-Revalidate para assets estáticos locales
  if (req.method === 'GET' && url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => {
        return cache.match(req).then((cachedResponse) => {
          const fetchPromise = fetch(req).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(req, networkResponse.clone());
            }
            return networkResponse;
          }).catch(() => {
            if (req.mode === 'navigate') {
              return caches.match('./404.html');
            }
          });
          return cachedResponse || fetchPromise;
        });
      })
    );
  }
});
