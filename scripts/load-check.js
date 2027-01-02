#!/usr/bin/env node
// Checks how the page opens, in a browser, on copies of the site behind a little server that writes down what it's
// asked for and can be slow, broken or silent: a first visit (the frame at once, the page's own scripts
// together, none of the big parts); each big part coming when it's used; one that doesn't come (it says so,
// and trying again works) or isn't this page's own (it never runs); what an update brings down; a signal too
// weak to bring the page; and no signal. Nothing leaves this computer. Needs Playwright (preinstalled in
// Claude's cloud sessions). Usage: node scripts/load-check.js   (PORT=8815 to choose the first of its ports)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { hub, until, ours, asking } = require('./hub.js');
const ROOT = path.join(__dirname, '..');
const FIX = path.join(ROOT, 'tests', 'fixtures');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const names = (re) => Array.from(HTML.matchAll(re), (m) => m[1]);
const NOW = names(/<script defer src="js\/([\w-]+)\.js/g), LATER = names(/<script type="later" data-src="js\/([\w-]+)\.js/g);
const TYPES = { html: 'text/html', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
let port = +process.env.PORT || 8900 + Math.floor(Math.random() * 90), good = 0, bad = 0;
// The checks run at the same time, so each has its own count: ok(what should be true, what it says, what there was instead).
function counter() { const ok = (cond, msg, more) => { if (cond) { good++; return; } bad++; ok.bad.push(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); }; ok.bad = []; return ok; }

// A copy of the site and its server. asked: every path it's been asked for, in order. As told: lag(path)
// is how many ms before it answers, and say(path) what it answers instead of the file ({ status, body },
// or 'nothing': it never does); now(say) changes that, and lets go of whoever it was keeping waiting. age: how
// many seconds the browser may use its own copy of a file for (600, as GitHub Pages says).
async function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'load-check-')), at = port++;
  ['index.html', 'sw.js', 'manifest.webmanifest', 'favicon.svg', 'apple-touch-icon.png', 'icons', 'js', 'scripts'].forEach((f) => fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true }));
  const waiting = [], st = { dir, asked: [], age: 600, lag: () => 0, say: () => null, now: (f) => { st.say = f; waiting.splice(0).forEach((r) => r.destroy()); }, base: `http://localhost:${at}/`, scripts: () => st.asked.map((u) => (/^js\/([\w-]+)\.js/.exec(u) || [])[1]).filter(Boolean).sort() };
  const srv = http.createServer((q, r) => {
    const u = q.url.slice(1), f = path.join(dir, u.split('?')[0] || 'index.html'), say = st.say(u);
    st.asked.push(u.replace(/^(?=\?|$)/, 'index.html'));
    if (say === 'nothing') { waiting.push(r); return; }
    setTimeout(() => {
      if (say) { r.writeHead(say.status || 200, { 'content-type': 'text/javascript' }); return r.end(say.body || ''); }
      if (!f.startsWith(dir) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
      const b = fs.readFileSync(f), etag = `"${crypto.createHash('sha1').update(b).digest('hex')}"`, head = { etag, 'cache-control': `max-age=${st.age}`, 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' };
      if (q.headers['if-none-match'] === etag) { r.writeHead(304, head); return r.end(); }
      r.writeHead(200, head); r.end(b);
    }, st.lag(u));
  });
  await new Promise((go, no) => srv.on('error', no).listen(at, 'localhost', go));
  st.close = () => { srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  // A deploy: these scripts change, and it's all stamped again.
  st.deploy = (...files) => { files.forEach((f) => fs.appendFileSync(path.join(dir, 'js', f + '.js'), '\n// a new deploy\n')); execFileSync('node', [path.join(dir, 'scripts', 'stamp.js')], { stdio: 'ignore' }); };
  return st;
}
// A phone on it, Gus's. worker: with the service worker; first: what it has kept. on.offline: his account can't be reached.
async function phone(b, ok, st, { worker = false, first = {}, three = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: worker ? 'allow' : 'block' });
  const p = await ctx.newPage(), errors = [], out = [], on = { offline: false, sent: [] };
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  // (no route() here: it turns off the browser's own cache, which is part of what's checked. The browser is started so that it can't
  // find any other computer; the font is the only one the page may look for, and his account is hub.js's.)
  ctx.on('request', (q) => { const u = new URL(q.url()); if (/^http/.test(u.protocol) && u.hostname !== 'localhost' && !/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) out.push(q.url()); });
  await ours(ctx, hub(), { cache: true, on });
  await ctx.addInitScript(([kept, v]) => { if (v) window.GOLF_3D = 'software'; Object.keys(kept).forEach((k) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(kept[k])); }); }, [first, three]);
  return Object.assign(p, {
    on,
    has: (n) => p.evaluate((x) => !!window[x], n),
    text: async (q) => ((await p.locator(q).first().textContent({ timeout: 3000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim(),
    done: async () => { ok(!errors.length, 'no errors on the page', errors); out.push(...on.sent.filter(([, url, body]) => !asking({ url: () => url, postData: () => body })).map((q) => q.join(' ').slice(0, 200))); ok(!out.length, 'nothing sent anywhere but his account, and it only asked for what’s his', out); await ctx.close(); st.close(); },
    // the service worker's in, with everything this version of the site names kept
    whole: () => { const need = 1 + NOW.length + LATER.length, v = /const VERSION = '(\w+)'/.exec(fs.readFileSync(path.join(st.dir, 'sw.js'), 'utf8'))[1]; return until(() => p.evaluate(async ([n, ver]) => { const ks = (await caches.keys()).filter((k) => /:shell-/.test(k)); return ks.length === 1 && ks[0].endsWith(':shell-' + ver) && (await (await caches.open(ks[0])).keys()).length === n && !!navigator.serviceWorker.controller; }, [need, v]).catch(() => false), 15000); }
  });
}
const swing = async (p) => { await p.click('nav.tabs [data-tab="tips"]'); await p.click('[data-action="practice-view"][data-view="swing"]'); await p.waitForSelector('#fvCard'); };
const photos = async (p) => { await p.click('nav.tabs [data-tab="stats"]'); await p.click('#subTabs [data-tab="sessions"]'); await p.waitForSelector('.session-card'); await p.setInputFiles('#picFile', [1, 2].map((n) => path.join(FIX, `range-screen-${n}.png`))); };
const read = (p) => p.waitForSelector('.pic-row', { timeout: 60000, state: 'attached' }).then(() => p.text('#view-sessions h3'), () => 'not read');

const CHECKS = {
  async 'a first visit'(b, ok) {
    const st = await site(), p = await phone(b, ok, st);
    st.lag = (u) => (/^js\/[\w-]+\.js/.test(u) ? 500 : 0);
    await p.goto(st.base + '?player=gus', { waitUntil: 'commit' });
    const early = await p.waitForFunction(() => { const c = document.querySelector('#view-home .skel .card'); return c && c.getBoundingClientRect().height > 100 && { tabs: document.querySelectorAll('nav.tabs button').length, scripts: !!window.GolfCore }; }).then((h) => h.jsonValue());
    ok(early.tabs === 5 && !early.scripts, 'the frame, the tabs and the loading shapes are up before any script is in', early);
    await p.waitForSelector('.hm-last');
    const r = await p.evaluate(() => ({ paint: performance.getEntriesByName('first-contentful-paint')[0].startTime, js: performance.getEntriesByType('resource').filter((e) => /\/js\/[\w-]+\.js/.test(e.name)).map((e) => [/js\/([\w-]+)/.exec(e.name)[1], Math.round(e.startTime), Math.round(e.responseEnd)]) }));
    const first = Math.min(...r.js.map((x) => x[2]));
    ok(r.js.length === NOW.length && r.js.every((x) => x[1] < first), `its ${NOW.length} scripts are asked for together, none waiting for another`, r.js);
    ok(r.paint < first, 'and there’s something to see before the first one’s come', [r.paint, first]);
    await p.waitForTimeout(1500);
    ok(NOW.length > 10 && LATER.length > 5 && st.scripts().join() === NOW.slice().sort().join(), 'none of the big parts is fetched until it’s used, and nothing twice', st.scripts());
    await p.done();
  },
  async 'each big part when it’s used'(b, ok) {
    const st = await site(), p = await phone(b, ok, st, { first: { 'golfTracker.v3.u-gus.game': { last: { course: 'harding-park', tee: 'white', holes: 'one', one: 1, mode: 'live', v: 2 } } } });
    const came = () => { const l = st.scripts().filter((f) => LATER.includes(f)); return l.filter((f) => !came.had.includes(f)).concat(l.length > new Set(l).size ? ['something twice'] : []); };
    came.had = [];
    const now = async (want, msg) => { await until(async () => came().length >= want.length); const got = came(); ok(got.join() === want.slice().sort().join(), msg, got); came.had.push(...got); };
    await p.goto(st.base + '?player=gus');
    await p.waitForSelector('.hm-last');
    await p.click('.hm-last [data-action="dy-make"]');
    ok(await p.waitForSelector('.hm-last .yr-pic').then(() => true, () => false), 'Text it makes his picture');
    await now(['day'], 'and brings what draws it');
    await swing(p);
    await now(['balls', 'marks', 'movie', 'pairs', 'shaft', 'swing', 'track', 'tracker'], 'Practice’s Swing page brings the swing tools');
    await photos(p);
    ok(/15 shots read/.test(await read(p)), 'photos picked straight away are read as soon as the reader’s in');
    await now(['photo-net', 'photo'], 'picking photos brings the photo reader');
    await p.click('[data-action="pic-close"]');
    await p.click('nav.tabs [data-tab="rounds"]');
    await p.click('.wy-tabs [data-action="cp-open"]');
    await now(['caddie'], 'Rounds’ Game plan brings what works it out');
    await p.click('nav.tabs [data-tab="game"]');
    await now(['club'], 'the Game tab brings the swing clip');
    await p.click('#gameTabs [data-v="targets"]');
    await now(['targets'], 'its At targets page brings the target game');
    await p.click('#gameTabs [data-v="course"]');
    await p.click('[data-action="gm-start"]');
    await p.waitForSelector('#gmLv', { timeout: 20000 });
    await now(['coach', 'live-net', 'live'], 'a round from the range brings the launch monitor’s reader, on top of the photo one it has');
    ok(await until(async () => (await p.has('GolfLive')) && p.has('GolfClub')), 'and they’re in');
    ok(!st.scripts().includes('scene'), 'a phone that can’t draw 3D never fetches it');
    await p.done();
    const s3 = await site(), q = await phone(b, ok, s3, { three: true });
    await q.goto(s3.base + '?player=gus#game');
    ok(await until(async () => (await q.has('GolfScene')) && q.has('GolfClub')) && LATER.filter((f) => s3.scripts().includes(f)).sort().join() === 'club,scene', 'one that can has it from when the Game tab opens', s3.scripts());
    await q.done();
  },
  async 'a part that doesn’t come'(b, ok) {
    const st = await site(), p = await phone(b, ok, st), film = () => p.setInputFiles('#fvFile', path.join(FIX, 'swing.mp4'));
    const no = { swing: { status: 503 }, photo: { status: 503 }, day: { status: 503 } };
    st.say = (u) => no[(/^js\/([\w-]+)\.js/.exec(u) || [])[1]] || null;
    await p.goto(st.base + '?player=gus');
    await p.click('.hm-last [data-action="dy-make"]');
    ok(await until(async () => /The picture didn’t load\. Check the signal/.test(await p.text('#toast.show'))), 'Text it says its picture didn’t load', await p.text('#toast'));
    delete no.day;
    ok(await p.text('.hm-last [data-action="dy-make"]') === 'Text it' && await p.locator('.hm-last [data-action="dy-make"]').isEnabled(), 'and the button’s there to try again');
    await p.click('.hm-last [data-action="dy-make"]');
    ok(await p.waitForSelector('.hm-last .yr-pic').then(() => true, () => false), 'which makes it once there’s signal');
    await swing(p);
    ok(await p.locator('[data-action="lt-open"]').count() === 1 && await p.locator('#fvFile').count() === 1, 'with the swing tools missing, the page is all there');
    await p.click('[data-action="lt-open"]');
    ok(await until(async () => /The swing tracker didn’t load\. Check the signal/.test(await p.text('#toast.show'))), 'a tap that needs them says they didn’t load', await p.text('#toast'));
    await film();
    ok(await until(async () => /It didn’t open\.\s*The swing tools didn’t load/.test(await p.text('#fvWait'))), 'and so does a video', await p.text('#fvWait'));
    await p.click('[data-action="fv-close"]');
    delete no.swing;
    await film();
    ok(await p.waitForSelector('#fv.ready').then(() => true, () => false), 'once there’s signal, the same tap opens it');
    await p.click('[data-action="fv-close"]'); await p.waitForSelector('#fv', { state: 'detached' });
    await p.click('[data-action="lt-open"]');
    ok(await p.waitForSelector('#fv.lt').then(() => true, () => false), 'and the tracker');
    await p.click('[data-action="fv-close"]'); await p.waitForSelector('#fv', { state: 'detached' });
    await photos(p);
    ok(await until(async () => /Not read yet\s*The photo reader didn’t load/.test(await p.text('#view-sessions'))), 'photos with no reader: it says so, and keeps them', await p.text('#view-sessions'));
    // the site's moved on: a newer reader than this page's answers at its address
    no.photo = { body: 'window.GolfPhoto = { newer: true };' };
    await p.click('[data-action="pic-reread"]');
    await until(() => p.locator('[data-action="pic-reread"]').count().then((n) => !n), 1000);
    ok(await until(async () => /Not read yet/.test(await p.text('#view-sessions'))) && !(await p.has('GolfPhoto')), 'a file that isn’t this page’s own never runs');
    delete no.photo;
    await p.click('[data-action="pic-reread"]');
    ok(/15 shots read/.test(await read(p)), 'Try again reads the photos he’d picked');
    await p.done();
  },
  async 'an update'(b, ok) {
    const st = await site(), p = await phone(b, ok, st, { worker: true }), came = Date.now();
    st.age = 5;   // (his next visit's another day, so the browser's own copies are past it)
    await p.goto(st.base + '?player=gus');
    ok(await p.whole(), 'after one visit the phone has the whole site');
    ok(st.scripts().length === NOW.length + LATER.length && new Set(st.scripts()).size === st.scripts().length, 'each script fetched once', st.scripts());
    st.asked.length = 0;
    await p.reload(); await p.waitForSelector('.hm-last'); await p.waitForTimeout(800);
    ok(!st.scripts().length && st.asked.some((u) => /^index\.html/.test(u)), 'opening it again asks for the page, and no scripts', st.asked);
    await until(() => Date.now() - came > 8000, 9000);
    st.deploy('app', 'photo');
    st.asked.length = 0;
    await p.goto(st.base + '?player=gus'); await p.waitForSelector('.hm-last');
    const app = /js\/app\.js\?v=\w+/.exec(fs.readFileSync(path.join(st.dir, 'index.html'), 'utf8'))[0];
    ok(await p.locator(`script[src="${app}"]`).count() === 1, 'after an update, the next visit is the new page at once');
    ok(await p.whole(), 'its worker takes over, and the last version’s copies go');
    ok(st.scripts().join() === 'app,photo' && st.asked.includes(app), 'and only the two files that changed were fetched, once each', st.scripts());
    // no signal: the parts it's never used are here too
    st.now(() => 'nothing'); p.on.offline = true;
    await p.context().setOffline(true);
    await p.reload(); await p.waitForSelector('.hm-last');
    await swing(p);
    ok(await until(async () => (await p.has('GolfSwing')) && p.has('GolfTracker')), 'with no signal, the swing tools still come');
    await photos(p);
    ok(/15 shots read/.test(await read(p)), 'and the photo reader reads');
    await p.done();
  },
  async 'a signal too weak to bring the page'(b, ok) {
    const st = await site(), p = await phone(b, ok, st, { worker: true });
    await p.goto(st.base + '?player=gus');
    ok(await p.whole(), 'after one visit the phone has the whole site');
    st.deploy('app');
    st.now(() => 'nothing'); p.on.offline = true;
    let t0 = Date.now();
    await p.goto(st.base + '?player=gus', { waitUntil: 'commit' }); await p.waitForSelector('.hm-last');
    const took = Date.now() - t0;
    ok(took > 3500 && took < 7000, 'nothing’s come after 4 seconds: the copy on the phone opens, with his numbers', took);
    st.now(() => ({ status: 503, body: 'busy' }));
    t0 = Date.now();
    await p.goto(st.base + '?player=gus', { waitUntil: 'commit' });
    ok(await p.waitForSelector('.hm-last').then(() => true, () => false) && Date.now() - t0 < 3500, 'and when the site’s having trouble, it opens at once');
    st.now(() => null); p.on.offline = false;
    await p.goto(st.base + '?player=gus'); await p.waitForSelector('.hm-last');
    ok(await p.locator('script[src^="js/app.js"]').getAttribute('src') === /js\/app\.js\?v=\w+/.exec(fs.readFileSync(path.join(st.dir, 'index.html'), 'utf8'))[0], 'with the signal back, it’s the new page');
    await p.done();
  }
};

(async () => {
  const b = await require('playwright').chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), only = process.env.ONLY;   // (no other computer; and WebGL, for the phone that can draw 3D)
  await Promise.all(Object.keys(CHECKS).filter((n) => !only || n.includes(only)).map(async (n) => {
    const t0 = Date.now(), ok = counter();
    try { await CHECKS[n](b, ok); } catch (e) { ok(false, `it stopped: ${e.message.split('\n').slice(0, 3).join(' ')}`); }
    console.log([`${ok.bad.length ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`].concat(ok.bad).join('\n'));
  }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
