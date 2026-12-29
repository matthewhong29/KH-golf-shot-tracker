#!/usr/bin/env node
// Checks the service worker (sw.js) end to end in a browser, on a copy of the site: the page
// opens with no signal after one visit (a reload, and opening it from the home screen), with every
// player's shots that came down on it, says "No signal" in plain words, the live swing tracker starts
// with none once it's been used, and a new deploy is picked up as soon as there's signal again (never
// an out-of-date page when online).
// Needs Playwright (preinstalled in Claude's cloud
// sessions). Usage: node scripts/offline-check.js   (PORT=8815 to choose the port)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { ours } = require('./hub.js');

const ROOT = path.join(__dirname, '..');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`;
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-check-'));
// the copy: the page and what it loads (not the QR code's library, the swing frames or git)
['index.html', 'sw.js', 'manifest.webmanifest', 'favicon.svg', 'apple-touch-icon.png', 'icons', 'js', 'data', 'scripts', 'vendor/mediapipe']
  .forEach((f) => fs.cpSync(path.join(ROOT, f), path.join(SITE, f), { recursive: true }));
fs.rmSync(path.join(SITE, 'data', 'brother_golf_data.json')); // (M3's never comes down: the others' do, for Home's challenge)

let srv = null;
function serve() {
  srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: SITE, stdio: 'ignore' });
  const t0 = Date.now();
  return new Promise((res, rej) => {
    const go = () => http.get(BASE, (r) => { r.resume(); res(); }).on('error', () => (Date.now() - t0 > 8000 ? rej(new Error('the server didn’t start')) : setTimeout(go, 120)));
    go();
  });
}
function unserve() { return new Promise((res) => { if (!srv) return res(); srv.once('exit', () => res()); srv.kill(); srv = null; }); }

(async () => {
  const { chromium } = require('playwright');
  let fails = 0;
  const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fails++; };
  await serve();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); // (the swing tracker needs WebGL)
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
    await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|i\.ytimg\.com|youtube|api\.github\.com/, (r) => r.abort());
    await ours(ctx);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const state = () => page.evaluate(() => ({
      title: document.title, app: (document.querySelector('script[src^="js/app.js"]') || {}).getAttribute('src'),
      banner: document.getElementById('banner').hidden ? '' : document.getElementById('banner').innerText.trim(),
      page: document.getElementById('view-home').innerText
    }));
    const caches = () => page.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => r.url.replace(location.origin, '')); return out; });

    // 1. A visit with signal: the worker installs, takes over, and keeps the page and the data.
    await page.goto(BASE + '?player=dad');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
    await page.reload(); await page.waitForTimeout(2500); // the data file through the worker, and the courses prefetched
    let c = await caches();
    const names = Object.keys(c), shell = names.find((k) => /:shell-/.test(k)), all = [].concat(...Object.values(c));
    const scripts = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8').match(/src="js\/[\w-]+\.js\?v=\w+/g).map((m) => m.slice(5));
    check(names.every((k) => /^hgolf:\//.test(k)) && shell && c[shell].some((u) => /\/index\.html$/.test(u)) && scripts.length > 10 && scripts.every((f) => c[shell].some((u) => u.endsWith('/' + f))),
      `the page and its ${scripts.length} stamped scripts are kept (${names.join(', ')})`);
    check(all.some((u) => /data\/dad_golf_data\.json$/.test(u)) && all.some((u) => /data\/players\.json$/.test(u)), 'the data files it read are kept');
    check(all.some((u) => /js\/courses\/[\w-]+\.js\?v=/.test(u)), 'a course’s files are kept once used (the prefetch)');
    check(!all.some((u) => /^https?:/.test(u)), 'nothing from another site is kept (GitHub, fonts, YouTube)');

    // The swing tracker's 13 MB: not fetched until it's used, then kept (one copy of each, an older one's gone).
    // (He gets to it on Practice's Swing page, which brings js/tracker.js; then it's back Home.)
    const body = async () => {
      await page.click('nav.tabs [data-tab="tips"]'); await page.click('[data-action="practice-view"][data-view="swing"]');
      const out = await page.waitForFunction(() => !!window.GolfTracker, null, { timeout: 8000 })
        .then(() => page.evaluate(async () => { const e = await GolfTracker.start(() => {}); const r = { where: e.where, open: e.open, sees: await e.read(new ImageData(32, 32)) }; e.stop(); return r; })).catch((e) => ({ bad: e.message.split('\n')[0] }));
      await page.click('nav.tabs [data-tab="home"]');
      return out;
    };
    check(!all.some((u) => /mediapipe/.test(u)), 'the swing tracker’s files aren’t fetched until it’s used');
    await page.evaluate(async () => (await caches.open((await caches.keys()).find((k) => /:courses$/.test(k)).replace(/courses$/, 'body'))).put('vendor/mediapipe/vision_bundle.js?v=0.9.9', new Response('old')));
    let b = await body();
    const kept = async () => (await caches())[names.find((k) => /:courses$/.test(k)).replace(/courses$/, 'body')] || [];
    for (let t0 = Date.now(); Date.now() - t0 < 10000 && (await kept()).filter((u) => /v=0\.10\.35$/.test(u)).length < 4;) await page.waitForTimeout(100);
    const four = (await kept()).map((u) => u.replace(/.*\//, '')).sort();
    check(b.where === 'worker' && b.open && !b.open.length && four.length === 4 && four.every((u) => /v=0\.10\.35$/.test(u)), `used once, they’re kept: ${four.join(', ')} ${b.bad || ''}`);

    // 2. No signal (the browser's offline switch): a reload, and opening it from the home screen.
    await ctx.setOffline(true);
    await page.reload(); await page.waitForTimeout(1500);
    let s = await state();
    const whole = (t) => /Last session[\s\S]*Solid\s+\d+%[\s\S]*See the whole session/.test(t);   // Home, with his numbers on it
    check(/Dad/.test(s.title) && whole(s.page) && /^No signal: showing Dad’s shots/.test(s.banner), `offline, a reload opens the page: “${s.title}”, “${s.banner}”`);
    const go = async (id) => { await page.evaluate((x) => document.querySelector(`#players button[data-id="${x}"]`).click(), id); await page.waitForTimeout(1200); s = await state(); };
    await go('matthew');
    check(/M2/.test(s.title) && whole(s.page) && /^No signal: showing M2’s shots/.test(s.banner), `and so does the page of a player never opened here, whose shots Home fetched: “${s.title}”, “${s.banner}”`);
    await go('brother');
    check(/^No signal: M3’s shots aren’t on this phone yet/.test(s.banner) && !/No sessions yet/.test(await page.evaluate(() => document.body.innerText)), `one whose shots never came down: “${s.banner}”`);
    await page.goto(BASE); await page.waitForTimeout(1200);
    s = await state();
    check(/The H Golf/.test(s.title) && s.page.length > 0, `offline, the home screen’s address (./) opens: “${s.title}”`);

    // 3. No server at all (signal, but the site unreachable): the same.
    await ctx.setOffline(false);
    await unserve();
    await page.goto(BASE + '?player=dad'); await page.waitForTimeout(1500);
    s = await state();
    check(/Dad/.test(s.title) && whole(s.page), 'with the site unreachable, it still opens from the worker');
    b = await body();
    check(b.where === 'worker' && b.sees === null, `and so does the swing tracker ${b.bad || ''}`);

    // 4. A new deploy: a script changes, stamp.js restamps. With signal, the very next load is the
    //    new page (never the kept one), the new worker replaces the old and drops its caches.
    const old = s.app;
    fs.appendFileSync(path.join(SITE, 'js', 'app.js'), '\n// a new deploy\n');
    execFileSync('node', [path.join(SITE, 'scripts', 'stamp.js')], { stdio: 'ignore' });
    await serve();
    await page.goto(BASE + '?player=dad'); await page.waitForTimeout(1500);
    s = await state();
    check(s.app && s.app !== old, `with signal, the new page loads at once (${old} → ${s.app})`);
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); });
    // the new worker installs (its scripts), takes over and drops the old caches: wait for that
    const v = (fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8').match(/const VERSION = '([0-9a-f]+)'/) || [])[1];
    for (let t0 = Date.now(); Date.now() - t0 < 20000; await page.waitForTimeout(300)) {
      const done = await page.evaluate(async (ver) => { const r = await navigator.serviceWorker.getRegistration(); const k = await caches.keys(); return !!r && !r.installing && !r.waiting && k.filter((x) => /:shell-/.test(x)).join() === k.find((x) => x.endsWith(':shell-' + ver)); }, v);
      if (done) break;
    }
    c = await caches();
    const shells = Object.keys(c).filter((k) => /:shell-/.test(k));
    check(shells.length === 1 && c[shells[0]].some((u) => u.endsWith(s.app)), `the new worker keeps the new scripts and dropped the old cache (${shells.join(', ')})`);
    await unserve();
    await page.reload(); await page.waitForTimeout(1500);
    const s2 = await state();
    check(s2.app === s.app && whole(s2.page), `and with no signal after that, it’s the new page that opens (${s2.app})`);
    check(!errors.length, `no errors on the page ${JSON.stringify(errors)}`);
  } finally {
    await browser.close();
    await unserve();
    fs.rmSync(SITE, { recursive: true, force: true });
  }
  console.log(fails ? `\n${fails} failed` : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); unserve(); process.exit(1); });
