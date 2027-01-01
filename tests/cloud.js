// A pretend Firebase, for testing accounts without one: Google's Authentication and Cloud Firestore as far as
// js/account.js uses them, in memory, with firestore.rules's rules. tests/account.test.js uses it (and tests/weekly.test.js,
// for the weekly email's job), and scripts/account-check.js puts it behind the page in a browser. (The same tests pass
// against Google's own emulators, with the real rules: `EMULATORS=1 node tests/core.test.js`, README, "Accounts".)
'use strict';
const crypto = require('crypto');
const answer = (j, status) => new Response(JSON.stringify(j, null, 2), { status: status || 200, headers: { 'content-type': 'application/json; charset=UTF-8' } });
const no = (code, message, status) => answer({ error: Object.assign({ code, message }, status ? { status } : { errors: [{ message, domain: 'global', reason: 'invalid' }] }) }, code);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

const val = (f) => (f ? Object.values(f)[0] : undefined);
const DOCS = 'projects/demo-golf/databases/(default)/documents/';
const enc = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }]));
// Somebody whose account's there already, from before new ones took a code: { name, email, password, … } and anything
// else for their record (uid: the one to have, on the pretend one). Gives their uid.
async function already(g, o) {
  if (o.uid) g.next.push(o.uid);
  const key = '?key=a-key', q = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: o.email, password: o.password, displayName: o.name, returnSecureToken: true }) };
  const u = await (await g.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp' + key, q)).json();
  await g.put('people/' + u.localId, Object.assign({ v: 1, name: o.name, email: o.email.toLowerCase(), sure: false, weekly: false, family: null, made: '2026-12-28T20:00:00.000Z' }, o.more));
  return u.localId;
}

function cloud(o) {
  const clock = (o && o.now) || (() => Date.now()), at0 = o && o.project ? DOCS.replace('demo-golf', o.project) : DOCS, users = new Map(), docs = new Map(), passes = new Map(), mail = [], asked = [];
  let count = 0, tick = 0;
  const me = {
    users, docs, mail, asked,
    next: [],          // the uids to give whoever signs up next (none: it makes them up)
    down: false,       // no signal: nothing gets through
    full: false,       // the day's free use is spent
    unset: false,      // Email/Password isn't switched on in the console
    old: false,        // the rules published are the ones from before a new account took a code, and pages could be shared
    soon: false,       // an email's only just gone out: it won't send another yet (the real one waits about a minute)
    service: null,     // a service account that can read everything, as the weekly email's job has: { email, key (its public half), role }
    byEmail: (email) => [...users.values()].find((u) => u.email === String(email).toLowerCase()) || null,
    inbox: async () => mail,
    person: async (uid) => { const d = [...docs.entries()].find(([n]) => n.endsWith('/people/' + uid)); return d ? Object.fromEntries(Object.entries(d[1].fields).map(([k, f]) => [k, val(f)])) : null; },
    records: async () => [...docs.keys()].map((n) => n.split('/documents/')[1]).sort(),
    wipe: async () => { [users, docs, passes].forEach((m) => m.clear()); mail.length = 0; },
    // (as somebody signed in to the console could: past the rules)
    put: async (path, o2) => { const at = stamp(), was = docs.get(at0 + path); docs.set(at0 + path, { fields: Object.assign({}, was && was.fields, enc(o2)), at, made: (was || {}).made || at }); },
    // Tapping the link in an email: it confirms the address, or sets a new password.
    tap(m, password) {
      const u = me.byEmail(m.to);
      if (!u) return;
      if (m.type === 'VERIFY_EMAIL') u.sure = true; else { u.password = password; u.since = ++tick; u.sure = true; }
    }
  };
  const pass = (u) => {
    const now = Math.floor(clock() / 1000), id = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ name: u.name, email: u.email, email_verified: u.sure, user_id: u.uid, sub: u.uid, aud: 'demo-golf', iat: now, exp: now + 3600, auth_time: now })}.`;
    const refresh = 'r' + ++count + '-' + u.uid;
    passes.set(refresh, { uid: u.uid, at: ++tick });
    return { idToken: id, refreshToken: refresh, expiresIn: '3600' };
  };
  const claimOf = (id) => { try { return JSON.parse(Buffer.from(String(id).split('.')[1], 'base64url').toString()); } catch (e) { return {}; } };
  const whose = (id) => { const c = claimOf(id); return c.exp * 1000 > clock() && users.has(c.user_id) ? users.get(c.user_id) : null; };
  const auth = {
    signUp(b) {
      if (!/^\S+@\S+\.\S+$/.test(b.email || '')) return no(400, 'INVALID_EMAIL');
      if (String(b.password || '').length < 6) return no(400, 'WEAK_PASSWORD : Password should be at least 6 characters');
      if (me.byEmail(b.email)) return no(400, 'EMAIL_EXISTS');
      const u = { uid: me.next.shift() || 'uid' + String(++count).padStart(25, '0'), email: b.email.toLowerCase(), password: b.password, name: b.displayName || '', sure: false, since: 0 };
      users.set(u.uid, u);
      return answer(Object.assign({ kind: 'identitytoolkit#SignupNewUserResponse', localId: u.uid, email: u.email, displayName: u.name }, pass(u)));
    },
    signInWithPassword(b) {
      const u = me.byEmail(b.email);
      if (!u || u.password !== b.password) return no(400, 'INVALID_LOGIN_CREDENTIALS');
      if (u.off) return no(400, 'USER_DISABLED');
      return answer(Object.assign({ kind: 'identitytoolkit#VerifyPasswordResponse', localId: u.uid, email: u.email, displayName: u.name, registered: true }, pass(u)));
    },
    sendOobCode(b) {
      const u = b.requestType === 'PASSWORD_RESET' ? me.byEmail(b.email) : whose(b.idToken);
      if (b.requestType !== 'PASSWORD_RESET' && !u) return no(400, 'INVALID_ID_TOKEN');
      if (me.soon) return no(400, 'TOO_MANY_ATTEMPTS_TRY_LATER');
      if (u) mail.push({ to: u.email, type: b.requestType });
      return answer({ kind: 'identitytoolkit#GetOobConfirmationCodeResponse', email: b.email || (u && u.email) });
    },
    update(b) {
      const u = whose(b.idToken);
      if (!u) return no(400, 'INVALID_ID_TOKEN');
      if (String(b.password || '').length < 6) return no(400, 'WEAK_PASSWORD : Password should be at least 6 characters');
      u.password = b.password; u.since = ++tick;
      return answer(Object.assign({ localId: u.uid, email: u.email }, pass(u)));
    },
    delete(b) {
      const u = whose(b.idToken);
      if (!u) return no(400, 'INVALID_ID_TOKEN');
      users.delete(u.uid);
      return answer({ kind: 'identitytoolkit#DeleteAccountResponse' });
    }
  };
  function renew(form) {
    const p = passes.get(form.get('refresh_token')), u = p && users.get(p.uid);
    if (!p) return no(400, 'INVALID_REFRESH_TOKEN', 'INVALID_ARGUMENT');
    if (!u) return no(400, 'USER_NOT_FOUND', 'INVALID_ARGUMENT');
    if (u.off) return no(400, 'USER_DISABLED', 'INVALID_ARGUMENT');
    if (p.at < u.since) return no(400, 'TOKEN_EXPIRED', 'INVALID_ARGUMENT');
    const n = pass(u);
    return answer({ access_token: n.idToken, id_token: n.idToken, refresh_token: n.refreshToken, expires_in: '3600', token_type: 'Bearer', user_id: u.uid, project_id: '1' });
  }
  // A service account's note, signed with its key, swapped for a pass (scripts/weekly/people.js).
  const SERVICE = 'the-service-accounts-pass';
  function swap(form) {
    const [a, b, sig] = String(form.get('assertion')).split('.'), c = claimOf(`${a}.${b}`), now = clock() / 1000;
    const good = me.service && form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer' && c.iss === me.service.email && c.aud === 'https://oauth2.googleapis.com/token' && c.scope === 'https://www.googleapis.com/auth/datastore'
      && c.iat <= now + 1 && c.exp > now && c.exp - c.iat <= 3600 && crypto.verify('RSA-SHA256', Buffer.from(`${a}.${b}`), me.service.key, Buffer.from(String(sig), 'base64url'));
    return good ? answer({ access_token: SERVICE, expires_in: 3599, token_type: 'Bearer' }) : answer({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }, 400);
  }
  // firestore.rules, again in JavaScript: who may read, and what may be written. how: get, list, create, update
  // or delete; d: the record as it would be; after(name): a record once the whole save is done.
  const HOME = /^projects\/[\w-]+\/databases\/\(default\)\/documents\//;
  const kind = (f) => (f ? Object.keys(f)[0] : '');
  const only = (f, keys) => Object.keys(f).every((k) => keys.indexOf(k) >= 0), text = (f, most, least) => kind(f) === 'stringValue' && val(f).length <= most && val(f).length >= (least || 0);
  const maybe = (f, most) => !f || kind(f) === 'nullValue' || text(f, most), bool = (f) => kind(f) === 'booleanValue', name1 = (f) => text(f, 40, 1);
  const SEAT = (k) => ['p' + k, 'n' + k, 'c' + k, 'x' + k], ALL = [0, 1, 2, 3];
  const CODED = /^[A-HJKMNP-Z2-9]{8}$/, CAN = ['look', 'change'];
  function allowed(id, how, name, d, after) {
    if (id === SERVICE) return me.service.role !== false && (how === 'get' || how === 'list');   // (its role decides, not the rules)
    const u = whose(id), base = (HOME.exec(name) || [''])[0], p = name.slice(base.length).split('/'), was = (docs.get(name) || {}).fields || {};
    if (!base) return false;
    if (p[0] === 'codes' && how === 'get' && !me.old && p.length === 2) return !docs.has(name) || val(was.used) === '' || (!!u && [val(was.by), val(was.used)].indexOf(u.uid) >= 0);
    if (!u) return false;
    const mine = (x) => x === u.uid, there = (path) => docs.get(base + path), made = () => val(was.by) === u.uid, reads = how === 'get' || how === 'list', puts = how === 'create' || how === 'update';
    const changes = (keys) => Object.keys(Object.assign({}, was, d)).every((k) => keys.indexOf(k) >= 0 || JSON.stringify(was[k]) === JSON.stringify(d[k]));
    const short = (f) => text(f, 40), here = () => me.old || !!there(`people/${u.uid}`), of = (path, k) => val(((there(path) || {}).fields || {})[k]);
    const spends = (code, kind2) => { const then = CODED.test(code || '') && after(base + 'codes/' + code); return !!then && of('codes/' + code, 'used') === '' && of('codes/' + code, 'kind') === kind2 && val(then.fields.used) === u.uid; };
    const keeps = (k) => !d[k] || val(d[k]) === null || val(d[k]) === val(was[k]);
    const person = () => only(d, ['v', 'name', 'email', 'sure', 'weekly', 'family', 'made', 'group'].concat(me.old ? [] : 'code')) && val(d.email) === u.email && val(d.sure) === claimOf(id).email_verified && name1(d.name) && bool(d.weekly) && maybe(d.family, 40) && maybe(d.group, 40) && maybe(d.code, 40) && short(d.made);
    const data = () => only(d, ['n', 'stamp', 'text']) && text(d.stamp, 40) && text(d.text, 250000);
    if (p[0] === 'people') {
      if (p.length === 2) return how !== 'list' && mine(p[1]) && (!puts || (person() && (me.old || (how === 'update' ? keeps('family') && keeps('code') : !val(d.family) && spends(val(d.code), 'join')))));
      if (p.length !== 4) return false;
      const can = me.old ? undefined : of(`people/${p[1]}/viewers/${u.uid}`, 'can');
      if (p[2] === 'file') return how !== 'list' && (how === 'get' ? mine(p[1]) || !!can : ((mine(p[1]) && (how === 'delete' || here())) || can === 'change') && (!puts || (/^([0-9]|[1-3][0-9])$/.test(p[3]) && data())));
      if (me.old) return false;
      if (p[2] === 'viewers') {
        if (!puts) return mine(p[1]) || (how !== 'list' && mine(p[3]));
        const code = val(d.code);
        return mine(p[3]) && !mine(p[1]) && here() && only(d, ['v', 'name', 'can', 'made', 'code']) && name1(d.name) && CAN.indexOf(val(d.can)) >= 0 && short(d.made) && spends(code, 'share') && of('codes/' + code, 'by') === p[1] && of('codes/' + code, 'can') === val(d.can);
      }
      return p[2] === 'sees' && (puts ? mine(p[1]) && here() && only(d, ['v', 'name', 'can', 'made']) && short(d.name) && CAN.indexOf(val(d.can)) >= 0 && short(d.made) : how === 'list' ? mine(p[1]) : how === 'delete' && (mine(p[1]) || mine(p[3])));
    }
    if (p[0] === 'codes') {
      if (me.old || p.length !== 2) return false;
      if (how === 'list') return 'by' in (d || {}) && val(d.by) === u.uid;   // (what it's asked for has to be only theirs)
      if (how === 'delete') return made();
      if (how === 'update') return !made() && val(was.used) === '' && Number(val(was.until)) > clock() && val(d.used) === u.uid && changes(['used', 'who', 'at']) && short(d.who) && short(d.at);
      return here() && CODED.test(p[1]) && only(d, ['v', 'kind', 'by', 'from', 'can', 'made', 'until', 'used', 'who', 'at']) && val(d.by) === u.uid && short(d.from) && short(d.made) && ['used', 'who', 'at'].every((k) => val(d[k]) === '')
        && kind(d.until) === 'integerValue' && Number(val(d.until)) < clock() + 14 * 864e5 && (val(d.kind) === 'share' ? CAN.indexOf(val(d.can)) >= 0 : val(d.kind) === 'join' && val(d.can) === '' && of('site/owner', 'uid') === u.uid);
    }
    if (p[0] === 'site') return !me.old && p.length === 2 && p[1] === 'owner' && (how === 'get' || (how === 'create' && here() && only(d, ['uid', 'made']) && val(d.uid) === u.uid && short(d.made) && of('people/' + u.uid, 'family') === 'matthew'));
    if (p[0] !== 'groups' || p.length % 2) return false;
    const gid = p[1], member = !!there(`groups/${gid}/people/${u.uid}`), group = () => only(d, ['v', 'by', 'from', 'made', 'out']) && text(d.from, 40) && text(d.made, 40) && text(d.out, 4000);
    if (p.length === 2) return (how === 'get' && here()) || (how === 'create' && here() && group() && val(d.by) === u.uid) || (how === 'update' && made() && group() && changes(['from', 'out'])) || (how === 'delete' && made());
    if (p[2] === 'people' && p.length === 4) {
      if (reads) return member;
      if (how === 'delete') return mine(p[3]) || val(((there(`groups/${gid}`) || {}).fields || {}).by) === u.uid;
      const g = after(base + `groups/${gid}`), friend = only(d, ['v', 'name', 'family', 'stamp', 'text']) && name1(d.name) && maybe(d.family, 40) && text(d.stamp, 40) && text(d.text, 250000);
      return mine(p[3]) && friend && (how === 'update' || (here() && !!g && val(g.fields.out).split(' ').indexOf(u.uid) < 0));
    }
    if (p[2] === 'people' && p.length === 6 && p[4] === 'shots') {
      return how === 'create' ? member && only(d, ['v', 'by', 'from', 'made', 'text']) && val(d.by) === u.uid && text(d.from, 40) && text(d.made, 40) && text(d.text, 250000) : how !== 'update' && mine(p[3]);
    }
    if (p[2] !== 'games' || p.length !== 4) return false;
    if (reads) return member;
    if (how === 'delete') return made();
    const game = only(d, ['v', 'by', 'made', 'over', 'setup'].concat(...ALL.map(SEAT))) && text(d.made, 40) && bool(d.over) && text(d.setup, 4000)
      && ALL.every((k) => (!d['p' + k] || text(d['p' + k], 128)) && (!d['n' + k] || text(d['n' + k], 40)) && (!d['c' + k] || text(d['c' + k], 20000)) && (!d['x' + k] || bool(d['x' + k])));
    return member && game && (how === 'create' ? val(d.by) === u.uid : (made() && changes(['over', 'x0', 'x1', 'x2', 'x3'])) || ALL.some((k) => val(was['p' + k]) === u.uid && changes(SEAT(k).slice(1))));
  }
  // (the time by the database's own clock, to the microsecond as theirs is, and no two the same)
  let last = 0;
  const stamp = () => { last = Math.max(Math.round(clock() * 1000), last + 1); return new Date(Math.floor(last / 1000)).toISOString().replace('Z', String(last % 1000).padStart(3, '0') + 'Z'); };
  const none = (list) => { const e = { error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' } }; return list ? answer([e], 403) : answer(e, 403); };
  const some = (f, keys) => (keys ? Object.fromEntries(Object.entries(f).filter(([k]) => keys.indexOf(k) >= 0)) : f);
  function batchGet(id, b) {
    if (!b.documents.every((n) => allowed(id, 'get', n))) return none(true);
    return answer(b.documents.map((n) => {
      const d = docs.get(n);
      return d ? { found: { name: n, fields: some(d.fields, b.mask && b.mask.fieldPaths), createTime: d.made, updateTime: d.at }, readTime: stamp() } : { missing: n, readTime: stamp() };
    }));
  }
  // Every record of a kind under another (js/account.js, list): the newest few by a field, or all of them by name.
  function runQuery(id, under, b) {
    const q = b.structuredQuery, dir = under + '/' + q.from[0].collectionId + '/', by = q.orderBy && q.orderBy[0].field.fieldPath, asks = q.where && q.where.fieldFilter;
    if (!allowed(id, 'list', dir + 'any', asks ? { [asks.field.fieldPath]: asks.value } : {})) return none(true);
    let found = [...docs.entries()].filter(([n]) => n.startsWith(dir) && n.slice(dir.length).indexOf('/') < 0).sort((a, z) => (a[0] < z[0] ? -1 : 1));
    const w = q.where && q.where.fieldFilter;   // (only "this field is that")
    if (w) found = found.filter(([, d]) => w.op === 'EQUAL' && JSON.stringify(d.fields[w.field.fieldPath]) === JSON.stringify(w.value));
    if (by) found = found.filter(([, d]) => d.fields[by]).sort((a, z) => (val(a[1].fields[by]) < val(z[1].fields[by]) ? 1 : -1));
    const out = found.slice(0, q.limit || 1e9).map(([n, d]) => ({ document: { name: n, fields: some(d.fields, q.select && q.select.fields.map((x) => x.fieldPath)), createTime: d.made, updateTime: d.at }, readTime: stamp() }));
    return answer(out.length ? out : [{ readTime: stamp() }]);
  }
  function commit(id, b) {
    // (what each record would be: with a mask, only those fields of it change)
    const next = new Map(), at = (n) => (next.has(n) ? next.get(n) : docs.get(n)) || null;
    b.writes.forEach((w) => {
      if (w.delete) { next.set(w.delete, null); return; }
      const f = w.updateMask ? Object.assign({}, (docs.get(w.update.name) || {}).fields) : {};
      if (w.updateMask) w.updateMask.fieldPaths.forEach((k) => { delete f[k]; });
      next.set(w.update.name, { fields: Object.assign(f, some(w.update.fields, w.updateMask && w.updateMask.fieldPaths)) });
    });
    if (!b.writes.every((w) => { const n = w.delete || w.update.name; return allowed(id, w.delete ? 'delete' : docs.has(n) ? 'update' : 'create', n, w.delete ? null : next.get(n).fields, at); })) return none();
    for (const w of b.writes) {
      const c = w.currentDocument, d = docs.get(w.delete || w.update.name);
      if (c && c.exists === false && d) return no(409, `Document already exists: ${w.update.name}`, 'ALREADY_EXISTS');
      if (c && (c.updateTime || c.exists === true) && !d) return no(404, `No document to update: ${w.update.name}`, 'NOT_FOUND');
      if (c && c.updateTime && d.at !== c.updateTime) return no(400, `the stored version (${d.at}) does not match the required base version (${c.updateTime})`, 'FAILED_PRECONDITION');
    }
    const now = stamp();
    next.forEach((d, n) => { if (d) docs.set(n, { fields: d.fields, at: now, made: (docs.get(n) || {}).made || now }); else docs.delete(n); });
    return answer({ writeResults: b.writes.map((w) => (w.delete ? {} : { updateTime: now })), commitTime: now });
  }
  me.fetch = async function (url, q) {
    const u = new URL(url), what = u.pathname.split(':')[1] || u.pathname.split('/').pop();
    asked.push(what);
    if (me.down) throw new TypeError('Failed to fetch');
    if (u.hostname === 'oauth2.googleapis.com') return swap(new URLSearchParams(q.body));
    if (u.hostname === 'firestore.googleapis.com') {
      if (me.full) return no(429, 'Quota exceeded.', 'RESOURCE_EXHAUSTED');
      const said = String((q.headers || {}).Authorization || (q.headers || {}).authorization || ''), id = said.replace('Bearer ', '');
      if (said && id !== SERVICE && !whose(id)) return no(401, 'Missing or invalid authentication.', 'UNAUTHENTICATED');
      return what === 'batchGet' ? batchGet(id, JSON.parse(q.body)) : what === 'commit' ? commit(id, JSON.parse(q.body)) : what === 'runQuery' ? runQuery(id, u.pathname.slice('/v1/'.length).split(':')[0], JSON.parse(q.body)) : no(404, 'Not found', 'NOT_FOUND');
    }
    if (!u.searchParams.get('key')) return no(403, 'The request is missing a valid API key.', 'PERMISSION_DENIED');
    if (u.searchParams.get('key') === 'wrong') return no(400, 'API key not valid. Please pass a valid API key.');
    if (me.unset) return no(400, 'OPERATION_NOT_ALLOWED');
    if (u.hostname === 'securetoken.googleapis.com') return renew(new URLSearchParams(q.body));
    return u.hostname === 'identitytoolkit.googleapis.com' && auth[what] ? auth[what](JSON.parse(q.body)) : no(404, 'Not found', 'NOT_FOUND');
  };
  return me;
}

// The same questions put to Google's emulators on this computer, with the inbox they keep.
function emulators() {
  const to = (url) => String(url).replace('https://firestore.googleapis.com', 'http://127.0.0.1:8085').replace('https://identitytoolkit.googleapis.com', 'http://127.0.0.1:9099/identitytoolkit.googleapis.com')
    .replace('https://securetoken.googleapis.com', 'http://127.0.0.1:9099/securetoken.googleapis.com');
  const codes = async () => (await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-golf/oobCodes')).json()).oobCodes;
  let old = [];   // (emails from the runs before this one)
  const me = {
    asked: [], down: false,
    async fetch(url, q) { me.asked.push(new URL(url).pathname.split(':')[1] || new URL(url).pathname.split('/').pop()); if (me.down) throw new TypeError('Failed to fetch'); return fetch(to(url), q); },
    async inbox() { return (await codes()).filter((x) => old.indexOf(x.oobCode) < 0).map((x) => ({ to: x.email, type: x.requestType, link: x.oobLink })); },
    async tap(m, password) { await (await fetch(m.link + (password ? '&newPassword=' + encodeURIComponent(password) : ''))).text(); },
    async person(uid) {
      const r = await fetch('http://127.0.0.1:8085/v1/projects/demo-golf/databases/(default)/documents/people/' + uid, { headers: { Authorization: 'Bearer owner' } });
      return r.ok ? Object.fromEntries(Object.entries((await r.json()).fields).map(([k, f]) => [k, val(f)])) : null;
    },
    async records() {
      const owner = { headers: { Authorization: 'Bearer owner' } }, out = [], IN = { people: ['file', 'shots', 'viewers', 'sees'], groups: ['people', 'games'] };
      const walk = async (under, kind) => {
        for (const p of (await (await fetch(`http://127.0.0.1:8085/v1/${under}/${kind}?showMissing=true&pageSize=300`, owner)).json()).documents || []) {
          if (p.fields) out.push(p.name);
          for (const k of IN[kind] || []) await walk(p.name, k);
        }
      };
      for (const k of ['people', 'groups', 'codes', 'site']) await walk('projects/demo-golf/databases/(default)/documents', k);
      return out.map((n) => n.split('/documents/')[1]).sort();
    },
    async put(path, o) { const r = await fetch(`http://127.0.0.1:8085/v1/${DOCS}${path}?${Object.keys(o).map((k) => 'updateMask.fieldPaths=' + k).join('&')}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: enc(o) }) }); if (!r.ok) throw new Error('put: ' + await r.text()); },
    async wipe() { old = (await codes()).map((x) => x.oobCode); await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-golf/accounts', { method: 'DELETE' }); await fetch('http://127.0.0.1:8085/emulator/v1/projects/demo-golf/databases/(default)/documents', { method: 'DELETE' }); }
  };
  return me;
}
module.exports = { cloud, emulators, already };
