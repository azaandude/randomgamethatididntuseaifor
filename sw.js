/* NAME-O-MATIC service worker: makes the site run offline after the first visit.
 * Same-origin files only. Firebase and AI provider requests go straight to the network.
 */
const CACHE = 'nom-v10';
const CORE = [
 "app.html",
 "arcade.html",
 "bingo.html",
 "career.html",
 "community.html",
 "compare.html",
 "connect.html",
 "database.html",
 "fantasy.html",
 "guessr.html",
 "hangman.html",
 "index.html",
 "kit.html",
 "login.html",
 "lucky.html",
 "manager.html",
 "mgrquiz.html",
 "multiplayer.html",
 "packs.html",
 "penalties.html",
 "physics.html",
 "quiz.html",
 "radio.html",
 "referee.html",
 "stadium-explorer.html",
 "tactics.html",
 "tacticsim.html",
 "transfer.html",
 "trophy.html",
 "worldcup.html",
 "database.js",
 "dbupdate.js",
 "nom-net.js",
 "nom3d.js",
 "tacsim.js",
 "tacengine.js",
 "tac3d.js",
 "tacpanels.js",
 "tacui.js",
 "lab.js",
 "ref3d.js",
 "ref3d_inc.js",
 "manifest.json",
 "firebase-config.js",
 "fonts/fonts.css",
 "fonts/bangers.woff2",
 "fonts/fredoka-one.woff2",
 "fonts/nunito-400.woff2",
 "fonts/nunito-600.woff2",
 "fonts/nunito-700.woff2",
 "fonts/nunito-800.woff2",
 "fonts/nunito-900.woff2",
 "vendor/three.min.js",
 "vendor/GLTFLoader.js"
];
self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map(function (u) { return cache.add(u).catch(function () {}); }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const key = new Request(url.origin + url.pathname);          // one cache entry per file, whatever the ?query says
  // pages and scripts: network first (so a new version shows straight away), the cache when offline or slow
  const fresh = req.mode === 'navigate' || /\.(html|js|json)$/.test(url.pathname) || url.pathname.slice(-1) === '/';
  event.respondWith((async function () {
    const cache = await caches.open(CACHE);
    if (fresh) {
      // always ask the server (the browser's own HTTP cache can hold a file for minutes or hours); keep what comes back
      const net = fetch(req, { cache: 'no-cache' }).then(function (r) {
        if (r && r.ok) cache.put(key, r.clone());
        return r;
      });
      let timer = 0, res = null;
      try {
        res = await Promise.race([net, new Promise(function (_, rej) { timer = setTimeout(function () { rej(new Error('slow')); }, 4500); })]);
      } catch (e) {
        event.waitUntil(net.catch(function () {}));              // a slow download still finishes and refreshes the cache: the next visit is current
      }
      clearTimeout(timer);
      if (res && res.ok) return res;
      const hit = await cache.match(key);
      if (hit) return hit;
      if (res) return res;                                       // the server's own error page beats "Offline"
      if (req.mode === 'navigate') {
        const fb = await cache.match('index.html');
        if (fb) return fb;
      }
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
    // everything else (fonts, images, models): the cached copy at once, refreshed in the background
    const cached = await cache.match(key);
    const network = fetch(req).then(function (res) {
      if (res && res.ok) cache.put(key, res.clone());
      return res;
    }).catch(function () { return null; });
    if (cached) { event.waitUntil(network); return cached; }
    const res = await network;
    if (res) return res;
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});
