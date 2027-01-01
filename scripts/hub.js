// The pretend world the browser checks run in: three made-up golfers (tests/people.js), each with an account on the pretend Firebase
// (tests/cloud.js), what was read and saved there, and a switch for each way a save can fail. ours() signs a browser in as one of them,
// for a check of anybody's own pages, and asking() knows what such a page asks Google as it opens. person(), stranger() and together()
// make somebody else, and people who play together. again() makes a day at the range out of a real one, for a check of the week's
// challenge.
'use strict';
const PEOPLE = require('../tests/people.js'), { cloud, already } = require('../tests/cloud.js');
const GOOGLE = /\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com\//;
const CONFIG = { apiKey: 'a-key-not-real', projectId: 'demo-golf' };   // (put on the page as window.GOLF_ACCOUNTS)
const PASSWORD = 'not-a-real-one', mailOf = (id) => `${id}@example.com`, NAMES = Object.fromEntries(PEOPLE.LIST.map((p) => [p.id, p.name]));
const FILE0 = /\/people\/(\w+)\/file\/0$/;
// h.g: the pretend Firebase. The three are in it, and their uids are gus, nate and leo (so their pages' ids are u-gus, u-nate and u-leo).
// h.file(id): somebody's data as they're saved there; h.change(id, fn): another phone's save, fn given the file to change; h.put(id, file):
// a whole new one; h.share(whose, who, can): whose page who can see now, to 'look' at or to 'change'; h.puts: the saves ({ id, whose they
// were, by: who saved them }); h.reads: whose data were read, each time a whole file was; h.down: no signal; h.conflicts: how many saves
// another phone gets in before (h.meanwhile(file) is what it changes); h.runs(id): who runs the site, and can let somebody new in. share: all three
// have shared their pages with each other. now: what time it is there. config: another project's settings than the made-up one's.
function hub({ share = '', now, config = CONFIG } = {}) {
  const g = cloud({ now, project: config.projectId }), h = { g, config, puts: [], reads: [], down: false, conflicts: 0, meanwhile: () => {} };
  const at = (id, i) => `projects/${config.projectId}/databases/(default)/documents/people/${id}/file/${i}`, field = (d, k) => Object.values(d.fields[k])[0];
  let saves = 0;
  h.text = (id) => { const first = g.docs.get(at(id, 0)); return first ? Array.from({ length: +field(first, 'n') }, (x, i) => field(g.docs.get(at(id, i)), 'text')).join('') : null; };
  h.file = (id) => JSON.parse(h.text(id));
  h.put = (id, j) => { const list = JSON.stringify(j).match(/[^]{1,250000}/g), stamp = 'check-' + ++saves; list.forEach((text, i) => g.put(`people/${id}/file/${i}`, Object.assign({ stamp, text }, i ? {} : { n: list.length }))); };
  h.change = (id, fn) => { const j = h.file(id); fn(j); h.put(id, j); };
  h.share = (whose, who, can) => { const made = '2026-12-30T20:00:00.000Z', name = (id) => g.users.get(id).name; g.put(`people/${whose}/viewers/${who}`, { v: 1, name: name(who), can, made, code: 'K7QM4XTP' }); g.put(`people/${who}/sees/${whose}`, { v: 1, name: name(whose), can, made }); };
  h.runs = (id) => { g.put('people/' + id, { family: 'matthew' }); g.put('site/owner', { uid: id, made: '2026-12-31T00:00:00.000Z' }); };
  PEOPLE.LIST.forEach(({ id, name }) => {
    g.users.set(id, { uid: id, email: mailOf(id), password: PASSWORD, name, sure: true, since: 0 });
    g.put('people/' + id, { v: 1, name, email: mailOf(id), sure: true, weekly: false, family: null, made: '2026-12-28T20:00:00.000Z' });
    h.put(id, PEOPLE.file(id));
  });
  if (share) PEOPLE.IDS.forEach((a) => PEOPLE.IDS.forEach((b) => { if (a !== b) h.share(a, b, share); }));
  // what a phone asks, on its way to it: { status, text }
  h.ask = async (url, headers, body) => {
    const what = url.split('?')[0].split(':').pop(), j = /^(commit|batchGet)$/.test(what) ? JSON.parse(body) : null, ids = (names) => [...new Set(names.map((n) => (FILE0.exec(n || '') || [])[1]).filter(Boolean))];
    const saved = what === 'commit' ? ids(j.writes.map((w) => w.update && w.update.name)) : [], read = what === 'batchGet' && !j.mask ? ids(j.documents) : [];
    if (saved.length && h.conflicts) { h.conflicts--; saved.forEach((id) => h.change(id, h.meanwhile)); }
    const a = await g.fetch(url, { headers, body }), text = await a.text();
    if (a.status === 200) {
      const by = saved.length && JSON.parse(Buffer.from((headers.authorization || headers.Authorization).split('.')[1], 'base64url').toString()).user_id;
      saved.forEach((id) => h.puts.push({ id, by })); h.reads.push(...read);
    }
    return { status: a.status, text };
  };
  return h;
}
// Google's addresses, answered by a pretend world h (none: nothing answers). on: { offline (this phone has no signal), lost (a request the
// signal goes for, given its body), sent (what it was asked, [method, address, body] each) }.
async function firebase(ctx, h, on = {}) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await ctx.route(GOOGLE, async (r) => {
    const q = r.request();
    if (!h || h.down || on.offline || (on.lost && on.lost(q.postData() || ''))) return r.abort('internetdisconnected');
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
    if (on.sent) on.sent.push([q.method(), q.url(), q.postData() || '']);
    try { const a = await h.ask(q.url(), q.headers(), q.postData()); await r.fulfill({ status: a.status, headers: { 'content-type': 'application/json', ...cors }, body: a.text }); } catch (e) { await r.abort('internetdisconnected').catch(() => {}); }
  });
}
// The same with nothing put between the page and the network, because a route() there turns off the browser's own cache: whatever
// the page's fetch has for Google is handed to the pretend world instead.
async function quietly(ctx, h, on = {}) {
  await ctx.exposeBinding('askPretendGoogle', async (from, url, headers, body) => {
    if (h.down || on.offline || (on.lost && on.lost(body))) return null;
    if (on.sent) on.sent.push(['POST', url, body]);
    return h.ask(url, headers, body).catch(() => null);
  });
  await ctx.addInitScript((google) => {
    const real = window.fetch.bind(window), his = new RegExp(google);
    window.fetch = (url, o = {}) => (!his.test(url) ? real(url, o) : window.askPretendGoogle(String(url), o.headers || {}, o.body || '').then((a) => { if (!a) throw new TypeError('Failed to fetch'); return new Response(a.text, { status: a.status }); }));
  }, GOOGLE.source);
}
// Somebody signed in: what a phone keeps for them (box), and the engine (acc), to do things as them from another one. who: one of the
// three (their id), or somebody new ({ name, email, password, uid }), with their data (file) if they've any.
async function person(h, who, file) {
  const x = { box: null }, one = typeof who === 'string', d = one ? { name: NAMES[who], email: mailOf(who), password: PASSWORD } : who;
  x.acc = require('../js/account.js').make({ config: h.config, fetch: h.g.fetch, keep: { get: () => x.box, set: (v) => { x.box = v; } } });
  if (!one) await already(h.g, who);
  await x.acc.signIn(d.email, d.password);
  if (file) await x.acc.putFile(JSON.stringify(file), null);
  return Object.assign(x, { who: d, uid: x.box.uid, id: 'u-' + x.box.uid });
}
// A code somebody new can make an account with: Nate runs the site, and makes one.
async function letIn(h) { h.runs('nate'); return (await (await person(h, 'nate')).acc.makeCode('join')).code; }
// A browser signed in as one of the three: the one the address names (?player=leo; the site itself takes no notice of it), or whoever was
// before, or Gus. (A browser with nothing on it opens on the sign-in page.) as: somebody else (a person). cache: the browser keeps its
// own cache (quietly).
async function ours(ctx, h = hub(), { as, cache, on } = {}) {
  const boxes = {};
  for (const id of as ? [] : PEOPLE.IDS) boxes[id] = (await person(h, id)).box;
  if (as) boxes.gus = as.box;
  await (cache ? quietly : firebase)(ctx, h, on);
  await ctx.addInitScript(([all, config]) => {
    const at = 'golfTracker.v3.account', who = new URLSearchParams(window.location.search).get('player');
    window.GOLF_ACCOUNTS = config;
    if (who || !localStorage.getItem(at)) localStorage.setItem(at, JSON.stringify(all[who] || all.gus));
  }, [boxes, h.config]);
  return h;
}
// All that such a page asks Google as it opens: that the sign-in's still good, for their own record and their own data, and whose pages
// have been shared with them. (The swing tracker asks for a piece of their data too: the last balls off a launch monitor.) None of those
// has anything else in it, so a check that nothing's sent anywhere lets them by, and only them.
function asking(q) {
  const u = q.url(), body = q.postData() || '', mine = '"projects/[\\w-]+/databases/\\(default\\)/documents/people/\\w+(/file/\\d+)?"';
  return /^https:\/\/securetoken\.googleapis\.com\/v1\/token\?key=[\w-]+$/.test(u) ? /^grant_type=refresh_token&refresh_token=[\w-]+$/.test(body)
    : /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[\w-]+\/databases\/\(default\)\/documents:batchGet$/.test(u) ? new RegExp(`^\\{"documents":\\[${mine}(,${mine})*\\](,"mask":\\{"fieldPaths":\\["n"\\]\\})?\\}$`).test(body)
      : /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[\w-]+\/databases\/\(default\)\/documents\/people\/\w+:runQuery$/.test(u) && /^\{"structuredQuery":\{"from":\[\{"collectionId":"sees"\}\],"limit":\d+\}\}$/.test(body);
}
// Data for somebody else: a day's shots of Gus's moved ten yards, with a goal and a note that nobody else should see.
function stranger(name) {
  const s = again(PEOPLE.file('gus'), '2026-12-19', 30), clubs = {}, more = (y) => (y == null ? null : y + 10);
  s.shots = s.shots.map((x) => ({ ...x, carry_yds: more(x.carry_yds), total_yds: more(x.total_yds) }));
  s.shots.forEach((x) => { clubs[x.club] = require('../js/core.js').clubName(x.club); });
  return { player: { name }, clubs, baseline_session_id: null, sessions: [s], personal_goals: [{ id: 'goal-2026-12-19-1', text: 'A secret goal', source: 'me', added: '2026-12-19', done: false }], coaching_notes: ['A secret note'] };
}
// These people (one of the three's id, or [who, file], each) in one group, made by the first of them: { gid, people }.
async function together(h, list) {
  const GROUP = require('../js/group.js'), people = [];
  for (const one of list) people.push(await (typeof one === 'string' ? person(h, one) : person(h, one[0], one[1])));
  const say = (x) => { const file = h.file(x.uid), text = GROUP.copyOf({ clubs: file.clubs, hand: 'R', equipment: file.equipment || null, chart: file.yardage_chart || null, index: null, sessions: file.sessions }); return { name: x.who.name, stamp: GROUP.stampOf(text), text }; };
  const gid = await people[0].acc.makeGroup(say(people[0]));
  for (let i = 1; i < people.length; i++) await people[i].acc.joinGroup(gid, say(people[i]));
  h.puts.length = 0;
  return { gid, people };
}
// A day at the range: somebody's latest day of `n` balls or more, again on this date (its first n; every one, by default).
function again(file, date, n) {
  const s = file.sessions.filter((x) => (x.shots || []).length >= (n || 40)).sort((a, b) => (a.date < b.date ? -1 : 1)).pop(), id = date + '-toptracer';
  return { id, date, device: 'Toptracer Range', shot_level_data: true, shots: s.shots.slice(0, n).map((x, i) => ({ ...x, id: `${id}-${String(i + 1).padStart(3, '0')}` })) };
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
// Google signs this phone out (his password was changed on another one, say), as the site notes it down; and he signs in again.
async function signedOut(p) { await p.evaluate(() => { const at = 'golfTracker.v3.account'; localStorage.setItem(at, JSON.stringify({ ...JSON.parse(localStorage.getItem(at)), refresh: '' })); }); await p.reload(); }
async function signIn(p, id) { if (!(await p.locator('#acPass').isVisible())) await p.click('#acBtn'); if (await p.locator('#acEmail').isVisible()) await p.fill('#acEmail', mailOf(id)); await p.fill('#acPass', PASSWORD); await Promise.all([p.waitForEvent('load'), p.click('#acGo')]); }
// (A page on its way to opening again can't answer just then: it's asked once more.)
async function until(fn, ms = 6000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 50))) {
    try { if (await fn()) return true; } catch (e) { if (!/because of a navigation/.test(e.message)) throw e; }
  }
  return false;
}
module.exports = { hub, until, jpeg, again, ours, signedOut, signIn, asking, firebase, person, letIn, stranger, together, GOOGLE, CONFIG, NAMES, IDS: PEOPLE.IDS };
