// Offline support: app files are cached; data never goes through here.
const VERSION = 'tally-1.3.10';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/app.js', 'js/core.js', 'js/cats.js', 'js/stats.js', 'js/goals.js', 'js/budgets.js', 'js/mmexport.js', 'js/sqlitew.js', 'js/imgedit.js', 'js/ui.js', 'js/views.js', 'js/settings.js', 'js/sync.js', 'js/io.js', 'js/sqlite.js', 'apps-script/Code.gs', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];

// Each version is downloaded as one complete set, straight from the server (cache: 'reload' skips the
// browser's own short-term cache), so a version never mixes files from another.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(FILES.map(f => fetch(new Request(f, { cache: 'reload' })).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return c.put(f, r); })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k.startsWith('tally-')).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // Serve this version's own copy. Never write newer files into it while running: that used to
    // mix two versions (old and new files together) and could break pages.
    e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open('tally-fonts').then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; })));
  }
});
