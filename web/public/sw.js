// Sparar bara appens skal (sidan, stil, typsnitt) för snabb start. Inga uppgifter från servern sparas i telefonen.
const C = 'nu-skal-v1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['/', '/manifest.webmanifest']))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // Nätet först, så att alla alltid får senaste versionen. Skalet används bara utan nät.
  e.respondWith(fetch(e.request).then(r => { if (r.ok && (u.pathname.startsWith('/assets/') || u.pathname.startsWith('/fonts/'))) { const cl = r.clone(); caches.open(C).then(c => c.put(e.request, cl)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});
