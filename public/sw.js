// Tiene sul telefono i soli file di assets/: hanno nel nome l'impronta del contenuto, quindi non invecchiano mai
// e l'app si apre senza richiederli. Pagine, API e dati personali passano sempre dalla rete.
const CACHE = 'vaglio-assets-1';
const KEEP = 60; // abbastanza per la versione in uso; le voci delle versioni vecchie escono per prime

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(new URL('assets/', self.registration.scope).href)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request);
    if (hit) return hit;
    const res = await fetch(e.request);
    // senza accesso il sito risponde con la sua pagina d'ingresso: quella non si conserva
    if (res.status === 200 && !res.redirected && !(res.headers.get('Content-Type') || '').includes('text/html')) {
      e.waitUntil(cache.put(e.request, res.clone()).then(async () => {
        const keys = await cache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP)).map((k) => cache.delete(k)));
      }));
    }
    return res;
  })());
});
