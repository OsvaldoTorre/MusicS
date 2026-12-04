// Service worker del frontend React (equivalente a web/sw.js, v1).
// Estrategia network-first para la shell, nunca para /api/.
// La caché de descargas offline ('musics-offline-v1') NO se borra en
// activate: la gestiona la app y debe sobrevivir a las actualizaciones.
// Lección aprendida del vanilla: el HTML/JS se sirve con no-cache desde
// nginx, así que un SW viejo nunca deja un bundle viejo pegado: al
// cambiar CACHE se borran las cachés viejas de la shell.
const CACHE = 'musics-react-shell-v1';
const KEEP_CACHES = new Set([CACHE, 'musics-offline-v1']);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !KEEP_CACHES.has(k)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
