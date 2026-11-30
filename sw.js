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
   - A course's map and heights (js/courses/*): cached the first time they're used.
   - Anything from another site (GitHub's API, Google Fonts, YouTube) and everything else goes
     straight to the network and is never cached. */
'use strict';
const VERSION = '14cfc62e';
const SHELL = [
  'index.html',
  'js/core.js?v=5e6c1253',
  'js/tips.js?v=49cf868d',
  'js/drillart.js?v=64c6566c',
  'js/review.js?v=0db0c842',
  'js/flight.js?v=72b04d70',
  'js/courses.js?v=ea8933d2',
  'js/game.js?v=5f97a15b',
  'js/book.js?v=c1c94ae1',
  'js/club.js?v=ce5a3c40',
  'js/live.js?v=aa9bcfe3',
  'js/app.js?v=ae55f44e'
];

// This site's caches only (other sites on the same github.io origin share the cache storage).
const PREFIX = 'hgolf:' + new URL(self.registration.scope).pathname + ':';
const SHELL_CACHE = PREFIX + 'shell-' + VERSION, DATA_CACHE = PREFIX + 'data', COURSE_CACHE = PREFIX + 'courses';
const at = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(at(u), { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.indexOf(PREFIX) === 0 && [SHELL_CACHE, DATA_CACHE, COURSE_CACHE].indexOf(k) < 0).map((k) => caches.delete(k))))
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
  else if (/^js\/courses\/[\w.-]+\.js$/.test(path)) e.respondWith(courseFile(req, url));
  else if (/^js\/[\w.-]+\.js$/.test(path) && url.searchParams.has('v')) e.respondWith(script(req));
  // anything else: the network, as if there were no worker
});

// The page: always asked of the site (revalidating, past the browser's 10-minute cache), and its
// copy kept for when there's no signal.
async function page(req) {
  const c = await caches.open(SHELL_CACHE);
  try {
    const r = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (r.redirected) return Response.redirect(r.url, 302);
    if (r.ok) await c.put(at('index.html'), r.clone());
    return r;
  } catch (err) {
    return (await c.match(at('index.html'))) || Response.error();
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
// A course's file: kept the first time it's used, one copy of each (an older version goes).
async function courseFile(req, url) {
  const c = await caches.open(COURSE_CACHE);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) {
    const old = (await c.keys()).filter((k) => new URL(k.url).pathname === url.pathname && k.url !== req.url);
    await Promise.all(old.map((k) => c.delete(k)));
    await c.put(req.url, r.clone());
  }
  return r;
}
// A stamped script: its address changes with its contents, so the cached copy is the right one.
async function script(req) {
  const c = await caches.open(SHELL_CACHE);
  const hit = await c.match(req.url);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok) await c.put(req.url, r.clone());
    return r;
  } catch (err) {
    return (await caches.match(req.url)) || Response.error();
  }
}
