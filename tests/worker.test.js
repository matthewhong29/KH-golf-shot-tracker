// Tests for the service worker (sw.js): what it keeps, what an update brings down, and which copy of the
// page opens, with a pretend site and a pretend phone's caches. (scripts/offline-check.js and
// scripts/load-check.js run it in a browser.) Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const { eq, ok, section } = global.T;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const { swStamped } = require('../scripts/stamp.js');

const SW = fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), SITE = 'https://golf.example/tracker/', P = 'hgolf:/tracker/:';
const v = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);

// A site: its scripts ({ name: what's in it }; one whose name starts "big" is only named by the page), its
// page and its worker, stamped the way scripts/stamp.js does it.
function site(files) {
  const at = {}, tags = Object.keys(files).map((n) => { const u = `js/${n}.js?v=${v(files[n])}`; at[SITE + u] = files[n]; return /^big/.test(n) ? `<script type="later" data-src="${u}" data-sri="x"></script>` : `<script defer src="${u}"></script>`; });
  at[SITE + 'index.html'] = at[SITE] = tags.join('\n');
  return { at, page: tags.join('\n'), sw: swStamped(SW, tags.join('\n')), url: (n) => `${SITE}js/${n}.js?v=${v(files[n])}`, version: /const VERSION = '(\w+)'/.exec(swStamped(SW, tags.join('\n')))[1] };
}
// A phone: its caches, and what it asked the site for. on: the site it can reach (null: no signal);
// lag: how long the site takes over each answer, in the worker's own milliseconds.
function phone() {
  const all = new Map(), ph = { on: null, lag: () => 0, asked: [], all, has: (n) => Array.from((all.get(P + n) || new Map()).keys()).map((u) => u.replace(SITE, '')).sort() };
  const url = (u) => String(u && u.url || u), hit = (m, u) => { const x = m.get(url(u)); return x === undefined ? undefined : new Response(x); };
  const cache = (m) => ({ match: async (u) => hit(m, u), put: async (u, r) => { m.set(url(u), await r.text()); }, keys: async () => Array.from(m.keys(), (u) => ({ url: u })), delete: async (k) => m.delete(url(k)) });
  const caches = {
    open: async (n) => { if (!all.has(n)) all.set(n, new Map()); return cache(all.get(n)); }, keys: async () => Array.from(all.keys()), delete: async (n) => all.delete(n),
    match: async (u, o) => { for (const [n, m] of all) { const r = o && o.cacheName && o.cacheName !== n ? null : hit(m, u); if (r) return r; } return undefined; }
  };
  const later = (f, ms) => setTimeout(f, ms / 100);   // (its waits take a hundredth of the time here)
  const get = async (u, o) => {
    const from = ph.on;
    ph.asked.push(url(u).replace(SITE, '') + (o && o.cache ? ' ' + o.cache : ''));
    await new Promise((f) => later(f, ph.lag(url(u))));
    if (!from) throw new TypeError('Failed to fetch');
    if (from.trouble) return new Response('busy', { status: from.trouble });
    const key = url(u).replace(/index\.html\?.*$|\?(?!v=).*$/, (m) => (/^index/.test(m) ? 'index.html' : '')), t = from.at[key];
    return Object.defineProperty(new Response(t === undefined ? 'none' : t, { status: t === undefined ? 404 : 200 }), 'url', { value: url(u) });
  };
  // A worker of this site's: { install, activate, open(address) → what the page gets }.
  ph.worker = (st, first) => {
    const on = {}, waits = [];
    const self = { registration: { scope: SITE, active: first ? null : {} }, clients: { claim: async () => {} }, skipWaiting: async () => {}, addEventListener: (k, f) => { on[k] = f; } };
    new Function('self', 'caches', 'fetch', 'setTimeout', st.sw)(self, caches, get, later);
    const run = async (k) => { let p = null; on[k]({ waitUntil: (x) => { p = x; } }); await p; };
    return {
      install: () => run('install'), activate: () => run('activate'), settle: () => Promise.all(waits),
      open: async (u) => { let p = null; on.fetch({ request: { method: 'GET', url: SITE + u, mode: /^js/.test(u) ? 'no-cors' : 'navigate' }, respondWith: (x) => { p = x; }, waitUntil: (x) => waits.push(x) }); const r = await p.catch(() => null); return !r || r.type === 'error' ? null : r.text(); }
    };
  };
  return ph;
}

global.T.wait.push(async () => {
  section('the service worker: what it keeps, and what an update brings down');
  const A = site({ core: 'core 1', app: 'app 1', 'big-photo': 'photo 1' }), B = site({ core: 'core 1', app: 'app 2', 'big-photo': 'photo 1' });
  const ph = phone();
  ph.on = A;
  const a = ph.worker(A, true);
  await a.install(); await a.activate();
  const rel = (st, n) => st.url(n).replace(SITE, '');
  eq(ph.has('shell-' + A.version), ['index.html', rel(A, 'app'), rel(A, 'big-photo'), rel(A, 'core')].sort(), 'the first visit keeps the page and every script it names, the ones that load when they’re used too');
  eq(ph.asked.slice().sort(), ['index.html reload', rel(A, 'app') + ' default', rel(A, 'big-photo') + ' default', rel(A, 'core') + ' default'].sort(), 'each asked for once, and from what the browser has just fetched for the page where it can');

  // an update that changes one script
  ph.on = B; ph.asked = [];
  const b = ph.worker(B);
  await b.install();
  eq(ph.asked.sort(), ['index.html reload', rel(B, 'app') + ' default'].sort(), 'an update brings down the page and the one script that changed; the rest are copied');
  await b.activate();
  eq([ph.has('shell-' + A.version), ph.has('shell-' + B.version).length, Array.from(ph.all.keys()).filter((k) => /shell/.test(k)).length], [[], 4, 1], 'and the old version’s copies go');

  // the page opened first, through the old worker: what it fetched is used
  const C = site({ core: 'core 1', app: 'app 3', 'big-photo': 'photo 1' });
  ph.on = C;
  eq([(await b.open('?player=gus')) === C.page, await b.open(rel(C, 'app'))], [true, 'app 3'], 'the new page and its new script come through the old worker');
  await b.settle();
  ph.asked = [];
  const c = ph.worker(C);
  await c.install(); await c.activate();
  eq([ph.asked, ph.has('shell-' + C.version).length, ph.has('runtime')], [[], 4, ['index.html', rel(C, 'app')].sort()], 'so its own worker has nothing left to fetch');

  // half way through a deploy: the new page's address still answers with the old script
  const D = site({ core: 'core 1', app: 'app 4', 'big-photo': 'photo 2' }), half = Object.assign({}, D, { at: Object.assign({}, D.at, { [D.url('big-photo')]: 'photo 1' }) });
  ph.on = half; ph.asked = [];
  const d = ph.worker(D);
  eq(await d.install().then(() => 'in', (e) => e.message), rel(D, 'big-photo') + ' isn’t this version’s', 'a script that isn’t the one its address names stops the update (the last version stays)');
  eq(ph.asked.filter((x) => /big-photo/.test(x)).map((x) => x.split(' ')[1]), ['default', 'reload'], 'it’s asked for once more, past the browser’s own copy');
  eq(await d.open(rel(D, 'big-photo')), 'photo 1', 'a page that asks for it meanwhile gets what the site sends');
  await d.settle();
  ok(!ph.has('runtime').some((u) => /big-photo/.test(u)), 'but it isn’t kept');
  ph.on = D;
  await d.install(); await d.activate();
  eq(ph.has('shell-' + D.version).length, 4, 'and once the site has it, the update goes in');
  const odd = Object.assign({}, D, { at: Object.assign({}, D.at, { [SITE + 'index.html']: A.page }) }), E = site({ core: 'core 5', app: 'app 4', 'big-photo': 'photo 2' });
  ph.on = Object.assign({}, E, { at: Object.assign({}, E.at, { [SITE + 'index.html']: odd.at[SITE + 'index.html'] }) });
  eq(await ph.worker(E).install().then(() => 'in', (e) => e.message), 'index.html isn’t this version’s', 'nor does a page that names other scripts');
});

global.T.wait.push(async () => {
  section('the service worker: which page opens');
  const A = site({ core: 'core 1', app: 'app 1' }), B = site({ core: 'core 1', app: 'app 2' });
  const ph = phone();
  ph.on = A;
  const a = ph.worker(A, true);
  await a.install(); await a.activate();
  ph.on = null;
  eq(await a.open('?player=gus'), A.page, 'no signal: the copy it keeps');
  // the new page came, and the signal went before its new script did
  ph.on = B;
  await a.open(''); await a.settle();
  ph.on = null;
  eq([ph.all.get(P + 'runtime').get(SITE + 'index.html') === B.page, await a.open('')], [true, A.page], 'no signal again, with a newer page kept but not its script: the last one that’s whole opens');
  // a signal too weak to bring the page
  ph.on = B; ph.lag = () => 9000;
  let t0 = Date.now();
  eq(await a.open(''), A.page, 'a signal so weak the page hasn’t begun to come: the copy opens');
  const took = Date.now() - t0;
  ok(took >= 39 && took < 88, `after 4 seconds, not when the site gets round to it (${took * 100} ms)`);
  await a.settle();
  ph.lag = () => 2000;
  await a.open(B.url('app').replace(SITE, ''));
  t0 = Date.now();
  eq([await a.open(''), Date.now() - t0 < 39], [B.page, true], 'one that only takes a moment gets the site’s own page');
  await a.settle();
  // the site can't answer for itself
  ph.on = { trouble: 503 }; ph.lag = () => 0;
  eq(await a.open(''), B.page, 'the site answers that it’s having trouble (a 503): the copy, which is the newer page now its script’s here');
  ph.on = { trouble: 404 };
  eq(await a.open(''), B.page, 'the site’s off for a while (a 404): the copy');
  await a.settle();
  // a first visit has nothing to fall back on
  const fresh = phone();
  fresh.on = A; fresh.lag = () => 6000;
  const f = fresh.worker(A, true);
  eq(await f.open(''), A.page, 'with nothing kept, it waits for the site');
  fresh.all.clear(); fresh.on = { trouble: 404 };
  eq(await f.open(''), 'busy', 'or shows what the site says');
  fresh.on = null;
  eq(await f.open(''), null, 'and with no signal either, there’s no page to show');
});
