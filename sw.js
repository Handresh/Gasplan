'use strict';

const CACHE_NAME = 'gasplan3d-v0.3.8-85cc6dea';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/styles.css',
  './src/app.js',
  './src/model/fitting-catalog.js',
  './src/model/network.js',
  './src/model/source-assembly.js',
  './src/model/fittings.js',
  './src/model/project.js',
  './src/model/draft.js',
  './src/model/history.js',
  './src/engineering/pipe-catalog.js',
  './src/engineering/hydraulics.js',
  './src/assets/regulador-45kg-data.js',
  './src/vendor/three.min.js',
  './src/view/regulator-model.js',
  './src/view/scene.js',
  './src/view/scene-three.js',
  './src/export/sheet-svg.js',
  './src/export/cad-dxf.js',
  './src/export/pdf.js',
  './src/assets/icons/icon.svg',
  './src/assets/icons/icon-192.png',
  './src/assets/icons/icon-512.png',
  './src/assets/icons/icon-maskable-512.png',
  './src/assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        PRECACHE_ASSETS.map(async asset => {
          const response = await fetch(new Request(asset, { cache: 'no-cache' }));
          if (!response || !response.ok) {
            throw new Error(`No se pudo precachear ${asset}: ${response?.status || 'sin respuesta'}`);
          }
          await cache.put(asset, response);
        })
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallbackUrl = null) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) return cache.match(fallbackUrl);
    throw new Error('Recurso no disponible sin conexión');
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, './index.html'));
    return;
  }

  if (/\.(png|svg|glb)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirst(request));
});
