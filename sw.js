/* The H Golf Shot Tracker: the service worker, so the page opens with no signal (a reload, or
   opening it from the home screen at the range), as it was on the last visit with signal.
   node scripts/stamp.js writes VERSION and SHELL below from index.html (index.html and each
   stamped script it names, the big ones the page loads only when they're used as well), so a deploy
   that changes a script installs a new worker, which drops the old caches. Registered by js/app.js.
   - The page (index.html) and the data files (data/*.json): the network first, so the page is
     never out of date when online; the last copy only when there's no signal, when the signal's so
     weak that the page hasn't begun to come after 4 seconds, or when the site's having trouble (it
     answers with an error like a 503) or is off for a while (a 404). A data file's copy comes marked
     X-Offline-Copy, so the page says "No signal".
   - The stamped scripts (js/app.js?v=1a2b3c4d): from the cache, since a changed script has a
     new address. A new version copies the ones that haven't changed from the last one's cache, so an
     update brings down only what's new.
   - A course's map and heights (js/courses/*), and the live swing tracker's own files (13 MB, in
     vendor/mediapipe): cached the first time they're used.
   - Anything from another site (GitHub's API, Google Fonts, YouTube) and everything else goes
     straight to the network and is never cached.
   The versioned cache (this version's page and scripts) is opened only when the worker installs
   (reads use caches.match with its name, which never creates it): an old worker still answering
   during an update writes only to the shared caches, so it can't bring back one that's dropped. */
'use strict';
const VERSION = '8e67bc2f';
const SHELL = [
  'index.html',
  'js/core.js?v=0cc82eb6',
  'js/account.js?v=492d9957',
  'js/setup.js?v=725dde91',
  'js/tips.js?v=43ff3e04',
  'js/plan.js?v=6bf64c5c',
  'js/home.js?v=3ae52182',
  'js/short.js?v=da233d9f',
  'js/week.js?v=e3a5fc45',
  'js/drillart.js?v=ddcc3cab',
  'js/review.js?v=c7bf5c85',
  'js/flight.js?v=f97302b6',
  'js/wind.js?v=435cd6da',
  'js/courses.js?v=83189c9d',
  'js/game.js?v=e3f1d9bb',
  'js/records.js?v=88a00136',
  'js/group.js?v=18819393',
  'js/book.js?v=16d6bb60',
  'js/goals.js?v=031ce996',
  'js/year.js?v=d0a469e9',
  'js/shape.js?v=4a685ab7',
  'js/app.js?v=94000742',
  'js/scene.js?v=b87b3c20',
  'js/club.js?v=8e4a6c81',
  'js/photo-net.js?v=9256c559',
  'js/photo.js?v=800d5322',
  'js/files.js?v=57c67780',
  'js/live-net.js?v=1ae5328d',
  'js/live.js?v=0942be3a',
  'js/balls.js?v=fb3cf7c3',
  'js/marks.js?v=e1cbeb0b',
  'js/coach.js?v=21e546c1',
  'js/list.js?v=ce2af7f5',
  'js/day.js?v=442dbd29',
  'js/swing.js?v=360fac82',
  'js/track.js?v=b68005e9',
  'js/shaft.js?v=d9447789',
  'js/tracker.js?v=90de2881',
  'js/pairs.js?v=097ffa05',
  'js/movie.js?v=0977ed8c',
  'js/caddie.js?v=2dd22054',
  'js/targets.js?v=cc057b11'
];

// This site's caches only (other sites on the same github.io origin share the cache storage).
const PREFIX = 'hgolf:' + new URL(self.registration.scope).pathname + ':';
const SHELL_CACHE = PREFIX + 'shell-' + VERSION, RUNTIME_CACHE = PREFIX + 'runtime', DATA_CACHE = PREFIX + 'data', COURSE_CACHE = PREFIX + 'courses', BODY_CACHE = PREFIX + 'body';
const KEEP = [SHELL_CACHE, RUNTIME_CACHE, DATA_CACHE, COURSE_CACHE, BODY_CACHE];
const at = (p) => new URL(p, self.registration.scope).href;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PATIENCE = 4000, HEAD_START = 3000;   // ms: for the site's page to begin to come; for a page that's opening to fetch its own files

// Whether a file is the one its address names: its v is the start of the SHA-1 of what's in it
// (scripts/stamp.js). Half way through a deploy the site can still answer with the old one.
async function right(url, r) {
  const v = new URL(url).searchParams.get('v') || '';
  if (!/^[0-9a-f]{8}$/.test(v)) return true;   // (the swing tracker's files go by their version)
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-1', await r.clone().arrayBuffer()));
  return Array.from(sum.subarray(0, 4), (b) => b.toString(16).padStart(2, '0')).join('') === v;
}
// A script it has, of this version or a newer page's.
async function have(url) { return (await caches.match(url, { cacheName: SHELL_CACHE })) || caches.match(url, { cacheName: RUNTIME_CACHE }); }

// This version's files. A script that's on this phone already (the last version's, or one the page has
// just fetched for itself) is copied, and only the others are fetched, behind anything the page asks for.
self.addEventListener('install', (e) => { e.waitUntil(getShell().then(() => self.skipWaiting())); });
async function getShell() {
  const c = await caches.open(SHELL_CACHE), scripts = SHELL.slice(1);
  const copy = async (u) => { const r = await caches.match(at(u)); if (!r || !(await right(at(u), r))) return u; await c.put(at(u), r); return null; };
  let left = (await Promise.all(scripts.map(copy))).filter(Boolean);
  if (left.length && self.registration.active) { await wait(HEAD_START); left = (await Promise.all(left.map(copy))).filter(Boolean); }
  await Promise.all(left.map(async (u) => {
    for (const cache of ['default', 'reload']) {
      const r = await fetch(at(u), { cache, credentials: 'same-origin', priority: 'low' });
      if (r.ok && (await right(at(u), r))) { await c.put(at(u), r); return; }
    }
    throw new Error(u + ' isn’t this version’s');   // (the browser tries again the next time the page opens)
  }));
  const names = async (r) => { const t = await r.clone().text(); return scripts.every((u) => t.indexOf('"' + u + '"') >= 0); };
  let page = await caches.match(at('index.html'), { cacheName: RUNTIME_CACHE });
  if (!page || !(await names(page))) page = await fetch(at('index.html'), { cache: 'reload', credentials: 'same-origin' });
  if (!page.ok || !(await names(page))) throw new Error('index.html isn’t this version’s');
  await c.put(at('index.html'), page);
}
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
  if (path === 'index.html' || (req.mode === 'navigate' && path === '')) e.respondWith(page(e));
  else if (/^data\/[\w.-]+\.json$/.test(path)) e.respondWith(dataFile(req, url));
  else if (/^js\/courses\/[\w.-]+\.js$/.test(path)) e.respondWith(oneCopy(e, COURSE_CACHE, url));
  else if (/^vendor\/mediapipe\/[\w.-]+$/.test(path) && url.searchParams.has('v')) e.respondWith(oneCopy(e, BODY_CACHE, url));
  else if (/^js\/[\w.-]+\.js$/.test(path) && url.searchParams.has('v')) e.respondWith(script(e));
  // anything else: the network, as if there were no worker
});

// The page: always asked of the site (revalidating, past the browser's 10-minute cache), and its
// newest copy kept for when there's no signal, too little to bring it, or a site that can't answer.
// (What a weak signal does bring, in the end, is there for the next time.)
async function page(e) {
  const c = await caches.open(RUNTIME_CACHE);
  let stored = null;
  const net = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
    if (r.redirected) return Response.redirect(r.url, 302);
    if (r.ok) stored = c.put(at('index.html'), r.clone()).catch(() => { /* cut off: the last good copy stays */ });
    return r;
  });
  e.waitUntil(net.then(() => stored, () => {}));
  try {
    const r = await Promise.race([net, wait(PATIENCE)]);
    if (r && r.status < 500 && r.status !== 404) return r;
  } catch (err) { return (await kept()) || Response.error(); }
  return (await kept()) || net;
}
// The copy to open: the newest whose scripts are all here (one that came just before the signal went can
// be missing some).
async function kept() {
  let last = null;
  for (const name of [RUNTIME_CACHE, SHELL_CACHE]) {
    const r = await caches.match(at('index.html'), { cacheName: name });
    if (!r) continue;
    const need = Array.from((await r.clone().text()).matchAll(/ src="(js\/[\w.-]+\.js\?v=[0-9a-f]+)"/g), (m) => at(m[1]));
    if ((await Promise.all(need.map(have))).every(Boolean)) return r;
    last = last || r;
  }
  return last;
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
      if (!(await right(url.href, copy))) return;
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
async function script(e) {
  const url = e.request.url, hit = await have(url);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) {
    const copy = r.clone(), keep = async () => { if (await right(url, copy)) await (await caches.open(RUNTIME_CACHE)).put(url, copy); };
    e.waitUntil(keep().catch(() => { /* cut off, or no room: it's fetched again next time */ }));
  }
  return r;
}
