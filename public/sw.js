// Post – Dienst-Arbeiter: App-Hülle zwischenspeichern, Mitteilungen anzeigen
const V = 'post-__V__';
const HUELLE = ['/', '/app.css?v=__V__', '/app.js', '/hilfen.js', '/schreiben.js', '/einstellungen.js', '/betrachter.js', '/wegwerf.js', '/regeln.js', '/wolke.js', '/assistent.js', '/extras.js', '/thema.js?v=__V__', '/icons/post.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(HUELLE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('post-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { titel: 'Post', text: e.data?.text() || '' }; }
  // Zahl der ungelesenen Mails ans App-Symbol (iPhone: sichtbar, sobald Mitteilungen erlaubt sind). Beides abwarten, sonst beendet das System die Arbeit zu früh.
  const zahl = d.anzahl != null && self.navigator.setAppBadge ? (d.anzahl > 0 ? self.navigator.setAppBadge(d.anzahl) : self.navigator.clearAppBadge()).catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([zahl, self.registration.showNotification(d.titel || 'Post', { body: d.text || '', tag: d.tag, data: { url: d.url || '/' }, icon: '/icons/post-192.png', badge: '/icons/post-192.png' })]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    for (const c of l) { if ('focus' in c) { c.postMessage({ url }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
