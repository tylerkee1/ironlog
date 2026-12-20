// Service worker: network-first (so updates show up right away), cache fallback (so it works offline).
// Bump VERSION when you deploy changes.
const VERSION = 'ironlog-v9';
const ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/store.js', './js/data.js', './js/figures.js', './js/charts.js', './js/foods.js', './js/nutrition.js', './js/online.js', './js/scanner.js', './fonts/space-grotesk-latin-400-normal.woff2', './fonts/space-grotesk-latin-500-normal.woff2', './fonts/space-grotesk-latin-700-normal.woff2', './fonts/DSEG7Classic-Bold.woff2', './fonts/DSEG7Classic-Regular.woff2', './fonts/DSEG14Classic-Bold.woff2',
  './icons/icon.svg', './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png',
];
self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache so a new version never caches old files
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Try the network briefly (gym Wi-Fi can be slow); fall back to the cached copy.
    const net = fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
    const timeout = new Promise((r) => setTimeout(() => r(null), 2500));
    try {
      const res = await Promise.race([net, timeout]);
      if (res) return res;
    } catch {}
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try { return await net; } catch {}
    return req.mode === 'navigate' ? (await cache.match('./index.html')) || Response.error() : Response.error();
  })());
});
