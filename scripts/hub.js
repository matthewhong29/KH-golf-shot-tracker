// A pretend GitHub for the browser checks (photo-check.js, file-check.js, list-check.js, cards-check.js, short-check.js, home-check.js,
// live-check.js, fold-check.js, account-check.js, friends-check.js, yards-check.js): the players' data files as they are here, their versions, what was
// saved, and a switch for each way a save can fail. again() makes a day at the range out of a real one, for a check of the week's challenge (ui-check.js too).
// ours() signs a browser in as one of the family, for every check of their pages, and asking() knows what such a page asks Google as
// it opens. firebase() puts the pretend Firebase (tests/cloud.js) behind a page, and person(), stranger() and together() make the
// people who play together on it.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FILES = { dad: 'data/dad_golf_data.json', brother: 'data/brother_golf_data.json', matthew: 'data/matthew_golf_data.json' };
// h.files: each file's text and version; h.puts: the saves ({ file, message }); h.reads: each time a whole file's read
// from GitHub; h.change(pid, fn): another phone's save, fn given the file to change; h.down: no signal;
// h.conflicts: how many saves another phone gets in before (h.meanwhile(f) is what it changed).
function hub() {
  const h = { files: {}, puts: [], reads: [], down: false, conflicts: 0 };
  Object.values(FILES).forEach((f) => { h.files[f] = { text: fs.readFileSync(path.join(ROOT, f), 'utf8'), sha: 's0' }; });
  h.file = (pid) => JSON.parse(h.files[FILES[pid]].text);
  h.change = (pid, fn) => { const f = h.files[FILES[pid]], j = JSON.parse(f.text); fn(j); f.text = JSON.stringify(j, null, 2) + '\n'; f.sha += '+'; };
  h.route = async (r) => {
    const q = r.request(), m = /contents\/(data\/[\w.]+)/.exec(q.url());
    if (h.down) return r.abort('internetdisconnected');
    if (!m) return r.fulfill({ json: /contents\/data\?/.test(q.url()) ? Object.keys(h.files).map((f) => ({ path: f, name: path.basename(f), sha: h.files[f].sha })) : {} });
    const f = h.files[m[1]];
    if (!f) return r.fulfill({ status: 404, json: {} });
    if (q.method() !== 'PUT') h.reads.push(m[1]);
    if (q.method() !== 'PUT') return r.fulfill({ json: { content: Buffer.from(f.text).toString('base64'), encoding: 'base64', sha: f.sha } });
    const body = q.postDataJSON();
    if (h.conflicts) { h.conflicts--; h.meanwhile(f); f.sha = 'other' + h.conflicts; return r.fulfill({ status: 409, json: { message: 'does not match' } }); }
    if (body.sha !== f.sha) return r.fulfill({ status: 409, json: { message: 'does not match' } });
    f.text = Buffer.from(body.content, 'base64').toString('utf8'); f.sha = 's' + (h.puts.length + 1);
    h.puts.push({ file: m[1], message: body.message });
    return r.fulfill({ json: { content: { sha: f.sha } } });
  };
  // the site's own copy of a data file, as it stands there
  h.site = (r) => (h.down ? r.abort() : r.fulfill({ contentType: 'application/json', body: h.files['data/' + /(\w+_golf_data\.json)/.exec(r.request().url())[1]].text }));
  return h;
}
// A day at the range: a player's latest day of `n` balls or more, again on this date (its first n; every one, by default).
function again(file, date, n) {
  const s = file.sessions.filter((x) => (x.shots || []).length >= (n || 40)).sort((a, b) => (a.date < b.date ? -1 : 1)).pop(), id = date + '-toptracer';
  return { id, date, device: 'Toptracer Range', shot_level_data: true, shots: s.shots.slice(0, n).map((x, i) => ({ ...x, id: `${id}-${String(i + 1).padStart(3, '0')}` })) };
}
// One of the family's phones, signed in as one of them (README, "Whose page opens"): the one the address names (?player=brother; the
// site itself takes no notice of it), or whoever was before, or Dad. (A browser with nothing on it opens on the sign-in page.) The
// accounts are the pretend Firebase's, because the real one has theirs. open: nothing's put in the way of its requests here.
const GOOGLE = /\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com\//;
async function ours(ctx, open) {
  const g = require('../tests/cloud.js').cloud(), boxes = {};
  for (const [id, name] of [['dad', 'Dad'], ['matthew', 'M2'], ['brother', 'M3']]) boxes[id] = (await person(g, { name, email: `${id}@example.com`, password: 'not-a-real-one', family: id })).box;
  if (!open) await firebase(ctx, g, {});
  await ctx.addInitScript(([all, config]) => {
    const at = 'golfTracker.v3.account', who = new URLSearchParams(window.location.search).get('player');
    window.GOLF_ACCOUNTS = config;
    localStorage.setItem('golfTracker.v3.family', '1');
    if (who || !localStorage.getItem(at)) localStorage.setItem(at, JSON.stringify(all[who || 'dad']));
  }, [boxes, CONFIG]);
}
// All that such a page asks Google as it opens: that his sign-in's still good, and for his own record (it says who he plays with).
// Neither has anything else in it, so a check that nothing's sent anywhere lets these two by, and only these.
function asking(q) {
  const u = q.url(), body = q.postData() || '';
  return /^https:\/\/securetoken\.googleapis\.com\/v1\/token\?key=[\w-]+$/.test(u) ? /^grant_type=refresh_token&refresh_token=[\w-]+$/.test(body)
    : /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[\w-]+\/databases\/\(default\)\/documents:batchGet$/.test(u) && /^\{"documents":\["projects\/[\w-]+\/databases\/\(default\)\/documents\/people\/\w+"\]\}$/.test(body);
}
// A picture as a phone would send it: a JPEG with the time it was taken in it. png: its bytes; wide: how much of it, from the left,
// is in the picture. For setInputFiles.
async function jpeg(p, png, name, taken, wide = 1) {
  const b64 = await p.evaluate(async ([u, part]) => {
    const im = new Image(); im.src = u; await im.decode();
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * part); c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/jpeg', 0.92).split(',')[1];
  }, ['data:image/png;base64,' + png.toString('base64'), wide]);
  const j = Buffer.from(b64, 'base64'), x = Buffer.alloc(72);
  x.write('MM', 0, 'latin1'); x.writeUInt16BE(42, 2); x.writeUInt32BE(8, 4); x.writeUInt16BE(1, 8);
  x.writeUInt16BE(0x8769, 10); x.writeUInt16BE(4, 12); x.writeUInt32BE(1, 14); x.writeUInt32BE(26, 18);
  x.writeUInt16BE(1, 26); x.writeUInt16BE(0x9003, 28); x.writeUInt16BE(2, 30); x.writeUInt32BE(20, 32); x.writeUInt32BE(44, 36); x.write(taken + '\0', 44, 'latin1');
  const seg = Buffer.concat([Buffer.from([0xff, 0xe1, 0, x.length + 8]), Buffer.from('Exif\0\0', 'latin1'), x]);
  return { name: name + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([j.subarray(0, 2), seg, j.subarray(2)]) };
}
async function until(fn, ms = 6000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 50))) if (await fn()) return true; return false; }
// Google's addresses, answered by the pretend Firebase g (none: nothing answers). on: { offline (this phone has no signal), sent (what
// it was asked, [method, address, body] each) }.
const CONFIG = { apiKey: 'a-key-not-real', projectId: 'demo-golf' };
async function firebase(ctx, g, on) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await ctx.route(GOOGLE, async (r) => {
    const q = r.request();
    if (!g || on.offline) return r.abort('internetdisconnected');
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
    if (on.sent) on.sent.push([q.method(), q.url(), q.postData() || '']);
    try { const a = await g.fetch(q.url(), { headers: q.headers(), body: q.postData() }); await r.fulfill({ status: a.status, headers: { 'content-type': 'application/json', ...cors }, body: await a.text() }); } catch (e) { await r.abort('internetdisconnected').catch(() => {}); }
  });
}
// Somebody with an account made without the page: what a phone he's signed in on keeps (box), and the engine (acc), to do things as him
// from another one. who: { name, email, password, family }; file: his data, for somebody outside the family.
async function person(g, who, file) {
  const x = { box: null };
  x.acc = require('../js/account.js').make({ config: CONFIG, fetch: g.fetch, keep: { get: () => x.box, set: (v) => { x.box = v; } } });
  await x.acc.create(who);
  if (file) await x.acc.putFile(JSON.stringify(file), null);
  return Object.assign(x, { who, uid: x.box.uid });
}
// Data for somebody who isn't in the family: a day's shots of Dad's moved ten yards, with a goal and a note that nobody else should see.
function stranger(h, name) {
  const s = again(h.file('dad'), '2026-12-19', 30), clubs = {}, more = (y) => (y == null ? null : y + 10);
  s.shots = s.shots.map((x) => ({ ...x, carry_yds: more(x.carry_yds), total_yds: more(x.total_yds) }));
  s.shots.forEach((x) => { clubs[x.club] = require('../js/core.js').clubName(x.club); });
  return { player: { name }, clubs, baseline_session_id: null, sessions: [s], personal_goals: [{ id: 'goal-2026-12-19-1', text: 'A secret goal', source: 'me', added: '2026-12-19', done: false }], coaching_notes: ['A secret note'] };
}
// These people ([who, file] each) in one group, made by the first of them: { gid, people }.
async function together(g, h, list) {
  const GROUP = require('../js/group.js'), people = [];
  for (const [who, file] of list) people.push(await person(g, who, file));
  const say = (x, file) => { const text = GROUP.copyOf({ clubs: file.clubs, hand: 'R', equipment: file.equipment || null, chart: file.yardage_chart || null, index: null, sessions: file.sessions }); return { name: x.who.name, family: x.who.family, stamp: GROUP.stampOf(text), text }; };
  const files = list.map(([who, file]) => file || h.file(who.family)), gid = await people[0].acc.makeGroup(say(people[0], files[0]));
  for (let i = 1; i < people.length; i++) await people[i].acc.joinGroup(gid, say(people[i], files[i]));
  return { gid, people };
}
module.exports = { hub, until, jpeg, again, ours, asking, firebase, person, stranger, together, FILES, GOOGLE, CONFIG };
