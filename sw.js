importScripts('config.js', 'store.js');
const CACHE = 'farm-shell-1';
const SHELL = ['./', 'config.js', 'store.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'badge.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith('farm-shell-')).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Newest first, saved copy when there is no signal.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(x => x.put(e.request, c))); } return r; })
    .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
self.addEventListener('push', e => e.waitUntil((async () => {
  let list = [];
  try { list = await self.farmApi('pull'); } catch (x) { list = [{ title: 'Farm Tasks', body: 'Something is due. Tap to see it.', tag: 'due', view: '' }]; }
  // Two rings close together can arrive as one: the first takes every message, so the second has none left.
  if (!list.length) { if ((await self.registration.getNotifications()).length) return; list = [{ title: 'Farm Tasks', body: 'Tap to see what\'s due.', tag: 'due', view: '' }]; }
  await Promise.all(list.map(n => self.registration.showNotification(n.title, { body: n.body, tag: n.tag, icon: 'icon-192.png', badge: 'badge.png', vibrate: [200, 100, 200], data: { view: n.view || '' } })));
})()));
self.addEventListener('notificationclick', e => { e.notification.close(); const task = e.notification.data && e.notification.data.view;
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    if (w) { await w.focus(); w.postMessage({ task }); } else await self.clients.openWindow('./' + (task ? '?task=' + encodeURIComponent(task) : ''));
  })());
});
