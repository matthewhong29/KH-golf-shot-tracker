#!/usr/bin/env node
// Checks playing with other people (README, "Playing with other people") end to end, with several phones at once in one browser and a
// pretend Firebase (hub.js, tests/cloud.js): the link, from somebody with no account to his name in the game;
// anybody picked on one phone, taking turns with their own clubs and shots; a game with everybody on their own phone, from the start to who won;
// two sharing a phone while somebody else plays from home; no signal; somebody stopping, the game ended, somebody taken out; shots
// hit on somebody else's phone sent home; a real round with one phone keeping everybody's cards, each sent to its player's own page;
// the week's challenge with everybody in it, the same on each one's page; the database without its new rules; and every page of it at three sizes, against ui-check.js's rules. Needs Playwright (preinstalled
// in Claude's cloud sessions).
// Usage: node scripts/friends-check.js [dir for screenshots]
//        (PORT=8874 to choose the port, ONLY=part of a check's name for just those)
'use strict';
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const GROUP = require('../js/group.js'), GM = require('../js/game.js'), C = require('../js/core.js'), BK = require('../js/book.js'), COURSES = require('../js/courses.js'), WEEK = require('../js/week.js');
const { audit } = require('./ui-check.js'), { hub, until, again, firebase, person, stranger, together, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3';
const FONTS = /fonts\.(googleapis|gstatic)\.com|ytimg/;
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 700)}`}`); } }

// The people: hub.js's three (Nate makes the link; Gus joins; Leo doesn't, but his page is shared with Nate), and two more.
const RAY = { name: 'Ray Park', email: 'ray@example.com', password: 'fairway-nine', uid: 'ray' }, SUE = { name: 'Sue', email: 'sue@example.com', password: 'birdie-putts', uid: 'sue' };
const rays = () => [RAY, stranger(RAY.name)], sues = () => [SUE, stranger(SUE.name)];

// A phone (or a computer) with its own storage: x, who's signed in on it (a person above, or nobody). at: what time it is there.
async function phone(browser, h, x, { width = 390, height = 844, go = '', store = {}, at = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: OUT ? 2 : 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, reducedMotion: 'reduce' });
  const p = await ctx.newPage(), errors = [], said = [], hosts = new Set(), sent = [];
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  ctx.on('request', (r) => { if (/^https?:/.test(r.url())) hosts.add(new URL(r.url()).hostname); });
  await ctx.route(FONTS, (r) => r.abort());
  await firebase(ctx, h, Object.assign(p, { sent }));
  await ctx.addInitScript((c) => { window.GOLF_ACCOUNTS = c; }, CONFIG);
  const first = Object.assign(x ? { [LS + '.account']: JSON.stringify(x.box) } : {}, store);
  await ctx.addInitScript((s) => { if (window.location.protocol === 'http:' && !localStorage.getItem('check.filled')) { localStorage.setItem('check.filled', '1'); Object.keys(s).forEach((k) => localStorage.setItem(k, s[k])); } }, first);
  if (at) await p.clock.install({ time: new Date(at) });
  await p.goto(BASE + go);
  await p.waitForFunction(() => document.querySelector('main') && document.body.innerText.length > 40);
  return Object.assign(p, { errors, said, hosts, sent, x, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const flat = (t) => t.replace(/\s+/g, ' ').trim();
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then(flat).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map(flat));
const shown = (p, q) => p.locator(q).first().isVisible().catch(() => false);
const pressed = (p, q) => p.locator(q + '[aria-pressed="true"]').allTextContents().then((l) => l.map(flat));
const tab = (p, id) => p.click(`nav.tabs [data-tab="${id}"]`);
const picture = async (p, name) => { if (OUT) { await p.waitForTimeout(80); await p.screenshot({ path: path.join(OUT, `friends-${name}.png`), fullPage: true }); } };
const page = (p) => p.evaluate(() => { const s = [...document.querySelectorAll('main > section.view')].find((x) => !x.hidden); return s ? s.innerText.replace(/\s+/g, ' ') : ''; });
const kept = (p, id, kind) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), `${LS}.${id}.${kind}`);
// The page looks again now, as it does by itself every so often (and when it comes back on screen).
const look = (p) => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const fresh = async (p, hash = '') => { await p.goto('about:blank'); await p.goto(BASE + hash); await p.waitForFunction(() => document.querySelector('main') && document.body.innerText.length > 40); };
const sees = (p, re, ms) => until(async () => { if (re.test(await page(p))) return true; await look(p); await p.waitForTimeout(150); return false; }, ms || 9000);
// The game's setup: a new round, with who's playing at the top.
async function setup(p, holes) {
  await tab(p, 'game');
  if (await shown(p, A('gm-new')) && !(await shown(p, '#tgBox .tg-setup'))) await p.click(A('gm-new'));
  await p.waitForSelector('#tgBox .tg-setup');
  if (holes) { await p.click(A('gm-set', { k: 'holes', v: holes === 1 ? 'one' : holes })); if (holes === 1) await p.click(A('gm-set', { k: 'one', v: 3 })); }
}
// Just these players, in this order. how: 'own', each on their own phone.
async function pick(p, want, how) {
  const tap = (n) => p.click(`#tgBox ${A('tg-who')}:text-is("${n}")`);
  for (const n of await pressed(p, '#tgBox ' + A('tg-who'))) await tap(n);
  for (const n of want) await tap(n);
  if (how) await p.click('#tgBox ' + A('tg-how', { v: how }));
}
// The rest of it, behind its tap: the turns, the game, and the strokes each one gets.
async function rules(p) { if (!(await shown(p, '#tgBox .tg-list'))) await p.click('#tgBox [data-more="tg-rules"] > summary'); }
const up = (p) => text(p, '.gm-who');
// The hole that's up on this phone: picked up (double par), then on.
async function pickUp(p, more = {}) {
  if (await shown(p, A('tg-go'))) await p.click(A('tg-go'));
  await p.waitForSelector('#game', { timeout: 30000 });
  if (more.look) await more.look();
  await p.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); });
  await p.click(A('gm-pickup'));
  if (more.done) await more.done();
  await p.click(A('gm-next'));
}
// A swing on the pad: down in 0.75 s and up through the ball in 0.25 s.
async function swing(p) {
  await p.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); });
  await p.waitForSelector('.gm-pad-c');
  await p.evaluate(() => document.querySelector('.gm-pad-c').scrollIntoView({ block: 'center' }));
  const r = await p.locator('.gm-pad-c').boundingBox(), x = r.x + r.width / 2, y = r.y + 54;
  await p.mouse.move(x, y); await p.mouse.down();
  for (let k = 1; k <= 14; k++) { await p.mouse.move(x, y + 100 * k / 14); await p.waitForTimeout(53); }
  for (let k = 1; k <= 6; k++) { await p.mouse.move(x, y + 100 - 130 * k / 6); await p.waitForTimeout(41); }
  await p.mouse.up();
}
// A real round on the Rounds tab, with these players' cards on this phone too (their ids), up to its first hole.
async function round(p, who, { course = 'sharp-park', holes = 'front' } = {}) {
  await tab(p, 'rounds');
  if (await shown(p, A('bk-fam-back'))) await p.click(A('bk-fam-back'));
  if (!(await shown(p, '.bk-setup'))) await p.click(A('bk-new'));
  for (const id of who) await p.click(`.bk-setup ${A('bk-pick', { v: id })}`);
  await p.click(A('bk-set', { k: 'course', v: course })); await p.click(A('bk-set', { k: 'holes', v: holes }));
  await p.click(A('bk-start'));
  await p.waitForSelector('.bk-page');
}
// Everybody's scores and putts from the hole at `from` (0 is the first): { [id]: [[score, putts], …] }.
async function marks(p, want, from = 0) {
  for (let i = 0; i < Math.max(...Object.values(want).map((l) => l.length)); i++) {
    await p.click(A('bk-hole', { i: from + i }));
    for (const id of Object.keys(want)) if (want[id][i]) { await p.click(A('bk-said', { id, v: want[id][i][0] })); await p.click(A('bk-sput', { id, v: want[id][i][1] })); }
  }
}
const M9 = [[4, 2], [4, 1], [3, 1], [5, 2], [3, 2], [6, 2], [5, 2], [4, 2], [5, 2]], R9 = [[5, 2], [5, 2], [6, 2], [7, 3], [4, 2], [6, 2], [5, 1], [5, 3], [6, 2]], sum = (l, k = 0) => l.reduce((t, x) => t + x[k], 0);
// What's in his account now: his rounds.
const saved = async (x) => (JSON.parse((await x.acc.getFile()).text).stat_book_rounds || []);
const simmed = async (x) => (JSON.parse((await x.acc.getFile()).text).game_rounds || []);   // (and the ones from the Game)
const scores = (r) => r.cards.filter((c) => BK.holeParts(c).done).map((c) => [BK.scoreOf(c), c.putts]);
const recs = async (g, what) => (await g.records()).filter((n) => what.test(n));
const rec = (g, end) => { const d = [...g.docs.entries()].find(([n]) => n.endsWith(end)); return d ? Object.fromEntries(Object.entries(d[1].fields).map(([k, f]) => [k, Object.values(f)[0]])) : null; };

const CHECKS = {
  async 'a link, from nobody to a name in the game'(b) {
    const h = hub(), g = h.g; h.runs('nate'); h.share('leo', 'nate', 'change');
    const nate = await person(h, 'nate'), gus = await person(h, 'gus'), m = await phone(b, h, nate);
    // Nate makes his link, on Account
    await m.click('#acBtn');
    ok(/Who you play with/.test(await text(m, '#fold-ac-with > summary')) && /Nobody yet/.test(await text(m, '#fold-ac-with > summary')), 'Account says who he plays with: nobody yet', await text(m, '#fold-ac-with > summary'));
    await m.click('#fold-ac-with > summary');
    ok(/can see each other’s name, clubs, range shots and handicap index/.test(await text(m, '#acWith')), 'it says what they’ll all see before there’s a link', await text(m, '#acWith'));
    await picture(m, 'account-before');
    await m.click(A('fr-make'));
    ok(await until(() => shown(m, '.fr-url')), 'a link’s made', await text(m, '#acWith'));
    const link = await text(m, '.fr-url'), gid = (/#join=([A-Za-z0-9]{24})$/.exec(link) || [])[1];
    ok(!!gid && link.startsWith(BASE) && (await recs(g, /^groups\/[^/]+$/)).join() === 'groups/' + gid, 'to this site, with the group’s own letters', [link, await g.records()]);
    await picture(m, 'account-link');
    // Ray taps it: he's never been here, so he needs the code Nate told him too
    const r = await phone(b, h, null, { go: '#join=' + gid }), code = (await nate.acc.makeCode('join')).code;
    ok(await shown(r, '.door-card') && /You’ve been invited to play golf together/.test(await text(r, '.door-join')) && !/join=/.test(r.url()), 'somebody new gets the sign-in page, which says he’s been invited, and the link’s out of the address', [await text(r, '.door-join'), r.url()]);
    await picture(r, 'door');
    ok(await shown(r, '#acCode') && /Ask whoever told you about the site for one/.test(await text(r, '.door-card')), 'with somewhere for the code that lets him in', await text(r, '.door-card'));
    await r.fill('#acCode', code); await r.fill('#acName', RAY.name); await r.fill('#acEmail', RAY.email); await r.fill('#acPass', RAY.password);
    await Promise.all([r.waitForEvent('load'), r.click('#acGo')]);
    ok(await until(() => shown(r, A('jn-go'))) && await shown(r, '#view-game') && /Play golf with Nate\?/.test(await text(r, '.jn')), 'signed up, he’s asked to join, on the Game tab', [await text(r, '.jn'), r.url()]);
    ok(!/Gus|Leo|GitHub/.test(await page(r)), 'with nothing about anybody who hasn’t joined');
    await picture(r, 'invited');
    await tab(r, 'home');
    ok(await shown(r, '#view-home ' + A('jn-go')), 'and on Home');
    await r.click('#view-home ' + A('jn-go'));
    ok(await until(async () => !(await shown(r, '#view-home .jn'))) && (await recs(g, /groups\/.+\/people\/[^/]+$/)).length === 2, 'he taps Join, and he’s in', await g.records());
    await setup(r);
    ok((await all(r, '#tgBox ' + A('tg-who'))).join() === 'Ray,Nate', 'he can pick Nate', await all(r, '#tgBox ' + A('tg-who')));
    // Gus's phone, with the page open on Home already
    const d = await phone(b, h, gus);
    await d.evaluate((x) => { window.location.hash = 'join=' + x; }, gid);
    ok(await until(() => shown(d, '#view-game ' + A('jn-go'))) && !/join=/.test(d.url()), 'somebody opens it in a page that’s open already: the same question', [await page(d), d.url()]);
    await d.click('#view-game ' + A('jn-go'));
    ok(await until(async () => (await all(d, '#tgBox ' + A('tg-who'))).join() === 'Gus,Nate,Ray'), 'in, with everybody who’s in it there to pick, and not Leo', await all(d, '#tgBox ' + A('tg-who')));
    await picture(d, 'joined');
    // back on Nate's
    await fresh(m, '#game');
    await setup(m);
    ok(await until(async () => (await all(m, '#tgBox ' + A('tg-who'))).join() === 'Nate,Leo,Gus,Ray'), 'Nate can pick all of them, and Leo, who’s shared his page with him', await all(m, '#tgBox ' + A('tg-who')));
    await m.click('#acBtn'); if (!(await shown(m, '#acWith'))) await m.click('#fold-ac-with > summary');
    ok((await all(m, '.fr-list li > span')).join() === 'Gus,Ray Park' && (await all(m, A('fr-out'))).length === 2, 'and Account lists who’s joined', await all(m, '.fr-list li'));
    await picture(m, 'account-joined');
    // the same link again, on a phone that's in it
    await fresh(d, '#join=' + gid);
    ok(!(await shown(d, A('jn-go'))) && !/join=/.test(d.url()) && !(await d.evaluate((k) => localStorage.getItem(k), LS + '.join')), 'the same link again asks him nothing', await page(d));
    // one that was cut short, and one that's gone
    await fresh(d, '#join=' + gid.slice(0, 9));
    ok(await until(() => shown(d, '.jn')) && /cut short/.test(await text(d, '.jn')), 'a link cut short says so', await text(d, '.jn'));
    await d.click('#view-game ' + A('jn-no'));
    await fresh(d, '#join=' + 'a'.repeat(24));
    ok(await until(async () => /doesn’t work any more/.test(await text(d, '.jn'))), 'and so does one that’s gone', await text(d, '.jn'));
    await picture(d, 'gone');
    await d.click('#view-game ' + A('jn-no'));
    ok(!(await shown(d, '.jn')), 'and it goes when he says so');
    ok([...r.hosts, ...d.hosts].every((x) => /^(localhost|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firestore\.googleapis\.com|fonts\.(googleapis|gstatic)\.com|i\.ytimg\.com)$/.test(x)), 'nothing goes anywhere else', [...r.hosts, ...d.hosts]);
    await m.close(); await r.close(); await d.close();
  },

  async 'anybody, on one phone'(b) {
    const h = hub(), g = h.g, file = stranger(RAY.name); h.share('leo', 'nate', 'change');
    const { people: [nate, ray] } = await together(h, ['nate', [RAY, file]]), m = await phone(b, h, nate);
    const rid = 'u-' + ray.uid;
    await setup(m, 1);
    ok(await until(async () => (await all(m, '#tgBox ' + A('tg-who'))).join() === 'Nate,Leo,Ray'), 'he can pick whoever’s shared a page with him, and anybody who’s joined', await all(m, '#tgBox ' + A('tg-who')));
    ok((await pressed(m, '#tgBox ' + A('tg-who'))).join() === 'Nate' && /^Just you\. Tap anyone who’s playing with you\.$/.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Tee off' && !(await shown(m, A('tg-how'))), 'it’s just him until he taps somebody', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await picture(m, 'one-phone-alone');
    ok(await until(async () => !(await m.locator('#tgBox ' + A('tg-who') + '[disabled]').count())), 'everyone’s clubs are here', await text(m, '#tgBox'));
    await m.click(`#tgBox ${A('tg-who')}:text-is("Ray")`);
    ok(/You take turns on this screen, a shot each: Nate, then Ray off the tee, then whoever’s furthest from the hole\./.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Tee off together' && (await pressed(m, A('tg-how'))).join() === 'All on this screen' && !(await shown(m, A('tg-here'))), 'one tap, and it says how it goes, on this screen', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await picture(m, 'one-phone');
    const his = GM.playPools(file.sessions, null, null, (l) => C.recentSessions(l)), n = Object.keys(his).length;
    await rules(m);
    ok(new RegExp(`Ray ?${n} clubs`).test(await text(m, '#tgBox .tg-list')) && (await pressed(m, A('tg-turns'))).join() === 'A shot each', 'the rest’s behind a tap: Ray’s clubs are his own', [n, await text(m, '#tgBox .tg-list')]);
    await m.click(A('tg-str', { v: rid, d: 1 }));
    ok(/Ray gets 1 stroke/.test(await text(m, '#tgBox .note')), 'a stroke for him, and it says so', await text(m, '#tgBox .note'));
    await picture(m, 'one-phone-rules');
    await m.click(A('tg-start'));
    ok(await until(async () => await up(m) === 'Nate', 30000) && await shown(m, '#game') && (await pressed(m, A('tg-up'))).join() === 'Nate', 'they tee off, Nate first', await page(m));
    await swing(m);
    ok(await until(() => shown(m, A('tg-turn')), 15000) && await text(m, A('tg-turn')) === 'Ray’s turn' && !(await shown(m, '.gm-pad-c')), 'one shot, and it’s Ray’s turn', await page(m));
    await picture(m, 'one-phone-turn');
    await m.click(A('tg-turn'));
    ok(await until(async () => await up(m) === 'Ray') && /Ray, you’re up/.test(await text(m, '.gm-msg')) && /You get 1 stroke on this hole\./.test(await text(m, '.gm-msg')), 'his go, with where Nate’s got to and the stroke he gets', await text(m, '.gm-msg'));
    const clubs = await all(m, '[data-change="gm-club"] option, #game .gm-clubs .chip'), want = Object.keys(his).map((c) => [c, String(Math.round(GM.planYds(his[c])))]);
    ok(want.length === n && want.every(([c, y]) => clubs.some((t) => (t.indexOf(c) === 0 || t.indexOf(C.clubName(c)) === 0) && t.slice(c.length).indexOf(y) >= 0)), 'with his own clubs, and how far he hits each', [want, clubs]);
    await picture(m, 'one-phone-ray');
    await swing(m);
    // both off the tee: whoever's the furthest from the hole (the same one again has no button: he's up already)
    const far = async () => { const t = JSON.parse(await m.evaluate((k) => localStorage.getItem(k), LS + '.together')).match; return t.players.map((q) => ({ name: q.name, far: (q.round.cards[t.hole].shots.slice(-1)[0] || {}).left })); };
    ok(await until(async () => (await far()).every((x) => x.far > 0) && (await shown(m, A('tg-turn')) || await shown(m, '.gm-pad-c')), 15000), 'both of them are off the tee', await far());
    const [a, c] = await far(), next = c.far > a.far ? 'Ray' : 'Nate', on = async () => await shown(m, A('tg-turn')) ? (await text(m, A('tg-turn'))).replace('’s turn', '') : await up(m);
    ok(await on() === next, 'then it’s whoever has the farthest to go', [await far(), await on()]);
    // Leo's not in it, and somebody can't hit just now: a tap on the other's name
    ok(/^Nate\d+ (yds|ft),Ray\d+ (yds|ft)$/.test((await all(m, A('tg-up'))).join()) && /Tap a name to switch/.test(await text(m, '.gm-controls')), 'whose turn: only who’s playing, with how far each has left', await all(m, A('tg-up')));
    const [first, other] = next === 'Ray' ? [rid, 'u-nate'] : ['u-nate', rid], called = (id) => (id === rid ? 'Ray' : 'Nate'), chips = async () => (await all(m, A('tg-up'))).join();
    await m.click(A('tg-up', { v: other }));
    ok(await until(async () => await up(m) === called(other) && !(await shown(m, A('tg-turn')))) && new RegExp(called(first) + 'skipped').test(await chips()), 'a tap on the other’s name and it’s theirs, with whoever it was skipped', [await chips(), await page(m)]);
    await m.click(A('tg-up', { v: first }));
    ok(await until(async () => await up(m) === called(first)) && !/skipped/.test(await chips()), 'a tap on that one brings them back, with nobody skipped', [await chips(), await page(m)]);
    if (first !== rid) await m.click(A('tg-up', { v: rid }));
    ok(await until(async () => await up(m) === 'Ray'), 'Ray’s turn', await page(m));
    await m.click(A('gm-pickup'));
    ok(await until(async () => /Nate/.test(await text(m, A('gm-next')))), 'he picks up, and it’s Nate’s', await text(m, '.gm-controls'));
    await m.click(A('gm-next'));
    ok(await until(async () => await up(m) === 'Nate') && await m.locator(A('tg-up', { v: rid })).isDisabled(), 'who plays on by himself', await page(m));
    await pickUp(m);
    ok(await until(() => shown(m, A('tg-next'))) && /Nate/.test(await page(m)) && /Ray/.test(await page(m)), 'the hole’s scores', await page(m));
    await m.click(A('tg-next'));
    ok(await until(() => shown(m, A('tg-again'))) && /Ray wins/.test(await page(m)), 'then the results: Ray by his stroke', await page(m));
    await picture(m, 'one-phone-over');
    ok(/Ray’s round stays on this device, and doesn’t count for records\. Next time it will, if Ray shares a page with you to change/.test(await page(m)), 'Ray’s own round isn’t one this phone can save for him, and it says so', await page(m));
    ok(await until(async () => (await simmed(nate)).length === 1, 9000) && (await simmed(nate))[0].with.join() === 'Ray', 'Nate’s is in his account', await simmed(nate));
    ok(!(await recs(g, /games/)).length && !('game_rounds' in JSON.parse((await ray.acc.getFile()).text)), 'and none of it went anywhere else');
    // again: the same two, still picked; then one of the others on their own
    await m.click(A('tg-again'));
    ok((await pressed(m, '#tgBox ' + A('tg-who'))).join() === 'Nate,Ray' && /Ray won/.test(await text(m, '#fold-tg-past > summary')), 'Play again keeps who’s playing, and the game’s among the games together', [await text(m, '#tgBox'), await text(m, '#fold-tg-past > summary')]);
    await pick(m, ['Leo']);
    ok(/^Just Leo, with Leo’s own clubs and shots\.$/.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Tee off as Leo', 'or it’s just Leo', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await m.click(A('tg-start'));
    ok(await until(async () => await up(m) === 'Leo', 30000) && !(await shown(m, A('tg-up'))), 'with nobody to take turns with', await page(m));
    await pickUp(m);
    ok(await until(() => shown(m, A('tg-again'))) && /Round over/.test(await page(m)) && /Leo, \+3/.test(await page(m)), 'and his score at the end', await page(m));
    await m.click(A('tg-again')); if (!(await shown(m, '#fold-tg-past .gm-rounds'))) await m.click('#fold-tg-past > summary');
    ok(/Leo/.test(await text(m, '#fold-tg-past .gm-rounds li')) && await until(() => (h.file('leo').game_rounds || []).length === 1, 9000) && (await simmed(nate)).length === 1, 'it’s among the games on this phone, and in Leo’s own rounds (his page is one Nate can change), not in Nate’s', [await text(m, '#fold-tg-past .gm-rounds'), h.file('leo').game_rounds]);
    await m.evaluate((k) => { const t = JSON.parse(localStorage.getItem(k)); t.last.day = '2026-01-01'; localStorage.setItem(k, JSON.stringify(t)); }, LS + '.together');
    await fresh(m, '#game');
    ok((await pressed(m, '#tgBox ' + A('tg-who'))).join() === 'Nate' && await text(m, '#tgGo') === 'Tee off', 'the next day it’s just him again', await text(m, '#tgBox'));
    await m.close();
    // what Ray's own phone puts up for the others, and what it doesn't
    const r = await phone(b, h, ray), mine = [...g.docs.keys()].find((k) => k.endsWith('/people/' + ray.uid) && /\/groups\//.test(k)), was = JSON.stringify(g.docs.get(mine));
    ok(await until(() => r.sent.some(([, u, body]) => /commit/.test(u) && body.indexOf('/groups/') > 0)), 'his own phone puts his newest up', r.sent.map((x) => x[1]));
    const now = JSON.stringify(g.docs.get(mine)), sent = r.sent.map((x) => x[2]).join();
    ok(!/secret|ray@example/i.test(now + was) && /Ray Park/.test(now) && !/A secret/.test(sent), 'with none of his goals, notes or email in it', now.slice(0, 300));
    await r.close();
  },

  async 'everybody on their own phone'(b) {
    const h = hub(), g = h.g; h.share('leo', 'nate', 'change'); h.share('gus', 'nate', 'look');   // (Gus's page is one Nate can open too)
    const { gid, people: [nate, gus, ray] } = await together(h, ['nate', 'gus', rays()]), m = await phone(b, h, nate), rid = ray.id;
    await setup(m, 1);
    await pick(m, ['Gus', 'Nate', 'Ray'], 'own');
    ok(/You each play on your own phone or computer, at the range or at home/.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Start the game', 'each on their own phone, it says how that goes', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await rules(m);
    ok(/Gus ?On their own phone/.test(await text(m, '#tgBox .tg-list')) && /Nate ?On this phone/.test(await text(m, '#tgBox .tg-list')) && !(await shown(m, A('tg-turns'))), 'and who plays where, with no turns to take', await text(m, '#tgBox'));
    await m.click('#tgBox ' + A('tg-str', { v: rid, d: 1 }));
    await picture(m, 'own-setup');
    await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')) && /Your game with Gus and Ray/.test(await page(m)) && /Ray hasn’t started yet · gets 1 stroke/i.test(await page(m)), 'it’s made, and says who’s in it', await page(m));
    await picture(m, 'own-ready');
    const games = await recs(g, /groups\/.+\/games\//), at = '/games/' + games[0].split('/games/')[1], card = (k) => GROUP.readCard((rec(g, at) || {})['c' + k]);
    ok(games.length === 1 && games[0].indexOf('groups/' + gid) === 0, 'one record of it, in their group', games);
    // Ray's phone: it's on his Home when he opens it
    const r = await phone(b, h, ray);
    ok(await until(() => shown(r, '#view-home .og')) && /Nate started a game with you/.test(await text(r, '#view-home .og')) && /Hole 3 at TPC Harding Park, stroke play/.test(await text(r, '#view-home .og')), 'Ray finds it on Home', await text(r, '#view-home'));
    ok(!/Leo|GitHub/.test(await page(r)), 'with nothing about anybody who hasn’t joined', await page(r));
    await picture(r, 'own-home');
    await r.click('#view-home ' + A('og-go'));
    ok(await until(() => shown(r, '.og-ready')) && /Nate’s game/.test(await page(r)) && /Gus/.test(await page(r)), 'whose it is and who’s in it', await page(r));
    await picture(r, 'own-invited');
    await r.click(A('og-play'));
    await r.waitForSelector('#game', { timeout: 30000 });
    ok(!(await shown(r, '.gm-who')) && !(await shown(r, A('tg-go'))) && /Gus and Nate haven’t started yet/.test(await text(r, '#tgOthers')), 'straight onto the tee: no phone to pass, and a line about the others', [await text(r, '#tgOthers')]);
    await swing(r);
    ok(await until(async () => (await kept(r, rid, 'online')).games[at.slice(7)].players.find((p) => p.here).round.cards[0].strokes > 0, 12000), 'he hits one of his own shots', await text(r, '.gm-status'));
    const seat = rec(g, at).p0 === ray.uid ? 0 : rec(g, at).p1 === ray.uid ? 1 : 2;
    ok(await until(() => card(seat).h.some((x) => x.s > 0), 9000), 'and it goes up', rec(g, at));
    ok(await sees(m, /Ray Hole 3, 1 stroke, \d+ (yds|ft) to go/i), 'Nate sees where he is', await page(m));
    await picture(m, 'own-ready-later');
    await r.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); });
    await until(async () => { if (await r.locator(A('gm-pickup')).isEnabled().catch(() => false)) return true; return false; }, 15000);
    await picture(r, 'own-hole');
    await r.click(A('gm-pickup')); await r.click(A('gm-next'));
    ok(await until(async () => /You’ve finished/.test(await page(r))) && /Still playing: Gus and Nate|Still playing: Nate and Gus/.test(await page(r)), 'done, he sees who’s still playing', await page(r));
    await picture(r, 'own-finished');
    // Gus's, which was open on Home all along: it turns up by itself
    const d = await phone(b, h, gus);
    ok(await until(() => shown(d, '#view-home .og')) && /Nate started a game with you/.test(await text(d, '#view-home .og')), 'Gus finds it too, from Nate', await text(d, '#view-home .og'));
    await d.click('#view-home ' + A('og-go')); await d.click(A('og-play'));
    await pickUp(d, { look: async () => ok(/Ray finished/.test(await text(d, '#tgOthers')), 'Ray’s finished, it says as he plays', await text(d, '#tgOthers')) });
    ok(await until(async () => /You’ve finished/.test(await page(d))) && /Still playing: Nate/.test(await page(d)), 'then he’s done', await page(d));
    await d.click('nav.tabs [data-tab="home"]');
    ok(/You’ve finished/.test(await text(d, '#view-home .og')) && /Nate hasn’t started yet/.test(await text(d, '#view-home .og')), 'Home says how it stands', await text(d, '#view-home .og'));
    // and Nate last, so it's over the moment he's done
    const seat2 = [0, 1, 2].find((k) => rec(g, at)['p' + k] === gus.uid);
    ok(await until(() => card(seat2).h.some((x) => x.d)), 'Gus’s card’s up');
    await m.click(A('og-play'));
    await pickUp(m);
    ok(await until(() => shown(m, '.tg-over'), 3500) && /Ray wins/.test(await page(m)), 'the last to finish sees who won at once', await page(m));
    await picture(m, 'own-over');
    ok(await sees(r, /Ray wins/) && await shown(r, '.tg-over'), 'and it comes up on Ray’s, waiting there', await page(r));
    await fresh(d);
    ok(await until(async () => /is over/.test(await text(d, '#view-home .og'))) && /Ray won/.test(await text(d, '#view-home .og')), 'and on Gus’s Home, next time he looks', await text(d, '#view-home .og'));
    await picture(d, 'own-home-over');
    await d.click('#view-home ' + A('og-go'));
    ok(/Ray wins/.test(await page(d)), 'with the results a tap away', await page(d));
    // the same on every phone, and in everyone's rounds
    const cards = await Promise.all([m, r, d].map((p) => all(p, '.tg-over .tg-card tbody td')));
    ok(cards.every((x) => x.slice(1).map((t) => t.replace(/\D.*/, '')).sort().join() === cards[0].slice(1).map((t) => t.replace(/\D.*/, '')).sort().join()), 'the same card on all of them', cards);
    await until(async () => (await Promise.all([nate, ray, gus].map(simmed))).every((x) => x.length === 1), 9000);
    const hist = await Promise.all([nate, ray, gus].map(simmed));
    ok(hist.every((x) => x.length === 1 && x[0].scores.length === 1 && x[0].with.length === 2 && x[0].id === hist[0][0].id), 'and one round each in their own accounts, saying who with, all under the one id', hist);
    await d.click(A('tg-again'));
    ok(await shown(d, '#tgBox .tg-setup') && !(await shown(d, '.og')), 'then it’s put away');
    await d.click('#fold-tg-past > summary');
    ok(/Ray won/.test(await text(d, '#fold-tg-past .gm-rounds')), 'and it’s among the games together', await text(d, '#fold-tg-past'));
    await fresh(d);
    await d.waitForTimeout(400);
    ok(!(await shown(d, '.og')), 'and it doesn’t come back');
    await m.close(); await r.close(); await d.close();
  },

  async 'two sharing a phone, one at home with no signal'(b) {
    const h = hub(), g = h.g; h.share('leo', 'nate', 'change');
    const { people: [nate, ray] } = await together(h, ['nate', rays()]), m = await phone(b, h, nate), rid = ray.id;
    await setup(m, 'front');
    await pick(m, ['Nate', 'Leo', 'Ray'], 'own');
    await rules(m);
    ok(/Leo ?On this phone/.test(await text(m, '#tgBox .tg-list')) && (await all(m, '#tgBox ' + A('tg-here'))).join() === 'Ray' && /Leo hasn’t joined with your link, so plays on this one/.test(await text(m, '#tgBox')), 'Leo hasn’t joined, so he plays on this one', await text(m, '#tgBox'));
    await m.click('#tgBox ' + A('tg-here'));
    ok(await m.locator(A('tg-start')).isDisabled() && /Everyone’s sharing this phone, so pick All on this screen/.test(await text(m, '#tgGo')), 'with everybody on this phone, that’s a game on this screen', await text(m, '#tgGo'));
    await m.click('#tgBox ' + A('tg-here')); await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')) && /How you’ll all hit/.test(await page(m)), 'on', await page(m));
    await m.click(A('og-play'));
    await m.waitForSelector('#game', { timeout: 30000 });
    ok(await up(m) === 'Nate' && (await all(m, A('tg-up'))).join() === 'Nate,Leo', 'the two of them take turns on this one', [await up(m), await all(m, A('tg-up'))]);
    await swing(m);
    ok(await until(async () => await text(m, A('tg-turn')) === 'Leo’s turn', 15000) && /Ray hasn’t started yet/.test(await text(m, '#tgOthers')), 'a shot each, with a line about Ray', await page(m));
    await picture(m, 'share-turn');
    await m.click(A('tg-turn'));
    await until(async () => await up(m) === 'Leo');
    await pickUp(m);
    ok(await until(async () => await up(m) === 'Nate'), 'Leo picks up, and Nate plays on', await page(m));
    await pickUp(m);
    ok(await until(() => shown(m, A('tg-next'))) && /Ray Not there yet/.test(await page(m)), 'the hole’s scores: Ray isn’t there yet, and nobody waits for him', await page(m));
    await picture(m, 'share-hole');
    // at home: he starts, loses his signal, and plays on
    const r = await phone(b, h, ray, { go: '#game' }), games = await recs(g, /groups\/.+\/games\//), at = '/games/' + games[0].split('/games/')[1], seat = [0, 1, 2].find((k) => rec(g, at)['p' + k] === ray.uid), his = () => GROUP.readCard(rec(g, at)['c' + seat]).h.filter((x) => x.d).length;
    ok(await until(() => shown(r, '#view-game .og')) && await shown(r, A('gm-start')), 'a game that’s waiting doesn’t take the Game tab over', await page(r));
    await r.click('#view-game ' + A('og-go')); await r.click(A('og-play'));
    await r.waitForSelector('#game', { timeout: 30000 });
    await until(() => GROUP.readCard(rec(g, at)['c' + seat]).on === 1);
    await r.context().setOffline(true); r.offline = true;
    await pickUp(r);
    ok(await until(() => shown(r, A('tg-next'))) && /Ray 8/.test(await page(r)), 'the hole’s scores with no signal', await page(r));
    await r.click(A('tg-next')); await pickUp(r); await r.click(A('tg-next'));
    ok((await kept(r, rid, 'online')).games[at.slice(7)].players[seat].round.cards.filter((c) => c.done).length === 2 && his() === 0, 'he plays on, and it’s kept on his phone', his());
    r.offline = false; await r.context().setOffline(false);
    ok(await until(() => his() === 2), 'then it goes up, with a signal', rec(g, at));
    ok(await sees(m, /Ray On the tee at hole 3 \+8/i), 'and Nate sees it', await page(m));
    // closed and opened again, he's back where he was
    await fresh(r); await tab(r, 'home');
    ok(await until(async () => /You’re on hole 3/.test(await text(r, '#view-home .og'))), 'opened again: Home says where he’s got to', await text(r, '#view-home .og'));
    await tab(r, 'game');
    ok(await until(() => shown(r, '#game'), 20000) && /Hole 3/.test(await text(r, '.gm-title')) && /after 1 hole/.test(await text(r, '#tgOthers')), 'and the Game tab goes straight back into it', [await text(r, '.gm-title'), await text(r, '#tgOthers')]);
    // he leaves; the two of them play on, and Nate ends it
    await r.click(A('tg-quit'));
    ok(/Leave the game\? The others play on without you\. Your 2 holes go in Your rounds/.test(r.said.pop()) && await shown(r, '#tgBox .tg-setup') && !(await shown(r, '.og')), 'he leaves it', [r.said, await page(r)]);
    await until(async () => (await simmed(ray)).length === 1, 9000);
    const left = await simmed(ray);
    ok(left.length === 1 && left[0].scores.length === 2 && left[0].holes.length === 9 && await until(() => rec(g, at)['x' + seat] === true), 'his two holes are in his rounds, and the others are told', [left, rec(g, at)]);
    ok(await sees(m, /Ray stopped after 2 holes/), 'Nate’s says he stopped', await page(m));
    await m.click(A('tg-next')); await pickUp(m); await pickUp(m);
    ok(await until(async () => /Hole 2/.test(await text(m, '.gm-title')) && await shown(m, A('tg-next'))) && !/Not there yet/.test(await page(m)), 'they play on', await page(m));
    await m.click(A('tg-quit'));
    ok(/End the game for everyone\? The 2 holes everyone has finished count/.test(m.said.pop()) && /Game ended/.test(await page(m)) && /Nate and Leo tie/.test(await page(m)) && /Ray stopped after 2 holes/.test(await page(m)), 'he ends it: the two of them tie', [m.said, await page(m)]);
    await picture(m, 'share-over');
    ok(await until(() => rec(g, at).over === true), 'for everybody');
    await until(async () => (await simmed(nate)).length === 1 && (h.file('leo').game_rounds || []).length === 1, 9000);
    const his2 = await simmed(nate), leos = h.file('leo').game_rounds || [];
    ok(his2.length === 1 && his2[0].scores.length === 2 && leos.length === 1 && leos[0].scores.length === 2 && leos[0].id === his2[0].id && (await simmed(ray)).length === 1, 'his two holes are in his rounds, and Leo’s in Leo’s', [his2, leos]);
    await m.close(); await r.close();
  },

  async 'a phone put away as he finishes'(b) {
    const h = hub(), g = h.g, { people: [nate, ray] } = await together(h, ['nate', rays()]), m = await phone(b, h, nate);
    await setup(m, 1); await pick(m, ['Nate', 'Ray'], 'own'); await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')), 'a game’s on');
    const at = '/games/' + (await recs(g, /groups\/.+\/games\//))[0].split('/games/')[1], seat = rec(g, at).p0 === ray.uid ? 0 : 1, done = () => GROUP.readCard(rec(g, at)['c' + seat]).h.filter((x) => x.d).length;
    const r = await phone(b, h, ray);
    await until(() => shown(r, '#view-home .og')); await r.click('#view-home ' + A('og-go')); await r.click(A('og-play')); await r.waitForSelector('#game', { timeout: 30000 });
    // no signal at the last hole, and he shuts the page; Nate finishes after him, so it's all over but for his card
    await r.context().setOffline(true); r.offline = true;
    await pickUp(r);
    ok(await until(async () => /You’ve finished/.test(await page(r))) && done() === 0, 'he finishes with no signal', await page(r));
    await tab(r, 'home'); await r.goto('about:blank');
    await m.click(A('og-play')); await pickUp(m);
    ok(await until(async () => /Still playing: Ray/.test(await page(m))), 'Nate’s done too, as far as his phone knows', await page(m));
    r.offline = false; await r.context().setOffline(false);
    await fresh(r);
    ok(await until(() => done() === 1) && await shown(r, '#view-home'), 'opened again on Home, his last hole goes up, though the game’s over on his phone', [rec(g, at), await page(r)]);
    ok(await sees(m, /Nate and Ray tie|wins/) && await shown(m, '.tg-over'), 'and Nate sees who won', await page(m));
    await m.close(); await r.close();
  },

  async 'taken out, and leaving'(b) {
    const h = hub(), g = h.g, { gid, people: [nate, gus, ray] } = await together(h, ['nate', 'gus', rays()]), m = await phone(b, h, nate);
    await setup(m, 'front'); await pick(m, ['Gus', 'Nate', 'Ray'], 'own'); await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')), 'a game’s on');
    const r = await phone(b, h, ray);
    ok(await until(() => shown(r, '#view-home .og')) && await until(async () => (await r.evaluate(() => Object.keys(localStorage).filter((k) => k.indexOf('golfTracker.v3.pal.') === 0).length)) === 2), 'Ray has it, and copies of the other two');
    await r.click('#view-home ' + A('og-go')); await r.click(A('og-play')); await pickUp(r);
    await m.click('#acBtn'); await m.click('#fold-ac-with > summary');
    await m.click('.fr-list li:has-text("Ray") ' + A('fr-out'));
    ok(/Ray/.test(m.said.pop()) && await until(async () => (await all(m, '.fr-list li > span')).join() === 'Gus'), 'Nate takes him out', [m.said, await all(m, '.fr-list li > span')]);
    ok(!(await recs(g, new RegExp(`groups/.+/people/${ray.uid}`))).length && rec(g, 'groups/' + gid).out === ray.uid, 'and his copy’s gone', await g.records());
    // his phone finds out
    await fresh(r);
    ok(await until(async () => !(await r.evaluate(() => Object.keys(localStorage).filter((k) => /pals|\.pal\./.test(k)).length))), 'nothing of theirs stays on his phone', await r.evaluate(() => Object.keys(localStorage)));
    ok(/You’ve been taken out of Nate’s group/.test(await r.evaluate(() => document.body.innerText)) && !(await shown(r, '.og')), 'it tells him', await page(r));
    ok(await until(async () => (await simmed(ray)).length === 1, 9000), 'the hole he’d finished is in his rounds', await simmed(ray));
    await fresh(r, '#join=' + gid);
    ok(await until(async () => /You’ve been taken out of Nate’s group/.test(await text(r, '.jn'))) && !(await shown(r, A('jn-go'))), 'and the link won’t let him back in', await text(r, '.jn'));
    await r.click('#view-game ' + A('jn-no'));
    await setup(r); await r.click(A('fr-add'));
    ok(/Make my link/.test(await text(r, '#tgBox')) && (await all(r, '#tgBox ' + A('tg-who'))).join() === 'Ray' && await text(r, '#tgGo') === 'Tee off', 'he can make a group of his own, or play alone', await text(r, '#tgBox'));
    // Gus goes by himself
    const d = await phone(b, h, gus);
    ok(await until(() => shown(d, '#view-home .og')), 'Gus is still in the game');
    await d.click('#acBtn'); await d.click('#fold-ac-with > summary');
    ok(!(await shown(d, A('fr-out'))), 'only whoever made it takes people out');
    await d.click(A('fr-leave'));
    ok(/Stop playing with them\?/.test(d.said.pop()) && await until(async () => /Nobody yet/.test(await text(d, '#fold-ac-with')) || await shown(d, A('fr-make'))), 'Gus leaves', await text(d, '#acWith'));
    ok(!(await recs(g, new RegExp(`groups/.+/people/${gus.uid}`))).length && !(await d.evaluate(() => Object.keys(localStorage).filter((k) => /pals|\.pal\./.test(k)).length)), 'and his copy’s gone too', await g.records());
    await tab(d, 'home');
    ok(!(await shown(d, '.og')), 'with the game');
    await m.close(); await r.close(); await d.close();
  },

  async 'shots hit on somebody else’s phone'(b) {
    // (Leo's page is Nate's to change. Sue's is only his to look at, and she hasn't joined.)
    const h = hub(), g = h.g, sue = await person(h, ...sues()); h.share('leo', 'nate', 'change'); h.share('sue', 'nate', 'look');
    const { people: [nate, gus, ray] } = await together(h, ['nate', 'gus', rays()]), rid = ray.id;
    const shots = (n, club) => JSON.stringify({ v: 1, shots: Array.from({ length: n }, (_, i) => ({ id: 's' + i, date: '2026-12-27', played: true, r: { time: `13:0${i}`, club, carry_yds: 141.5 + i, total_yds: 150 + i, ball_speed_mph: 101, club_speed_mph: 74, smash_factor: 1.36, launch_deg: 18.2, offline_ft: i ? -12 : 9 }, ...(i === 1 ? { part: true } : {}) })) });
    // (one of Gus's was hit with no club to be seen)
    const some = JSON.parse(shots(3, 'PW')), at = (x) => `${LS}.u-nate.guest.${x.uid}`, his = (x) => recs(g, new RegExp(`people/${x.uid}/shots/`)), kept = (x) => m.evaluate((n) => localStorage.getItem(n), at(x));
    some.shots[2].ask = 'club';
    const m = await phone(b, h, nate, { go: '#sessions', store: { [at(ray)]: shots(3, '7i'), [at(gus)]: JSON.stringify(some), [at(sue)]: shots(1, 'SW'), [LS + '.u-leo.live']: shots(1, '9i') } });
    const mine = '#lvSave-' + rid;
    ok(await until(async () => (await his(ray)).length === 1 && !(await shown(m, mine)) && !(await kept(ray)), 9000), 'somebody who’s joined him is sent theirs by itself, and they’re off this phone', await g.records());
    ok(await until(async () => (await his(gus)).length === 1, 9000) && /Gus’s shots, read off the screen.*couldn’t tell which club this was hit with, so say which\..*Say which club first/.test(await text(m, '#lvSave-u-gus')), 'Gus his too, but for the one with no club, which it asks about', await text(m, '#lvSave-u-gus'));
    await picture(m, 'send');
    await m.selectOption('#lvSave-u-gus [data-change="lv-club"]', '9i');
    ok(/Send it to Gus/.test(await text(m, '#lvSave-u-gus')), 'and then that can go');
    await m.evaluate(() => { const e = document.querySelector('#lvSave-u-gus [data-action="lv-save"]'); if (e) e.click(); });
    ok(await until(async () => !(await shown(m, '#lvSave-u-gus')) && (await his(gus)).length === 2 && !(await kept(gus)), 9000), 'as it does', await g.records());
    ok(await until(() => h.puts.map((x) => x.id + x.by).join() === 'leonate', 9000) && h.file('leo').sessions.some((s) => s.date === '2026-12-27' && s.shots.length === 1 && s.shots[0].club === '9i') && !(await shown(m, '#lvSave-u-leo')), 'Leo’s go straight in Leo’s own sessions', h.puts);
    ok(/You can look at Sue’s page but not change it, so they can’t go on it until Sue joins you with your link/.test(await text(m, '#lvSave-u-sue')) && await m.locator('#lvSave-u-sue ' + A('lv-save')).isDisabled(), 'and Sue’s wait', await text(m, '#lvSave-u-sue'));
    const r = await phone(b, h, ray);
    ok(await until(async () => /Nate sent you 3 shots you hit/.test(await r.evaluate(() => document.body.innerText))) && await until(async () => !(await recs(g, new RegExp(`people/${ray.uid}/shots/`))).length), 'his own phone has them, and takes them off the list', await g.records());
    await fresh(r, '#sessions');
    ok(await until(() => shown(r, '#lvSave')) && /Somebody else’s phone read these while you played together\..*Add all 3 to your sessions/.test(await text(r, '#lvSave')), 'for him to look over and add', await text(r, '#lvSave'));
    await r.click('#lvSave ' + A('lv-save'));
    ok(await until(async () => { const f = h.file('ray'), s = f.sessions.find((x) => x.date === '2026-12-27'); return !!s && s.shots.length === 3 && s.shots[0].carry_yds === 141.5 && s.shots[1].partial === true && s.shots[2].smash_factor === 1.36 && s.shots[1].offline_ft === -12; }, 9000), 'and in his own sessions, number for number');
    await m.close(); await r.close();
  },

  async 'a real round, everybody’s cards on one phone'(b) {
    const h = hub(), g = h.g; h.share('gus', 'nate', 'change');
    const { people: [nate, ray] } = await together(h, ['nate', rays()]), rid = ray.id, cards = () => recs(g, new RegExp(`people/${ray.uid}/shots/`)), m = await phone(b, h, nate);
    await tab(m, 'rounds'); await m.click(A('bk-new'));
    ok(await until(async () => (await all(m, '.bk-setup ' + A('bk-pick'))).join() === 'Nate,Gus,Ray'), 'whoever’s joined him is there to pick, and whoever’s page he can change', await all(m, '.bk-setup ' + A('bk-pick')));
    ok(/Tap anyone else whose card you’re keeping/.test(await text(m, '.bk-setup')) && await shown(m, '.bk-setup ' + A('fr-add')), 'with a way to ask somebody else', await text(m, '.bk-setup'));
    await m.click('.bk-setup ' + A('fr-add'));
    ok(await shown(m, '.bk-setup .fr-url') && /keep their card on the course|Text them this|link/.test(await text(m, '.bk-setup .fr-link')), 'his link, right there', await text(m, '.bk-setup .fr-link'));
    await picture(m, 'cards-link');
    await m.click('.bk-setup ' + A('fr-add'));
    await round(m, ['u-gus', rid]);
    ok((await all(m, '.bk-tabs button')).join() === 'All,Nate,Gus,Ray', 'a page each, and everyone’s', await all(m, '.bk-tabs button'));
    await marks(m, { 'u-gus': R9, 'u-nate': M9, [rid]: R9 });
    // his own page of a hole: his clubs, and nothing to type about him
    await m.click(A('bk-hole', { i: 0 })); await m.click('.bk-tabs ' + A('bk-as', { v: rid }));
    const clubs = Object.keys(h.file('ray').clubs).sort().join();
    ok(/Tap the club Ray hit/.test(await text(m, '.bk-page')) && !(await shown(m, '#bkNote')) && (await all(m, A('bk-tclub'))).sort().join() === clubs, 'his page of the hole has his clubs, and no notes', [clubs, await all(m, A('bk-tclub'))]);
    await m.click(A('bk-tzone', { v: 'left' })); await m.click(A('bk-tclub', { v: '8i' }));
    await picture(m, 'cards-his-hole');
    await m.click('.bk-tabs ' + A('bk-as', { v: '' }));
    await picture(m, 'cards-everyone');
    await m.click(A('bk-card'));
    ok(/(Gus’s and Nate’s|Nate’s and Gus’s) cards go up when you finish the round\.Ray’s card goes to Ray’s own page when you finish the round\./.test((await text(m, '#bkSync')).replace(/\. /g, '.')), 'the card says where each one goes', await text(m, '#bkSync'));
    ok(!(await cards()).length && !h.puts.length, 'and nothing’s gone anywhere yet');
    await m.click(A('bk-fam-back'));
    await m.click('.bk-banner ' + A('bk-finish'));
    ok(await until(async () => h.puts.length === 2 && (await cards()).length === 1), 'finished: two saved where they belong, one sent to Ray', [h.puts, await g.records()]);
    ok(h.puts.map((x) => x.id).sort().join() === 'gus,nate' && !/Ray|u-ray/.test(h.text('gus') + h.text('nate')), 'and nothing about him with them', h.puts);
    ok(await until(async () => /Ray’s card is on Ray’s own page, ready to add/.test(await text(m, '#toast'))), 'it says where they went', await text(m, '#toast'));
    ok(await until(async () => /✓ (Gus’s and Nate’s|Nate’s and Gus’s) cards are saved\..*✓ Ray’s card has been sent to Ray’s own page\..*Send it again/.test(await text(m, '#bkSync'))), 'and so does the card', await text(m, '#bkSync'));
    await picture(m, 'cards-finished');
    const sent = rec(g, (await cards())[0]);
    ok(sent.by === nate.uid && sent.from === 'Nate' && GROUP.kindOf(sent.text) === 'round' && !/note|email|@/.test(sent.text), 'the card, and nothing else', sent);
    // Ray's own phone
    const r = await phone(b, h, ray);
    ok(await until(() => shown(r, '#view-home .dc')), 'it’s on his Home', await page(r));
    const say = await text(r, '#view-home .dc');
    ok(/Nate kept your card/.test(say) && /Sharp Park/.test(say) && /9 holes/.test(say) && say.includes(`${sum(R9, 1)} putts`) && (await text(r, '#view-home .dc .bk-row-v')) === String(sum(R9)), 'who from, where, and what he scored', say);
    ok(!/Gus|Leo|GitHub/.test(await page(r)), 'with nothing on his page about whoever else was playing');
    await r.click('#view-home .dc .more > summary');
    ok(await shown(r, '#view-home .dc table') && (await all(r, '#view-home .dc .bk-s')).slice(0, 3).join() === '5,5,6', 'the card, hole by hole', await all(r, '#view-home .dc .bk-s'));
    await picture(r, 'cards-home');
    await tab(r, 'rounds');
    ok(await shown(r, '#view-rounds .dc') && !(await saved(ray)).length, 'and on Rounds, with nothing added till he says so');
    await picture(r, 'cards-rounds');
    await r.click('#view-rounds ' + A('dc-add'));
    ok((await text(r, '.bk-sum-score')) === String(sum(R9)) && !(await shown(r, '.dc')), 'added, it opens', await text(r, '#view-rounds'));
    ok(await until(async () => (await saved(ray)).length === 1 && !(await cards()).length), 'it’s in his account, and off the list', [await saved(ray), await cards()]);
    const mine = (await saved(ray))[0];
    ok(JSON.stringify(scores(mine)) === JSON.stringify(R9) && mine.course === 'sharp-park' && mine.cards[0].tee && mine.cards[0].tee.to === 'left' && mine.cards[0].tee.club === '8i' && !BK.check(mine, []).length, 'every hole as it was marked', mine);
    ok(await until(async () => /It’s in your rounds now, and saved to your account/.test(await text(r, '#toast'))), 'and it says so', await text(r, '#toast'));
    await fresh(r, '#rounds');
    ok(await until(async () => (await text(r, '.bk-row-v')) === String(sum(R9))) && !(await shown(r, '.dc')), 'it’s there the next time too', await text(r, '#view-rounds'));
    // Nate sends it again by mistake: Ray has it already, so there's nothing to ask
    await m.click(A('bk-again'));
    ok(await until(async () => (await cards()).length === 1), 'sent again');
    await fresh(r);
    ok(await until(async () => !(await cards()).length) && !(await shown(r, '.dc')) && (await saved(ray)).length === 1, 'the same card twice is one round, with nothing to answer', await cards());
    await m.close(); await r.close();
  },

  async 'a card with no signal, one thrown away, and one that’s changed'(b) {
    const h = hub(), g = h.g, { people: [sue, ray] } = await together(h, [sues(), rays()]), rid = ray.id, sid = sue.id, cards = () => recs(g, new RegExp(`people/${ray.uid}/shots/`));
    const p = await phone(b, h, sue);
    await round(p, [rid]);
    ok((await all(p, '.bk-tabs button')).join() === 'All,Sue,Ray', 'somebody else keeps a friend’s card too', await all(p, '.bk-tabs button'));
    await marks(p, { [sid]: M9.slice(0, 3), [rid]: R9.slice(0, 3) });
    p.offline = true; await p.context().setOffline(true);
    await p.click('.bk-end ' + A('bk-quit'));
    ok(/End/.test(p.said.join()) && await until(async () => /Ray’s card hasn’t been sent yet/.test(await text(p, '#bkSync'))), 'out of signal, it stays on her phone and says so', [p.said, await text(p, '#bkSync')]);
    ok(!(await cards()).length && !(await saved(sue)).length, 'nothing’s gone');
    p.offline = false; await p.context().setOffline(false);
    ok(await until(async () => (await cards()).length === 1 && (await saved(sue)).length === 1), 'back in signal, both go by themselves', [await cards(), (await saved(sue)).length]);
    ok(await until(async () => /✓ Saved in your account\..*✓ Ray’s card has been sent/.test(await text(p, '#bkSync'))), 'and the card says so', await text(p, '#bkSync'));
    ok(!JSON.stringify((await saved(sue))[0]).includes('Ray') && h.puts.every((x) => x.id === 'sue'), 'her account has her own card alone', [await saved(sue), h.puts]);
    // he throws it away, and she sends it again
    const r = await phone(b, h, ray, { go: '#rounds' });
    ok(await until(() => shown(r, '#view-rounds .dc')) && /3 of 9 holes/.test(await text(r, '#view-rounds .dc')), 'three holes of it are his to look at', await text(r, '#view-rounds .dc'));
    await r.click(A('dc-no'));
    ok(/Throw this card away\? If you change your mind, Sue can send it again\./.test(r.said.join()) && await until(async () => !(await cards()).length) && !(await shown(r, '.dc')), 'thrown away', [r.said, await cards()]);
    await p.click(A('bk-again'));
    ok(await until(async () => (await cards()).length === 1), 'she sends it again', await cards());
    await fresh(r, '#rounds');
    ok(await until(() => shown(r, '#view-rounds .dc')), 'and it’s there again');
    await r.click(A('dc-add'));
    ok(await until(async () => (await saved(ray)).length === 1), 'added this time');
    // the same round, changed on her phone: stopped early, then taken up again
    await round(p, [rid]);
    await marks(p, { [sid]: M9.slice(0, 2), [rid]: R9.slice(0, 2) });
    await p.click('.bk-end ' + A('bk-who')); await p.click('.bk-whos ' + A('bk-join', { v: rid }));
    ok(/Stop keeping Ray’s card\? The 2 holes marked go to Ray’s own page\./.test(p.said.join()) && await until(async () => (await cards()).length === 1), 'stopped after two holes, they go to him', [p.said, await cards()]);
    await fresh(r, '#rounds'); await until(() => shown(r, '#view-rounds .dc'));
    ok(/You have a round here that day already, a 16\. Add this one only if it’s another round\./.test(await text(r, '#view-rounds .dc')), 'he’s told there’s a round here that day already', await text(r, '#view-rounds .dc'));
    await r.click(A('dc-add')); await until(async () => (await saved(ray)).length === 2);
    await p.click('.bk-whos ' + A('bk-join', { v: rid }));
    ok(await shown(p, `.bk-said[aria-label="Ray"]`), 'his card taken up again where it stopped');
    await marks(p, { [sid]: M9.slice(2, 4), [rid]: R9.slice(2, 4) }, 2);
    await p.click('.bk-end ' + A('bk-quit'));
    ok(await until(async () => (await cards()).length === 1), 'and finished', await cards());
    await fresh(r, '#rounds'); await until(() => shown(r, '#view-rounds .dc'));
    ok(/You have this round already, with a 10\. This card says 23\./.test(await text(r, '#view-rounds .dc')) && /Use this one/.test(await text(r, '#view-rounds .dc')) && /Keep yours/.test(await text(r, '#view-rounds .dc')), 'the same round with more on it: which one to keep is his to say', await text(r, '#view-rounds .dc'));
    await picture(r, 'cards-changed');
    await r.click(A('dc-add'));
    ok(await until(async () => { const l = await saved(ray); return l.length === 2 && l.some((x) => scores(x).length === 4); }), 'the new one takes its place', (await saved(ray)).map(scores));
    await p.close(); await r.close();
  },

  async 'his card, kept by somebody else, on two screens of his'(b) {
    const h = hub(), g = h.g, { people: [ray, nate] } = await together(h, [rays(), 'nate']), rid = ray.id, mid = nate.id, cards = () => recs(g, new RegExp(`people/${nate.uid}/shots/`));
    const r = await phone(b, h, ray);
    await round(r, [mid]);
    await marks(r, { [rid]: R9.slice(0, 2), [mid]: M9.slice(0, 2) });
    ok(/Nate/.test(await page(r)) && !/Gus|Leo|GitHub/.test(await page(r)), 'he’s there by his name', await page(r));
    await r.click('.bk-end ' + A('bk-quit'));
    ok(await until(async () => (await cards()).length === 1), 'sent to Nate', await cards());
    // on his phone: into his account like any round of his
    const m = await phone(b, h, nate), pc = await phone(b, h, nate, { width: 1280, height: 860 });
    ok(await until(() => shown(m, '#view-home .dc')) && /Ray Park kept your card/.test(await text(m, '#view-home .dc')), 'on Nate’s Home', await text(m, '#view-home .dc'));
    ok(await until(() => shown(pc, '#view-home .dc')), 'and on his computer’s');
    await picture(pc, 'cards-home-pc');
    await m.click('#view-home ' + A('dc-add'));
    ok(await until(() => h.puts.some((x) => x.id === 'nate')) && h.puts.every((x) => x.id === x.by) && !h.text('nate').includes('Ray'), 'added, it’s in his account, with nothing about who kept it', h.puts);
    ok(JSON.stringify(scores((h.file('nate').stat_book_rounds || []).slice(-1)[0])) === JSON.stringify(M9.slice(0, 2)), 'as Ray marked it', h.file('nate').stat_book_rounds);
    ok(await until(async () => /It’s in your rounds now, and saved to your account/.test(await text(m, '#toast'))), 'and it says so', await text(m, '#toast'));
    await fresh(pc);
    ok(await until(async () => !(await cards()).length) && !(await shown(pc, '.dc')), 'answered on one, it’s gone from the other', await cards());
    await m.close(); await pc.close(); await r.close();
  },

  async 'a round deleted, a friend who’s gone, and signing out'(b) {
    const h = hub(), g = h.g, { people: [sue, ray, nate] } = await together(h, [sues(), rays(), 'nate']), rid = ray.id, mid = nate.id, sid = sue.id;
    const cards = (x) => recs(g, new RegExp(`people/${x.uid}/shots/`)), left = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => /\.mate\./.test(k)).length), p = await phone(b, h, sue);
    // both sent, then deleted on her phone: hers goes, and Ray's is his
    await round(p, [rid]); await marks(p, { [sid]: M9.slice(0, 2), [rid]: R9.slice(0, 2) }); await p.click('.bk-end ' + A('bk-quit'));
    ok(await until(async () => (await cards(ray)).length === 1 && (await saved(sue)).length === 1), 'both have gone where they go');
    await p.click(A('bk-fam-del'));
    ok(/^Delete the round at Sharp Park on [^?]+\? It’s deleted on every phone\. Ray’s card has been sent already, so Ray keeps it\. This can’t be undone\.$/.test(p.said.pop()), 'it says whose stays', p.said);
    ok(await until(async () => !(await saved(sue)).length) && (await cards(ray)).length === 1 && !(await left(p)), 'hers is gone, and his is still waiting for him', [await saved(sue), await cards(ray), await left(p)]);
    // a round where nothing was marked for her: his goes just the same, and all there is to do here is take it off
    await round(p, [rid]); await marks(p, { [rid]: R9.slice(0, 2) }); await p.click('.bk-end ' + A('bk-quit'));
    ok(await until(async () => (await cards(ray)).length === 2 && /Ray’s card has been sent/.test(await text(p, '#bkSync'))) && !(await saved(sue)).length, 'only his was marked: it goes, and there’s nothing of hers to save', [await cards(ray), await text(p, '#bkSync')]);
    await p.click(A('bk-fam-del'));
    ok(/^Take the round at Sharp Park on [^?]+ off this phone\? Ray’s card has been sent already, so Ray keeps it\.$/.test(p.said.pop()) && !(await left(p)) && (await cards(ray)).length === 2, 'taking it off this phone says that, and leaves him his', [p.said, await left(p), await cards(ray)]);
    // he leaves with a round going
    await round(p, [rid, mid]); await marks(p, { [sid]: M9.slice(0, 2), [rid]: R9.slice(0, 2), [mid]: M9.slice(0, 2) });
    ok((await all(p, '.bk-tabs button')).join() === 'All,Sue,Nate,Ray', 'three cards', await all(p, '.bk-tabs button'));
    await ray.acc.fresh(); await ray.acc.leaveGroup();
    await fresh(p, '#rounds');
    ok(await until(async () => !(JSON.parse(await p.evaluate(() => localStorage.getItem('golfTracker.v3.pals'))).list || []).some((x) => x.name === 'Ray Park')) && (await all(p, '.bk-tabs button')).join() === 'All,Sue,Nate,Ray', 'he’s gone, and his card’s still there by his name', await all(p, '.bk-tabs button'));
    await p.click('.bk-end ' + A('bk-quit'));
    ok(await until(async () => /✓ Saved in your account\..*✓ Nate’s card has been sent to Nate’s own page\..*Ray isn’t playing with you any more, so that card stays on this phone\./.test(await text(p, '#bkSync'))) && (await cards(nate)).length === 1, 'finished: hers is saved, Nate’s is sent, and his stays put', await text(p, '#bkSync'));
    await picture(p, 'cards-gone');
    ok((await kept(p, sid, 'mate.' + ray.uid)).rounds.length === 1, 'where she can still see it');
    // signed out with one still to send: it waits, and goes when she's back
    await round(p, [mid]); await marks(p, { [sid]: M9.slice(0, 2), [mid]: M9.slice(0, 2) });
    const went = (await cards(nate)).length;
    await p.route(/firestore\.googleapis\.com/, (r) => r.abort('internetdisconnected'));
    await p.click('.bk-end ' + A('bk-quit')); await until(async () => /Nate’s card hasn’t been sent yet/.test(await text(p, '#bkSync')));
    await p.click('#acBtn'); await Promise.all([p.waitForEvent('load'), p.click(A('ac-out'))]);
    ok(/It waits on this phone until you sign in here again/.test(p.said.pop()) && await until(() => shown(p, '.door-card')) && await left(p) === 2, 'signing out says something’s waiting, and keeps it', [p.said, await left(p)]);
    await p.unroute(/firestore\.googleapis\.com/);
    await p.click(A('ac-view', { v: 'in' })); await p.fill('#acEmail', SUE.email); await p.fill('#acPass', SUE.password); await Promise.all([p.waitForEvent('load'), p.click('#acGo')]);
    ok(await until(async () => (await cards(nate)).length === went + 1 && (await saved(sue)).length === 2, 12000), 'signed in again, both go by themselves', [await cards(nate), (await saved(sue)).length]);
    // with nothing left to send, signing out leaves nobody's card behind
    await until(() => p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); return Object.keys(s.sent || {}).length === 2; }, `${LS}.${sid}.mate.${nate.uid}`));
    await p.click('#acBtn'); await Promise.all([p.waitForEvent('load'), p.click(A('ac-out'))]);
    ok(p.said.pop() === 'Sign out? Your shots and rounds stay in your account.' && await until(() => shown(p, '.door-card')) && !(await left(p)) && !JSON.stringify(await p.evaluate(() => ({ ...localStorage }))).includes('Ray'), 'signed out with nothing waiting: nobody else’s card, or name, stays on the phone', [p.said, await p.evaluate(() => Object.keys(localStorage))]);
    await p.close();
  },

  async 'the week’s challenge, with everybody he plays with'(b) {
    // Wednesday, three weeks in. Nate and Gus have been in it from the start; Ray joined last week, and has been every week himself. Leo
    // and Gus have shared their pages with Nate, so he sees all of theirs.
    const at = '2027-01-20T18:00:00Z', h = hub({ now: () => Date.parse(at) }), g = h.g, went = (f, days) => days.forEach(([d, n]) => { const s = again(h.file('gus'), d, n); f.sessions.push(s); s.shots.forEach((x) => { f.clubs[x.club] = C.clubName(x.club); }); });
    h.change('gus', (j) => went(j, [['2027-01-06', 50], ['2027-01-13', 45]]));
    h.share('leo', 'nate', 'change'); h.share('gus', 'nate', 'look');
    const file = stranger(RAY.name); went(file, [['2027-01-05', 60], ['2027-01-14', 40], ['2027-01-19', 48]]);
    const { gid, people: [nate, gus, ray] } = await together(h, ['nate', 'gus', [RAY, file]]), made = (x, day) => { g.docs.get([...g.docs.keys()].find((n) => n.endsWith(`groups/${gid}/people/${x.uid}`))).made = day + 'T19:00:00.123456Z'; };
    made(nate, '2026-12-28'); made(gus, '2026-12-28'); made(ray, '2027-01-12');
    const card = (p) => p.evaluate(() => { const w = document.querySelector('.wk'); return w ? w.innerText.replace(/\s+/g, ' ') : ''; }), rows = (p) => all(p, '.wk-all .wk-rows li'), weeks = (p) => all(p, '.wk-weeks li'), a = { at };
    // (two minutes on, a little at a time, because what it asks meanwhile takes real time)
    const later = async (p) => { for (let i = 0; i < 13; i++) { await p.clock.runFor(10000); await p.waitForTimeout(40); } };
    const comes = (p, get, want) => until(async () => { await p.clock.runFor(500); return await get(p) === want; }, 9000), list = async (p) => (await rows(p)).join('|'), past = async (p) => (await weeks(p)).join('|');
    // each one's page puts up how his own weeks went, since he joined
    const copy = (x) => rec(g, `groups/${gid}/people/${x.uid}`).text, sent = (x = ray) => JSON.parse(copy(x)).weeks || [], r = await phone(b, h, ray, a), me = (tests = []) => ({ id: 'r', name: 'Ray', sessions: file.sessions, tests });
    ok(await until(async () => { await r.clock.runFor(500); return sent().length === 2; }) && JSON.stringify(sent()) === JSON.stringify(WEEK.weeksOf({ ...me(), from: '2027-01-11' }, '2027-01-18')), 'his page sends how his weeks have gone since he joined, and none from before', sent());
    const d = await phone(b, h, gus, a); await d.clock.runFor(3000); await until(() => sent(gus).length === 2);
    // Nate's page: the ones shared with him from their own pages, and Ray from the week he joined
    const m = await phone(b, h, nate, a), now = WEEK.best(me(), '2027-01-18'), fam = { id: 'd', name: 'Gus', sessions: h.file('gus').sessions, tests: [] }, last = WEEK.table([fam, me()], '2027-01-11'), before = WEEK.best(fam, '2027-01-04').score;
    ok(await comes(m, list, `RayLeadsScore: ${now.score}${WEEK.says(now)}|NateNot yet|GusNot yet|LeoNot yet`), 'Ray’s in it with the rest, with what his own page says he did', [await rows(m), now]);
    ok(await comes(m, past, `Solid contactJan 11 to Jan 17${WEEK.scores(last)}|Hit your numberJan 4 to Jan 10Gus ${before}`), 'and in last week’s, but not the one before he joined, which Gus still won', await weeks(m));
    ok(await shown(m, A('wk-text')) && await text(m, A('wk-text')) === 'Text it to everyone' && /they see your score as you see theirs/.test(await text(m, '.wk')), 'a text about it is for everyone now, and it says they see his score', await text(m, '.wk'));
    await picture(m, 'the-week-Nate');
    // Ray's: the same this week and last, and the week he had to himself as it was
    const same = async (p) => (await rows(p)).filter((x) => /Score/.test(x)).join('|').replace('Leads', '');
    await r.reload();
    ok(await comes(r, list, `RayLeadsScore: ${now.score}${WEEK.says(now)}|GusNot yet|NateNot yet`) && await same(r) === await same(m), 'his own page has the same, and nobody who hasn’t joined', [await rows(r), await rows(m)]);
    ok(await comes(r, past, `Solid contactJan 11 to Jan 17${WEEK.scores(last)}|Hit your numberJan 4 to Jan 10You scored ${WEEK.best(me(), '2027-01-04').score}`), 'last week’s the same too, and the one before he joined is still his alone', await weeks(r));
    ok((await text(r, '.wk-last')).startsWith(`${WEEK.names(WEEK.leaders(last))} won last week with ${last[0].go.score}. Weeks won since Jan 11: `), 'who won last week, and since when they’ve been counting', await text(r, '.wk-last'));
    ok(!/\bLeo\b|GitHub|[Ff]amily|[Dd]ata file/.test(await card(r)), 'with nothing on it about anybody else', await card(r));
    await picture(r, 'the-week-Ray');
    // a putting test at home that beats it: his score goes up, not the putts, and it turns up on Nate's page, left open
    const test = { id: 'putt-2027-01-20-1', test: 'putt', date: '2027-01-20', where: 'mat', got: { 3: 5, 4: 5, 5: 5, 6: 5, 7: 5, 8: 4, 9: 5 } }, was = { id: 'putt-2027-01-02-1', test: 'putt', date: '2027-01-02', where: 'mat', got: { 3: 3, 4: 3, 5: 2, 6: 2, 7: 1, 8: 1, 9: 1 } };
    await ray.acc.fresh(); const f = await ray.acc.getFile(); await ray.acc.putFile(JSON.stringify(Object.assign(JSON.parse(f.text), { short_game_tests: [was, test] })), f.sha);
    await r.reload(); await until(async () => { await r.clock.runFor(500); return sent()[0] && sent()[0][1] === 'putt'; });
    const best = WEEK.best(me([was, test]), '2027-01-18');
    ok(best.kind === 'putt' && JSON.stringify(sent()[0]) === JSON.stringify(['2027-01-18', 'putt', best.made, best.of, best.score, best.usual]) && !/"got"|"mat"|putt-2027|short_game/.test(copy(ray)), 'a putting test that beats his range day is his score, and only the score goes', [sent()[0], best]);
    await later(m);
    ok(await until(async () => { await m.clock.runFor(500); return (await rows(m))[0] === `RayLeadsScore: ${best.score}${WEEK.says(best)}`; }), 'and it turns up on Nate’s page, left open', [await rows(m), WEEK.says(best)]);
    // to everyone: the standings, by the page's names
    await m.evaluate(() => { navigator.share = (x) => { window.sent = x; return Promise.resolve(); }; });
    await m.click(A('wk-text'));
    ok(await m.evaluate(() => window.sent.text) === WEEK.text(WEEK.table([{ id: 'm', name: 'Nate', sessions: [], tests: [] }, { ...fam, sessions: [] }, { id: 'b', name: 'Leo', sessions: [], tests: [] }, me([was, test])], '2027-01-18'), '2027-01-18', 'Until Sunday, Jan 24'), 'the text has everybody', await m.evaluate(() => window.sent));
    // he leaves: he's out of the table, and last week's is theirs again
    await ray.acc.leaveGroup(); await later(m);
    ok(await until(async () => { await m.clock.runFor(500); return !/Ray/.test(await card(m)); }) && await shown(m, A('wk-text')), 'when he leaves, nothing of his is left in it', await card(m));
    await m.close(); await r.close(); await d.close();
  },

  // (The rules published when these were written: groups, but no codes, and no pages shared.)
  async 'before the new rules are in'(b) {
    const h = hub(), g = h.g; g.put('people/nate', { family: 'matthew' });
    g.old = true;
    const { people: [nate, ray] } = await together(h, ['nate', rays()]), r = await phone(b, h, ray), m = await phone(b, h, nate);
    ok(await until(() => shown(r, '#view-home .hm-last')) && !(await shown(r, '.jn')) && !(await shown(r, '.og')), 'the site’s as it was');
    await tab(r, 'rounds'); if (!(await shown(r, '#fold-courses .crs'))) await r.click('#fold-courses > summary');
    await r.click(A('crs-star', { id: 'sharp-park' }));
    ok(await until(async () => JSON.parse((await ray.acc.getFile()).text).my_courses), 'and what he changes is saved');
    await setup(m);
    ok(await until(async () => (await all(m, '#tgBox ' + A('tg-who'))).join() === 'Nate,Ray'), 'and so are the people who play together', await all(m, '#tgBox ' + A('tg-who')));
    await m.click('#acBtn'); await m.click('#fold-ac-share > summary'); await m.click('#acShare ' + A('sh-make'));
    ok(await until(async () => /Codes aren’t switched on yet/.test(await text(m, '#acShare'))) && !(await shown(m, '#fold-ac-let')), 'a code to share with says it isn’t switched on, and there’s none to let somebody in with', await text(m, '#acShare'));
    await picture(m, 'old-rules');
    const n = await phone(b, h, null);
    await n.fill('#acCode', 'ABCD-EFGH'); await n.fill('#acName', 'Sue'); await n.fill('#acEmail', SUE.email); await n.fill('#acPass', SUE.password); await n.click('#acGo');
    ok(await until(async () => /That code doesn’t work any more/.test(await text(n, '.door-card'))) && !g.byEmail(SUE.email), 'nobody new gets in', await text(n, '.door-card'));
    // and once they're in
    g.old = false;
    await fresh(m, '#account');
    ok(await until(() => shown(m, '#fold-ac-let')), 'then whoever runs the site can let somebody in', await page(m));
    await m.click('#fold-ac-let > summary'); await m.click('#acLet ' + A('sh-make'));
    ok(await until(async () => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(await text(m, '#acLet .sh-code'))), 'with a code', await text(m, '#acLet'));
    await n.fill('#acCode', await text(m, '#acLet .sh-code')); await Promise.all([n.waitForEvent('load'), n.click('#acGo')]);
    ok(await until(async () => await shown(n, '#view-home') && (await text(n, '#acBtn')).length > 0) && !!g.byEmail(SUE.email), 'and they’re in', await page(n));
    await m.close(); await r.close(); await n.close();
  }
};
// Every page of it, with a long name in it, against ui-check.js's rules; and nothing on anybody's page about how the site's kept.
const LONG = { name: 'Bartholomew Fitzwilliam-Smythe', email: 'bart@example.com', password: 'a-long-name-too', uid: 'bart' };
const looker = (w, found) => async (p, where) => {
  await p.waitForTimeout(120);
  const r = await p.evaluate(audit, w);
  if (r.scroll > 1) found.push(`${where}: ${r.scroll}px too wide (${r.overflow.slice(0, 2).join(', ')})`);
  ['off', 'small', 'taps', 'contrast'].forEach((k) => r[k].forEach((x) => found.push(`${where}: ${k === 'small' ? 'under 16px' : k} ${x[0]} ${x[1]}`)));
  const said = /.{0,40}(GitHub|[Dd]ata file|[Ff]amily).{0,30}/.exec(await p.evaluate(() => document.body.innerText));
  if (said) found.push(`${where}: “${said[0]}”`);
  await picture(p, `${w}-${where.replace(/\W+/g, '-')}`);
};
[320, 390, 1280].forEach((w) => {
  CHECKS[`every page, ${w} px`] = async (b) => {
    const h = hub(), g = h.g; h.share('leo', 'nate', 'change');
    const { gid, people: [nate, gus, bart] } = await together(h, ['nate', 'gus', [LONG, stranger(LONG.name)]]), size = { width: w, height: w < 1024 ? 844 : 860 }, found = [], bid = bart.id;
    const look2 = looker(w, found);
    // an invitation, to somebody new and to somebody in another group already
    const n = await phone(b, h, null, { ...size, go: '#join=' + gid });
    await look2(n, 'the sign-in page, invited', true);
    await n.close();
    const sue = await person(h, SUE), own = await phone(b, h, sue, { ...size, go: '#join=' + gid });
    await until(() => shown(own, A('jn-go'))); await look2(own, 'invited, the Game tab', true);
    await tab(own, 'home'); await look2(own, 'invited, Home', true);
    await own.click('#acBtn'); await own.click('#fold-ac-with > summary'); await look2(own, 'Account, nobody yet', true);
    await own.click(A('fr-make')); await until(() => shown(own, '.fr-url')); await look2(own, 'Account, his link', true);
    await setup(own); await look2(own, 'the setup, nobody’s joined', true); await own.click(A('fr-add')); await look2(own, 'the setup, his link', true);
    await own.close();
    // a game: Nate and Leo on one phone, Gus and Bartholomew on their own (their cards written the way their phones do)
    const m = await phone(b, h, nate, { ...size, store: { [`${LS}.u-nate.guest.${bart.uid}`]: JSON.stringify({ v: 1, shots: [{ id: 's1', date: '2026-12-27', played: true, ask: 'club', r: { time: '13:00', club: '7i', carry_yds: 141, offline_ft: 6 } }] }) } });
    await setup(m, 1); await pick(m, ['Gus', 'Nate', 'Leo', 'Bartholomew']); await look2(m, 'the setup, four on this screen');
    await m.click('#tgBox ' + A('tg-how', { v: 'own' })); await rules(m);
    await m.click(A('tg-game', { v: 'skins' })); await m.click('#tgBox ' + A('tg-str', { v: 'u-gus', d: 1 })); await m.click(A('fr-add'));
    await look2(m, 'the setup, each on their own');
    await m.click(A('tg-start')); await until(() => shown(m, '.og-ready')); await look2(m, 'ready');
    const p = await phone(b, h, bart, size);
    await until(() => shown(p, '#view-home .og')); await look2(p, 'a game waiting, Home', true);
    await p.click('#view-home ' + A('og-go')); await look2(p, 'a game waiting, ready', true);
    await m.click(A('og-play')); await m.waitForSelector('#game', { timeout: 30000 }); await m.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); }); await look2(m, 'a hole');
    await swing(m); await until(() => shown(m, A('tg-turn')), 15000); await look2(m, 'between turns');
    await m.click(A('tg-turn')); await until(async () => await up(m) === 'Leo'); await look2(m, 'the next one’s turn');
    await pickUp(m); await pickUp(m); await until(async () => /Everyone here’s finished/.test(await page(m))); await m.click(A('tg-card')); await look2(m, 'finished, waiting for the rest');
    await tab(m, 'home'); await look2(m, 'Home, a game going');
    const at = (await recs(g, /groups\/.+\/games\//))[0].split('/games/')[1], seats = rec(g, '/games/' + at), k = (uid) => [0, 1, 2, 3].find((i) => seats['p' + i] === uid), card = (s) => JSON.stringify({ t: Date.now(), on: 3, h: [{ n: 3, s, d: 1, pin: 12 }] });
    await gus.acc.play(at, { ['c' + k(gus.uid)]: card(5) }); await bart.acc.play(at, { ['c' + k(bart.uid)]: card(3) });
    await fresh(m); ok(await until(async () => /is over/.test(await text(m, '#view-home .og'))), 'over, on Home', await text(m, '#view-home .og')); await look2(m, 'Home, a game over');
    await m.click('#view-home ' + A('og-go')); await until(() => shown(m, '.tg-over')); await look2(m, 'the results');
    ok(/Bartholomew wins/.test(await page(m)), 'won with the lowest score', await page(m));
    ok(await sees(p, /Bartholomew(?: Fitzwilliam-Smythe)? wins/), 'on his phone too, which was waiting there', await page(p)); await look2(p, 'the results, his', true);
    await m.click('#acBtn'); await m.click('#fold-ac-with > summary'); await look2(m, 'Account, who’s joined');
    await m.evaluate(() => { window.location.hash = 'sessions'; }); await until(() => shown(m, `#lvSave-${bid}`)); await look2(m, 'shots to send');
    ok(!found.length, `at ${w} px`, [...new Set(found)].slice(0, 12));
    await m.close(); await p.close();
  };
  // a real round: four cards on Nate's phone, and Bartholomew's on its way to him
  CHECKS[`every page of a round, ${w} px`] = async (b) => {
    // (Ray's been to the range today, so there's a table in the week's challenge)
    const h = hub(), g = h.g, d = new Date(), today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-'), been = stranger(RAY.name);
    been.sessions.push(again(h.file('gus'), today, 40));
    h.share('gus', 'nate', 'change');
    const { people: [nate, ray, bart] } = await together(h, ['nate', [RAY, been], [LONG, stranger(LONG.name)]]), size = { width: w, height: w < 1024 ? 844 : 860 }, found = [], rid = ray.id, bid = bart.id, look2 = looker(w, found);
    const cards = () => recs(g, new RegExp(`people/${bart.uid}/shots/`)), m = await phone(b, h, nate, size);
    await tab(m, 'rounds'); await m.click(A('bk-new'));
    for (const v of ['u-gus', rid, bid]) await m.click('.bk-setup ' + A('bk-pick', { v }));
    await m.click('.bk-setup ' + A('fr-add')); await look2(m, 'a round, the setup');
    await m.click('.bk-setup ' + A('fr-add')); await m.click(A('bk-pick', { v: bid })); await round(m, [bid]);
    await marks(m, { 'u-gus': R9.slice(0, 2), 'u-nate': M9.slice(0, 2), [rid]: R9.slice(0, 2), [bid]: R9.slice(0, 2) });
    await look2(m, 'a round, everyone’s page');
    await m.click('.bk-end ' + A('bk-who')); await m.click('.bk-whos ' + A('fr-add')); await look2(m, 'a round, who’s playing');
    await m.click('.bk-end ' + A('bk-who')); await m.click('.bk-tabs ' + A('bk-as', { v: bid })); await look2(m, 'a round, his page of a hole');
    await m.click(A('bk-card')); await look2(m, 'a round, the card so far');
    await m.click(A('bk-fam-back')); m.offline = true; await m.click('.bk-end ' + A('bk-quit'));
    await until(async () => /haven’t been sent yet/.test(await text(m, '#bkSync'))); await look2(m, 'a round, not sent yet');
    m.offline = false; await m.click('#bkSync ' + A('bk-sync')); ok(await until(async () => (await cards()).length === 1 && /have been sent to their own pages/.test(await text(m, '#bkSync'))), 'tried again, they go', await text(m, '#bkSync')); await look2(m, 'a round, sent');
    // on Bartholomew's: new, and then with the same round there already
    const p = await phone(b, h, bart, size);
    await until(() => shown(p, '#view-home .dc')); await until(() => shown(p, '.wk-rows')); await look2(p, 'a card for him, Home', true);
    await p.click('#view-home .dc .more > summary'); await look2(p, 'a card for him, open', true);
    await tab(p, 'rounds'); await look2(p, 'a card for him, Rounds', true);
    await p.click('#view-rounds ' + A('dc-add')); await look2(p, 'a card for him, added', true);
    await until(async () => !(await cards()).length);
    const was = (await saved(bart))[0], more = JSON.parse(JSON.stringify(was)); Object.assign(more.cards[2], { score: 7, putts: 3 }); more.updated = '2027-01-01T00:00:00.000Z';
    await nate.acc.give(bart.uid, GROUP.roundText(BK.cardOf(more, COURSES.card))); more.id += 'b'; await ray.acc.give(bart.uid, GROUP.roundText(BK.cardOf(more, COURSES.card)));
    await fresh(p, '#rounds'); ok(await until(async () => await p.locator('#view-rounds .dc').count() === 2), 'two more', await all(p, '#view-rounds .dc')); await look2(p, 'two cards, one he has already', true);
    // somebody nobody's joined yet
    const s = await phone(b, h, await person(h, SUE), size);
    await tab(s, 'rounds'); await s.click(A('bk-new')); ok(/Just you\. To keep somebody else’s card too, tap Someone else and text them a link\./.test(await text(s, '.bk-setup')), 'alone, it says how', await text(s, '.bk-setup')); await look2(s, 'a round, nobody’s joined', true);
    await s.click('.bk-setup ' + A('fr-add')); await look2(s, 'a round, his first link', true);
    await s.click(A('fr-make')); ok(await until(() => shown(s, '.bk-setup .fr-url')), 'a link’s made there', await text(s, '.bk-setup .fr-link')); await look2(s, 'a round, his link', true);
    ok(!found.length, `a round, at ${w} px`, [...new Set(found)].slice(0, 12));
    await m.close(); await p.close(); await s.close();
  };
});

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only)).sort((x, y) => /every page/.test(y) - /every page/.test(x));
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(); try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`  ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
