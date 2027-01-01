#!/usr/bin/env node
// Checks the page against the design's rules in a browser: three made-up golfers (tests/people.js), who can open each other's
// pages, and every tab, at 320 and 390 px (a phone) and 1280 px (a computer), as it opens and with every part that folds and every
// explanation open, with Home's goals and their edit form, a week's challenge with everybody in it, every club's shot
// shape, his year's picture made, shared and saved, a session's page, a range plan walked through, a
// swing video opened, drawn on, kept and compared, the short-game tests, everyone's yardages in the
// wind, a hole of a round, a game together and shots from photos. It fails on errors in the console,
// sideways scrolling, visible text under 16px (chart labels included), tap targets under 44px tall or
// 24px wide (inline links in a sentence excepted), and text under WCAG AA contrast (4.5:1, or 3:1 for
// large text; switched-off buttons excepted). Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/ui-check.js [--players gus,leo] [--tabs stats,game] [--widths 390]
//        (PORT=8815 to choose the port)
'use strict';
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`;
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 && process.argv[i + 1] ? process.argv[i + 1].split(',') : def; };
const PEOPLE = require('../tests/people.js'), { hub, again, ours } = require('./hub.js'), FILE = PEOPLE.file;
// The others, by name, as the page has them: { id (their page's), uid, name }.
const others = (pid) => PEOPLE.LIST.filter((p) => p.id !== pid).sort((a, b) => (a.name < b.name ? -1 : 1)).map((p) => ({ id: 'u-' + p.id, uid: p.id, name: p.name }));
// The live swing tracker's last two days for a player: made-up swings behind his real shots of those days, or for one whose
// shots have no times, the same swings on a day of his and on one with no shots at all.
const { behind } = require('../tests/swings.js'), swung = (p) => {
  const timed = (f) => FILE(f).sessions.filter((s) => (s.shots || []).some((x) => x.time)).slice(-2), o = { view: (d) => (d ? 'line' : 'face'), more: { right: { over: 5, feet: 2.4 }, miss: { up: 2.4 }, left: { up: 1.6 } } }, l = timed(p), b = behind(l.length ? l : timed('gus'), o);
  if (!l.length) { const d = FILE(p).sessions.filter((s) => (s.shots || []).length).pop().date; b.runs.forEach((r, i) => { r.date = b.track[i].date = i ? d : '2026-01-03'; }); }
  return { runs: b.runs, sessions: b.track };
};
const PLAYERS = arg('players', ['gus', 'nate', 'leo']);
const TABS = arg('tabs', ['home', 'stats', 'progress', 'tips', 'rounds', 'game', 'sessions']);
const WIDTHS = arg('widths', ['320', '390', '1280']).map(Number);
// A range plan hit in step with the made-up photos (tests/fixtures/range-screen.json).
const PLAN = { id: 'plan-made-up', date: '2026-12-20', steps: [
  { kind: 'full', club: '5hy', balls: 4, from: '11:53:30', to: '11:55:50' }, { kind: 'drill', club: '7i', balls: 3, drill: 'hands:0', partial: true, from: '11:55:50', to: '12:00:20' },
  { kind: 'target', club: '7i', balls: 3, target_yds: 145, from: '12:00:20', to: '12:02:50' }, { kind: 'wedge', club: 'SW', balls: 2, partial: true, swing: '7:30', from: '12:02:50', to: '12:04:40' },
  { kind: 'wedge', club: 'SW', balls: 1, partial: true, swing: '9:00', from: '12:04:40', to: '12:06:10' }, { kind: 'wedge', club: 'SW', balls: 2, partial: true, swing: '10:30', from: '12:06:10', to: '12:09:50' }] };
// Three putting tests of his before today's, for the card with a test done and his last few together.
const TESTS = [2, 3, 5].map((n, i) => ({ id: `putt-check-${i}`, test: 'putt', date: `2026-12-1${i}`, time: '10:00', where: 'mat', got: { 3: 5, 4: 4, 5: n, 6: 2, 7: 1, 8: 1, 9: 0 } }));
// Goals only this browser has: one every player has reached, one that follows a trend, one that needs
// a round, and one that's only a reminder.
const GOALS = ['Hit it 60 yards', 'Increase club speed and distance', 'Break 100', 'Keep your head still'].map((text, i) => ({ id: `goal-check-${i}`, text, source: i % 2 ? 'coach' : 'me', added: '2026-01-01', done: false }));
const BLOCKED = /fonts\.googleapis\.com|fonts\.gstatic\.com|i\.ytimg\.com|youtube/;

// Runs in the page: what breaks the rules on screen now.
function audit(W) {
  const out = { scroll: 0, overflow: [], off: [], small: [], taps: [], contrast: [] };
  const shown = (el) => {
    if (!el.getClientRects().length || el.closest('[hidden]')) return false;
    const s = getComputedStyle(el), b = el.getBoundingClientRect();
    return s.visibility !== 'hidden' && s.display !== 'none' && b.width > 1 && b.height > 1; // a 1px box is for screen readers
  };
  const name = (el) => {
    const parts = [];
    for (let e = el, i = 0; e && i < 3 && e !== document.body; i++, e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(s + '#' + e.id); break; }
      const c = (typeof e.className === 'string' ? e.className : (e.className && e.className.baseVal) || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      parts.unshift(c ? s + '.' + c : s);
    }
    return parts.join('>');
  };
  const own = (el) => Array.prototype.filter.call(el.childNodes, (n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
  const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
  const all = Array.from(document.querySelectorAll('body *')).filter((el) => !el.closest('.tip,.toast'));
  out.scroll = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - W;
  for (const el of all) {
    if (!shown(el)) continue;
    const b = el.getBoundingClientRect();
    if ((b.right > W + 1 || b.left < -1) && !inScroller(el)) {
      const p = el.parentElement && el.parentElement.getBoundingClientRect();
      if (p && (p.right > W + 1 || p.left < -1) && el.parentElement !== document.body) continue; // the outermost only
      out.overflow.push(`${name(el)} (${Math.round(b.left)}–${Math.round(b.right)}px)`);
      if (el.closest('.fv')) out.off.push([name(el), `${Math.round(b.left)}–${Math.round(b.right)}px`]); // (a window over the page never scrolls it)
    }
  }
  for (const el of all) {
    const svg = el instanceof SVGElement;
    const t = svg ? (/^(text|tspan)$/.test(el.tagName) ? el.textContent.trim() : '') : own(el);
    if (!t || !shown(el)) continue;
    let px = parseFloat(getComputedStyle(el).fontSize);
    if (svg) { const m = el.getScreenCTM(); if (m) px *= Math.hypot(m.a, m.b); }
    if (px < 15.95) out.small.push([name(el) + ' ' + Math.round(px * 10) / 10 + 'px', t.slice(0, 30)]);
  }
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])')) {
    if (!shown(el) || el.closest('.tip')) continue;
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue; // a link in a sentence
    let b = el.getBoundingClientRect();
    if (el.matches('input[type=checkbox],input[type=radio]') && el.closest('label')) b = el.closest('label').getBoundingClientRect();
    if (b.height < 43.5 || b.width < 23.5) out.taps.push([name(el) + (b.height < 43.5 ? ' under 44px tall' : ' under 24px wide'), `${Math.round(b.width)}×${Math.round(b.height)} “${(el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30)}”`]);
  }
  const rgba = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const ground = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
    let c = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) c = over(layers[i], c);
    return c;
  };
  for (const el of all) {
    if (el instanceof SVGElement) continue;
    const t = own(el);
    if (!t || !shown(el) || el.closest('button:disabled,[aria-disabled=true]')) continue; // a switched-off control is exempt
    const s = getComputedStyle(el);
    let fg = rgba(s.color); if (!fg) continue;
    let op = 1; for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
    const bg = ground(el);
    fg = over({ r: fg.r, g: fg.g, b: fg.b, a: fg.a * op }, bg);
    const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(s.fontSize), large = px >= 24 || (px >= 18.66 && parseInt(s.fontWeight, 10) >= 700);
    if (ratio < (large ? 3 : 4.5) - 0.005) out.contrast.push([name(el) + ` needs ${large ? 3 : 4.5}:1`, `${Math.round(ratio * 100) / 100}:1 “${t.slice(0, 30)}”`]);
  }
  return out;
}
module.exports = { audit }; // (track-check.js uses it on the live tracker's screens, live-check.js on the big screen's)
if (require.main !== module) return;

(async () => {
  const { chromium } = require('playwright');
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  const stop = () => { try { srv.kill(); } catch (e) { /* gone */ } };
  process.on('exit', stop);
  await new Promise((res, rej) => { const t0 = Date.now(); const go = () => http.get(BASE, (r) => { r.resume(); res(); }).on('error', () => (Date.now() - t0 > 8000 ? rej(new Error('the server didn’t start')) : setTimeout(go, 120))); go(); });
  const browser = await chromium.launch();
  const found = {}; // rule -> what -> { where: [...], eg }: one line for each element, with an example
  const add = (rule, what, where, eg) => { found[rule] = found[rule] || {}; const f = (found[rule][what] = found[rule][what] || { where: [], eg }); if (f.where.indexOf(where) < 0) f.where.push(where); };
  async function check(page, w, where) {
    const r = await page.evaluate(audit, w);
    if (r.scroll > 1) add('sideways scroll', `the page is ${r.scroll}px wider than the screen${r.overflow.length ? ': ' + r.overflow.slice(0, 2).join(', ') : ''}`, where);
    r.off.forEach((x) => add('off the edge of the screen', x[0], where, x[1]));
    r.small.forEach((x) => add('text under 16px', x[0], where, x[1]));
    r.taps.forEach((x) => add('tap targets under 44px', x[0], where, x[1]));
    r.contrast.forEach((x) => add('contrast under AA', x[0], where, x[1]));
  }
  try {
    for (const w of WIDTHS) {
      for (const pid of PLAYERS) {
        const phone = w < 1024;
        const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: phone ? 844 : 860 }, deviceScaleFactor: 1, serviceWorkers: 'block' }, phone ? { isMobile: true, hasTouch: true } : {}));
        await ctx.route(BLOCKED, (r) => r.abort());
        const world = hub({ share: 'change' }), on = { lost: null }, page0 = 'u-' + pid;
        await ours(ctx, world, { on });
        // the first player has a range plan that fits the made-up photos, for their review
        world.change(pid, (d) => Object.assign(d, { personal_goals: d.personal_goals.concat(GOALS), short_game_tests: TESTS }, pid === PLAYERS[0] ? { range_plans: [PLAN] } : {}));
        // and two days with the live swing tracker, for its card, what his good ones share and his swing day by day
        const swings = swung(pid);
        await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`golfTracker.v3.${page0}.track`, JSON.stringify({ sessions: swings.sessions })]);
        await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`golfTracker.v3.${page0}.swings`, JSON.stringify({ runs: swings.runs })]);
        // the yardages on a phone that couldn't load the others' files: his own, and who's missing by name
        if (TABS.includes('rounds')) {
          const names = others(pid).map((p) => p.name), where = `${pid} rounds (yardages, no signal) @${w}`;
          const first = await ctx.newPage();
          first.on('pageerror', (e) => add('console errors', e.message.split('\n')[0], where));
          on.lost = (body) => others(pid).some((p) => body.includes(`people/${p.uid}/file/`));
          await first.goto(`${BASE}?player=${pid}#rounds`, { waitUntil: 'load' });
          await first.waitForSelector('[data-action="wy-open"]', { timeout: 10000 });
          await first.waitForTimeout(500);
          await first.evaluate(() => document.querySelector('[data-action="wy-open"]').click());
          await first.waitForTimeout(400);
          const text = await first.evaluate(() => (document.querySelector('.wy-yards') || { innerText: '' }).innerText);
          if (!text.includes(`${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' : ''}${names[names.length - 1]}’s numbers load the first time this phone has a signal.`)) add('console errors', 'with no signal, the yardages don’t say whose numbers are missing', where);
          await check(first, w, where);
          await first.close();
          on.lost = null;
        }
        // a week's challenge with everybody in it: his own day and a putting test, one of the others with a day and
        // the other with too few balls, last week's winner, and his session's and his test's own pages
        if (TABS.includes('home')) {
          const where = (what) => `${pid} home (the challenge${what}) @${w}`, bad = (what) => add('console errors', what, where('')), few = others(pid)[1].uid, c2 = await browser.newContext(Object.assign({ viewport: { width: w, height: phone ? 844 : 860 }, deviceScaleFactor: 1, serviceWorkers: 'block' }, phone ? { isMobile: true, hasTouch: true } : {}));
          await c2.route(BLOCKED, (r) => r.abort());
          const week = hub({ share: 'change' });
          PEOPLE.IDS.forEach((id) => week.change(id, (d) => {
            d.sessions.push(again(FILE(id), '2026-12-30', id === few ? 40 : 60), again(FILE(id), '2027-01-05', id === few ? 12 : 50));
            if (id === pid) d.short_game_tests = TESTS.concat({ ...TESTS[0], id: 'putt-check-week', date: '2027-01-06' });
          }));
          await ours(c2, week);
          const p = await c2.newPage();
          p.on('pageerror', (e) => bad(e.message.split('\n')[0]));
          await p.clock.install({ time: new Date('2027-01-06T12:00:00') });
          await p.goto(`${BASE}?player=${pid}`, { waitUntil: 'load' });
          for (let i = 0; i < 40 && !(await p.$('.wk-last')) || i < 6; i++) { await p.clock.runFor(400); await p.waitForTimeout(60); }
          const got = await p.evaluate(() => ({ rows: Array.from(document.querySelectorAll('.wk-rows li'), (e) => e.innerText.replace(/\s+/g, ' ')), last: (document.querySelector('.wk-last') || { textContent: '' }).textContent, me: document.querySelectorAll('.wk-rows .me').length }));
          if (got.rows.length !== 3 || got.rows.filter((r) => /Score: \d+/.test(r)).length < 2 || !/^\S+ \w+ last week with \d+\. Weeks won in 2027: /.test(got.last.replace(/^(\S+(, \S+)*) and /, '')) || got.me !== 1 || /undefined|NaN|null/.test(got.rows.join() + got.last)) bad(`the table came out as ${JSON.stringify(got)}`);
          await check(p, w, where(''));
          await p.evaluate(() => document.querySelectorAll('.wk details').forEach((d) => { d.open = true; }));
          await check(p, w, where(', all open'));
          for (const [go, box] of [[['nav.tabs button[data-tab="stats"]', '#subTabs button[data-tab="sessions"]', '[data-action="open-session"]'], '.detail-extra .wk-go'], [['nav.tabs button[data-tab="home"]', '[data-action="hm-home"]'], '#sg-putt .wk-go']]) {
            for (const q of go) { await p.evaluate((x) => { const b = document.querySelector(x); if (b) b.click(); }, q); await p.waitForTimeout(150); }
            await p.waitForTimeout(500); // (the page fades in)
            if (!(await p.$(box))) bad(`${box} doesn’t say what it counts for`);
            await check(p, w, where(` ${box}`));
          }
          await c2.close();
        }
        const page = await ctx.newPage();
        const click = (q) => page.evaluate((x) => { const b = document.querySelector(x); if (b && !b.disabled) b.click(); return !!b && !b.disabled; }, q);
        let tab = 'load';
        page.on('pageerror', (e) => add('console errors', e.message.split('\n')[0], `${pid} ${tab} @${w}`));
        page.on('dialog', (d) => d.accept()); // picking up on a hole asks first
        page.on('console', (m) => { if (m.type() === 'error' && !BLOCKED.test((m.location() || {}).url || '') && !BLOCKED.test(m.text())) add('console errors', m.text().split('\n')[0].slice(0, 160), `${pid} ${tab} @${w}`); });
        await page.goto(`${BASE}?player=${pid}`, { waitUntil: 'load' });
        await page.waitForTimeout(1200);
        // the tab he's on: one of the five, or the page of Stats
        const here = () => page.evaluate(() => [document.querySelector('nav.tabs button[aria-current="page"]'), document.querySelector('#subTabs:not([hidden]) button[aria-current="page"]')].filter(Boolean).pop().dataset.tab);
        if (await here() !== 'home') add('console errors', `the page opened on ${await here()}`, `${pid} load @${w}`);
        // the page with every part that folds and every explanation on it open (what's below needs them open too)
        const unfold = async (where, ms = 300) => {
          const n = await page.evaluate(() => { const v = document.querySelector('.view:not([hidden])'), shut = v.querySelectorAll('.fold:not([open])>summary,.tr-nums .tr-row[aria-expanded="false"]'); shut.forEach((s) => s.click()); const more = v.querySelectorAll('details.more:not([open])'); more.forEach((d) => { d.open = true; }); return shut.length + more.length; });
          if (!n) return;
          await page.waitForTimeout(ms);
          await page.evaluate(() => window.scrollTo(0, 0));
          await check(page, w, where);
        };
        for (tab of TABS) {
          if (!(await click(`nav.tabs button[data-tab="${tab}"]`))) { await click('nav.tabs button[data-tab="stats"]'); await click(`#subTabs button[data-tab="${tab}"]`); } // Progress and Sessions are pages of Stats
          if (await here() !== tab) add('console errors', `the tab opens ${await here()}`, `${pid} ${tab} @${w}`);
          await page.waitForTimeout(600);
          await page.evaluate(() => window.scrollTo(0, 0));
          await check(page, w, `${pid} ${tab} @${w}`);
          if (tab !== 'home') await unfold(`${pid} ${tab} (all open) @${w}`, tab === 'game' ? 900 : 300); // (the hole planner has a map to fetch and draw)
          // the shot shape: every club on one chart, then each on its own, where the start and the curve
          // have to add up to the finish, the finish be the average miss, and every shot be counted
          if (tab === 'stats') {
            const where = `${pid} stats (shot shape) @${w}`, bad = (what) => add('console errors', what, where);
            await page.evaluate(() => { const s = document.querySelector('#scope'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); });
            await page.waitForTimeout(250);
            await unfold(`${pid} stats (every session, all open) @${w}`); // parts his last session didn't have, like the misses after Nate's Rapsodo one
            const clubs = await page.evaluate(() => Array.from(document.querySelectorAll('#shapeCard [data-action="shape-club"]'), (b) => b.dataset.club).filter((c) => c !== 'All'));
            const rows = await page.evaluate(() => document.querySelectorAll('#shapeChart g.pt').length);
            if (!clubs.length || rows !== clubs.length) bad(`${rows} rows for ${clubs.length} clubs`);
            const miss = await page.evaluate(() => { const t = (c) => Array.from(document.querySelectorAll(`#missChart text.${c}`), (x) => x.textContent), n = t('val'); return Object.fromEntries(t('rowlbl').map((c, i) => [c, parseFloat(n[i]) * (/L$/.test(n[i]) ? -1 : 1)])); });
            for (const c of clubs) {
              await click(`#shapeCard [data-action="shape-club"][data-club="${c}"]`);
              const one = await page.evaluate(() => {
                const num = (t) => parseInt(t, 10) * (/L$/.test(t) ? -1 : 1), sum = (e) => Array.from(e.children).reduce((a, x) => a + parseInt(x.textContent, 10), 0);
                return { eq: Array.from(document.querySelectorAll('.sh-eq b'), (b) => num(b.textContent)), n: +/(\d+) solid/.exec(document.querySelector('.sh-sub').textContent)[1],
                  split: Array.from(document.querySelectorAll('.sh-track'), sum), dots: document.querySelectorAll('#shapeChart .sh-shot').length };
              });
              if (one.eq[0] + one.eq[1] !== one.eq[2]) bad(`${c}: ${one.eq.join(' and ')} don’t add up`);
              if (!(Math.abs(one.eq[2] - miss[c]) <= 0.56)) bad(`${c} finishes ${one.eq[2]}, but its average miss is ${miss[c]}`);
              if (one.split.some((k) => k !== one.n) || one.dots !== one.n) bad(`${c}: ${one.n} shots, split ${one.split.join(' and ')}, ${one.dots} drawn`);
              if (c === clubs[0] || c === clubs[clubs.length - 1]) { await page.evaluate(() => { const d = document.querySelector('#shapeCard details.more'); if (d) d.open = true; }); await check(page, w, where); }
            }
          }
          // the goals card: every goal, the edit form as he types, an idea picked, a goal the tracker is
          // told to leave alone, and where a goal's number comes from; then the one pinned on every other tab
          if (tab === 'home') {
            const has = (q) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.trim() : ''; }, q), bad = (what) => add('console errors', what, `${pid} goals @${w}`);
            const type = (t) => page.evaluate((v) => { const e = document.querySelector('#goalText'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, t);
            await click('[data-action="goals-all"]');
            await check(page, w, `${pid} goals @${w}`);
            if (!/^Reached: /.test(await has('.gb-item.reached .gb-track'))) bad('no goal shows as reached');
            await click('[data-action="goals-edit"]');
            await type('Keep your weight forward');
            if (!/can’t measure/.test(await has('#goalHint'))) bad('a goal that can’t be measured doesn’t say so');
            await click('[data-action="goal-idea"]');
            if (!/can check this one: /.test(await has('#goalHint'))) bad('an idea isn’t one the tracker can check');
            await check(page, w, `${pid} goals (editing) @${w}`);
            await click('[data-change="goal-check"][data-id="goal-check-0"]');
            let off; for (let i = 0; i < 40 && off === undefined; i++) { off = world.file(pid).personal_goals.find((g) => g.id === 'goal-check-0').check; await page.waitForTimeout(50); }
            await click('[data-action="goals-close"]');
            if (off !== false || await page.$('[data-action="goal-open"][data-id="goal-check-0"]')) bad('a goal he turned the check off for is still checked');
            await click('[data-action="goal-open"][data-id="goal-check-1"]');
            await page.waitForTimeout(300);
            const at = await here() === 'progress' ? await page.evaluate(() => { const e = document.querySelector('.tr-nums>.open'); return e ? Math.round(e.getBoundingClientRect().top) : null; }) : null;
            if (at == null || at < -4 || at > 200) bad(`a goal’s line doesn’t open the number it’s about (${at})`);
            const line = (await has('#goalsBar .gs .gs-t')).replace(/^(?:Your|.*?’s) goals: (Reached: )?/, '');
            await click('[data-action="goals-go"]');
            await page.waitForTimeout(200);
            const goals = await page.evaluate(() => Array.from(document.querySelectorAll('#goalsBar .gb-item'), (e) => e.textContent));
            if (await here() !== 'home' || !line || !goals.some((g) => g.includes(line))) bad(`the pinned goal, “${line}”, isn’t one of those it opens (${await here()})`);
          }
          // his year as one picture, on a phone that can share one: made, sent and saved
          if (tab === 'progress') {
            const where = `${pid} progress (his year) @${w}`, bad = (what) => add('console errors', what, where);
            await page.evaluate(() => { navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = (d) => { window.sent = d.files[0]; return Promise.resolve(); }; });
            if (!(await page.$('[data-action="yr-make"]'))) bad('there’s no picture of his year to make');
            await click('[data-action="yr-make"]');
            const pic = await page.waitForSelector('.yr-pic', { timeout: 10000 }).then((i) => i.evaluate((x) => x.decode().then(() => ({ w: x.naturalWidth, h: x.naturalHeight, alt: x.alt }))), () => null);
            if (!pic || pic.w !== 1080 || pic.h !== 1350 || !/ shots hit in .* Longest shot: /.test(pic.alt)) bad(`the picture of his year came out as ${JSON.stringify(pic)}`);
            await check(page, w, where);
            await click('[data-action="yr-share"]');
            const saved = page.waitForEvent('download', { timeout: 5000 }).then((d) => d.suggestedFilename(), () => 'nothing');
            await click('[data-action="yr-save"]');
            const sent = await page.evaluate(() => window.sent && [window.sent.name, window.sent.type, window.sent.size > 20000].join(' ')), name = `${pid}-2026.png`;
            if (sent !== `${name} image/png true` || (await saved) !== name) bad(`his picture was shared as ${sent} and saved as ${await saved}`);
          }
          // a day at the range as one picture, from Home's last session and from a session's own page: made, sent,
          // saved and closed again
          const texted = async (at) => {
            const where = `${pid} ${at} (the picture to text) @${w}`, bad = (what) => add('console errors', what, where), day = await page.evaluate((x) => { const e = document.querySelector(`.dy[data-at="${x}"]`); return e && e.dataset.id; }, at);
            await page.evaluate(() => { window.sent = null; navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = (d) => { window.sent = d.files[0]; return Promise.resolve(); }; });
            if (!day || !(await page.$(`.dy[data-at="${at}"] [data-action="dy-make"]`))) return bad('there’s no picture of the day to make');
            await click(`.dy[data-at="${at}"] [data-action="dy-make"]`);
            const pic = await page.waitForSelector(`.dy[data-at="${at}"] .yr-pic`, { timeout: 10000 }).then((i) => i.evaluate((x) => x.decode().then(() => ({ w: x.naturalWidth, h: x.naturalHeight, alt: x.alt }))), () => null);
            if (!pic || pic.w !== 1080 || pic.h < 800 || pic.h > 1800 || !/ at the range, .*: shots \d+ \(.* Average carry: /.test(pic.alt)) bad(`the picture of ${day} came out as ${JSON.stringify(pic)}`);
            await page.waitForTimeout(700);
            // Share's under his thumb, and he can see it and the picture's numbers without scrolling
            const eye = await page.evaluate((x) => { const top = (e) => Math.round(e.getBoundingClientRect().top), d = document.querySelector(`.dy[data-at="${x}"]`), nav = document.querySelector('nav.tabs').getBoundingClientRect(); return { on: (document.activeElement || {}).dataset && document.activeElement.dataset.action, share: top(d.querySelector('[data-action="dy-share"]')), pic: top(d.querySelector('.yr-pic')), end: Math.round(d.querySelector('.yr-pic').getBoundingClientRect().bottom), low: nav.top > innerHeight / 2 ? Math.round(nav.top) : innerHeight }; }, at);
            if (eye.on !== 'dy-share' || eye.share < 0 || eye.share > eye.pic || (phone && eye.end > eye.low + 1 && eye.share > 60)) bad(`once it’s made, Share and the picture aren’t both in front of him: ${JSON.stringify(eye)}`);
            await check(page, w, where);
            await click(`.dy[data-at="${at}"] [data-action="dy-share"]`);
            const saved = page.waitForEvent('download', { timeout: 5000 }).then((d) => d.suggestedFilename(), () => 'nothing');
            await click(`.dy[data-at="${at}"] [data-action="dy-save"]`);
            const sent = await page.evaluate(() => window.sent && [window.sent.name, window.sent.type, window.sent.size > 20000].join(' ')), name = await saved;
            if (sent !== `${name} image/png true` || !new RegExp(`^${pid}-range-2\\d{3}-\\d\\d(-\\d\\d)?\\.png$`).test(name)) bad(`his picture was shared as ${sent} and saved as ${name}`);
            await click(`.dy[data-at="${at}"] [data-action="dy-shut"]`);
            if (await page.$('.dy .yr-pic') || !(await page.$(`.dy[data-at="${at}"] [data-action="dy-make"]:not([disabled])`))) bad('closing the picture doesn’t bring the button back');
          };
          if (tab === 'home') await texted('home');
          // the latest session's own page
          if (tab === 'sessions' && await click('[data-action="open-session"]')) {
            await page.waitForTimeout(200);
            await check(page, w, `${pid} sessions (a session) @${w}`);
            if (await page.$('.dy[data-at="session"]')) await texted('session');
            await click('[data-action="close-session"]');
            await page.waitForTimeout(300);
          }
          // the range plan: setting one up, each kind of step, the question at the end, and it finished
          if (tab === 'tips') {
            if (await click('[data-action="pl-open"]')) {
              await page.evaluate(() => { document.querySelector('#plClubs').open = true; });
              await check(page, w, `${pid} tips (range plan: setting up) @${w}`);
              await click('[data-action="pl-start"]');
              const seen = {}, now = () => page.evaluate((k) => { const t = JSON.parse(localStorage.getItem(k) || '{}').now; return t && { at: t.at, n: t.steps.length, step: t.steps[t.at] }; }, `golfTracker.v3.${page0}.trip`);
              for (let st = await now(); st; st = await now()) {
                const kind = st.step.kind + (st.step.kind === 'target' && st.step.club === 'Driver' ? ', a drive' : '');
                if (!seen[kind]) {
                  seen[kind] = true;
                  await page.waitForTimeout(150);
                  if (!st.at) await page.evaluate(() => { document.querySelector('.pl-all').open = true; });
                  await check(page, w, `${pid} tips (range plan: ${kind}) @${w}`);
                }
                if (st.at === st.n - 1) break;
                // two taps within a second count as one, so its clock is moved on
                await page.evaluate(() => { const t = Date.now() + 1000; window.realNow = window.realNow || Date.now; Date.now = () => t; document.querySelector('[data-action="pl-next"]').click(); });
              }
              if (!seen.warm || !seen.target) add('console errors', `the range plan had only ${Object.keys(seen).join(', ') || 'no'} steps`, `${pid} tips @${w}`);
              await click('[data-action="pl-end"]');
              await check(page, w, `${pid} tips (range plan: ending it) @${w}`);
              await click('[data-action="pl-finish"]');
              await page.evaluate(() => { if (window.realNow) Date.now = window.realNow; });
              await check(page, w, `${pid} tips (range plan: finished) @${w}`);
              await click('[data-action="pl-close"]');
            } else add('console errors', 'there’s no range plan to open', `${pid} tips @${w}`);
          }
          // the swings: the card, and (the first player) the made-up video opened, its tempo, the lines,
          // each sheet, two swings kept from it and put side by side, and a video that won't open
          if (tab === 'tips') {
            const where = (what) => `${pid} tips (swing${what ? ': ' + what : ''}) @${w}`, look = async (what, ms = 200) => { await page.waitForTimeout(ms); await check(page, w, where(what)); }, bad = (what) => add('console errors', what, where(''));
            const act = (name, v) => click(`#fv [data-action="${name}"]${v === undefined ? '' : `[data-v="${v}"]`}`), film = path.join(ROOT, 'tests', 'fixtures', 'swing.mp4');
            await click('[data-action="practice-view"][data-view="drills"]'); await page.waitForTimeout(150);
            await check(page, w, `${pid} tips (drills) @${w}`); await unfold(`${pid} tips (drills, all open) @${w}`);
            await click('[data-action="practice-view"][data-view="swing"]');
            await page.waitForFunction(() => { const s = document.querySelector('#fold-sw-balls .fold-say'); return s && !/ kept$/.test(s.textContent); }, null, { timeout: 8000 }).catch(() => bad('his swings weren’t matched with his shots'));
            await look(''); await unfold(where('all open'));
            if (!(await page.$('#fold-sw-balls .sb-list li')) || !(await page.$('#fold-sw-days .tr-row'))) bad('his swings and their balls, or his swing day by day, aren’t there');
            // the live tracker's card and its first page (track-check.js does the rest, with a pretend camera)
            if ((await page.$$('#ltCard .lt-past li')).length !== 2) bad('the live tracker’s card doesn’t list his last times');
            await click('[data-action="lt-open"]'); await look('the live tracker', 150);
            if (!(await page.$('#fv.setup [data-action="lt-go"]'))) bad('the live tracker didn’t open');
            await click('#fv [data-action="fv-close"]'); await page.waitForSelector('#fv', { state: 'detached', timeout: 5000 }).catch(() => bad('the live tracker didn’t close'));
            if (pid === PLAYERS[0] && await page.$('#fvFile')) {
              const ready = () => page.waitForFunction(() => { const s = document.querySelector('#fvSay'); return s && document.querySelector('.fv.ready') && !/Listening|Looking for/.test(s.textContent); }, null, { timeout: 15000 });
              const mark = async (k, frame) => { await ready(); await page.evaluate((n) => { const d = n - document.querySelector('#fvBar').getAttribute('aria-valuenow'); for (let i = 0; i < Math.abs(d); i++) document.querySelector(`#fv [data-action="fv-step"][data-v="${d < 0 ? -1 : 1}"]`).click(); }, frame); await act('fv-mom', k); };
              const keep = async (club) => { await click('#fvKeepBtn'); await page.selectOption('#fvClub', club); await act('fv-save'); await page.waitForFunction(() => /Kept/.test(document.querySelector('#fvKeepBtn').textContent), null, { timeout: 8000 }); };
              // and on a phone turned on its side, a big one and a small one, and on two smaller ones
              const turned = async (what) => {
                if (w !== 390) return;
                for (const [W, H, how] of [[844, 390, ', turned on its side'], [667, 375, ', on a small phone turned on its side'], [360, 740, ', on a phone 360 px wide'], [375, 667, ', on a phone 375 px wide']]) {
                  await page.setViewportSize({ width: W, height: H }); await page.waitForTimeout(200); await check(page, W, where(what) + how);
                  (await page.evaluate(() => [...document.querySelectorAll('.fv-top .btn')].filter((x) => x.offsetParent && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent.trim()))).forEach((t) => add('words past the edge of their button', t, where(what) + how));
                }
                await page.setViewportSize({ width: w, height: 844 }); await page.waitForTimeout(150);
              };
              const shut = async () => { await act('fv-close'); await page.waitForSelector('#fv', { state: 'detached', timeout: 5000 }); };
              try {
                await page.setInputFiles('#fvFile', film);
                await ready();
                await look('a video opened');
                for (const [k, f] of [['hit', 65], ['top', 57], ['start', 33]]) await mark(k, f);
                await look('its tempo'); await turned('its tempo');
                if ((await page.textContent('.fv-tempo strong')) !== '3 to 1') bad('the made-up swing’s tempo isn’t 3 to 1');
                await act('fv-sheet', 'tempo'); await look('the tempo sheet'); await click('.fv-sheet .fv-x');
                await act('fv-mode', 'lines'); await look('lines');
                await act('fv-sheet', 'check'); await look('what to check');
                await act('fv-check', 'hips'); await look('a check’s lines'); await act('fv-cap');
                await act('fv-tool', 'angle');
                const v = await page.locator('#fvView').boundingBox(), at = [v.x + v.width / 2, v.y + v.height / 2];
                await page.mouse.move(at[0], at[1] + 40); await page.mouse.down(); await page.mouse.move(at[0] + 60, at[1] - 10, { steps: 4 }); await page.mouse.up();
                await look('an angle'); await turned('an angle');
                if (!(await page.$('.fv-deg'))) bad('an angle drawn doesn’t say its degrees');
                await click('#fvKeepBtn'); await look('keeping it'); await click('.fv-sheet .fv-x');
                await act('fv-mode', 'time');
                await keep('PW'); await turned('one kept');
                await act('fv-sheet', 'tempo'); await act('fv-another');
                for (const [k, f] of [['hit', 200], ['top', 190], ['start', 162]]) await mark(k, f);
                await act('fv-close'); await look('leaving without keeping it');
                await click('.fv-sheet .fv-x');
                await keep('7i');
                await shut();
                await look('two kept');
                await click('[data-action="duo-open"]');
                await page.waitForFunction(() => document.querySelectorAll('#fv .fv-wait').length === 2 && [...document.querySelectorAll('#fv .fv-wait')].every((x) => x.hidden), null, { timeout: 15000 });
                await look('side by side', 400); await turned('side by side');
                await act('duo-how', 'real'); await look('side by side, at real speed');
                await act('duo-pic'); await page.waitForSelector('.fv-made', { timeout: 20000 }); await look('the picture');
                await click('.fv-sheet .fv-x'); await shut();
                await page.setInputFiles('#fvFile', { name: 'IMG_1.MOV', mimeType: 'video/quicktime', buffer: Buffer.from('not a film') });
                await page.waitForSelector('.fv.dead', { timeout: 8000 });
                await look('one that won’t open');
                await shut();
              } catch (e) { bad(`the swing video: ${e.message.split('\n')[0]}`); await page.evaluate(() => { const f = document.querySelector('#fv [data-action="fv-close"]'); if (f) f.click(); }); await page.waitForTimeout(300); await click('#fv [data-action="fv-drop"]'); }
            }
            // the short-game tests: one done and one never tried, then both being done, then both done
            const sg = (name, t, more = '') => click(`#sg-${t} [data-action="sg-${name}"]${more}`), got = (t, list) => Promise.all(Object.keys(list).map((s) => sg('got', t, `[data-spot="${s}"][data-v="${list[s]}"]`)));
            await click('[data-action="practice-view"][data-view="short"]');
            await page.waitForTimeout(150); await check(page, w, `${pid} tips (short game) @${w}`);
            for (const t of ['putt', 'chip']) await sg('start', t);
            await got('putt', { 3: 5, 4: 5 }); await got('chip', { 5: 3 });
            await page.waitForTimeout(150); await check(page, w, `${pid} tips (short game: two tests going) @${w}`);
            await got('putt', { 5: 5, 6: 5, 7: 3, 8: 2, 9: 2 }); await got('chip', { 10: 2, 15: 2, 20: 1 });
            for (const t of ['putt', 'chip']) await sg('save', t);
            await page.evaluate(() => document.querySelectorAll('.sg details').forEach((d) => { d.open = true; }));
            await page.waitForTimeout(150); await check(page, w, `${pid} tips (short game: both done) @${w}`);
            if ((await page.$$('#sg-putt .sg-all li')).length !== 4 || (await page.$$('#sg-putt .sg-say')).length !== 3 || (await page.$$('#sg-chip .sg-t .sg-ok')).length !== 2) bad('the short-game tests aren’t all there, or aren’t scored right');
            await click('[data-action="practice-view"][data-view="range"]');
            await page.waitForTimeout(150);
          }
          // a game together on one hole (a par 3). A shot each, with typed-in balls: who's playing, the hole, whose turn it is
          // after a ball, the next one's, the hole's scores and the game over. Then a hole each: the phone handed on
          if (tab === 'game') {
            const at = (what) => `${pid} game (together: ${what}) @${w}`, see = async (what) => { await page.evaluate(() => window.scrollTo(0, 0)); await check(page, w, at(what)); }, skip = async (ms) => { await page.waitForTimeout(ms); await click('.gm-skip:not([hidden])'); await page.waitForTimeout(200); };
            const off = async (turns) => {
              for (let k = 0; k < 4 && await click('#tgBox [data-action="tg-who"][aria-pressed="false"]:not([disabled])'); k++);
              await page.evaluate(() => { const d = document.querySelector('#tgBox details.more'); if (d) d.open = true; });
              await click(`#tgBox [data-action="tg-turns"][data-v="${turns}"]`);
              await page.waitForTimeout(150);
              if (turns === 'shot') await see('who’s playing');
              if (await click('[data-action="tg-start"]')) return true;
              add('console errors', 'a game together didn’t start', at(turns));
              return false;
            };
            await page.waitForFunction(() => [...document.querySelectorAll('[data-action="tg-who"]')].filter((b) => !b.disabled).length >= 3, null, { timeout: 4000 }).catch(() => {});
            for (const q of ['[data-k="holes"][data-v="one"]', '[data-k="one"][data-v="3"]', '[data-k="mode"][data-v="live"]']) { await click(`[data-action="gm-set"]${q}`); await page.waitForTimeout(200); }
            if (await off('shot')) {
              await skip(600);
              await see('a hole');
              for (let k = 0; k < 2; k++) {
                await page.evaluate((v) => { document.querySelector('#gmCarry').value = v; }, 120 + 12 * k);
                await click('[data-action="gm-live"]');
                await skip(200);
                if (!(await page.waitForSelector('[data-action="tg-turn"]', { timeout: 12000 }).then(() => true, () => false))) { add('console errors', 'it isn’t the next player’s turn after a shot', at('between turns')); break; }
                if (k) await see('between turns');
                await click('[data-action="tg-turn"]');
                await skip(400);
                if (!k) await see('the next one’s turn');
              }
              for (let k = 0; k < 4 && !(await page.$('.tg-hole')); k++) {
                await click('[data-action="gm-pickup"]');
                await page.waitForTimeout(200);
                await click('[data-action="gm-next"]');
                await skip(200);
              }
              await click('[data-action="tg-card"]');
              await page.waitForTimeout(150);
              await see('the hole’s scores');
              await click('[data-action="tg-next"]');
              await page.waitForTimeout(300);
              await see('game over');
              if (!(await page.$('.tg-over'))) add('console errors', 'a game together didn’t end', at('game over'));
              await click('[data-action="tg-again"]');
              await page.waitForTimeout(300);
              if (await off('hole')) {
                await page.waitForTimeout(300);
                await see('a hole each: who’s first');
                await click('[data-action="tg-go"]');
                await skip(400);
                await click('[data-action="gm-pickup"]');
                await page.waitForTimeout(200);
                await click('[data-action="gm-next"]');
                await page.waitForTimeout(300);
                await see('a hole each: the phone handed on');
                if (!(await page.$('[data-action="tg-go"]'))) add('console errors', 'a hole each, the phone isn’t handed on', at('a hole each'));
              }
            }
          }
          // the target game, whoever's picked and five typed-in balls each: who's playing, one at a target with the last one's
          // points up, the end with every ball open, and the games before. Then back to the course, which waited
          if (tab === 'game' && pid === PLAYERS[0]) {
            const see = async (what) => { await page.evaluate(() => window.scrollTo(0, 0)); await check(page, w, `${pid} game (at targets: ${what}) @${w}`); }, lost = (say) => add('console errors', say, `${pid} game (at targets) @${w}`);
            await click('#gameTabs [data-v="targets"]');
            if (await page.waitForSelector('[data-action="tr-start"]', { timeout: 8000 }).then(() => true, () => false)) {
              for (let k = 0; k < 4 && (await page.$$('#tgBox [data-action="tg-who"][aria-pressed="true"]')).length < 2 && await click('#tgBox [data-action="tg-who"][aria-pressed="false"]:not([disabled])'); k++);
              for (const v of ['live', '5']) { await click(`[data-action="tr-set"][data-v="${v}"]`); await page.waitForTimeout(150); }
              await see('who’s playing');
              await click('[data-action="tr-start"]'); await page.waitForTimeout(200);
              for (let k = 0; k < 20 && await page.$('#gmCarry'); k++) {
                await click(`[data-action="gm-dir"][data-dir="${k % 2 ? 'L' : 'R'}"]`);
                await page.evaluate(([c, o]) => { document.querySelector('#gmCarry').value = c; document.querySelector('#gmOff').value = o; }, [[52, 76, 99, 131, 148][k % 5], 4 * k]);
                const was = await page.textContent('#trTop');
                await click('[data-action="gm-live"]'); await page.waitForTimeout(150);
                await click('.gm-skip:not([hidden])');
                await page.waitForFunction((t) => { const e = document.querySelector('#trTop'); return !e || e.textContent !== t; }, was, { timeout: 12000 }).catch(() => {});
                await page.waitForTimeout(100);
                if (!k) await see('after a ball');
              }
              if (await page.waitForSelector('.tr-over', { timeout: 8000 }).then(() => true, () => false)) {
                await page.evaluate(() => document.querySelectorAll('.tr-over details').forEach((d) => { d.open = true; }));
                await see('game over');
                await click('[data-action="tr-setup"]'); await page.waitForTimeout(150);
                await page.evaluate(() => { const s = document.querySelector('#fold-tr-past:not([open])>summary'); if (s) s.click(); });
                await page.waitForTimeout(150);
                await see('the games before');
                if (!(await page.$('#fold-tr-past[open]'))) lost('a target game isn’t in the games before');
              } else lost('a target game didn’t end');
            } else lost('the target game didn’t open');
            await click('#gameTabs [data-v="course"]'); await page.waitForTimeout(150);
            if (!(await page.$('[data-action="tg-go"], [data-action="tg-start"], [data-action="gm-start"]'))) lost('the course isn’t there again after it');
          }
          // shots from photos (the made-up ones): what's asked, then a shot opened and the photos
          if (tab === 'sessions' && pid === PLAYERS[0] && await page.$('#picFile')) {
            await page.setInputFiles('#picFile', [1, 2].map((n) => path.join(ROOT, 'tests', 'fixtures', `range-screen-${n}.png`)));
            if (await page.waitForSelector('.pic-row', { timeout: 40000 }).then(() => true, () => false)) {
              await page.waitForTimeout(200);
              await check(page, w, `${pid} sessions (photos) @${w}`);
              await page.fill('#picDate', PLAN.date);
              await page.dispatchEvent('#picDate', 'change');
              await page.evaluate(() => { document.querySelector('[data-action="pic-fix"]').click(); document.querySelector('.pic-more').open = true; document.querySelector('.pic-clubs button').click(); document.querySelector('.pic-rowbtn').click(); document.querySelector('.pic-more').open = true; const d = document.querySelector('#picPlan details'); if (d) d.open = true; });
              if (!(await page.$('#picUse:checked')) || !(await page.$('.pic-ball select'))) add('console errors', 'the photos’ review didn’t use the range plan', `${pid} sessions @${w}`);
              await page.waitForTimeout(200);
              await check(page, w, `${pid} sessions (photos: a shot) @${w}`);
            } else add('console errors', 'the photos weren’t read', `${pid} sessions @${w}`);
          }
          // the Rounds tab's other page, everyone's yardages: this player's are Practice's, the others'
          // files load, and a wind changes them all by what it says under each
          if (tab === 'rounds') {
            const say = (what) => add('console errors', what, `${pid} rounds (yardages) @${w}`);
            const wind = async (dir, mph, who) => { await click(`[data-action="wy-who"][data-v="${who}"]`); await click(`[data-action="wy-dir"][data-v="${dir}"]`); if (mph) await click(`[data-action="wy-mph"][data-v="${mph}"]`); await page.waitForTimeout(120); };
            const table = () => page.evaluate(() => Array.from(document.querySelectorAll('.wy-t tbody tr')).map((r) => ({ club: r.querySelector('th').textContent, cells: Array.from(r.querySelectorAll('td')).map((c) => ({ v: c.querySelector('.v') ? +c.querySelector('.v').textContent : null, d: c.querySelector('.wy-d') ? +c.querySelector('.wy-d').textContent.replace('−', '-').replace(/[^-\d]/g, '') : null })) })));
            await page.evaluate(() => document.querySelector('nav.tabs button[data-tab="tips"]').click());
            await page.waitForTimeout(300);
            const practice = await page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('.yard-row')).map((r) => [r.dataset.club, r.querySelector('.yr-carry').textContent.match(/\d+/g).slice(0, 2).map(Number)])));
            await click('.wy-go');
            await page.waitForTimeout(700);
            await wind('calm', 0, 'all');
            const calm = await table(), at = 0; // (his own come first)
            await check(page, w, `${pid} rounds (yardages) @${w}`);
            if (!calm.length || !calm[0].cells.every((x, i) => calm.some((r) => r.cells[i].v > 0))) say('a player has no yardages');
            // a yardage chart's range (248–253) is played at its middle
            if (!Object.keys(practice).length || !Object.keys(practice).every((c) => { const r = calm.find((x) => x.club === c), p = practice[c]; return r && r.cells[at].v >= p[0] && r.cells[at].v <= (p.length > 1 && p[1] > p[0] ? p[1] : p[0]); })) say('the yardages aren’t Practice’s');
            await wind('into', 10, 'all');
            const into = await table();
            await check(page, w, `${pid} rounds (yardages, into the wind) @${w}`);
            if (!into.every((r, i) => r.cells.every((x, j) => (x.v === null ? calm[i].cells[j].v === null : x.d < 0 && x.v - x.d === calm[i].cells[j].v)))) say('a wind in the face didn’t shorten every club by what it says');
            await wind('behind', 5, page0);
            if (!(await table()).every((r) => r.cells[0].d >= 0 && r.cells[1].d > 0 && r.cells[2].v === r.cells[0].v + r.cells[1].v && r.cells[2].d === r.cells[0].d + r.cells[1].d)) say('a wind behind didn’t lengthen every club, or its numbers don’t add up');
            await page.evaluate(() => { document.querySelector('.wy details').open = true; });
            await check(page, w, `${pid} rounds (yardages, one player) @${w}`);
            await wind('across', 20, page0);
            await check(page, w, `${pid} rounds (yardages, a crosswind) @${w}`);
            if (!(await table()).every((r) => r.cells[2].v > 0)) say('a crosswind didn’t push every club');
            await wind('calm', 0, 'all');
            // the page beside it, the game plan: with another course being picked, then every hole worked out,
            // with one open and How it works too
            await click('.wy-tabs [data-action="cp-open"]');
            await click('[data-action="cp-pick"]');
            await click('[data-action="cp-set"][data-k="course"][data-v="crystal-springs"]');
            await check(page, w, `${pid} rounds (game plan, picking a course) @${w}`);
            await click('[data-action="cp-pick"]');
            try { await page.waitForSelector('.cp-notes summary', { timeout: 60000 }); } catch (e) { say('the game plan was never worked out'); }
            for (const sel of ['[data-action="cp-hole"][data-n="5"]', '.cp-notes summary']) await click(sel);
            await page.waitForTimeout(150);
            if (!(await page.$('.cp-cmp td')) || (await page.$$('.cp-c')).length !== 18) say('the game plan hasn’t a club for every hole');
            await check(page, w, `${pid} rounds (game plan) @${w}`);
            await click('[data-action="wy-close"]');
          }
          // the Rounds tab with a round started at Harding Park: a hole's page, with GPS on (this
          // browser shares no location, so it says how to allow it)
          if (tab === 'rounds' && await page.evaluate(() => { const b = document.querySelector('[data-action="bk-new"]'); if (b) b.click(); return !!b; })) {
            await page.waitForTimeout(300);
            const steps = ['[data-action="bk-set"][data-k="course"][data-v="harding-park"]', '[data-action="bk-start"]', '[data-action="bk-gps"]'];
            for (const sel of steps) { await page.evaluate((q) => { const b = document.querySelector(q); if (b) b.click(); }, sel); await page.waitForTimeout(sel === steps[1] ? 900 : 300); }
            await page.evaluate(() => window.scrollTo(0, 0));
            await check(page, w, `${pid} rounds (a hole) @${w}`);
            // the yardages from a hole, and back to it
            await click('.bk-yards');
            await page.waitForTimeout(150);
            if (!(await page.$('.wy-t')) || (await page.textContent('#view-rounds .back')).trim() !== 'Hole 1') add('console errors', 'the yardages didn’t open from a hole', `${pid} rounds @${w}`);
            await check(page, w, `${pid} rounds (yardages from a hole) @${w}`);
            await click('#view-rounds .back');
            await page.waitForTimeout(150);
            if (!(await page.$('.bk-page'))) add('console errors', 'the yardages didn’t go back to the hole', `${pid} rounds @${w}`);
            // a course with only a scorecard: the setup, and a hole with its numbers open to change
            for (const sel of ['[data-action="bk-home"]', '[data-action="bk-new"]', '[data-action="bk-set"][data-k="course"][data-v="sharp-park"]']) { await click(sel); await page.waitForTimeout(150); }
            await check(page, w, `${pid} rounds (setup at Sharp Park) @${w}`);
            for (const sel of ['[data-action="bk-start"]', '[data-action="bk-fix"]']) { await click(sel); await page.waitForTimeout(150); }
            if (!(await page.$('.bk-fix [data-input="bk-hyds"]'))) add('console errors', 'a hole’s numbers didn’t open to change', `${pid} rounds @${w}`);
            await check(page, w, `${pid} rounds (a hole’s numbers) @${w}`);
            // everyone's cards on one phone: the setup with each player's tees, everyone's page (with
            // its numbers, and who's playing), another player's own page, and the card with all of them,
            // being played and after
            const mates = others(pid).map((p) => p.id), together = async (what, q) => {
              await page.waitForTimeout(150);
              if (!(await page.$(q))) add('console errors', `everyone’s cards: ${what} didn’t show`, `${pid} rounds @${w}`);
              await check(page, w, `${pid} rounds (everyone’s cards: ${what}) @${w}`);
            };
            for (const sel of ['[data-action="bk-home"]', '[data-action="bk-new"]'].concat(mates.map((x) => `[data-action="bk-pick"][data-v="${x}"]`))) await click(sel);
            await together('the setup', '.bk-tees select');
            await click('[data-action="bk-start"]');
            await together('a hole', '.bk-all');
            for (const sel of [`[data-action="bk-said"][data-id="${page0}"][data-v="more"]`, `[data-action="bk-sput"][data-id="${page0}"][data-v="2"]`, `[data-action="bk-said"][data-id="${mates[0]}"][data-v="5"]`, '[data-action="bk-fix"]', '[data-action="bk-who"]']) await click(sel);
            await together('a hole marked, and who’s playing', '.bk-whos select');
            for (const sel of ['[data-action="bk-who"]', '[data-action="bk-fix"]', `[data-action="bk-sput"][data-id="${mates[0]}"][data-v="2"]`, `.bk-said-n[data-v="${mates[0]}"]`]) await click(sel);
            await together('another player’s page', '.bk-tabs [aria-pressed="true"][data-v="' + mates[0] + '"]');
            await click('[data-action="bk-card"]');
            await together('the scorecard', '.bk-fam-l');
            for (const sel of ['[data-action="bk-fam-back"]', '[data-action="bk-quit"]']) await click(sel);
            await together('finished', '[data-action="bk-fam-del"]');
            await click(`[data-action="bk-card-of"][data-id="${page0}"]`);
            await together('one player’s, after', '.bk-with');
          }
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    stop();
  }
  const rules = Object.keys(found);
  let n = 0;
  for (const rule of rules) {
    const items = Object.entries(found[rule]);
    n += items.length;
    console.log(`\n✗ ${rule} (${items.length})`);
    items.forEach(([what, f]) => console.log(`  ${what}${f.eg ? ` (e.g. ${f.eg})` : ''}\n      ${f.where.length > 4 ? f.where.slice(0, 4).join(', ') + ` and ${f.where.length - 4} more` : f.where.join(', ')}`));
  }
  console.log(n ? `\n${n} problems` : `\n✓ ${PLAYERS.length} players × ${TABS.length} tabs × ${WIDTHS.join(', ')}px: no console errors, sideways scroll, small text, small tap targets or low contrast`);
  process.exit(n ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
