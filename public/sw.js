// Umdriveni service worker: keeps the app opening fast on a poor signal, and shows ride
// notifications (new requests, driver on the way, messages, SOS alerts) even when the app is closed.
const CACHE = 'umdriveni-v45-10';
const SHELL = ['/', '/ride', '/driver', '/manifest.json', '/icons/icon-192.png', '/images/hero-mobile.jpg', '/favicon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // also clears the old classic-app cache (umdriveni-v1…v37)
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase, maps, payments go straight to the network
  if (url.pathname.startsWith('/admin')) return; // the office always gets live pages
  // network first; the cached copy only when offline
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && (url.pathname.startsWith('/_next/static/') || SHELL.includes(url.pathname) || /\.(png|jpg|svg|ico|css|woff2?)$/.test(url.pathname))) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/') : undefined)))
  );
});

// ---------- notifications
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Umdriveni', body: e.data && e.data.text() }; }
  const tag = String(d.tag || '');
  const urgent = tag === 'new-ride' || tag.startsWith('sos-') || tag.startsWith('admin-');
  // a trip rings like a phone call: long buzz-buzz, pause, buzz-buzz… (the phone plays its notification sound with it)
  const RING = [800, 300, 800, 1200, 800, 300, 800, 1200, 800, 300, 800];
  e.waitUntil(self.registration.showNotification(d.title || 'Umdriveni', {
    body: d.body || '',
    tag: d.tag || 'umdriveni',
    renotify: true,
    requireInteraction: urgent,
    vibrate: tag.startsWith('sos-') ? [500, 200, 500, 200, 500, 200, 800, 300, 800, 300, 800] : urgent ? RING : [200, 100, 200, 100, 300],
    silent: false,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    // an open Umdriveni tab: bring it forward and open the screen the alert points to
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { const go = c.url !== target && 'navigate' in c; return c.focus().then((w) => (go ? (w || c).navigate(target) : w)); }
    return self.clients.openWindow(target);
  }));
});
