#!/usr/bin/env node
// Checks adding shots from photos end to end in a browser, with the made-up photos in tests/fixtures,
// made-up golfers and a pretend Firebase (hub.js): picking photos, the questions, the day from the photo,
// saving to his account, and what happens signed out, with no signal, with a second phone, the same photos
// again, somebody else's photos and photos with no list; and a range plan hit at the range (a pretend
// clock), saved, and used to mark the balls in its photos. Needs Playwright (preinstalled in Claude's cloud
// sessions). Usage: node scripts/photo-check.js [dir for screenshots]   (PORT=8815 to choose the port)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js');
const HUB = require('./hub.js'), { until, ours, signedOut, signIn } = HUB;
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`;
const OUT = process.argv[2] || '';
const FIX = path.join(ROOT, 'tests', 'fixtures');
const SHOTS = JSON.parse(fs.readFileSync(path.join(FIX, 'range-screen.json'), 'utf8')).shots;
const PHOTOS = [1, 2].map((n) => path.join(FIX, `range-screen-${n}.png`));
const KEYS = ['time', 'club', 'carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'curve_ft', 'offline_ft'];
const DAY = '2026-12-20', ID = `${DAY}-toptracer`;
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 400)}`}`); } }
const line = (s) => KEYS.map((k) => s[k]).join(' ');

// The pretend world (hub.js), and the session these photos are for.
function hub(o) { const h = HUB.hub(o); h.session = (pid) => h.file(pid).sessions.find((s) => s.id === ID); return h; }
// A phone with its own storage, in this pretend world. at: what its clock says; trip: the range plan he's in the middle of.
async function phone(browser, h, { player = 'gus', width = 390, at = '', trip = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024 });
  const p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ours(ctx, h);
  if (at) await p.clock.install({ time: new Date(at) });
  if (trip) await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(k, v); } }, [`golfTracker.v3.u-${player}.trip`, JSON.stringify(trip)]);
  await p.goto(`${BASE}?player=${player}#sessions`);
  await p.waitForSelector('.session-card');
  return Object.assign(p, { errors, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const text = (p, q) => p.locator(q).first().textContent({ timeout: 3000 }).catch(() => '');
const pick = async (p, files) => { await p.setInputFiles('#picFile', files); await p.waitForSelector('.pic-row, .pic-photos', { timeout: 60000, state: 'attached' }); };
// The two questions the made-up photos raise, answered from the photo.
async function answer(p) {
  await p.click('.pic-ask [data-action="pic-match"]');
  if (await p.locator('.pic-ask [data-action="pic-other"]').count()) await p.click('.pic-ask [data-action="pic-other"]'); // open already when it could hardly see the number
  await p.fill('.pic-other input', '7');
  await p.click('.pic-other [data-side="L"]');
  await p.click('.pic-other [data-action="pic-typed"]');
}
// A made-up photo as a phone would send it: a JPEG with the time it was taken in it. wide: how much
// of it, from the left, is in the picture.
const jpeg = (p, file, taken, wide) => HUB.jpeg(p, fs.readFileSync(file), path.basename(file, '.png'), taken, wide);

const CHECKS = {
  async 'photos to his account'(b) {
    const h = hub(), p = await phone(b, h), two = [await jpeg(p, PHOTOS[0], '2026:12:20 12:12:40'), await jpeg(p, PHOTOS[1], '2026:12:20 12:13:02')];
    await pick(p, two);
    ok(/15 shots read/.test(await text(p, '#view-sessions h3')), 'two photos: 15 shots, the three they share counted once', await text(p, '#view-sessions h3'));
    ok(await p.inputValue('#picDate') === DAY && /From the photos/.test(await text(p, '#view-sessions')), 'the day comes from the photos', await p.inputValue('#picDate'));
    ok(/11:52 AM · 5hy/.test(await text(p, '#view-sessions')) && /cut off/.test(await text(p, '#view-sessions')), 'the shot cut off at the edge is left out, and it says so');
    ok(await p.locator('.pic-ask').count() === 2 && await p.locator('[data-action="pic-save"]').isDisabled(), 'two questions, and no saving until they’re answered');
    if (OUT) await p.screenshot({ path: path.join(OUT, 'photo-questions.png'), fullPage: true });
    await answer(p);
    ok(await text(p, '[data-action="pic-save"]') === 'Add 15 shots', 'then it’s ready', await text(p, '.pic-save'));
    await p.click('[data-action="pic-save"]');
    ok(await until(() => h.puts.length === 1) && h.puts[0].id === 'gus', 'one save, to his account', h.puts);
    const s = h.session('gus') || { shots: [] };
    ok(JSON.stringify(s.shots.map(line)) === JSON.stringify(SHOTS), 'every number as the photos show it, oldest first', s.shots.map(line));
    ok(s.device === 'Toptracer Range' && s.shot_level_data === true && /From 2 “All shots” photos/.test((s.notes || [])[0]) && !C.fileTrouble(s), 'a session like the others', Object.assign({}, s, { shots: 0 }));
    ok(await until(() => p.evaluate(() => { const l = JSON.parse(localStorage.getItem('golfTracker.v3.u-gus.local') || '{}'); return !(l.sessions || []).length && !Object.keys(l.outbox || {}).length; })), 'nothing left waiting on the phone');
    ok(!/Not in your account|Saving/.test(await text(p, '#view-sessions') + await text(p, '#goalsBar, .goals, #goals')), 'and nothing on the page says otherwise');
    if (OUT) await p.screenshot({ path: path.join(OUT, 'photo-saved.png') });
    const other = await phone(b, h);
    ok(/15 shots/.test(await text(other, '.session-card')), 'another phone shows it', await text(other, '.session-card'));
    await other.close();
    await p.click('[data-action="close-session"]');
    await pick(p, two);
    await answer(p);
    ok(/already has every one of these shots/.test(await text(p, '.pic-save')) && await p.locator('[data-action="pic-save"]').count() === 0, 'the same photos again: nothing to add', await text(p, '.pic-save'));
    await p.close();
  },
  async 'two phones at once'(b) {
    const h = hub(), p = await phone(b, h);
    await pick(p, PHOTOS);
    ok(await p.inputValue('#picDate') === '' && /Pick the day|Check/.test(await text(p, '.pic-save button')), 'photos with no date: he’s asked for the day');
    await p.fill('#picDate', DAY); await p.dispatchEvent('#picDate', 'change');
    await answer(p);
    h.conflicts = 1;
    h.meanwhile = (f) => { f.personal_goals.push({ id: 'goal-2026-12-20-9', text: 'From another phone', source: 'me', added: DAY, done: false }); };
    await p.click('[data-action="pic-save"]');
    ok(await until(() => h.puts.length === 1), 'another phone saved first: it tries again', h.puts);
    ok((h.session('gus') || { shots: [] }).shots.length === 15 && h.file('gus').personal_goals.some((g) => g.text === 'From another phone'), 'and both changes are in his account');
    await p.close();
  },
  async 'no signal, then some'(b) {
    const h = hub(), p = await phone(b, h);
    await pick(p, [PHOTOS[0]]);
    await p.fill('#picDate', DAY); await p.dispatchEvent('#picDate', 'change');
    await p.click('.pic-ask [data-action="pic-fix"]');
    ok(await p.locator('.pic-ask .pic-tiles.edit input').count() === 9, 'a shot that looks odd can be put right there', await p.locator('.pic-ask .pic-tiles.edit input').count());
    await answer(p);
    h.down = true;
    await p.click('[data-action="pic-save"]');
    ok(await until(async () => /^Not in your account yet\./.test(await text(p, '#seSync'))), 'no signal: it’s on this phone, and says it isn’t in his account yet', await text(p, '#seSync'));
    ok(/9 shots/.test(await text(p, '#view-sessions')) && !h.puts.length, 'the shots are there to look at meanwhile');
    h.down = false;
    await p.click('[data-action="session-sync"]');
    ok(await until(() => h.puts.length === 1) && (h.session('gus') || { shots: [] }).shots.length === 9, '“Try again” saves them', h.puts);
    // the other photo, later: only its new shots go into the same session
    await p.click('[data-action="close-session"]');
    await pick(p, [PHOTOS[1]]);
    await p.fill('#picDate', DAY); await p.dispatchEvent('#picDate', 'change');
    ok(/Add 6 shots/.test(await text(p, '[data-action="pic-save"]')) && /You have a session that day already/.test(await text(p, '#view-sessions')), 'another photo of the day adds only the shots it doesn’t have', await text(p, '.pic-save'));
    await p.click('[data-action="pic-save"]');
    ok(await until(() => h.puts.length === 2), 'saved as well', h.puts);
    const s = h.session('gus') || { shots: [] };
    ok(JSON.stringify(s.shots.map(line)) === JSON.stringify(SHOTS) && new Set(s.shots.map((x) => x.id)).size === 15, 'one session, in time order, each shot once', s.shots.map(line));
    await p.close();
  },
  async 'a phone that’s been signed out'(b) {
    const h = hub(), p = await phone(b, h);
    await signedOut(p); await p.waitForSelector('.session-card');
    await pick(p, PHOTOS);
    await p.fill('#picDate', DAY); await p.dispatchEvent('#picDate', 'change');
    await answer(p);
    ok(/You’ve been signed out, so they’re kept on this phone until you sign in again/.test(await text(p, '.pic-save')), 'it says so first', await text(p, '.pic-save'));
    await p.click('[data-action="pic-save"]');
    ok(/it’s saved on this phone only\. Sign in again$/.test(await text(p, '#seSync')) && !h.puts.length, 'and after', await text(p, '#seSync'));
    await p.reload(); await p.waitForSelector('.session-card');
    ok(/15 shots/.test(await text(p, '.session-card')), 'it’s still there after a reload');
    await signIn(p, 'gus');
    ok(await until(() => h.puts.length === 1) && (h.session('gus') || { shots: [] }).shots.length === 15, 'signed in again, it goes up by itself', h.puts);
    await p.close();
  },
  async 'someone else’s photos'(b) {
    const h = hub({ share: 'change' }), p = await phone(b, h, { player: 'leo' });
    await pick(p, PHOTOS);
    await answer(p);
    ok(await p.locator('[data-action="pic-who"]').count() === 0, 'whoever’s signed in, the photos are his: it doesn’t ask');
    await p.fill('#picDate', DAY); await p.dispatchEvent('#picDate', 'change');
    await p.click('[data-action="pic-save"]');
    ok(await until(() => h.puts.length === 1) && h.puts[0].id === 'leo' && !h.session('gus') && !!h.session('leo'), 'and they’re saved as Leo’s', h.puts);
    await p.close();
    // the same photos on Gus's page, and Leo shares his with him: it notices whose they were
    const q = await phone(b, h);
    await pick(q, PHOTOS);
    ok(await until(async () => /Leo’s Dec 20 session already has 1[45] of these 15 shots/.test(await text(q, '#view-sessions'))), 'the same photos added on Gus’s page: it says Leo has them', (await text(q, '#view-sessions')).slice(0, 400));
    await q.close();
    // and on Nate's page, which he's let Gus change: they go in Nate's account, and nobody else's
    const s = await phone(b, h), had = h.puts.length;
    await s.click('#players [data-action="player"][data-id="u-nate"]');
    await pick(s, PHOTOS);
    await answer(s);
    await s.fill('#picDate', DAY); await s.dispatchEvent('#picDate', 'change');
    await s.click('[data-action="pic-save"]');
    ok(await until(() => h.puts.length === had + 1) && h.puts[had].id === 'nate' && h.session('nate').shots.length === 15 && !h.session('gus'), 'added on a page somebody’s let him change, they go on that one', h.puts);
    await s.close();
  },
  // A range plan that fits the made-up photos, hit a step at a time by a pretend clock; then the photos.
  async 'a range plan, then its photos'(b) {
    const step = (kind, club, balls, more) => Object.assign({ kind, club, balls }, more), wedge = (balls, swing) => step('wedge', 'SW', balls, { partial: true, swing });
    const steps = [step('full', '5hy', 4), step('drill', '7i', 3, { drill: 'hands:0', partial: true }), step('target', '7i', 3, { target_yds: 145 }), wedge(2, '7:30'), wedge(1, '9:00'), wedge(2, '10:30')];
    steps[0].from = '11:53:30';
    const h = hub(), p = await phone(b, h, { at: `${DAY}T11:53:40`, trip: { now: { id: `plan-${DAY}-115330`, date: DAY, steps, at: 0, tapped: +new Date(`${DAY}T11:53:30`) } } });
    await p.goto(`${BASE}?player=gus`); // no tab in the address
    await p.waitForSelector('#plTitle');
    ok(/Step 1 of 6/.test(await text(p, '.pl-top')) && /Full swings/.test(await text(p, '#plTitle')), 'in the middle of a plan, the site opens on it', await text(p, '#view-tips'));
    // Done after the last ball of each step, on the times the made-up shots were hit
    const taps = ['11:55:50', '12:00:20', '12:02:50', '12:04:40', '12:06:10', '12:09:50'];
    let put = 0;
    for (let i = 0; i < taps.length; i++) {
      await p.clock.setSystemTime(new Date(`${DAY}T${taps[i]}`));
      if (i === 2 && OUT) await p.screenshot({ path: path.join(OUT, 'plan-target.png'), fullPage: true });
      await p.click('[data-action="pl-next"]');
      if (i < 5) ok(new RegExp(`Step ${i + 2} of 6`).test(await text(p, '.pl-top')), `Done moves on to step ${i + 2}`, await text(p, '.pl-top'));
      if (i === 0) { await p.click('[data-action="pl-next"]'); ok(/Step 2 of 6/.test(await text(p, '.pl-top')), 'a second tap at once changes nothing'); }
    }
    ok(/Plan finished/.test(await text(p, '#plTitle')), 'the last one finishes it', await text(p, '#view-tips'));
    ok(await until(() => h.puts.length === 1) && h.puts[0].id === 'gus', 'its times are saved to his account', h.puts);
    put = h.puts.length;
    const got = (h.file('gus').range_plans || [])[0] || { steps: [] };
    ok(got.steps.map((s) => s.to).join() === taps.join() && got.steps.map((s) => s.from).join() === ['11:53:30'].concat(taps.slice(0, 5)).join(), 'each step’s times are the taps', got);
    ok(await until(async () => await text(p, '#plSync') === '✓ Its times are saved in your account.'), 'and the page says so', await text(p, '#plSync'));
    if (OUT) await p.screenshot({ path: path.join(OUT, 'plan-done.png'), fullPage: true });
    await p.click('[data-action="pl-close"]');
    ok(/Add your shots from Dec 20/.test(await text(p, '#view-tips .pl-row')), 'Practice asks for its photos', await text(p, '#view-tips .pl-row'));
    // another phone adds the photos: the plan comes from his account
    const q = await phone(b, h);
    await pick(q, PHOTOS);
    await q.fill('#picDate', DAY); await q.dispatchEvent('#picDate', 'change');
    await answer(q);
    ok(await q.locator('#picUse').isChecked() && /4full swings3warm-up and half swings, kept out of the full-swing numbers5wedge swings, for the wedge matrix3combine balls/.test(await text(q, '#picPlan')), 'the photos’ review says what the plan makes of them', await text(q, '#picPlan'));
    await q.click('[data-action="pic-all"]');
    ok(await q.locator('.pic-mark').count() === 11 && /9:00 swing/.test(await text(q, '.pic-row:nth-of-type(3)')), 'and each ball says what it was', await q.locator('.pic-mark').allTextContents());
    if (OUT) await q.screenshot({ path: path.join(OUT, 'plan-photos.png'), fullPage: true });
    // one ball put right by hand: the last 7:30 swing was a full one
    await q.click('.pic-row:nth-of-type(4) .pic-rowbtn');
    ok(await q.locator('.pic-ball select').inputValue() === '' && /7:30 swing, from the plan/.test(await text(q, '.pic-ball option')), 'what a ball was can be changed', await text(q, '.pic-ball'));
    if (OUT) await q.screenshot({ path: path.join(OUT, 'plan-ball.png'), fullPage: true });
    await q.selectOption('.pic-ball select', 'full');
    await q.click('.pic-row [data-action="pic-done"]');
    ok(/5full swings/.test(await text(q, '#picPlan')), 'and the counts follow', await text(q, '#picPlan'));
    await q.click('[data-action="pic-save"]');
    ok(await until(() => h.puts.length === put + 1), 'saved', h.puts);
    const s = h.session('gus') || { shots: [] };
    ok(JSON.stringify(s.shots.map(line)) === JSON.stringify(SHOTS), 'every number as the photos show it');
    const marks = s.shots.map((x) => (x.swing ? x.swing : x.target_yds ? 't' + x.target_yds : x.partial ? 'half' : '-') + (x.swing && !x.partial ? '!' : ''));
    ok(marks.join(' ') === '- - - - half half half t145 t145 t145 7:30 - 9:00 10:30 10:30', 'and every ball’s mark is its step’s', marks);
    ok((s.notes || []).some((n) => /range plan/.test(n)), 'with where they come from in the notes', s.notes);
    // Practice now has the wedge swings and the combine, on their rows and inside them
    await q.click('nav.tabs [data-tab="tips"]');
    const rows = [await text(q, '#fold-wedges .fold-say'), await text(q, '#fold-combine .fold-say')];
    for (const id of ['wedges', 'combine']) await q.click(`#fold-${id}>summary`);
    ok(/^3 of \d+ half swings filled in$/.test(rows[0]) && await q.locator('#fold-wedges .wm-cell:not(.full)').count() >= 3 && /of 100/.test(rows[1]) && /of 100/.test(await text(q, '#combineCard')), 'the wedge matrix and the combine fill in by themselves', rows);
    await q.close();
    await p.close();
  },
  async 'photos with no list, and fixing by hand'(b) {
    const h = hub(), p = await phone(b, h), icon = path.join(ROOT, 'icons', fs.readdirSync(path.join(ROOT, 'icons')).find((f) => /\.png$/.test(f))), none = { name: 'icon.png', mimeType: 'image/png', buffer: fs.readFileSync(icon) };
    // neither has Toptracer's whole list in it, so they're read as any launch monitor's screen (list-check.js has the rest of that)
    await pick(p, [none, await jpeg(p, PHOTOS[0], '2026:12:20 12:12:40', 0.82)]);
    const other = (await text(p, '#view-sessions')).replace(/\s+/g, ' ');
    ok(/No shots found in photo 1\./.test(other), 'a photo of something else: it says there’s no list in it', other);
    ok(/The list goes on past the right side of photo 2\. If you want those numbers too, take it again with the whole list in it\./.test(other) && /\d shots read/.test(other), 'a photo taken too close: it reads what’s there, and says what’s missing', other);
    if (OUT) await p.screenshot({ path: path.join(OUT, 'photo-none.png'), fullPage: true });
    await p.click('[data-action="fil-close"]');
    await pick(p, [await jpeg(p, PHOTOS[0], '2026:12:20 12:12:40'), await jpeg(p, PHOTOS[1], '2026:12:21 12:13:02'), none]);
    ok(/No All shots list found in photo 3\. If it’s of another launch monitor’s screen, add it by itself, once these are in\./.test(await text(p, '#view-sessions')), 'beside photos of the list, it says which one hasn’t it', await text(p, '#view-sessions'));
    ok(/from 2 days/.test(await text(p, '#view-sessions')) && await p.inputValue('#picDate') === '', 'photos of two days: one day at a time');
    await p.click('[data-action="pic-drop"][data-n="3"]');
    ok(await p.locator('.pic-photo').count() === 2, 'a photo can be taken out', await p.locator('.pic-photo').count());
    await answer(p);
    await p.click('[data-action="pic-all"]');
    await p.click('.pic-row:nth-of-type(4) .pic-rowbtn');
    await p.fill('.pic-row .pic-tiles.edit input[data-col="2"]', '71'); await p.dispatchEvent('.pic-row .pic-tiles.edit input[data-col="2"]', 'change');
    await p.click('.pic-row [data-action="pic-done"]');
    ok(/71 carry/.test(await text(p, '.pic-row:nth-of-type(4)')), 'any number can be put right by hand', await text(p, '.pic-row:nth-of-type(4)'));
    await p.click('[data-action="pic-club"][data-club="SW"]');
    await p.selectOption('#picReclub', 'GW');
    ok(await p.locator('[data-action="pic-club"][data-club="GW"]').count() === 1 && await p.locator('[data-action="pic-club"][data-club="SW"]').count() === 0, 'a club read or labelled wrong is changed for all its shots at once');
    await p.click('[data-action="pic-close"]');
    ok(await p.locator('.session-card').count() > 0 && !h.puts.length, 'leaving without adding saves nothing');
    await p.close();
  }
};

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, names = Object.keys(CHECKS).filter((n) => !only || n.includes(only)), queue = names.slice();
  // three phones at a time: enough to finish quickly without slowing each other into time-outs
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
