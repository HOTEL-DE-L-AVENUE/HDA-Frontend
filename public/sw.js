const CACHE_NAME = 'hda-offline-shell-v1';
const APP_SHELL_URL = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(APP_SHELL_URL, { cache: 'reload' });
      if (response.ok) {
        const html = await response.clone().text();
        await cache.put(APP_SHELL_URL, response);
        const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
          .map((match) => new URL(match[1], self.registration.scope))
          .filter((url) => url.origin === self.location.origin && (
            url.pathname.startsWith('/assets/') ||
            ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'].includes(url.pathname)
          ));
        await Promise.all(assets.map(async (url) => {
          try {
            const asset = await fetch(url.href, { cache: 'reload' });
            if (asset.ok) await cache.put(url.href, asset);
          } catch {
            // Une ressource manquante ne doit pas empêcher l'installation du shell.
          }
        }));
      }
    } catch {
      // L'application reste installable même si le serveur répond lentement.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('hda-offline-shell-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(APP_SHELL_URL, copy));
      } else {
        const cachedShell = await caches.match(APP_SHELL_URL);
        if (cachedShell) return cachedShell;
      }
      return response;
    }).catch(async () => (await caches.match(APP_SHELL_URL)) || Response.error()));
    return;
  }

  if (!url.pathname.startsWith('/assets/') && ![
    '/logo.jpeg', '/logo_n.png', '/logo_s.png', '/favicon.svg',
    '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
  ].includes(url.pathname)) return;
  event.respondWith(caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    });
  }));
});
