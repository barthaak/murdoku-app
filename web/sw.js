// Network-first service worker: always fresh when online, works offline from cache.
// Behind a login (Cloudflare Access) an expired session answers with a redirect to the login page: that is
// never cached (it would replace the app). Opening the app then shows the login; files fall back to the cache.
const CACHE = 'murdoku-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
const fromCache = (req) => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return; // (sync: never cached)
  e.respondWith((async () => {
    let res;
    try {
      res = await fetch(req);
    } catch {
      return (await fromCache(req)) || Response.error();
    }
    const good = res.ok && !res.redirected && res.type === 'basic';
    if (good) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    }
    if (req.mode === 'navigate') return res; // e.g. the login page: show it
    return (await fromCache(req)) || res;
  })());
});
