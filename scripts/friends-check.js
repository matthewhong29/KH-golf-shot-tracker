#!/usr/bin/env node
// Checks playing with other people (README, "Playing with other people") end to end, with several phones at once in one browser, a
// pretend Firebase (tests/cloud.js) and a pretend GitHub (hub.js): the link, from somebody with no account to his name in the game;
// anybody picked on one phone, taking turns with their own clubs and shots; a game with everybody on their own phone, from the start to who won;
// two sharing a phone while somebody else plays from home; no signal; somebody stopping, the game ended, somebody taken out; shots
// hit on somebody else's phone sent home; the database without its new rules; and every page of it at three sizes, against
// ui-check.js's rules. Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/friends-check.js [dir for screenshots]
//        (PORT=8874 to choose the port, ONLY=part of a check's name for just those)
'use strict';
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const ACC = require('../js/account.js'), GROUP = require('../js/group.js'), GM = require('../js/game.js'), C = require('../js/core.js');
const { cloud } = require('../tests/cloud.js'), { audit } = require('./ui-check.js'), { hub, until, firebase, person, stranger, together, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3';
const FONTS = /fonts\.(googleapis|gstatic)\.com|ytimg/;
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 700)}`}`); } }

// The people. Two of the family, and two who aren't.
const MATT = { name: 'Matt', email: 'matt@example.com', password: 'long-iron-one', family: 'matthew' }, DAD = { name: 'Pops', email: 'dad@example.com', password: 'putter-please', family: 'dad' };
const RAY = { name: 'Uncle Ray', email: 'ray@example.com', password: 'fairway-nine', family: null }, SUE = { name: 'Sue', email: 'sue@example.com', password: 'birdie-putts', family: null };
const rayFile = (h, name = 'Uncle Ray') => stranger(h, name);

// A phone (or a computer) with its own storage: x, who's signed in on it (a person above, or nobody).
async function phone(browser, g, h, x, { width = 390, height = 844, go = '', key = false, store = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: OUT ? 2 : 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, reducedMotion: 'reduce' });
  const p = await ctx.newPage(), errors = [], said = [], hosts = new Set(), sent = [];
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  ctx.on('request', (r) => { if (/^https?:/.test(r.url())) hosts.add(new URL(r.url()).hostname); });
  await ctx.route(FONTS, (r) => r.abort());
  await ctx.route(/api\.github\.com/, h.route);
  await ctx.route(new RegExp(`localhost:${PORT}/data/\\w+_golf_data\\.json`), h.site);
  await firebase(ctx, g, Object.assign(p, { sent }));
  await ctx.addInitScript((c) => { window.GOLF_ACCOUNTS = c; }, CONFIG);
  const first = Object.assign(x ? { [LS + '.account']: JSON.stringify(x.box) } : {}, x && x.who.family ? { [LS + '.family']: '1' } : {}, key ? { [LS + '.githubToken']: 'test-key-not-real' } : {}, store); // (not a key: the pretend GitHub takes anything)
  await ctx.addInitScript((s) => { if (window.location.protocol === 'http:' && !localStorage.getItem('check.filled')) { localStorage.setItem('check.filled', '1'); Object.keys(s).forEach((k) => localStorage.setItem(k, s[k])); } }, first);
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
const recs = async (g, what) => (await g.records()).filter((n) => what.test(n));
const rec = (g, end) => { const d = [...g.docs.entries()].find(([n]) => n.endsWith(end)); return d ? Object.fromEntries(Object.entries(d[1].fields).map(([k, f]) => [k, Object.values(f)[0]])) : null; };

const CHECKS = {
  async 'a link, from nobody to a name in the game'(b) {
    const g = cloud(), h = hub(), matt = await person(g, MATT), dad = await person(g, DAD), m = await phone(b, g, h, matt, { key: true });
    // Matt makes his link, on Account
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
    // Uncle Ray taps it: he's never been here
    const r = await phone(b, g, h, null, { go: '#join=' + gid });
    ok(await shown(r, '.door-card') && /You’ve been invited to play golf together/.test(await text(r, '.door-join')) && !/join=/.test(r.url()), 'somebody new gets the sign-in page, which says he’s been invited, and the link’s out of the address', [await text(r, '.door-join'), r.url()]);
    await picture(r, 'door');
    await r.fill('#acName', RAY.name); await r.fill('#acEmail', RAY.email); await r.fill('#acPass', RAY.password);
    await Promise.all([r.waitForEvent('load'), r.click('#acGo')]);
    ok(await until(() => shown(r, A('jn-go'))) && await shown(r, '#view-game') && /Play golf with Matt\?/.test(await text(r, '.jn')), 'signed up, he’s asked to join, on the Game tab', [await text(r, '.jn'), r.url()]);
    ok(!/Dad|M2|M3|GitHub/.test(await page(r)), 'with nothing about the family');
    await picture(r, 'invited');
    await tab(r, 'home');
    ok(await shown(r, '#view-home ' + A('jn-go')), 'and on Home');
    await r.click('#view-home ' + A('jn-go'));
    ok(await until(async () => !(await shown(r, '#view-home .jn'))) && (await recs(g, /groups\/.+\/people\/[^/]+$/)).length === 2, 'he taps Join, and he’s in', await g.records());
    await setup(r);
    ok((await all(r, '#tgBox ' + A('tg-who'))).join() === 'Uncle Ray,Matt', 'he can pick Matt', await all(r, '#tgBox ' + A('tg-who')));
    // Dad's phone, with the page open on Home already
    const d = await phone(b, g, h, dad);
    await d.evaluate((x) => { window.location.hash = 'join=' + x; }, gid);
    ok(await until(() => shown(d, '#view-game ' + A('jn-go'))) && !/join=/.test(d.url()), 'one of the family opens it in a page that’s open already: the same question', [await page(d), d.url()]);
    await d.click('#view-game ' + A('jn-go'));
    ok(await until(async () => (await all(d, '#tgBox ' + A('tg-who'))).join() === 'Dad,M2,M3,Uncle Ray'), 'in, with everybody there to pick: the family by their own names, and Uncle Ray', await all(d, '#tgBox ' + A('tg-who')));
    await picture(d, 'joined');
    // back on Matt's
    await fresh(m, '#game');
    await setup(m);
    ok(await until(async () => (await all(m, '#tgBox ' + A('tg-who'))).join() === 'Dad,M2,M3,Uncle Ray'), 'Matt can pick all of them', await all(m, '#tgBox ' + A('tg-who')));
    await m.click('#acBtn'); if (!(await shown(m, '#acWith'))) await m.click('#fold-ac-with > summary');
    ok((await all(m, '.fr-list li > span')).join() === 'Dad,Uncle Ray' && (await all(m, A('fr-out'))).length === 2, 'and Account lists who’s joined', await all(m, '.fr-list li'));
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
    const g = cloud(), h = hub(), file = rayFile(h), { people: [matt, ray] } = await together(g, h, [[MATT], [RAY, file]]), m = await phone(b, g, h, matt);
    const rid = 'u-' + ray.uid;
    await setup(m, 1);
    ok(await until(async () => (await all(m, '#tgBox ' + A('tg-who'))).join() === 'Dad,M2,M3,Uncle Ray'), 'he can pick the family and anybody who’s joined', await all(m, '#tgBox ' + A('tg-who')));
    ok((await pressed(m, '#tgBox ' + A('tg-who'))).join() === 'M2' && /^Just you\. Tap anyone who’s playing with you\.$/.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Tee off' && !(await shown(m, A('tg-how'))), 'it’s just him until he taps somebody', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await picture(m, 'one-phone-alone');
    ok(await until(async () => !(await m.locator('#tgBox ' + A('tg-who') + '[disabled]').count())), 'everyone’s clubs are here', await text(m, '#tgBox'));
    await m.click(`#tgBox ${A('tg-who')}:text-is("Uncle Ray")`);
    ok(/You take turns on this screen, a shot each: M2, then Uncle Ray\./.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Tee off together' && (await pressed(m, A('tg-how'))).join() === 'All on this screen' && !(await shown(m, A('tg-here'))), 'one tap, and it says how it goes, on this screen', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await picture(m, 'one-phone');
    const his = GM.playPools(file.sessions, null, null, (l) => C.recentSessions(l)), n = Object.keys(his).length;
    await rules(m);
    ok(new RegExp(`Uncle Ray ?${n} clubs`).test(await text(m, '#tgBox .tg-list')) && (await pressed(m, A('tg-turns'))).join() === 'A shot each', 'the rest’s behind a tap: Uncle Ray’s clubs are his own', [n, await text(m, '#tgBox .tg-list')]);
    await m.click(A('tg-str', { v: rid, d: 1 }));
    ok(/Uncle Ray gets 1 stroke/.test(await text(m, '#tgBox .note')), 'a stroke for him, and it says so', await text(m, '#tgBox .note'));
    await picture(m, 'one-phone-rules');
    await m.click(A('tg-start'));
    ok(await until(async () => await up(m) === 'M2', 30000) && await shown(m, '#game') && (await pressed(m, A('tg-up'))).join() === 'M2', 'they tee off, M2 first', await page(m));
    await swing(m);
    ok(await until(() => shown(m, A('tg-turn')), 15000) && await text(m, A('tg-turn')) === 'Uncle Ray’s turn' && !(await shown(m, '.gm-pad-c')), 'one shot, and it’s Uncle Ray’s turn', await page(m));
    await picture(m, 'one-phone-turn');
    await m.click(A('tg-turn'));
    ok(await until(async () => await up(m) === 'Uncle Ray') && /Uncle Ray, you’re up/.test(await text(m, '.gm-msg')) && /You get 1 stroke on this hole\./.test(await text(m, '.gm-msg')), 'his go, with where M2’s got to and the stroke he gets', await text(m, '.gm-msg'));
    const clubs = await all(m, '[data-change="gm-club"] option, #game .gm-clubs .chip'), want = Object.keys(his).map((c) => [c, String(Math.round(GM.planYds(his[c])))]);
    ok(want.length === n && want.every(([c, y]) => clubs.some((t) => (t.indexOf(c) === 0 || t.indexOf(C.clubName(c)) === 0) && t.slice(c.length).indexOf(y) >= 0)), 'with his own clubs, and how far he hits each', [want, clubs]);
    await picture(m, 'one-phone-ray');
    await swing(m);
    ok(await until(() => shown(m, A('tg-turn')), 15000) && await text(m, A('tg-turn')) === 'M2’s turn', 'then it’s back to M2', await page(m));
    // Dad's not in it, and somebody goes out of turn: a tap on his name puts it right
    ok((await all(m, A('tg-up'))).join() === 'M21,Uncle Ray1', 'whose turn: only who’s playing, with their strokes', await all(m, A('tg-up')));
    await m.click(A('tg-up', { v: rid }));
    ok(await until(async () => await up(m) === 'Uncle Ray'), 'Uncle Ray goes first', await page(m));
    await m.click(A('gm-pickup'));
    ok(await until(async () => /M2/.test(await text(m, A('gm-next')))), 'he picks up, and it’s M2’s', await text(m, '.gm-controls'));
    await m.click(A('gm-next'));
    ok(await until(async () => await up(m) === 'M2') && await m.locator(A('tg-up', { v: rid })).isDisabled(), 'who plays on by himself', await page(m));
    await pickUp(m);
    ok(await until(() => shown(m, A('tg-next'))) && /M2/.test(await page(m)) && /Uncle Ray/.test(await page(m)), 'the hole’s scores', await page(m));
    await m.click(A('tg-next'));
    ok(await until(() => shown(m, A('tg-again'))) && /Uncle Ray wins/.test(await page(m)), 'then the results: Uncle Ray by his stroke', await page(m));
    await picture(m, 'one-phone-over');
    const hist = (await kept(m, 'matthew', 'game')).history;
    ok(hist.length === 1 && hist[0].with.join() === 'Uncle Ray', 'and it’s in M2’s rounds', hist);
    ok(!(await recs(g, /games/)).length, 'none of it went anywhere');
    // again: the same two, still picked; then one of the others on their own
    await m.click(A('tg-again'));
    ok((await pressed(m, '#tgBox ' + A('tg-who'))).join() === 'M2,Uncle Ray' && /Uncle Ray won/.test(await text(m, '#fold-tg-past > summary')), 'Play again keeps who’s playing, and the game’s among the games together', [await text(m, '#tgBox'), await text(m, '#fold-tg-past > summary')]);
    await pick(m, ['M3']);
    ok(/^Just M3, with M3’s own clubs and shots\.$/.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Tee off as M3', 'or it’s just M3', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await m.click(A('tg-start'));
    ok(await until(async () => await up(m) === 'M3', 30000) && !(await shown(m, A('tg-up'))), 'with nobody to take turns with', await page(m));
    await pickUp(m);
    ok(await until(() => shown(m, A('tg-again'))) && /Round over/.test(await page(m)) && /M3, \+3/.test(await page(m)), 'and his score at the end', await page(m));
    ok((await kept(m, 'brother', 'game')).history.length === 1 && !((await kept(m, 'brother', 'game')).history[0].with || []).length && (await kept(m, 'matthew', 'game')).history.length === 1, 'in M3’s own rounds', await kept(m, 'brother', 'game'));
    await m.click(A('tg-again'));
    await m.evaluate((k) => { const t = JSON.parse(localStorage.getItem(k)); t.last.day = '2026-01-01'; localStorage.setItem(k, JSON.stringify(t)); }, LS + '.together');
    await fresh(m, '#game');
    ok((await pressed(m, '#tgBox ' + A('tg-who'))).join() === 'M2' && await text(m, '#tgGo') === 'Tee off', 'the next day it’s just him again', await text(m, '#tgBox'));
    await m.close();
    // what Ray's own phone puts up for the others, and what it doesn't
    const r = await phone(b, g, h, ray), mine = [...g.docs.keys()].find((k) => k.endsWith('/people/' + ray.uid) && /\/groups\//.test(k)), was = JSON.stringify(g.docs.get(mine));
    ok(await until(() => r.sent.some(([, u, body]) => /commit/.test(u) && body.indexOf('/groups/') > 0)), 'his own phone puts his newest up', r.sent.map((x) => x[1]));
    const now = JSON.stringify(g.docs.get(mine)), sent = r.sent.map((x) => x[2]).join();
    ok(!/secret|ray@example/i.test(now + was) && /Uncle Ray/.test(now) && !/A secret/.test(sent), 'with none of his goals, notes or email in it', now.slice(0, 300));
    await r.close();
  },

  async 'everybody on their own phone'(b) {
    const g = cloud(), h = hub(), { gid, people: [matt, dad, ray] } = await together(g, h, [[MATT], [DAD], [RAY, rayFile(h)]]), m = await phone(b, g, h, matt), rid = 'u-' + ray.uid;
    await setup(m, 1);
    await pick(m, ['Dad', 'M2', 'Uncle Ray'], 'own');
    ok(/You each play on your own phone or computer, at the range or at home/.test(await text(m, '#tgBox .note')) && await text(m, '#tgGo') === 'Start the game', 'each on their own phone, it says how that goes', [await text(m, '#tgBox'), await text(m, '#tgGo')]);
    await rules(m);
    ok(/Dad ?On their own phone/.test(await text(m, '#tgBox .tg-list')) && /M2 ?On this phone/.test(await text(m, '#tgBox .tg-list')) && !(await shown(m, A('tg-turns'))), 'and who plays where, with no turns to take', await text(m, '#tgBox'));
    await m.click('#tgBox ' + A('tg-str', { v: rid, d: 1 }));
    await picture(m, 'own-setup');
    await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')) && /Your game with Dad and Uncle Ray/.test(await page(m)) && /Uncle Ray hasn’t started yet · gets 1 stroke/i.test(await page(m)), 'it’s made, and says who’s in it', await page(m));
    await picture(m, 'own-ready');
    const games = await recs(g, /groups\/.+\/games\//), at = '/games/' + games[0].split('/games/')[1], card = (k) => GROUP.readCard((rec(g, at) || {})['c' + k]);
    ok(games.length === 1 && games[0].indexOf('groups/' + gid) === 0, 'one record of it, in their group', games);
    // Uncle Ray's phone: it's on his Home when he opens it
    const r = await phone(b, g, h, ray);
    ok(await until(() => shown(r, '#view-home .og')) && /Matt started a game with you/.test(await text(r, '#view-home .og')) && /Hole 3 at TPC Harding Park, stroke play/.test(await text(r, '#view-home .og')), 'Uncle Ray finds it on Home', await text(r, '#view-home'));
    ok(!/Dad|M2|M3|GitHub/.test(await page(r)), 'with nobody called what only the family call them', await page(r));
    await picture(r, 'own-home');
    await r.click('#view-home ' + A('og-go'));
    ok(await until(() => shown(r, '.og-ready')) && /Matt’s game/.test(await page(r)) && /Pops/.test(await page(r)), 'whose it is and who’s in it', await page(r));
    await picture(r, 'own-invited');
    await r.click(A('og-play'));
    await r.waitForSelector('#game', { timeout: 30000 });
    ok(!(await shown(r, '.gm-who')) && !(await shown(r, A('tg-go'))) && /Pops and Matt haven’t started yet/.test(await text(r, '#tgOthers')), 'straight onto the tee: no phone to pass, and a line about the others', [await text(r, '#tgOthers')]);
    await swing(r);
    ok(await until(async () => (await kept(r, rid, 'online')).games[at.slice(7)].players.find((p) => p.here).round.cards[0].strokes > 0, 12000), 'he hits one of his own shots', await text(r, '.gm-status'));
    const seat = rec(g, at).p0 === ray.uid ? 0 : rec(g, at).p1 === ray.uid ? 1 : 2;
    ok(await until(() => card(seat).h.some((x) => x.s > 0), 9000), 'and it goes up', rec(g, at));
    ok(await sees(m, /Uncle Ray Hole 3, 1 stroke, \d+ (yds|ft) to go/i), 'Matt sees where he is', await page(m));
    await picture(m, 'own-ready-later');
    await r.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); });
    await until(async () => { if (await r.locator(A('gm-pickup')).isEnabled().catch(() => false)) return true; return false; }, 15000);
    await picture(r, 'own-hole');
    await r.click(A('gm-pickup')); await r.click(A('gm-next'));
    ok(await until(async () => /You’ve finished/.test(await page(r))) && /Still playing: Pops and Matt|Still playing: Matt and Pops/.test(await page(r)), 'done, he sees who’s still playing', await page(r));
    await picture(r, 'own-finished');
    // Dad's, which was open on Home all along: it turns up by itself
    const d = await phone(b, g, h, dad);
    ok(await until(() => shown(d, '#view-home .og')) && /M2 started a game with you/.test(await text(d, '#view-home .og')), 'Dad finds it too, from M2', await text(d, '#view-home .og'));
    await d.click('#view-home ' + A('og-go')); await d.click(A('og-play'));
    await pickUp(d, { look: async () => ok(/Uncle Ray finished/.test(await text(d, '#tgOthers')), 'Uncle Ray’s finished, it says as he plays', await text(d, '#tgOthers')) });
    ok(await until(async () => /You’ve finished/.test(await page(d))) && /Still playing: M2/.test(await page(d)), 'then he’s done', await page(d));
    await d.click('nav.tabs [data-tab="home"]');
    ok(/You’ve finished/.test(await text(d, '#view-home .og')) && /M2 hasn’t started yet/.test(await text(d, '#view-home .og')), 'Home says how it stands', await text(d, '#view-home .og'));
    // and Matt last, so it's over the moment he's done
    const seat2 = [0, 1, 2].find((k) => rec(g, at)['p' + k] === dad.uid);
    ok(await until(() => card(seat2).h.some((x) => x.d)), 'Dad’s card’s up');
    await m.click(A('og-play'));
    await pickUp(m);
    ok(await until(() => shown(m, '.tg-over'), 3500) && /Uncle Ray wins/.test(await page(m)), 'the last to finish sees who won at once', await page(m));
    await picture(m, 'own-over');
    ok(await sees(r, /Uncle Ray wins/) && await shown(r, '.tg-over'), 'and it comes up on Uncle Ray’s, waiting there', await page(r));
    await fresh(d);
    ok(await until(async () => /is over/.test(await text(d, '#view-home .og'))) && /Uncle Ray won/.test(await text(d, '#view-home .og')), 'and on Dad’s Home, next time he looks', await text(d, '#view-home .og'));
    await picture(d, 'own-home-over');
    await d.click('#view-home ' + A('og-go'));
    ok(/Uncle Ray wins/.test(await page(d)), 'with the results a tap away', await page(d));
    // the same on every phone, and in everyone's rounds
    const cards = await Promise.all([m, r, d].map((p) => all(p, '.tg-over .tg-card tbody td')));
    ok(cards.every((x) => x.slice(1).map((t) => t.replace(/\D.*/, '')).sort().join() === cards[0].slice(1).map((t) => t.replace(/\D.*/, '')).sort().join()), 'the same card on all of them', cards);
    const hist = await Promise.all([[m, 'matthew'], [r, rid], [d, 'dad']].map(async ([p, id]) => ((await kept(p, id, 'game')) || {}).history || []));
    ok(hist.every((x) => x.length === 1 && x[0].holes === 1 && x[0].with.length === 2), 'and one round each in Your rounds, saying who with', hist);
    await d.click(A('tg-again'));
    ok(await shown(d, '#tgBox .tg-setup') && !(await shown(d, '.og')), 'then it’s put away');
    await d.click('#fold-tg-past > summary');
    ok(/Uncle Ray won/.test(await text(d, '#fold-tg-past .gm-rounds')), 'and it’s among the games together', await text(d, '#fold-tg-past'));
    await fresh(d);
    await d.waitForTimeout(400);
    ok(!(await shown(d, '.og')), 'and it doesn’t come back');
    await m.close(); await r.close(); await d.close();
  },

  async 'two sharing a phone, one at home with no signal'(b) {
    const g = cloud(), h = hub(), { people: [matt, ray] } = await together(g, h, [[MATT], [RAY, rayFile(h)]]), m = await phone(b, g, h, matt), rid = 'u-' + ray.uid;
    await setup(m, 'front');
    await pick(m, ['M2', 'M3', 'Uncle Ray'], 'own');
    await rules(m);
    ok(/M3 ?On this phone/.test(await text(m, '#tgBox .tg-list')) && (await all(m, '#tgBox ' + A('tg-here'))).join() === 'Uncle Ray' && /M3 hasn’t joined with your link, so plays on this one/.test(await text(m, '#tgBox')), 'M3 hasn’t joined, so he plays on this one', await text(m, '#tgBox'));
    await m.click('#tgBox ' + A('tg-here'));
    ok(await m.locator(A('tg-start')).isDisabled() && /Everyone’s sharing this phone, so pick All on this screen/.test(await text(m, '#tgGo')), 'with everybody on this phone, that’s a game on this screen', await text(m, '#tgGo'));
    await m.click('#tgBox ' + A('tg-here')); await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')) && /How you’ll all hit/.test(await page(m)), 'on', await page(m));
    await m.click(A('og-play'));
    await m.waitForSelector('#game', { timeout: 30000 });
    ok(await up(m) === 'M2' && (await all(m, A('tg-up'))).join() === 'M2,M3', 'the two of them take turns on this one', [await up(m), await all(m, A('tg-up'))]);
    await swing(m);
    ok(await until(async () => await text(m, A('tg-turn')) === 'M3’s turn', 15000) && /Uncle Ray hasn’t started yet/.test(await text(m, '#tgOthers')), 'a shot each, with a line about Uncle Ray', await page(m));
    await picture(m, 'share-turn');
    await m.click(A('tg-turn'));
    await until(async () => await up(m) === 'M3');
    await pickUp(m);
    ok(await until(async () => await up(m) === 'M2'), 'M3 picks up, and M2 plays on', await page(m));
    await pickUp(m);
    ok(await until(() => shown(m, A('tg-next'))) && /Uncle Ray Not there yet/.test(await page(m)), 'the hole’s scores: Uncle Ray isn’t there yet, and nobody waits for him', await page(m));
    await picture(m, 'share-hole');
    // at home: he starts, loses his signal, and plays on
    const r = await phone(b, g, h, ray, { go: '#game' }), games = await recs(g, /groups\/.+\/games\//), at = '/games/' + games[0].split('/games/')[1], seat = [0, 1, 2].find((k) => rec(g, at)['p' + k] === ray.uid), his = () => GROUP.readCard(rec(g, at)['c' + seat]).h.filter((x) => x.d).length;
    ok(await until(() => shown(r, '#view-game .og')) && await shown(r, A('gm-start')), 'a game that’s waiting doesn’t take the Game tab over', await page(r));
    await r.click('#view-game ' + A('og-go')); await r.click(A('og-play'));
    await r.waitForSelector('#game', { timeout: 30000 });
    await until(() => GROUP.readCard(rec(g, at)['c' + seat]).on === 1);
    await r.context().setOffline(true); r.offline = true;
    await pickUp(r);
    ok(await until(() => shown(r, A('tg-next'))) && /Uncle Ray 8/.test(await page(r)), 'the hole’s scores with no signal', await page(r));
    await r.click(A('tg-next')); await pickUp(r); await r.click(A('tg-next'));
    ok((await kept(r, rid, 'online')).games[at.slice(7)].players[seat].round.cards.filter((c) => c.done).length === 2 && his() === 0, 'he plays on, and it’s kept on his phone', his());
    r.offline = false; await r.context().setOffline(false);
    ok(await until(() => his() === 2), 'then it goes up, with a signal', rec(g, at));
    ok(await sees(m, /Uncle Ray On the tee at hole 3 \+8/i), 'and Matt sees it', await page(m));
    // closed and opened again, he's back where he was
    await fresh(r); await tab(r, 'home');
    ok(await until(async () => /You’re on hole 3/.test(await text(r, '#view-home .og'))), 'opened again: Home says where he’s got to', await text(r, '#view-home .og'));
    await tab(r, 'game');
    ok(await until(() => shown(r, '#game'), 20000) && /Hole 3/.test(await text(r, '.gm-title')) && /after 1 hole/.test(await text(r, '#tgOthers')), 'and the Game tab goes straight back into it', [await text(r, '.gm-title'), await text(r, '#tgOthers')]);
    // he leaves; the two of them play on, and Matt ends it
    await r.click(A('tg-quit'));
    ok(/Leave the game\? The others play on without you\. Your 2 holes go in Your rounds/.test(r.said.pop()) && await shown(r, '#tgBox .tg-setup') && !(await shown(r, '.og')), 'he leaves it', [r.said, await page(r)]);
    const left = (await kept(r, rid, 'game')).history;
    ok(left.length === 1 && left[0].holes === 2 && left[0].label === '2 of Front 9' && await until(() => rec(g, at)['x' + seat] === true), 'his two holes are in his rounds, and the others are told', [left, rec(g, at)]);
    ok(await sees(m, /Uncle Ray stopped after 2 holes/), 'Matt’s says he stopped', await page(m));
    await m.click(A('tg-next')); await pickUp(m); await pickUp(m);
    ok(await until(async () => /Hole 2/.test(await text(m, '.gm-title')) && await shown(m, A('tg-next'))) && !/Not there yet/.test(await page(m)), 'they play on', await page(m));
    await m.click(A('tg-quit'));
    ok(/End the game for everyone\? The 2 holes everyone has finished count/.test(m.said.pop()) && /Game ended/.test(await page(m)) && /M2 and M3 tie/.test(await page(m)) && /Uncle Ray stopped after 2 holes/.test(await page(m)), 'he ends it: the two of them tie', [m.said, await page(m)]);
    await picture(m, 'share-over');
    ok(await until(() => rec(g, at).over === true), 'for everybody');
    const both = await Promise.all(['matthew', 'brother'].map(async (id) => (await kept(m, id, 'game')).history));
    ok(both.every((x) => x.length === 1 && x[0].holes === 2), 'two holes each in their rounds', both);
    await m.close(); await r.close();
  },

  async 'a phone put away as he finishes'(b) {
    const g = cloud(), h = hub(), { people: [matt, ray] } = await together(g, h, [[MATT], [RAY, rayFile(h)]]), m = await phone(b, g, h, matt);
    await setup(m, 1); await pick(m, ['M2', 'Uncle Ray'], 'own'); await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')), 'a game’s on');
    const at = '/games/' + (await recs(g, /groups\/.+\/games\//))[0].split('/games/')[1], seat = rec(g, at).p0 === ray.uid ? 0 : 1, done = () => GROUP.readCard(rec(g, at)['c' + seat]).h.filter((x) => x.d).length;
    const r = await phone(b, g, h, ray);
    await until(() => shown(r, '#view-home .og')); await r.click('#view-home ' + A('og-go')); await r.click(A('og-play')); await r.waitForSelector('#game', { timeout: 30000 });
    // no signal at the last hole, and he shuts the page; Matt finishes after him, so it's all over but for his card
    await r.context().setOffline(true); r.offline = true;
    await pickUp(r);
    ok(await until(async () => /You’ve finished/.test(await page(r))) && done() === 0, 'he finishes with no signal', await page(r));
    await tab(r, 'home'); await r.goto('about:blank');
    await m.click(A('og-play')); await pickUp(m);
    ok(await until(async () => /Still playing: Uncle Ray/.test(await page(m))), 'Matt’s done too, as far as his phone knows', await page(m));
    r.offline = false; await r.context().setOffline(false);
    await fresh(r);
    ok(await until(() => done() === 1) && await shown(r, '#view-home'), 'opened again on Home, his last hole goes up, though the game’s over on his phone', [rec(g, at), await page(r)]);
    ok(await sees(m, /M2 and Uncle Ray tie|wins/) && await shown(m, '.tg-over'), 'and Matt sees who won', await page(m));
    await m.close(); await r.close();
  },

  async 'taken out, and leaving'(b) {
    const g = cloud(), h = hub(), { gid, people: [matt, dad, ray] } = await together(g, h, [[MATT], [DAD], [RAY, rayFile(h)]]), m = await phone(b, g, h, matt), rid = 'u-' + ray.uid;
    await setup(m, 'front'); await pick(m, ['Dad', 'M2', 'Uncle Ray'], 'own'); await m.click(A('tg-start'));
    ok(await until(() => shown(m, '.og-ready')), 'a game’s on');
    const r = await phone(b, g, h, ray);
    ok(await until(() => shown(r, '#view-home .og')) && await until(async () => (await r.evaluate(() => Object.keys(localStorage).filter((k) => k.indexOf('golfTracker.v3.pal.') === 0).length)) === 2), 'Uncle Ray has it, and copies of the other two');
    await r.click('#view-home ' + A('og-go')); await r.click(A('og-play')); await pickUp(r);
    await m.click('#acBtn'); await m.click('#fold-ac-with > summary');
    await m.click('.fr-list li:has-text("Uncle Ray") ' + A('fr-out'));
    ok(/Uncle Ray/.test(m.said.pop()) && await until(async () => (await all(m, '.fr-list li > span')).join() === 'Dad'), 'Matt takes him out', [m.said, await all(m, '.fr-list li > span')]);
    ok(!(await recs(g, new RegExp(`groups/.+/people/${ray.uid}`))).length && rec(g, 'groups/' + gid).out === ray.uid, 'and his copy’s gone', await g.records());
    // his phone finds out
    await fresh(r);
    ok(await until(async () => !(await r.evaluate(() => Object.keys(localStorage).filter((k) => /pals|\.pal\./.test(k)).length))), 'nothing of theirs stays on his phone', await r.evaluate(() => Object.keys(localStorage)));
    ok(/You’ve been taken out of Matt’s group/.test(await r.evaluate(() => document.body.innerText)) && !(await shown(r, '.og')), 'it tells him', await page(r));
    ok(((await kept(r, rid, 'game')) || {}).history.length === 1, 'the hole he’d finished is in his rounds', await kept(r, rid, 'game'));
    await fresh(r, '#join=' + gid);
    ok(await until(async () => /You’ve been taken out of Matt’s group/.test(await text(r, '.jn'))) && !(await shown(r, A('jn-go'))), 'and the link won’t let him back in', await text(r, '.jn'));
    await r.click('#view-game ' + A('jn-no'));
    await setup(r); await r.click(A('fr-add'));
    ok(/Make my link/.test(await text(r, '#tgBox')) && (await all(r, '#tgBox ' + A('tg-who'))).join() === 'Uncle Ray' && await text(r, '#tgGo') === 'Tee off', 'he can make a group of his own, or play alone', await text(r, '#tgBox'));
    // Dad goes by himself
    const d = await phone(b, g, h, dad);
    ok(await until(() => shown(d, '#view-home .og')), 'Dad’s still in the game');
    await d.click('#acBtn'); await d.click('#fold-ac-with > summary');
    ok(!(await shown(d, A('fr-out'))), 'only whoever made it takes people out');
    await d.click(A('fr-leave'));
    ok(/Stop playing with them\?/.test(d.said.pop()) && await until(async () => /Nobody yet/.test(await text(d, '#fold-ac-with')) || await shown(d, A('fr-make'))), 'Dad leaves', await text(d, '#acWith'));
    ok(!(await recs(g, new RegExp(`groups/.+/people/${dad.uid}`))).length && !(await d.evaluate(() => Object.keys(localStorage).filter((k) => /pals|\.pal\./.test(k)).length)), 'and his copy’s gone too', await g.records());
    await tab(d, 'home');
    ok(!(await shown(d, '.og')), 'with the game');
    await m.close(); await r.close(); await d.close();
  },

  async 'shots hit on somebody else’s phone'(b) {
    const g = cloud(), h = hub(), { people: [matt, dad, ray] } = await together(g, h, [[MATT], [DAD], [RAY, rayFile(h)]]), rid = 'u-' + ray.uid;
    const shots = (n, club) => JSON.stringify({ v: 1, shots: Array.from({ length: n }, (_, i) => ({ id: 's' + i, date: '2026-12-27', played: true, r: { time: `13:0${i}`, club, carry_yds: 141.5 + i, total_yds: 150 + i, ball_speed_mph: 101, club_speed_mph: 74, smash_factor: 1.36, launch_deg: 18.2, offline_ft: i ? -12 : 9 }, ...(i === 1 ? { part: true } : {}) })) });
    const m = await phone(b, g, h, matt, { go: '#sessions', store: { [`${LS}.matthew.guest.${ray.uid}`]: shots(3, '7i'), [LS + '.dad.live']: shots(2, 'PW'), [LS + '.brother.live']: shots(1, '9i') } });
    const mine = '#lvSave-' + rid;
    ok(await until(async () => /Send all 3 to Uncle Ray/.test(await text(m, mine))) && /Uncle Ray’s shots, read off the screen/.test(await text(m, mine)), 'they’re on Sessions, to send', await text(m, mine));
    ok(/Send all 2 to Dad/.test(await text(m, '#lvSave-dad')) && /needs the GitHub key/.test(await text(m, '#lvSave-brother')) && await m.locator('#lvSave-brother ' + A('lv-save')).isDisabled(), 'Dad’s too, with no key here; M3 hasn’t joined', [await text(m, '#lvSave-dad'), await text(m, '#lvSave-brother')]);
    await m.click(mine + ' ' + A('lv-day'));
    await picture(m, 'send');
    await m.click(mine + ' ' + A('lv-save')); 
    ok(await until(async () => !(await shown(m, mine))) && (await recs(g, new RegExp(`people/${ray.uid}/shots/`))).length === 1 && !(await m.evaluate((k) => localStorage.getItem(k), `${LS}.matthew.guest.${ray.uid}`)), 'sent, and off this phone', await g.records());
    await m.click('#lvSave-dad ' + A('lv-save'));
    ok(await until(async () => !(await shown(m, '#lvSave-dad'))) && (await recs(g, new RegExp(`people/${dad.uid}/shots/`))).length === 1, 'and Dad’s');
    const r = await phone(b, g, h, ray);
    ok(await until(async () => /Matt sent you 3 shots you hit/.test(await r.evaluate(() => document.body.innerText))) && await until(async () => !(await recs(g, new RegExp(`people/${ray.uid}/shots/`))).length), 'his own phone has them, and takes them off the list', await g.records());
    await fresh(r, '#sessions');
    ok(await until(() => shown(r, '#lvSave')) && /Add all 3 to your sessions/.test(await text(r, '#lvSave')), 'ready to add', await text(r, '#lvSave'));
    await r.click('#lvSave ' + A('lv-save'));
    const box = { v: null }, a = ACC.make({ config: CONFIG, fetch: g.fetch, keep: { get: () => box.v, set: (v) => { box.v = v; } } });
    await a.signIn(RAY.email, RAY.password);
    ok(await until(async () => { const f = JSON.parse((await a.getFile()).text), s = f.sessions.find((x) => x.date === '2026-12-27'); return !!s && s.shots.length === 3 && s.shots[0].carry_yds === 141.5 && s.shots[1].partial === true && s.shots[2].smash_factor === 1.36 && s.shots[1].offline_ft === -12; }, 9000), 'and in his own sessions, number for number');
    await m.close(); await r.close();
  },

  async 'before the new rules are in'(b) {
    const g = cloud(), h = hub();
    g.old = true;
    const ray = await person(g, RAY, rayFile(h)), matt = await person(g, MATT), r = await phone(b, g, h, ray), m = await phone(b, g, h, matt);
    ok(await until(() => shown(r, '#view-home .hm-last')) && !(await shown(r, '.jn')) && !(await shown(r, '.og')), 'the site’s as it was');
    await tab(r, 'rounds'); if (!(await shown(r, '#fold-courses .crs'))) await r.click('#fold-courses > summary');
    await r.click(A('crs-star', { id: 'sharp-park' }));
    ok(await until(async () => JSON.parse((await ray.acc.getFile()).text).my_courses), 'and what he changes is saved');
    await setup(m);
    ok((await all(m, '#tgBox ' + A('tg-who'))).join() === 'Dad,M2,M3', 'the family play on one phone, as before', await all(m, '#tgBox ' + A('tg-who')));
    await m.click(A('fr-add')); await m.click(A('fr-make'));
    ok(await until(async () => /isn’t switched on yet/.test(await text(m, '#tgBox .fr-say'))), 'a link says it isn’t switched on yet', await text(m, '#tgBox .fr-say'));
    await picture(m, 'old-rules');
    await fresh(r, '#join=' + 'b'.repeat(24));
    ok(await until(async () => /isn’t switched on yet/.test(await text(r, '.jn'))) && await shown(r, A('jn-retry')), 'and so does one that’s tapped', await text(r, '.jn'));
    const n = g.asked.length;
    await r.waitForTimeout(1500);
    ok(g.asked.length === n, 'and it doesn’t keep asking', g.asked.slice(n));
    g.old = false;
    await m.click(A('fr-make'));
    ok(await until(() => shown(m, '#tgBox .fr-url')), 'once they’re in, it works');
    await m.close(); await r.close();
  }
};
// Every page of it, with a long name in it, against ui-check.js's rules; and nothing on somebody else's page that only the family say.
const LONG = { name: 'Bartholomew Fitzwilliam-Smythe', email: 'bart@example.com', password: 'a-long-name-too', family: null };
[320, 390, 1280].forEach((w) => {
  CHECKS[`every page, ${w} px`] = async (b) => {
    const g = cloud(), h = hub(), { gid, people: [matt, dad, bart] } = await together(g, h, [[MATT], [DAD], [LONG, rayFile(h, LONG.name)]]), size = { width: w, height: w < 1024 ? 844 : 860 }, found = [], bid = 'u-' + bart.uid;
    const look2 = async (p, where, his) => {
      await p.waitForTimeout(120);
      const r = await p.evaluate(audit, w);
      if (r.scroll > 1) found.push(`${where}: ${r.scroll}px too wide (${r.overflow.slice(0, 2).join(', ')})`);
      ['off', 'small', 'taps', 'contrast'].forEach((k) => r[k].forEach((x) => found.push(`${where}: ${k === 'small' ? 'under 16px' : k} ${x[0]} ${x[1]}`)));
      // (M3, who hasn't joined and plays on Matt's phone, goes by what Matt's page calls him)
      const said = his && /.{0,40}(Matthew|\bDad\b|\bM2\b|GitHub|[Dd]ata file|[Ff]amily).{0,30}/.exec(await p.evaluate(() => document.body.innerText));
      if (said) found.push(`${where}: “${said[0]}”`);
      await picture(p, `${w}-${where.replace(/\W+/g, '-')}`);
    };
    // an invitation, to somebody new and to somebody in another group already
    const n = await phone(b, g, h, null, { ...size, go: '#join=' + gid });
    await look2(n, 'the sign-in page, invited', true);
    await n.close();
    const sue = await person(g, SUE), own = await phone(b, g, h, sue, { ...size, go: '#join=' + gid });
    await until(() => shown(own, A('jn-go'))); await look2(own, 'invited, the Game tab', true);
    await tab(own, 'home'); await look2(own, 'invited, Home', true);
    await own.click('#acBtn'); await own.click('#fold-ac-with > summary'); await look2(own, 'Account, nobody yet', true);
    await own.click(A('fr-make')); await until(() => shown(own, '.fr-url')); await look2(own, 'Account, his link', true);
    await setup(own); await look2(own, 'the setup, nobody’s joined', true); await own.click(A('fr-add')); await look2(own, 'the setup, his link', true);
    await own.close();
    // a game: Matt and M3 on one phone, Dad and Bartholomew on their own (their cards written the way their phones do)
    const m = await phone(b, g, h, matt, { ...size, store: { [`${LS}.matthew.guest.${bart.uid}`]: JSON.stringify({ v: 1, shots: [{ id: 's1', date: '2026-12-27', played: true, r: { time: '13:00', club: '7i', carry_yds: 141, offline_ft: 6 } }] }) } });
    await setup(m, 1); await pick(m, ['Dad', 'M2', 'M3', 'Bartholomew']); await look2(m, 'the setup, four on this screen');
    await m.click('#tgBox ' + A('tg-how', { v: 'own' })); await rules(m);
    await m.click(A('tg-game', { v: 'skins' })); await m.click('#tgBox ' + A('tg-str', { v: 'dad', d: 1 })); await m.click(A('fr-add'));
    await look2(m, 'the setup, each on their own');
    await m.click(A('tg-start')); await until(() => shown(m, '.og-ready')); await look2(m, 'ready');
    const p = await phone(b, g, h, bart, size);
    await until(() => shown(p, '#view-home .og')); await look2(p, 'a game waiting, Home', true);
    await p.click('#view-home ' + A('og-go')); await look2(p, 'a game waiting, ready', true);
    await m.click(A('og-play')); await m.waitForSelector('#game', { timeout: 30000 }); await m.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); }); await look2(m, 'a hole');
    await swing(m); await until(() => shown(m, A('tg-turn')), 15000); await look2(m, 'between turns');
    await m.click(A('tg-turn')); await until(async () => await up(m) === 'M3'); await look2(m, 'the next one’s turn');
    await pickUp(m); await pickUp(m); await until(async () => /Everyone here’s finished/.test(await page(m))); await m.click(A('tg-card')); await look2(m, 'finished, waiting for the rest');
    await tab(m, 'home'); await look2(m, 'Home, a game going');
    const at = (await recs(g, /groups\/.+\/games\//))[0].split('/games/')[1], seats = rec(g, '/games/' + at), k = (uid) => [0, 1, 2, 3].find((i) => seats['p' + i] === uid), card = (s) => JSON.stringify({ t: Date.now(), on: 3, h: [{ n: 3, s, d: 1, pin: 12 }] });
    await dad.acc.play(at, { ['c' + k(dad.uid)]: card(5) }); await bart.acc.play(at, { ['c' + k(bart.uid)]: card(3) });
    await fresh(m); ok(await until(async () => /is over/.test(await text(m, '#view-home .og'))), 'over, on Home', await text(m, '#view-home .og')); await look2(m, 'Home, a game over');
    await m.click('#view-home ' + A('og-go')); await until(() => shown(m, '.tg-over')); await look2(m, 'the results');
    ok(/Bartholomew wins/.test(await page(m)), 'won with the lowest score', await page(m));
    ok(await sees(p, /Bartholomew(?: Fitzwilliam-Smythe)? wins/), 'on his phone too, which was waiting there', await page(p)); await look2(p, 'the results, his', true);
    await m.click('#acBtn'); await m.click('#fold-ac-with > summary'); await look2(m, 'Account, who’s joined');
    await m.evaluate(() => { window.location.hash = 'sessions'; }); await m.click(`#lvSave-${bid} ` + A('lv-day')); await look2(m, 'shots to send');
    ok(!found.length, `at ${w} px`, [...new Set(found)].slice(0, 12));
    await m.close(); await p.close();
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
