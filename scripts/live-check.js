#!/usr/bin/env node
// Checks playing the Game's holes with real balls, end to end in a browser (README, "Reading the launch
// monitor's screen"): a pretend launch monitor stands in for the shared window, and for what a phone's
// camera sees (turned a little, soft, grainy, knocked, moved back, closed). It checks that the numbers are
// found by their names and each new shot plays once with the numbers on the screen, on one with big tiles and on
// one that lists the balls with the last one's numbers over a picture that moves (the same numbers as the list's, or
// ones it hasn't got: how far left or right it landed, how high it went and how steeply it came down); numbers that come up
// over the list for a moment, and a replay of the shot, with the sign that says it's seen it; a phone's tall screen; a picture
// that stops, and goes again; the big screen, hands
// free, over whole holes: putts counted, on to the next hole or the next player, a ball hit early, one taken
// back; a camera that's refused; a carry that can't be right; marking the numbers by hand; a game online, with
// two of them on this screen and somebody at home; practice with no hole (each ball's numbers, for the club that's picked in the
// launch monitor's app, his own or on a page that's shared with him), with each ball put in his account for the swing that hit it
// (track-check.js has the phone that looks for it); practice that runs itself (wedge swings and the combine: what to hit next, here
// and out loud, each ball counted for its step, and all of it saved at the end); the target game (a ball each at the
// targets it calls, what each is worth and who's next out loud, one taken back, one out of turn, to the end and on to another); the shots on Sessions, saved in a pretend account
// (scripts/hub.js); every screen at four sizes, for errors, text under 16px, small tap targets, contrast and
// anything off the edge or cut off; and that nothing it sees is sent anywhere.
// How well it reads is in tests/live.test.js; here it reads in real time, on this computer. Needs Playwright
// (preinstalled in Claude's cloud sessions). Usage: node scripts/live-check.js [dir for screenshots]
// (PORT=8815 to choose the port, ONLY=camera for the checks with that in their name)
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { AsyncLocalStorage } = require('async_hooks');
const { audit } = require('./ui-check.js');
const { hub, until, again, ours, asking, person, stranger, together, GOOGLE } = require('./hub.js'), GROUP = require('../js/group.js'), BALLS = require('../js/balls.js'), COACH = require('../js/coach.js'), C = require('../js/core.js'), TR = require('../js/targets.js');
const ROOT = path.join(__dirname, '..');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '';
let bad = 0, good = 0;
const at = new AsyncLocalStorage(); // which of the checks is asking: four go at once
function ok(cond, msg, more) {
  const me = at.getStore();
  if (cond) good++; else { bad++; me.bad++; console.error(`  ✗ ${me.name}: ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 600)}`}`); }
  return !!cond;
}

// A ball that's read goes to an account, for the swing that hit it (README, "Each ball under its swing"): whose, when that's all
// this is. It's one write, of one record, with the last few balls' own numbers in it, what each was meant to do (a part swing,
// or the yards to its target), and nothing else.
function ballFor(body) {
  let w, o;
  try { w = JSON.parse(body).writes; o = JSON.parse(w[0].update.fields.text.stringValue); } catch (e) { return ''; }
  const only = (x, keys) => Object.keys(x).every((k) => keys.includes(k)), to = /\/documents\/people\/(\w+)\/file\/39$/.exec(w[0].update.name);
  const fine = to && w.length === 1 && only(w[0], ['update']) && only(w[0].update.fields, ['stamp', 'text']) && only(o, ['v', 'on', 'balls']) && o.balls.length <= BALLS.MOST
    && o.balls.every((b) => only(b, ['i', 'ago', 'r', 'who', 'name', 'part', 'aim']) && (!('part' in b) || b.part === true) && (!('aim' in b) || b.aim >= 10 && b.aim <= 400) && only(b.r, ['time', 'club'].concat(Object.keys(C.SANE))) && Object.keys(C.SANE).every((k) => b.r[k] == null || typeof b.r[k] === 'number'));
  return fine ? to[1] : '';
}

// ----- The pretend launch monitor -----
// In the page before its own scripts. window.__screen.show({...}) puts up a new shot, off() closes the app,
// cam({...}) moves the camera, no = 'NotAllowedError' refuses it. Six dark tiles, each with its name, a big
// number and its unit, as a range app shows them (this isn't a copy of any one); pick('7i') puts up the club that's picked
// there, in a badge at the top. list: another kind of app, with a
// ball a row, the newest on top, and the last one's numbers over what its own camera sees; show() adds a ball to it.
// ('more': three of those are ones the list hasn't got. 'foot': one held upright, size w by h, with four big numbers across the top,
// the list at its foot, a column for each of cols, and, once a ball's been hit, something over all of that for a while: flash 'all',
// every number that ball has (a paid plan's spin and club ones too, when it's got them), or 'replay', a picture of the shot with a few of them on it. stop(true) stops the picture dead, as a
// computer does when it rests the program that shows it: what's hit meanwhile comes up once it's going again.)
function screen({ tiles, share, step, full, list, size, cols = ['carry', 'club', 'speed', 'launch', 'start', 'total'], flash, flashFor = 2500 }) {
  if (!full) Element.prototype.requestFullscreen = undefined; // (an iPhone hasn't got it)
  const [W, H] = size || [1280, 800], c = document.createElement('canvas'), cam = document.createElement('canvas'), grain = document.createElement('canvas');
  const TILES = tiles || [['carry', 'CARRY', 'yds'], ['total', 'TOTAL', 'yds'], ['side', 'SIDE', 'yds'], ['speed', 'BALL SPEED', 'mph'], ['launch', 'LAUNCH ANGLE', ''], ['apex', 'HEIGHT', 'ft']];
  const at = { turn: 0.03, size: 1.18, ox: 200, oy: 70 }, s = window.__screen = { asked: [], stopped: 0, no: null, filled: 0 };
  let vals = {}, balls = [], up = true, n = 0, filming = 0, club = '', came = -1e9, dead = false;
  if (full) { const fill = Element.prototype.requestFullscreen; Element.prototype.requestFullscreen = function (o) { s.filled++; return fill.call(this, o); }; }
  [c.width, c.height, cam.width, cam.height, grain.width, grain.height] = [W, H, 1920, 1080, 480, 270];
  const draw = () => {
    const x = c.getContext('2d');
    if (dead) return;
    x.fillStyle = '#0f1216'; x.fillRect(0, 0, W, H);
    if (!up) { x.fillStyle = '#8b949e'; x.font = '600 40px "Liberation Sans", Arial'; x.fillText('Home', 80, 120); return; }
    if (list) { (list === 'foot' ? upright : listed)(x); return; }
    x.fillStyle = '#e9edf1'; x.font = '700 30px "Liberation Sans", Arial'; x.fillText('Practice', 34, 52);
    if (club) { x.fillStyle = '#2f8f5b'; x.beginPath(); x.arc(1222, 44, 30, 0, 7); x.fill(); x.fillStyle = '#ffffff'; x.font = '700 28px "Liberation Sans", Arial'; x.fillText(club, 1222 - x.measureText(club).width / 2, 54); }
    TILES.forEach(([id, name, unit], i) => {
      const tx = 30 + (i % 3) * 415, ty = 90 + Math.floor(i / 3) * 345;
      x.fillStyle = '#1c2128'; x.fillRect(tx, ty, 385, 315);
      x.fillStyle = '#aab3bc'; x.font = '600 25px "Liberation Sans", Arial, sans-serif'; x.fillText(name, tx + 24, ty + 50);
      x.fillStyle = '#ffffff'; x.font = '700 78px "Liberation Sans", Arial, sans-serif'; x.fillText(vals[id] || '-', tx + 24, ty + 178);
      x.fillStyle = '#aab3bc'; x.font = '500 27px "Liberation Sans", Arial, sans-serif'; x.fillText(unit, tx + 24, ty + 232);
    });
  };
  const put = (x, s, tx, ty, font, col) => { x.font = `${font} "Liberation Sans", Arial, sans-serif`; x.fillStyle = col; x.fillText(s, tx - x.measureText(s).width / 2, ty); };
  // what its camera sees: soft patches, some of them pale, that drift about (fast: a ball in the air, followed)
  const sees = (x, w, h, fast = 1) => {
    const t = fast * Date.now() / 1000;
    x.fillStyle = '#39463f'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const px = w / 2 * (1 + 0.96 * Math.sin(t * (0.11 + 0.03 * i) + i * 2.1)), py = h / 2 * (1 + 0.95 * Math.sin(t * (0.07 + 0.02 * i) + i)), r = 70 + 14 * i, v = i % 3 ? 40 + 13 * i : 165, d = x.createRadialGradient(px, py, r * 0.7, px, py, r);
      d.addColorStop(0, `rgba(${v},${v},${v - 8},1)`); d.addColorStop(1, `rgba(${v},${v},${v - 8},0)`);
      x.fillStyle = d; x.fillRect(px - r, py - r, 2 * r, 2 * r);
    }
  };
  const upright = (x) => {
    const NAMED = { carry: ['CARRY', '(yds)'], club: ['CLUB SPEED', '(mph)'], speed: ['BALL SPEED', '(mph)'], launch: ['LAUNCH', '(deg)'], start: ['DIRECTION', '(deg)'], total: ['TOTAL', '(yds)'], sidecarry: ['SIDE CARRY', '(yds)'], apex: ['APEX', '(ft)'], descent: ['DESCENT ANG.', '(deg)'],
      smash: ['SMASH FACTOR', ''], spin: ['SPIN RATE', '(rpm)'], axis: ['SPIN AXIS', '(deg)'], path: ['CLUB PATH', '(deg)'], attack: ['ATTACK ANGLE', '(deg)'] };
    const u = W / 900, big = cols.slice(0, 4), b = balls[0], foot = H - 260 * u, t = Date.now() - came, over = b && t < flashFor ? flash : '', of = (k) => b[k].replace('°', '');
    sees(x, W, foot);
    x.fillStyle = '#eef1f3'; x.fillRect(0, 0, W, 64 * u);
    if (club) { x.fillStyle = '#2f8f5b'; x.beginPath(); x.arc(W - 44 * u, 32 * u, 27 * u, 0, 7); x.fill(); put(x, club, W - 44 * u, 41 * u, `700 ${25 * u}px`, '#ffffff'); }
    x.fillStyle = 'rgba(44,50,48,.72)'; x.fillRect(0, 64 * u, W, 150 * u);
    big.forEach((id, i) => { const tx = (i + 0.5) * W / 4; put(x, NAMED[id][0], tx, 98 * u, `700 ${21 * u}px`, '#ffffff'); put(x, b ? of(id) : '-', tx, 180 * u, `700 ${64 * u}px`, '#ffffff'); });
    x.fillStyle = '#ffffff'; x.fillRect(0, foot, W, H - foot);
    cols.forEach((id, i) => {
      const tx = (i + 0.5) * W / cols.length;
      put(x, NAMED[id][0], tx, foot + 34 * u, `700 ${17 * u}px`, '#1d2429'); put(x, NAMED[id][1], tx, foot + 56 * u, `600 ${15 * u}px`, '#59646c');
      balls.slice(0, 2).forEach((q, k) => put(x, q[id].replace('°', ''), tx, foot + (116 + 84 * k) * u, `500 ${29 * u}px`, '#1d2429'));
    });
    if (over === 'all') {
      const all = Object.keys(NAMED).filter((id) => b[id] != null);
      x.fillStyle = '#14181d'; x.fillRect(0, 0, W, H);
      all.forEach((id, i) => { const tx = (i % 2 + 0.5) * W / 2, ty = (Math.floor(i / 2) + 0.35) * H / Math.ceil(all.length / 2); put(x, NAMED[id][0], tx, ty, `600 ${26 * u}px`, '#c9d1d9'); put(x, of(id), tx, ty + 92 * u, `700 ${84 * u}px`, '#ffffff'); });
    } else if (over === 'replay') {
      sees(x, W, H, 9);
      x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(0, H - 220 * u, W, 150 * u);
      big.forEach((id, i) => { const tx = (i + 0.5) * W / 4; put(x, NAMED[id][0], tx, H - 180 * u, `600 ${20 * u}px`, '#ffffff'); put(x, of(id), tx, H - 110 * u, `700 ${46 * u}px`, '#ffffff'); });
    }
  };
  const listed = (x) => {
    sees(x, 520, H);
    [['carry', 'CARRY']].concat(list === 'more' ? [['sidecarry', 'SIDE CARRY'], ['apex', 'APEX'], ['descent', 'DESCENT ANG.']] : [['speed', 'BALL SPEED'], ['launch', 'LAUNCH'], ['total', 'TOTAL']]).forEach(([id, name], i) => {
      const tx = 130 + (i % 2) * 260, ty = 150 + Math.floor(i / 2) * 380;
      put(x, name, tx, ty, '700 22px', '#ffffff'); put(x, balls[0] ? balls[0][id].replace('°', '') : '-', tx, ty + 108, '700 74px', '#ffffff');
    });
    x.fillStyle = '#eef1f3'; x.fillRect(520, 0, W - 520, H);
    [['carry', 'CARRY', '(yds)'], ['total', 'TOTAL', '(yds)'], ['speed', 'BALL SPEED', '(mph)'], ['launch', 'LAUNCH', '(deg)'], ['start', 'DIRECTION', '(deg)']].forEach(([id, name, unit], i) => {
      const tx = 605 + i * 148;
      put(x, name, tx, 58, '700 19px', '#1d2429'); put(x, unit, tx, 84, '600 16px', '#59646c');
      balls.slice(0, 10).forEach((b, k) => put(x, b[id].replace('°', ''), tx, 140 + k * 66, '500 27px', '#1d2429'));
    });
  };
  const film = () => {
    const x = cam.getContext('2d'), g = grain.getContext('2d'), d = g.createImageData(480, 270), k = at.size;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#5b5148'; x.fillRect(0, 0, 1920, 1080);
    x.setTransform(k * Math.cos(at.turn), k * Math.sin(at.turn), -k * Math.sin(at.turn), k * Math.cos(at.turn), at.ox + (n++ % 2) * 0.4, at.oy);
    x.filter = 'blur(0.8px)'; x.drawImage(c, 0, 0); x.filter = 'none';
    x.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 14; }
    g.putImageData(d, 0, 0);
    x.drawImage(grain, 0, 0, 1920, 1080);
  };
  s.show = (v) => { vals = Object.assign({}, v); if (v.carry) { balls.unshift(vals); came = Date.now(); } up = true; draw(); };
  s.off = () => { up = false; draw(); };
  s.stop = (on) => { dead = on; draw(); };
  s.pick = (c) => { club = c; draw(); };
  s.cam = (o) => Object.assign(at, o);
  s.show({});
  setInterval(draw, 100);
  const md = navigator.mediaDevices, count = (st) => { st.getTracks().forEach((t) => { const stop = t.stop.bind(t); t.stop = () => { s.stopped++; stop(); }; }); return st; };
  const give = (by, o, st) => { s.asked.push([by, o]); return s.no ? Promise.reject(new DOMException('no', s.no)) : Promise.resolve(count(st())); };
  md.getDisplayMedia = share ? (o) => give('screen', o, () => c.captureStream(10)) : undefined;
  md.getUserMedia = (o) => give('camera', o, () => { if (!filming) filming = setInterval(film, 100); film(); return cam.captureStream(10); });
  md.enumerateDevices = async () => [{ kind: 'videoinput' }, { kind: 'videoinput' }, { kind: 'audioinput' }];
  if (step) {
    // a clock the check winds itself, so a ball stays in the air for as long as it needs
    let now = 200000, id = 0; const q = new Map();
    performance.now = () => now;
    window.requestAnimationFrame = (f) => { q.set(++id, f); return id; };
    window.cancelAnimationFrame = (i) => q.delete(i);
    window.__step = (ms, k) => { for (; k > 0; k--) { now += ms; const r = [...q.values()]; q.clear(); r.forEach((f) => f(now)); } };
  }
}

// ----- A phone or a computer in front of it, on the Game tab -----
let many = 0;
async function open(browser, { w = 1280, h = 800, player = 'gus', last, first = {}, share = true, step = false, tiles = null, world = null, full = true, list = false, computer = '', size = null, cols, flash, flashFor } = {}) {
  const touch = w < 1000, ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: touch, hasTouch: touch, reducedMotion: step ? 'no-preference' : 'reduce' });
  const p = await ctx.newPage(), errors = [], sent = [], up = [], id = ++many;
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // nothing leaves this computer: the font is an empty sheet, and anything else is stopped and written down
  await ctx.route((u) => u.hostname !== 'localhost', (r) => { const q = r.request(); if (/fonts\.(googleapis|gstatic)\.com/.test(q.url())) return r.fulfill({ contentType: 'text/css', body: '' }); sent.push(q.method() + ' ' + q.url().slice(0, 120)); return r.abort(); });
  // (world: a pretend one to save in, or to play on several phones in; up is what it was sent)
  p.on('request', (q) => { if (!(world ? GOOGLE.test(q.url()) : asking(q) || ballFor(q.postData())) && (q.method() !== 'GET' || q.postData())) sent.push(q.method() + ' ' + q.url().slice(0, 120)); });
  await ours(ctx, world || hub({ share: 'change' }), { on: { sent: up } });
  await ctx.addInitScript(({ player, last, first }) => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    Object.keys(first).forEach((k) => localStorage.setItem('golfTracker.v3.' + k, JSON.stringify(first[k])));
    localStorage.setItem(`golfTracker.v3.u-${player}.game`, JSON.stringify({ last }));
  }, { player, first, last: Object.assign({ course: 'harding-park', tee: 'white', holes: 'one', one: 1, mode: 'live', v: 2 }, last) });
  if (computer) await ctx.addInitScript((c) => Object.defineProperty(navigator, 'platform', { get: () => c }), computer);
  await ctx.addInitScript(screen, { tiles, share, step, full, list, size, cols, flash, flashFor });
  // (what its screen has of which way a ball went: the way it started, and with the rest of them, where it landed, how high and how steeply)
  const all = list === 'more' || flash === 'all', way0 = all || (list && !(cols && cols.indexOf('start') < 0));
  await ctx.addInitScript(() => { window.__said = []; if (window.speechSynthesis) Object.defineProperty(window.speechSynthesis, 'speak', { value: (u) => window.__said.push(u.text), configurable: true }); });
  await p.goto(`${BASE}?player=${player}#game`);
  await p.waitForSelector('[data-action="gm-start"]');
  const mine = 'u-' + player, me = {
    p, id, up,
    has: async (q) => !!(await p.$(q)),
    text: (q) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, q),
    click: (q) => p.evaluate((s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, q),
    act: (a, more = '') => me.click(`[data-action="${a}"]${more}`),
    kept: (k) => p.evaluate((x) => JSON.parse(localStorage.getItem('golfTracker.v3.' + x)), k),
    screen: (f, v) => p.evaluate(([k, x]) => { if (k === 'no') window.__screen.no = x; else window.__screen[k](x); }, [f, v]),
    seen: (k) => p.evaluate((x) => window.__screen[x], k),
    // (a pretend clock is wound a little each time it looks)
    until: async (fn, ms = 9000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 60))) { if (step) await me.run(1, 60); if (await fn()) return Date.now() - t0 || 1; } return 0; },
    run: (k, ms = 50) => p.evaluate(([n, x]) => window.__step(x, n), [k, ms]),
    skip: () => me.click('.gm-skip:not([hidden])'),
    big: () => me.has('.card.game.sim'),
    foot: () => me.text('.sm-foot'),
    word: () => me.text('#smSay'),
    card: () => me.text('#gmLv'),
    said: async (n = 1) => (await p.evaluate(() => window.__said)).slice(-n).join(' | '),
    round: async () => ((await me.kept(mine + '.game')) || {}).round,
    match: async () => ((await me.kept('together')) || {}).match,
    log: async (who = mine) => ((await me.kept(who + '.live')) || { shots: [] }).shots,
    left: async () => +(/(\d+) yds? to the pin/.exec(await me.text('.gm-status')) || [])[1] || 40,
    snap: async (name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `live-${name}.png`) }); },
    begin: async () => { await me.act('gm-start'); await p.waitForSelector('#game', { timeout: 30000 }); await p.waitForTimeout(100); await me.skip(); if (step) await me.run(2); },
    watch: (by) => me.act('lv-start', `[data-by="${by}"]`),
    // A ball: its carry, and numbers that go with it (the speed it takes to fly that far at that launch, and
    // how high that goes). Each is a little different from the last, because the same numbers again would be
    // the same shot still up there.
    ball: (carry, side = 'R') => {
      const k = me.k = (me.k || 0) + 1, c = carry + 0.1 * (k % 9), up = 34 - c / 12, a = up * Math.PI / 180, start = `${1 + k % 5}.${(3 * k) % 10}`;
      return { carry: c.toFixed(1), club: (62 + c / 9).toFixed(1), total: (c + 5 + 0.1 * (k % 7)).toFixed(1), side: `${1 + k % 4}.${k % 10} ${side}`, start: start + side, speed: Math.sqrt(c / (0.018 * Math.sin(2 * a))).toFixed(1), launch: up.toFixed(1) + '°', apex: (1.1 * c * Math.tan(a) + 1).toFixed(1),
        sidecarry: (c * Math.tan(start * Math.PI / 180) + 2.4).toFixed(1) + side, descent: (up + 19 + 0.3 * (k % 5)).toFixed(1) };
    },
    // Hits one, and waits until it's been read (a second or two; longer when this computer's busy). What it's
    // down as, or null. more: numbers of its own, over those.
    hit: async (carry, who, ms = 20000, side = 'R', more = {}) => {
      const n = (await me.log(who)).length, b = Object.assign(me.ball(carry, side), more), way = parseFloat(b.start) * (side === 'L' ? -1 : 1);
      await me.screen('show', b);
      if (!(await me.until(async () => (await me.log(who)).length > n, ms))) return null;
      const l = (await me.log(who)).pop(), is = (k, v) => Math.abs(l.r[k] - v) < 0.06, over = 3 * parseFloat(b.sidecarry) * (side === 'L' ? -1 : 1);
      ok(is('carry_yds', b.carry) && is('ball_speed_mph', b.speed) && (list ? (way0 ? is('launch_dir_deg', way) : !l.r.launch_dir_deg) && (all ? is('offline_ft', over) && is('apex_ft', b.apex) && is('landing_deg', b.descent) : l.r.offline_ft === null) : is('offline_ft', parseFloat(b.side) * 3)), 'the ball is down with the numbers on the screen', { b, r: l.r });
      return Object.assign(l, { b });
    },
    down: async () => { if (step) { await me.skip(); await me.until(async () => !(await me.has('.card.game.air, .card.game.rolling')), 20000); await me.run(3); } else await p.waitForTimeout(350); },
    // Plays until the ball's on the green: each ball the length that's left, a little short.
    toGreen: async (who) => { for (let k = 0; k < 7 && !/putt|Next|See/.test(await me.foot()); k++) { if (!(await me.hit(Math.max(6, Math.min(230, (await me.left()) - 6)), who))) return false; await me.down(); } return true; },
    itself: () => p.evaluate(() => ({ body: document.body.className, inert: Array.from(document.querySelectorAll('[inert]'), (x) => x.id || x.className), sim: document.querySelectorAll('.sim').length })),
    done: async () => { ok(!errors.length, 'no errors on the page', errors); ok(!sent.length, 'nothing was sent anywhere, but each ball to his account', sent); await ctx.close(); }
  };
  return me;
}
// The day's session off the launch monitor, in somebody's account; trouble: why the data check wouldn't pass it.
const onPage = (h, id) => h.file(id).sessions.filter((s) => s.device === 'Rapsodo MLM2PRO').pop() || { shots: [] }, trouble = (s) => require('../js/core.js').fileTrouble(s);
// Whether it has every one of these balls, in the order they were hit, each with its own numbers.
const holds = (s, list) => s.shots.length === list.length && s.shots.every((x, i) => x.carry_yds === list[i].r.carry_yds && x.club === list[i].r.club && x.id === `${s.id}-${String(i + 1).padStart(3, '0')}`);
// Somebody Nate plays with online.
const RAY = { name: 'Ray Park', email: 'ray@example.com', password: 'fairway-nine', uid: 'ray' };
// Picks these (by their pages' ids) to share this screen with whoever's signed in.
async function pickHere(g, ids) {
  await g.p.waitForFunction((l) => l.every((v) => { const b = document.querySelector(`#tgBox [data-action="tg-who"][data-v="${v}"]`); return b && !b.disabled; }), ids);
  for (const v of ids) await g.act('tg-who', `[data-v="${v}"]`);
}
// The same, with him at home too, and the game made, for real balls.
async function pickOnline(g, him, ids) {
  await pickHere(g, ids.concat(him.id));
  await g.act('tg-how', '[data-v="own"]');
  await g.act('tg-start');
  await g.p.waitForSelector('.og-ready');
  await g.act('og-mode', '[data-v="live"]');
}
// Whose turn it is, by the name on the picture.
const NAMES = { 'u-gus': 'Gus', 'u-nate': 'Nate', 'u-leo': 'Leo' };
const whose = async (g) => { const n = (await g.text('.gm-status')).split(' ·')[0]; return Object.keys(NAMES).find((k) => NAMES[k] === n) || n; };
// Who has the farthest to go in a game together, of those still playing the hole: on the tee, everybody has all of it.
const furthest = (m) => m.players.map((p) => { const c = p.round.cards[m.hole], s = c.shots[c.shots.length - 1]; return { id: p.id, done: c.done, far: s ? s.left : 1e9 }; }).filter((x) => !x.done).reduce((a, b) => (b.far > a.far ? b : a), { id: '', far: -1 });
// Plays on, a shot each, until it says `end`: whoever's up hits what's left, a little short. Who hit, in order, and
// whoever's turn it was when somebody else had farther to go (past the tee, there should be nobody).
async function playOn(g, end) {
  const order = []; order.nearer = [];
  for (let k = 0; k < 24; k++) {
    await g.until(async () => { const s = await g.foot(); if (/up next|goes again|Next: /.test(s)) { await g.act('sm-go'); await g.run(2); await g.skip(); } return /hit your/i.test(s) || end.test(s); }, 24000);
    if (end.test(await g.foot())) return order;
    order.push(await whose(g));
    const m = await g.match(), far = m && furthest(m);
    if (far && far.far < 1e9 && far.id !== order[k]) order.nearer.push([order[k], far]);
    if (!(await g.hit(Math.max(6, Math.min(230, (await g.left()) - 6)), order[k]))) return order;
    await g.down();
  }
  return order;
}
const free = (x) => !/sm-on/.test(x.body) && !x.inert.length && !x.sim;
// What's on the screen, at each of four sizes: a small phone, one on its side, a computer and a phone.
async function sizes(g, name) {
  const was = g.p.viewportSize();
  for (const [w, h] of [[320, 640], [844, 390], [1280, 800], [390, 844]]) {
    await g.p.setViewportSize({ width: w, height: h });
    await g.p.waitForTimeout(260);
    const look = () => g.p.evaluate(() => {
      const b = document.querySelector('#lvMark:not([hidden])') || document.querySelector('.card.game.sim'), f = b.getBoundingClientRect(), hits = [];
      const q = (s) => { const e = b.querySelector(s); if (!e || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, s }; };
      const l = ['.gm-status', '.gm-msg', '.sm-top', '.gm-look', '.sm-foot', '.gm-src'].map(q).filter(Boolean);
      l.forEach((x, i) => l.slice(i + 1).forEach((y) => { if (Math.min(x.r, y.r) - Math.max(x.l, y.l) > 1 && Math.min(x.b, y.b) - Math.max(x.t, y.t) > 1) hits.push(x.s + ' over ' + y.s); }));
      // (a number may reach into the gap before the next one, not over it)
      const wide = Array.from(b.querySelectorAll('.sm-nums dd'), (e) => e.scrollWidth - e.clientWidth).filter((x) => x > 11);
      return { full: f.left <= 0 && f.top <= 0 && f.right >= innerWidth && f.bottom >= innerHeight, hits, wide, cut: l.filter((x) => x.b > innerHeight + 1 || x.t < 0).map((x) => x.s) };
    });
    // (the page lays itself out again a moment after its window changes, and later than that on a busy computer)
    let parts = await look();
    for (let i = 0; i < 30 && (!parts.full || parts.hits.length || parts.wide.length || parts.cut.length); i++) { await g.p.waitForTimeout(100); parts = await look(); }
    const a = await g.p.evaluate(audit, w), here = (l) => l.filter((x) => !/^(nav|header|main|aside)/.test(x[0]));
    ok(a.scroll <= 1 && !here(a.small).length && !here(a.taps).length && !here(a.contrast).length && parts.full && !parts.hits.length && !parts.wide.length && !parts.cut.length, `${name} at ${w}×${h}: everything fits, is big enough to read and tap, and stands out`, { scroll: a.scroll, small: here(a.small), taps: here(a.taps), contrast: here(a.contrast), parts });
    await g.snap(`${name.replace(/\W+/g, '-')}-${w}`);
  }
  await g.p.setViewportSize(was);
  await g.p.waitForTimeout(200);
}

// ----- What happens -----
const CHECKS = {
  'a shared window, hands free': async (browser) => {
    const g = await open(browser, { step: true, last: { holes: 'front' } });
    await g.begin();
    ok(/Share the launch monitor’s window.*Watch the screen with this computer’s camera/.test(await g.card()), 'a computer offers sharing the window first, then its camera', await g.card());
    await g.watch('screen');
    ok(await g.until(g.big, 15000), 'the hole fills the screen by itself, before there’s a shot on it');
    ok(/hit your/i.test(await g.foot()), 'and it asks for his club', await g.foot());
    ok(await g.p.evaluate(() => [...document.querySelectorAll('nav.tabs')].every((e) => e.closest('[inert]'))), 'nothing behind it can be reached');
    const one = await g.hit(178.4); await g.down();
    let r = await g.round();
    ok(r.cards[0].shots.length === 1 && one && (await g.text('.gm-msg')).indexOf(`${Math.round(one.r.carry_yds)} carry, ${Math.round(one.r.total_yds)} total`) > 0 && /Take it back/.test(await g.foot()), 'a ball plays, with its own numbers, and can be taken back', await g.text('.gm-msg'));
    await g.act('sm-back'); await g.run(2);
    r = await g.round();
    ok(!r.cards[0].shots.length && !r.cards[0].strokes && r.ball.lie === 'tee' && (await g.log())[0].back, 'taken back, he’s on the tee again and the ball stays in his shots, marked');
    // one hit while the last is in the air
    await g.hit(201.4);
    await g.screen('show', g.ball(139.4));
    ok(await g.until(async () => /Next shot read/.test(await g.text('#smHint')) || (await g.round()).cards[0].shots.length === 2, 12000), 'a ball hit while one’s in the air waits');
    await g.skip();
    ok(await g.until(async () => (await g.round()).cards[0].shots.length === 2, 12000), 'and plays once it’s down');
    await g.down();
    ok(await g.toGreen() && /putt/.test(await g.foot()), 'on the green it says how many putts it counts', await g.foot());
    ok(await g.until(async () => (await g.round()).cards[0].done, 20000) && await g.until(async () => /Next: Hole 2/.test(await g.foot())), 'counts them, and says what’s next', await g.foot());
    await g.act('sm-stay'); await g.p.waitForTimeout(200);
    ok(!(await g.has('.sm-wait')) && !(await g.has('[data-action="sm-stay"]')), 'Wait keeps it there');
    const first = async (i) => { const x = await g.round(); return x.idx === i && x.cards[i].shots.length === 1; };
    await g.screen('show', g.ball(188.4));
    ok(await g.until(() => first(1), 12000), 'until the next ball, which is the next hole’s first');
    await g.down(); await g.toGreen();
    await g.screen('show', g.ball(92.2));
    ok(await g.until(() => first(2), 12000), 'a ball hit before his putts are counted is the next hole’s first too');
    r = await g.round();
    ok(r.cards[1].done && r.cards[1].shots.some((x) => x.kind === 'putt') && (await g.log()).every((x) => x.played || x.back), 'with the putts on the card, and every ball played');
    // the keys, on a computer
    await g.down();
    const club = () => g.p.evaluate(() => document.querySelector('.sm-club select').value), c0 = await club(), up = c0 === 'Driver' ? 'ArrowDown' : 'ArrowUp';
    await g.p.keyboard.press(up); const c1 = await club(); await g.p.keyboard.press(up === 'ArrowUp' ? 'ArrowDown' : 'ArrowUp');
    ok(c1 !== c0 && (await club()) === c0, 'the ↑ and ↓ keys change the club', [c0, c1]);
    await g.click('.sm-pill');
    ok(/Scorecard/.test(await g.text('#smPanel')) && !(await g.has('#smPanel[hidden]')), 'the little picture opens what it’s reading, and the card');
    await g.p.keyboard.press('Escape');
    ok((await g.has('#smPanel[hidden]')) && (await g.big()), 'Esc closes that first');
    await g.p.keyboard.press('Escape');
    ok(free(await g.itself()) && /Ready/.test(await g.card()) && /Big screen/.test(await g.card()) && /They go in your sessions when the round’s over\./.test(await g.card()), 'then the big screen, and it’s still reading on the page', await g.card());
    await g.act('lv-stop');
    ok((await g.seen('stopped')) >= 1 && /Hit real balls/.test(await g.card()), 'Stop lets the window go');
    await g.done();
  },

  'a phone’s camera': async (browser) => {
    const g = await open(browser, { w: 844, h: 390, share: false, last: { holes: 'front' } });
    await g.begin();
    ok(/Watch the screen with the camera/.test(await g.card()) && !/Share the launch/.test(await g.card()), 'a phone offers its camera, not a window');
    for (const [why, says] of [['NotAllowedError', /blocked/], ['NotReadableError', /Something else is using/], ['NotFoundError', /no camera/]]) {
      await g.screen('no', why); await g.watch('camera');
      ok(await g.until(async () => says.test(await g.text('.gm-lv-note')), 4000) && (await g.has('[data-action="lv-start"]')), `${why}: it says why, and he can try again`, await g.card());
    }
    await g.screen('no', null);
    await g.screen('show', g.ball(152));
    await g.watch('camera');
    ok(await g.until(g.big, 15000), 'the hole fills the phone by itself');
    const asked = (await g.seen('asked')).pop();
    ok(asked[1].audio === false && asked[1].video.facingMode.ideal === 'environment', 'the back camera, and no sound', asked);
    ok(await g.until(async () => /already on the screen/.test(await g.foot())) && !(await g.round()).cards[0].shots.length, 'the shot that was already up doesn’t play', await g.foot());
    await g.act('lv-first');
    ok(await g.until(async () => (await g.round()).cards[0].shots.length === 1, 3000), 'unless he asks for it');
    await g.p.waitForTimeout(400);
    ok(await g.hit(148), 'the next one does');
    // knocked: still reading; moved right back: found again (it looks over the whole picture for them, which
    // took over 9 seconds here once, with other checks running too)
    await g.screen('cam', { ox: 236, oy: 84, turn: 0.022 }); await g.p.waitForTimeout(3000);
    ok((await g.word()) === 'Ready' && await g.hit(88), 'knocked a little, it reads on', await g.word());
    await g.p.waitForTimeout(300);
    await g.screen('cam', { size: 0.9, ox: 420, oy: 180, turn: -0.03 });
    await g.until(async () => /Can’t see|Looking/.test(await g.word()));
    ok(await g.until(async () => (await g.word()) === 'Ready', 25000) && await g.hit(60), 'moved right back, it finds the numbers again', await g.word());
    // the app closed, and opened again with a new shot
    await g.screen('off');
    ok(await g.until(async () => /Can’t see/.test(await g.word())) && await g.until(async () => !(await g.has('#smPanel[hidden]'))), 'the app closed: it says so, and shows its picture to point it by');
    await g.snap('camera-lost');
    ok(await g.hit(45) && (await g.has('#smPanel[hidden]')), 'back with a new shot on it, that plays and the picture goes away');
    // (from a tee, in case that hole's over)
    await g.until(async () => { await g.act('sm-go'); return /hit your/i.test(await g.foot()); }, 20000);
    // out of sight, the camera's let go; a ball hit meanwhile counts as played
    const n = (await g.log()).length, hide = (v) => g.p.evaluate((x) => { Object.defineProperty(document, 'hidden', { value: x, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await hide(true); await g.p.waitForTimeout(300);
    ok((await g.seen('stopped')) >= 1 && (await g.word()) === 'Resting', 'out of sight, the camera’s let go', await g.word());
    await g.screen('show', g.ball(99)); await hide(false);
    ok(await g.until(async () => /Ready|Reading/.test(await g.word()), 25000), 'back, it reads again', await g.word());
    ok(await g.until(async () => /^99.*already on the screen.*Play that one/.test(await g.foot())) && (await g.log()).length === n, 'a ball hit meanwhile isn’t played unless he asks', [(await g.log()).length - n, await g.foot()]);
    ok(await g.hit(39), 'and the next one is');
    await g.done();
  },

  'alone on a phone, then saved in his account': async (browser) => {
    const h = hub(), g = await open(browser, { w: 390, h: 844, share: false, last: { holes: 'back' }, world: h });
    await g.begin();
    await g.watch('camera');
    ok(await g.until(g.big, 15000) && await g.toGreen(), 'plays to the green');
    ok(await g.until(async () => (await g.round()).cards[0].done, 15000) && await g.until(() => g.has('.sm-done')), 'the putts are counted and the score’s up');
    const t = await g.until(async () => (await g.round()).idx === 1, 12000);
    ok(t > 5500 && t < 10500 && (await g.big()), 'it goes on to the next hole by itself after 8 seconds', t);
    await g.act('sm-close');
    ok(free(await g.itself()) && /Ready/.test(await g.card()), 'closed, it’s still reading on the page', await g.itself());
    // paused, and off the tab
    await g.act('lv-pause');
    const n = (await g.log()).length;
    await g.screen('show', g.ball(130)); await g.p.waitForTimeout(2200);
    ok((await g.log()).length === n, 'paused, nothing plays');
    await g.act('lv-pause'); await g.p.waitForTimeout(2600);
    ok((await g.log()).length === n, 'and going on again, the one hit meanwhile isn’t played', await g.card());
    // (gone on again just as its numbers came up, and while they were being read)
    for (const [ms, carry] of [[300, 126], [950, 122]]) {
      await g.act('lv-pause'); await g.screen('show', g.ball(carry)); await g.p.waitForTimeout(ms); await g.act('lv-pause');
      ok(await g.until(async () => new RegExp(`\\b${carry}\\b`).test(await g.card()), 9000) && (await g.log()).length === n, `nor when he goes on again ${ms / 1000} s after it came up`, [(await g.log()).length - n, await g.card()]);
    }
    await g.click('nav.tabs [data-tab="stats"]'); await g.p.waitForTimeout(200);
    await g.screen('show', g.ball(133)); await g.p.waitForTimeout(1500);
    await g.click('nav.tabs [data-tab="game"]'); await g.p.waitForTimeout(2600);
    ok((await g.log()).length === n && !(await g.round()).cards[1].shots.length, 'a ball hit while he’s on another tab isn’t either', (await g.log()).length - n);
    ok(await g.hit(60), 'the next one here is');
    await g.p.waitForTimeout(500);
    await g.act('lv-stop');
    // (he's been to his stats since the others were hit, so those are in his sessions already)
    const read = await g.log();
    ok(read.length > 3 && read.filter((x) => !x.in).length === 1 && /1 ball read\. It goes in your sessions when the round’s over\./.test(await g.card()), 'stopped, the card says what becomes of the last one', [read.map((x) => x.in), await g.card()]);
    await g.snap('round-stopped');
    await g.click('nav.tabs [data-tab="home"]');
    ok((await g.log()).every((x) => x.in) && /1 ball from the launch monitor is in your sessions now/.test(await g.text('#toast')) && !/to look over/.test(await g.text('#view-home')), 'and off the Game tab that’s in too, with nothing to tap', [await g.text('#toast'), (await g.log()).map((x) => x.in)]);
    ok(await until(() => holds(onPage(h, 'gus'), read), 9000), 'they’re all in his account, in the order he hit them', [read.length, onPage(h, 'gus')]);
    let s = onPage(h, 'gus');
    ok(s.id === `${s.date}-rapsodo` && h.puts.every((x) => x.id === 'gus') && s.shots.every((x) => x.curve_ft === null && x.spin_rpm === undefined) && !trouble(s), 'as that day’s session, with what wasn’t on the screen left blank', [s.shots[0], h.puts, trouble(s)]);
    // one put right on the session's page, and one that wasn't his taken out
    g.p.on('dialog', (d) => d.accept());
    await g.click('nav.tabs [data-tab="stats"]'); await g.click('#subTabs [data-tab="sessions"]');
    ok(!(await g.has('#lvSave')), 'on Sessions there’s nothing to look over');
    await g.act('open-session', `[data-id="${s.id}"]`);
    await g.act('shot-fix', `[data-id="${s.shots[0].id}"]`);
    await g.p.selectOption('#fixWas', 'half'); await g.p.selectOption('#fixClub', '8i');
    ok((await g.p.evaluate(() => document.querySelector('#fixWas').value + document.querySelector('#fixClub').value)) === 'half8i' && /8 iron/.test(await g.text('#shotCard')), 'one’s put right on the session’s page', await g.text('#shotFix'));
    const x = await g.p.evaluate(audit, 390);
    ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, 'which fits the phone, and is easy to read and tap', x);
    await g.snap('shot-fix');
    await g.act('shot-fix', '[aria-expanded="true"]');
    await g.act('shot-fix', `[data-id="${s.shots[1].id}"]`); await g.click('#shotFix [data-action="delete-shot"]');
    ok(await until(() => { s = onPage(h, 'gus'); return s.shots.length === read.length - 1 && s.shots[0].partial === true && s.shots[0].club === '8i' && s.shots[0].carry_yds === read[0].r.carry_yds && s.shots[1].carry_yds === read[2].r.carry_yds; }, 9000) && !trouble(s), 'and another taken out, and his account has both', [s.shots.slice(0, 3), trouble(s)]);
    ok((await g.log()).filter((q) => q.out).length === 1 && (await g.log())[0].r.club === '8i' && (await g.log())[0].part === true, 'and so has Practice’s list of today’s', (await g.log()).slice(0, 2));
    await g.done();
  },

  // an app that lists the balls, and says which way each one started but not where it finished
  'a list of balls, on a shared window': async (browser) => {
    const g = await open(browser, { list: true, last: { holes: 'front' } });
    await g.begin();
    await g.screen('show', g.ball(118, 'L')); await g.screen('show', g.ball(143));
    await g.watch('screen');
    ok(await g.until(g.big, 15000) && await g.until(async () => /^143.* already on the screen.*Play that one/.test(await g.foot()), 9000) && !(await g.log()).length, 'two on it already: neither plays, and it knows which was the last', await g.foot());
    for (const [yds, side] of [[172, 'L'], [96, 'R'], [58, 'L']]) {
      ok(await g.hit(yds, 'u-gus', 20000, side), `one that starts ${side === 'L' ? 'left' : 'right'} plays`); await g.down();
      if (yds !== 172) continue;
      const m = await g.p.evaluate(() => { const e = document.querySelector('#toast'), r = e.getBoundingClientRect(); return [e.classList.contains('show') && e.textContent, Math.round(r.bottom), Math.round(document.querySelector('.sm-foot').getBoundingClientRect().top), Math.round(r.left + r.width / 2), innerWidth / 2]; });
      ok(/^For truer shots, have side carry, apex and descent angle/.test(m[0]) && m[1] < m[2] && Math.abs(m[3] - m[4]) < 2, 'with that one down it says what else to have on the screen, over his numbers and not on them', m);
      await g.snap('list-tip');
    }
    ok((await g.log()).length === 3 && (await g.log()).every((x) => x.r.curve_ft === null && x.r.total_yds > x.r.carry_yds), 'three balls, each played once, with nothing down that wasn’t on the screen', (await g.log()).map((x) => x.r));
    await g.snap('list');
    await g.act('sm-close');
    ok(/started 1\.5° left/.test(await g.card()), 'and the page says which way the last one started', await g.card());
    ok(/have side carry, apex and descent angle on the screen too, if the app can show them\. For now each ball plays straight, the way it started\./.test(await g.card()) && ((await g.kept('live')) || {}).told === 'sidecarry apex descent', 'and what it could do with seeing, as it said once', [await g.card(), await g.kept('live')]);
    await g.done();
  },
  // the three that count most are only on the big ones, the list hasn't got them, and they come up with the ball
  'a list of balls, with other numbers on the big tiles': async (browser) => {
    const g = await open(browser, { list: 'more', last: { holes: 'front' } });
    await g.begin();
    await g.watch('screen');
    ok(await g.until(g.big, 20000) && /hit your/i.test(await g.foot()), 'it’s found with nothing on it yet', await g.foot());
    let last;
    for (const [yds, side] of [[171, 'R'], [119, 'L'], [64, 'R'], [41, 'L']]) { last = await g.hit(yds, 'u-gus', 25000, side); ok(last, `one that lands ${side === 'L' ? 'left' : 'right'} plays`); await g.down(); }
    ok((await g.log()).length === 4, 'each once', (await g.log()).length);
    await g.snap('list-more');
    await g.act('sm-close');
    await g.click('.gm-lv-seen summary');
    ok(last && (await g.card()).includes(`${last.b.carry} carry · ${last.b.total} total · ${last.b.sidecarry.slice(0, -1)} yds left`) && /That’s everything the hole needs\./.test(await g.card()) && !/For truer shots/.test(await g.card()) && !((await g.kept('live')) || {}).told, 'the page says how far left the last one landed, and that it can see all it needs', await g.card());
    await g.done();
  },
  // every number, big, over the lot for a while after each ball, and the list at its foot behind them: what isn't read in time is read off
  // the list, and what the list hasn't got goes with it. And it says it's seen one before he can hit another
  'numbers that come up over the list': async (browser) => {
    const g = await open(browser, { list: 'foot', size: [900, 1290], flash: 'all', last: { holes: 'front' } }), got = () => g.text('#lvGot:not([hidden])');
    await g.begin();
    await g.screen('show', g.ball(140));
    await g.p.waitForTimeout(2600);
    await g.watch('screen');
    ok(await g.until(g.big, 15000) && await g.until(async () => /already on the screen/.test(await g.foot()), 9000) && !(await g.log()).length && !(await got()), 'the one that was there before doesn’t play', [await g.foot(), await got()]);
    ok((await g.seen('filled')) === 0, 'and the page doesn’t fill the whole screen by itself, which would hide the window it’s reading', await g.seen('filled'));
    for (const [yds, side] of [[176, 'L'], [93, 'R'], [61, 'L']]) {
      const n = (await g.log()).length, b = g.ball(yds, side), t0 = Date.now();
      await g.screen('show', b);
      const said = await g.until(got, 4000), then = (await g.log()).length;
      ok(said && Date.now() - t0 < 2500 && then === n && /^Got it, reading your shot… ?Don’t hit another one yet\.$/.test(await got()), 'it says it’s seen it before it’s been read', [said, then - n, await got()]);
      if (yds === 176) await g.snap('got');
      ok(await g.until(async () => (await g.log()).length > n, 20000), `and plays it, ${side === 'L' ? 'left' : 'right'}`);
      const l = (await g.log()).pop(), way = side === 'L' ? -1 : 1;
      ok(Math.abs(l.r.carry_yds - b.carry) < 0.06 && Math.abs(l.r.offline_ft - 3 * way * parseFloat(b.sidecarry)) < 0.06 && Math.abs(l.r.apex_ft - b.apex) < 0.06 && Math.abs(l.r.landing_deg - b.descent) < 0.06, 'with what the list hasn’t got, off what came up', { b, r: l.r });
      ok(await g.until(async () => !(await got()), 3000), 'and it’s gone once it has', await got());
      // (till what came up has been gone a while: nobody hits two in three seconds)
      for (let seen = ''; Date.now() - t0 < 4200; await g.p.waitForTimeout(150)) { seen = seen || await got(); if (Date.now() - t0 > 4000) ok(!seen, 'and doesn’t come back for the same ball', seen); }
      await g.down();
    }
    ok((await g.log()).length === 3, 'each once', (await g.log()).map((x) => x.r.carry_yds));
    // one after another, before the last one's numbers have gone
    await g.screen('show', g.ball(52)); await g.p.waitForTimeout(1800); await g.screen('show', g.ball(47));
    ok(await g.until(async () => (await g.log()).length === 5, 20000), 'two in a row: both are down', (await g.log()).map((x) => x.r.carry_yds));
    await g.done();
  },
  // a phone in place of the iPad, its screen tall and narrow, with a picture of each shot over the lot for three seconds; then the picture of it stops dead, and starts again
  'a phone’s screen, and a picture that stops': async (browser) => {
    const g = await open(browser, { list: 'foot', size: [640, 1386], cols: ['carry', 'club', 'speed', 'launch'], flash: 'replay', flashFor: 3000, computer: 'MacIntel', last: { holes: 'front' } }), got = () => g.text('#lvGot:not([hidden])');
    await g.begin();
    await g.watch('screen');
    ok(await g.until(g.big, 20000) && /hit your/i.test(await g.foot()), 'a phone’s screen is found with nothing on it yet', await g.foot());
    for (const yds of [158, 84]) { ok(await g.hit(yds, 'u-gus', 25000), 'a ball plays'); await g.down(); }
    ok((await g.log()).length === 2, 'each once, the second hit before the list had shown the first', (await g.log()).length);
    await g.p.waitForTimeout(12000);   // (one that's moved for a quarter of a minute is one that always does)
    ok(!(await got()) && (await g.word()) === 'Ready' && (await g.log()).length === 2, 'with nothing more to say about them', [await got(), await g.word()]);
    await g.screen('stop', true);
    ok(await g.until(async () => /^The picture has stopped ?Click the QuickTime window to wake it, and leave a strip of it showing\. If that doesn’t do it, pick the iPad again/.test(await got()), 14000) && (await g.word()) === 'Stopped' && /The picture has stopped/.test(await g.foot()), 'its picture stops: it says so, and what to do', [await got(), await g.word(), await g.foot()]);
    await g.snap('stopped');
    await g.screen('show', g.ball(41));
    await g.p.waitForTimeout(1500);
    ok((await g.log()).length === 2, 'nothing plays while it can’t be seen');
    await g.screen('stop', false);
    ok(await g.until(async () => (await g.log()).length === 3, 20000) && await g.until(async () => /^(Ready|Reading)$/.test(await g.word()) && !(await got())), 'going again, the ball he hit meanwhile is there and plays', [(await g.log()).length, await g.word(), await got()]);
    await g.done();
  },
  'a list of balls, through a camera': async (browser) => {
    const g = await open(browser, { list: true, w: 390, h: 844, share: false, last: { holes: 'back' } });
    await g.begin();
    await g.watch('camera');
    ok(await g.until(g.big, 20000) && /hit your/i.test(await g.foot()), 'it’s found with nothing on it yet', await g.foot());
    for (const [yds, side] of [[166, 'R'], [101, 'L']]) { ok(await g.hit(yds, 'u-gus', 25000, side), `one that starts ${side === 'L' ? 'left' : 'right'} plays`); await g.down(); }
    ok((await g.log()).length === 2, 'each once', (await g.log()).length);
    await g.done();
  },

  // into the net, or at the range, with no hole to play: each ball's numbers, and off to his account for the swing that hit it
  'practice, with no hole': async (browser) => {
    const h = hub(), g = await open(browser, { world: h }), acc = (await person(h, 'gus')).acc, told = async () => { const x = await acc.balls(); return x && BALLS.read(x.text, x.age); };
    await g.screen('pick', '7i');
    await g.click('nav.tabs [data-tab="tips"]');
    ok(/^With a launch monitor ?Each ball’s numbers, big$/.test(await g.text('[data-action="np-open"]')), 'Practice has a row for it', await g.text('[data-action="np-open"]'));
    await g.act('np-open');
    ok(/Read each ball off your launch monitor.*Share the launch monitor’s window.*Pick your club there as you go: this goes by it\./.test(await g.card()) && !/on this hole|plays/.test(await g.card()) && !(await told()), 'it offers to read the screen, with how to set that up and nothing about a hole', await g.card());
    await g.watch('screen');
    ok(await g.until(async () => /^Hit one with your 7 iron\./.test(await g.text('.np-ball')), 20000), 'found, it waits for a ball with the club that’s picked in the app', [await g.text('.np-ball'), await g.card()]);
    ok(!/Not on its screen/.test(await g.card()), 'with nothing said about what isn’t on its screen until he’s hit one', await g.card());
    ok(await g.until(async () => { const t = await told(); return t && t.on && !t.balls.length; }), 'and his account says it’s being read', await told());
    const a = await g.hit(131);
    ok(a && a.net === 1 && a.r.club === '7i' && new RegExp(`7 iron ?Ball 1 today ?131 ?yds carry ?Long ?Aim: 105–117 yds ?${Math.round(parseFloat(a.b.side))} ?yds right ?On line ?Aim: within 10 yds.*Ball speed ?${parseFloat(a.b.speed)} mph ?Pure ?Aim: \\d+\\+ mph`).test(await g.text('.np-ball')), 'a ball’s numbers come up, with how many he’s hit, and how each of them was', [a, await g.text('.np-ball')]);
    ok(/Not on its screen: descent angle, launch direction and club speed\. If the app can show them, have them on and they’re marked here too\./.test(await g.card()) && !/no left or right/.test(await g.card()), 'then it says what else could be marked', await g.card());
    ok((await g.log())[0].in && /^In your sessions ?Take that one back ?See them all$/.test(await g.text('.np-in')), 'it’s in his sessions already, with a way to take it back', [(await g.log())[0], await g.text('.np-in')]);
    ok(!(await g.has('.np-who')) && /^Hitting with somebody else\? ?Anybody who lets you change their page can hit here too.*Make a code.*Pages shared with you/.test(await g.text('[data-more="npwho"]')), 'with nobody’s page shared with him, there are no names to tap, only how to have some', await g.text('[data-more="npwho"]'));
    ok(await g.until(async () => { const t = await told(); return t.on && t.balls.length === 1 && t.balls[0].r.carry_yds === a.r.carry_yds && t.balls[0].r.club === '7i' && !t.balls[0].who && t.balls[0].ago < 9000; }), 'and go to his account, with how long ago it was', await told());
    await g.screen('pick', 'PW');
    ok(await g.until(async () => (await g.text('.np-clubs [aria-pressed="true"]')) === 'PW'), 'he picks another club there, and it’s picked here too', await g.text('.np-clubs'));
    await g.p.waitForTimeout(7500);   // (a ball that's up within a few seconds of it was hit with the one before: npSwap)
    const b = await g.hit(84);
    ok(b && b.r.club === 'PW' && /^Your pitching wedge today ?Ball ?1/.test(await g.text('.np-day')), 'so the next ball’s down as that one', [b, await g.text('.np-day')]);
    await g.act('np-club', '[data-v="9i"]');
    await g.click('nav.tabs [data-tab="stats"]');
    ok(await until(() => onPage(h, 'gus').shots.length === 2, 9000), 'looking at something else, what he’s hit goes up to his account', h.puts);
    const c = await g.hit(97);
    ok(c && c.r.club === '9i' && await g.until(async () => (await told()).balls.length === 3), 'one he picks here counts until he picks another there; and it goes on reading while he looks at his stats', [c, await told()]);
    await g.click('nav.tabs [data-tab="tips"]');
    ok(/Ball 3 today/.test(await g.text('.np-ball')), 'there when he’s back', await g.text('.np-ball'));
    await g.hit(99); await g.hit(95);
    ok(await g.until(() => g.has('#npChart svg')) && (await told()).balls.length === BALLS.MOST && (await told()).balls[0].r.club === 'PW', 'where they’d all have landed; and only the last few are in his account', await told());
    for (const [w, hh] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `the page at ${w}×${hh}: everything fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-practice-${w}.png`), fullPage: true });
    }
    await g.act('lv-pause');
    ok(await g.until(async () => !(await told()).on), 'paused, his phone isn’t to wait for any', await told());
    await g.act('lv-pause');
    ok(await g.until(async () => (await told()).on), 'and going on again, it is');
    await g.act('np-close');
    ok(/Reading it: 5 balls today/.test(await g.text('[data-action="np-open"]')), 'the row says it’s reading, and how many', await g.text('[data-action="np-open"]'));
    // one that was read wrong, or wasn't his
    await g.act('np-open'); await g.hit(143);
    ok(/Ball 6 today/.test(await g.text('.np-ball')), 'another', await g.text('.np-ball'));
    await g.act('np-undo');
    ok(/Ball 5 today/.test(await g.text('.np-ball')) && !/143/.test(await g.text('.np-ball') + (await g.text('.np-day'))) && (await g.log()).pop().out, 'is taken back with one tap', [await g.text('.np-ball'), await g.log()]);
    await g.act('lv-stop');
    const five = (await g.log()).filter((x) => !x.out);
    ok(await g.until(async () => !(await told()).on) && five.length === 5 && !/shots? read/.test(await g.card()), 'stopped, there’s nothing left to do', [await told(), await g.card()]);
    await g.act('lv-see');
    ok(await g.until(async () => /5 shots/.test(await g.text('#view-sessions'))), 'See them all opens the day’s session', (await g.text('#view-sessions')).slice(0, 200));
    ok(await until(() => holds(onPage(h, 'gus'), five), 9000) && !trouble(onPage(h, 'gus')), 'and his account has the five of them', [five.map((x) => x.r.carry_yds), onPage(h, 'gus')]);
    await g.done();
  },
  // every number a paid plan shows, each with what it should be and whether it was; and the same over the day
  'every number, good or off': async (browser) => {
    const h = hub(), g = await open(browser, { world: h, list: 'foot', size: [900, 1290], flash: 'all', flashFor: 3500 }), boxes = () => g.p.evaluate(() => Array.from(document.querySelectorAll('.np-ball .mk'), (e) => ({ name: (e.querySelector('dt') || {}).textContent || '', say: e.textContent.replace(/\s+/g, ' ').trim(), mark: ['good', 'near', 'off'].find((k) => e.classList.contains(k)) || '', ico: !!e.querySelector('.w .ico') })));
    const box = async (name) => ((await boxes()).find((x) => x.name === name) || { say: '', mark: '' }), is = async (name, mark, say) => { const x = await box(name); return x.mark === mark && say.test(x.say); };
    await g.screen('pick', '7i');
    await g.click('nav.tabs [data-tab="tips"]'); await g.act('np-open'); await g.watch('screen');
    await g.until(async () => /^Hit one with your 7 iron\./.test(await g.text('.np-ball')), 20000);
    // one struck well; its angle of attack has no minus on it, and the app hasn't shown one yet: down or up, it can't say
    const a = await g.hit(112, 'u-gus', 20000, 'R', { carry: '112.4', total: '117.9', speed: '92.8', club: '69.2', launch: '21.4', start: '1.1R', sidecarry: '1.9R', apex: '71.6', descent: '42.3', smash: '1.34', spin: '6310', axis: '1.7R', path: '1.2R', attack: '3.1' });
    let l = await boxes();
    ok(a && a.r.spin_rpm === 6310 && a.r.spin_axis_deg === 1.7 && a.r.club_path_deg === 1.2 && !('attack_angle_deg' in a.r), 'every number’s read and kept, but for one with nothing to say which way it went', a);
    ok(l.slice(2).map((x) => x.name).join() === 'Total,Ball speed,Club speed,Smash factor,Launch angle,Launch direction,Height,Landing angle,Spin,Spin axis,Club path' && l.every((x) => x.mark ? x.ico && /Aim: /.test(x.say) : x.name === 'Club speed'), 'each has a box, with what it should be, and a tick by the word for it', l);
    ok(l.every((x) => !x.mark || x.mark === 'good') && /(Pure strike|All good)/.test(await g.text('.np-ball .mk-sum')), 'a good one’s all good', [l, await g.text('.np-ball .mk-sum')]);
    ok(!/Not on its screen|first shot/.test(await g.card()), 'and what came up with it isn’t asked for, though it’s gone again', await g.card());
    // thin, steep and well right
    const b = await g.hit(91, 'u-gus', 20000, 'R', { carry: '91.3', total: '103.6', speed: '79.5', club: '69.9', launch: '14.2', start: '11.6R', sidecarry: '21.3R', apex: '36.8', descent: '29.4', smash: '1.14', spin: '4020', axis: '11.9R', path: '7.8L', attack: '-8.4' });
    l = await boxes();
    ok(b && b.r.attack_angle_deg === -8.4 && b.r.club_path_deg === -7.8 && b.r.spin_axis_deg === 11.9, 'a minus is down, and an L is left', b);
    ok(await is('Smash factor', 'off', /Low ?Aim: 1\.\d\d\+$/) && await is('Spin', 'off', /Low/) && await is('Club path', 'off', /Left ?Aim: within 4°/) && await is('Angle of attack', 'off', /8\.4° ?down ?Too steep ?Aim: 1–6° down/) && await is('Spin axis', 'off', /Right ?Aim: within 5°/) && await is('Ball speed', 'off', /Slow/), 'and a poor one says what was off, which way, and what it should have been', l);
    ok(new RegExp(`${l.filter((x) => x.mark === 'good').length} of ${l.filter((x) => x.mark).length} good|Looks`).test(await g.text('.np-ball .mk-sum')) && (await g.text('.np-ball .mk-sum span')).length > 20, 'with the two counted up, and what most likely did it', [l, await g.text('.np-ball .mk-sum')]);
    // (it's shown a minus since, so one with none is up)
    const c = await g.hit(107, 'u-gus', 20000, 'L', { carry: '107.2', total: '113.1', speed: '89.3', club: '68.1', launch: '19.8', start: '2.3L', sidecarry: '4.4L', apex: '61.3', descent: '40.2', smash: '1.31', spin: '5980', axis: '2.2L', path: '2.9L', attack: '1.3' });
    ok(c && c.r.attack_angle_deg === 1.3 && await is('Angle of attack', 'off', /1\.3° ?up ?Too shallow/) || await is('Angle of attack', 'near', /1\.3° ?up ?A bit shallow/), 'once it’s shown a minus, one with none is up', [c, await box('Angle of attack')]);
    const day = await g.text('.mk-day');
    ok(/Carry ?107 yds.*2 of 3 good.*Ball speed.*Smash factor.*Spin.*Club path.*Angle of attack/.test(day) && /The middle of your 3 full swings, and how many were good\./.test(await g.text('.np-day')), 'the day’s three together: the middle of each number, and how many were good', day);
    for (const [w, hh] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `every number at ${w}×${hh}: it all fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-marks-${w}.png`), fullPage: true });
    }
    await g.act('lv-stop');
    const keys = ['spin_rpm', 'smash_factor', 'club_speed_mph', 'launch_dir_deg', 'spin_axis_deg', 'club_path_deg', 'attack_angle_deg'], three = await g.log();
    await g.act('lv-see');
    ok(await g.until(async () => /path 7\.8° left.*attack 8\.4° down/.test(await g.text('#view-sessions'))), 'its session’s page shows them too', (await g.text('#view-sessions')).slice(0, 900));
    ok(await until(() => holds(onPage(h, 'gus'), three), 9000) && onPage(h, 'gus').shots.every((x, i) => keys.every((k) => x[k] === three[i].r[k])) && !trouble(onPage(h, 'gus')), 'and every one of them is in his account with the ball', onPage(h, 'gus').shots);
    await g.done();
  },
  // three people and one launch monitor: whoever's name is tapped gets the balls from then on, each in his own sessions
  'who’s hitting': async (browser) => {
    const h = hub({ share: 'change' }), g = await open(browser, { world: h }), accs = { gus: (await person(h, 'gus')).acc, leo: (await person(h, 'leo')).acc }, told = async (id) => { const x = await accs[id].balls(); return x && BALLS.read(x.text, x.age); };
    const up = () => g.text('.np-who [aria-pressed="true"]'), tap = (id) => g.act('np-who', `[data-v="u-${id}"]`), all = async (id) => (await g.log('u-' + id)).filter((x) => !x.out), past = () => g.p.waitForTimeout(5300);   // (past NP_SWAP: after that a ball's whoever's up)
    await g.p.waitForSelector('#players [data-id="u-leo"]', { state: 'attached' });
    await g.screen('pick', '7i');
    await g.click('nav.tabs [data-tab="tips"]'); await g.act('np-open');
    ok(/^Who’s hitting\? ?Gus ?Leo ?Nate$/.test((await g.text('.np-who'))) && await up() === 'Gus' && !(await g.has('[data-more="npwho"]')), 'everybody whose page he can change is there to tap', await g.text('.np-who'));
    await g.watch('screen');
    await g.until(async () => /^Hit one with your 7 iron\./.test(await g.text('.np-ball')), 20000);
    const a = await g.hit(111);
    ok(a && a.in && /It was Leo’s ?It was Nate’s/.test(await g.text('.np-in')), 'his own ball is his', [a, await g.text('.np-in')]);
    // the next one's up, and a ball that was still on its way as he tapped the name
    await tap('leo'); await past();
    ok(await up() === 'Leo' && /Leo/.test(await g.text('#whose')) && /^(Ready|Reading)/.test(await g.card()) && /^Hit one with your 7 iron\./.test(await g.text('.np-ball')), 'another name, and it goes on reading, for him, on his page', [await up(), await g.card(), await g.text('.np-ball')]);
    ok(await g.until(async () => (await told('leo')).on && (await told('gus')).on), 'which his phone’s told too', [await told('gus'), await told('leo')]);
    const b = await g.hit(124, 'u-leo');
    ok(b && b.in && (await all('gus')).length === 1 && /^In Leo’s sessions/.test(await g.text('.np-in')) && /Ball 1 today/.test(await g.text('.np-ball')), 'his ball’s his, in his own sessions', [b, await all('gus'), await g.text('.np-in')]);
    const late = g.ball(99);
    await g.screen('show', late); await tap('nate');
    ok(await g.until(async () => (await all('leo')).length === 2, 12000) && !(await all('nate')).length && Math.abs((await all('leo'))[1].r.carry_yds - late.carry) < 0.06 && await g.until(async () => /That one was hit before you switched, so it’s Leo’s/.test(await g.text('#toast')), 3000), 'a ball that was on its way as he tapped the next name isn’t the next one’s', [await all('leo'), await all('nate'), await g.text('#toast')]);
    await past();
    const d = await g.hit(103, 'u-nate');
    ok(d && (await all('nate')).length === 1, 'the one after it is', d);
    // nobody tapped the name
    await g.act('np-give', '[data-v="u-gus"]');
    ok((await all('gus')).length === 2 && !(await all('nate')).length && (await all('gus'))[1].r.carry_yds === d.r.carry_yds && /It’s in your sessions now/.test(await g.text('#toast')) && !/Ball \d/.test(await g.text('.np-ball')), 'one that was somebody else’s goes to him with a tap', [await all('gus'), await all('nate'), await g.text('#toast')]);
    // a practice waits for whoever it is, while somebody else hits
    await tap('gus'); await past();
    await g.act('co-wedges');
    await g.p.evaluate(() => { window.GolfCoach.QUICK.club = window.GolfCoach.QUICK.same = 1; });
    await g.hit(31);
    await tap('leo'); await past();
    ok(!(await g.has('.co-big')) && /Ball 2 today/.test(await g.text('.np-ball')), 'his practice stays on his page', await g.text('#npPage'));
    await g.hit(118, 'u-leo');
    await tap('gus'); await past();
    ok(/^Step 1 of 3 ?1 of 15/.test(await g.text('#coAt')) && /back to seven thirty\. 4 balls\.$/.test(await g.said()), 'and goes on where it was when he’s up again, out loud too', [await g.text('#coAt'), await g.said()]);
    const e = await g.hit(33);
    ok(e && e.step === 0 && e.swing === '7:30' && /^Step 1 of 3 ?2 of 15/.test(await g.text('#coAt')), 'with his next ball', e);
    ok(await g.until(async () => { const t = await told('gus'); return t && t.balls.some((x) => x.who === 'u-leo' && x.name === 'Leo') && t.balls.some((x) => !x.who); }), 'for whoever’s filming, each ball says whose it was', await told('gus'));
    for (const [w, hh] of [[320, 640], [390, 844], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `the names over a practice at ${w}×${hh}: everything fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-who-${w}.png`), fullPage: true });
    }
    await g.act('lv-stop');
    const full = (l) => l.filter((x) => !x.plan);
    ok(await until(async () => holds(onPage(h, 'leo'), await all('leo')) && holds(onPage(h, 'gus'), full(await all('gus'))), 12000) && !onPage(h, 'nate').shots.length && !trouble(onPage(h, 'leo')) && !trouble(onPage(h, 'gus')), 'and everybody’s are in his own account', [onPage(h, 'gus').shots.length, onPage(h, 'nate').shots.length, onPage(h, 'leo').shots.length]);
    await g.done();
  },
  // balls that aren't full swings: kept, marked with what they were, and in none of his full-swing numbers
  'a warm-up, and a drill': async (browser) => {
    const h = hub({ share: 'change' }), g = await open(browser, { world: h }), on = () => g.text('.np-as [aria-pressed="true"]'), what = () => g.text('.np-what span:last-child'), as = (v) => g.act('np-as', `[data-v="${v}"]`), last = async () => (await g.log()).pop(), past = () => g.p.waitForTimeout(5300);   // (past NP_SWAP, as above)
    await g.p.waitForSelector('#players [data-id="u-leo"]', { state: 'attached' });
    await g.screen('pick', '7i');
    await g.click('nav.tabs [data-tab="tips"]'); await g.act('np-open');
    ok(!(await g.has('.np-as')), 'nothing asks what they are before it’s reading', await g.text('#npAs'));
    await g.watch('screen');
    await g.until(async () => /^Hit one with your 7 iron\./.test(await g.text('.np-ball')), 20000);
    ok(/^What are these\? ?Full swings ?Warm-up ?Drill$/.test(await g.text('.np-as')) && await on() === 'Full swings', 'what they are is there to tap, full swings to start with', [await g.text('.np-as'), await on()]);
    await g.hit(61); await g.hit(74);
    ok(await what() === 'Ball 2 today' && /In your sessions ?Take/.test(await g.text('.np-in')), 'two go down as full swings', [await what(), await g.text('.np-in')]);
    // he only says so after the first two
    await as('warm');
    ok(await on() === 'Warm-up' && /^These stay out of your full-swing numbers\. Tap Full swings when you’re done\. ?Count the 2 you’ve hit today as warm-up too$/.test(await g.text('.np-as-on')), 'a warm-up says what becomes of them, how to go back, and offers the ones before it', await g.text('.np-as-on'));
    await g.act('np-before');
    ok(await what() === 'Warm-up 2' && !(await g.has('.np-day')) && !(await g.has('[data-action="np-before"]')) && /^2 balls are warm-up now$/.test(await g.text('#toast')) && (await g.log()).every((x) => x.part && x.as === 'warm'), 'which count as warm-up too with a tap, and there’s no usual carry from them', [await what(), await g.text('.np-day'), await g.text('#toast'), await g.log()]);
    await past();
    const a = await g.hit(82);
    ok(a && a.part && a.as === 'warm' && await what() === 'Warm-up 3' && !/Short|Long/.test(await g.text('.np-ball')) && !(await g.has('.np-day')), 'the next one’s a warm-up, and its carry isn’t called short', [a, await g.text('.np-ball'), await g.text('.np-day')]);
    ok(/^In your sessions, not in the full-swing numbers ?Take that one back ?It was a full swing/.test(await g.text('.np-in')), 'it says where that leaves it, with a way to put it right', await g.text('.np-in'));
    // one that was on its way as he tapped Full swings
    await g.screen('show', g.ball(88)); await as('');
    ok(await g.until(async () => (await g.log()).length === 4, 12000) && (await last()).as === 'warm' && await what() === 'Warm-up 4' && await on() === 'Full swings' && !(await g.has('.np-as-on')), 'a ball that was on its way as he tapped Full swings was still a warm-up', [await last(), await what(), await on()]);
    await past();
    const b = await g.hit(111); await g.hit(118);
    ok(b && !b.part && !b.as && await what() === 'Ball 6 today' && /^Full swings ?2 ?Typical carry ?11\d/.test(await g.text('.np-day .kpis')), 'then they count again, and the day’s numbers are the full swings’ alone', [b, await what(), await g.text('.np-day .kpis')]);
    // a drill, and somebody else hitting in the middle of it
    await as('drill'); await g.act('np-who', '[data-v="u-leo"]'); await past();
    const was = await on(), d = await g.hit(121, 'u-leo');
    ok(was === 'Full swings' && d && !d.part, 'whoever hits next says for himself', [was, d]);
    await g.act('np-who', '[data-v="u-gus"]'); await past();
    ok(await on() === 'Drill', 'and he’s still on his drill when he’s up again', await on());
    const e = await g.hit(57);
    ok(e && e.part && e.as === 'drill' && await what() === 'Drill 1' && /not in the full-swing numbers/.test(await g.text('.np-in')), 'its balls are drill balls', [e, await what()]);
    await g.act('np-full');
    ok(!(await last()).part && await what() === 'Ball 7 today' && await on() === 'Drill' && /^Full swings ?3/.test(await g.text('.np-day .kpis')), 'one that was a full swing after all is, with a tap', [await last(), await what(), await g.text('.np-day .kpis')]);
    await g.hit(52);
    for (const [w, hh] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `a drill at ${w}×${hh}: everything fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-drill-${w}.png`), fullPage: true });
    }
    // in his account: every ball, each with what it was
    const mine = () => onPage(h, 'gus'), of = (f) => mine().shots.filter(f).map((x) => Math.floor(x.carry_yds)).sort((x, y) => x - y).join(), n = async () => C.sessionNumbers([mine()]);
    await g.act('lv-stop');
    ok(await until(() => mine().shots.length === 8 && of((x) => x.partial && x.note === 'Warm-up') === '61,74,82,88' && of((x) => x.partial && x.note === 'Drill') === '52' && of((x) => !x.partial && !x.note) === '57,111,118', 12000) && !trouble(mine()), 'every ball’s in his account, marked with what it was', mine().shots);
    ok((await n()).balls === 8 && (await n()).full === 3 && onPage(h, 'leo').shots.length === 1 && !onPage(h, 'leo').shots[0].partial, 'and only the full swings are in his numbers', [await n(), onPage(h, 'leo').shots]);
    await g.act('lv-see');
    await g.until(async () => /Warm-up, left out/.test(await g.text('#view-sessions')));
    const page = await g.text('#view-sessions');
    ok((page.match(/Warm-up, left out of the numbers/g) || []).length === 4 && (page.match(/Drill ball, left out of the numbers/g) || []).length === 1, 'its session’s page says which they were', page.slice(0, 1500));
    // put right there, it's a full swing with nothing left to say it wasn't
    await g.act('shot-fix', `[data-id="${mine().shots.find((x) => /^74/.test(x.carry_yds)).id}"]`); await g.p.selectOption('#fixWas', '');
    ok(await until(() => mine().shots.length === 8 && of((x) => !x.partial && !x.note) === '57,74,111,118', 12000) && !trouble(mine()), 'the pencil there makes one a full swing, and its note goes', mine().shots);
    // what he left on doesn't swallow another day's practice
    await g.click('nav.tabs [data-tab="tips"]'); await g.act('np-open');
    await g.watch('screen');
    await g.until(async () => /^Ready.*On the screen now/.test(await g.card()) && await g.has('.np-as'), 20000);   // (one that's there as it starts isn't one he's just hit)
    ok(await on() === 'Drill', 'a few minutes later he’s still on the drill', await on());
    await g.p.evaluate(() => { const k = 'golfTracker.v3.u-gus.as', x = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(Object.assign(x, { at: x.at - 61 * 60e3 }))); });
    const q = await g.hit(109);
    ok(q && !q.part && !q.as && await on() === 'Full swings', 'an hour after his last ball they’re full swings again', [q, await on()]);
    // a practice that runs itself says for itself
    await as('warm');
    await g.act('co-wedges');
    ok(await g.has('#coAt') && !(await g.has('.np-as')), 'a practice that runs itself says what each ball’s for, so nothing asks', await g.text('#npPage'));
    await g.act('pl-end'); await g.act('co-finish');
    ok(await g.until(async () => await on() === 'Full swings'), 'and it’s back to full swings after one', await g.text('#npPage'));
    await g.act('lv-stop');
    await g.done();
  },
  // a wedge's three swings: what to hit next, here and out loud, and each ball counted for its step, to the end
  'practice that runs itself': async (browser) => {
    const h = hub(), g = await open(browser, { world: h }), at = () => g.text('#coAt'), quick = (ms) => g.p.evaluate((x) => { window.GolfCoach.QUICK.club = window.GolfCoach.QUICK.same = x; }, ms), last = async () => (await g.log()).pop();
    await g.screen('pick', 'PW');
    await g.click('nav.tabs [data-tab="tips"]'); await g.act('np-open');
    ok(!(await g.has('.co-run')), 'there’s nothing to run until it can read the screen');
    await g.watch('screen');
    ok(await g.until(() => g.has('.co-run'), 20000) && /Let it run your practice.*Range plan ?\d+ balls.*The combine ?15 balls at 5 targets, scored out of 100.*Wedge swings ?Pitching wedge: 5 balls each to 7:30, 9:00 and 10:30/.test(await g.text('.co-run')), 'then it offers his range plan, the combine and his wedge swings', await g.text('.co-run'));
    await g.act('co-wedges');
    ok(/^Step 1 of 3 ?0 of 15 balls$/.test(await at()) && /Wedge swings ?Back to 7:30 with your pitching wedge.*Ball 1 of 5/.test(await g.text('#coStep')) && /Pitching wedge, back to seven thirty\. 5 balls\.$/.test(await g.said()), 'it says what to hit first, here and out loud', [await at(), await g.text('#coStep'), await g.said()]);
    const a = await g.hit(30);
    ok(a && a.r.club === 'PW' && a.swing === '7:30' && a.part === true && a.step === 0 && /^Step 1 of 3 ?1 of 15/.test(await at()) && /Ball 2 of 5/.test(await g.text('#coStep')) && /^30 yards, \d right\.$/.test(await g.said()) && /Last ball: 7:30 swing ?30 ?yds carry/.test(await g.text('.co-ball')), 'a ball counts for its step, with its numbers big and said', [a, await at(), await g.said(), await g.text('.co-ball')]);
    for (let k = 1; k < 5; k++) await g.hit(30 + k);
    ok(/^Step 2 of 3 ?5 of 15/.test(await at()) && /Back to 9:00/.test(await g.text('#coStep')) && /Now back to nine o'clock\. 5 balls\.$/.test(await g.said()), 'after five it goes on by itself, and says so', [await at(), await g.said()]);
    await quick(60000);
    const b = await g.hit(36);
    ok(b && b.extra && b.step === 0 && /^Step 2 of 3 ?5 of 15/.test(await at()) && /Last ball: one extra/.test(await g.text('.co-ball')), 'a ball that’s up too soon to be one of the new swings is one extra for the last', [b, await at(), await g.text('.co-ball')]);
    await g.act('co-undo');
    ok((await last()).out && /^Step 2 of 3 ?5 of 15/.test(await at()) && /Last ball: 7:30 swing ?35 ?yds carry/.test(await g.text('.co-ball')), 'and it can be taken back', [await last(), await g.text('.co-ball')]);
    await quick(1);
    await g.hit(45);
    await g.act('co-say', '[data-v="next"]');
    const words = () => g.p.evaluate(() => window.__said.length), n = await words();
    await g.hit(46);
    ok(/nine o'clock\. 4 balls\.$/.test(await g.said()) && await words() === n && /Last ball: 9:00 swing ?4[67] ?yds carry/.test(await g.text('.co-ball')), 'told to say only what’s next, it keeps the numbers to the page', [await g.said(3), await g.text('.co-ball')]);
    for (const [w, hh] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `while it runs at ${w}×${hh}: everything fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-runs-${w}.png`), fullPage: true });
    }
    await g.act('co-next'); await g.p.waitForTimeout(950);
    ok(/^Step 3 of 3 ?7 of 12/.test(await at()) && /10:30|ten thirty/.test(await g.said()), 'he can go on early', [await at(), await g.said()]);
    await g.hit(60); await g.hit(61);
    await g.act('co-next');
    ok(await g.until(() => g.has('#coCame')) && /Wedge swings: 9 balls.*PW to 7:30 ?5 ?32 yds.*PW to 9:00 ?2 ?\d+ yds.*PW to 10:30 ?2 ?\d+ yds/.test(await g.text('#coCame')) && /^9 balls\. They’re all in your sessions\.$/.test(await g.said()), 'at the end it says what it came to', [await g.text('#coCame'), await g.said()]);
    ok(await until(() => h.puts.length, 9000) && await g.until(async () => /Saved in your account/.test(await g.text('#coSync'))), 'it’s saved, and says so', await g.text('#coSync'));
    const f = h.file('gus'), s = f.sessions[f.sessions.length - 1], why = require('../js/core.js').fileTrouble(s), plan = (f.range_plans || []).pop();
    ok(h.puts.length === 1 && s.shots.length === 9 && s.shots.map((x) => x.swing).join() === '7:30,7:30,7:30,7:30,7:30,9:00,9:00,10:30,10:30' && s.shots.every((x) => x.partial && x.club === 'PW') && !why, 'in one save, each ball with the swing it was, and not the one he took back', [h.puts, s.shots, why]);
    ok(plan && plan.date === s.date && plan.steps.length === 3 && plan.steps.every((x) => x.kind === 'wedge' && /^\d\d:\d\d:\d\d$/.test(x.from) && x.to >= x.from), 'with the plan it went by', plan);
    ok((await g.log()).every((x) => x.in || x.out) && !(await g.kept('u-gus.trip')).now, 'and nothing’s left on this computer to add', await g.log());
    await g.act('co-session');
    ok(await g.until(async () => /9 shots/.test(await g.text('#view-sessions'))), 'See the session opens it', (await g.text('#view-sessions')).slice(0, 200));
    await g.done();
  },
  // the combine on a phone's width: the app on another club, the page opened again halfway, stopped early, and thrown away
  'the combine, run by the launch monitor': async (browser) => {
    const h = hub(), g = await open(browser, { w: 390, h: 844, world: h }), at = () => g.text('#coAt'), quick = () => g.p.evaluate(() => { window.GolfCoach.QUICK.club = window.GolfCoach.QUICK.same = 1; });
    let asks = 0; g.p.on('dialog', (d) => { asks++; d.accept(); });
    await g.screen('pick', 'PW');
    await g.click('nav.tabs [data-tab="tips"]'); await g.act('np-open'); await g.watch('screen');
    await g.until(() => g.has('.co-run'), 20000);
    await g.act('co-combine'); await quick();
    ok(/^Step 1 of 5/.test(await at()) && /The combine ?85 yds with your pitching wedge/.test(await g.text('#coStep')) && /3 balls at 85 yards\.$/.test(await g.said()), 'the combine starts at its first target', [await g.text('#coStep'), await g.said()]);
    const a = await g.hit(86), pts = a && COACH.points(a);
    ok(a && a.target === 85 && pts > 50 && (await g.said()).endsWith(` ${pts} points.`) && new RegExp(`${pts} ?points`).test(await g.text('.co-ball')) && new RegExp(`Score so far ?${pts} of 100`).test(await g.text('#coStep')), 'a ball’s points come up, and are said', [a, pts, await g.said(), await g.text('.co-ball')]);
    await g.hit(88);
    await g.p.reload(); await g.p.waitForSelector('nav.tabs [data-tab="home"]');
    await g.click('nav.tabs [data-tab="home"]');
    ok(/At the range ?Step 1 of 5/.test(await g.text('.hm-tile.on')), 'opened again, Home has the step he was on', await g.text('.hm-tile.on'));
    await g.screen('pick', 'PW');
    await g.act('hm-range');
    ok(/^Step 1 of 5 ?2 of 15/.test(await at()) && /It goes on from here as soon as it’s reading again\./.test(await g.text('.co-off')), 'and goes back to it, with both balls there', [await at(), await g.text('.co-off')]);
    await g.watch('screen');
    await g.until(async () => /Ready: 85 yds/.test(await g.card()), 20000); await g.p.waitForTimeout(600); await quick();
    ok(/85 yards?\b.*1 ball\b|1 ball\b.*85 yards/.test(await g.said()), 'reading again, it says what’s left of it', await g.said());
    await g.hit(90);
    ok(/^Step 2 of 5 ?3 of 15/.test(await at()) && await g.until(async () => /100 yds with your 8 iron.*The app’s on your pitching wedge\. ?Count these for it/.test(await g.text('#coStep')), 3000), 'at the next target it says the app’s still on the other club', await g.text('#coStep'));
    await g.act('co-hit');
    const b = await g.hit(97);
    ok(b && b.r.club === 'PW' && b.target === 100 && /100 yds with your pitching wedge/.test(await g.text('#coStep')), 'which these can count for, if that’s what he’s hitting', [b, await g.text('#coStep')]);
    await g.screen('pick', '8i');
    ok(await g.until(async () => /100 yds with your 8 iron/.test(await g.text('#coStep'))), 'and it goes by the one he picks in the app', await g.text('#coStep'));
    await g.p.waitForTimeout(7500);
    const d = await g.hit(103);
    ok(d && d.r.club === '8i' && d.target === 100, 'from the next ball', d);
    for (const [w, hh] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `the combine at ${w}×${hh}: everything fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-combine-${w}.png`), fullPage: true });
    }
    await g.p.setViewportSize({ width: 390, height: 844 });
    await g.act('pl-end');
    ok(/Stop here\? ?The 5 balls you’ve hit go in your sessions, marked with what they were\./.test(await g.text('#plEnd')) && !h.puts.length, 'stopping early, it says what becomes of them', await g.text('#plEnd'));
    await g.act('co-finish');
    ok(await g.until(() => g.has('#coCame')) && /^Combine: 5 balls ?\d+ ?of 100 ?Your first one: the next has this to beat\..*85 yds ?PW ?3.*100 yds.*2/.test(await g.text('#coCame')) && /^Combine score: \d+ out of 100\. They’re all in your sessions\.$/.test(await g.said()), 'and then the score', [await g.text('#coCame'), await g.said()]);
    await until(() => h.puts.length, 9000);
    const f = h.file('gus'), s = f.sessions[f.sessions.length - 1];
    ok(s.shots.map((x) => x.club + ' ' + x.target_yds).join() === 'PW 85,PW 85,PW 85,PW 100,8i 100' && s.shots.every((x) => !x.partial), 'each ball’s saved with its target', s.shots);
    for (const [w, hh] of [[320, 640], [390, 844], [1280, 800]]) {
      await g.p.setViewportSize({ width: w, height: hh }); await g.p.waitForTimeout(300);
      const x = await g.p.evaluate(audit, w);
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length, `what it came to at ${w}×${hh}: everything fits, is big enough to read and tap, and stands out`, x);
      if (OUT) await g.p.screenshot({ path: path.join(OUT, `live-came-${w}.png`), fullPage: true });
    }
    await g.act('co-more'); await g.p.waitForTimeout(950);
    await g.act('co-wedges'); await quick(); await g.hit(31);
    await g.act('pl-end'); await g.act('co-drop');
    ok(asks === 1 && !(await g.has('#coStep')) && (await g.log()).length === 5 && (await g.log()).every((x) => x.in) && h.puts.length === 1, 'another one can be thrown away, after asking, and nothing’s saved', [asks, await g.log(), h.puts.length]);
    await g.done();
  },
  'practice on somebody’s page, through a camera': async (browser) => {
    const h = hub({ share: 'change' }), g = await open(browser, { w: 390, h: 844, share: false, world: h }), acc = { gus: (await person(h, 'gus')).acc, leo: (await person(h, 'leo')).acc }, told = async (id) => { const x = await acc[id].balls(); return x && BALLS.read(x.text, x.age); };
    await g.p.waitForSelector('#players [data-id="u-leo"]', { state: 'attached' });
    await g.click('nav.tabs [data-tab="tips"]');
    await g.click('#players [data-id="u-leo"]');
    await g.p.waitForSelector('[data-action="np-open"]');
    await g.act('np-open');
    await g.watch('camera');
    ok(await g.until(async () => /^Hit one with your/.test(await g.text('.np-ball')), 25000) && /Tap the club before you hit it\./.test(await g.text('.np-clubs')), 'with no club to be seen on its screen, he taps the one he’s hitting', [await g.text('#npPage'), await g.card()]);
    await g.act('np-club', '[data-v="9i"]');
    const a = await g.hit(96, 'u-leo', 25000);
    ok(a && a.r.club === '9i' && /^In Leo’s sessions/.test(await g.text('.np-in')) && (await g.log('u-leo'))[0].in && !(await g.log()).length, 'it’s Leo’s ball, and in Leo’s sessions', [a, await g.text('.np-in')]);
    ok(await g.until(async () => { const l = [await told('gus'), await told('leo')]; return l.every((t) => t && t.on && t.balls.length === 1 && t.balls[0].r.carry_yds === a.r.carry_yds) && l[0].balls[0].who === 'u-leo' && l[0].balls[0].name === 'Leo' && !l[1].balls[0].who; }), 'on its way to either of their phones, and his own says whose it is', [await told('gus'), await told('leo')]);
    // on his own stats it rests, because it's reading for Leo (on this page a name takes the reading along: who's hitting, above)
    await g.click('nav.tabs [data-tab="stats"]');
    await g.click('#players [data-id="u-gus"]');
    ok(await until(() => holds(onPage(h, 'leo'), [a]), 9000) && h.puts.every((x) => x.id === 'leo' && x.by === 'gus'), 'which has it, in Leo’s own account', h.puts);
    ok(await g.until(async () => !(await told('leo')).on && !(await told('gus')).on), 'on another page it rests, and says so to both', [await told('gus'), await told('leo')]);
    await g.screen('show', g.ball(101)); await g.p.waitForTimeout(2500);
    ok(!(await g.log()).length && (await g.log('u-leo')).length === 1, 'so a ball then is nobody’s', [await g.log(), await g.log('u-leo')]);
    await g.done();
  },

  // the steps to set it up are for the computer, or the phone, he's on
  'how to set it up': async (browser) => {
    for (const [computer, w, h, yes, no] of [['Win32', 1280, 800, /Reflector or AirServer.*iPad or the phone, tap Screen Mirroring.*a strip of it showing.*With a phone’s camera instead/, /QuickTime|Dock/], ['MacIntel', 1280, 800, /Plug the iPad, or the phone with the app on it.*with its cable.*Auto-Lock to Never.*QuickTime Player.*New Movie Recording.*pick the QuickTime window.*Leave a strip of the QuickTime window showing\..*With a phone’s camera instead/, /Reflector|Screen Mirroring/], ['iPhone', 390, 844, /On the iPad or the other phone.*the same way up, so its screen fills the picture.*Watch the screen with the camera/, /Reflector|QuickTime/]]) {
      const g = await open(browser, { computer, w, h, share: w > 1000 });
      await g.begin();
      await g.click('.gm-lv-how summary');
      const t = await g.text('.gm-lv-how'), a = await g.p.evaluate(audit, w), here = (l) => l.filter((x) => /gm-lv|details|gmLv/.test(x[0]));
      ok(yes.test(t) && !no.test(t) && /Which numbers to show.*Carry: .*Side carry: .*Apex: .*Descent angle: .*Launch direction: .*Total: .*keep the iPad upright/.test(t), `${computer}: its own steps, and which numbers to show`, t);
      ok(a.scroll <= 1 && !here(a.small).length && !here(a.contrast).length, `${computer}: they fit, and are easy to read`, { small: here(a.small), contrast: here(a.contrast), scroll: a.scroll });
      if (computer === 'Win32') {
        await g.screen('no', 'NotAllowedError'); await g.watch('screen');
        ok(await g.until(async () => /No window was shared/.test(await g.text('.gm-lv-note')), 4000) && !/Mac/.test(await g.text('.gm-lv-note')), 'no window picked: it says so, with nothing about a Mac', await g.text('.gm-lv-note'));
        ok(await g.p.evaluate(() => document.querySelector('.gm-lv-how').open), 'and the steps he had open are still open');
      }
      await g.snap('how-' + computer);
      await g.done();
    }
  },

  'one hole to its end': async (browser) => {
    const h = hub(), g = await open(browser, { last: { one: 3 }, world: h });
    await g.begin();
    await g.watch('screen');
    ok(await g.until(g.big, 15000) && !!(await g.hit(118)) && (await g.down(), await g.toGreen()) && await g.until(() => g.has('.sm-done'), 15000) && /See your round/.test(await g.foot()), 'holed, with the round’s card next', await g.foot());
    const t = await g.until(async () => !(await g.big()), 12000);
    ok(t > 5500 && t < 10500, 'it opens by itself after 8 seconds', t);
    const all = await g.log();
    ok(all.length > 1 && all.every((x) => x.in) && new RegExp(`^The ${all.length} balls you hit are in your sessions\\. See them$`).test(await g.text('.gm-lv-over')), 'and says the balls are in his sessions', [all.length, await g.text('.gm-lv-over')]);
    ok(!all[0].part && all.slice(1).every((x) => x.part), 'the one off the tee as a full swing, and a pitch that was only meant to go that far as a part of one', all.map((x) => [x.r.club, x.r.carry_yds, x.part]));
    ok(free(await g.itself()), 'the page is itself again', await g.itself());
    await g.act('lv-see');
    ok(await g.until(async () => new RegExp(`${all.length} shots`).test(await g.text('#view-sessions'))) && await until(() => holds(onPage(h, 'gus'), all), 9000) && onPage(h, 'gus').shots.filter((x) => x.partial).length === all.length - 1, 'See them opens the day’s session, which is in his account', onPage(h, 'gus').shots);
    ok(await g.click('nav.tabs [data-tab="stats"]') && !(await g.p.evaluate(() => document.querySelector('#view-stats').hidden)), 'and he can go anywhere on it');
    await g.done();
  },

  // Gus, Nate and Leo in front of one screen, a shot each: off the tee in order, then whoever's furthest from the hole
  'a game together, a shot each': async (browser) => {
    const g = await open(browser, { step: true, last: { one: 3 }, full: false }), on = () => g.text('.sm-who [aria-pressed="true"] .n'), up = async (id) => (await whose(g)) === id && /hit your/i.test(await g.foot());
    const card = async (id) => (await g.match()).players.find((p) => p.id === id).round.cards[0], far = async () => furthest(await g.match()).id, names = () => g.text('.sm-who'), name = (id) => NAMES[id];
    const turn = async (id) => { if (!(await up(id))) { await g.until(async () => new RegExp(`${name(id)}(’s up next| goes again)`).test(await g.foot())); await g.act('sm-go'); await g.run(2); } return g.until(() => up(id)); };
    await pickHere(g, ['u-nate', 'u-leo']);
    ok(/a shot each: Gus, then Nate, then Leo off the tee, then whoever’s furthest from the hole\./.test(await g.text('#tgBox')) && (await g.text('#tgGo')) === 'Tee off together', 'picked, it says who goes in what order', [await g.text('#tgBox'), await g.text('#tgGo')]);
    await g.act('tg-start');
    await g.p.waitForSelector('#game', { timeout: 30000 }); await g.skip(); await g.run(2);
    await g.watch('screen');
    ok(await g.until(g.big, 15000), 'the big screen opens for the first player');
    ok((await up('u-gus')) && /^Gus, hit your/.test(await g.foot()) && !(await g.has('.sm-who')) && (await g.text('[data-action="sm-who"]')) === 'Switch player', 'Gus’s up, with a button to switch to somebody else', [await g.text('.gm-status'), await g.foot()]);
    await sizes(g, 'whose turn it is');
    await g.act('sm-who');
    ok((await on()) === 'Gus' && (await names()) === 'GusOn teeNateOn teeLeoOn tee', 'which has everybody’s name on it', await names());
    await sizes(g, 'everybody’s names');
    await g.act('sm-who');
    ok(!(await g.has('.sm-who')) && (await up('u-gus')), 'another tap puts them away, and it’s still Gus’s turn', await g.foot());
    await g.hit(90, 'u-gus'); await g.down();
    ok(await g.until(async () => /Nate’s up nextOn the tee\. The next ball is Nate’s\./.test(await g.foot())) && (await on()) === 'Nate' && /Gus\d+ yds · 1 stroke/.test(await names()) && !(await g.has('.sm-foot [data-action="sm-stay"]')), 'his ball down, it says who’s next, and how far he has left', await g.foot());
    await sizes(g, 'between turns');
    // one taken back is hit again by the same player
    await g.act('sm-back'); await g.run(2);
    ok((await whose(g)) === 'u-gus' && /Shot 1/.test(await g.text('.gm-status')) && (await g.log('u-gus'))[0].back && !(await card('u-gus')).strokes, 'a ball taken back is hit again by the same player', await g.text('.gm-status'));
    await g.hit(90, 'u-gus'); await g.down();
    const t = await g.until(() => up('u-nate'), 12000);
    ok(t > 2500 && t < 9000 && (await g.big()), 'then it’s Nate’s turn by itself, after 5 seconds', t);
    ok(!(await g.has('.sm-nums')) && (await g.has('.sm-back[data-action="sm-back"]')) && (await g.has('[data-action="sm-who"]')), 'without Gus’s numbers on it; Gus’s can still be taken back, and he can still be switched');
    // a ball hit before it's gone on is the next player's
    await g.hit(120, 'u-nate'); await g.down();
    ok(await g.until(async () => /Leo’s up next/.test(await g.foot())), 'Nate’s down: Leo’s next, with everybody to tee off first', await g.foot());
    await g.screen('show', g.ball(131));
    ok(await g.until(async () => (await card('u-leo')).strokes === 1, 12000) && (await g.log('u-leo')).length === 1 && (await g.log('u-nate')).length === 1, 'a ball hit before the 5 seconds are up is Leo’s', [await g.log('u-leo'), await g.log('u-nate')]);
    await g.down();
    ok(await g.until(async () => /Gus’s up next(In|On) .*\d+ yds to the pin, the furthest away\. The next ball is Gus’s\./.test(await g.foot())) && (await far()) === 'u-gus', 'then it’s Gus’s, who has the farthest to go', [await g.foot(), (await g.match()).players.map((p) => p.round.cards[0].shots.map((s) => s.left))]);
    // taken back once it's the next one's turn
    await turn('u-gus');
    await g.act('sm-back'); await g.run(2);
    ok((await whose(g)) === 'u-leo' && !(await card('u-leo')).strokes && (await g.log('u-leo'))[0].back, 'Leo’s, taken back after that, is Leo’s to hit again', await g.text('.gm-status'));
    await g.hit(128, 'u-leo'); await g.down();
    // still the furthest after his next one: he goes again, and it says so, or somebody else would hit
    await turn('u-gus');
    await g.hit(9, 'u-gus'); await g.down();
    ok(await g.until(async () => /Gus goes again.*the furthest away\. The next ball is Gus’s\./.test(await g.foot())) && (await far()) === 'u-gus' && (await on()) === 'Gus', 'hit a short one and he’s the furthest still: it says he goes again', await g.foot());
    await sizes(g, 'the same one again');
    ok(await g.until(() => up('u-gus'), 12000) && (await g.has('.sm-nums')), 'and it’s his turn by itself, with his last one’s numbers up', await g.foot());
    // he can't hit just now: Switch player, a name, and the others go on without him
    await g.act('sm-who');
    ok(!(await g.has('.sm-nums')) && /Gus\d+ yds · 2 strokes/.test(await names()), 'Switch player has everybody’s names, and how far each has left', await names());
    await sizes(g, 'who to switch to');
    await g.click('.sm-who [data-v="u-nate"]'); await g.run(2);
    ok(await g.until(() => up('u-nate')) && !(await g.has('.sm-who')), 'a tap on Nate’s name and it’s Nate’s turn', await g.text('.gm-status'));
    await g.hit(8, 'u-nate'); await g.down();   // (short of the green)
    ok(await g.until(async () => /(Leo’s up next|Nate goes again)/.test(await g.foot())) && /GusSkipped · 2 strokes/.test(await names()) && (await far()) === 'u-gus', 'and then one of the other two, though Gus has the farthest to go: he’s skipped', [await g.foot(), await names()]);
    await sizes(g, 'somebody skipped');
    await g.click('.sm-who [data-v="u-gus"]'); await g.run(2);
    ok(await g.until(() => up('u-gus')), 'a tap on his name brings him back', await g.text('.gm-status'));
    await g.act('sm-who');
    ok(!/Skipped/.test(await names()) && /Gus\d+ yds/.test(await names()), 'with nobody else skipped for it', await names());
    await g.act('sm-who');
    // out of the big screen, a ball's still the one's whose turn it is
    await g.act('sm-close'); await g.run(2);
    ok((await g.text('.gm-who')) === 'Gus' && /Whose turnTap a name to switch ?Gus\d+ yds/.test(await g.text('.gm-controls')) && /Ready/.test(await g.card()), 'closed, the page has everybody’s names to switch to as well, and it’s still reading', await g.text('.gm-controls'));
    const was = (await g.log('u-gus')).length;
    await g.screen('show', g.ball(21));
    ok(await g.until(async () => (await card('u-gus')).strokes === 3, 12000) && (await g.log('u-gus')).length === was + 1, 'and the next ball is Gus’s there too', [(await card('u-gus')).strokes, await g.text('.gm-who')]);
    await g.done();
  },

  'a game together, to the end': async (browser) => {
    const h = hub({ share: 'change' }), g = await open(browser, { step: true, last: { one: 3 }, world: h });
    await pickHere(g, ['u-nate', 'u-leo']);
    await g.act('tg-start');
    await g.p.waitForSelector('#game', { timeout: 30000 }); await g.skip(); await g.run(2);
    await g.watch('screen');
    await g.until(g.big, 15000);
    const order = await playOn(g, /See the results/), m = await g.match(), cards = m.players.map((p) => p.round.cards[0]);
    ok(/See the results/.test(await g.foot()) && order.slice(0, 3).join() === 'u-gus,u-nate,u-leo' && cards.every((c) => c.done && c.shots.some((x) => x.kind === 'putt')), 'everybody off the tee, then on until everyone’s in, their putts counted on their own turn', [order, await g.foot(), cards.map((c) => c.shots.map((x) => x.kind || x.club))]);
    ok(!order.nearer.length, 'and never a turn for anybody when somebody else had farther to go', order.nearer);
    ok(await g.until(async () => !(await g.big()) && /Play again/.test(await g.text('#view-game')), 14000) && free(await g.itself()), 'then the results, out of the big screen', await g.itself());
    const [a, b, c] = [await g.log('u-gus'), await g.log('u-nate'), await g.log('u-leo')];
    ok(a.length && b.length && c.length && a.concat(b, c).every((x) => x.played && x.in) && new RegExp(`Balls in everyone’s sessions: Gus ${a.length}, Nate ${b.length} and Leo ${c.length}\\.`).test(await g.text('.gm-lv-over')), 'each player’s shots are his own, and the results say they’re in everyone’s sessions', [a.length, b.length, c.length, await g.text('.gm-lv-over')]);
    await g.snap('together-over');
    const mark = (c) => { const d = c.score - c.par; return `${c.score} ${d < -1 ? 'eagle' : d < 0 ? 'birdie' : d > 1 ? 'double' : d ? 'bogey' : 'par'}`; }, marks = await g.p.evaluate(() => Array.from(document.querySelectorAll('.tg-over .tg-card tbody td .bk-s, #view-game .tg-sc tbody td .bk-s'), (e) => e.textContent + ' ' + e.className.replace('bk-s ', '')));
    ok(marks.length >= 3 && marks.slice(0, 3).join() === cards.map(mark).join(), 'on the card, a circle round a birdie and a square round a bogey, two past that', [marks, cards.map(mark)]);
    // onto each player's own page, from this phone (they've shared theirs with him)
    const all = () => holds(onPage(h, 'gus'), a) && holds(onPage(h, 'nate'), b) && holds(onPage(h, 'leo'), c);
    const three = ['gus', 'nate', 'leo'], saves = (id) => h.puts.filter((x) => x.id === id).length;
    ok(await g.until(all, 20000) && h.puts.every((x) => x.by === 'gus') && three.every((id) => !trouble(onPage(h, id))), 'and each of them has every one in their own account, with its own numbers', [h.puts, three.map((id) => trouble(onPage(h, id)))]);
    ok(three.every((id) => (h.file(id).game_rounds || []).length === 1 && h.file(id).game_rounds[0].how.join() === 'live') && three.every((id) => saves(id) >= 1 && saves(id) <= 2), 'and their round, in two saves each at most: it goes first, and the balls once the results are up', [three.map(saves), three.map((id) => h.file(id).game_rounds)]);
    await g.act('lv-see');
    ok(new RegExp(`${a.length} shots?`).test(await g.text('#view-sessions')) && !(await g.has('.lv-save')), 'See yours opens his, and there’s nothing to look over', (await g.text('#view-sessions')).slice(0, 200));
    await g.done();
  },

  // Nate and Leo hit real balls in front of this screen; Ray plays the same game at home (his phone's part is played by the engine)
  // the target game (README, "The target game"): a ball each, hands free, to the end and on to another
  'at targets, a ball each': async (browser) => {
    const h = hub({ share: 'change' }), g = await open(browser, { full: false, world: h }), me = async () => (await g.kept('u-gus.targets')) || {}, game = async () => TR.readGame((await me()).game), up = (x) => ({ p: x.players[TR.turn(x)], t: TR.call(x, TR.turn(x)) });
    let asks = 0; g.p.on('dialog', (d) => { asks++; d.accept(); });
    await g.act('gm-where', '[data-v="targets"]');
    await g.p.waitForSelector('[data-action="tr-start"]', { timeout: 20000 });
    await pickHere(g, ['u-leo']);
    await g.act('tr-set', '[data-v="live"]'); await g.act('tr-set', '[data-k="balls"][data-v="5"]');
    ok(/a ball each: Gus, then Leo\./.test(await g.text('#tgBox')) && (await g.text('#tgGo')) === 'Start the game', 'picked, it says who goes in what order', [await g.text('#tgBox'), await g.text('#tgGo')]);
    await g.act('tr-start');
    await g.p.waitForSelector('#game.tgt');
    let x = await game(), n = up(x);
    ok(x.players.map((p) => p.name).join() === 'Gus,Leo' && x.balls === 5 && (await g.text('#trTop')) === `Gus${n.t.yds} yards Ball 1 of 5 · 0 points`, 'the first target’s up, and whose it is', [n, await g.text('#trTop')]);
    await g.watch('screen');
    ok(await g.until(() => g.big(), 20000) && await g.until(async () => /^Ready/.test(await g.word())), 'the numbers found, the range fills the screen by itself', [await g.word(), await g.text('#gmLv')]);
    ok(new RegExp(`^Gus first, ${n.t.yds} yards, [a-z0-9 ]+\\.$`).test(await g.said()), 'and it says what he’s hitting at, and what with', await g.said());
    // Hits one for whoever's up, this far past their target: what it counted as, and who's next.
    const go = async (by) => {
      const was = await game(), i = TR.turn(was), t = TR.call(was, i), p = was.players[i], l = await g.hit(t.yds + by, p.id);
      if (!l) return null;
      await g.until(async () => (await game()).players[i].hit.length > p.hit.length, 6000); await g.p.waitForTimeout(150);
      const now = await game(), b = now.players[i].hit[p.hit.length], s = b && TR.score(t, t.x + (b.long * t.x + b.right * t.z) / t.yds, t.z + (b.long * t.z - b.right * t.x) / t.yds), next = now.over ? null : up(now);
      ok(b && b.t === t.i && b.kind === 'live' && Math.abs(b.long - (+l.b.carry - t.yds)) < 0.3 && b.right > 0 && b.right < 7 && b.pts === s.pts, `${p.name}’s ball counts once, for where it came down`, { b, s, shown: l.b });
      ok((await g.text('.gm-msg')).startsWith(`${p.name} · ${TR.ballSay(b)[0]}`) && (await g.said()).startsWith(TR.speakBall(b)), 'it says what it’s worth, there and out loud', [await g.text('.gm-msg'), await g.said()]);
      if (next) ok(new RegExp(` ${next.p.name}, ${next.t.yds} yards, [a-z0-9 ]+\\.$`).test(await g.said()) && (await g.text('.gm-status')).startsWith(`${next.p.name} · Ball ${next.p.hit.length + 1} of 5`) && new RegExp(`^${next.p.name}, hit your .* at the ${next.t.yds}\\.`).test(await g.text('.sm-hint')), 'and who’s next, what at and what with', [await g.said(), await g.text('.gm-status'), await g.text('.sm-hint')]);
      return { p, t, b, l, now };
    };
    const a = await go(-1), b = await go(-7);
    ok(a && b && a.p.id === 'u-gus' && b.p.id === 'u-leo' && a.b.ring > 1, 'a ball each, in turn', [a && a.b, b && b.b]);
    ok((await g.text('.sm-who')) === `Gus${a.b.pts}Leo${b.b.pts}`, 'with everybody’s points along the foot', await g.text('.sm-who'));
    await sizes(g, 'at targets');
    // a part swing at a near one is marked as one in his shots
    const marks = (await g.log('u-gus')).concat(await g.log('u-leo'));
    ok(marks.every((q, i) => !!q.part === ([a, b][i].t.yds === 50)), 'a part swing at a near target’s marked as one in his shots, and a full one isn’t', marks.map((q) => [q.r.club, q.r.carry_yds, q.part]));
    // out of turn: whoever's tapped is up, and then it's whoever's hit the fewest
    await g.act('tr-up', '[data-v="1"]');
    ok(/^Leo · Ball 2 of 5/.test(await g.text('.gm-status')) && /^Leo, \d+ yards/.test(await g.said()), 'somebody goes out of turn: a tap on his name', [await g.text('.gm-status'), await g.said()]);
    const c = await go(2);
    ok(c && c.p.id === 'u-leo' && up(c.now).p.id === 'u-gus', 'his ball, and then it’s back to whoever’s had fewer', c && c.now.players.map((p) => p.hit.length));
    // one taken back: it's hit again, and stays in his shots
    await g.act('sm-back'); await g.p.waitForTimeout(150);
    x = await game();
    ok(x.players[1].hit.length === 1 && up(x).p.id === 'u-leo' && up(x).t.i === c.t.i && (await g.log('u-leo')).length === 2 && /^Taken back ?Leo, hit it again\./.test(await g.text('.gm-msg')), 'one taken back’s hit again at the same target, and is still in his shots', [x.players.map((p) => p.hit.length), await g.text('.gm-msg')]);
    // another club, and less said
    await g.act('sm-panel'); await g.act('co-say', '[data-v="next"]');
    ok(/Out loud.*Points ?Player ?Points ?On target ?(Gus|Leo)/.test(await g.text('#smPanel')), 'the panel has the points, and how much it says', await g.text('#smPanel'));
    await g.act('sm-panel');
    const was = await g.text('.sm-hint');
    await g.act('sm-club', '[data-d="1"]');
    ok(await g.text('.sm-hint') !== was, 'another club’s a tap away', [was, await g.text('.sm-hint')]);
    const said = (await g.p.evaluate(() => window.__said)).length, y = await game(), i = TR.turn(y), d = await g.hit(TR.call(y, i).yds + 3, 'u-leo');
    await g.until(async () => (await game()).players[1].hit.length === 2, 6000); await g.p.waitForTimeout(150);
    ok(d && /^Gus, \d+ yards/.test((await g.p.evaluate(() => window.__said)).slice(said).join(' | ')), 'with only what’s next said, that’s all that is', (await g.p.evaluate(() => window.__said)).slice(said));
    await g.act('sm-panel'); await g.act('co-say', '[data-v="all"]'); await g.act('sm-panel');
    // to the end
    for (let k = 0; k < 9 && !(await game()).over; k++) if (!(await go([1, -4, 6, -2][k % 4]))) break;
    x = await game();
    const end = TR.title(x);
    ok(x.over && x.players.every((p) => p.hit.length === 5) && (await g.text('.sm-done .big')) === end && (await g.said()).endsWith(TR.speakOver(x)) && await g.big(), 'five each, and it says how it came out, there and out loud', [end, await g.text('.sm-done'), await g.said()]);
    await sizes(g, 'the target game is over');
    const had = (await g.log('u-gus')).length + (await g.log('u-leo')).length, one = x.players[TR.last(x).i].id;
    await g.hit(88, one); await g.p.waitForTimeout(300);
    ok((await game()).players.every((p) => p.hit.length === 5) && (await g.log('u-gus')).length + (await g.log('u-leo')).length === had + 1 && /didn’t count: the game’s over/.test(await g.text('.toast')), 'a ball after that counts for nothing, and is kept', await g.text('.toast'));
    await g.act('tr-again'); await g.p.waitForTimeout(200);
    x = await game();
    ok(!x.over && !TR.count(x) && x.players.length === 2 && await g.big() && /^Gus first, \d+ yards/.test(await g.said()), 'the same again’s one tap, with the screen still full', [await g.said(), TR.count(x)]);
    await go(0);
    await g.act('sm-close'); await g.p.waitForTimeout(100);
    ok(free(await g.itself()) && /Whose turn, and the points/.test(await g.text('.gm-controls')), 'closed, the page is itself again', await g.itself());
    await g.act('tr-quit'); await g.p.waitForTimeout(100);
    ok(asks === 1 && /^Game ended ?Stopped early: .* (was ahead|were level)/.test(await g.text('#view-game')) && (await me()).history.length === 2, 'ended early, after asking, it says how it stood', [asks, (await g.text('#view-game')).slice(0, 120)]);
    // the balls are in everybody's sessions, as after a round; and the course is where he left it
    const mine = await g.log('u-gus'), his = await g.log('u-leo');
    ok(mine.concat(his).every((x) => x.in) && /^The ball you hit is in your sessions\. See it$/.test(await g.text('.gm-lv-over')), 'with everyone’s balls in their sessions: one of his in this game', [mine.length, his.length, await g.text('.gm-lv-over')]);
    await g.snap('targets-over');
    ok(await g.until(() => holds(onPage(h, 'gus'), mine) && holds(onPage(h, 'leo'), his), 20000) && onPage(h, 'leo').shots.filter((x) => x.note === 'Taken back in the game').length === 1, 'every one, with a note on the one that was taken back', [mine.length, onPage(h, 'gus').shots.length, his.length, onPage(h, 'leo').shots]);
    await g.act('gm-where', '[data-v="course"]');
    ok(await g.until(() => g.has('[data-action="tg-start"]')) && !(await g.has('.tr-over')), 'back on a course, its set-up’s there, with the same two picked', (await g.text('#view-game')).slice(0, 200));
    await g.click('nav.tabs [data-tab="stats"]'); await g.click('#subTabs [data-tab="sessions"]');
    ok(!(await g.has('.lv-save')) && new RegExp(`${mine.length} shots`).test(await g.text('#view-sessions')), 'and his Sessions has the day, with nothing to look over', (await g.text('#view-sessions')).slice(0, 300));
    await g.done();
  },

  // and by himself on a phone: a swing on the page, a ball typed in, the rest of it another time, and the games before
  'at targets, on a phone': async (browser) => {
    const g = await open(browser, { w: 390, h: 844, share: false, step: true }), me = async () => (await g.kept('u-gus.targets')) || {}, game = async () => TR.readGame((await me()).game);
    let asks = 0; g.p.on('dialog', (d) => { asks++; d.accept(); });
    await g.act('gm-where', '[data-v="targets"]');
    await g.p.waitForSelector('[data-action="tr-start"]', { timeout: 20000 });
    await g.act('tr-set', '[data-v="meter"]');
    await g.act('tr-start'); await g.run(2);
    const tap = () => g.p.evaluate(() => document.querySelector('#gmMeter').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })));
    await tap(); await g.run(18); await tap(); await g.run(14); await tap(); await g.run(6);
    ok(/^(The shot from|Where the ball)/.test(await g.p.getAttribute('.gm-canvas', 'aria-label')) && await g.has('.card.game.air') && !(await g.has('.gm-clip:not([hidden])')), 'a swing on the meter sends it straight off, with no close-up', await g.p.getAttribute('.gm-canvas', 'aria-label'));
    ok(await g.until(async () => /^Where the ball/.test(await g.p.getAttribute('.gm-canvas', 'aria-label')), 20000), 'followed to the target', await g.p.getAttribute('.gm-canvas', 'aria-label'));
    await g.down();
    let x = await game();
    ok(TR.count(x) === 1 && x.players[0].hit[0].kind === 'meter' && (await g.text('#trTop')).endsWith(`Ball 2 of 10 · ${TR.pointsSay(x.players[0].hit[0].pts)}`) && !(await g.log()).length, 'it counts, the next one’s up, and it isn’t one of his shots', [x.players[0].hit, await g.text('#trTop')]);
    ok((await g.text('.gm-msg')).startsWith(TR.ballSay(x.players[0].hit[0])[0]) && !(await g.has('[data-action="tr-back"]')), 'with what it was worth, and no taking it back', await g.text('.gm-msg'));
    // real balls from here: one typed in
    await g.act('gm-mode', '[data-v="live"]'); await g.run(1);
    const t = TR.call(x, 0);
    await g.p.fill('#gmCarry', String(t.yds + 2)); await g.act('gm-live'); await g.run(4); await g.down();
    x = await game();
    ok(TR.count(x) === 2 && x.players[0].hit[1].kind === 'live' && Math.abs(x.players[0].hit[1].long - 2) < 0.3 && x.players[0].hit[1].pts === 100, 'a ball typed in counts where it came down', x.players[0].hit[1]);
    await g.act('tr-back'); await g.run(2);
    ok(TR.count(await game()) === 1, 'and can be taken back, if it was typed wrong', TR.count(await game()));
    // left, and opened again another time
    await g.p.reload(); await g.p.waitForSelector('#game.tgt', { timeout: 20000 }); await g.run(2);
    ok((await g.text('#trTop')).startsWith(`${t.yds} yards Ball 2 of 10`), 'opened again, it’s where he left it', await g.text('#trTop'));
    await g.act('tr-quit'); await g.p.waitForTimeout(100);
    ok(asks === 1 && /^Game ended ?\d+ points from 1 ball/.test(await g.text('#view-game')), 'ended early, after asking', (await g.text('#view-game')).slice(0, 90));
    await g.act('tr-setup'); await g.p.waitForTimeout(100);
    ok(/Games before/.test(await g.text('#fold-tr-past')) && await g.click('#fold-tr-past:not([open])>summary'), 'it’s in the games before', await g.text('#fold-tr-past'));
    await g.p.waitForTimeout(100);
    await g.act('tr-erase'); await g.p.waitForTimeout(100);
    ok(asks === 2 && !(await g.has('#fold-tr-past')) && !(await me()).history, 'which can be erased, after asking', [asks, await me()]);
    await g.done();
  },

  'a game online, from the range': async (browser) => {
    const h = hub({ share: 'change' }), { people: [, ray] } = await together(h, ['nate', [RAY, stranger(RAY.name)]]);
    h.change('nate', (d) => d.sessions.push(again(d, '2026-12-27')));   // (a day at the range since he joined, which the others haven't got)
    const g = await open(browser, { step: true, player: 'nate', last: { one: 3 }, world: h });
    await pickOnline(g, ray, ['u-leo']);
    ok((await g.text('.og-ready [data-action="og-mode"][aria-pressed="true"]')) === 'From the range', 'the game’s ready, with real balls', await g.text('.og-ready'));
    await g.act('og-play');
    await g.p.waitForSelector('#game', { timeout: 30000 }); await g.skip(); await g.run(2);
    const game = [...h.g.docs.entries()].find(([n]) => /\/games\//.test(n)), id = game[0].split('/games/')[1], f = (k) => { const x = h.g.docs.get(game[0]).fields[k]; return x ? Object.values(x)[0] : undefined; };
    const seats = [0, 1, 2].map((k) => f('n' + k)), card = (n) => (GROUP.readCard(f('c' + seats.indexOf(n))).h[0] || {});
    await g.watch('screen');
    ok(await g.until(g.big, 15000) && (await whose(g)) === 'u-nate' && (await g.act('sm-who')) && (await g.text('.sm-who')) === 'NateOn teeLeoOn tee', 'the big screen opens for Nate, with who’s here to switch to', await g.text('.sm-who'));
    await g.act('sm-who');
    await g.hit(120, 'u-nate'); await g.down();
    ok(await g.until(async () => /Leo’s up next/.test(await g.foot())), 'Leo’s next: Ray, at home, isn’t waited for', await g.foot());
    ok(await g.until(() => card('Nate').s === 1 && !card('Nate').d, 9000), 'his stroke goes up', [seats, f('c0'), f('c1'), f('c2')]);
    await g.act('sm-go'); await g.run(2);
    // Ray, at home, meanwhile
    await ray.acc.play(id, { ['c' + seats.indexOf('Ray')]: JSON.stringify({ t: Date.now(), on: 3, h: [{ n: 3, s: 2 }] }) });
    await g.click('.sm-pill');
    ok(await g.until(async () => { if (!/2…/.test(await g.text('#smPanel .tg-card'))) { await g.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await g.act('sm-panel'); await g.click('.sm-pill'); return false; } return true; }, 9000) && (await g.big()), 'his strokes so far are on the card here, and the hole that’s up is left alone', await g.text('#smPanel'));
    await g.snap('online-card');
    await g.act('sm-panel');
    const order = await playOn(g, /See how everyone’s doing/);
    ok(/See how everyone’s doing/.test(await g.foot()) && order[0] === 'u-leo' && order[1] === 'u-nate' && /Ray 2 strokes|Ray to play/.test(await g.text('.sm-all')), 'both done, a shot each, with Ray still playing', [order, await g.foot()]);
    await g.snap('online-both-done');
    ok(await g.until(async () => !(await g.big()) && /Everyone here’s finished/.test(await g.text('#view-game')) && /Still playing: Ray/.test(await g.text('#view-game')), 14000) && free(await g.itself()), 'then who’s still playing, out of the big screen', [await g.text('#view-game'), await g.itself()]);
    const all = (await g.log('u-nate')).concat(await g.log('u-leo'));
    ok(await g.until(() => card('Nate').d === 1 && card('Leo').d === 1, 9000), 'both of their cards go up', [seats, f('c0'), f('c1'), f('c2')]);
    // (a shot's numbers together, each on its own: one of them alone can turn up in a time or a game's letters. The copy of his clubs
    // and past range shots, which the others are meant to have, is gone through a shot at a time for one of today's: with hundreds of
    // numbers in it, two of a ball's could be there by luck, and his chart's own fields have "speed" in their names)
    const has = (body, v) => new RegExp(`(^|[^\\d.])${String(v).replace('.', '\\.')}(?![\\d.])`).test(body), copied = (body) => /\\"sessions\\":/.test(body);
    const told = g.up.filter(([, , body]) => !ballFor(body) && (/data:image/i.test(body) || (copied(body)
      ? (body.match(/\[[^[\]]*\]/g) || []).some((row) => all.some((x) => ['carry_yds', 'ball_speed_mph', 'launch_deg'].every((k) => has(row, x.r[k]))))
      : /speed|launch|smash/i.test(body) || all.some((x) => has(body, x.r.ball_speed_mph) && has(body, x.r.launch_deg)))));
    ok(g.up.some(([, , body]) => copied(body)), 'the copy of his clubs and shots went up once his newest data were in', g.up.map((x) => x[2].length));
    ok(g.up.length > 0 && all.length > 1 && all.every((x) => x.r.ball_speed_mph > 0 && x.r.launch_deg > 0) && !told.length, 'with only the strokes: no picture, and none of the launch monitor’s other numbers', [all.length, told.map((x) => x[2].slice(0, 300))]);
    await ray.acc.play(id, { ['c' + seats.indexOf('Ray')]: JSON.stringify({ t: Date.now(), on: 3, h: [{ n: 3, s: 2, d: 1, p: 1, pin: 6 }] }) });
    ok(await g.until(async () => { await g.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); return /Ray wins/.test(await g.text('#view-game')); }, 9000), 'and who won, once he’s done', await g.text('#view-game'));
    ok(/Balls in everyone’s sessions: Nate \d+ and Leo \d+\./.test(await g.text('.gm-lv-over')) && (await g.log('u-nate')).concat(await g.log('u-leo')).every((x) => x.played && x.in), 'with both players’ shots in their sessions', await g.text('.gm-lv-over'));
    await g.done();
  },

  // the same, started by Ray, who ends it (and then one he's alone on this screen for, whose hole goes on by itself)
  'a game online, ended from home': async (browser) => {
    const h = hub(), { gid, people: [nate, ray] } = await together(h, ['nate', [RAY, stranger(RAY.name)]]);
    const start = (holes) => ray.acc.startGame(GROUP.startOf({ course: 'harding-park', tee: 'white', label: 'Front 9', game: 'stroke', holes, seed: 7, easy: false, players: [{ uid: ray.uid, id: ray.id, name: 'Ray', strokes: 0 }, { uid: nate.uid, id: nate.id, name: 'Nate', strokes: 0 }] }), []);
    const id = await start([1, 2, 3, 4, 5, 6, 7, 8, 9]), g = await open(browser, { player: 'nate', world: h, full: false });
    ok(!!gid && await g.until(() => g.has('#view-game .og')), 'it’s waiting on the Game tab', await g.text('#view-game'));
    await g.act('og-go'); await g.act('og-mode', '[data-v="live"]'); await g.act('og-play');
    await g.p.waitForSelector('#game', { timeout: 30000 }); await g.skip();
    await g.watch('screen');
    ok(await g.until(g.big, 15000) && !/^Nate/.test(await g.text('.gm-status')), 'alone on this screen, there’s no name on it', await g.text('.gm-status'));
    await g.toGreen();
    ok(await g.until(async () => /Next: Hole 2/.test(await g.foot()), 15000), 'the hole’s over: the next one is his too', await g.foot());
    await g.act('sm-stay');
    await sizes(g, 'a hole over, online');
    await g.act('sm-go');
    ok(await g.until(async () => (await g.big()) && /hit your/i.test(await g.foot()), 14000), 'on to it', [await g.text('.gm-status'), await g.foot()]);
    ok(!!(await g.hit(171, 'u-nate')), 'and plays on');
    await g.p.waitForTimeout(400);
    await ray.acc.play(id, { over: true });
    ok(await g.until(async () => { await g.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); return !(await g.big()); }, 9000) && free(await g.itself()) && /Game ended/.test(await g.text('#view-game')), 'Ray ends it: the big screen comes down, and the page says so', [await g.text('#view-game'), await g.itself()]);
    ok(/Ray ended the game/.test(await g.text('#toast')), 'with who did', await g.text('#toast'));
    ok(await g.until(() => (h.file('nate').game_rounds || []).length === 1, 9000), 'the hole he finished goes in his rounds', h.file('nate').game_rounds);
    const [his] = h.file('nate').game_rounds || [{}];
    ok(his.scores.length === 1 && his.with.join() === 'Ray' && his.how.join() === 'live', 'with who he played with, and that it was with real balls', his);
    const all = await g.log();
    ok(all.length > 2 && all.every((x) => x.in) && new RegExp(`The ${all.length} balls you hit are in your sessions\\.`).test(await g.text('.gm-lv-over')) && await g.until(() => holds(onPage(h, 'nate'), all), 9000), 'and every ball he hit is in his sessions', [all.length, await g.text('.gm-lv-over'), onPage(h, 'nate').shots.length]);
    await g.done();
  },

  // as if a digit of it were lost in the glare on the glass
  'a carry that can’t be right': async (browser) => {
    const g = await open(browser, { w: 390, h: 844, share: false, last: { holes: 'front' } }), says = async () => /doesn’t go with the other numbers/.test(await g.foot());
    const odd = (yds) => { const b = g.ball(yds); return Object.assign(b, { carry: b.carry.slice(1) }); };
    await g.begin();
    await g.screen('show', odd(156));
    await g.watch('camera');
    ok(await g.until(g.big, 15000) && await g.until(says), 'on the screen as it starts: it says so', await g.foot());
    ok(await g.hit(161) && (await g.round()).cards[0].shots.length === 1, 'and the next ball is a new one, so it plays by itself');
    await g.p.waitForTimeout(400);
    const n = (await g.log()).length, b = odd(151);
    await g.screen('show', b);
    ok(await g.until(says), 'after a shot: it says so', await g.foot());
    let steady = true;
    for (let i = 0; i < 15; i++) { await g.p.waitForTimeout(200); steady = steady && (await says()) && (await g.word()) === 'Ready'; }
    ok((await g.log()).length === n && steady, 'nothing’s played, and it waits for the next ball, saying so all the while', [(await g.log()).length - n, await g.foot(), await g.word()]);
    await g.click('.sm-pill');
    ok((await g.text('#smPanel')).indexOf(`Carry${b.carry} yds`) > 0, 'what it read is there to check against the screen', await g.text('#smPanel'));
    await g.click('.sm-pill');
    ok(await g.hit(118), 'which plays');
    await g.done();
  },

  'marking the numbers by hand': async (browser) => {
    // names it can't know
    const tiles = [['carry', 'VUELO', ''], ['total', 'TODO', ''], ['side', 'LADO', ''], ['speed', 'BOLA', ''], ['launch', 'SALIDA', ''], ['apex', 'ALTO', '']];
    const g = await open(browser, { w: 1100, h: 900, tiles, full: false });
    await g.begin();
    ok(await g.p.evaluate(() => !!document.querySelector('#gmCarry').offsetParent), 'the form to type a shot in is out before it starts');
    await g.screen('show', { carry: '121.4', total: '127.9', side: '3.1 L', speed: '92.6', launch: '18.4', apex: '58' });
    await g.watch('screen');
    ok(await g.until(async () => /Looking/.test(await g.card())) && await g.p.evaluate(() => { const d = document.querySelector('.gm-lv-type'); return !!d && !d.open; }), 'it looks for the numbers, with the form folded away', await g.card());
    ok(await g.until(() => g.has('[data-action="lv-mark"]'), 14000), 'after a while it offers to have them marked');
    await g.act('lv-mark');
    await g.p.waitForSelector('#lvMark');
    const names = { carry: 'Carry', total: 'Total', side: 'Side', speed: 'Ball speed', launch: 'Launch', apex: 'Height' }, chip = (id) => g.text(`[data-action="lv-pick"][data-id="${id}"]`);
    const box = async (id, txt) => {
      const i = Object.keys(names).indexOf(id);
      await g.act('lv-pick', `[data-id="${id}"]`);
      const r = await g.p.locator('#lvCanvas').boundingBox(), k = r.width / 1280, tx = 54 + (i % 3) * 415, ty = 268 + Math.floor(i / 3) * 345;
      const w = await g.p.evaluate((s) => { const x = document.createElement('canvas').getContext('2d'); x.font = '700 78px "Liberation Sans", Arial, sans-serif'; return x.measureText(s).width; }, txt);
      await g.p.mouse.move(r.x + (tx - 10) * k, r.y + (ty - 66) * k); await g.p.mouse.down();
      await g.p.mouse.move(r.x + (tx + w + 10) * k, r.y + (ty + 9) * k, { steps: 5 }); await g.p.mouse.up();
      await g.p.waitForTimeout(80);
      return chip(id);
    };
    for (const [id, txt, want] of [['carry', '121.4', '121.4 yds'], ['total', '127.9', '127.9 yds'], ['side', '3.1 L', '3.1 yds L'], ['speed', '92.6', '92.6 mph'], ['launch', '18.4', '18.4°'], ['apex', '58', '58 ft']]) { const got = await box(id, txt); ok(got.indexOf(want) > 0, `the ${names[id].toLowerCase()} reads as it’s boxed`, got); }
    await g.act('lv-pick', '[data-id="side"]'); await g.act('lv-unit', '[data-u="ft"]');
    ok(/3\.1 ft L/.test(await chip('side')), 'he can say it’s in feet', await chip('side'));
    await g.act('lv-unit', '[data-u="yds"]');
    await sizes(g, 'marking');
    await g.act('lv-mark-done');
    ok(await g.until(async () => /Ready/.test((await g.card()) + (await g.word()))), 'done, it’s ready');
    await g.p.waitForTimeout(1600);
    const n = (await g.log()).length;
    await g.screen('show', { carry: '141.8', total: '149.0', side: '6.2 R', speed: '103.4', launch: '16.1', apex: '70' });
    ok(await g.until(async () => (await g.log()).length > n), 'the next ball plays');
    const r = ((await g.log()).pop() || { r: {} }).r;
    ok(r.carry_yds === 141.8 && r.total_yds === 149 && r.offline_ft === 18.6 && r.ball_speed_mph === 103.4, 'with its numbers', r);
    // next time, the same boxes
    await g.p.reload(); await g.p.waitForTimeout(400);
    await g.screen('show', { carry: '141.8', total: '149.0', side: '6.2 R', speed: '103.4', launch: '16.1', apex: '70' });
    if (!(await g.has('#game'))) await g.act('gm-resume');
    await g.p.waitForSelector('#game'); await g.skip();
    await g.watch('screen');
    ok(await g.until(async () => /Ready/.test(await g.card()), 7000), 'next time his boxes are used straight away', await g.card());
    await g.act('lv-auto');
    ok(await g.until(async () => /Looking/.test(await g.card()), 3000) && !(await g.kept('live')).hand, 'until he has it find them by itself again', await g.card());
    await g.act('lv-stop');
    ok(await g.p.evaluate(() => { const c = document.querySelector('#gmCarry'); return !!c && !!c.offsetParent && !document.querySelector('.gm-lv-type'); }), 'and stopping brings the form back');
    await g.done();
  },

  'the big screen at every size': async (browser) => {
    const g = await open(browser, { w: 390, h: 844, share: false, last: { holes: 'back' }, full: false });
    await g.begin();
    await g.watch('camera');
    ok(await g.until(g.big, 15000), 'the big screen’s up');
    await sizes(g, 'on the tee');
    await g.hit(178); await g.down();
    await sizes(g, 'after a shot');
    await g.click('.sm-pill'); await g.p.waitForTimeout(100);
    ok(await g.p.evaluate(() => { const r = document.querySelector('#smPanel').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1; }), 'its card fits the screen');
    const a = await g.p.evaluate(audit, 390), here = (l) => l.filter((x) => /smPanel|gm-lv/.test(x[0]));
    ok(!here(a.small).length && !here(a.taps).length && !here(a.contrast).length, 'and is easy to read and tap', { small: here(a.small), taps: here(a.taps), contrast: here(a.contrast) });
    await g.snap('panel');
    await g.act('sm-panel');
    await g.toGreen();
    await g.act('sm-mine'); await g.p.waitForTimeout(200);
    ok(await g.has('.card.game.sim .gm-meter, .card.game.sim [data-action="gm-tapin"]'), 'he can putt it himself', await g.foot());
    await sizes(g, 'his own putt');
    // (what the last ball did can take a line more than this one, and on a phone on its side there's little room)
    await g.p.setViewportSize({ width: 844, height: 390 }); await g.p.waitForTimeout(300);
    const low = await g.p.evaluate(() => {
      document.querySelector('.sim>.gm-msg').lastElementChild.textContent = 'Here it carried 113, from the rough and 13 ft uphill. It came down at about 41° on the fairway, into an upslope, and ran on 12 yds.';
      return ['.gm-msg', '.gm-hit', '.gm-src'].map((s) => Math.round(document.querySelector('.sim>' + s).getBoundingClientRect().bottom));
    });
    ok(low[0] < low[1] && low[1] < low[2] && low[2] <= 391, 'on its side, a longer message still leaves the map’s credits on the screen', low);
    await g.p.setViewportSize({ width: 390, height: 844 }); await g.p.waitForTimeout(200);
    await g.act('sm-auto');
    ok(await g.until(() => g.has('.sm-done'), 15000), 'or have it counted after all', await g.foot());
    await g.act('sm-stay');
    await sizes(g, 'the hole is over');
    await g.done();
  },

  'shots from before, and ones to look over': async (browser) => {
    const day = '2026-12-20', shot = (i, club, carry, more) => Object.assign({ id: 'x' + i, date: day, r: { time: '10:0' + i, club, carry_yds: carry, total_yds: carry + 6, ball_speed_mph: 90 + i, launch_deg: 18, apex_ft: 60, landing_deg: null, hang_time_s: null, curve_ft: null, offline_ft: 9 }, played: true }, more);
    // (two that were waiting to be added when that was his to do, and three hit with no club to be seen)
    const ask = { ask: 'club' }, h = hub(), g = await open(browser, { w: 390, h: 844, share: false, world: h, first: { 'u-gus.live': { v: 1, shots: [shot(1, '7i', 121.4), shot(2, '7i', 118.2, { part: true }), shot(3, 'PW', 81.9, ask), shot(4, 'PW', 84.4, ask), shot(5, 'PW', 88.1, ask)] } } });
    let asks = 0; g.p.on('dialog', (d) => { asks++; d.accept(); });
    ok((await g.log()).every((x) => !x.in), 'on the Game tab they wait, because a round could be going');
    await g.click('nav.tabs [data-tab="home"]');
    ok(/2 balls from the launch monitor are in your sessions now/.test(await g.text('#toast')) && /3 shots to look over/.test(await g.text('.hm-tile.on')), 'the ones that were waiting go in by themselves, and Home says there are some to look over', [await g.text('#toast'), await g.text('.hm-tile.on')]);
    ok(await until(() => onPage(h, 'gus').shots.length === 2, 9000) && onPage(h, 'gus').date === day && onPage(h, 'gus').shots.map((x) => x.club + x.carry_yds + !!x.partial).join() === '7i121.4false,7i118.2true', 'on the day they were hit, each as he’d marked it', onPage(h, 'gus'));
    await g.act('hm-after');
    await g.p.waitForSelector('#lvSave');
    ok(/Shots to look over.*couldn’t tell which club.*Dec 20, 2026.*3 shots/.test(await g.text('#lvSave')) && await g.p.evaluate(() => { const b = document.querySelector('[data-action="lv-save"]'); return b.disabled && b.textContent.trim() === 'Say which club first'; }), 'it says why, and asks which club', await g.text('#lvSave'));
    const l = await g.p.evaluate(audit, 390), here = (x) => x.filter((q) => /lvSave|lv-/.test(q[0]));
    ok(l.scroll <= 1 && !here(l.small).length && !here(l.taps).length && !here(l.contrast).length, 'the list fits the phone, and is easy to read and tap', { small: here(l.small), taps: here(l.taps), contrast: here(l.contrast), scroll: l.scroll });
    await g.snap('look-over');
    await g.p.selectOption('[data-change="lv-club"][data-id="x3"]', 'SW'); await g.p.waitForTimeout(100);
    await g.act('lv-out', '[data-id="x4"]'); await g.p.waitForTimeout(100);
    ok(/Say which club first/.test(await g.text('#lvSave')), 'one told and one left out, there’s one still to say', await g.text('#lvSave'));
    await g.p.selectOption('[data-change="lv-club"][data-id="x5"]', 'PW'); await g.p.waitForTimeout(100);
    ok(/Add all 2 to your sessions/.test(await g.text('#lvSave')), 'then they can go in', await g.text('#lvSave'));
    await g.act('lv-save');
    ok(await until(() => onPage(h, 'gus').shots.length === 4, 9000) && onPage(h, 'gus').shots.map((x) => x.club + x.carry_yds).join() === '7i121.4,7i118.2,SW81.9,PW88.1' && !trouble(onPage(h, 'gus')) && !(await g.has('#lvSave')), 'with the two from that day already, and the one he left out nowhere', [onPage(h, 'gus').shots, trouble(onPage(h, 'gus'))]);
    // and some he doesn't want
    await g.p.evaluate(() => { const k = 'golfTracker.v3.u-gus.live', l = JSON.parse(localStorage.getItem(k)) || { v: 1, shots: [] }, t = { time: '11:00', club: '7i', carry_yds: 71.2, ball_speed_mph: 71, launch_deg: 18 }; l.shots.push({ id: 'y1', date: '2026-12-21', r: t, played: true, ask: 'club' }); localStorage.setItem(k, JSON.stringify(l)); });
    await g.click('nav.tabs [data-tab="home"]'); await g.act('hm-after'); await g.p.waitForSelector('#lvSave');
    await g.act('lv-toss'); await g.p.waitForTimeout(150);
    ok(asks === 1 && !(await g.has('#lvSave')) && !(await g.log()).some((x) => x.id === 'y1') && !h.file('gus').sessions.some((x) => x.date === '2026-12-21'), 'thrown away, after asking, one’s gone and nothing’s added', [asks, await g.log()]);
    await g.done();
  }
};

module.exports = { screen };   // (scripts/scene-check.js puts the same one up in 3D)
if (require.main === module) (async () => {
  const { chromium } = require('playwright');
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch(), list = Object.keys(CHECKS).filter((k) => !process.env.ONLY || k.indexOf(process.env.ONLY) >= 0);
  const one = async () => {
    for (let name = list.shift(); name; name = list.shift()) {
      const t0 = Date.now(), me = { name, bad: 0 };
      await at.run(me, async () => { try { await CHECKS[name](browser); } catch (e) { ok(false, `stopped at ${e.message.split('\n')[0]}`, (e.stack || '').split('\n').filter((l) => /live-check/.test(l)).slice(0, 2)); } });
      console.log(`${me.bad ? '✗' : '✓'} ${name} (${Math.round((Date.now() - t0) / 1000)} s)`);
    }
  };
  try { await Promise.all([one(), one(), one(), one()]); } finally { await browser.close(); srv.kill(); }
  console.log(bad ? `\n${bad} of ${bad + good} failed` : `\n✓ all ${good} checks passed${OUT ? ` · screenshots in ${OUT}` : ''}`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
