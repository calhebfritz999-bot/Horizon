// HORIZON — service worker (V4.2)
// Garde l'application et la bibliothèque de carte pour qu'elles s'ouvrent sans connexion.
// Les limites administratives sont gardées par la page elle-même (IndexedDB).
// Les fonds de carte (OpenStreetMap, Esri), la recherche de lieux et le service ArcGIS ne sont jamais interceptés.
const VERSION = 'horizon-v4.2.1';
const CORE = ['./Horizon_V4_2.html', './manifest.json', './icon-192.png', './icon-512.png'];
const LEAFLET = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE);
    // Leaflet : on essaie, sans faire échouer l'installation si unpkg est injoignable.
    await Promise.all(LEAFLET.map(async (u) => {
      try {
        let r;
        try { r = await fetch(u, { mode: 'cors' }); } catch (_) { r = await fetch(u, { mode: 'no-cors' }); }
        if (r && (r.ok || r.type === 'opaque')) await cache.put(u, r);
      } catch (_) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k !== VERSION && k.startsWith('horizon-')) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
  return res;
}

// Page principale : réseau d'abord (pour voir les mises à jour), copie locale si la connexion est absente ou lente (> 3 s).
function networkFirst(e, ms) {
  return (async () => {
    const cache = await caches.open(VERSION);
    const net = fetch(e.request).then((res) => {
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    });
    e.waitUntil(net.catch(() => {}));
    try {
      return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('lent')), ms))]);
    } catch (_) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      return hit || net.catch(() => Response.error());
    }
  })();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'unpkg.com' && url.pathname.includes('/leaflet@')) {
    e.respondWith(cacheFirst(req));
    return;
  }
  if (url.origin === self.location.origin) {
    const name = url.pathname.split('/').pop();
    if (name === 'Horizon_V4_2.html') { e.respondWith(networkFirst(e, 3000)); return; }
    if (name === 'manifest.json' || name.startsWith('icon-')) { e.respondWith(cacheFirst(req)); }
  }
  // tout le reste (ArcGIS, tuiles, Nominatim) : réseau normal
});
