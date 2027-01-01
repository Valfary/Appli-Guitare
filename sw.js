const CACHE_VERSION = '1.0.31';
const CACHE_NAME = `guitare-pwa-${CACHE_VERSION}`;
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/bootstrap.js',
  './js/app.js',
  './js/data/model.js',
  './js/data/configuration.js',
  './js/data/database.js',
  './js/data/backup.js',
  './js/data/library.js',
  './js/logic/session.js',
  './js/logic/ajustement.js',
  './js/logic/deroulement.js',
  './js/logic/historique.js',
  './js/ui/ajustement.js',
  './js/ui/deroule.js',
  './js/ui/generer.js',
  './js/ui/historique.js',
  './js/ui/sequence-feedback.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

async function cacheResources(cache, urls) {
  await Promise.all(urls.map(async (url) => {
    const request = new Request(url, { cache: 'reload' });
    const response = await fetch(request);
    if (!response.ok) {
      throw new Error(`Impossible de mettre en cache ${url} : HTTP ${response.status}.`);
    }
    await cache.put(url, response);
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cacheResources(cache, PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('guitare-pwa-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const reply = (message) => {
    if (event.ports[0]) {
      event.ports[0].postMessage(message);
    } else if (event.source) {
      event.source.postMessage(message);
    }
  };

  if (event.data?.type === 'GET_VERSION') {
    reply({ version: CACHE_VERSION });
    return;
  }

  if (event.data?.type === 'PRECACHE' && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.map((value) => new URL(value, self.registration.scope));
    const isInScope = urls.every((url) =>
      url.origin === self.location.origin && url.href.startsWith(self.registration.scope)
    );

    if (!isInScope) {
      reply({ error: 'Un fichier demandé est en dehors du périmètre de l’application.' });
      return;
    }

    event.waitUntil(
      caches.open(CACHE_NAME)
        .then((cache) => cacheResources(cache, urls.map((url) => url.href)))
        .then(() => reply({ ok: true }))
        .catch((error) => reply({ error: error.message }))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match(request);
          return cachedPage || caches.match(new URL('./index.html', self.registration.scope));
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
