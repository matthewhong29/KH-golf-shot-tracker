#!/usr/bin/env node
// Checks signing in, codes and shared pages (README, "Accounts") end to end in a browser, with a pretend Firebase (hub.js): someone
// new, with a code, from the sign-in page to his first session, his clubs and his courses; the codes whoever runs the site lets people
// in with; an account whose code never went through; the sign-in page on a computer, from a small laptop to a big monitor; the same
// person on two phones, and two people on one; a forgotten password and a changed one; the email that confirms an address, the link that
// stops the weekly one, and how that one looks (its words and its sending are tests/weekly.test.js's); no signal; a page shared to
// change and one only to look at, with everything on that one tapped to see that nothing changes; a page from before there were
// accounts, moved into one; an account deleted; the site's own settings; and that nothing goes anywhere but Google's three addresses,
// with no password kept. Then every page as someone new has it, and somebody else's, at three sizes, against ui-check.js's rules.
// Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/account-check.js [dir for screenshots]
//        (PORT=8871 to choose the port, ONLY=part of a check's name for just those)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const ACC = require('../js/account.js'), SETUP = require('../js/setup.js'), PEOPLE = require('../tests/people.js');
const { audit } = require('./ui-check.js'), { hub, until, firebase, person, letIn, stranger, GOOGLE, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3';
// (the fonts, and a drill's video: its picture, and the video itself once it's tapped)
const FONTS = /fonts\.(googleapis|gstatic)\.com|ytimg|youtube-nocookie/, HOSTS = /^(localhost|(identitytoolkit|securetoken|firestore)\.googleapis\.com|fonts\.(googleapis|gstatic)\.com|i\.ytimg\.com|www\.youtube-nocookie\.com)$/;
const OLD = /api\.github\.com\/repos\/[\w-]+\/[\w-]+\/contents\/(data\/\w+\.json)$/;   // (where a page from before accounts is asked for)
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 600)}`}`); } }

// A phone (or a computer) with its own storage, in the pretend world h. as: who's signed in on it (a person). own: the site's real
// settings (the page as it's put up). store: what's on it already. many: made-up courses beside the real ones, for a long list. still:
// nothing fades in. old: the files pages were in before accounts, { where: what's there } (js/app.js, bringIn), where a number is
// what it answers instead; second: another of them, wherever it's asked for. said: what its confirm boxes asked (all answered OK); hosts: everywhere it asked for anything; google:
// what it asked Google's accounts.
async function phone(browser, h, { width = 390, height = 844, go = '', as = null, store = {}, many = 0, still = false, own = false, old = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, reducedMotion: still ? 'reduce' : 'no-preference' });
  const p = await ctx.newPage(), errors = [], said = [], hosts = new Set(), google = [], asked = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  ctx.on('request', (r) => { if (/^https?:/.test(r.url())) hosts.add(new URL(r.url()).hostname); if (GOOGLE.test(r.url())) google.push(r.url()); });
  await ctx.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  if (old) {
    const give = (where) => (r) => { const k = /second_golf/.test(r.request().url()) ? 'second' : where; asked.push(k); return typeof old[k] === 'number' ? (old[k] ? r.fulfill({ status: old[k], body: '' }) : r.abort()) : r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(old[k]) }); };
    await ctx.route(OLD, give('github'));
    await ctx.route(new RegExp(`localhost:${PORT}/data/(first|second)_golf_data\\.json`), give('site'));
  }
  await firebase(ctx, h, p);
  if (!own) await ctx.addInitScript((c) => { window.GOLF_ACCOUNTS = c; }, CONFIG);
  const first = Object.assign(as ? { [LS + '.account']: JSON.stringify(as.box) } : {}, store);
  await ctx.addInitScript((s) => { if (window.location.protocol === 'http:' && !localStorage.getItem('check.filled')) { localStorage.setItem('check.filled', '1'); Object.keys(s).forEach((k) => localStorage.setItem(k, s[k])); } }, first);
  if (many) await ctx.addInitScript(moreCourses, many);
  await p.goto(BASE + go);
  await p.waitForFunction(() => document.querySelector('main') && document.body.innerText.length > 40);
  return Object.assign(p, {
    errors, said, hosts, google, asked, ctx,
    close: async () => {
      ok(!errors.length, 'no errors on the page', errors);
      ok([...hosts].every((x) => HOSTS.test(x) || (old && x === 'api.github.com')), 'and nothing asked of anybody else', [...hosts]);
      await ctx.close();
    }
  });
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
// (runs in the page) Taps and types in everything on a tab, one of each kind, whether it's shown or not, with its parts all open. What
// shuts something or goes to another view comes last, so that what's there gets its turn. → { shown, hidden: what there was of each, lost:
// whether it ended up somewhere else }
async function tapAll(hash) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), done = { shown: [], hidden: [] }, seen = new Set();
  const SKIP = /^(tab|player|play-video|ac-\w+|sh-\w+)\b/;   // (these go somewhere else: another page, a video, the Account page)
  const kind = (e) => [e.dataset.action || 'change ' + (e.dataset.change || e.dataset.input), e.dataset.v || e.dataset.view || e.dataset.mode || e.dataset.k || ''].join(' ').trim(), shuts = (e) => /(^|-)(back|close|shut|home|view)(-|$)/.test(e.dataset.action || '');
  const back = async () => {
    if (window.location.hash.slice(1) !== hash) { window.location.hash = hash; await wait(40); }
    for (let i = 0; i < 4; i++) { const l = [...document.querySelectorAll('main > section:not([hidden]) details:not([open]) > summary')].filter((e) => e.getClientRects().length); if (!l.length) break; l.forEach((e) => e.click()); await wait(20); }
  };
  for (let i = 0, outs = 0; i < 400 && outs < 5; i++) {
    await back();
    const here = ['main > section:not([hidden])', '#goalsBar', '#banner'].flatMap((q) => ['action', 'change', 'input'].flatMap((k) => [...document.querySelectorAll(`${q} [data-${k}]`)])), fresh = here.filter((x) => !seen.has(kind(x)) && !SKIP.test(kind(x)));
    const e = fresh.find((x) => !shuts(x)) || fresh[0] || here.find((x) => shuts(x) && x.getClientRects().length);
    if (!e) break;
    if (fresh.length) { outs = 0; seen.add(kind(e)); done[e.getClientRects().length ? 'shown' : 'hidden'].push(kind(e)); } else outs++;
    if (e.dataset.action || e.type === 'checkbox' || e.type === 'radio') e.click();
    else {
      if (e.type !== 'file') e.value = e.tagName === 'SELECT' ? e.options[e.options.length - 1].value : e.type === 'number' ? '7' : e.type === 'date' ? '2026-12-19' : 'something';
      e.dispatchEvent(new Event(e.dataset.input ? 'input' : 'change', { bubbles: true }));
    }
    await wait(25);
  }
  await back();
  return Object.assign(done, { lost: window.location.hash.slice(1) !== hash });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const shown = (p, q) => p.locator(q).first().isVisible().catch(() => false);
// Whose page is open, by its title.
const on = (p, name) => until(async () => (await p.title()).split(' · ').slice(-2)[0] === name);
const pressed = (p, q) => p.locator(q).first().getAttribute('aria-pressed');
const tab = (p, id) => p.click(`nav.tabs [data-tab="${id}"]`);
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `account-${name}.png`), fullPage: true }); };
// Everything this browser's keeping, in one string (the check's own mark aside).
const kept = (p) => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'check.filled')) + JSON.stringify(Object.entries(sessionStorage)));
// Every part of the page that's up, opened (and the parts of those).
async function openAll(p) {
  for (let i = 0; i < 6; i++) {
    const n = await p.evaluate(() => { const l = [...document.querySelectorAll('main > section:not([hidden]) details:not([open]) > summary')].filter((e) => e.getClientRects().length); l.forEach((e) => e.click()); return l.length; });
    if (!n) return;
    await p.waitForTimeout(80);
  }
}

// The sign-in page: making an account, and signing in to one. (code: the one he was given; none: whoever runs the site makes one now.)
const RAY = { name: 'Uncle Ray', email: 'ray@example.com', password: 'fairway-nine' }, SUE = { name: 'Sue', email: 'sue@example.com', password: 'birdie-putts' };
async function join(p, h, who, more = {}) {
  await p.fill('#acCode', more.code || await letIn(h)); await p.fill('#acName', who.name); await p.fill('#acEmail', who.email); await p.fill('#acPass', who.password);
  if (more.weekly) await p.check('input[name="weekly"]');
  await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
  await p.waitForSelector('#acBtn.in');
}
async function enter(p, who) {
  if (await shown(p, A('ac-view', { v: 'in' }))) await p.click(A('ac-view', { v: 'in' }));
  await p.fill('#acEmail', who.email); await p.fill('#acPass', who.password);
  await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
  await p.waitForSelector('#acBtn.in');
}
async function leave(p) { await p.click('#acBtn'); await Promise.all([p.waitForEvent('load'), p.click(A('ac-out'))]); await until(async () => await shown(p, '.door-card') || await shown(p, '#view-home')); }
// A part of the Account page, open.
async function part(p, id) { if (!(await shown(p, '#view-account'))) await p.click('#acBtn'); if (!(await p.locator(`#fold-ac-${id}[open]`).count())) await p.click(`#fold-ac-${id} > summary`); }
// A code made on the Account page: to let somebody in ('let'), or for his own page ('share'), to look at or to change.
async function make(p, id, can) {
  await part(p, id);
  const box = '#ac' + (id === 'let' ? 'Let' : 'Share'), had = await text(p, box + ' .sh-code');
  if (can) await p.click(box + ' ' + A('sh-can', { v: can }));
  await p.click(box + ' ' + A('sh-make'));
  await until(async () => { const t = await text(p, box + ' .sh-code'); return t && t !== had; });
  return text(p, box + ' .sh-code');
}
// Somebody's code typed in under Pages shared with you.
async function type(p, code) { await part(p, 'pages'); await p.fill('#acPage', code); await p.click('#acPages button[type="submit"]'); }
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
// What's kept of him and his: every record with who he is in its name.
const records = async (g, uid) => (await g.records()).filter((x) => x.split('/').indexOf(uid) >= 0);
// The page's clock on a while, as the minutes would go by (a bit at a time, so that what it asks is answered).
async function later(p, seconds) { for (let i = 0; i < seconds; i += 10) { await p.clock.runFor(10000); await p.waitForTimeout(40); } }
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
  async 'someone new, with a code, from the sign-in page to his first session'(b) {
    const h = hub(), g = h.g, code = await letIn(h), p = await phone(b, h);
    g.asked.length = 0;
    ok(await shown(p, '.door-card') && !(await shown(p, 'nav.tabs')) && !(await shown(p, '#players')) && (await all(p, 'main > section:not([hidden]) h2')).join() === 'Make your account', 'the sign-in page and nothing else', await all(p, 'main > section:not([hidden]) h2'));
    ok(!p.google.length, 'and nothing’s asked of anybody yet', p.google);
    ok(!/Gus|Nate|Leo/.test(await p.evaluate(() => document.body.innerText)), 'with nobody’s name on it');
    // what's missing or won't do is said in words, by the box it's about
    const says = async (want, focus, at = '#acSay') => ok(await until(async () => (await text(p, at)).indexOf(want) >= 0) && await p.evaluate(() => document.activeElement.id) === focus, `asks for it: ${want}`, [await text(p, at), await p.evaluate(() => document.activeElement.id)]);
    await p.click('#acGo'); await says('name', 'acName');
    await p.fill('#acName', RAY.name); await p.fill('#acEmail', 'ray@example'); await p.fill('#acPass', RAY.password); await p.click('#acGo'); await says('email', 'acEmail');
    await p.fill('#acEmail', RAY.email); await p.fill('#acPass', 'short'); await p.click('#acGo'); await says(String(ACC.SHORTEST), 'acPass');
    await p.fill('#acPass', RAY.password); await p.click('#acGo'); await says('Type the code you were given.', 'acCode', '#acCodeS');
    await p.fill('#acCode', 'K7QM'); await p.click('#acGo'); await says('That doesn’t look like a code.', 'acCode', '#acCodeS');
    ok(!g.asked.length, 'before Google hears of it', g.asked);
    await p.click(A('ac-show')); ok(await p.locator('#acPass').getAttribute('type') === 'text', 'he can look at what he typed'); await p.click(A('ac-show'));
    await p.fill('#acCode', 'ABCD-EFGH'); await p.click('#acGo'); await says('There’s no code like that.', 'acCode', '#acCodeS');
    ok(!g.byEmail(RAY.email) && await p.locator('#acPass').inputValue() === RAY.password && await p.locator('#acEmail').inputValue() === RAY.email, 'and one that isn’t right makes no account, with what he typed still there', await p.locator('#acEmail').inputValue());
    await picture(p, 'door');
    await p.fill('#acCode', code.toLowerCase().replace('-', ' ')); await p.check('input[name="weekly"]');
    await Promise.all([p.waitForEvent('load'), p.press('#acPass', 'Enter')]);
    ok(await until(() => shown(p, '#view-home')) && await text(p, '#toast') === 'You’re in, Uncle Ray. We’ve emailed you a link to confirm your address. Look in spam too.' && !(await shown(p, '#players')) && await shown(p, 'nav.tabs'), 'in, on Home, with a page of his own and nobody else’s', await text(p, '#toast'));
    const u = g.byEmail(RAY.email), me = u && await g.person(u.uid);
    ok(me && me.name === 'Uncle Ray' && me.email === RAY.email && me.weekly === true && me.sure === false && !me.family && g.mail.length === 1 && g.mail[0].type === 'VERIFY_EMAIL', 'his record: his name, his email and a yes to emails, and the email to confirm it is on its way', [me, g.mail]);
    ok(!(await kept(p)).includes(RAY.password), 'his password isn’t kept on the phone');
    h.puts.length = 0;
    // "Get set up": three things, each ticked as it's done
    const ticks = async () => (await p.locator('.hm-step').evaluateAll((l) => l.map((x) => +x.classList.contains('done')))).join('');
    ok((await all(p, '.hm-step .set-title')).join() === 'Your clubs,Your courses,Your first range session' && await ticks() === '000', 'three things to do', [await all(p, '.hm-step'), await ticks()]);
    await picture(p, 'home');
    await p.click(A('hm-setup', { id: 'clubs' }));
    await p.click(A('bag-hand', { v: 'L' }));
    // a set he bought whole, at one tap
    const set = A('bag-set', { v: 'callaway-edge' });
    await p.click(set);
    ok(await pressed(p, set) === 'true' && await p.locator('#bagSetSay').innerText() === '9 clubs filled in. Then save your clubs, at the bottom.' && /9 of 9 lofts/.test(await p.locator('#fold-bag-spec').innerText()), 'a set filled in at one tap, and it says so', [await p.locator('#bagSetSay').innerText(), await p.locator('#fold-bag-spec').innerText()]);
    await p.click(set);
    ok(await pressed(p, set) === 'false' && /If you know them/.test(await p.locator('#fold-bag-spec').innerText()), 'tapped again, it’s out', await p.locator('#bagSetSay').innerText());
    await p.click(set);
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
    ok(await has(g, RAY, (f) => (f.my_courses || []).join() === 'crystal-springs,sharp-park' && f.equipment && f.equipment.hand === 'L' && f.equipment.bag['4hy'] && !f.equipment.bag['5hy'] && f.equipment.bag['7i'].model === 'Callaway Edge' && f.equipment.bag['8i'].loft_deg === 34.5 && f.equipment.bag['4hy'].loft_deg === null && f.yardage_chart.typed && f.yardage_chart.clubs['7i'].carry_yds === 150 && !f.yardage_chart.clubs['7i'].guess && f.yardage_chart.clubs['9i'].guess), 'all of it in his account a few seconds later', await file(g, RAY));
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
    ok((await all(p, '#tgBox .chip')).join() === 'Uncle Ray,+ Someone else' && await text(p, '#tgGo') === 'Tee off' && !/Gus|Nate|Leo/.test(await text(p, '#tgBox')), 'it’s just him to start with, one tap from teeing off', [await text(p, '#tgBox'), await text(p, '#tgGo')]);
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
    ok(h.puts.length && h.puts.every((x) => x.id === u.uid && x.by === u.uid) && [...p.hosts].every((x) => /^(localhost|(identitytoolkit|securetoken|firestore)\.googleapis\.com|fonts\.(googleapis|gstatic)\.com)$/.test(x)), 'and nothing of his went anywhere but to his own account', [h.puts, [...p.hosts]]);
    await p.close();
  },
  async 'codes that let somebody in'(b) {
    const h = hub(), g = h.g; h.runs('nate');
    const n = await phone(b, h, { as: await person(h, 'nate'), go: '#account', still: true }), say = (id) => text(n, `#fold-ac-${id} .fold-say`);
    ok(await until(() => shown(n, '#fold-ac-let')) && await say('let') === 'Make a code for them', 'whoever runs the site has somewhere to make one', await say('let'));
    const one = await make(n, 'let');
    ok(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(one) && await say('let') === '1 code not used yet' && /It works once, until /.test(await text(n, '#acLet')), 'made, with what it does', [one, await text(n, '#acLet')]);
    await picture(n, 'code');
    const two = await make(n, 'let');
    ok(two !== one && await say('let') === '2 codes not used yet' && (await all(n, '#acLet .fr-list li')).join().includes(one), 'another, and the first’s still there', await all(n, '#acLet .fr-list li'));
    await n.click('#acLet ' + A('sh-drop', { v: one }));
    ok(await until(async () => await say('let') === '1 code not used yet') && !g.docs.has([...g.docs.keys()].find((x) => x.endsWith('/codes/' + one.replace('-', '')))), 'one that’s cancelled is gone', await say('let'));
    // somebody who doesn't run it has no such thing
    const o = await phone(b, h, { as: await person(h, 'gus'), go: '#account' });
    ok(await until(() => shown(o, '#fold-ac-share')) && await until(async () => g.asked.length && !(await shown(o, '#fold-ac-let'))) && !/let somebody in/i.test(await text(o, '#view-account')), 'and nobody else has', await all(o, '#view-account .fold > summary'));
    const page = await make(o, 'share', 'look');
    // the cancelled one, one for somebody's page, and one that's run out: none of them makes an account
    g.put('codes/PASTCDE2', { v: 1, kind: 'join', by: 'nate', from: 'Nate', can: '', made: '2026-12-01T00:00:00.000Z', until: Date.parse('2026-12-08'), used: '', who: '', at: '' });
    const p = await phone(b, h), refused = async (code, want) => { await p.fill('#acCode', code); await p.click('#acGo'); ok(await until(async () => (await text(p, '#acCodeS')).indexOf(want) >= 0) && g.users.size === 3, want, await text(p, '#acCodeS')); };
    await p.fill('#acName', RAY.name); await p.fill('#acEmail', RAY.email); await p.fill('#acPass', RAY.password);
    await refused(one, 'There’s no code like that.');
    await refused(page, 'That code’s for seeing somebody’s page, once you have an account.');
    await refused('PAST-CDE2', 'That code has run out.');
    await join(p, h, RAY, { code: two });
    ok(await until(() => shown(p, '#view-home')) && g.users.size === 4, 'and the one that’s good does');
    // it works once
    const q = await phone(b, h);
    await q.fill('#acCode', two); await q.fill('#acName', SUE.name); await q.fill('#acEmail', SUE.email); await q.fill('#acPass', SUE.password); await q.click('#acGo');
    ok(await until(async () => /^That code doesn’t work any more\. Each one works once/.test(await text(q, '#acCodeS'))) && !g.byEmail(SUE.email), 'once', await text(q, '#acCodeS'));
    // one to make an account with isn't for somebody's page, and nobody opens their own with their own
    await type(o, await letIn(h));
    ok(await until(async () => /^That code’s for making a new account\./.test(await text(o, '#acPages .ac-say'))), 'nor does it open anybody’s page', await text(o, '#acPages .ac-say'));
    await type(o, page);
    ok(await until(async () => /^That’s your own code\./.test(await text(o, '#acPages .ac-say'))), 'and his own code’s for somebody else', await text(o, '#acPages .ac-say'));
    // whoever made it sees who came in, and the one that had run out is cleared away
    await n.reload(); await n.click('#acBtn'); await part(n, 'let');
    ok(await until(async () => /Who’s come in with one \(1\)/.test(await text(n, '#acLet'))), 'whoever made it sees somebody’s come in', await text(n, '#acLet'));
    await n.click('#acLet details.more > summary');
    ok((await all(n, '#acLet details.more li')).join().startsWith('Uncle Ray'), 'and who', await all(n, '#acLet details.more li'));
    ok(await until(async () => !(await g.records()).includes('codes/PASTCDE2')), 'one that ran out is cleared away', await g.records());
    await n.close(); await o.close(); await p.close(); await q.close();
  },
  async 'somebody coming in while the one who let them in is looking'(b) {
    const h = hub(), g = h.g; h.runs('nate');
    const n = await phone(b, h, { as: await person(h, 'nate'), still: true });
    await n.clock.install();
    await n.click('#acBtn'); await until(() => shown(n, '#fold-ac-let'));
    const code = await make(n, 'let'), p = await phone(b, h);
    await join(p, h, RAY, { code });
    await later(n, 30);
    ok(await until(async () => /Who’s come in with one \(1\)/.test(await text(n, '#acLet'))) && await text(n, '#fold-ac-let .fold-say') === 'Make a code for them' && !(await shown(n, '#acLet .sh-code')), 'it says so by itself', await text(n, '#acLet'));
    await n.close(); await p.close();
  },
  async 'an account whose code never went through'(b) {
    const h = hub(), g = h.g, code = await letIn(h), p = await phone(b, h);
    // the signal goes once Google has his email and password, before the code's been used
    p.lost = (body) => /"used"/.test(body) && /updateMask|"writes"/.test(body);
    await p.fill('#acCode', code); await p.fill('#acName', RAY.name); await p.fill('#acEmail', RAY.email); await p.fill('#acPass', RAY.password); await p.click('#acGo');
    ok(await until(async () => await text(p, '.door-h') === 'One more thing: your code') && /^The signal went before your page was ready\./.test(await text(p, '#acCodeS')) && await p.locator('#acCode').inputValue() === code, 'he’s asked for it again, with it still typed', await text(p, '.door-card'));
    ok(!!g.byEmail(RAY.email) && !(await g.person(g.byEmail(RAY.email).uid)) && !(await shown(p, 'nav.tabs')), 'and until then there’s nothing of his but a way in', await records(g, g.byEmail(RAY.email).uid));
    await picture(p, 'one-more-thing');
    // he shuts it and comes back: it's waiting
    await p.reload();
    ok(await until(async () => await text(p, '.door-h') === 'One more thing: your code') && await p.locator('#acCode').inputValue() === code && !(await shown(p, 'nav.tabs')), 'it waits for him', await text(p, '.door-card'));
    p.lost = null;
    await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
    ok(await until(() => shown(p, '#view-home')) && (await g.person(g.byEmail(RAY.email).uid)).name === 'Uncle Ray', 'and with the signal back he’s in', await text(p, '#toast'));
    await p.close();
    // somebody who made an email and a password at Google's address, and never had a code
    await g.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=a-key', { headers: {}, body: JSON.stringify({ email: SUE.email, password: SUE.password, displayName: SUE.name, returnSecureToken: true }) });
    const q = await phone(b, h);
    await q.click(A('ac-view', { v: 'in' })); await q.fill('#acEmail', SUE.email); await q.fill('#acPass', SUE.password); await q.click('#acGo');
    ok(await until(async () => await text(q, '.door-h') === 'One more thing: your code') && !(await shown(q, 'nav.tabs')) && !(await g.person(g.byEmail(SUE.email).uid)), 'somebody with a password and no code gets no further', await text(q, '.door-card'));
    await q.fill('#acCode', code); await q.click('#acGo');
    ok(await until(async () => /^That code doesn’t work any more/.test(await text(q, '#acCodeS'))), 'nor with one that’s been used', await text(q, '#acCodeS'));
    await q.goto(BASE + '#numbers'); await q.reload();
    ok(await until(() => shown(q, '.door-card')) && !(await shown(q, 'nav.tabs')), 'nor by any other address');
    await q.click(A('ac-out')); await until(async () => await text(q, '.door-h') !== 'One more thing: your code');
    ok(!(await q.evaluate((k) => localStorage.getItem(k), LS + '.account')), 'and can sign out', await text(q, '.door-h'));
    await q.close();
  },
  async 'the sign-in page on a computer'(b) {
    // (a small laptop's window, two usual ones on Windows, a full-HD monitor's and a big one's: from 1600px wide the other pages leave
    // room for the goals beside them, and the sign-in page has none)
    const look = (p) => p.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), n = Math.round, c = r('.door-card'), a = r('.door-about'); return { go: n(r('#acGo').bottom), card: [n(c.left), n(c.top), n(c.width)], about: [n(a.left), n(a.top), n(a.width)], logo: n(r('.brand').left), wide: document.documentElement.scrollWidth - innerWidth, down: scrollY }; });
    const right = (m, tall) => m.go <= tall && !m.down && m.wide <= 0 && m.card[2] === 440 && m.about[2] >= 380 && m.card[0] >= m.about[0] + m.about[2] && m.card[1] === m.about[1] && m.about[0] === m.logo;
    for (const [width, height] of [[1024, 700], [1366, 650], [1536, 730], [1920, 950], [2560, 1300]]) {
      const p = await phone(b, hub(), { width, height });
      await p.evaluate(() => document.fonts.ready);
      const fresh = await look(p);
      await picture(p, `door-${width}`);
      await p.click(A('ac-view', { v: 'in' }));
      const back = await look(p);
      ok(right(fresh, height) && right(back, height), `at ${width} by ${height}: what the site does beside the form, with its button in the window`, [fresh, back]);
      await p.close();
    }
    // by the keyboard alone: an account made; then every page across its column; then a forgotten password
    const h = hub(), g = h.g, code = await letIn(h), p = await phone(b, h, { width: 1920, height: 950 });
    const key = async (...keys) => { for (const x of keys) await p.keyboard.press(x); };
    await p.focus('#acCode'); await p.keyboard.type(code); await key('Tab'); await p.keyboard.type(RAY.name); await key('Tab'); await p.keyboard.type(RAY.email); await key('Tab'); await p.keyboard.type(RAY.password);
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
    const h = hub(), g = h.g, p = await phone(b, h);
    await join(p, h, RAY);
    const q = await phone(b, h, { width: 1280, height: 860 });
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
    const h = hub(), g = h.g, p = await phone(b, h);
    await join(p, h, RAY);
    await courses(p); await p.click(A('crs-star', { id: 'poplar-creek' }));
    await has(g, RAY, (f) => (f.my_courses || []).length === 1);
    await leave(p);
    await p.click(A('ac-view', { v: 'new' }));
    await join(p, h, SUE);
    await tab(p, 'rounds');
    ok(await text(p, '#fold-courses .fold-say') === 'Pick the ones you play' && !/Ray|Poplar/.test(await kept(p)), 'the second has a page of her own, with nothing of the first’s', await text(p, '#fold-courses summary'));
    // the same email can't be used twice
    await leave(p);
    await p.click(A('ac-view', { v: 'new' }));
    await p.fill('#acCode', await letIn(h)); await p.fill('#acName', 'Someone'); await p.fill('#acEmail', RAY.email); await p.fill('#acPass', 'another-one'); await p.click('#acGo');
    ok(await until(() => shown(p, '#acSay')) && /already/.test(await text(p, '#acSay')), 'and an email with an account says so', await text(p, '#acSay'));
    await enter(p, RAY);
    await tab(p, 'rounds');
    ok(await until(async () => await text(p, '#fold-courses .fold-say') === 'Poplar Creek'), 'the first gets his own back', await text(p, '#fold-courses summary'));
    await p.close();
  },
  async 'a forgotten password, a changed one, and an email confirmed'(b) {
    const h = hub(), g = h.g, p = await phone(b, h);
    await join(p, h, RAY);
    const q = await phone(b, h);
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
    const h = hub(), g = h.g, p = await phone(b, h);
    await join(p, h, RAY);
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
    const q = await phone(b, h);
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
    await join(p, h, SUE);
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
    const h = hub(), g = h.g, p = await phone(b, h);
    await join(p, h, RAY, { weekly: true });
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
    const q = await phone(b, h, { go: '#stop=' + code });
    ok(await text(q, '.door-h') === 'Welcome back' && await text(q, '.door-join') === 'Sign in, and the weekly email stops.' && !/stop/.test(await q.evaluate(() => window.location.href)), 'on a phone nobody’s signed in on, it asks him to', [await text(q, '.door-h'), await text(q, '.door-join')]);
    await picture(q, 'stop-door');
    ok(!(await q.evaluate(audit, 390)).small.length, 'in words big enough to read');
    await q.fill('#acEmail', RAY.email); await q.fill('#acPass', RAY.password);
    await Promise.all([q.waitForEvent('load'), q.click('#acGo')]);
    ok(await until(async () => await wants() === false) && await shown(q, '#view-account') && /has stopped/.test(await line(q)), 'and then it’s done', await line(q));
    await q.close();
    // signed out by Google (his password was changed on another phone, say): the same, once he's back in
    g.byEmail(RAY.email).since = 1e9;
    const r = await phone(b, h, { go: '#stop=' + code, store: { [LS + '.account']: JSON.stringify({ uid, email: RAY.email, name: RAY.name, sure: true, weekly: true, refresh: '' }) } });
    ok(await until(async () => await text(r, '.door-h') === 'Sign in again') && await text(r, '.door-join') === 'Sign in, and the weekly email stops.', 'signed out by Google: it says why he’s there', [await text(r, '.door-h'), await text(r, '.door-join')]);
    await r.close();
  },
  async 'the weekly email on a phone and a computer'(b) {
    const LETTER = require('./weekly/letter.js'), today = new Date().toISOString().slice(0, 10);
    const ctx = await b.newContext({ deviceScaleFactor: 1 }), p = await ctx.newPage(), asked = [];
    ctx.on('request', (r) => { if (/^https?:/.test(r.url())) asked.push(r.url()); });
    for (const x of PEOPLE.LIST) {
      const f = PEOPLE.file(x.id), mail = LETTER.letter(f, LETTER.lastWeek(f, today), today, { stop: 'abcd1234', note: 'A test, with a note over it.' });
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
    const h = hub(), g = h.g, p = await phone(b, h);
    p.offline = true;
    await p.fill('#acCode', await letIn(h)); await p.fill('#acName', RAY.name); await p.fill('#acEmail', RAY.email); await p.fill('#acPass', RAY.password); await p.click('#acGo');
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
    const h = hub(), p = await phone(b, h, { many: 9 });
    await join(p, h, RAY);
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
  async 'a page shared, to look at and to change'(b) {
    const h = hub(), g = h.g, was = h.text('nate');
    const gus = await phone(b, h, { as: await person(h, 'gus'), still: true }), leo = await phone(b, h, { as: await person(h, 'leo'), still: true }), n = await phone(b, h, { as: await person(h, 'nate'), still: true });
    ok(!(await shown(n, '#players')) && !(await shown(n, '#whose')), 'his own page, and nobody else’s');
    const change = await make(gus, 'share', 'change');
    ok(/With it they can see and change your page\./.test(await text(gus, '#acShare')), 'a code to change a page says so', await text(gus, '#acShare'));
    await picture(gus, 'share');
    const look = await make(leo, 'share', 'look');
    ok(/With it they can see your page\./.test(await text(leo, '#acShare')), 'and so does one to look at it', await text(leo, '#acShare'));
    // a page to change: what he adds there goes on it, and not on his own
    await type(n, change);
    const whose = () => text(n, '#whose'), names = () => all(n, '#players button');
    ok(await on(n, 'Gus') && await text(n, '#toast') === 'This is Gus’s page. Your own is at the top, next to it.' && (await names()).join() === 'Nate, your own page,Gus' && /^You’re on Gus’s page\. What you add or change here goes on it\. Back to yours$/.test((await whose()).replace('it.Back', 'it. Back')), 'it opens, and says whose it is', [await n.title(), await names(), await whose()]);
    await picture(n, 'shared-change');
    await until(() => shown(n, A('goals-edit')));
    h.puts.length = 0;
    await n.click(A('goals-edit')); await n.fill('#goalText', 'Break 90'); await n.click(A('goal-add'));
    ok(await until(() => h.puts.length === 1) && h.puts[0].id === 'gus' && h.puts[0].by === 'nate' && h.file('gus').personal_goals.some((x) => x.text === 'Break 90') && h.text('nate') === was && await until(async () => await text(n, '#toast') === 'Saved to Gus’s page'), 'a goal he adds there is on Gus’s page, and not on his', [h.puts, await text(n, '#toast')]);
    // both of them at once: neither's lost
    await gus.click(`nav.tabs [data-tab="home"]`);
    await gus.click(A('goals-edit')); await gus.fill('#goalText', 'Hit 10 in a row'); await n.fill('#goalText', 'Swing easy');
    await Promise.all([gus.click(A('goal-add')), n.click(A('goal-add'))]);
    ok(await until(() => ['Break 90', 'Hit 10 in a row', 'Swing easy'].every((t) => h.file('gus').personal_goals.some((x) => x.text === t))), 'both of them at once, and neither one’s is lost', h.file('gus').personal_goals.map((x) => x.text));
    // it's still up after a reload; a new visit opens on his own; the names switch
    await n.reload();
    ok(await on(n, 'Gus'), 'a reload stays on it', await n.title());
    const again = await n.ctx.newPage(); await again.goto(BASE); await again.waitForSelector('#acBtn.in');
    ok(await on(again, 'Nate') && !(await shown(again, '#whose')), 'a new visit opens on his own', await again.title());
    await again.close();
    await n.click('#whose ' + A('player'));
    ok(await on(n, 'Nate') && !(await shown(n, '#whose')) && await pressed(n, A('player', { id: 'u-nate' })) === 'true', 'and Back to yours is his own', await n.title());
    // one that's only to look at
    await type(n, look);
    ok(await on(n, 'Leo') && /You can look, but not change anything\./.test(await whose()) && (await names()).length === 3 && !(await shown(n, A('goals-edit'))), 'one to look at says so, with nothing on it to change it with', [await n.title(), await whose()]);
    await n.click(A('player', { id: 'u-gus' }));
    ok(await on(n, 'Gus') && await shown(n, A('goals-edit')), 'and the names go between them', await n.title());
    // the same code again, by somebody else
    const s = await phone(b, h, { as: await person(h, { ...SUE, uid: 'sue' }) });
    await type(s, change);
    ok(await until(async () => /^That code doesn’t work any more/.test(await text(s, '#acPages .ac-say'))) && !(await records(g, 'sue')).some((x) => /viewers|sees/.test(x)), 'a code lets one person in', await text(s, '#acPages .ac-say'));
    await s.close();
    // whoever's page it is can see who can see it, and stop it
    await gus.reload(); await part(gus, 'share');
    ok(await until(async () => await text(gus, '#fold-ac-share .fold-say') === 'Nate can see it') && /Nate can look and change/.test(await text(gus, '#acShare')), 'Gus can see who can', await text(gus, '#acShare'));
    await gus.click('#acShare ' + A('sh-stop', { v: 'nate' }));
    ok(await until(async () => await text(gus, '#fold-ac-share .fold-say') === 'Let somebody else open it') && !(await g.records()).some((x) => /gus\/viewers|nate\/sees\/gus/.test(x)), 'and stop it', await text(gus, '#fold-ac-share .fold-say'));
    h.puts.length = 0;
    await n.fill('#goalText', 'One too many').catch(() => n.click(A('goals-edit')).then(() => n.fill('#goalText', 'One too many'))); await n.click(A('goal-add'));
    ok(await on(n, 'Nate') && await until(async () => (await names()).join() === 'Nate, your own page,Leo') && !h.puts.length && !h.file('gus').personal_goals.some((x) => x.text === 'One too many'), 'then Nate’s back on his own, and nothing he adds gets there', [await n.title(), await names(), h.puts]);
    ok(!/u-gus|Hit 10 in a row/.test(await kept(n)), 'with nothing of Gus’s left on his phone', (await kept(n)).match(/.{0,80}(u-gus|Hit 10 in a row).{0,40}/g));
    // and whoever's been given one can give it up
    await part(n, 'pages');
    await n.click('#acPages ' + A('sh-close', { v: 'leo' }));
    ok(await until(async () => !(await shown(n, '#players'))) && await until(async () => !(await g.records()).some((x) => /leo\/viewers|nate\/sees/.test(x))) && await until(async () => !/u-leo/.test(await kept(n))), 'he can take one off too', [await names(), await g.records()]);
    await gus.close(); await leo.close(); await n.close();
  },
  async 'signing out with other people’s pages on the phone'(b) {
    const h = hub({ share: 'change' }), n = await phone(b, h, { as: await person(h, 'nate') });
    await until(() => shown(n, '#players')); await n.click(A('player', { id: 'u-gus' })); await on(n, 'Gus');
    await n.click(A('player', { id: 'u-leo' })); await on(n, 'Leo');
    ok(await until(async () => /u-gus\.bundle/.test(await kept(n)) && /u-leo\.bundle/.test(await kept(n))), 'their pages are kept here for no signal');
    await leave(n);
    ok(await shown(n, '.door-card') && !/u-(gus|leo|nate)|Gus|Leo|Nate/.test(await kept(n)), 'signed out, none of them is', (await kept(n)).slice(0, 400));
    await n.close();
  },
  // Everything there is to tap or type in on a page he can only look at, one of each kind, shown or not: nothing on it changes, and
  // nothing's left on the phone waiting to go up.
  async 'a page only to look at, with everything on it tapped'(b) {
    const h = hub({ share: 'look' }), g = h.g, TABS = ['home', 'numbers', 'progress', 'sessions', 'tips', 'rounds'];
    h.change('gus', (f) => {   // (some of everything on it)
      f.stat_book_rounds = [{ v: 1, id: 'made-up-round', date: '2026-12-18', course: 'sharp-park', name: 'Sharp Park', tee: 'white', teeName: 'White', holes: 'front', updated: 1, cards: Array.from({ length: 9 }, (q, i) => ({ n: i + 1, par: 4, yds: 350, hcp: i + 1, tee: { to: 'fairway' }, app: { to: 'green' }, putts: i < 6 ? 3 : 2 })) }];
      f.short_game_tests = [{ id: 'putt-2026-12-20-1', test: 'putt', date: '2026-12-20', where: 'mat', got: { 3: 5, 4: 4, 5: 3, 6: 1, 7: 1, 8: 1, 9: 0 } }];
      f.personal_goals.push({ id: 'goal-2026-12-20-gus2', text: 'Hit 5 in a row', source: 'coach', added: '2026-12-20', done: true });
      f.my_courses = ['sharp-park'];
    });
    const was = JSON.stringify([...g.docs].filter(([x]) => /\/people\/gus(\/|$)/.test(x))), n = await phone(b, h, { as: await person(h, 'nate'), still: true });
    await until(() => shown(n, '#players')); await n.click(A('player', { id: 'u-gus' })); await on(n, 'Gus'); await until(async () => /shots/.test(await text(n, '#view-home')));
    const own = (x) => x.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => /\.u-gus\.(?!bundle|weeks|practice|seen)/.test(k)).sort().map((k) => [k, localStorage.getItem(k)]))), before = await own(n);   // (not which club he was looking at, and what he's seen)
    h.puts.length = 0;
    const tapped = { shown: [], hidden: [] };
    for (const t of TABS) {
      const r = await n.evaluate(tapAll, t);
      tapped.shown.push(...r.shown.map((x) => `${t}: ${x}`)); tapped.hidden.push(...r.hidden.map((x) => `${t}: ${x}`));
      ok(await on(n, 'Gus') && !r.lost, `${t}: ${r.shown.length} shown and ${r.hidden.length} that aren’t, and still on Gus’s page`, [await n.title(), r.lost]);
    }
    if (OUT) fs.writeFileSync(path.join(OUT, 'look-only-taps.txt'), [...tapped.shown.map((x) => 'shown  ' + x), ...tapped.hidden.map((x) => 'hidden ' + x)].join('\n'));
    ok(tapped.shown.length > 50 && ['home: hm-last', 'sessions: open-session', 'rounds: bk-open', 'rounds: cp-hole', 'progress: prog-num', 'tips: practice-club'].every((x) => tapped.shown.includes(x)) && ['goals-edit', 'goal-done', 'crs-star', 'bag-open', 'sg-start', 'pl-open', 'bk-edit', 'bk-delete'].every((x) => tapped.hidden.some((y) => y.includes(': ' + x)) && !tapped.shown.some((y) => y.includes(': ' + x))), 'plenty to look at, and what would change it isn’t shown', [tapped.shown.length, tapped.hidden.length]);
    await n.waitForTimeout(3500);   // (what's changed goes up within a few seconds)
    ok(!h.puts.length && JSON.stringify([...g.docs].filter(([x]) => /\/people\/gus(\/|$)/.test(x))) === was, 'nothing on it has changed', h.puts);
    ok(await own(n) === before, 'and nothing’s waiting here to go up', [await own(n), before]);
    await n.close();
  },
  // (The first pages here were files in the site's own folder. This goes, with bringIn in js/app.js, once they've all moved.)
  async 'a page from before accounts, moved into one'(b) {
    const goal = { id: 'goal-2026-12-28-9', text: 'Hit 5 in a row', source: 'me', added: '2026-12-28', done: false }, FILE = PEOPLE.file('gus'), PAT = { name: 'Pat', email: 'pat@example.com', password: 'from-before-codes', uid: 'pat', more: { family: 'first', sure: true } };
    FILE.player = { name: 'The first', relationship: 'Somebody’s somebody', age: 50, height_in: 72 };
    const h = hub(), g = h.g, old = { github: 0, site: 0 }, pat = await person(h, PAT);
    // what was on his phone: the key it saved with, somebody else's page as well as his, and a goal that never got sent
    const store = { [LS + '.githubToken']: 'an-old-key-not-real', [LS + '.github']: '{}', [LS + '.players']: '[]', [LS + '.lastPlayer']: 'first', [LS + '.second.bundle']: JSON.stringify({ sessions: [] }), [LS + '.first.local']: JSON.stringify({ sessions: [], goals: { added: [goal], edits: {}, removed: [] } }) };
    const p = await phone(b, h, { as: pat, store, old, still: true });
    ok(await until(() => shown(p, '#banner')) && h.text('pat') === null && p.asked.join() === 'github,site', 'with no way to get at his old page, nothing goes in his account', [await text(p, '#banner'), h.text('pat'), p.asked]);
    ok(/first\.|u-pat\.local/.test(await kept(p)) && /Hit 5 in a row/.test(await kept(p)), 'and what’s waiting here stays');
    Object.assign(old, { github: 500, site: FILE });   // (GitHub's having a bad day: the site's own copy will do)
    await p.click('#banner ' + A('reload-data'));
    ok(await until(async () => /shots/.test(await text(p, '#view-home'))) && await until(() => h.text('pat') !== null), 'then it’s there', (await text(p, '#view-home')).slice(0, 200));
    const now = h.file('pat');
    ok(JSON.stringify(now.sessions) === JSON.stringify(FILE.sessions) && now.player.name === 'Pat' && !now.player.relationship && now.player.age === 50 && now.was === 'first', 'every shot of it, under the name he signed up with', [now.player, now.was, now.sessions.length]);
    ok(await until(() => h.file('pat').personal_goals.some((x) => x.id === goal.id)), 'and the goal that was waiting', h.file('pat').personal_goals);
    ok(await until(async () => !/an-old-key|second\.bundle|lastPlayer|\.first\./.test(await kept(p))), 'with the old key gone from the phone, and the rest of what it kept', (await kept(p)).match(/.{0,60}(an-old-key|second\.bundle|lastPlayer|\.first\.).{0,60}/g));
    ok(await on(p, 'Pat') && !(await shown(p, '#players')), 'one page, his own', await p.title());
    // one who opens it while the repository's being made private, with the site off for a moment, and has an older copy on his phone
    // (which here is somebody else's shots, so that it can be told from the file); then once it's private, and the site's back
    const KIT = { name: 'Kit', email: 'kit@example.com', password: 'from-before-codes', uid: 'kit', more: { family: 'first', sure: true } }, gap = { github: 404, site: 404 }, r = await phone(b, h, { as: await person(h, KIT), old: gap, still: true, store: { [LS + '.first.bundle']: PEOPLE.text('leo') } });
    ok(await until(() => r.asked.length === 2) && await until(() => shown(r, '#banner')) && !(await until(() => h.text('kit') !== null, 600)), 'a page that can’t be found just now: nothing goes in his account, not a blank one and not the older copy', [r.asked, await text(r, '#banner'), h.text('kit') && h.file('kit').sessions.length]);
    gap.site = FILE;
    await r.reload();
    ok(await until(() => h.text('kit') !== null) && JSON.stringify(h.file('kit').sessions) === JSON.stringify(FILE.sessions) && await until(async () => !(await shown(r, '#banner'))), 'and with GitHub not saying, the site’s own copy goes in', h.text('kit') && h.file('kit').sessions.length);
    await r.close();
    // another phone of his has it from his account, whatever's in the file by now
    FILE.sessions = []; old.github = FILE; h.reads.length = 0;
    const q = await phone(b, h, { as: pat, old, still: true });
    ok(await until(async () => /shots/.test(await text(q, '#view-home'))) && !q.asked.length && h.file('pat').sessions.length === 7, 'after that it’s only ever in his account', [q.asked, h.reads]);
    await q.close(); await p.close();
    // somebody he's let change his page, who was keeping a goal for it from then
    h.share('pat', 'nate', 'change');
    const n = await phone(b, h, { as: await person(h, 'nate'), still: true, store: { [LS + '.first.local']: JSON.stringify({ sessions: [], goals: { added: [{ ...goal, id: 'goal-2026-12-28-8', text: 'Two-putt every green' }], edits: {}, removed: [] } }) } });
    await until(() => shown(n, '#players')); await n.click(A('player', { id: 'u-pat' }));
    ok(await until(() => h.file('pat').personal_goals.some((x) => x.text === 'Two-putt every green')), 'and what somebody else’s phone was keeping for him goes up from there', h.file('pat').personal_goals.map((x) => x.text));
    await n.close();
  },
  // Somebody who picked the wrong one of the old pages as they signed up, put right in the database by whoever runs the site.
  async 'the wrong page from before accounts, put right'(b) {
    const h = hub(), g = h.g, ONE = PEOPLE.file('gus'), TWO = PEOPLE.file('leo'), old = { github: ONE, site: ONE, second: TWO }, ids = (x) => x.sessions.map((s) => s.id).join();
    const IVY = { name: 'Ivy', email: 'ivy@example.com', password: 'from-before-codes', uid: 'ivy', more: { family: 'first', sure: true } }, ivy = await person(h, IVY), says = (was) => g.put('people/ivy', { family: was });
    const at = (who, club) => ({ [`${LS}.${who}.practice`]: JSON.stringify({ club, view: 'range', check: {}, checkAt: 0 }) }), got = (p, k) => p.evaluate((x) => localStorage.getItem(x), LS + k);
    const games = JSON.stringify({ tg: 1, over: [{ id: 'g1', players: [{ id: 'first' }, { id: 'second' }] }] });
    const p = await phone(b, h, { as: ivy, old, still: true, store: Object.assign({ [LS + '.first.seen']: '{"from":"first"}', [LS + '.together']: games }, at('first', '9i'), at('second', '7i')) });
    ok(await until(() => h.text('ivy') !== null) && ids(h.file('ivy')) === ids(ONE) && h.file('ivy').was === 'first', 'the page that was picked went in', h.text('ivy') && h.file('ivy').was);
    ok(/9i/.test(await got(p, '.u-ivy.practice')) && /7i/.test(await got(p, '.second.practice')), 'with what this phone kept for it', await kept(p));
    // (the swings kept here, for either of them)
    const swings = (list) => p.evaluate((put) => new Promise((yes, no) => {
      const r = indexedDB.open('golfTracker.swings', 1);
      r.onupgradeneeded = () => ['swings', 'videos'].forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
      r.onerror = () => no(r.error);
      r.onsuccess = () => { const t = r.result.transaction(['swings'], 'readwrite'), s = t.objectStore('swings'); put.forEach((x) => s.put(x)); const all = s.getAll(); t.oncomplete = () => { r.result.close(); yes(all.result.map((x) => x.id + ' ' + x.player).sort().join()); }; };
    }), list);
    await swings([{ id: 'a', player: 'first', marks: {} }, { id: 'b', player: 'second', marks: {} }]);
    const q = await phone(b, h, { as: ivy, old, still: true, width: 1280, height: 800 });
    ok(await until(async () => /shots/.test(await text(q, '#view-home'))) && ids(JSON.parse(await got(q, '.u-ivy.bundle'))) === ids(ONE), 'on a computer too');
    // put right: what's in the database is all that changes
    says('second'); h.puts.length = 0;
    await p.reload();
    ok(await until(() => h.file('ivy').was === 'second') && ids(h.file('ivy')) === ids(TWO) && h.file('ivy').player.name === 'Ivy', 'once it’s put right, the right one goes in, every shot of it', [h.file('ivy').was, h.file('ivy').player]);
    // (the page opens itself again with it, so it's the last session on Home that says it has)
    const last = `· ${TWO.sessions.slice().sort((x, y) => (x.date < y.date ? -1 : 1)).pop().shots.length} shots`;
    ok(await until(async () => { const x = JSON.parse(await got(p, '.u-ivy.bundle') || '{}'); return x.was === 'second' && ids(x) === ids(TWO) && (await text(p, '#view-home')).includes(last); }, 9000), 'and it’s what this phone shows', await text(p, '#view-home'));
    ok(/7i/.test(await got(p, '.u-ivy.practice')) && /9i/.test(await got(p, '.first.practice')) && await got(p, '.second.practice') === null && /"from":"first"/.test(await got(p, '.u-ivy.seen')), 'what it had kept for it comes back, and what was in the way goes back where it came from', await kept(p));
    ok(JSON.stringify(JSON.parse(await got(p, '.together')).over[0].players) === '[{"id":"first"},{"id":"u-ivy"}]', 'with who was who in the games played here', await got(p, '.together'));
    ok(ids(JSON.parse(await got(p, '.u-ivy.before'))) === ids(ONE), 'and a copy of what was there');
    await tab(p, 'tips'); await p.click(A('practice-view', { view: 'swing' }));
    ok(await until(async () => await swings([]) === 'a u-ivy,b u-ivy'), 'the swings kept here are all on their page', await swings([]));
    ok(h.puts.filter((x) => x.id === 'ivy').length === 1, 'one save, and no more', h.puts);
    await q.reload();
    ok(await until(async () => JSON.parse(await got(q, '.u-ivy.bundle') || '{}').was === 'second') && await until(async () => /shots/.test(await text(q, '#view-home'))) && h.puts.filter((x) => x.id === 'ivy').length === 1, 'the computer has it from the account', h.puts);
    await q.close(); await p.close();
    // somebody who'd picked none of them, with an empty page; and somebody who has shots of their own there by now
    const LOU = { name: 'Lou', email: 'lou@example.com', password: 'from-before-codes', uid: 'lou', more: { family: 'second', sure: true } }, MAX = { ...LOU, name: 'Max', email: 'max@example.com', uid: 'max' };
    const l = await phone(b, h, { as: await person(h, LOU, { player: { name: 'Lou' }, clubs: {}, sessions: [], personal_goals: [] }), old, still: true });
    ok(await until(() => h.file('lou').was === 'second') && ids(h.file('lou')) === ids(TWO), 'an empty page is filled the same way', h.file('lou').was);
    await l.close();
    const own = stranger('Max'), m = await phone(b, h, { as: await person(h, MAX, own), old, still: true });
    ok(await until(async () => /shots/.test(await text(m, '#view-home'))) && !m.asked.length && ids(h.file('max')) === ids(own) && !h.file('max').was, 'one with shots of their own is left alone', [m.asked, h.file('max').was]);
    await m.close();
  },
  async 'an account deleted'(b) {
    const h = hub(), g = h.g, p = await phone(b, h);
    await join(p, h, RAY);
    await courses(p); await p.click(A('crs-star', { id: 'sharp-park' }));
    await has(g, RAY, (f) => (f.my_courses || []).length === 1);
    const uid = g.byEmail(RAY.email).uid;
    h.share(uid, 'gus', 'look'); h.share('leo', uid, 'change');
    await make(p, 'share', 'look');
    await part(p, 'data'); await p.locator('details.more summary', { hasText: 'Delete my account' }).click();
    await p.fill('#acGone', 'not-it-at-all'); await p.click('[data-form="gone"] button[type=submit]');
    ok(await until(() => shown(p, '[data-form="gone"] .ac-say')) && g.users.has(uid) && (await records(g, uid)).length === 6, 'not without his password', [await text(p, '[data-form="gone"] .ac-say'), await records(g, uid)]);
    await p.fill('#acGone', RAY.password);
    await Promise.all([p.waitForEvent('load'), p.click('[data-form="gone"] button[type=submit]')]);
    await p.waitForSelector('.door-card');
    ok(!g.users.has(uid) && !(await records(g, uid)).length && ![...g.docs].some(([x, d]) => /\/codes\//.test(x) && JSON.stringify(d.fields.by).includes(uid)) && !/Ray|example|sharp-park/.test(await kept(p)), 'then it’s gone, with everything in it, whoever could see it and whoever’s he could, from Google and from the phone', [await records(g, uid), (await kept(p)).slice(0, 300)]);
    ok(/everything in it\? This can’t be undone/.test(p.said.join(' ')), 'after being asked', p.said);
    ok(h.text('leo') && h.text('gus'), 'and nobody else’s');
    await p.close();
  },
  async 'the site’s own settings'(b) {
    const h = hub({ config: ACC.CONFIG }), g = h.g, p = await phone(b, h, { own: true });
    ok(await shown(p, '.door-card') && !(await shown(p, '#players')) && !p.google.length, 'as it’s put up, somebody new gets the sign-in page', p.google);
    await join(p, h, RAY);
    await courses(p); await p.click(A('crs-star', { id: 'sharp-park' }));
    const uid = g.byEmail(RAY.email).uid;
    ok(await until(async () => (await records(g, uid)).length === 2, 7000) && p.google.length > 2 && p.google.every((u) => u.includes('key=' + ACC.CONFIG.apiKey) || u.includes(`/projects/${ACC.CONFIG.projectId}/databases/(default)/`)), 'and all he’s asked goes to the site’s own project', p.google);
    await p.close();
  }
};
// What ui-check.js's rules make of a page (found: where anything that breaks them goes), and that it says nothing about how the site's
// kept, or who it began with.
const looker = (p, w, found, names) => async (where) => {
  await p.waitForTimeout(120);
  const r = await p.evaluate(audit, w);
  if (r.scroll > 1) found.push(`${where}: ${r.scroll}px too wide (${r.overflow.slice(0, 2).join(', ')})`);
  ['off', 'small', 'taps', 'contrast'].forEach((k) => r[k].forEach((x) => found.push(`${where}: ${k === 'small' ? 'under 16px' : k} ${x[0]} ${x[1]}`)));
  const m = (names ? /.{0,50}(GitHub|[Dd]ata file|[Ff]amily).{0,30}/ : /.{0,50}(Nate|\bGus\b|\bLeo\b|GitHub|[Dd]ata file|[Ff]amily).{0,30}/).exec(await p.evaluate(() => document.body.innerText));
  if (m) found.push(`${where}: “${m[0]}”`);
};
// Every page as someone new has it: with nothing, with his clubs and courses picked, and with a first session.
[320, 390, 1280].forEach((w) => {
  CHECKS[`every page, ${w} px`] = async (b) => {
    const h = hub(), p = await phone(b, h, { width: w, height: w < 1024 ? 844 : 860, many: 9, still: true }), found = [], look = looker(p, w, found);
    const open = (sel) => p.evaluate((q) => document.querySelectorAll(q).forEach((s) => { if (s.isConnected && s.getClientRects().length && !s.parentElement.open) s.click(); }), sel);
    await look('the sign-in page');
    await p.click('#acGo'); await look('the sign-in page, told what’s missing');
    await p.fill('#acCode', 'K7QM'); await p.fill('#acName', 'X'); await p.fill('#acEmail', 'x@example.com'); await p.fill('#acPass', 'a-long-one'); await p.click('#acGo'); await look('the sign-in page, a code that isn’t one');
    await p.click(A('ac-view', { v: 'in' })); await look('signing in');
    await p.click(A('ac-view', { v: 'forgot' })); await look('a forgotten password');
    await p.fill('#acEmail', RAY.email); await p.click('#acGo'); await until(async () => await text(p, '.door-h') === 'Check your email'); await look('the link’s on its way');
    await p.click(A('ac-view', { v: 'in' })); await p.click(A('ac-view', { v: 'new' }));
    await join(p, h, RAY);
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

// Everything to do with codes, and somebody else's page, one to change and one only to look at, with every part of it open.
[320, 390, 1280].forEach((w) => {
  CHECKS[`every page, codes and somebody else’s, ${w} px`] = async (b) => {
    const h = hub(), g = h.g; h.runs('nate'); h.share('gus', 'nate', 'look');
    g.users.get('leo').name = 'Bartholomew Fitzwilliam-Smythe'; g.put('people/leo', { name: 'Bartholomew Fitzwilliam-Smythe' }); h.share('leo', 'nate', 'change'); h.share('nate', 'leo', 'look');
    const p = await phone(b, h, { as: await person(h, 'nate'), width: w, height: w < 1024 ? 844 : 860, still: true }), found = [], look = looker(p, w, found, true);
    await until(() => shown(p, '#players')); await look('Home, with other people’s pages');
    await make(p, 'let'); await make(p, 'let'); await look('Account, letting somebody in'); await make(p, 'share', 'look'); await make(p, 'share', 'change'); await part(p, 'pages'); await look('Account, sharing'); await picture(p, `${w}-codes`);
    await p.fill('#acPage', 'nonsense'); await p.click('#acPages button[type="submit"]'); await until(() => shown(p, '#acPages .ac-say')); await look('Account, a code that isn’t one');
    for (const [id, what] of [['u-gus', 'to look at'], ['u-leo', 'to change']]) {
      await p.click(A('player', { id })); await until(async () => /shots/.test(await text(p, '#view-home')));
      for (const t of ['home', 'numbers', 'progress', 'sessions', 'tips', 'rounds']) {
        await p.evaluate((x) => { window.location.hash = x; }, t); await p.waitForTimeout(150);
        await look(`somebody’s ${t}, ${what}`);
        await openAll(p); await look(`somebody’s ${t}, ${what}, all open`); await picture(p, `${w}-${id.slice(2)}-${t}`);
        if (t === 'tips') for (const v of ['short', 'drills']) { await p.click(A('practice-view', { view: v })); await openAll(p); await look(`somebody’s Practice, ${v}, ${what}`); }
        if (t === 'sessions' && await shown(p, A('open-session'))) { await p.click(A('open-session')); await openAll(p); await look(`somebody’s session, ${what}`); await p.click(A('close-session')); }
      }
    }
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
