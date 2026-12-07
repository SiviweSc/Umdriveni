// Umdriveni service worker: keeps the app shell on the phone so it opens instantly,
// and shows ride notifications even when the app is closed.
const CACHE = 'umdriveni-v34';
const SHELL = ['./', 'index.html', 'styles-1.css', 'styles-2.css', 'app-1.js', 'app-2.js', 'app-3.js', 'app-4.js', 'app-5.js', 'app-6.js', 'app-7.js', 'app-8.js', 'maps-google.js', 'config.js', 'manifest.json', 'icons/icon-192.png', 'images/hero-mobile.jpg', 'favicon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase, maps etc. go straight to network
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});

// ---------- notifications
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Umdriveni', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Umdriveni', {
    body: d.body || '',
    tag: d.tag || 'umdriveni',
    renotify: true,
    requireInteraction: d.tag === 'new-ride',
    vibrate: [200, 100, 200, 100, 300],
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    // an open Umdriveni tab: bring it forward, and open the right screen when the alert points somewhere specific (statements, invites)
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { const go = new URL(target).search && c.url !== target && 'navigate' in c; return c.focus().then((w) => (go ? (w || c).navigate(target) : w)); }
    return self.clients.openWindow(target);
  }));
});
