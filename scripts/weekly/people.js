// Who's asked for the weekly email, and their golf, out of the site's database (README, "The weekly email"). It's read with
// a key that can only read: a Google service account's, which Matthew made for this and put in GitHub's secrets himself.
// The job's log is public, so a fault here is only ever a code.
'use strict';
const crypto = require('crypto');
const ACCOUNT = require('../../js/account.js');

const PASS = 'https://oauth2.googleapis.com/token', MAY = 'https://www.googleapis.com/auth/datastore';
const SLOW = 20000, WAITS = [2000, 10000, 30000], MOST = 500;

// code: KEY_JSON (that isn't a key), KEY_PROJECT (it's another project's), KEY (Google won't take it), KEY_ROLE (it can't read
// the database), FULL (the day's free use is spent), NO_GOOGLE (it couldn't be reached, or said something else: `said`).
function fault(code, said) { return Object.assign(new Error(code), { code, said: said || 0 }); }

// The key as Google's file has it, for this project.
function readKey(text, project) {
  let k = null;
  try { k = JSON.parse(text); } catch (e) { /* said below */ }
  if (!k || k.type !== 'service_account' || typeof k.client_email !== 'string' || typeof k.private_key !== 'string') throw fault('KEY_JSON');
  if (k.project_id !== project) throw fault('KEY_PROJECT');
  return k;
}
// A note signed with the key, which Google swaps for an hour's pass.
function note(key, now) {
  const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url'), at = Math.floor(now / 1000);
  const body = b64({ alg: 'RS256', typ: 'JWT', kid: key.private_key_id }) + '.' + b64({ iss: key.client_email, scope: MAY, aud: PASS, iat: at, exp: at + 3600 });
  try { return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), key.private_key).toString('base64url'); } catch (e) { throw fault('KEY_JSON'); }
}

// o: { key (the text of Google's file), project, fetch, now, waits }.
function reader(o) {
  const net = o.fetch, waits = o.waits || WAITS, docs = `projects/${o.project}/databases/(default)/documents`;
  let pass = null;

  // One question, asked again when Google's busy or can't be reached.
  async function ask(url, type, body, head) {
    for (let i = 0; ; i++) {
      let status = 0, j = null;
      try {
        const r = await net(url, { method: 'POST', headers: Object.assign({ 'Content-Type': type }, head), body, signal: AbortSignal.timeout(SLOW) });
        status = r.status; j = JSON.parse(await r.text());
        if (r.ok) return j;
      } catch (e) { if (status < 400) status = 0; }   // (no answer, or one that isn't theirs)
      const said = (Array.isArray(j) ? j[0] : j) || {}, full = said.error && said.error.status === 'RESOURCE_EXHAUSTED';
      if (full) throw fault('FULL', status);
      if (status >= 400 && status < 500 && status !== 429) throw fault(url === PASS ? 'KEY' : status === 401 || status === 403 ? 'KEY_ROLE' : 'NO_GOOGLE', status);
      if (i >= waits.length) throw fault('NO_GOOGLE', status);
      await new Promise((go) => setTimeout(go, waits[i]));
    }
  }
  async function db(what, body) {
    if (!pass) {
      const r = await ask(PASS, 'application/x-www-form-urlencoded', new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: note(readKey(o.key, o.project), o.now) }).toString());
      pass = r.access_token;
    }
    return ask(`${ACCOUNT.STORE}${docs}:${what}`, 'application/json', JSON.stringify(body), { Authorization: 'Bearer ' + pass });
  }
  const list = (r) => (Array.isArray(r) ? r : []);

  return {
    // Everyone who's ticked the box: [{ uid, name, email, sure (they've confirmed it's theirs), family }]. The database's rules
    // (firestore.rules) only let a person write the address they signed in with, and `sure` only as Google has it.
    async people() {
      const q = { from: [{ collectionId: 'people' }], where: { fieldFilter: { field: { fieldPath: 'weekly' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: MOST };
      return list(await db('runQuery', { structuredQuery: q })).filter((x) => x.document).map((x) => { const d = ACCOUNT.plain(x.document); return { uid: x.document.name.split('/').pop(), name: d.name || '', email: d.email || '', sure: d.sure === true, family: d.family || null }; });
    },
    // One person's golf, as a data file; {} when they've nothing yet. It's kept in pieces, and they have to be of one save.
    async file(uid) {
      const at = (i) => `${docs}/people/${uid}/file/${i}`;
      const get = async (names) => { const out = {}; list(await db('batchGet', { documents: names })).forEach((x) => { if (x.found) out[x.found.name] = ACCOUNT.plain(x.found); }); return names.map((n) => out[n] || {}); };
      for (let i = 0; i < 4; i++) {
        const [head] = await get([at(0)]);
        if (!head.n) return {};
        const more = head.n > 1 ? await get(Array.from({ length: head.n - 1 }, (_, k) => at(k + 1))) : [], text = ACCOUNT.joined([head].concat(more));
        if (text !== null) { try { return JSON.parse(text); } catch (e) { return {}; } }
      }
      throw fault('NO_GOOGLE');   // (they've been saving every time it looked)
    }
  };
}

module.exports = { PASS, MAY, readKey, note, reader };
