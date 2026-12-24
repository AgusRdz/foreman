// Opening foreman while its server does not answer shows foreman's own page, kept here when it was installed, instead of
// the browser's error. Nothing else is cached: the page always comes from the server that answers.
const CACHE = 'foreman-offline-1';
const OFFLINE = '/offline.html';

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE)));
  self.skipWaiting();
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  if (ev.request.mode !== 'navigate') return;
  ev.respondWith(fetch(ev.request).catch(() => caches.match(OFFLINE)));
});
