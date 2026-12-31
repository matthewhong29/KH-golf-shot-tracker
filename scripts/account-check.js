#!/usr/bin/env node
// Checks signing in (README, "Accounts") end to end in a browser, with a pretend Firebase (tests/cloud.js)
// and a pretend GitHub (hub.js): someone new from the sign-in page to his first session, his clubs and his
// courses; the sign-in page on a computer, from a small laptop to a big monitor; the same person on two phones, and
// two people on one; a forgotten password and a changed one; the email that confirms an address, the link that stops
// the weekly one, and how that one looks (its words and its sending are tests/weekly.test.js's); no signal; the
// family's phones, with the key and without; one of the family with a sign-in of his own; an account deleted; the
// site's own settings, and with accounts switched off; and that nothing goes anywhere but Google's three addresses and
// GitHub, with no password kept. Then every page as someone new has it, at three sizes, against ui-check.js's rules.
// Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/account-check.js [dir for screenshots]
//        (PORT=8871 to choose the port, ONLY=part of a check's name for just those)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const ACC = require('../js/account.js'), SETUP = require('../js/setup.js');
const { cloud } = require('../tests/cloud.js'), { audit } = require('./ui-check.js'), { hub, until, firebase, FILES, GOOGLE, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3';
const FONTS = /fonts\.(googleapis|gstatic)\.com|ytimg/;
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 600)}`}`); } }

// A phone (or a computer) with its own storage. g: the pretend Google (none: accounts are off), which takes the site's real settings
// too (own: the page as it's put up). store: what's on it already. many: made-up courses beside the real ones, for a long list. still:
// nothing fades in. said: what its confirm boxes asked (all answered OK); hosts: everywhere it asked for anything; google: what it
// asked Google's accounts.
async function phone(browser, g, h, { width = 390, height = 844, go = '', store = {}, many = 0, still = false, own = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, reducedMotion: still ? 'reduce' : 'no-preference' });
  const p = await ctx.newPage(), errors = [], said = [], hosts = new Set(), google = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  ctx.on('request', (r) => { if (/^https?:/.test(r.url())) hosts.add(new URL(r.url()).hostname); if (GOOGLE.test(r.url())) google.push(r.url()); });
  await ctx.route(FONTS, (r) => r.abort());
  await ctx.route(/api\.github\.com/, h.route);
  await ctx.route(new RegExp(`localhost:${PORT}/data/\\w+_golf_data\\.json`), h.site);
  await firebase(ctx, g, p);
  if (g && !own) await ctx.addInitScript((c) => { window.GOLF_ACCOUNTS = c; }, CONFIG);
  if (!g) await ctx.route(/\/js\/account\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, 'js/account.js'), 'utf8').replace(/var CONFIG = .*/, 'var CONFIG = null;') }));
  await ctx.addInitScript((s) => { if (!localStorage.getItem('check.filled')) { localStorage.setItem('check.filled', '1'); Object.keys(s).forEach((k) => localStorage.setItem(k, s[k])); } }, store);
  if (many) await ctx.addInitScript(moreCourses, many);
  await p.goto(BASE + go);
  await p.waitForFunction(() => document.querySelector('main') && document.body.innerText.length > 40);
  return Object.assign(p, { errors, said, hosts, google, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
// (runs in the page) Copies of Sharp Park's card under made-up names, put in the course list as it loads.
function moreCourses(n) {
  const names = ['Oak Hollow', 'Redwood Flats', 'Bay Meadow', 'Quail Ridge', 'Heron Point', 'Mission Creek', 'Vineyard Hills', 'Canyon View', 'Marsh Landing'], areas = ['East Bay', 'East Bay', 'South Bay'];
  let kept;
  Object.defineProperty(window, 'GolfCourses', { configurable: true, get: () => kept, set: (v) => {
    for (let i = 0; i < n; i++) v.list.push(Object.assign({}, v.get('sharp-park'), { id: 'made-' + i, name: names[i % names.length], place: ['Oakmoor', 'Bayfield', 'Westmere'][i % 3] + ', California', area: areas[i % 3] }));
    kept = v;
  } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const shown = (p, q) => p.locator(q).first().isVisible().catch(() => false);
const pressed = (p, q) => p.locator(q).first().getAttribute('aria-pressed');
const tab = (p, id) => p.click(`nav.tabs [data-tab="${id}"]`);
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `account-${name}.png`), fullPage: true }); };
// Everything this browser's keeping, in one string (the check's own mark aside).
const kept = (p) => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'check.filled')) + JSON.stringify(Object.entries(sessionStorage)));

// The sign-in page: making an account, and signing in to one.
const RAY = { name: 'Uncle Ray', email: 'ray@example.com', password: 'fairway-nine' }, SUE = { name: 'Sue', email: 'sue@example.com', password: 'birdie-putts' };
async function join(p, who, more = {}) {
  await p.fill('#acName', who.name); await p.fill('#acEmail', who.email); await p.fill('#acPass', who.password);
  if (more.whose) await p.click(A('ac-whose', { v: more.whose }));
  if (more.weekly) await p.check('input[name="weekly"]');
  await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
  await p.waitForSelector('#acBtn.in');
}
async function enter(p, who) {
  await p.click(A('ac-view', { v: 'in' }));
  await p.fill('#acEmail', who.email); await p.fill('#acPass', who.password);
  await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
  await p.waitForSelector('#acBtn.in');
}
async function leave(p) { await p.click('#acBtn'); await Promise.all([p.waitForEvent('load'), p.click(A('ac-out'))]); await until(async () => await shown(p, '.door-card') || await shown(p, '#view-home')); }
// Rounds, with Your courses open (a part he's opened stays open for the visit).
async function courses(p) { await tab(p, 'rounds'); if (!(await shown(p, '#fold-courses .crs'))) await p.click('#fold-courses > summary'); }
// What's in somebody's account, read as another phone would: signed in with his own email and password.
async function file(g, who) {
  let box = null;
  const a = ACC.make({ config: CONFIG, fetch: g.fetch, keep: { get: () => box, set: (v) => { box = v; } } });
  await a.signIn(who.email, who.password);
  const f = await a.getFile();
  return f.text ? JSON.parse(f.text) : null;
}
const has = (g, who, test) => until(async () => { const f = await file(g, who).catch(() => null); return !!f && !!test(f); }, 7000);
// A few shots typed into a session of his own on Sessions, as he'd paste them from a screen.
const ROWS = ['12:52 PM 7i 128 134 98 19 60 42 6 ▶ 9 ▶', '12:53 PM 7i 131 137 99 18 62 42 4 ▶ 3 ▶', '12:54 PM 7i 126 133 97 20 61 43 ◀ 5 ◀ 8', '12:55 PM 7i 130 136 99 19 63 43 2 ▶ 5 ▶', '12:56 PM 7i 127 133 98 19 60 42 ◀ 3 ◀ 6', '12:57 PM 7i 129 135 98 18 60 41 5 ▶ 11 ▶'];
async function typeShots(p, date) {
  await p.click(A('new-session'));
  await p.fill('#nsDate', date);
  await p.click(A('create-session'));
  await p.click(A('add-mode', { mode: 'paste' }));
  await p.fill('#pasteText', ROWS.join('\n'));
  await p.click(A('imp-add'));
}

const CHECKS = {
  async 'someone new, from the sign-in page to his first session'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    ok(await shown(p, '.door-card') && !(await shown(p, 'nav.tabs')) && !(await shown(p, '#players')) && (await all(p, 'main > section:not([hidden]) h2')).join() === 'Make your account', 'the sign-in page and nothing else', await all(p, 'main > section:not([hidden]) h2'));
    ok(!g.asked.length && !h.reads.length && !p.hosts.has('api.github.com'), 'and nothing’s asked of anybody yet', [g.asked, [...p.hosts]]);
    ok(!/Dad|M2|M3/.test(await p.evaluate(() => document.body.innerText)), 'with nothing on it about the family');
    // what's missing or won't do is said in words, by the box it's about
    const says = async (want, focus) => ok((await text(p, '#acSay')).indexOf(want) >= 0 && await p.evaluate(() => document.activeElement.id) === focus, `asks for it: ${want}`, [await text(p, '#acSay'), await p.evaluate(() => document.activeElement.id)]);
    await p.click('#acGo'); await says('name', 'acName');
    await p.fill('#acName', RAY.name); await p.fill('#acEmail', 'ray@example'); await p.fill('#acPass', RAY.password); await p.click('#acGo'); await says('email', 'acEmail');
    await p.fill('#acEmail', RAY.email); await p.fill('#acPass', 'short'); await p.click('#acGo'); await says(String(ACC.SHORTEST), 'acPass');
    ok(!g.asked.length, 'before Google hears of it', g.asked);
    await p.click(A('ac-show')); ok(await p.locator('#acPass').getAttribute('type') === 'text', 'he can look at what he typed'); await p.click(A('ac-show'));
    await picture(p, 'door');
    await p.fill('#acPass', RAY.password); await p.check('input[name="weekly"]');
    await Promise.all([p.waitForEvent('load'), p.press('#acPass', 'Enter')]);
    ok(await shown(p, '#view-home') && await text(p, '#toast') === 'You’re in, Uncle Ray. We’ve emailed you a link to confirm your address. Look in spam too.' && !(await shown(p, '#players')) && await shown(p, 'nav.tabs'), 'in, on Home, with no players to pick from', await text(p, '#toast'));
    const u = g.byEmail(RAY.email), me = u && await g.person(u.uid);
    ok(me && me.name === 'Uncle Ray' && me.email === RAY.email && me.weekly === true && me.sure === false && !me.family && g.mail.length === 1 && g.mail[0].type === 'VERIFY_EMAIL', 'his record: his name, his email and a yes to emails, and the email to confirm it is on its way', [me, g.mail]);
    ok(!(await kept(p)).includes(RAY.password), 'his password isn’t kept on the phone');

    // "Get set up": three things, each ticked as it's done
    const ticks = async () => (await p.locator('.hm-step').evaluateAll((l) => l.map((x) => +x.classList.contains('done')))).join('');
    ok((await all(p, '.hm-step .set-title')).join() === 'Your clubs,Your courses,Your first range session' && await ticks() === '000', 'three things to do', [await all(p, '.hm-step'), await ticks()]);
    await picture(p, 'home');
    await p.click(A('hm-setup', { id: 'clubs' }));
    await p.click(A('bag-hand', { v: 'L' }));
    await p.click(A('bag-club', { v: '5hy' })); await p.click(A('bag-club', { v: '4hy' }));
    await p.fill('[data-input="bag-carry"][data-club="7i"]', '150');
    ok(await p.locator('[data-input="bag-carry"][data-club="9i"]').getAttribute('placeholder') === String(SETUP.guess(['9i'], { '7i': 150 })['9i']) && await p.locator('[data-input="bag-carry"][data-club="5hy"]').count() === 0, 'one distance typed, and the others guessed from it', await p.locator('[data-input="bag-carry"]').evaluateAll((l) => l.map((x) => x.dataset.club + ' ' + x.placeholder)));
    await picture(p, 'clubs');
    await p.click(A('bag-save'));
    ok(await shown(p, '#view-home') && await ticks() === '100', 'saved, back on Home, and ticked', await ticks());
    await p.click(A('hm-setup', { id: 'courses' }));
    ok(await shown(p, '#fold-courses .crs-list') && await p.locator('#crsQ-mine').count() === 0, 'to the courses, with no search box for a list this short');
    await p.click(A('crs-star', { id: 'crystal-springs' })); await p.click(A('crs-star', { id: 'sharp-park' }));
    ok(await pressed(p, A('crs-star', { id: 'sharp-park' })) === 'true' && await p.locator('.crs-row[aria-pressed="true"]').count() === 2, 'two starred');
    ok(await has(g, RAY, (f) => (f.my_courses || []).join() === 'crystal-springs,sharp-park' && f.equipment && f.equipment.hand === 'L' && f.equipment.bag['4hy'] && !f.equipment.bag['5hy'] && f.yardage_chart.typed && f.yardage_chart.clubs['7i'].carry_yds === 150 && !f.yardage_chart.clubs['7i'].guess && f.yardage_chart.clubs['9i'].guess), 'all of it in his account a few seconds later', await file(g, RAY));
    await tab(p, 'home');
    ok(await ticks() === '110', 'two done', await ticks());
    await p.click(A('hm-setup', { id: 'session' }));
    await typeShots(p, '2026-12-20');
    ok(await has(g, RAY, (f) => f.sessions.length === 1 && f.sessions[0].shots.length === 6 && f.sessions[0].date === '2026-12-20'), 'his first session’s in his account too', (await file(g, RAY)).sessions);
    await tab(p, 'home');
    ok(!(await shown(p, '.hm-setup')) && /6 shots/.test(await text(p, '#view-home')), 'and Home is about it now', (await text(p, '#view-home')).slice(0, 300));
    await p.click(A('goals-edit')); await p.fill('#goalText', 'Break 100'); await p.click(A('goal-add'));
    ok(await has(g, RAY, (f) => (f.personal_goals || []).map((x) => x.text).join() === 'Break 100'), 'and his goal');

    // what he plays with before the range has every club, and his courses first
    await tab(p, 'game');
    ok(/^Crystal Springs/.test(await text(p, '.gm-setup')) && (await all(p, '#crsChips-game .chip')).join() === 'Crystal Springs,Sharp Park' && await pressed(p, A('gm-set', { k: 'mode', v: 'swing' })) !== null, 'the Game opens on his own course, with a swing to play it with', [await all(p, '#crsChips-game .chip'), (await text(p, '.gm-setup')).slice(0, 80)]);
    ok(!(await p.locator('#view-game input[data-change="gm-hand"], #view-game [data-k="hand"]').count()), 'without asking which way round he plays');
    ok((await all(p, '#tgBox .chip')).join() === 'Uncle Ray,+ Someone else' && await text(p, '#tgGo') === 'Tee off' && !/Dad|M2|M3/.test(await text(p, '#tgBox')), 'it’s just him to start with, one tap from teeing off', [await text(p, '#tgBox'), await text(p, '#tgGo')]);
    await p.click(A('fr-add'));
    ok(await shown(p, '#tgBox [data-action="fr-make"]'), 'and with a link to make behind Someone else, as there’s nobody to pick yet', await text(p, '#tgBox'));
    await tab(p, 'rounds'); await p.click(A('bk-new'));
    ok((await all(p, '#crsChips-book .chip')).join() === 'Crystal Springs,Sharp Park,Another course', 'and so does a real round', await all(p, '#crsChips-book .chip'));

    // out: nothing of his stays on the phone. Back in: it's all there.
    await p.click(A('bk-cancel'));
    await leave(p);
    ok(await shown(p, '.door-card') && p.said.slice(-1)[0] === 'Sign out? Your shots and rounds stay in your account.' && await text(p, '.door-h') === 'Welcome back', 'signed out, to the sign-in page', [p.said, await text(p, '.door-h')]);
    const left = await kept(p);
    ok(!/Ray|example\.com|fairway|crystal-springs|Break 100/.test(left), 'with nothing of his left behind', left.slice(0, 400));
    await p.fill('#acEmail', RAY.email); await p.fill('#acPass', 'not-the-one'); await p.click('#acGo');
    ok(await until(() => shown(p, '#acSay')) && /password/.test(await text(p, '#acSay')) && await p.locator('#acEmail').inputValue() === RAY.email, 'the wrong password is said to be, and his email stays typed', await text(p, '#acSay'));
    await enter(p, RAY);
    await until(async () => /6 shots/.test(await text(p, '#view-home')));
    ok(await text(p, '#toast') === 'Welcome back, Uncle Ray' && /6 shots/.test(await text(p, '#view-home')) && /Break 100/.test(await text(p, '#goalsBar')) && !(await shown(p, '.hm-setup')), 'back in, with everything', [await text(p, '#toast'), (await text(p, '#view-home')).slice(0, 200)]);
    ok(!h.puts.length && !p.hosts.has('api.github.com') && [...p.hosts].every((x) => /^(localhost|(identitytoolkit|securetoken|firestore)\.googleapis\.com|fonts\.(googleapis|gstatic)\.com)$/.test(x)), 'and nothing of his went anywhere but to Google', [...p.hosts]);
    await p.close();
  },
  async 'the sign-in page on a computer'(b) {
    // (a small laptop's window, two usual ones on Windows, a full-HD monitor's and a big one's: from 1600px wide the other pages leave
    // room for the goals beside them, and the sign-in page has none)
    const look = (p) => p.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), n = Math.round, c = r('.door-card'), a = r('.door-about'); return { go: n(r('#acGo').bottom), card: [n(c.left), n(c.top), n(c.width)], about: [n(a.left), n(a.top), n(a.width)], logo: n(r('.brand').left), wide: document.documentElement.scrollWidth - innerWidth, down: scrollY }; });
    const right = (m, tall) => m.go <= tall && !m.down && m.wide <= 0 && m.card[2] === 440 && m.about[2] >= 380 && m.card[0] >= m.about[0] + m.about[2] && m.card[1] === m.about[1] && m.about[0] === m.logo;
    for (const [width, height] of [[1024, 700], [1366, 650], [1536, 730], [1920, 950], [2560, 1300]]) {
      const p = await phone(b, cloud(), hub(), { width, height });
      await p.evaluate(() => document.fonts.ready);
      const fresh = await look(p);
      await picture(p, `door-${width}`);
      await p.click(A('ac-view', { v: 'in' }));
      const back = await look(p);
      ok(right(fresh, height) && right(back, height), `at ${width} by ${height}: what the site does beside the form, with its button in the window`, [fresh, back]);
      await p.close();
    }
    // one of the family's, which asks whose page is his too
    const f = await phone(b, cloud(), hub(), { width: 1920, height: 950, store: { [LS + '.dad.local']: JSON.stringify({ sessions: [] }) } });
    await f.evaluate(() => document.fonts.ready);
    ok((await all(f, A('ac-whose'))).length === 4 && right(await look(f), 950), 'the family’s, which is longer, fits a full-HD monitor too', await look(f));
    await f.close();
    // by the keyboard alone: an account made; then every page across its column; then a forgotten password
    const g = cloud(), p = await phone(b, g, hub(), { width: 1920, height: 950 });
    const key = async (...keys) => { for (const x of keys) await p.keyboard.press(x); };
    await p.focus('#acName'); await p.keyboard.type(RAY.name); await key('Tab'); await p.keyboard.type(RAY.email); await key('Tab'); await p.keyboard.type(RAY.password);
    await Promise.all([p.waitForEvent('load'), key('Enter')]);
    await p.waitForSelector('#acBtn.in');
    ok(await shown(p, '#view-home') && !!g.byEmail(RAY.email), 'an account made without touching the mouse');
    for (const t of ['home', 'stats', 'progress', 'sessions', 'tips', 'rounds', 'game', 'account']) {
      await p.evaluate((x) => { window.location.hash = x === 'stats' ? 'numbers' : x; }, t);
      if (t === 'account') await p.click('#acBtn');
      await p.waitForTimeout(150);
      const thin = await p.evaluate(() => { const on = [...document.querySelectorAll('main > *')].filter((x) => x.getClientRects().length && !x.matches('.goals-bar')), r = on.map((x) => x.getBoundingClientRect()), l = Math.min(...r.map((x) => x.left)), e = Math.max(...r.map((x) => x.right)); return on.filter((x, i) => r[i].left > l + 1 || r[i].right < e - 1).map((x) => x.id || x.className); });
      ok(!thin.length, `${t} on a full-HD monitor: everything on it as wide as the page`, thin);
    }
    await leave(p);
    await p.click(A('ac-view', { v: 'forgot' }));
    await p.focus('#acEmail'); await p.keyboard.type(RAY.email); await key('Enter');
    ok(await until(async () => await text(p, '.door-h') === 'Check your email') && await p.evaluate(() => [document.activeElement.className, getComputedStyle(document.activeElement).outlineStyle].join()) === 'door-h,none' && (await text(p, '.door-card')).includes(`noreply@${CONFIG.projectId}.firebaseapp.com`), 'a forgotten password: where to look for the email, with no ring round the page', [await text(p, '.door-card'), await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80))]);
    await p.close();
  },
  async 'one person, two phones'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    await join(p, RAY);
    const q = await phone(b, g, h, { width: 1280, height: 860 });
    await enter(q, RAY);
    // each changes something at the same time: both are kept
    await courses(p); await p.click(A('crs-star', { id: 'lincoln-park' }));
    await q.click(A('goals-edit')); await q.fill('#goalText', 'Keep my head still'); await q.click(A('goal-add'));
    ok(await has(g, RAY, (f) => (f.my_courses || []).join() === 'lincoln-park' && (f.personal_goals || []).length === 1), 'a course from one phone and a goal from the other, both in his account', await file(g, RAY));
    // (a phone looks for news when it comes back on screen; opening it again is the same look)
    await p.reload(); await q.reload();
    await tab(p, 'home');
    ok(await until(async () => /Keep my head still/.test(await text(p, '#goalsBar'))), 'the goal’s on the phone', await text(p, '#goalsBar'));
    await tab(q, 'rounds');
    ok(await until(async () => /Lincoln Park/.test(await text(q, '#fold-courses summary'))), 'and the course is on the computer', await text(q, '#fold-courses summary'));
    // his name, changed on one, is his name on the other
    await p.click('#acBtn'); await p.fill('#acMyName', 'Ray'); await p.press('#acMyName', 'Tab');
    ok(await has(g, RAY, (f) => f.player && f.player.name === 'Ray'), 'a new name goes up');
    await q.reload();
    ok(await until(async () => /Ray$/.test(await text(q, '#acBtn')) && !/Uncle/.test(await text(q, '#acBtn'))), 'and shows on the other', await text(q, '#acBtn'));
    await p.close(); await q.close();
  },
  async 'two people on one phone'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    await join(p, RAY);
    await courses(p); await p.click(A('crs-star', { id: 'poplar-creek' }));
    await has(g, RAY, (f) => (f.my_courses || []).length === 1);
    await leave(p);
    await p.click(A('ac-view', { v: 'new' }));
    await join(p, SUE);
    await tab(p, 'rounds');
    ok(await text(p, '#fold-courses .fold-say') === 'Pick the ones you play' && !/Ray|Poplar/.test(await kept(p)), 'the second has a page of her own, with nothing of the first’s', await text(p, '#fold-courses summary'));
    // the same email can't be used twice
    await leave(p);
    await p.click(A('ac-view', { v: 'new' }));
    await p.fill('#acName', 'Someone'); await p.fill('#acEmail', RAY.email); await p.fill('#acPass', 'another-one'); await p.click('#acGo');
    ok(await until(() => shown(p, '#acSay')) && /already/.test(await text(p, '#acSay')), 'and an email with an account says so', await text(p, '#acSay'));
    await enter(p, RAY);
    await tab(p, 'rounds');
    ok(await until(async () => await text(p, '#fold-courses .fold-say') === 'Poplar Creek'), 'the first gets his own back', await text(p, '#fold-courses summary'));
    await p.close();
  },
  async 'a forgotten password, a changed one, and an email confirmed'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    await join(p, RAY);
    const q = await phone(b, g, h);
    await q.click(A('ac-view', { v: 'in' })); await q.click(A('ac-view', { v: 'forgot' }));
    await q.fill('#acEmail', RAY.email); await q.click('#acGo');
    ok(await until(async () => await text(q, '.door-h') === 'Check your email') && g.mail.slice(-1)[0].type === 'PASSWORD_RESET', 'a link to set a new one goes to his email', [await text(q, '.door-h'), g.mail]);
    g.tap(g.mail.slice(-1)[0], 'new-password-1');
    await q.click(A('ac-view', { v: 'in' }));
    const now = { ...RAY, password: 'new-password-1' };
    await enter(q, now);
    ok(await shown(q, '#view-home'), 'and it lets him in');
    // the other phone was signed in with the old one: it asks once, and loses nothing
    await p.reload();
    await courses(p); await p.click(A('crs-star', { id: 'sharp-park' }));
    ok(await until(() => p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); return !s.refresh; }, LS + '.account'), 8000), 'the phone with the old password is signed out', await kept(p).then((t) => t.slice(0, 300)));
    await p.click('#acBtn');
    ok(await text(p, '.door-h') === 'Sign in again' && /Everything you’ve added here is safe/.test(await text(p, '.door-card')), 'and says so', await text(p, '.door-card'));
    await p.fill('#acPass', now.password);
    await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
    ok(await has(g, now, (f) => (f.my_courses || []).join() === 'sharp-park'), 'what he tapped meanwhile goes up once he’s back in', await file(g, now));
    // changing it on the Account page
    await p.click('#acBtn'); await p.click('#fold-ac-pass summary');
    await p.fill('#acOld', 'wrong-one'); await p.fill('#acNew', 'brand-new-one'); await p.click('[data-form="pass"] button[type=submit]');
    ok(await until(() => shown(p, '[data-form="pass"] .ac-say')) && g.byEmail(RAY.email).password === now.password, 'the old one has to be right', await text(p, '[data-form="pass"] .ac-say'));
    await p.fill('#acOld', now.password); await p.click('[data-form="pass"] button[type=submit]');
    ok(await until(() => g.byEmail(RAY.email).password === 'brand-new-one') && await until(async () => await text(p, '#toast') === 'Your password’s changed') && !/brand-new-one|new-password-1/.test(await kept(p)), 'changed, and not kept here', await text(p, '#toast'));
    await p.close(); await q.close();
  },
  async 'an email confirmed, and emails switched on and off'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    await join(p, RAY);
    await p.click('#acBtn');
    const asks = (x) => text(x, '#acMe .ac-sure'), had = async (x) => x.evaluate(() => { const e = document.activeElement; return [e.dataset.action || e.id, getComputedStyle(e).outlineStyle].join(); });
    ok(/^Is that your email\? We sent it a link today\./.test(await asks(p)) && await text(p, '.ac-mailto') === RAY.email, 'the Account page asks for his email to be confirmed', await asks(p));
    ok((await asks(p)).includes(`It comes from noreply@${CONFIG.projectId}.firebaseapp.com.`) && /spam or junk/.test(await asks(p)) && /works without it/.test(await asks(p)), 'and says who it’s from, where to look for it, and that nothing’s waiting for it', await asks(p));
    // asked for again too soon, Google won't send one: it doesn't read as too many tries at his password
    g.mail.length = 0; g.soon = true;
    await p.click(A('ac-confirm'));
    ok(await until(async () => /only just gone out/.test(await text(p, '#toast'))) && !g.mail.length && await p.locator(A('ac-confirm')).isEnabled(), 'asked for again too soon, it says one’s on its way', [await text(p, '#toast'), g.mail]);
    g.soon = false;
    await p.click(A('ac-confirm'));
    ok(await until(() => g.mail.length === 1) && g.mail[0].type === 'VERIFY_EMAIL' && g.mail[0].to === RAY.email, 'the email’s sent again', g.mail);
    ok(await until(async () => /^Sent to ray@example\.com\./.test(await text(p, '#toast'))) && /^ac-confirm,/.test(await had(p)), 'with the button he pressed still picked', [await text(p, '#toast'), await had(p)]);
    // another phone of his hasn't sent one, so it doesn't say that one's been sent
    const q = await phone(b, g, h);
    await enter(q, RAY); await q.click('#acBtn');
    ok(/We’ll send it a link/.test(await asks(q)) && await text(q, A('ac-confirm')) === 'Send me the link', 'another phone offers to send him one', await asks(q));
    await q.click(A('ac-confirm'));
    ok(await until(async () => /We sent it a link today/.test(await asks(q))) && g.mail.length === 2 && await text(q, A('ac-confirm')) === 'Send it again', 'and does', [await asks(q), g.mail]);
    await q.close();
    await p.click(A('ac-sure'));
    ok(await until(async () => /^Not yet/.test(await text(p, '#toast'))), 'not confirmed until he’s tapped the link', await text(p, '#toast'));
    g.tap(g.mail[0]);
    await p.click(A('ac-sure'));
    ok(await until(async () => await text(p, '#toast') === 'Your email’s confirmed') && !(await shown(p, A('ac-confirm'))) && await until(async () => (await g.person(g.byEmail(RAY.email).uid)).sure === true), 'then it is, on his record too', await g.person(g.byEmail(RAY.email).uid));
    ok(await had(p) === 'acMe,none', 'with no ring round the whole card', await had(p));
    // emails, on and off: while they aren't being sent (WEEKLY in js/account.js) it says that they haven't started, and once
    // they are, when they come
    const sends = async (on) => { await p.evaluate((v) => { window.GolfAccount.WEEKLY = v; }, on); await tab(p, 'home'); await p.click('#acBtn'); };
    await sends(false);
    ok(await text(p, '#acMe .ac-mail small') === 'Not started yet. Tick it to be on the list.', 'the box says the emails haven’t started', await text(p, '#acMe .ac-mail small'));
    await p.click('input[data-change="ac-weekly"]');
    ok(await until(async () => (await g.person(g.byEmail(RAY.email).uid)).weekly === true) && await until(async () => await text(p, '#toast') === 'You’ll get it once it starts'), 'ticked, he’s on the list', await text(p, '#toast'));
    await p.click('input[data-change="ac-weekly"]');
    ok(await until(async () => (await g.person(g.byEmail(RAY.email).uid)).weekly === false) && await until(async () => await text(p, '#toast') === 'No more weekly emails'), 'and off it again', await text(p, '#toast'));
    await sends(true);
    ok(await text(p, '#acMe .ac-mail small') === 'On Mondays, after a week with golf in it. Untick it to stop.', 'once they’re being sent, it says when they come', await text(p, '#acMe .ac-mail small'));
    await p.click('input[data-change="ac-weekly"]');
    ok(await until(async () => (await g.person(g.byEmail(RAY.email).uid)).weekly === true) && await until(async () => await text(p, '#toast') === 'You’ll get it on Mondays, after a week with golf in it'), 'emails on, and when they come', await text(p, '#toast'));
    await p.click('input[data-change="ac-weekly"]');
    ok(await until(async () => (await g.person(g.byEmail(RAY.email).uid)).weekly === false) && await until(async () => await text(p, '#toast') === 'No more weekly emails'), 'and off again', await text(p, '#toast'));
    // someone whose email won't go: her account's made all the same, and nothing says that it went
    await leave(p); await p.click(A('ac-view', { v: 'new' }));
    g.soon = true; g.mail.length = 0;
    await join(p, SUE);
    ok(await text(p, '#toast') === 'You’re in, Sue.' && !g.mail.length, 'with no email sent, it doesn’t say there is one', await text(p, '#toast'));
    await p.click('#acBtn');
    ok(await text(p, A('ac-confirm')) === 'Send me the link', 'and Account offers it', await asks(p));
    for (const [on, say] of [[true, 'You’ll get it on Mondays, once you’ve confirmed your email'], [false, 'You’ll get it once it starts and you’ve confirmed your email']]) {
      await sends(on);
      await p.click('input[data-change="ac-weekly"]');
      ok(await until(async () => await text(p, '#toast') === say), 'emails on before that: it says what they’re waiting for', await text(p, '#toast'));
      await p.click('input[data-change="ac-weekly"]');
    }
    await p.close();
  },
  async 'the link that stops the weekly email'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    await join(p, RAY, { weekly: true });
    const uid = g.byEmail(RAY.email).uid, wants = async () => (await g.person(uid)).weekly, box = (x) => x.locator('input[data-change="ac-weekly"]'), code = uid.slice(0, 8), line = (x) => text(x, '.ac-stopped');
    // tapped in his mail, it opens the site in a new tab, signed in as he is
    await p.goto(BASE + 'favicon.svg'); await p.goto(BASE + '#stop=' + code);
    ok(await until(async () => await wants() === false) && await shown(p, '#view-account') && !(await box(p).isChecked()) && await line(p) === 'The weekly email has stopped. Tick the box if you’d like it back.', 'it stops at once, and Account says so', [await wants(), await line(p)]);
    ok(await p.evaluate(() => { const l = document.querySelector('.ac-stopped').getBoundingClientRect(), n = document.querySelector('nav.tabs').getBoundingClientRect(); return l.top > 60 && l.bottom < n.top; }), 'where he’ll see it, clear of the bars');
    ok(!/stop/.test(await p.evaluate(() => window.location.href)) && !/\.stop"/.test(await kept(p)), 'with the link gone from the address and nothing left waiting', await p.evaluate(() => window.location.href));
    await picture(p, 'stopped');
    await tab(p, 'home'); await p.click('#acBtn');
    ok(!(await shown(p, '.ac-stopped')) && !(await box(p).isChecked()), 'said once');
    await box(p).click();
    ok(await until(async () => await wants() === true), 'a tick starts it again');
    // a second email's link, with the site open in that tab already
    await p.evaluate((c) => { window.location.hash = 'stop=' + c; }, code);
    ok(await until(async () => await wants() === false) && await until(async () => /has stopped/.test(await line(p))), 'and tapped with the site open, it works the same', await line(p));
    await box(p).click(); await until(async () => await wants() === true);
    ok(!(await shown(p, '.ac-stopped')), 'the line goes when he ticks it');
    // somebody else's, and a test's: nothing changes
    for (const [c, want] of [['uid00000', 0], ['', 0], ['test', 1]]) {
      await p.evaluate((x) => { window.location.hash = 'stop=' + x; }, c === 'uid00000' ? 'someones' : c);
      ok(await until(async () => (want ? /^That was a test email/ : /^That link came from somebody else’s email/).test(await line(p))) && await wants() === true && await box(p).isChecked(), `somebody else’s, or a test’s, changes nothing (${c || 'cut short'})`, await line(p));
    }
    // with no signal it's off here, and goes up when there is some
    p.offline = true;
    await p.evaluate((c) => { window.location.hash = 'stop=' + c; }, code);
    ok(await until(async () => /no signal/.test(await text(p, '#toast'))) && !(await box(p).isChecked()) && await wants() === true, 'no signal: it says it’ll wait', await text(p, '#toast'));
    p.offline = false;
    await p.reload();
    ok(await until(async () => await wants() === false), 'and it goes up');
    // signed out, it asks him in first; nobody's asked to make an account
    await p.click('#acBtn'); await box(p).click(); await until(async () => await wants() === true);
    await p.close();
    const q = await phone(b, g, h, { go: '#stop=' + code });
    ok(await text(q, '.door-h') === 'Welcome back' && await text(q, '.door-join') === 'Sign in, and the weekly email stops.' && !/stop/.test(await q.evaluate(() => window.location.href)), 'on a phone nobody’s signed in on, it asks him to', [await text(q, '.door-h'), await text(q, '.door-join')]);
    await picture(q, 'stop-door');
    ok(!(await q.evaluate(audit, 390)).small.length, 'in words big enough to read');
    await q.fill('#acEmail', RAY.email); await q.fill('#acPass', RAY.password);
    await Promise.all([q.waitForEvent('load'), q.click('#acGo')]);
    ok(await until(async () => await wants() === false) && await shown(q, '#view-account') && /has stopped/.test(await line(q)), 'and then it’s done', await line(q));
    await q.close();
    // signed out by Google (his password was changed on another phone, say): the same, once he's back in
    g.byEmail(RAY.email).since = 1e9;
    const r = await phone(b, g, h, { go: '#stop=' + code, store: { [LS + '.account']: JSON.stringify({ uid, email: RAY.email, name: RAY.name, sure: true, weekly: true, refresh: '' }) } });
    ok(await until(async () => await text(r, '.door-h') === 'Sign in again') && await text(r, '.door-join') === 'Sign in, and the weekly email stops.', 'signed out by Google: it says why he’s there', [await text(r, '.door-h'), await text(r, '.door-join')]);
    await r.close();
  },
  async 'the weekly email on a phone and a computer'(b) {
    const LETTER = require('./weekly/letter.js'), family = Object.keys(FILES).map((id) => { const f = JSON.parse(fs.readFileSync(path.join(ROOT, FILES[id]), 'utf8')); return { id, name: id, file: f, sessions: f.sessions, tests: f.short_game_tests || [] }; }), today = new Date().toISOString().slice(0, 10);
    const ctx = await b.newContext({ deviceScaleFactor: 1 }), p = await ctx.newPage(), asked = [];
    ctx.on('request', (r) => { if (/^https?:/.test(r.url())) asked.push(r.url()); });
    for (const x of family) {
      const week = LETTER.lastWeek(x.file, today), mail = LETTER.letter({ id: x.id, file: x.file, family }, week, today, { stop: 'abcd1234', note: 'A test, with a note over it.' });
      for (const w of [320, 390, 800]) {
        await p.setViewportSize({ width: w, height: 900 });
        await p.setContent(mail.html);
        const r = await p.evaluate(audit, w);
        ok(r.scroll <= 0 && !r.overflow.length && !r.small.length && !r.taps.length && !r.contrast.length, `${x.name}’s, at ${w} px`, r);
        await picture(p, `weekly-${x.id}-${w}`);
      }
    }
    ok(!asked.length, 'and it fetches nothing', asked);
    await ctx.close();
  },
  async 'no signal'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    p.offline = true;
    await p.fill('#acName', RAY.name); await p.fill('#acEmail', RAY.email); await p.fill('#acPass', RAY.password); await p.click('#acGo');
    ok(await until(() => shown(p, '#acSay')) && /signal/.test(await text(p, '#acSay')) && await p.locator('#acPass').inputValue() === RAY.password && await p.locator('#acGo').isEnabled(), 'the sign-in page says there’s no signal, and keeps what he typed', await text(p, '#acSay'));
    p.offline = false;
    await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
    await p.waitForSelector('#acBtn.in');
    await courses(p); await p.click(A('crs-star', { id: 'sharp-park' }));
    await has(g, RAY, (f) => (f.my_courses || []).length === 1);
    p.offline = true;
    await p.reload();
    await tab(p, 'rounds');
    ok(/Sharp Park/.test(await text(p, '#fold-courses')) && await p.locator('.crs-row[aria-pressed="true"]').count() <= 1, 'signed in with no signal, his page opens as he left it', await text(p, '#fold-courses summary'));
    await courses(p); await p.click(A('crs-star', { id: 'lincoln-park' }));
    await p.waitForTimeout(3600);
    ok((await file(g, RAY)).my_courses.join() === 'sharp-park', 'what he taps now waits');
    await p.reload(); p.offline = false; await p.reload();
    ok(await has(g, RAY, (f) => f.my_courses.join() === 'sharp-park,lincoln-park'), 'and goes up with the signal back', (await file(g, RAY)).my_courses);
    // signed out before it's gone up: it waits for him, and only him
    p.offline = true;
    await courses(p);
    await p.click(A('crs-star', { id: 'poplar-creek' }));
    await leave(p);
    ok(/It waits on this phone until you sign in here again/.test(p.said.slice(-1)[0]) && await shown(p, '.door-card'), 'signing out says what’s waiting', p.said.slice(-1));
    p.offline = false;
    await enter(p, RAY);
    ok(await has(g, RAY, (f) => f.my_courses.join() === 'sharp-park,lincoln-park,poplar-creek'), 'and it goes up when he’s back', (await file(g, RAY)).my_courses);
    await p.close();
  },
  async 'a long list of courses'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h, { many: 9 });
    await join(p, RAY);
    await tab(p, 'game');
    ok(await p.locator('#crsChips-game .chip').count() === 6 && await text(p, A('crs-more', { at: 'game' })) === 'More courses', 'the first few, and the rest a tap away', await all(p, '#crsChips-game .chip'));
    await p.click(A('crs-more', { at: 'game' }));
    await p.fill('#crsQ-game', 'east hollow');
    ok((await all(p, '#view-game .crs-n')).length === 1 && /^Oak Hollow/.test((await all(p, '#view-game .crs-n'))[0]) && await p.evaluate(() => document.activeElement.id) === 'crsQ-game', 'found by its area and the start of its name, as he types', await all(p, '#view-game .crs-n'));
    await picture(p, 'search');
    await p.click('#view-game ' + A('crs-star', { id: 'made-0' }));
    ok(await pressed(p, '#view-game ' + A('crs-star', { id: 'made-0' })) === 'true' && await p.locator('#crsQ-game').inputValue() === 'east hollow', 'starred where he found it');
    await p.fill('#crsQ-game', 'pebble');
    ok(/“pebble” isn’t here yet/.test(await text(p, '#view-game .crs')), 'and one that isn’t here says so', await text(p, '#view-game .crs'));
    await p.fill('#crsQ-game', '');
    await p.click('#view-game .crs-row[data-v="made-0"]');
    ok(/^Oak Hollow/.test(await text(p, '.gm-setup')) && await p.locator('#view-game .crs').count() === 0 && await p.locator('#crsChips-game .chip').count() === 0 && await p.evaluate(() => document.activeElement.dataset.action) === 'crs-more', 'picked: the list shuts, and his one course needs no buttons', (await text(p, '.gm-setup')).slice(0, 60));
    // a real round: a card for a course that isn't on the list
    await tab(p, 'rounds'); await p.click(A('bk-new'));
    await p.click(A('crs-more', { at: 'book' })); await p.fill('#crsQ-book', 'pebble'); await p.click(A('crs-typed'));
    ok(await p.locator('#bkName').inputValue() === 'pebble' && await pressed(p, '#crsChips-book .chip:last-child') === 'true', 'a card for it can be kept all the same', await p.locator('#bkName').inputValue().catch(() => null));
    await p.close();
  },
  async 'a family phone with the key'(b) {
    // what the site was before there were accounts: everyone's pages on one phone, the key, and a goal of Dad's that never got sent
    const goal = { id: 'goal-2026-12-28-9', text: 'Hit 5 in a row', source: 'me', added: '2026-12-28', done: false };
    const g = cloud(), h = hub(), p = await phone(b, g, h, { go: '?player=dad#numbers', store: { [LS + '.githubToken']: 'test-key-not-real', [LS + '.lastPlayer']: 'dad', // (not a key: the pretend GitHub takes anything)
      [LS + '.dad.local']: JSON.stringify({ sessions: [], goals: { added: [goal], edits: {}, removed: [] } }) } });
    ok(await shown(p, '.door-card') && !(await shown(p, 'nav.tabs')) && !(await shown(p, '#players')) && (await all(p, A('ac-whose'))).join() === 'Dad,M2,M3,I’m new here' && !g.asked.length, 'it opens on the sign-in page, which asks whose page is his', await all(p, A('ac-whose')));
    ok(/All your shots and rounds are still there/.test(await text(p, '.door-card')) && !h.puts.length, 'and says nothing’s been lost', await text(p, '.door-card'));
    await picture(p, 'door-family');
    // M3 makes his: the family can set their clubs and courses too, and they're saved for every phone
    await join(p, { name: 'M3', email: 'm3@example.com', password: 'team-practice' }, { whose: 'brother' });
    ok(await shown(p, '#view-home') && !(await shown(p, '#players')) && /M3 · The H Golf/.test(await p.title()) && !/player=/.test(p.url()), 'in: M3’s page and nobody else’s', [await p.title(), p.url()]);
    ok(await until(() => h.puts.length === 1, 9000) && h.puts[0].file === FILES.dad && h.puts[0].message === 'Update Dad’s page from the tracker' && h.file('dad').personal_goals.some((x) => x.id === goal.id), 'and Dad’s goal, waiting here for a signal, goes up to his page', h.puts);
    await courses(p);
    await p.click(A('crs-star', { id: 'sharp-park' })); await p.click(A('crs-star', { id: 'poplar-creek' }));
    ok(await until(() => h.puts.length === 2, 9000) && h.puts[1].message === 'Update M3’s courses from the tracker' && h.puts[1].file === FILES.brother && h.file('brother').my_courses.join() === 'sharp-park,poplar-creek', 'M3’s courses go up', [h.puts, h.file('brother').my_courses]);
    ok(!h.file('dad').my_courses, 'and only his');
    const was = h.file('brother'), asked = g.asked.length;
    await tab(p, 'tips'); await p.click('#fold-bag > summary'); await p.click(A('bag-open'));
    ok(await p.locator(A('bag-club') + '[aria-pressed="true"]').count() === Object.keys(was.clubs).filter((c) => was.sessions.some((s) => (s.shots || []).some((x) => x.club === c))).length, 'his clubs are the ones he hits at the range', await all(p, A('bag-club') + '[aria-pressed="true"]'));
    await p.click('#fold-bag-spec summary'); await p.fill('[data-input="bag-model"][data-club="7i"]', 'Test irons'); await p.fill('[data-input="bag-loft"][data-club="7i"]', '32');
    await p.click(A('bag-save'));
    ok(await until(() => h.puts.length === 3) && h.puts[2].message === 'Update M3’s clubs from the tracker' && h.file('brother').equipment.bag['7i'].loft_deg === 32 && h.file('brother').equipment.bag['7i'].model === 'Test irons' && !h.file('brother').yardage_chart && JSON.stringify(h.file('brother').sessions) === JSON.stringify(was.sessions), 'and his clubs, with nothing made up about how far they go', [h.puts.slice(2), h.file('brother').equipment, h.file('brother').yardage_chart]);
    ok(g.asked.length === asked && (await g.records()).length === 1, 'none of it through his account', g.asked.slice(asked));
    // his page wherever a link says, and whoever's was up before
    await p.goto(BASE + '?player=dad#numbers'); await p.waitForSelector('#view-stats .summary');
    ok(/M3 · The H Golf/.test(await p.title()) && !(await shown(p, '#players')) && /\/#numbers$/.test(p.url()), 'a link to Dad’s page opens his own', [await p.title(), p.url()]);
    await p.close();
  },
  async 'one of the family, with a sign-in of his own'(b) {
    // an old phone of theirs, without the key: it had their pages before there were accounts
    const g = cloud(), h = hub(), p = await phone(b, g, h, { store: { [LS + '.dad.local']: JSON.stringify({ sessions: [] }) } });
    ok(await shown(p, '.door-card') && !(await shown(p, 'nav.tabs')) && (await all(p, A('ac-whose'))).length === 4, 'a phone that had their pages asks who he is, first', await all(p, A('ac-whose')));
    await p.fill('#acName', 'M3'); await p.fill('#acEmail', 'm3@example.com'); await p.fill('#acPass', 'team-practice'); await p.click('#acGo');
    ok(await until(async () => await text(p, '#acSay') === 'Say whose page is yours, or “I’m new here”.') && !g.asked.length, 'it won’t go on until he says whose page is his', await text(p, '#acSay'));
    await p.click(A('ac-whose', { v: 'none' }));
    ok(/kept in your account.*Nobody else can/.test(await text(p, '#acKept')), 'somebody new: his shots are his own', await text(p, '#acKept'));
    await p.click(A('ac-whose', { v: 'brother' }));
    ok(/stay in the tracker’s own files/.test(await text(p, '#acKept')) && !/Nobody else/.test(await text(p, '#acKept')), 'one of the family: they’re in the files, which anybody can read', await text(p, '#acKept'));
    await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
    await p.waitForSelector('#acBtn.in');
    ok(/M3 · The H Golf/.test(await p.title()) && !(await shown(p, '#players')), 'in, on his own page', await p.title());
    const M3 = { email: 'm3@example.com', password: 'team-practice' };
    ok((await g.person(g.byEmail(M3.email).uid)).family === 'brother' && (await g.records()).length === 1, 'his record says so, and holds nothing else', await g.records());
    // a new phone of his, never the family's: signing in is enough
    const q = await phone(b, g, h);
    ok(await shown(q, '.door-card') && !(await q.locator(A('ac-whose')).count()), 'a phone nobody’s signed in on shows the sign-in page, and doesn’t ask about the family');
    await enter(q, M3);
    ok(!(await shown(q, '#players')) && /M3 · The H Golf/.test(await q.title()) && await until(async () => /shots/.test(await text(q, '#view-home'))), 'and signed in, his page', await q.title());
    // the wrong name picked: put right on the Account page
    await q.click('#acBtn'); await q.click('#fold-ac-whose > summary');
    await Promise.all([q.waitForEvent('load'), q.click(A('ac-mine', { v: 'dad' }))]);
    await q.waitForSelector('#acBtn.in');
    ok(await until(async () => /Dad · The H Golf/.test(await q.title())) && (await g.person(g.byEmail(M3.email).uid)).family === 'dad', 'a wrong pick is put right on Account', [await q.title(), await g.person(g.byEmail(M3.email).uid)]);
    // one of them who made his as somebody new, on a phone with nothing of theirs on it: his old link finds it
    const r = await phone(b, g, h);
    await join(r, { name: 'Dad', email: 'dad@example.com', password: 'black-cat-irons' });
    await r.click('#acBtn');
    ok(!(await r.locator('#fold-ac-whose').count()) && !/\bM[23]\b/.test(await text(r, '#view-account')), 'somebody new isn’t asked about the family');
    await r.goto(BASE + '?player=dad'); await r.waitForSelector('#acBtn.in'); await r.click('#acBtn'); await r.click('#fold-ac-whose > summary');
    await Promise.all([r.waitForEvent('load'), r.click(A('ac-mine', { v: 'dad' }))]);
    await r.waitForSelector('#acBtn.in');
    ok(await until(async () => /Dad · The H Golf/.test(await r.title()) && /shots/.test(await text(r, '#view-home'))) && (await g.person(g.byEmail('dad@example.com').uid)).family === 'dad', 'then says the page is his, and has all his shots', await r.title());
    await r.close();
    await leave(q);
    ok(await shown(q, '.door-card') && !(await shown(q, '#players')) && !/brother|dad_golf/.test((await kept(q)).replace(/"golfTracker\.v3\.(players|github|lastPlayer)[^\]]*\]/g, '')), 'and out again, they’re gone from it', (await kept(q)).slice(0, 500));
    await leave(p);
    ok(await shown(p, '.door-card') && !(await shown(p, 'nav.tabs')), 'signed out, the family’s phone shows the sign-in page too');
    await p.close(); await q.close();
  },
  async 'an account deleted'(b) {
    const g = cloud(), h = hub(), p = await phone(b, g, h);
    await join(p, RAY);
    await courses(p); await p.click(A('crs-star', { id: 'sharp-park' }));
    await has(g, RAY, (f) => (f.my_courses || []).length === 1);
    await p.click('#acBtn'); await p.click('#fold-ac-data summary'); await p.locator('details.more summary', { hasText: 'Delete my account' }).click();
    await p.fill('#acGone', 'not-it-at-all'); await p.click('[data-form="gone"] button[type=submit]');
    ok(await until(() => shown(p, '[data-form="gone"] .ac-say')) && g.users.size === 1 && (await g.records()).length === 2, 'not without his password', await text(p, '[data-form="gone"] .ac-say'));
    await p.fill('#acGone', RAY.password);
    await Promise.all([p.waitForEvent('load'), p.click('[data-form="gone"] button[type=submit]')]);
    await p.waitForSelector('.door-card');
    ok(g.users.size === 0 && !(await g.records()).length && !/Ray|example|sharp-park/.test(await kept(p)), 'then it’s gone, with everything in it, from Google and from the phone', [await g.records(), (await kept(p)).slice(0, 300)]);
    ok(/everything in it\? This can’t be undone/.test(p.said.join(' ')), 'after being asked', p.said);
    await p.close();
  },
  async 'the site’s own settings'(b) {
    if (!ACC.CONFIG) return;   // (they've been taken out: accounts are off)
    const g = cloud(), h = hub(), p = await phone(b, g, h, { own: true });
    ok(await shown(p, '.door-card') && !(await shown(p, '#players')) && !p.google.length, 'as it’s put up, somebody new gets the sign-in page', p.google);
    await join(p, RAY);
    await courses(p); await p.click(A('crs-star', { id: 'sharp-park' }));
    ok(g.users.size === 1 && await until(async () => (await g.records()).length === 2, 7000) && p.google.length > 2 && p.google.every((u) => u.includes('key=' + ACC.CONFIG.apiKey) || u.includes(`/projects/${ACC.CONFIG.projectId}/databases/(default)/`)), 'and all he’s asked goes to the site’s own project', p.google);
    await p.close();
    const f = await phone(b, g, h, { own: true, store: { [LS + '.dad.bundle']: fs.readFileSync(path.join(ROOT, FILES.dad), 'utf8') } });
    ok(await shown(f, '.door-card') && !(await shown(f, 'nav.tabs')) && (await all(f, A('ac-whose'))).join() === 'Dad,M2,M3,I’m new here' && !f.google.length, 'a phone the family used asks whose page is his', [await all(f, A('ac-whose')), f.google]);
    await f.close();
  },
  async 'accounts switched off'(b) {
    const h = hub(), p = await phone(b, null, h);
    ok(await shown(p, '#view-home') && !(await shown(p, '#acBtn')) && (await all(p, '#players button')).join() === 'Dad,M2,M3', 'no Google settings, no sign-in: the family’s pages, as they were', await all(p, '#players button'));
    ok(!p.google.length, 'and Google isn’t asked for anything', p.google);
    await p.close();
  }
};
// Every page as someone new has it: with nothing, with his clubs and courses picked, and with a first session.
[320, 390, 1280].forEach((w) => {
  CHECKS[`every page, ${w} px`] = async (b) => {
    const g = cloud(), h = hub(), p = await phone(b, g, h, { width: w, height: w < 1024 ? 844 : 860, many: 9, still: true }), found = [];
    const look = async (where) => {
      await p.waitForTimeout(120);
      const r = await p.evaluate(audit, w);
      if (r.scroll > 1) found.push(`${where}: ${r.scroll}px too wide (${r.overflow.slice(0, 2).join(', ')})`);
      ['off', 'small', 'taps', 'contrast'].forEach((k) => r[k].forEach((x) => found.push(`${where}: ${k === 'small' ? 'under 16px' : k} ${x[0]} ${x[1]}`)));
      // and nothing on it that's only so for the family
      const m = /.{0,50}(Matthew|\bDad\b|\bM[23]\b|GitHub|[Dd]ata file|[Ff]amily).{0,30}/.exec(await p.evaluate(() => document.body.innerText));
      if (m) found.push(`${where}: “${m[0]}”`);
    };
    const open = (sel) => p.evaluate((q) => document.querySelectorAll(q).forEach((s) => { if (s.isConnected && s.getClientRects().length && !s.parentElement.open) s.click(); }), sel);
    await look('the sign-in page');
    await p.click('#acGo'); await look('the sign-in page, told what’s missing');
    await p.click(A('ac-view', { v: 'in' })); await look('signing in');
    await p.click(A('ac-view', { v: 'forgot' })); await look('a forgotten password');
    await p.fill('#acEmail', RAY.email); await p.click('#acGo'); await until(async () => await text(p, '.door-h') === 'Check your email'); await look('the link’s on its way');
    await p.click(A('ac-view', { v: 'in' })); await p.click(A('ac-view', { v: 'new' }));
    await join(p, RAY);
    // the game plan for a real course: what it needs first, or all of it worked out with a hole open (a made-up course has no map)
    const plan = async (when) => {
      await p.click('#view-rounds .wy-tabs ' + A('cp-open')); await p.click(A('cp-pick')); await p.click(A('crs-more', { at: 'plan' }));
      await look(`the game plan, picking a course, ${when}`);
      await p.locator(A('cp-set', { k: 'course', v: 'sharp-park' })).first().click(); await p.click(A('cp-pick'));
      const has = () => shown(p, '.cp-notes summary');
      if (!(await until(async () => await has() || await shown(p, '.cp .empty'), 30000)) || (when === 'nothing yet') === await has()) found.push(`the game plan, ${when}: ${await text(p, '.cp')}`);
      if (await has()) { await p.click(A('cp-hole', { n: 5 })); await p.click('.cp-notes summary'); }
      await look(`the game plan, ${when}`);
      await picture(p, `${w}-game-plan-${when.replace(/\W+/g, '-')}`);
    };
    const tabs = async (when) => {
      for (const t of ['home', 'stats', 'progress', 'sessions', 'tips', 'rounds', 'game']) {
        await p.evaluate((x) => { window.location.hash = x === 'stats' ? 'numbers' : x; }, t);
        await p.waitForTimeout(150);
        await look(`${t}, ${when}`);
        await open('main > section:not([hidden]) .fold > summary'); await open('main > section:not([hidden]) details.more > summary, main > section:not([hidden]) details.how > summary');
        await look(`${t}, ${when}, all open`);
        await picture(p, `${w}-${t}-${when.replace(/\W+/g, '-')}`);
        if (t === 'tips') {
          for (const v of ['swing', 'short', 'drills', 'range']) { await p.click(A('practice-view', { view: v })); await open('#view-tips .fold > summary'); await open('#view-tips details.more > summary, #view-tips details.how > summary'); await look(`Practice, ${v}, ${when}`); if (v !== 'range') await picture(p, `${w}-${v}-${when.replace(/\W+/g, '-')}`); }
          if (await shown(p, A('pl-open'))) { await p.click(A('pl-open')); await look(`the range plan, ${when}`); await picture(p, `${w}-plan-${when.replace(/\W+/g, '-')}`); await p.click(A('pl-close')); }
        }
        if (t === 'rounds') { await p.click('#view-rounds ' + A('wy-open')); await look(`yardages, ${when}`); await plan(when); await p.click(A('wy-close')); await p.click(A('bk-new')); await look(`a new round, ${when}`); await p.click(A('bk-cancel')); }
        if (t === 'sessions' && await shown(p, A('open-session'))) { await p.click(A('open-session')); await open('#view-sessions details.more > summary'); await look('a session'); await picture(p, `${w}-session`); await p.click(A('close-session')); }
      }
    };
    await tabs('nothing yet');
    await p.evaluate(() => { window.location.hash = 'tips'; }); await p.click(A('bag-open')); await look('Your clubs');
    await p.fill('[data-input="bag-carry"][data-club="7i"]', '150'); await open('#view-tips .fold > summary'); await look('Your clubs, models and lofts');
    await picture(p, `${w}-clubs`);
    await p.click(A('bag-save'));
    await p.evaluate(() => { window.location.hash = 'rounds'; });
    if (!(await shown(p, '#crsQ-mine'))) await p.click('#fold-courses > summary');
    await p.fill('#crsQ-mine', 'zzz'); await look('no such course'); await p.fill('#crsQ-mine', '');
    await p.click(A('crs-star', { id: 'made-1' })); await p.click(A('crs-star', { id: 'sharp-park' }));
    await tabs('set up');
    await p.click('#acBtn'); await open('#view-account .fold > summary'); await open('#view-account details.more > summary'); await look('the Account page'); await picture(p, `${w}-account`);
    await p.click('#view-account ' + A('open-data')); await look('a copy to keep');
    await p.evaluate(() => { window.location.hash = 'sessions'; }); if (await shown(p, A('close-data'))) await p.click(A('close-data'));
    await typeShots(p, '2026-12-20');
    await tabs('a first session');
    ok(!found.length, `at ${w} px`, [...new Set(found)].slice(0, 12));
    await p.close();
  };
});

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  // the long ones first, three at a time: enough to finish quickly without slowing each other into time-outs
  queue.sort((x, y) => /every page/.test(y) - /every page/.test(x));
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(); try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`  ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
