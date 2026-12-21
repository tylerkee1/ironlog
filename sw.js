// Service worker: every file is stored on the phone and opened from there, so launches don't wait for the network.
// Bump VERSION when you deploy: phones download the new set in the background, then switch to it all at once.
const VERSION = 'kettle-v21';
const ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/store.js', './js/data.js', './js/figures.js', './js/charts.js', './js/foods.js', './js/nutrition.js', './js/online.js', './js/scanner.js', './js/sync.js', './js/recap.js', './js/push.js', './js/coach.js', './js/icons.js', './js/focus.js', './js/chat.js', './js/ai.js', './fonts/saira-var.woff2',
  './icons/favicon-64.png', './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png',
];
const VENDOR = 'kettle-vendor-1'; // barcode reader (~1 MB) and Claude SDK: stored on first use, kept across versions
self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache so a new version never caches old files
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== VENDOR).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || !req.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const vendor = url.pathname.includes('/js/vendor/');
    const cache = await caches.open(vendor ? VENDOR : VERSION);
    const isApp = req.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname);
    const hit = await cache.match(isApp ? './index.html' : req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && vendor) cache.put(req, res.clone());
    return res;
  })());
});

// ---------- weekly recap notification (sent by .github/workflows/weekly-recap.yml)
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Your week is wrapped', {
    body: d.body || 'Tap to see your workouts, food and progress.', icon: 'icons/icon-192.png', tag: 'weekly-recap', data: { recap: true },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    if (open) { open.postMessage({ type: 'open-recap' }); return open.focus(); }
    return self.clients.openWindow('./?recap=1');
  })());
});
