/* The H Golf Shot Tracker: the service worker, so the page opens with no signal (a reload, or
   opening it from the home screen at the range), as it was on the last visit with signal.
   node scripts/stamp.js writes VERSION and SHELL below from index.html (index.html and each
   stamped script), so a deploy that changes a script installs a new worker, which drops the old
   caches. Registered by js/app.js.
   - The page (index.html) and the data files (data/*.json): the network first, so the page is
     never out of date when online; the last copy only when there's no signal. A data file's
     copy comes marked X-Offline-Copy, so the page says "No signal".
   - The stamped scripts (js/app.js?v=1a2b3c4d): from the cache, since a changed script has a
     new address.
   - A course's map and heights (js/courses/*), and the live swing tracker's own files (13 MB, in
     vendor/mediapipe): cached the first time they're used.
   - Anything from another site (GitHub's API, Google Fonts, YouTube) and everything else goes
     straight to the network and is never cached.
   The versioned cache (this version's page and scripts) is opened only when the worker installs
   (reads use caches.match with its name, which never creates it): an old worker still answering
   during an update writes only to the shared caches, so it can't bring back one that's dropped. */
'use strict';
const VERSION = '6e30be9a';
const SHELL = [
  'index.html',
  'js/core.js?v=8271cf23',
  'js/tips.js?v=cebc9e18',
  'js/plan.js?v=98d37335',
  'js/home.js?v=a1a9f03b',
  'js/short.js?v=da233d9f',
  'js/drillart.js?v=3969f498',
  'js/review.js?v=c7bf5c85',
  'js/flight.js?v=ed522155',
  'js/scene.js?v=c759ad18',
  'js/courses.js?v=e021f882',
  'js/game.js?v=c8066151',
  'js/book.js?v=3ab53c03',
  'js/goals.js?v=43af7f0d',
  'js/year.js?v=655869dc',
  'js/wind.js?v=417ae426',
  'js/shape.js?v=ef3898dd',
  'js/swing.js?v=1eafd34d',
  'js/track.js?v=3c443213',
  'js/tracker.js?v=ab8382ce',
  'js/club.js?v=8e4a6c81',
  'js/photo-net.js?v=9256c559',
  'js/photo.js?v=6b930b33',
  'js/live-net.js?v=1ae5328d',
  'js/live.js?v=362be0ec',
  'js/app.js?v=629d7e83'
];

// This site's caches only (other sites on the same github.io origin share the cache storage).
const PREFIX = 'hgolf:' + new URL(self.registration.scope).pathname + ':';
const SHELL_CACHE = PREFIX + 'shell-' + VERSION, RUNTIME_CACHE = PREFIX + 'runtime', DATA_CACHE = PREFIX + 'data', COURSE_CACHE = PREFIX + 'courses', BODY_CACHE = PREFIX + 'body';
const KEEP = [SHELL_CACHE, RUNTIME_CACHE, DATA_CACHE, COURSE_CACHE, BODY_CACHE];
const at = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(at(u), { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
// The old caches go: this site's older versions, and scripts kept on the way that this version
// doesn't use.
self.addEventListener('activate', (e) => {
  const mine = SHELL.map(at);
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.indexOf(PREFIX) === 0 && KEEP.indexOf(k) < 0).map((k) => caches.delete(k))))
    .then(() => caches.open(RUNTIME_CACHE))
    .then((c) => c.keys().then((ks) => Promise.all(ks.filter((k) => mine.indexOf(k.url) < 0).map((k) => c.delete(k)))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url), scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || url.pathname.indexOf(scope.pathname) !== 0) return; // another site: the network
  const path = url.pathname.slice(scope.pathname.length);
  if (path === 'index.html' || (req.mode === 'navigate' && path === '')) e.respondWith(page(req));
  else if (/^data\/[\w.-]+\.json$/.test(path)) e.respondWith(dataFile(req, url));
  else if (/^js\/courses\/[\w.-]+\.js$/.test(path)) e.respondWith(oneCopy(e, COURSE_CACHE, url));
  else if (/^vendor\/mediapipe\/[\w.-]+$/.test(path) && url.searchParams.has('v')) e.respondWith(oneCopy(e, BODY_CACHE, url));
  else if (/^js\/[\w.-]+\.js$/.test(path) && url.searchParams.has('v')) e.respondWith(script(req));
  // anything else: the network, as if there were no worker
});

// The page: always asked of the site (revalidating, past the browser's 10-minute cache), and its
// newest copy kept for when there's no signal.
async function page(req) {
  const c = await caches.open(RUNTIME_CACHE);
  try {
    const r = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (r.redirected) return Response.redirect(r.url, 302);
    if (r.ok) await c.put(at('index.html'), r.clone());
    return r;
  } catch (err) {
    return (await c.match(at('index.html'))) || (await caches.match(at('index.html'), { cacheName: SHELL_CACHE })) || Response.error();
  }
}
// A data file: the site's copy when it can be had (an error like a 500 comes through as it is);
// with no signal, the last good copy, marked.
async function dataFile(req, url) {
  const c = await caches.open(DATA_CACHE), key = url.origin + url.pathname;
  let r;
  try { r = await fetch(req); } catch (err) {
    const hit = await c.match(key);
    if (!hit) return Response.error();
    const headers = new Headers(hit.headers);
    headers.set('X-Offline-Copy', '1');
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
  }
  if (r.ok) {
    try { JSON.parse(await r.clone().text()); await c.put(key, r.clone()); } catch (err) { /* cut off: keep the last good copy */ }
  }
  return r;
}
// A course's file, or one of the swing tracker's: kept the first time it's used, one copy of each (an
// older version goes). The page gets it as it comes in, so it can say how far along a big one is.
async function oneCopy(e, name, url) {
  const c = await caches.open(name), hit = await c.match(url.href);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) {
    const copy = r.clone(), keep = async () => {
      const old = (await c.keys()).filter((k) => new URL(k.url).pathname === url.pathname && k.url !== url.href);
      await Promise.all(old.map((k) => c.delete(k)));
      await c.put(url.href, copy);
    };
    e.waitUntil(keep().catch(() => { /* cut off, or no room: it's fetched again next time */ }));
  }
  return r;
}
// A stamped script: its address changes with its contents, so the cached copy is the right one.
// One this version didn't install (a newer page's, fetched before its worker is in) is kept too.
async function script(req) {
  const hit = (await caches.match(req.url, { cacheName: SHELL_CACHE })) || (await caches.match(req.url, { cacheName: RUNTIME_CACHE }));
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) await (await caches.open(RUNTIME_CACHE)).put(req.url, r.clone());
  return r;
}
