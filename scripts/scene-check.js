#!/usr/bin/env node
// Checks the Game tab and the Stats tab's shot replay in 3D (js/scene.js, js/club.js) in a real browser,
// start to finish: a hole's flyover, the view he aims from, the map, turning, a swing's clip, the shot and
// the next spot, on a phone upright and sideways and on a computer; real balls on the big screen; a ball at
// the target game's targets; the replay's cameras, Play, Best 10 and a graphics card taken away in the middle of either; and a phone kept
// on, or put back to, the simple drawing. This machine draws in software, which the page turns down by itself, so window.GOLF_3D =
// 'software' lets it; and the page's clock only moves when it's told to, so how slowly a picture comes
// doesn't matter.
//
//   node scripts/scene-check.js [phone] [sideways] [computer] [real] [targets] [replay] [lost] [simple]     (all of them, side by side, by default)
//   PORT=8898 ...    a port of its own            SHOTS=DIR ...    keep the pictures there
//
// Needs Playwright with Chromium (npm root -g has it here).
'use strict';
const { spawn } = require('child_process');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }
const { screen } = require('./live-check.js'), { ours } = require('./hub.js');
const ROOT = path.join(__dirname, '..'), PORT = +(process.env.PORT || 8898), SHOTS = process.env.SHOTS || '';

let failed = 0, passed = 0;
const t0 = Date.now(), lines = [];
function ok(cond, name, msg, extra) {
  if (cond) passed++; else failed++;
  lines.push(`  ${cond ? '✓' : '✗'} ${name}: ${msg}${cond || extra === undefined ? '' : ` (${typeof extra === 'string' ? extra : JSON.stringify(extra)})`}`);
}

async function open(name, o) {
  const b = await chromium.launch(), errs = [], phone = o.width < 700;
  const ctx = await b.newContext({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: 1, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  await ours(ctx);
  const pg = await ctx.newPage(), pid = o.player || 'gus';
  pg.setDefaultTimeout(8000);
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (/Service Worker registration blocked|willReadFrequently/.test(m.text())) return; if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|GL Driver/.test(m.text()))) errs.push(m.text().slice(0, 300)); });
  await pg.addInitScript(({ pid, last, first, can }) => {
    if (can) window.GOLF_3D = 'software';
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      Object.keys(first).forEach((k) => localStorage.setItem('golfTracker.v3.' + k, JSON.stringify(first[k])));
      localStorage.setItem('golfTracker.v3.u-' + pid + '.game', JSON.stringify({ last }));
    }
    let now = 200000, id = 0;
    const q = new Map();
    performance.now = () => now;
    window.requestAnimationFrame = (f) => { q.set(++id, f); return id; };
    window.cancelAnimationFrame = (i) => q.delete(i);
    window.__step = (ms, n) => { for (let k = 0; k < n; k++) { now += ms; const r = [...q.values()]; q.clear(); r.forEach((f) => f(now)); } };
    let SC;
    // (moving pictures drawn small, and never given up on)
    Object.defineProperty(window, 'GolfScene', { configurable: true, get: () => SC, set: (v) => { SC = v; v.pacer = () => ({ k: 0.5, fine: 0.6, poor: false, begin() { return this; }, took() { return this; } }); } });
  }, { pid, first: o.first || {}, can: o.can !== false, last: { course: o.course || 'harding-park', tee: 'white', holes: 'one', one: o.hole || 1, mode: o.mode || 'swing', v: 2 } });
  if (o.monitor) await pg.addInitScript(screen, { tiles: null, share: true, step: false, full: false });
  await pg.goto(`http://localhost:${PORT}/?player=${pid}#${o.tab === 'stats' ? 'numbers' : o.tab || 'game'}`, { waitUntil: 'load' });
  await pg.waitForSelector(o.tab === 'stats' ? '#fold-replay' : '[data-action="gm-start"]');
  if (o.tab === 'stats') { await pg.evaluate(() => { const s = document.querySelector('#fold-replay:not([open])>summary'); if (s) s.click(); }); await pg.waitForSelector('#replay'); } // (a phone has it folded away at first)
  const me = { pg, errs };
  me.click = (q) => pg.evaluate((s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, q);
  me.run = (frames, ms) => pg.evaluate(([n, ms]) => window.__step(ms, n), [frames, ms || 120]);   // (a film moves on at most 50 ms a frame)
  me.label = () => pg.evaluate(() => { const c = document.querySelector('.gm-canvas'); return c ? c.getAttribute('aria-label') : ''; });
  me.phase = async () => { const l = await me.label(); return /^Your swing/.test(l) ? 'clip' : /^The shot from|^Where the ball/.test(l) ? 'flight' : /a look along/.test(l) ? 'intro' : 'rest'; };
  me.game = () => pg.evaluate(() => { const g = document.querySelector('#game'), c = document.querySelector('.gm-canvas').getBoundingClientRect(), s = document.querySelector('.gm-status'), p = document.querySelector('.gm-pad-c'), r = p && p.getBoundingClientRect(); return { cls: g.className, w: Math.round(c.width), h: Math.round(c.height), over: document.documentElement.scrollWidth > window.innerWidth, status: s ? s.textContent : '', pad: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null, stage: [Math.round(c.left), Math.round(c.top)] }; });
  // The average colour of a patch of the picture (u, v: its middle, 0 to 1 across and down).
  me.patch = (u, v, r) => pg.evaluate(([u, v, r]) => { const c = document.querySelector('.gm-canvas'), n = Math.max(2, Math.round(c.width * r)), d = c.getContext('2d').getImageData(Math.round(c.width * u - n / 2), Math.round(c.height * v - n / 2), n, n).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; } return s.map((x) => Math.round(x / (d.length / 4))); }, [u, v, r]);
  // the replay's card, and a patch of its picture (as `patch`)
  me.rp = () => pg.evaluate(() => { const c = document.querySelector('#replay'), q = (s) => c.querySelector(s), v = q('[data-action="rp-view"][aria-pressed="true"]'); return { d3: c.classList.contains('d3'), wait: !q('.rp-wait').hidden, play: q('.rp-play').textContent, view: v ? v.textContent : '', views: [...c.querySelectorAll('[data-action="rp-view"]')].map((e) => e.textContent).join(), what: q('.rp-what .t').textContent, note: q('.note') ? q('.note').textContent : '', label: q('.rp-canvas').getAttribute('aria-label') }; });
  me.rpPatch = (u, v, r) => pg.evaluate(([u, v, r]) => { const c = document.querySelector('.rp-canvas'), n = Math.max(2, Math.round(c.width * r)), d = c.getContext('2d').getImageData(Math.round(c.width * u - n / 2), Math.round(c.height * v - n / 2), n, n).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; } return s.map((x) => Math.round(x / (d.length / 4))); }, [u, v, r]);
  me.rpSee = async () => { await pg.evaluate(() => document.querySelector('#replay .rp-stage').scrollIntoView({ block: 'center' })); await pg.waitForFunction(() => document.querySelector('#replay .rp-wait').hidden, null, { timeout: 60000, polling: 60 }); };
  me.shot = async (what) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `${name}-${what}.png`), animations: 'disabled', timeout: 60000 }); };
  me.start = async () => { await me.click('[data-action="gm-start"]'); await pg.waitForSelector('#game', { timeout: 60000 }); await pg.waitForTimeout(80); };
  me.skip = () => me.click('.gm-skip:not([hidden])');
  // A swing on the pad: down 100 px in 0.75 s and up through the ball in 0.25 s (the page's own events, timed for real).
  me.swing = async () => {
    const r = await pg.evaluate(() => { const e = document.querySelector('.gm-pad-c'); let q = e.getBoundingClientRect(); if (q.top < 0 || q.bottom > window.innerHeight) { e.scrollIntoView({ block: 'center' }); q = e.getBoundingClientRect(); } return [q.left, q.top, q.width]; }), x = r[0] + r[2] / 2, y = r[1] + 54;
    await pg.mouse.move(x, y); await pg.mouse.down();
    for (let k = 1; k <= 14; k++) { await pg.mouse.move(x, y + 100 * k / 14); await pg.waitForTimeout(53); }
    for (let k = 1; k <= 6; k++) { await pg.mouse.move(x, y + 100 - 130 * k / 6); await pg.waitForTimeout(41); }
    await pg.mouse.up(); await pg.waitForTimeout(60);
  };
  me.strokes = () => pg.evaluate((id) => { const st = JSON.parse(localStorage.getItem('golfTracker.v3.u-' + id + '.game')), r = st.round || (st.history || [])[0], c = r && r.cards && r.cards[r.idx]; return c ? c.strokes : -1; }, pid);
  me.gfx = () => pg.evaluate(() => localStorage.getItem('golfTracker.v3.graphics'));
  me.close = async () => { ok(!errs.length, name, 'nothing went wrong on the page', errs.slice(0, 3)); await b.close(); };
  return me;
}
// the sky, or a cloud in it
const blue = (c) => c[2] >= c[0] - 3 && c[2] > c[1] - 4 && c[2] > 110, green = (c) => c[1] > c[0] && c[1] > c[2] + 12;

// A hole from its flyover to the second shot.
async function hole(name, o) {
  const g = await open(name, o);
  try {
    await g.start();
    ok(await g.phase() === 'intro', name, 'the hole opens with a flight down it');
    await g.run(9, 50); await g.shot('fly');
    ok(blue(await g.patch(0.5, 0.06, 0.1)), name, 'under a blue sky', await g.patch(0.5, 0.06, 0.1));
    await g.skip(); await g.run(6);
    const info = await g.game();
    ok(await g.phase() === 'rest' && /from behind the ball/.test(await g.label()), name, 'then the view from behind the ball', await g.label());
    ok(/\bd3\b/.test(info.cls) && !info.over && /yds to the pin/.test(info.status) && o.wants(info), name, `laid out for this screen (${info.w} × ${info.h})`, info);
    const sky = await g.patch(0.62, 0.1, 0.06), grass = await g.patch(0.3, 0.66, 0.08);
    ok(blue(sky) && green(grass), name, 'sky above, grass below', { sky, grass });
    await g.shot('aim');
    // the map, a spot picked on it, and back
    ok(await g.click('.gm-look:not([hidden])'), name, 'the little map opens the big one');
    await g.run(4);
    ok(/from above/.test(await g.label()) && green(await g.patch(0.5, 0.5, 0.2)), name, 'the hole from above', await g.label());
    const was = await g.label(), c = await g.game();
    await g.pg.mouse.click(c.stage[0] + c.w * 0.42, c.stage[1] + c.h * 0.45); await g.run(3);
    ok(await g.label() !== was, name, 'a tap on it moves the aim', await g.label());
    await g.shot('map');
    await g.click('.gm-look:not([hidden])'); await g.run(8);
    ok(/from behind the ball/.test(await g.label()), name, 'and back behind the ball');
    // the swing, its clip, the shot
    await g.swing();
    await g.run(6, 50);
    const hit = await g.strokes();   // (his shot is one of his own, picked by chance: one that finds the water or goes out of bounds costs its penalty too)
    ok(await g.phase() === 'clip' && hit >= 1 && hit <= 3, name, 'a swing on the pad plays its close-up', [await g.label(), hit]);
    ok(green(await g.patch(0.5, 0.85, 0.3)), name, 'in the grass', await g.patch(0.5, 0.85, 0.3));
    await g.shot('clip');
    await g.skip(); await g.run(2, 50);
    ok(await g.phase() === 'flight', name, 'then the shot in the air', await g.label());
    await g.run(14, 50); await g.shot('air');
    ok(!info.over && blue(await g.patch(0.9, 0.05, 0.06)), name, 'followed under the sky', await g.patch(0.9, 0.05, 0.06));
    await g.skip(); await g.run(3); await g.pg.waitForTimeout(500); await g.run(6);
    const s = (await g.game()).status;
    ok(await g.phase() === 'rest' && /Shot [23]/.test(s), name, 'and on to the next shot', s);
    ok(await g.gfx() === null, name, 'nothing’s left behind to say 3D shut the page');
    await g.shot('next');
  } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
  await g.close();
}

const CHECKS = {
  phone: () => hole('phone', { player: 'gus', course: 'harding-park', hole: 1, width: 390, height: 844, wants: (i) => i.w === 390 && i.h > 540 && i.pad && i.pad[1] > i.stage[1] && i.pad[1] + i.pad[3] <= i.stage[1] + i.h + 2 }),
  sideways: () => hole('sideways', { player: 'leo', course: 'edgewood-tahoe', hole: 4, width: 844, height: 390, wants: (i) => /\bside\b/.test(i.cls) && i.pad && i.pad[0] >= i.stage[0] + i.w - 2 && i.h < 390 }),
  computer: () => hole('computer', { player: 'nate', course: 'sharp-park', hole: 17, width: 1280, height: 900, wants: (i) => i.w > 600 && i.h > 400 }),
  // Real balls on the big screen, off a pretend launch monitor on a shared window. (scripts/live-check.js
  // checks the rest of it, with the simple drawing.)
  real: async () => {
    const name = 'real', g = await open(name, { player: 'gus', course: 'harding-park', hole: 1, width: 390, height: 844, mode: 'live', monitor: true });
    // the clock's wound a quarter of a second at a time, and the reader has a moment to look after each
    const until = async (fn, n) => { for (let k = 0; k < n; k++) { if (await fn()) return true; await g.run(1, 250); await g.pg.waitForTimeout(60); } return fn(); };
    // Where everything is: the picture, what's over its foot, the credits, and how far the ball (the lowest
    // white in the middle of the picture) is above the foot.
    const look = () => g.pg.evaluate(() => {
      const box = document.querySelector('.card.game.sim'), q = (s) => box.querySelector(s), at = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
      if (!box) return null;
      const c = q('.gm-canvas'), foot = q('.sm-foot'), src = q('.gm-src'), top = at(foot)[1], x = c.getContext('2d'), k = c.width / c.clientWidth;
      // (as far right and down as its words go: a line cut short still says how long it is)
      const said = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), r = document.createRange(), out = [0, 0]; while (w.nextNode()) { r.selectNodeContents(w.currentNode); Array.from(r.getClientRects()).forEach((b) => { out[0] = Math.max(out[0], Math.round(b.right)); out[1] = Math.max(out[1], Math.round(b.bottom)); }); } return out; };
      let gap = -1;
      for (let y = top - 3; y > top - 200 && gap < 0; y--) { const d = x.getImageData(Math.round((c.clientWidth / 2 - 2) * k), Math.round(y * k), 4, 1).data; if (Math.min(d[0], d[1], d[2], d[4], d[5], d[6]) > 205) gap = top - y; }
      return { d3: box.classList.contains('d3'), pic: at(c), foot: at(foot), shown: getComputedStyle(foot).visibility, words: foot.textContent.replace(/\s+/g, ' '), src: src.textContent, credit: said(src), gap, win: [innerWidth, innerHeight] };
    });
    const fits = (l) => !!l && l.d3 && l.pic[0] <= 0 && l.pic[1] <= 0 && l.pic[2] >= l.win[0] && l.pic[3] >= l.win[1] && /OpenStreetMap contributors · Elevation: USGS 3DEP$/.test(l.src) && l.credit[0] <= l.win[0] - 8 && l.credit[1] <= l.win[1];
    try {
      await g.start(); await g.skip(); await g.run(4);
      await g.click('[data-action="lv-start"]');
      ok(await until(() => g.pg.evaluate(() => !!document.querySelector('.card.game.sim')), 40), name, 'the big screen opens once it’s found the numbers');
      await until(async () => { const l = await look(); return l.gap > 0; }, 6);
      let l = await look();
      ok(fits(l) && blue(await g.patch(0.5, 0.2, 0.06)) && green(await g.patch(0.5, 0.6, 0.1)), name, 'the course fills it, with both credits under it in full', l);
      ok(l.gap > 12 && l.gap < 120, name, 'the ball sits clear of what’s over the foot', l);
      await g.shot('tee');
      await g.pg.evaluate(() => window.__screen.show({ carry: '221.4', total: '238.6', side: '6.3 R', speed: '143.8', launch: '13.4°', apex: '78.2' }));
      ok(await until(async () => await g.phase() === 'flight', 40), name, 'a real ball is read and flies', await g.label());
      await g.run(14, 50); l = await look();
      ok(l.shown === 'hidden' && fits(l) && blue(await g.patch(0.5, 0.1, 0.06)), name, 'with nothing over the picture but the credits', l);
      await g.shot('air');
      await g.skip(); await g.run(3); await g.pg.waitForTimeout(500); await g.run(4);
      l = await look();
      ok(/Shot 2/.test((await g.game()).status) && /221\.4/.test(l.words) && /Take it back/.test(l.words) && fits(l), name, 'and on to the next shot, with its numbers', l);
      await g.shot('next');
      for (const [w, h] of [[844, 390], [1280, 800]]) {
        await g.pg.setViewportSize({ width: w, height: h }); await g.pg.waitForTimeout(260); await g.run(4);
        l = await look();
        ok(fits(l) && l.gap > 8 && l.gap < 130, name, `laid out again at ${w} × ${h}`, l);
        await g.shot('next-' + w);
      }
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await g.close();
  },
  // The target game's range: the rings on the target that's up, a swing at it, where it came down, and the next one.
  targets: async () => {
    const name = 'targets', g = await open(name, { player: 'gus', width: 390, height: 844 });
    // How many of the picture's points are the rings' red, and their blue (under the sky, which is a paler one).
    const rings = () => g.pg.evaluate(() => { const c = document.querySelector('.gm-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = [0, 0]; for (let i = 0; i < d.length; i += 4) { if (d[i] > 165 && d[i + 1] < 120 && d[i + 2] < 120) n[0]++; else if (d[i] < 110 && d[i + 2] > 130 && d[i + 2] > d[i + 1] + 35) n[1]++; } return n; });
    const aimed = (l) => +((/^The target at (\d+) yards, from where you hit, with the [\w ]+\.$/.exec(l) || [])[1] || 0);
    try {
      await g.click('#gameTabs [data-v="targets"]');
      await g.pg.waitForSelector('[data-action="tr-start"]', { timeout: 60000 });
      await g.click('[data-action="tr-start"]');
      await g.pg.waitForSelector('#game.tgt.d3', { timeout: 60000 }); await g.pg.waitForTimeout(80); await g.run(6);
      let last = aimed(await g.label()), at = await rings(), hits = 0, down = null;
      const grass = await g.patch(0.3, 0.72, 0.08);
      ok(last >= 50 && await g.phase() === 'rest', name, 'the first target’s up, seen from where he hits', await g.label());
      ok(green(grass) && at[0] > 20 && at[1] > 60, name, 'with its rings on the grass', { grass, at });
      await g.shot('aim');
      // (A topped one never gets near the target, so it's watched from where he stands and the next one comes up: he has another go.)
      while (!down && hits++ < 6) {
        last = aimed(await g.label()); at = await rings();
        await g.swing(); await g.run(3, 50);
        if (hits === 1) ok(await g.phase() === 'flight', name, 'a swing on the pad goes straight to the ball in the air: no close-up', await g.label());
        await g.run(10, 50);
        if (hits === 1) await g.shot('air');
        for (let n = 0; n < 90 && await g.phase() === 'flight' && !/^Where the ball/.test(await g.label()); n++) await g.run(2, 50);
        if (/^Where the ball/.test(await g.label())) { await g.run(6, 50); down = await rings(); } else { await g.pg.waitForTimeout(500); await g.run(6); }
      }
      ok(down && down[1] > 2 * at[1] && down[0] > 2 * at[0], name, 'then the rings from close up, as it comes down', [await g.label(), at, down, hits]);
      await g.shot('down');
      await g.skip(); await g.run(3); await g.pg.waitForTimeout(500); await g.run(6);
      const s = (await g.game()).status, next = aimed(await g.label()), msg = await g.pg.evaluate(() => document.querySelector('.gm-msg').textContent);
      ok(next >= 50 && next !== last && s.includes(`Ball ${hits + 1} of 10`) && /points?|on the target|It landed/.test(msg), name, 'what it came to, and another target', [await g.label(), s, msg, hits]);
      ok((await rings())[1] > 30, name, 'with the rings on that one', await rings());
      await g.shot('next');
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await g.close();
  },
  // The Stats tab's shot replay, on a phone.
  replay: async () => {
    const name = 'replay', g = await open(name, { player: 'gus', width: 390, height: 844, tab: 'stats' });
    try {
      let r = await g.rp();
      ok(r.d3 && r.wait && r.view === 'Follow' && r.views === 'Follow,Tee box,Side,Green', name, 'opens on the camera that follows the ball, and doesn’t get its hole ready till the card’s near', r);
      await g.click('.rp-big'); await g.rpSee(); await g.run(1, 50);
      r = await g.rp();
      const top = [await g.rpPatch(0.8, 0.08, 0.1), await g.rpPatch(0.3, 0.85, 0.1)];
      ok(/Pause/.test(r.play) && blue(top[0]) && green(top[1]), name, 'a tap on Play before it’s ready plays as soon as it is, over a course under a blue sky', { r, top });
      await g.run(12, 50); await g.click('.rp-play'); await g.shot('air');
      ok(/Resume/.test((await g.rp()).play), name, 'pauses in the air');
      await g.click('[data-view="side"]');
      const side = [await g.rpPatch(0.8, 0.1, 0.1), await g.rpPatch(0.5, 0.93, 0.1)];
      ok(blue(side[0]) && green(side[1]) && /from the side/.test((await g.rp()).label), name, 'the side camera takes over without starting again', side);
      await g.shot('side');
      await g.click('[data-view="follow"]'); await g.click('[data-action="rp-speed"]'); await g.click('[data-action="rp-speed"]'); await g.click('.rp-play');
      for (let k = 0; k < 20 && !/Replay/.test((await g.rp()).play); k++) await g.run(5, 50);
      r = await g.rp();
      ok(/Replay/.test(r.play) && green(await g.rpPatch(0.5, 0.9, 0.1)), name, 'and it plays on to the end, at 4× speed', r);
      await g.shot('down');
      await g.click('[data-view="green"]');
      ok(green(await g.rpPatch(0.5, 0.55, 0.3)), name, 'above the green', await g.rpPatch(0.5, 0.55, 0.3));
      await g.shot('green');
      await g.click('[data-view="follow"]'); await g.click('[data-action="rp-best"]');
      r = await g.rp();
      ok(/best 1 of/.test(r.what) && blue(await g.rpPatch(0.8, 0.08, 0.1)), name, 'Best 10 opens on all of them, from the tee', r);
      await g.shot('best');
      // the graphics card taken away, and then none to be had
      await g.click('[data-action="rp-best"]'); await g.click('.rp-play'); await g.run(2, 50);
      await g.pg.evaluate(async () => { GolfScene.renderer().gl.getExtension('WEBGL_lose_context').loseContext(); await new Promise((f) => setTimeout(f, 200)); });
      await g.run(2, 50);
      ok((await g.rp()).d3 && green(await g.rpPatch(0.3, 0.85, 0.1)), name, 'a graphics card taken away is asked for again');
      await g.pg.evaluate(async () => { const make = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k) { return /webgl/.test(k) ? null : make.apply(this, arguments); }; GolfScene.renderer().gl.getExtension('WEBGL_lose_context').loseContext(); await new Promise((f) => setTimeout(f, 200)); });
      await g.run(2, 50);
      r = await g.rp();
      ok(!r.d3 && !r.wait && r.view === 'Tee box' && r.views === 'Tee box,Side,Green' && green(await g.rpPatch(0.5, 0.93, 0.1)), name, 'with none to be had, the simple drawing takes over', r);
      g.errs.splice(0, g.errs.length, ...g.errs.filter((e) => !/goes flat|stays flat|WebGL|context/i.test(e)));
      await g.shot('flat');
      ok(await g.gfx() === null, name, 'nothing’s left behind to say 3D shut the page', await g.gfx());
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await g.close();
    const s = await open(name, { player: 'leo', width: 1280, height: 900, tab: 'stats', first: { graphics: 'simple' } });
    try {
      const r = await s.rp();
      ok(!r.d3 && !r.wait && r.views === 'Tee box,Side,Green' && /simple graphics/.test(r.note), name, 'a phone set to simple graphics has the simple drawing, and is told so', r);
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await s.close();
  },
  // The graphics card is taken away from the page, as a phone does with one left in the background.
  lost: async () => {
    const name = 'lost', g = await open(name, { player: 'gus', course: 'harding-park', hole: 5, width: 390, height: 700 });
    try {
      await g.start(); await g.skip(); await g.run(5);
      await g.pg.evaluate(async () => { GolfScene.renderer().gl.getExtension('WEBGL_lose_context').loseContext(); await new Promise((f) => setTimeout(f, 200)); });
      await g.run(4);
      ok(/\bd3\b/.test((await g.game()).cls) && green(await g.patch(0.3, 0.66, 0.08)), name, 'a graphics card taken away is asked for again, and the hole’s drawn again', await g.patch(0.3, 0.66, 0.08));
      // and again and again: then the flat drawing carries on with the round
      await g.pg.evaluate(() => { const make = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k) { return /webgl/.test(k) ? null : make.apply(this, arguments); }; GolfScene.renderer().gl.getExtension('WEBGL_lose_context').loseContext(); });
      await g.pg.waitForTimeout(200); await g.click('[data-action="gm-nudge"][data-d="1"]'); await g.run(4);
      const info = await g.game();
      ok(!/\bd3\b/.test(info.cls) && /from above/.test(await g.label()) && green(await g.patch(0.5, 0.5, 0.2)), name, 'with none to be had, the round goes on with the simple drawing', info);
      g.errs.splice(0, g.errs.length, ...g.errs.filter((e) => !/goes flat|WebGL|context/i.test(e)));
      await g.shot('flat');
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await g.close();
  },
  // A phone that 3D shut the page on, one told to keep it simple, and one that can't.
  simple: async () => {
    const name = 'simple', g = await open(name, { player: 'gus', course: 'harding-park', hole: 1, width: 390, height: 844, first: { graphics: 'trying' } });
    try {
      const box = () => g.pg.evaluate(() => { const e = document.querySelector('[data-change="gm-simple"]'); return e ? [e.checked, /too much for this phone/.test(document.querySelector('.gm-setup').textContent)] : null; });
      ok(JSON.stringify([await box(), await g.gfx()]) === '[[true,true],"\\"closed\\""]', name, 'a phone it shut the page on is back to the simple drawing, and told so', [await box(), await g.gfx()]);
      await g.start(); await g.skip(); await g.run(4);
      ok(!/\bd3\b/.test((await g.game()).cls) && /from above/.test(await g.label()), name, 'and plays from above', await g.label());
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await g.close();
    const h = await open(name, { player: 'gus', course: 'harding-park', hole: 1, width: 390, height: 844 });
    try {
      await h.pg.click('.gm-check:has([data-change="gm-simple"])');
      ok(await h.gfx() === '"simple"', name, 'ticking the box keeps it simple', await h.gfx());
      ok(/Tap the map to aim/.test(await h.pg.textContent('.gm-how')), name, 'and the words match');
      await h.pg.click('.gm-check:has([data-change="gm-simple"])');
      ok(await h.gfx() === null && /You stand behind the ball/.test(await h.pg.textContent('.gm-how')), name, 'unticking it brings 3D back', await h.gfx());
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await h.close();
    const n = await open(name, { player: 'gus', course: 'harding-park', hole: 1, width: 390, height: 844, can: false });
    try {
      ok(await n.pg.evaluate(() => !document.querySelector('[data-change="gm-simple"]')), name, 'a phone that can’t draw 3D isn’t asked');
      await n.start(); await n.skip(); await n.run(4);
      ok(!/\bd3\b/.test((await n.game()).cls) && green(await n.patch(0.5, 0.5, 0.2)), name, 'and has the simple drawing');
    } catch (e) { ok(false, name, 'finished', e.message.split('\n')[0]); }
    await n.close();
  }
};

(async () => {
  const want = process.argv.slice(2).filter((n) => CHECKS[n]), names = want.length ? want : Object.keys(CHECKS);
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  try { await Promise.all(names.map((n) => CHECKS[n]())); } finally { srv.kill(); }
  console.log('The Game tab and the shot replay in 3D');
  names.forEach((n) => lines.filter((l) => l.startsWith(`  ✓ ${n}:`) || l.startsWith(`  ✗ ${n}:`)).forEach((l) => console.log(l)));
  console.log(`\n${passed} passed, ${failed} failed (${Math.round((Date.now() - t0) / 1000)} s)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
