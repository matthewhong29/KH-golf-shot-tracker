#!/usr/bin/env node
// Checks the parts of a page that fold ("Parts that fold" in js/app.js; README, "Short pages") end to
// end in a browser: that every page is short as it opens, each row's number against what's inside it, every one of a
// club's numbers on Progress against its sessions,
// opening and closing one from anywhere in it, what stays open and for how long, the links that open
// one, the keyboard, a computer's width, a phone turned on its side, and a shot that was playing. And
// that what the page says his good swings share is what js/pairs.js finds in them (made-up swings behind
// his real shots, tests/swings.js).
// Needs Playwright (preinstalled in Claude's cloud sessions). Usage: node scripts/fold-check.js
//        (PORT=8816 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const { hub, until, ours } = require('./hub.js');
const C = require('../js/core.js'), FILE = (id) => require(`../data/${id}_golf_data.json`), P = require('../js/pairs.js'), { behind } = require('../tests/swings.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, PLAYERS = ['dad', 'matthew', 'brother'];
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); } }

// A phone (or a computer, from 1024 wide) on one of a player's pages, looking at this pretend GitHub.
async function page(browser, address, { width = 390, height = 844, ctx, first = {} } = {}) {
  const phone = width < 1024, h = hub(), own = !ctx;
  ctx = ctx || await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' });
  if (own) {
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
    await ctx.route(/api\.github\.com/, h.route);
    await ours(ctx);
    await ctx.addInitScript((list) => { if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); Object.keys(list).forEach((k) => localStorage.setItem('golfTracker.v3.' + k, JSON.stringify(list[k]))); } }, first);
  }
  const p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  // (made-up reviews and the like come from the phone's own copy; the players' files are the site's)
  await p.goto(BASE + address);
  await p.waitForSelector('.view:not([hidden])');
  await p.waitForTimeout(250);
  return Object.assign(p, { ctx, done: async () => { ok(!errors.length, 'no errors on the page', errors); if (own) await ctx.close(); else await p.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const row = (id) => `#fold-${id}>summary`;
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const opened = (p) => p.evaluate(() => [...document.querySelectorAll('.view:not([hidden]) .fold[open]')].map((d) => d.id.slice(5)));
const top = (p, q) => p.evaluate((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }, q);
// The rows on the page: their words, how many lines the second takes, and whether anything's in them.
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('.view:not([hidden]) .fold')].map((d) => { const s = d.querySelector('.fold-say'), r = d.querySelector('summary').getBoundingClientRect(); return { id: d.id.slice(5), open: d.open, title: d.querySelector('.fold-h').textContent, say: s.textContent, lines: Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)), empty: !d.querySelector('.fold-body').innerHTML, tall: Math.round(r.height), icon: !!d.querySelector('.head-ico svg, .fnum') }; }));
const VIEWS = [['numbers', '', 3600], ['progress', '', 3300], ['tips', '', 2500], ['tips', 'swing', 1900], ['tips', 'drills', 1900], ['game', '', 2400]];
async function view(p, hash, v) { if (v) { await p.click(A('practice-view', { view: v })); await p.waitForTimeout(100); } }

const CHECKS = {};
// Each player's pages as they open on a phone: short, nothing open, and a line on every row.
PLAYERS.forEach((id) => {
  CHECKS[`${id}: every page is short, and its rows say something`] = async (b) => {
    for (const width of [320, 390]) {
      const p = await page(b, `?player=${id}#home`, { width });
      for (const [hash, v, most] of VIEWS) {
        await p.evaluate((h) => { location.hash = h; }, hash);
        await p.waitForTimeout(120); await view(p, hash, v);
        // (Who's playing says so, a line or two longer, until the others' shots are in)
        if (hash === 'game') await until(async () => !/once their shots are in/.test(await text(p, '#tgBox')));
        const L = await rows(p), tall = await p.evaluate(() => document.documentElement.scrollHeight), what = `${hash}${v ? ' ' + v : ''} @${width}`;
        ok(tall < most, `${what}: it’s ${tall} px, under ${most}`);
        ok(L.length > 0 || (id === 'matthew' && v === 'drills'), `${what}: it has parts that fold`);
        ok(L.every((r) => !r.open && r.empty && r.icon), `${what}: all shut, and nothing drawn in them yet`, L.filter((r) => r.open || !r.empty || !r.icon));
        ok(L.every((r) => r.title && r.say && !/undefined|NaN|null|Infinity/.test(r.title + r.say) && r.lines <= 2 && r.tall >= 76), `${what}: every row has its name and a line of one or two lines`, L.filter((r) => r.lines > 2 || r.tall < 76 || !r.say));
      }
      await p.done();
    }
  };
});

Object.assign(CHECKS, {
  // What a row says is what's inside: opened, its number is there too.
  async 'the numbers on the rows are the ones inside'(b) {
    for (const id of PLAYERS) {
      const p = await page(b, `?player=${id}#numbers`), say = Object.fromEntries((await rows(p)).map((r) => [r.id, r.say]));
      const open = async (k) => { await p.click(row(k)); await p.waitForTimeout(80); return text(p, `#fold-${k} .fold-body`); };
      const nums = (s) => (s.match(/\d+/g) || []).map(Number), near = (a, b, by = 0.5) => Math.abs(a - b) <= by + 1e-9;
      if (say.replay) { const n = nums(say.replay)[0] || 1; ok(new RegExp(`shot 1 of ${n}\\b`).test(await open('replay')), `${id}: the replay has the shots it says`, say.replay); }
      if (say.clubs && /work/.test(say.clubs)) { await open('clubs'); const nw = await all(p, '#fold-clubs .chip.nw'); ok(/^\d+ clubs/.test(say.clubs) ? nw.length === nums(say.clubs)[0] : nw.every((c) => say.clubs.includes(c)) && nw.length > 0, `${id}: the clubs that need work are marked`, [say.clubs, nw]); }
      if (say.gap && /yds/.test(say.gap)) { await open('gap'); const m = [...say.gap.matchAll(/([\w]+) (\d+) yds/g)], chart = await text(p, '#gapChart'); ok(m.length > 0 && m.every((x) => new RegExp(`${x[1]}\\s*${x[2]}(\\.\\d)?|${x[2]}\\.\\d yds|${x[1]}[\\d.]+ ?${x[2]}`).test(chart)), `${id}: the gaps’ ends are on the chart`, [say.gap, chart.slice(0, 200)]); }
      if (say.disp) ok(nums(say.disp)[0] === nums((await all(p, '#view-stats .summary .kpi')).find((t) => t.startsWith('On line')) || '')[0], `${id}: on line is the summary’s number`, say.disp);
      if (say.miss) { await open('miss'); const far = (await all(p, '#missChart text.val')).map((t) => parseFloat(t) * (/L$/.test(t) ? -1 : 1)).sort((a, c) => Math.abs(c) - Math.abs(a))[0]; ok(/near the line/.test(say.miss) ? Math.abs(far) < 4 : near(nums(say.miss.replace(/^.*?, /, ''))[0], Math.abs(far), 0.55) && (far < 0 ? /left/ : /right/).test(say.miss), `${id}: the biggest miss is the longest bar`, [say.miss, far]); }
      if (say.shape && say.shape !== 'Not in this session') ok((await open('shape')).includes(say.shape), `${id}: the shape is the card’s own words`, say.shape);
      await p.evaluate(() => { location.hash = 'progress'; }); await p.waitForTimeout(150);
      const more = Object.fromEntries((await rows(p)).map((r) => [r.id, r.say]));
      await open('sess');
      const [was, now] = await p.evaluate(() => { const r = [...document.querySelectorAll('#fold-sess tbody tr')].find((x) => /^Carry/.test(x.textContent)); return [...r.querySelectorAll('td')].map((x) => parseFloat((x.querySelector('.v') || {}).textContent)); }), d = /^Carry (?:(up|down) (\d+) yds? since|the same as) /.exec(more.sess);
      ok(!!d && near((d[1] === 'up' ? 1 : d[1] ? -1 : 0) * (d[2] || 0), now - was, 1), `${id}: the club’s change since then is the table’s`, [more.sess, was, now]);
      ok((await open('bests')).startsWith(`Longest run ${nums(more.bests)[0]} in a row`), `${id}: the longest run is the first best`, more.bests);
      const log = await open('log'), t = nums(more.log)[0];
      ok(/weeks in a row/.test(more.log) ? log.includes(`Weeks in a row ${t} `) : /30 days/.test(more.log) ? log.startsWith(`Last 30 days ${t} `) : log.includes(`All time ${t} `), `${id}: the practice log’s number is in it`, [more.log, log.slice(0, 120)]);
      await p.done();
    }
  },

  // A tap opens it where it is; its heading stays at the top; one tap closes it from inside.
  async 'opening one, and closing it from anywhere in it'(b) {
    const p = await page(b, '?player=dad#numbers');
    await p.locator(row('shape')).scrollIntoViewIfNeeded();
    const others = (await opened(p)).length;
    await p.click(row('shape'));
    ok((await opened(p)).join() === 'shape' && !others, 'one tap opens it, and nothing else', await opened(p));
    ok(await p.locator('#shapeChart svg').count() === 1 && await p.evaluate(() => { const s = document.querySelector('#shapeChart svg').getBoundingClientRect(), c = document.querySelector('#shapeChart').getBoundingClientRect(); return s.width > 200 && Math.abs(s.width - c.width) < 2; }), 'its chart is drawn, the width of the card');
    ok(await until(async () => Math.abs(await top(p, '#fold-shape')) < 3 || (await top(p, '#fold-shape')) < 844 * 0.35), 'opened low on the screen, it comes up', await top(p, '#fold-shape'));
    // on down into it: the heading's still there
    await p.evaluate(() => { const d = document.querySelector('#fold-shape'); window.scrollTo(0, d.getBoundingClientRect().top + scrollY + 300); });
    await p.waitForTimeout(60);
    const [a, h] = await p.evaluate(() => { const r = document.querySelector('#fold-shape>summary').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; });
    ok(a === 0 && h >= 44 && await p.evaluate(() => { const e = document.elementFromPoint(120, 30); return !!e && !!e.closest('#fold-shape>summary'); }), 'its heading stays at the top of the screen, over what scrolls', [a, h]);
    await p.click(row('shape'));
    const r = await p.evaluate(() => { const x = document.querySelector('#fold-shape').getBoundingClientRect(), n = document.querySelector('nav.tabs').getBoundingClientRect(); return { top: Math.round(x.top), bottom: Math.round(x.bottom), nav: Math.round(n.top) }; });
    ok(!(await opened(p)).length && r.top >= -1 && r.bottom <= r.nav, 'closed from inside, its row is where he can see it', r);
    ok(await p.evaluate(() => !document.querySelector('#fold-shape .fold-body').innerHTML), 'and there’s nothing left in it');
    // three open together, and a club picked in one leaves the others as they were
    for (const k of ['clubs', 'gap', 'miss']) await p.click(row(k));
    await p.evaluate(() => { document.querySelector('#missChart').dataset.mine = '1'; });
    await p.click('#fold-clubs ' + A('stat-club', { club: '6i' }));
    ok(/6 iron/.test(await text(p, '#fold-clubs .cc-name')) && (await opened(p)).join() === 'clubs,gap,miss' && await p.evaluate(() => document.querySelector('#missChart').dataset.mine === '1'), 'a club picked in one leaves the others alone', await opened(p));
    // another session: the same parts open, with its numbers
    const was = await text(p, '#missChart'), other = await p.evaluate(() => { const o = [...document.querySelector('#scope').options]; return o[1].value; });
    await p.selectOption('#scope', other);
    await p.waitForTimeout(100);
    ok((await opened(p)).join() === 'clubs,gap,miss' && await text(p, '#missChart') !== was, 'another session picked: the same parts are open, with its numbers', await opened(p));
    await p.done();
  },

  // Progress: a row for every number of the club he's on, against what js/core.js makes of his sessions; its chart where
  // it is, each session in it, and the ones he opened still open on the next club.
  async 'each of a club’s numbers over time'(b) {
    for (const id of PLAYERS) {
      const D = FILE(id), sessions = C.mergeLocalSessions(D.sessions, { sessions: [], edits: {}, hidden: [] }).map((x) => x.s), p = await page(b, `?player=${id}#progress`), where = id;
      const nowRows = () => p.evaluate(() => [...document.querySelectorAll('#progCard .tr-row')].map((r) => ({ key: r.dataset.key, label: r.querySelector('.tr-club').textContent, now: r.querySelector('.tr-now').textContent.replace(/\s/g, ' '), says: r.querySelector('.tr-v').textContent.trim(), dots: r.querySelectorAll('.tr-spark .dot').length, aria: r.getAttribute('aria-label') })));
      const clubs = await p.evaluate(() => [...document.querySelectorAll('#view-progress [data-action="prog-club"]')].map((x) => x.dataset.club)), hit = C.clubData(sessions);
      ok(clubs.length > 1 && clubs.join() === C.sortClubs(Object.keys(hit)).join(), `${where}: a chip for each club he’s hit`, clubs);
      for (const club of clubs) {
        await p.click(A('prog-club', { club }));
        const P2 = C.progressFor(sessions, club, D.baseline_session_id), win = C.launchWindow(club, D.equipment), L = await nowRows(), at = `${where}, ${club}`;
        const has = [C.SOLID_METRIC].concat(C.METRICS).filter((m) => (m.key === 'solid_pct' ? P2.rows.some((r) => r.entry.shots.length) : P2.rows.some((r) => C.metricStat(r.entry, m.key))));
        ok(L.length === has.length && has.every((m) => L.some((r) => r.key === m.key && r.label === m.label)) && new Set(L.map((r) => r.key)).size === L.length, `${at}: every number it has, once each`, L.map((r) => r.key));
        ok((await text(p, '#progCard .card-title')) === `${club}: every number over time`, `${at}: under the club’s name`);
        const moved = { Improving: [], Slipping: [] }, wrong = L.filter((r) => {
          const m = has.find((x) => x.key === r.key), T = C.trendOver(P2.rows, r.key, { window: win }), last = T.points[T.points.length - 1], whole = r.key === 'solid_pct' || m.dir || /^(yds|ft|mph|rpm)$/.test(m.unit);
          const word = !T.line ? /session|ranges only|under 5 shots|mis-hits only/ : !T.dir ? /^$/ : T.crossed ? /^Overshot/ : T.dir === 'better' ? /^Improving/ : T.dir === 'worse' ? /^Slipping/ : T.unclear ? /^Unclear/ : /^Flat/;
          if (T.line && T.dir === 'better') moved.Improving.push(m.label.toLowerCase()); if (T.line && T.dir === 'worse') moved.Slipping.push(m.label.toLowerCase());
          return !(word.test(r.says) && r.dots === (T.line ? T.points.length : 0) && (!last || Math.abs(parseFloat(r.now) - last.y) <= (whole ? 0.5001 : m.dec === 2 ? 0.00501 : 0.0501)) && /\d/.test(r.now) && !/undefined|NaN|null/.test(r.aria + r.now));
        });
        ok(!wrong.length, `${at}: each one’s latest, dots and verdict are its trend’s`, wrong);
        // (the order in which they're named is the rows')
        const said = await all(p, '#progCard .tr-lead'), names = (w) => L.filter((r) => moved[w].includes(r.label.toLowerCase())).map((r) => r.label.toLowerCase()), list = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0]);
        ok(said.map((t) => t.toLowerCase()).join('|') === ['Improving', 'Slipping'].filter((w) => moved[w].length).map((w) => `${w.toLowerCase()} ${list(names(w))}`).join('|'), `${at}: the ones that moved are named first`, [said, moved]);
      }
      // the one with the most sessions: a number opened where it is, and its sessions in it
      const best = clubs.map((c) => [c, C.trendOver(C.progressFor(sessions, c, null).rows, 'carry_yds', {}).points.length]).sort((x, y) => y[1] - x[1])[0], other = clubs.find((c) => c !== best[0] && C.trendOver(C.progressFor(sessions, c, null).rows, 'carry_yds', {}).points.length);
      await p.click(A('prog-club', { club: best[0] }));
      const q = (k) => `#progNum-${k}`, tap = (k) => p.click(`${q(k)} .tr-row`), isOpen = (k) => p.evaluate((s) => { const li = document.querySelector(s), x = li.querySelector('.tr-open'); return li.querySelector('.tr-row').getAttribute('aria-expanded') === 'true' && !x.hidden && x.innerHTML.length > 0; }, q(k));
      const before = await top(p, q('carry_yds'));
      await tap('carry_yds');
      ok(await isOpen('carry_yds') && await p.locator(`#progTrend-carry_yds .dot`).count() === best[1] && /^[−+±]\d+ yds? from .+ to .+, over \d+ sessions/.test(await text(p, `${q('carry_yds')} .tr-say`)), `${where}: a tap opens its chart, a dot a session, and says what the line does`, [best, await text(p, `${q('carry_yds')} .tr-say`)]);
      ok(before !== null && await p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(), n = document.querySelector('nav.tabs').getBoundingClientRect(); return r.top >= -1 && r.bottom <= n.top + 1; }, q('carry_yds')), `${where}: and all of it is on the screen`);
      await tap('launch_deg');
      ok(await isOpen('carry_yds') && await isOpen('launch_deg'), `${where}: another opens beside it`);
      await p.click(`${q('carry_yds')} details.more>summary`);
      const P3 = C.progressFor(sessions, best[0], D.baseline_session_id), days = P3.rows.filter((r) => C.metricStat(r.entry, 'carry_yds')).length;
      ok(await until(async () => await p.locator('#progBars-carry_yds .rowlbl').count() === days), `${where}: every session it has, with its lowest and highest`, [days, await p.locator('#progBars-carry_yds .rowlbl').count()]);
      if (other) {
        await p.click(A('prog-club', { club: other }));
        ok(await isOpen('carry_yds') && await isOpen('launch_deg') && await p.locator('#progBars-carry_yds .rowlbl').count() > 0 && (await text(p, '#progCard .card-title')).startsWith(other + ':'), `${where}: on another club the same ones are open`, other);
      }
      await p.reload(); await p.waitForSelector('#progCard');
      ok(await isOpen('carry_yds') && !(await isOpen('total_yds')), `${where}: and after a reload`);
      await tap('carry_yds');
      ok(!(await isOpen('carry_yds')) && await p.evaluate((s) => !document.querySelector(s + ' .tr-open').innerHTML, q('carry_yds')), `${where}: one tap closes it`);
      await p.done();
    }
  },

  // Open parts stay open on this visit; a new visit starts short.
  async 'what stays open'(b) {
    const p = await page(b, '?player=dad#numbers');
    await p.click(row('shape'));
    await p.click('nav.tabs [data-tab="rounds"]'); await p.click('nav.tabs [data-tab="stats"]');
    ok(await until(async () => (await opened(p)).join() === 'shape'), 'shot shape is still open after another tab', await opened(p));
    await p.reload(); await p.waitForSelector('#fold-shape');
    ok((await opened(p)).join() === 'shape' && await p.locator('#shapeChart svg').count() === 1, 'and after a reload', await opened(p));
    const q = await page(b, '?player=dad#numbers', { ctx: p.ctx });
    ok(!(await opened(q)).length, 'a new visit starts with the short page', await opened(q));
    await q.done(); await p.done();
  },

  // Everything that sends him to a part: it's opened, at what he tapped, clear of its heading.
  async 'links that open a part'(b) {
    let p = await page(b, '?player=dad#numbers');
    const club = await p.locator(A('focus-club')).first().getAttribute('data-club');
    await p.locator(A('focus-club')).first().click();
    ok(await until(async () => (await opened(p)).join() === 'clubs' && await top(p, '#fold-clubs') >= -2 && await top(p, '#fold-clubs') < 300) && await p.locator('#fold-clubs ' + A('stat-club', { club }) + '[aria-pressed="true"]').count() === 1, `a club that needs work (${club}) opens Club by club, on it`, [await opened(p), await top(p, '#fold-clubs')]);
    // its drill: Practice's Drills, with that drill clear of the heading above it
    const link = p.locator('#fold-clubs ' + A('goto-tip')).first(), drill = (await link.getAttribute('data-drill')).split(':');
    await link.click();
    await p.waitForTimeout(300);
    const at = await p.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(), s = document.querySelector(q).closest('.fold').querySelector('summary').getBoundingClientRect(); return { head: Math.round(s.bottom), top: Math.round(r.top), H: innerHeight }; }, `#drill-${drill[0]}-${drill[1]}`);
    ok((await opened(p)).join() === `tip-${drill[0]}` && at.top >= at.head - 2 && at.top < at.H * 0.6, 'its drill’s link opens the drill, clear of the heading', [drill, at]);
    await p.done();
    // a club in Practice's yardages opens what to aim for with it
    p = await page(b, '?player=brother#tips');
    await p.click(A('practice-club', { club: '7i' }));
    ok(await until(async () => (await opened(p)).join() === 'club' && await top(p, '#fold-club') < 300) && /7 iron/.test(await text(p, row('club'))) && /7 iron/.test(await text(p, '#practiceCard')), 'a club’s yardage opens what to aim for with it', [await opened(p), await text(p, row('club'))]);
    await p.click(row('club'));
    await p.click(A('practice-club', { club: 'Driver' }));
    ok(await until(async () => /driver/i.test(await text(p, row('club'))) && (await opened(p)).join() === 'club'), 'and another, after it was shut', await text(p, row('club')));
    await p.done();
    // a session with no shot shape: the button for all of them
    p = await page(b, '?player=matthew#numbers');
    await p.click(row('shape')); await p.click(A('shape-recent'));
    ok(await until(async () => await p.locator('#shapeChart svg').count() === 1) && await top(p, '#fold-shape') > -3 && await top(p, '#fold-shape') < 300, 'a session with no shape opens it for all of them', await top(p, '#fold-shape'));
    await p.done();
  },

  async 'the keyboard'(b) {
    const p = await page(b, '?player=dad#numbers', { width: 1280, height: 900 });
    ok((await opened(p)).join() === 'replay,clubs', 'on a computer the replay and club by club start open', await opened(p));
    await p.focus(row('gap')); await p.keyboard.press('Enter');
    ok((await opened(p)).includes('gap') && await p.evaluate(() => document.activeElement.matches('#fold-gap>summary')), 'Enter opens one, and stays on it');
    await p.keyboard.press('Tab');
    ok(await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(), s = document.querySelector('#fold-gap>summary').getBoundingClientRect(); return !!document.activeElement.closest('#fold-gap .fold-body') && r.top >= s.bottom - 2; }), 'Tab goes on into it, clear of the heading');
    await p.focus(row('gap')); await p.keyboard.press('Space');
    ok(!(await opened(p)).includes('gap') && await p.evaluate(() => document.activeElement.matches('#fold-gap>summary')), 'Space closes it', await opened(p));
    // shut on a computer, it stays shut
    await p.click(row('replay')); await p.reload(); await p.waitForSelector('#fold-gap');
    ok((await opened(p)).join() === 'clubs', 'one he shut stays shut', await opened(p));
    await p.done();
  },

  // A shot that's playing stops when its part is shut, and the replay's as good as new after.
  async 'the replay, shut while a shot’s playing'(b) {
    const p = await page(b, '?player=dad#numbers');
    ok(!(await p.locator('#replay').count()), 'nothing’s drawn for it until it’s opened');
    await p.click(row('replay')); await p.waitForSelector('#replay .rp-canvas');
    await p.click('.rp-play');
    await until(async () => /Pause|Stop/.test(await text(p, '.rp-play')), 3000);
    await p.click(row('replay'));
    await p.waitForTimeout(200);
    ok(!(await p.locator('#replay').count()), 'shut, it’s gone');
    await p.click(row('replay'));
    ok(await until(async () => /Play/.test(await text(p, '.rp-play'))) && /shot 1 of 95/.test(await text(p, '.rp-what')), 'opened again, it’s ready at the first shot', await text(p, '.rp-what'));
    // and on to another tab with it open
    await p.click('.rp-play'); await p.click('nav.tabs [data-tab="rounds"]'); await p.waitForTimeout(150);
    await p.click('nav.tabs [data-tab="stats"]');
    ok(await until(async () => (await opened(p)).join() === 'replay' && await p.locator('#replay .rp-canvas').count() === 1), 'another tab and back: still open');
    await p.done();
  },

  // The swing tracker's swings and the balls they hit: what the page says of them is what js/pairs.js finds, and a day's
  // can be forgotten.
  async 'what his good ones share, and his swing day by day'(b) {
    const file = (id) => require(`../data/${id}_golf_data.json`).sessions, last = file('dad').filter((s) => P.ballsOf([s]).length).slice(-3), made = behind(last, { view: (d) => (d === 1 ? 'face' : 'line'), more: { right: { over: 4.6, feet: 2.2 }, miss: { up: 1.8 } } });
    const days = made.runs.map((r) => P.day([r], last.filter((s) => s.date === r.date))), found = P.found(days), sure = days.reduce((n, d) => n + d.sure, 0), finds = found.views.flatMap((v) => v.finds), best = finds.slice().sort((x, y) => x.p - y.p)[0];
    // (a day he's added no shots for, and one of his brother's days whose shots have no times on them)
    const bare = Object.assign({}, made.runs[0], { id: 7, date: '2026-01-03', list: made.runs[0].list.slice(0, 9) }), track = made.track.map((t, i) => Object.assign({}, t, { rows: t.rows.map((r) => (i < 2 && r.id === 'plane' ? Object.assign({}, r, { good: Math.round(r.of / 2) }) : r)) }));
    let p = await page(b, '?player=dad#tips', { first: { 'dad.swings': { runs: [bare].concat(made.runs) }, 'dad.track': { sessions: track, tall: 73 } } });
    await view(p, 'tips', 'swing');
    ok(finds.length >= 2 && best.kind === 'right' && await until(async () => (await text(p, '#fold-sw-balls .fold-say')) === 'Right: over the top'), 'the row says the thing it’s surest of', [await text(p, '#fold-sw-balls .fold-say'), finds.map((g) => g.title)]);
    ok(await p.evaluate(() => document.documentElement.scrollHeight) < 2150, 'and the page is still short', await p.evaluate(() => document.documentElement.scrollHeight));
    await p.click(row('sw-balls'));
    const body = await text(p, '#fold-sw-balls .fold-body'), n = found.n;
    ok(body.startsWith(`${sure} balls matched to the swing that hit them: ${n.good} good, ${n.left} left, ${n.right} right and ${n.miss} mis-hit.`), 'inside, how many balls it matched, and what came of them', body.slice(0, 160));
    ok(finds.every((g) => g.lines.every((l) => body.includes(l.text) && body.includes(l.go))) && await p.locator('#fold-sw-balls .lt-fix').count() === finds.length && found.views.every((v) => body.includes(`Your typical good one: ${v.typical}.`)), 'every difference it found, what to do about it, and a typical good one from each side', body.slice(0, 900));
    ok(/There are no shots on the site from Jan 3 yet\./.test(body) && await p.locator('#fold-sw-balls ' + A('hm-after')).count() === 1, 'the day with no shots yet asks for them', body.slice(-900));
    // every number, and every swing with its ball
    await p.click('[data-more="sb-t"]>summary'); await p.click('[data-more="sb-l"]>summary');
    const t = P.numbers(days), cells = await all(p, '.sb-t tbody tr');
    ok(cells.length === t.reduce((k, x) => k + x.rows.length, 0) && t.every((x) => x.rows.every((r) => cells.some((c) => c.startsWith(r.name)))), 'the table has every number', cells);
    const L = () => all(p, '.sb-list li'), d = days[2], x = d.swings.slice().reverse(), first = await L();
    ok(await p.inputValue('#sbDay') === d.date && first.length === 12 && x.slice(0, 12).every((s, i) => (s.ball ? first[i].includes(`${s.ball.shot.club}, ${Math.round(s.ball.shot.carry_yds)} yds`) && first[i].includes(`${(s.m.tempo.ratio).toFixed(1)} to 1`) : /No ball|Not sure which ball/.test(first[i]))), 'the last day’s swings, the latest first, each with its ball', first);
    await p.click(A('sb-all'));
    ok((await L()).length === x.length && !(await p.locator(A('sb-all')).count()), 'all of them, when he asks', (await L()).length);
    await p.selectOption('#sbDay', '2026-01-03');
    ok((await L()).length === 9 && (await L()).every((s) => /No shots that day/.test(s)), 'another day', await L());
    await p.click(A('sb-forget'));
    const kept = () => p.evaluate(() => JSON.parse(localStorage.getItem('golfTracker.v3.dad.swings')).runs.map((r) => r.date));
    ok(await until(async () => await p.inputValue('#sbDay') === d.date) && (await kept()).join() === made.runs.map((r) => r.date).join() && !/no shots on the site/.test(await text(p, '#fold-sw-balls .fold-body')), 'a day’s swings forgotten: they’re gone from the phone, and the rest stay', await kept());
    await p.click(row('sw-balls'));
    // his swing, day by day: the row's tempo is the last two days', and one check is better by more than luck
    const tempo = track.map((q) => q.tempo.mean.toFixed(1));
    ok((await text(p, row('sw-days') + ' .fold-say')) === `Tempo ${tempo[2]} to 1, was ${tempo[1]}`, 'the other row has his tempo, and what it was', await text(p, row('sw-days')));
    await p.click(row('sw-days'));
    const plane = track[2].rows.find((r) => r.id === 'plane'), said = await text(p, '#fold-sw-days .sw-notes');
    ok(said.startsWith(`Swing plane (down the line) is better: good in ${plane.good} of ${plane.of} on `) && await p.locator('#fold-sw-days .tr-row').count() === 1 + new Set(track.flatMap((q) => q.rows.map((r) => r.view + r.id))).size && await p.locator('#fold-sw-days .tr-spark svg .dot').count() >= 3, 'inside, what’s better, with every check’s days as dots', [said, await all(p, '#fold-sw-days .tr-row')]);
    // from the day's own page
    await p.evaluate(() => { location.hash = 'sessions'; });
    await p.click(A('open-session', { id: last[2].id }));
    await p.click(A('sb-go'));
    ok(await until(async () => (await opened(p)).includes('sw-balls') && Math.abs(await top(p, '#fold-sw-balls')) < 300), 'and a session’s own page has the way there', [await opened(p), await top(p, '#fold-sw-balls')]);
    await p.done();
    // shots with no times on them: he's told that, and not to add them
    const none = file('matthew').find((s) => (s.shots || []).length && !P.ballsOf([s]).length);
    p = await page(b, '?player=matthew#tips', { first: { 'matthew.swings': { runs: [Object.assign({}, made.runs[0], { date: none.date })] } } });
    await view(p, 'tips', 'swing');
    ok(await until(async () => (await text(p, '#fold-sw-balls .fold-say')) === 'No balls matched yet'), 'shots with no times: none matched', await text(p, '#fold-sw-balls .fold-say'));
    await p.click(row('sw-balls'));
    const why = await text(p, '#fold-sw-balls .fold-body');
    ok(/^No balls matched yet\. ?The shots from .* have no times on them, so there’s no telling which swing hit which\./.test(why) && !/Add them/.test(why) && !(await p.locator('#fold-sw-days').count()), 'and why', why.slice(0, 300));
    await p.done();
  },

  // A phone turned on its side: open charts are drawn again to fit, and the heading doesn't take up
  // half the screen by staying.
  async 'a phone turned on its side'(b) {
    const p = await page(b, '?player=brother#numbers'), wide = (q) => p.evaluate((s) => { const e = document.querySelector(s + ' svg'); return e ? [Math.round(e.getBoundingClientRect().width), Math.round(e.parentElement.getBoundingClientRect().width)] : null; }, q);
    for (const k of ['gap', 'shape', 'miss']) await p.click(row(k));
    const before = await wide('#missChart');
    await p.setViewportSize({ width: 844, height: 390 });
    ok(await until(async () => { const L = [await wide('#gapChart'), await wide('#shapeChart'), await wide('#missChart')]; return L.every((x) => x && Math.abs(x[0] - x[1]) < 2 && x[0] > before[0] + 100); }), 'every open chart fits the wider card', [before, await wide('#gapChart'), await wide('#missChart')]);
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('#fold-gap>summary')).position) === 'static', 'and the heading scrolls away');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
    await p.done();
  }
});

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  // three phones at a time: enough to finish quickly without slowing each other into time-outs
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
