// Service worker de SMART-TRACK: recibe las notificaciones (push) aunque la app esté cerrada.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'SMART-TRACK', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'SMART-TRACK', {
    body: d.body || '', tag: d.tag || undefined, renotify: true, requireInteraction: true,
    icon: '/icon-192.png', badge: '/icon-192.png', vibrate: [300, 150, 300, 150, 300], data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) { if ('focus' in w) { w.postMessage({ tipo: 'abrir', url }); return w.focus(); } }
    return self.clients.openWindow(url);
  }));
});
