/* Service worker da versão de celular: o app abre sem internet.
 * Gerado no build (vite.config.ts troca __VERSION__ e __PRECACHE__). */
const VERSION = '__VERSION__';
const APP = 'atlas-app-' + VERSION;
const TILES = 'atlas-mapa';
const PRECACHE = __PRECACHE__;
const MAX_TILES = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('atlas-app-') && k !== APP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trimTiles(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // blocos do mapa: usa o guardado; sem ele, baixa e guarda (o mapa de um dia já visto abre offline)
  if (url.hostname === 'tile.openstreetmap.org') {
    e.respondWith(
      caches.open(TILES).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') {
          cache.put(req, res.clone()).then(() => trimTiles(cache));
        }
        return res;
      }),
    );
    return;
  }

  if (url.origin !== self.location.origin) return; // rotas, buscas etc.: só com internet

  // navegação: a página do app (funciona offline)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('./index.html', { ignoreSearch: true })));
    return;
  }
  // arquivos do app: guardados no install; o resto vai sendo guardado conforme aparece
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) caches.open(APP).then((c) => c.put(req, res.clone()));
          return res;
        }),
    ),
  );
});
