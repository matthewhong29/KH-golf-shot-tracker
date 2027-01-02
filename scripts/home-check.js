#!/usr/bin/env node
// Checks Home (js/home.js, and "Home" in js/app.js) end to end in a browser with a pretend Firebase:
// the four places and Back to Home from each, a range plan, photos, a round and an old link picked up
// where they were left, its numbers against Stats', everything there is to try, the goals, the week's
// challenge from Monday to the next one, a page left open overnight, and a phone with no sessions or no
// signal. Needs Playwright (preinstalled in Claude's cloud sessions). Usage: node scripts/home-check.js [dir for screenshots]
//        (PORT=8816 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const HOME = require('../js/home.js');
const WEEK = require('../js/week.js');
const { hub, until, again, ours } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', DAY = '2026-12-20';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); } }

// A phone with its own storage, in this pretend world. address: what follows the site's own
// (a player and nothing else, unless told); first: what's on the phone already, by key.
async function phone(browser, h, { address = '?player=gus', width = 390, at = DAY + 'T10:00:00', first = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024 });
  const p = await ctx.newPage(), errors = [], says = [];
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { says.push(d.message()); d.accept(); });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ours(ctx, h);
  await ctx.addInitScript((list) => { if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); Object.keys(list).forEach((k) => localStorage.setItem('golfTracker.v3.' + k, JSON.stringify(list[k]))); } }, first);
  await p.clock.install({ time: new Date(at) });
  await p.goto(BASE + address);
  await p.waitForSelector('.view:not([hidden])');
  return Object.assign(p, { errors, says, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
// The page's clock on by half a minute at a time, n times, never while it's waiting for an answer: one still out then would run out of time.
function halfMinutes(p) {
  const out = new Set(); let last = 0;
  p.on('request', (r) => { out.add(r); last = Date.now(); });
  for (const e of ['requestfinished', 'requestfailed']) p.on(e, (r) => { out.delete(r); last = Date.now(); });
  const quiet = async () => { await p.waitForTimeout(20); await until(() => !out.size && Date.now() - last > 30); };
  return async (n) => { for (let i = 0; i < n; i++) { await quiet(); await p.clock.runFor(30000); } await quiet(); };
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `home-${name}.png`), fullPage: true }); };
const tab = (p, t) => p.click(`nav.tabs [data-tab="${t}"]`);
// Where he is: the tab, the page of Stats, the address, and how far down
const at = (p) => p.evaluate(() => ({ tab: document.querySelector('nav.tabs [aria-current="page"]').dataset.tab, sub: document.querySelector('#subTabs').hidden ? '' : document.querySelector('#subTabs [aria-current="page"]').dataset.tab, hash: location.hash, top: Math.round(scrollY) }));
const isAt = async (p, t, hash, sub = '') => { const w = await at(p); return w.tab === t && w.hash === hash && w.sub === sub; };
const inView = (p, q) => p.evaluate((s) => { const e = document.querySelector(s); if (!e || e.closest('[hidden]')) return false; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= -3 && r.top < innerHeight - 40; }, q);
const tile = (p, a) => text(p, '.hm-tile' + A(a));
const lit = (p) => all(p, '.hm-tile.on');
const back = async (p) => { await p.goBack(); return until(() => isAt(p, 'home', '#home')); };

const CHECKS = {
  async 'the four places, and Back'(b) {
    const h = hub(), p = await phone(b, h, { address: '' });
    ok(await isAt(p, 'home', '#home') && await inView(p, '.hm-tiles') && /^Gus · The H Golf|^Home · Gus/.test(await p.title()), 'the site opens on Home', [await at(p), await p.title()]);
    ok((await all(p, 'nav.tabs button')).join() === 'Home,Stats,Practice,Rounds,Game' && (await p.evaluate(() => Array.from(document.querySelectorAll('nav.tabs .tl')).every((e) => e.getBoundingClientRect().width > 20))), 'five tabs, with their names');
    ok(!(await lit(p)).length && /-ball plan$/.test(await tile(p, 'hm-range')), 'nothing’s half done, and the range has a plan ready', [await lit(p), await tile(p, 'hm-range')]);
    await picture(p, 'gus');
    await p.click(A('hm-range'));
    ok(await isAt(p, 'tips', '#tips') && await inView(p, '#plTitle') && (await at(p)).top === 0, 'at the range: the plan', await at(p));
    ok(await back(p) && await inView(p, '.hm-tiles') && (await at(p)).top === 0, 'Back comes back to Home', await at(p));
    await p.click(A('hm-course'));
    ok(await isAt(p, 'rounds', '#rounds') && await inView(p, A('bk-new')), 'on the course: Rounds', await at(p));
    // the Home tab does the same as Back, so a few trips don't pile up
    const deep = () => p.evaluate(() => history.length), n = await deep();
    for (const t of ['home', 'stats', 'home', 'game', 'home', 'tips', 'home']) { await tab(p, t); await until(async () => (await at(p)).tab === t && (await at(p)).hash === '#' + ({ stats: 'numbers' }[t] || t)); }
    ok(await isAt(p, 'home', '#home') && await deep() === n, 'Home by its tab goes back too', [await at(p), n, await deep()]);
    await p.click(A('hm-home'));
    ok(await isAt(p, 'tips', '#tips') && await until(async () => await p.locator('#sg-putt').count() === 1), 'at home: the putting and chipping tests, though the plan was open before', await at(p));
    await tab(p, 'home');
    await until(() => isAt(p, 'home', '#home'));
    const chooser = p.waitForEvent('filechooser', { timeout: 3000 }).then((c) => c.isMultiple(), () => null);
    await p.click(A('hm-after'));
    ok(await chooser === true, 'after the range: straight to his photos');
    await p.close();
  },

  async 'Back from further in'(b) {
    const h = hub(), p = await phone(b, h);
    await p.click(A('hm-last'));
    ok(await isAt(p, 'stats', '#numbers', 'stats'), 'the last session opens its numbers on Stats', await at(p));
    await p.click('#subTabs [data-tab="sessions"]');
    await p.click(A('open-session'));
    ok(await isAt(p, 'stats', '#sessions', 'sessions') && await p.locator(A('close-session')).count() > 0, 'then a session’s own page', await at(p));
    await p.goBack();
    ok(await until(async () => await isAt(p, 'stats', '#sessions', 'sessions') && !(await p.locator(A('close-session')).count())), 'Back goes to the list', await at(p));
    ok(await back(p), 'and again, to Home', await at(p));
    await p.goForward();
    ok(await until(() => isAt(p, 'stats', '#sessions', 'sessions')), 'Forward goes back to Sessions', await at(p));
    await p.click(A('open-session'));
    await tab(p, 'home');
    ok(await until(() => isAt(p, 'home', '#home')) && await inView(p, '.hm-tiles'), 'Home from a session’s page', await at(p));
    // his page and nobody else's
    ok(!(await p.locator('#players').isVisible()) && !/player=/.test(p.url()), 'no names across the top, and none in the address', p.url());
    await p.close();
  },

  async 'picked up where he left off'(b) {
    const h = hub(), p = await phone(b, h);
    // a range plan he's in the middle of
    await p.click(A('hm-range'));
    await p.click(A('pl-start'));
    await p.clock.fastForward(90 * 1000);
    await p.click(A('pl-next'));
    await tab(p, 'home');
    ok(/^At the rangeStep 2 of \d+$/.test((await lit(p)).join('|')), 'a plan he’s in the middle of says which step', await lit(p));
    await picture(p, 'plan');
    await p.click(A('hm-range'));
    ok(await inView(p, '#plTitle') && await p.locator(A('pl-next')).count() === 1, 'and opens on it');
    await p.click(A('pl-end')); await p.click(A('pl-finish'));
    await tab(p, 'home');
    ok((await lit(p)).join('|') === 'After the rangePhotos from Dec 20', 'finished, its photos are next', await lit(p));
    // a drill's link while a plan's going: the drill, with the plan still there to go back to
    await p.click(A('hm-range')); await p.click(A('pl-close')); await p.click(A('pl-open')); await p.click(A('pl-start'));
    await tab(p, 'home');
    await p.click('.hm-work ' + A('goto-tip'));
    ok(await until(async () => await p.locator('#view-tips details[open]').count() > 0) && !(await p.locator('#plTitle').count()), 'a drill’s link opens the drill, not the plan', await at(p));
    await p.click(A('practice-view', { view: 'range' }));
    ok(/Step 1 of/.test(await text(p, '#view-tips')), 'and the plan’s still going, on Range', (await text(p, '#view-tips')).slice(0, 300));
    await p.click(A('pl-open')); await p.click(A('pl-end')); await p.click(A('pl-drop'));
    // photos he's in the middle of checking
    await p.setInputFiles('#picFile', path.join(ROOT, 'tests', 'fixtures', 'range-screen-1.png'));
    await p.waitForSelector('.pic-row', { timeout: 60000, state: 'attached' });
    ok(await isAt(p, 'stats', '#sessions', 'sessions'), 'photos picked on Home open to be checked', await at(p));
    await tab(p, 'home');
    ok((await lit(p)).join('|') === 'After the rangePhotos to check', 'left half checked, Home says so', await lit(p));
    await p.click(A('hm-after'));
    ok(await until(async () => await p.locator('#view-sessions .pic-row').count() > 0) && await isAt(p, 'stats', '#sessions', 'sessions'), 'and goes back to them', await at(p));
    // a round on the course
    await tab(p, 'rounds');
    await p.click(A('bk-new')); await p.click(A('bk-set', { k: 'course', v: 'sharp-park' })); await p.click(A('bk-start'));
    await p.waitForSelector('.bk-page');
    await tab(p, 'home');
    ok((await lit(p)).includes('On the courseBack to hole 1'), 'a round he’s in the middle of says which hole', await lit(p));
    await p.click(A('hm-course'));
    ok(await isAt(p, 'rounds', '#rounds') && await p.locator('.bk-page').count() === 1, 'and opens on it', await at(p));
    await p.close();
  },

  async 'the same numbers as Stats'(b) {
    const h = hub();
    for (const id of ['gus', 'leo', 'nate']) {
      const p = await phone(b, h, { address: '?player=' + id });
      await p.waitForSelector('.hm-last');
      const pct = (l, k) => ((l.find((t) => t.startsWith(k)) || '').match(/\d+%?/) || [])[0], home = await all(p, '.hm-nums>div');
      await p.click(A('hm-last'));
      await p.waitForSelector('#view-stats .kpi');
      const stats = await all(p, '#view-stats .summary .kpi');
      ok(pct(home, 'Solid') && ['Solid', 'On line'].every((k) => pct(home, k) === pct(stats, k)) && Math.abs(parseFloat(pct(home, 'Longest')) - parseFloat(((stats.find((t) => t.startsWith('Longest')) || '').match(/[\d.]+/) || [])[0])) <= 0.5, `${id}: Home’s numbers are Stats’`, [home, stats]);
      await tab(p, 'home');
      const work = await text(p, '.hm-work');
      ok(work.length > 40 && !/undefined|NaN|null/.test(work + (await text(p, '.hm-last'))), `${id}: one thing to work on`, work);
      // the club it says is the one his range plan starts with
      const club = (/^Work on your (.+)$/.exec(await text(p, '.hm-work .card-title')) || [])[1];
      if (club) { await p.click(A('hm-range')); ok((await text(p, '#view-tips')).includes(`Work on your ${club}`), `${id}: and the range plan starts with it`, club); }
      await p.close();
    }
  },

  async 'something to try'(b) {
    const h = hub(), where = { putt: '#sg-putt', chip: '#sg-chip', tracker: '#ltCard', net: '#npPage', wind: '.wy-yards', plan: '.cp-for', game: '#gameTabs [data-v="course"][aria-current="page"]', targets: '.tr-how', video: '#fvCard', combine: '#combineCard', year: '#yrCard', clubs: '#bagTitle', courses: '#fold-courses', cards: '.bk-setup .bk-who' }, seen = {};
    // (a ball read off a launch monitor in the Game, so he has one)
    const p = await phone(b, h, { at: '2026-12-20T10:00:00', first: { 'u-gus.live': { v: 1, shots: [{ id: 'b1', date: '2026-12-19', r: { time: '10:00', club: '7i', carry_yds: 131.1, ball_speed_mph: 100.5, offline_ft: 6.3 } }] } } });
    const id = () => p.evaluate(() => { const e = document.querySelector('[data-action="hm-try"]'); return e ? e.dataset.id : null; });
    const n = HOME.tries({}, { month: 12 }).length;
    for (let d = 0; d < n + 3 && Object.keys(seen).length < n; d++) {
      await p.clock.setSystemTime(new Date(Date.UTC(2026, 11, 20 + d, 18)));
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      const t = await id();
      if (!t || seen[t]) continue;
      seen[t] = true;
      await p.click(A('hm-try'));
      ok(await until(() => inView(p, where[t]), 5000), `${t}: goes to it`, await at(p));
      await tab(p, 'home');
      await until(() => isAt(p, 'home', '#home'));
      if (t === 'wind' || t === 'plan' || t === 'net') ok(await id() !== t, `${t}: once he’s seen it, it’s something else`, await id());
    }
    // (Gus's own page: what he's used already isn't there)
    const used = await p.evaluate(() => JSON.parse(localStorage.getItem('golfTracker.v3.u-gus.seen') || '{}'));
    ok(Object.keys(seen).length >= 7 && used.wind === 1 && used.net === 1, 'every one had its day', [Object.keys(seen), used]);
    await p.close();
  },

  async 'goals'(b) {
    const h = hub(), g = (i, t, done) => ({ id: 'goal-2026-01-01-' + i, text: t, source: 'me', added: '2026-01-01', done: !!done });
    const set = (list) => h.change('gus', (j) => { j.personal_goals = list; });
    set([g(1, 'Keep your head still'), g(2, 'Hit it 60 yards')]);
    let p = await phone(b, h);
    await p.waitForSelector('.hm-last');
    ok((await all(p, '#goalsBar .gb-item')).length === 2 && !(await p.locator('#goalsBar .gs').isVisible()), 'Home has every goal in full', await all(p, '#goalsBar .gb-item'));
    ok(await p.evaluate(() => { const y = (q) => document.querySelector(q).getBoundingClientRect().top; return y('.hm-tiles') < y('.hm-last') && y('.hm-work') < y('#goalsBar') && y('#goalsBar') < y('#homeMore'); }), 'after his last session and what to work on');
    for (const t of ['stats', 'tips', 'rounds', 'game']) {
      await tab(p, t);
      ok(await text(p, '#goalsBar .gs') === 'Your goals: Reached: Hit it 60 yards+1 more' && !(await p.locator('#goalsBar .gb').isVisible()) && await p.evaluate(() => document.querySelector('#goalsBar').getBoundingClientRect().height < 90), `one line on ${t}: the one he’s reached first`, await text(p, '#goalsBar .gs'));
    }
    await p.click(A('goals-go'));
    ok(await until(() => isAt(p, 'home', '#home')) && await inView(p, '#goalsBar .gb'), 'which opens them all', await at(p));
    await p.close();
    // every one done; then none at all
    set([g(1, 'Hit it 60 yards', true)]);
    p = await phone(b, h);
    await p.waitForSelector('.hm-last'); await tab(p, 'stats');
    ok(/Every goal is done\. Add the next one/.test(await text(p, '#goalsBar .gs')), 'all done: time for the next', await text(p, '#goalsBar .gs'));
    await p.click(A('goals-go'));
    ok(await until(() => inView(p, '#goalText')), 'with the box to type it in');
    await p.close();
    set([]);
    p = await phone(b, h);
    await p.waitForSelector('.hm-last'); await tab(p, 'stats');
    ok(!(await p.locator('#goalsBar .gs').count()) && await p.evaluate(() => document.querySelector('#goalsBar').getBoundingClientRect().height < 2), 'no goals: nothing in the way');
    await p.close();
    // a wide screen keeps them beside every page
    set([g(1, 'Keep your head still')]);
    p = await phone(b, h, { width: 1720 });
    await p.waitForSelector('.hm-last'); await tab(p, 'rounds');
    ok(await p.locator('#goalsBar .gb').isVisible() && !(await p.locator('#goalsBar .gs').isVisible()), 'on a wide screen they stay in full, beside the page');
    await p.close();
  },

  async 'the week’s challenge'(b) {
    // Monday, and nobody's been: what it is, and his usual
    const h = hub({ share: 'change' }), p = await phone(b, h, { at: '2026-12-28T10:00:00' }), card = () => text(p, '#hmWeek .wk'), rows = () => all(p, '.wk-rows li');
    const look = async (to) => { await p.clock.setSystemTime(new Date(to)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.clock.runFor(2000); };
    const usual = WEEK.aim({ sessions: h.file('gus').sessions, tests: [] }, '2026-12-28', null);
    await p.waitForSelector('.wk');
    ok(/^This week’s challenge ?Keep it on line · until Sunday How many of your solid shots finish within 10 yds of the line/.test(await card()) && !(await rows()).length, 'Monday: the challenge, and no table yet', await card());
    ok(await until(async () => { await p.clock.runFor(300); return /Nobody’s been yet\./.test(await card()); }) && (await card()).includes(`You usually have ${usual.usual} of ${usual.of} on line.`), 'nobody’s been, and his usual', [await card(), usual]);
    ok(await p.evaluate(() => { const y = (q) => document.querySelector(q).getBoundingClientRect().top; return y('.hm-work') < y('.wk') && y('.wk') < y('#goalsBar'); }), 'it’s after what to work on, and before his goals');
    await picture(p, 'week-empty');
    // Leo goes on Tuesday, and his photos go in on his own phone: Gus's page, left open, has him by itself
    h.change('leo', (j) => j.sessions.push(again(j, '2026-12-29', 60)));
    await look('2026-12-29T18:00:00');
    ok(await until(async () => (await rows()).length === 3), 'somebody else’s day turns up on a page left open', await card());
    const leo = () => WEEK.best({ sessions: h.file('leo').sessions, tests: [] }, '2026-12-28'), said = (go) => `Score: ${go.score}${WEEK.says(go)}`;
    ok((await rows()).join('|') === `LeoLeads${said(leo())}|GusNot yet|NateNot yet`, 'Leo leads, with what he did and what’s usual', [await rows(), leo()]);
    ok(/You usually have \d+ of \d+ on line\.( About \d+ would take the lead\.)?/.test(await card()), 'and Gus’s told what it takes', await card());
    // Gus goes: his session's own page says what it counts for, and the way back is to the table
    h.change('gus', (j) => j.sessions.push(again(j, '2026-12-30', 60)));
    await look('2026-12-30T18:00:00');
    await p.reload(); await p.waitForSelector('.wk-rows'); await p.clock.runFor(2000);
    const gus = WEEK.best({ sessions: h.file('gus').sessions, tests: [] }, '2026-12-28'), order = [['Gus', gus.score], ['Leo', leo().score]].sort((x, y) => y[1] - x[1]);
    ok(await until(async () => (await rows()).filter((r) => /Score/.test(r)).map((r) => r.replace(/(Leads|Level)?Score: (\d\d?).*/, ' $2')).join() === order.map((x) => x.join(' ')).join().replace(/(\d+)/g, (n) => n)) || order[0][1] === order[1][1], 'the best one’s first', [await rows(), order]);
    ok(await p.locator('.wk-rows .me').count() === 1 && /^Gus/.test(await text(p, '.wk-rows .me')), 'and his own is marked');
    await picture(p, 'week');
    await p.click('.hm-last ' + A('hm-last')); await p.click('#subTabs [data-tab="sessions"]'); await p.click(A('open-session'));
    ok((await text(p, '.wk-go')).startsWith(`This week’s challenge: ${gus.score}, where 50 is a usual day. ${WEEK.says(gus)}.`), 'a session’s own page says what it counts for', await text(p, '.wk-go'));
    await p.click(A('wk-go'));
    ok(await until(async () => await isAt(p, 'home', '#home') && await inView(p, '.wk')), 'and leads to everyone’s', await at(p));
    // a putting test at home counts too
    await p.click(A('hm-home')); await p.click('#sg-putt ' + A('sg-start'));
    for (const s of [3, 4, 5, 6]) await p.click(`#sg-putt ${A('sg-got', { spot: s, v: 4 })}`);
    await p.click('#sg-putt ' + A('sg-save'));
    ok(await text(p, '#sg-putt .wk-go') === 'This week’s challenge: 50, where 50 is a usual day. 16 of 20 putts made. No usual to go by yet, so it counts as 50. See everyone’s', 'and so does a putting test, on its own card', await text(p, '#sg-putt .wk-go'));
    await tab(p, 'home');
    // to whoever's in it: the standings, and the site's plain address
    await p.evaluate(() => { navigator.share = (d) => { window.sent = d; return Promise.resolve(); }; });
    await p.click(A('wk-text'));
    const sent = await p.evaluate(() => window.sent);
    ok(sent && sent.url === BASE && /^This week’s golf challenge: Keep it on line \(.*\)\. .*Nate hasn’t been yet\. Until Sunday, Jan 3\.$/.test(sent.text) && !/undefined|null|NaN/.test(sent.text), 'text it: the standings and the address', sent);
    await p.evaluate(() => { navigator.share = undefined; Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.copied = t; return Promise.resolve(); } }, configurable: true }); });
    await p.click(A('wk-text'));
    ok(await until(async () => await p.evaluate(() => window.copied) === `${sent.text} ${BASE}`) && /Copied/.test(await text(p, '#toast')), 'or copied, where the browser can’t share', await p.evaluate(() => window.copied));
    // Saturday, Sunday, and Monday's new one with who won
    await look('2027-01-02T10:00:00');
    ok(/until tomorrow/.test(await text(p, '.wk .hm-when')), 'Saturday', await text(p, '.wk .hm-when'));
    await look('2027-01-03T10:00:00');
    ok(/last day today/.test(await text(p, '.wk .hm-when')), 'Sunday', await text(p, '.wk .hm-when'));
    await look('2027-01-04T09:00:00');
    const top = order[0][1] === order[1][1] ? 'Gus and Leo shared last week with ' : `${order[0][0]} won last week with `;
    ok(await until(async () => { await p.clock.runFor(300); return (await text(p, '.wk-last')).startsWith(top + order[0][1] + '.'); }) && /Hit your number · until Sunday/.test(await card()) && !(await rows()).length, 'Monday: a new challenge, and who won the last', [await card(), order]);
    ok(new RegExp(`Weeks won in 2027: ${order[0][0]} 1, `).test(await text(p, '.wk-last')), 'and the weeks won', await text(p, '.wk-last'));
    await p.click('[data-more="wk-past"] summary');
    ok(await text(p, '.wk-weeks li') === `Keep it on lineDec 28 to Jan 3${order.map((x) => x.join(' ')).join(', ')}`, 'with every week before it', await text(p, '.wk-weeks li'));
    await picture(p, 'week-next');
    await p.close();
  },

  async 'the week’s challenge, left open and without signal'(b) {
    // somebody's new day comes down by itself, and anybody's that hasn't changed isn't read again
    const h = hub({ share: 'change' }), p = await phone(b, h, { at: '2026-12-29T10:00:00' });
    const card = () => text(p, '#hmWeek .wk'), on = halfMinutes(p), pass = (min) => on(min * 2);
    ok(await until(async () => { await p.clock.runFor(300); return /Nobody’s been yet\./.test(await card()); }), 'nobody’s been', await card());
    const n = h.reads.length;
    await pass(30);
    ok(h.reads.length === n && new Set(h.reads).size === 3, 'half an hour on Home reads nobody’s again when none has changed', [n, h.reads]);
    h.change('nate', (j) => { j.short_game_tests = [{ id: 'putt-2026-12-29-1', test: 'putt', date: '2026-12-29', where: 'mat', got: { 3: 5, 4: 4, 5: 3, 6: 3, 7: 2, 8: 1, 9: 1 } }]; });
    await pass(4);
    ok(await until(async () => /NateLeadsScore: 5019 of 35 putts made/.test(await card())) && h.reads.length === n + 1, 'and Nate’s putting test turns up in a few minutes, his the only one read', [await card(), h.reads.slice(n)]);
    await p.close();
    // a first visit whose signal goes before the others' shots come: it doesn't say nobody's been
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', isMobile: true, hasTouch: true }), q = await ctx.newPage();
    let some = false;
    const go = halfMinutes(q);
    await ours(ctx, hub({ share: 'change' }), { on: { lost: (body) => !some && /people\/(nate|leo)\/file/.test(body) } });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
    await q.clock.install({ time: new Date('2026-12-29T10:00:00') });
    await q.goto(BASE + '?player=gus'); await q.waitForSelector('.wk'); await q.clock.runFor(2000); await q.waitForTimeout(200);
    const says = () => text(q, '#hmWeek .wk');
    ok(/Leo and Nate haven’t loaded on this phone yet\./.test(await says()) && !/Nobody’s been/.test(await says()) && !(await q.locator(A('wk-text')).count()), 'the others’ not in: it says so, and there’s nothing to text', await says());
    some = true;
    await go(6);
    ok(await until(async () => { await q.clock.runFor(500); return /Nobody’s been yet\./.test(await says()) && await q.locator(A('wk-text')).count() === 1; }), 'and it puts that right by itself once they are', await says());
    await ctx.close();
  },

  async 'old links, and a page left open'(b) {
    const h = hub();
    let p = await phone(b, h, { address: '?player=gus#stats' });
    ok(await isAt(p, 'home', '#home'), 'an old bookmark, from when the site opened on Stats, opens Home', await at(p));
    await p.waitForSelector('.hm-last');
    const ago = () => text(p, '.hm-ago'), was = await ago();
    await p.clock.setSystemTime(new Date('2026-12-21T09:00:00'));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(was === ', 2 weeks ago' && await ago() === ', 2 weeks ago', 'two weeks ago, and the day after', [was, await ago()]);
    await p.clock.setSystemTime(new Date('2027-02-20T09:00:00'));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(await ago() === ', 3 months ago' || await ago() === ', 2 months ago', 'a page left open doesn’t go stale', await ago());
    ok(/Get fresh numbers/.test(await text(p, '.hm-work')), 'and by then the clubs need fresh numbers', await text(p, '.hm-work'));
    await p.close();
    for (const [hash, t, sub] of [['#numbers', 'stats', 'stats'], ['#progress', 'stats', 'progress'], ['#sessions', 'stats', 'sessions'], ['#game', 'game', '']]) {
      p = await phone(b, h, { address: '?player=gus' + hash });
      ok(await isAt(p, t, hash, sub), `${hash} opens where it says`, await at(p));
      if (sub === 'progress') { await p.reload(); await p.waitForSelector('.view:not([hidden])'); ok(await isAt(p, t, hash, sub), 'and a reload stays there', await at(p)); }
      await p.close();
    }
  },

  async 'no sessions, and no signal'(b) {
    const h = hub();
    h.change('leo', (j) => { Object.assign(j, { sessions: [], personal_goals: [], baseline_session_id: null }); });
    let p = await phone(b, h, { address: '?player=leo' });
    ok(await until(async () => /^Get set up/.test(await text(p, '#view-home .hm-setup'))) && (await all(p, '.hm-step .set-title')).length === 3, 'nobody’s hit a ball: three things to start with', await text(p, '#view-home'));
    await p.click(A('hm-setup-hide'));
    ok(await until(async () => /No sessions yet/.test(await text(p, '#view-home'))) && /“After the range” above/.test(await text(p, '#view-home')) && !(await p.locator('.hm-last, .hm-work').count()), 'put away, it says how to add some', await text(p, '#view-home .empty-card'));
    ok(await p.locator('.hm-tile').count() === 4 && /What to aim for$/.test(await tile(p, 'hm-range')), 'with the four places still there', await tile(p, 'hm-range'));
    await picture(p, 'empty');
    await p.click(A('hm-range'));
    ok(await isAt(p, 'tips', '#tips') && await p.locator('#view-tips .card').count() > 0, 'and the range opens without a plan', await at(p));
    await p.close();
    // a first visit out of signal, then the signal comes back
    h.down = true;
    p = await phone(b, h, { address: '?player=gus' });
    ok(await until(async () => /Not on this phone yet/.test(await text(p, '#view-home'))) && !/No sessions yet/.test(await text(p, 'main')) && /^No signal/.test(await text(p, '#banner')), 'no signal on the first visit: it says so', [await text(p, '#view-home'), await text(p, '#banner')]);
    await picture(p, 'no-signal');
    h.down = false;
    await p.click(A('reload-data'));
    ok(await until(async () => await p.locator('.hm-last').count() === 1), 'with signal again, his numbers load', await text(p, '#banner'));
    // and out of signal again, the numbers it had
    h.down = true;
    await p.reload();
    ok(await until(async () => await p.locator('.hm-last').count() === 1 && /^No signal: showing your shots/.test(await text(p, '#banner'))), 'with none after that, Home has his last ones', await text(p, '#banner'));
    await p.close();
  }
};

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  // three phones at a time: enough to finish quickly without slowing each other into time-outs
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
