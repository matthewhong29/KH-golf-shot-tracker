// A pretend Firebase, for testing accounts without one: Google's Authentication and Cloud Firestore as far as
// js/account.js uses them, in memory, with firestore.rules's rules. tests/account.test.js uses it, and
// scripts/account-check.js puts it behind the page in a browser. (The same tests pass against Google's own
// emulators, with the real rules: `EMULATORS=1 node tests/core.test.js`, README, "Accounts".)
'use strict';
const answer = (j, status) => new Response(JSON.stringify(j, null, 2), { status: status || 200, headers: { 'content-type': 'application/json; charset=UTF-8' } });
const no = (code, message, status) => answer({ error: Object.assign({ code, message }, status ? { status } : { errors: [{ message, domain: 'global', reason: 'invalid' }] }) }, code);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

const val = (f) => (f ? Object.values(f)[0] : undefined);

function cloud(o) {
  const clock = (o && o.now) || (() => Date.now()), users = new Map(), docs = new Map(), passes = new Map(), mail = [], asked = [];
  let count = 0, tick = 0;
  const me = {
    users, docs, mail, asked,
    down: false,       // no signal: nothing gets through
    full: false,       // the day's free use is spent
    unset: false,      // Email/Password isn't switched on in the console
    byEmail: (email) => [...users.values()].find((u) => u.email === String(email).toLowerCase()) || null,
    inbox: async () => mail,
    person: async (uid) => { const d = [...docs.entries()].find(([n]) => n.endsWith('/people/' + uid)); return d ? Object.fromEntries(Object.entries(d[1].fields).map(([k, f]) => [k, val(f)])) : null; },
    records: async () => [...docs.keys()].map((n) => n.split('/documents/')[1]).sort(),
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
      const u = { uid: 'uid' + String(++count).padStart(25, '0'), email: b.email.toLowerCase(), password: b.password, name: b.displayName || '', sure: false, since: 0 };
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
  // firestore.rules, again in JavaScript: who may read, and what may be written.
  const at = (name) => { const m = /^projects\/[\w-]+\/databases\/\(default\)\/documents\/people\/([^/]+)(?:\/file\/([^/]+))?$/.exec(name); return m ? { uid: m[1], piece: m[2] } : null; };
  const kind = (f) => (f ? Object.keys(f)[0] : '');
  const only = (f, keys) => Object.keys(f).every((k) => keys.indexOf(k) >= 0), text = (f, most, least) => kind(f) === 'stringValue' && val(f).length <= most && val(f).length >= (least || 0);
  function allowed(id, name, f) {
    const a = at(name), u = whose(id);
    if (!u || !a || a.uid !== u.uid) return false;
    if (!f) return true;
    if (a.piece == null) return only(f, ['v', 'name', 'email', 'sure', 'weekly', 'family', 'made']) && val(f.email) === u.email && val(f.sure) === claimOf(id).email_verified && text(f.name, 40, 1) && kind(f.weekly) === 'booleanValue' && (!f.family || kind(f.family) === 'nullValue' || text(f.family, 20)) && text(f.made, 40);
    return /^([0-9]|[1-3][0-9])$/.test(a.piece) && only(f, ['n', 'stamp', 'text']) && text(f.stamp, 40) && text(f.text, 250000);
  }
  const stamp = () => new Date(1798000000000 + ++tick * 1000).toISOString().replace('Z', '123Z');
  function batchGet(id, b) {
    if (!b.documents.every((n) => allowed(id, n))) return answer([{ error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' } }], 403);
    const mask = b.mask && b.mask.fieldPaths;
    return answer(b.documents.map((n) => {
      const d = docs.get(n);
      return d ? { found: { name: n, fields: mask ? Object.fromEntries(Object.entries(d.fields).filter(([k]) => mask.indexOf(k) >= 0)) : d.fields, createTime: d.made, updateTime: d.at }, readTime: stamp() } : { missing: n, readTime: stamp() };
    }));
  }
  function commit(id, b) {
    if (!b.writes.every((w) => allowed(id, w.delete || w.update.name, w.update && w.update.fields))) return no(403, 'Missing or insufficient permissions.', 'PERMISSION_DENIED');
    for (const w of b.writes) {
      const c = w.currentDocument, d = docs.get(w.delete || w.update.name);
      if (c && c.exists === false && d) return no(409, `Document already exists: ${w.update.name}`, 'ALREADY_EXISTS');
      if (c && c.updateTime && !d) return no(404, `No document to update: ${w.update.name}`, 'NOT_FOUND');
      if (c && c.updateTime && d.at !== c.updateTime) return no(400, `the stored version (${d.at}) does not match the required base version (${c.updateTime})`, 'FAILED_PRECONDITION');
    }
    const now = stamp();
    b.writes.forEach((w) => { if (w.delete) docs.delete(w.delete); else docs.set(w.update.name, { fields: w.update.fields, at: now, made: (docs.get(w.update.name) || {}).made || now }); });
    return answer({ writeResults: b.writes.map((w) => (w.delete ? {} : { updateTime: now })), commitTime: now });
  }
  me.fetch = async function (url, q) {
    const u = new URL(url), what = u.pathname.split(':')[1] || u.pathname.split('/').pop();
    asked.push(what);
    if (me.down) throw new TypeError('Failed to fetch');
    if (u.hostname === 'firestore.googleapis.com') {
      if (me.full) return no(429, 'Quota exceeded.', 'RESOURCE_EXHAUSTED');
      const said = String((q.headers || {}).Authorization || (q.headers || {}).authorization || ''), id = said.replace('Bearer ', '');
      if (said && !whose(id)) return no(401, 'Missing or invalid authentication.', 'UNAUTHENTICATED');
      return what === 'batchGet' ? batchGet(id, JSON.parse(q.body)) : what === 'commit' ? commit(id, JSON.parse(q.body)) : no(404, 'Not found', 'NOT_FOUND');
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
      const at = 'http://127.0.0.1:8085/v1/projects/demo-golf/databases/(default)/documents', owner = { headers: { Authorization: 'Bearer owner' } }, out = [];
      for (const p of (await (await fetch(at + '/people?showMissing=true', owner)).json()).documents || []) {
        if (p.fields) out.push(p.name);
        ((await (await fetch(`http://127.0.0.1:8085/v1/${p.name}/file`, owner)).json()).documents || []).forEach((d) => out.push(d.name));
      }
      return out.map((n) => n.split('/documents/')[1]).sort();
    },
    async wipe() { old = (await codes()).map((x) => x.oobCode); await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-golf/accounts', { method: 'DELETE' }); await fetch('http://127.0.0.1:8085/emulator/v1/projects/demo-golf/databases/(default)/documents', { method: 'DELETE' }); }
  };
  return me;
}
module.exports = { cloud, emulators };
