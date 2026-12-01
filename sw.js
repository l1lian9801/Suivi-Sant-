// Garde l'application sur l'iPad pour qu'elle marche même sans Internet.
const VERSION = 'mon-suivi-1.4.0';
const FICHIERS = ['./', 'index.html', 'app.js', 'style.css', 'chart.umd.js', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png', 'icone-512.png',
  'fonts/urbanist-latin-400-normal.woff2', 'fonts/urbanist-latin-500-normal.woff2', 'fonts/urbanist-latin-600-normal.woff2',
  'fonts/urbanist-latin-700-normal.woff2', 'fonts/urbanist-latin-800-normal.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (pour recevoir les mises à jour), sinon la copie gardée.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then((r) => { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
