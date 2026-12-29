/*
 * Accounts: signing in with an email and a password, and each person's own data kept in their account.
 *
 * Google's Firebase does both: its Authentication looks after the emails and passwords (this site never
 * keeps a password), and its Cloud Firestore keeps the data. Both are used over their own web addresses,
 * so none of their code is on the page. There's no DOM in here, so the tests load it (tests/account.test.js,
 * with a pretend Firebase, tests/cloud.js).
 *
 * CONFIG is the project's settings, from the Firebase console. They aren't secrets (every visitor's browser
 * needs them); what keeps people's data apart is the database's rules (firestore.rules): each person can
 * read and write their own and nobody else's. While CONFIG is null the site has no accounts, and works the
 * way it did before them.
 *
 * In the database, people/{uid} is the person (name, email and whether it's been confirmed, whether they want
 * emails, whose page of the family's is theirs), and people/{uid}/file/0, 1, … is their data: the same JSON as
 * a player's data file in data/, cut into pieces, because one record holds at most 1 MB. A save names the
 * version it was made from (as a save to GitHub does), so two phones can't write over each other.
 *
 * People who play together are a group (README, "Playing with other people"): groups/{gid} says who made it and
 * who's been taken out; groups/{gid}/people/{uid} is each person in it, with a copy of their clubs and recent
 * shots for the others (what's in it is js/group.js's); …/people/{uid}/shots/{id} are shots they hit on somebody
 * else's phone, until they've taken them; and groups/{gid}/games/{id} is a game they each play on their own.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfAccount = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CONFIG = { apiKey: 'AIzaSyD9DIaZqhmGEiPmcsNKXecNYQ8V4UfvnqM', projectId: 'h-golf-tracker' };
  // Whether the weekly email's being sent (README, "The weekly email"). Until it is, the box that asks for it says so.
  var WEEKLY = false;

  var AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:';
  var TOKEN = 'https://securetoken.googleapis.com/v1/token';
  var STORE = 'https://firestore.googleapis.com/v1/';
  var PIECE = 250000, PIECES = 40;   // characters in a piece of the file (at most 750 KB), and how many pieces (firestore.rules has both)
  var SLOW = 20000;                  // ms: an answer that takes longer isn't coming
  var SOON = 120000;                 // ms: a sign-in pass with less than this left is renewed first (they last an hour)
  var SHORTEST = 8, LONGEST_NAME = 40;

  function fault(code, status) { var e = new Error(code); e.code = code; e.status = status || 0; return e; }
  function nothing() { /* it'll be done another time */ }
  function cleanName(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function cleanEmail(s) { return String(s == null ? '' : s).trim(); }

  // What's wrong with what's been typed, before anything's sent: a code for says(), or '' when it's fine.
  // o: any of { name, email, password (to sign in), fresh (a new password) }.
  function trouble(o) {
    if ('name' in o && !cleanName(o.name)) return 'NO_NAME';
    if ('name' in o && cleanName(o.name).length > LONGEST_NAME) return 'LONG_NAME';
    if ('email' in o && !/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(cleanEmail(o.email))) return 'INVALID_EMAIL';
    if ('password' in o && !o.password) return 'NO_PASSWORD';
    if ('fresh' in o && String(o.fresh || '').length < SHORTEST) return 'WEAK_PASSWORD';
    return '';
  }

  // ----- In words -----
  var MATCH = 'That email and password don’t match an account. Check them both, or tap “Forgot your password?”.';
  var TYPED = {
    NO_NAME: 'Type the name you’d like the site to call you.',
    LONG_NAME: 'That name’s a bit long for the page. Try a shorter one.',
    NO_PASSWORD: 'Type your password.',
    INVALID_EMAIL: 'That doesn’t look like an email address.', MISSING_EMAIL: 'Type your email address.',
    WEAK_PASSWORD: 'Pick a password of at least ' + SHORTEST + ' characters.', PASSWORD_DOES_NOT_MEET_REQUIREMENTS: 'Pick a longer password, with a mix of letters and numbers.',
    EMAIL_EXISTS: 'There’s already an account with that email. Sign in with it instead.',
    INVALID_LOGIN_CREDENTIALS: MATCH, INVALID_PASSWORD: MATCH, EMAIL_NOT_FOUND: MATCH, MISSING_PASSWORD: MATCH
  };
  var OTHER = {
    USER_DISABLED: 'This account has been turned off. Ask whoever runs the site.',
    TOO_MANY_ATTEMPTS_TRY_LATER: 'That’s a lot of tries. Wait a few minutes and try again, or set a new password with “Forgot your password?”.',
    OFFLINE: 'It couldn’t get through. Check the signal and try again.',
    SLOW: 'It took too long. Check the signal and try again.',
    SIGNED_OUT: 'You’ve been signed out here. Sign in again and everything on this phone goes up.',
    NO_GROUP: 'You’re not in a group on this phone any more.',
    RESOURCE_EXHAUSTED: 'The site has used up what it can do in a day. It’s all safe on this phone, and goes up tomorrow.',
    TOO_BIG: 'There’s more here than an account can hold. Save a copy, then delete some old sessions.'
  };
  // Nothing he can do about these: the site's own settings are wrong (README, "Accounts").
  var SETUP = ['API_KEY', 'OPERATION_NOT_ALLOWED', 'CONFIGURATION_NOT_FOUND', 'PERMISSION_DENIED', 'NOT_FOUND', 'PROJECT_NOT_FOUND', 'ADMIN_ONLY_OPERATION'];
  // mail: it was an email that was asked for. (Google sends one person only so many, so close together.)
  function says(e, mail) {
    var c = (e && e.code) || '';
    if (mail && c === 'TOO_MANY_ATTEMPTS_TRY_LATER') return 'One’s only just gone out. Look for it, in spam too, and give it a few minutes before you ask for another.';
    if (TYPED[c] || OTHER[c]) return TYPED[c] || OTHER[c];
    if (SETUP.indexOf(c) >= 0) return 'Signing in isn’t working on this site right now. Tell whoever runs it that it said ' + c + '.';
    return 'Something went wrong. Try again in a minute' + (c ? ' (it said ' + c + ').' : '.');
  }

  // Who the emails come from: the one that confirms an address, and the one that sets a new password. They're Google's,
  // sent for this project, and often land in spam (a school's or an office's mail may not let them in at all), so the
  // page says what to look for.
  function mailFrom(cfg) { return 'noreply@' + cfg.projectId + '.firebaseapp.com'; }

  // ----- Google's answers -----
  // An error's code, whichever way it came: "EMAIL_EXISTS", "WEAK_PASSWORD : Password should be …", or the
  // database's { status: 'PERMISSION_DENIED' } (in a list, from the address that reads).
  function faultOf(j, status) {
    var e = Array.isArray(j) ? j[0] && j[0].error : j && j.error, msg = e && typeof e.message === 'string' ? e.message : '', m = /^[A-Z][A-Z0-9_]{3,}(?=$|[\s:])/.exec(msg);
    var code = /API key/i.test(msg) ? 'API_KEY' : m ? m[0] : (e && e.status) || 'HTTP ' + status;
    // somebody else saved first: the version this save was made from isn't the newest any more
    if (code === 'FAILED_PRECONDITION' || code === 'ALREADY_EXISTS' || code === 'ABORTED') return fault('CONFLICT', 409);
    return fault(code, code === 'UNAUTHENTICATED' ? 401 : status);
  }
  // What a sign-in pass says inside (a JWT's middle part): whether the email's been confirmed, for one.
  function claims(id) {
    try {
      var b = String(id).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
    } catch (e) { return {}; }
  }

  // ----- The database's way of writing values -----
  function enc(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Math.floor(v) === v ? { integerValue: String(v) } : { doubleValue: v };
    return { stringValue: String(v) };
  }
  function dec(f) {
    if (!f) return undefined;
    if ('integerValue' in f) return Number(f.integerValue);
    if ('doubleValue' in f) return f.doubleValue;
    if ('booleanValue' in f) return f.booleanValue;
    if ('nullValue' in f) return null;
    return f.stringValue;
  }
  function fields(o) { var out = {}; Object.keys(o).forEach(function (k) { out[k] = enc(o[k]); }); return out; }
  function plain(doc) { var out = {}, f = (doc && doc.fields) || {}; Object.keys(f).forEach(function (k) { out[k] = dec(f[k]); }); return out; }

  // The file's text in pieces, never cutting a letter or a picture character in two.
  function cut(text) {
    var out = [], i = 0;
    while (i < text.length || !out.length) {
      var to = Math.min(text.length, i + PIECE), c = to < text.length ? text.charCodeAt(to - 1) : 0;
      if (c >= 0xD800 && c < 0xDC00) to--;
      out.push(text.slice(i, to)); i = to;
    }
    return out;
  }
  // The text again from its pieces, or null when they aren't all of one save (another phone's was going up as they came).
  function joined(list) {
    return list.every(function (p) { return p.stamp === list[0].stamp && typeof p.text === 'string'; }) ? list.map(function (p) { return p.text; }).join('') : null;
  }
  function stampOf(now) { return now.toString(36) + '-' + Math.floor(Math.random() * 2176782336).toString(36); }
  // A name nobody could guess, for a group (its link is the way in) or a game.
  function newId(n) {
    var from = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', out = '', buf = new Uint8Array(64);
    while (out.length < n) {
      crypto.getRandomValues(buf);
      for (var i = 0; i < buf.length && out.length < n; i++) if (buf[i] < 248) out += from.charAt(buf[i] % 62);
    }
    return out;
  }

  /*
   * The account this phone's signed in to. o: { config, fetch, keep: { get(), set(what or null) } (where it's
   * kept on the phone), now }. Everything that asks Google something gives a promise, which fails with an
   * error that has a `code` (says() puts it in words) and a `status` like GitHub's (409: somebody else saved
   * first; 401: signed out).
   */
  function make(o) {
    var cfg = o.config, net = o.fetch, keep = o.keep, clock = o.now || function () { return Date.now(); }, slow = o.slow || SLOW;
    var docs = 'projects/' + cfg.projectId + '/databases/(default)/documents', pass = null, asking = null;

    function kept() { var s = keep.get(); return s && typeof s === 'object' && s.uid ? s : null; }
    function put(more) { keep.set(Object.assign({}, kept(), more)); }
    // Who's signed in here, or null. sure: the email's been confirmed. out: signed out by Google (a password
    // changed on another phone, say), so nothing saves until they sign in again.
    function me() {
      var s = kept();
      return s ? { uid: s.uid, email: s.email || '', name: s.name || '', sure: !!s.sure, weekly: !!s.weekly, family: s.family || null, group: s.group || null, out: !s.refresh } : null;
    }

    function post(url, body, id) {
      var form = typeof body === 'string', ctl = typeof AbortController === 'function' ? new AbortController() : null, late = false;
      var timer = setTimeout(function () { late = true; if (ctl) ctl.abort(); }, slow);
      var head = { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' };
      if (id) head.Authorization = 'Bearer ' + id;
      var done = function () { clearTimeout(timer); };
      return net(url, { method: 'POST', cache: 'no-store', headers: head, body: form ? body : JSON.stringify(body), signal: ctl ? ctl.signal : undefined })
        .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, status: r.status, text: t }; }); })
        .then(function (r) { done(); return r; }, function () { done(); throw fault(late ? 'SLOW' : 'OFFLINE'); })
        .then(function (r) {
          var j = null;
          try { j = JSON.parse(r.text); } catch (e) { /* not an answer of theirs */ }
          if (!r.ok) throw faultOf(j, r.status);
          if (!j) throw fault('OFFLINE');   // (a café's sign-in page, say, in place of the answer)
          return j;
        });
    }
    function auth(what, body) { return post(AUTH + what + '?key=' + encodeURIComponent(cfg.apiKey), body); }

    // ----- The pass: an hour at a time -----
    function took(id, refresh, seconds, more) {
      var c = claims(id);
      pass = { id: id, until: clock() + (Number(seconds) || 3600) * 1000 };
      put(Object.assign({ uid: c.user_id || c.sub, email: c.email || '', sure: c.email_verified === true, refresh: refresh }, more));
    }
    var OVER = ['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'MISSING_REFRESH_TOKEN', 'USER_NOT_FOUND', 'USER_DISABLED', 'INVALID_GRANT_TYPE'];
    function getPass() {
      if (pass && clock() < pass.until - SOON) return Promise.resolve(pass.id);
      if (asking) return asking;
      var s = kept();
      if (!s || !s.refresh) return Promise.reject(fault('SIGNED_OUT', 401));
      asking = post(TOKEN + '?key=' + encodeURIComponent(cfg.apiKey), 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refresh)).then(function (r) {
        asking = null;
        var now = kept();
        if (!now || now.uid !== s.uid) throw fault('SIGNED_OUT', 401);   // (signed out while it was asking)
        took(r.id_token, r.refresh_token || s.refresh, r.expires_in);
        return pass.id;
      }, function (e) {
        asking = null;
        if (OVER.indexOf(e.code) < 0) throw e;
        var now = kept();
        if (now && now.uid === s.uid && now.refresh === s.refresh) put({ refresh: '' });
        throw fault('SIGNED_OUT', 401);
      });
      return asking;
    }
    // Something done with a pass; if the database says it's no good, once more with a new one.
    function withPass(go) {
      return getPass().then(function (id) {
        return go(id).catch(function (e) {
          if (e.status !== 401) throw e;
          pass = null;
          return getPass().then(go);
        });
      });
    }

    // ----- Reading and writing records -----
    function personAt(uid) { return docs + '/people/' + uid; }
    function pieceAt(uid, i) { return personAt(uid) + '/file/' + i; }
    function groupAt(gid) { return docs + '/groups/' + gid; }
    function friendAt(gid, uid) { return groupAt(gid) + '/people/' + uid; }
    function gameAt(gid, id) { return groupAt(gid) + '/games/' + id; }
    // { [its address]: record or null }. only: just these of its fields.
    function read(names, only) {
      return withPass(function (id) { return post(STORE + docs + ':batchGet', Object.assign({ documents: names }, only ? { mask: { fieldPaths: only } } : {}), id); }).then(function (list) {
        var out = {};
        names.forEach(function (n) { out[n] = null; });
        (Array.isArray(list) ? list : []).forEach(function (x) { if (x.found) out[x.found.name] = x.found; });
        return out;
      });
    }
    // writes: what to write, made once the pass is in hand
    function write(writes) { return withPass(function (id) { return post(STORE + docs + ':commit', { writes: writes() }, id); }); }
    // One of them: these fields of a record, and the rest of it as it was. (one that isn't there is made)
    function set(name, d) { return { update: { name: name, fields: fields(d) }, updateMask: { fieldPaths: Object.keys(d) } }; }
    // Every record of a kind under another, each with its name (id), when it was made (since) and when it last
    // changed (at). o: { only (just these of their fields), newest (the last few by this one), most }.
    function list(under, kind, o) {
      var q = { from: [{ collectionId: kind }], limit: (o && o.most) || 50 };
      if (o && o.only) q.select = { fields: o.only.map(function (k) { return { fieldPath: k }; }) };
      if (o && o.newest) q.orderBy = [{ field: { fieldPath: o.newest }, direction: 'DESCENDING' }];
      return withPass(function (id) { return post(STORE + under + ':runQuery', { structuredQuery: q }, id); }).then(function (r) {
        return (Array.isArray(r) ? r : []).filter(function (x) { return x.document; }).map(function (x) { return named(x.document); });
      });
    }
    function named(doc) { return Object.assign(plain(doc), { id: doc.name.split('/').pop(), since: doc.createTime, at: doc.updateTime }); }

    // ----- The person -----
    function savePerson() {
      var s;
      // (the email, and whether it's confirmed, have to be what the pass says: firestore.rules)
      return write(function () {
        s = kept();   // (which group they're in is left as it is: a phone that's been away might not know)
        return [set(personAt(s.uid), { v: 1, name: s.name, email: s.email, sure: !!s.sure, weekly: !!s.weekly, family: s.family || null, made: s.made || new Date(clock()).toISOString() })];
      }).then(function () {
        var now = kept();
        if (now && now.uid === s.uid && now.name === s.name && !!now.weekly === !!s.weekly && (now.family || null) === (s.family || null)) put({ due: false });
      });
    }
    // The person as the database has them, unless this phone has a change of its own still to send.
    function tookPerson(doc) {
      var s = kept(), p = plain(doc);
      if (!s) return Promise.resolve();
      if (doc) put({ group: p.group || null });
      if (s.due || !doc) return savePerson().catch(nothing);
      put({ name: p.name || s.name, weekly: !!p.weekly, family: p.family || null, made: p.made || s.made });
      // (the email's been confirmed since)
      return p.email !== s.email || !!p.sure !== !!s.sure ? savePerson().catch(nothing) : Promise.resolve();
    }

    // ----- The people they play with -----
    // Which group they're in goes in their own record too, so their other phones know. (With the email, and
    // whether it's confirmed, as the pass has them now: the rules look at the whole record.)
    function inGroup(gid) { var s = kept(); return set(personAt(s.uid), { group: gid, email: s.email, sure: !!s.sure }); }
    // Them, as the others see them. d: { name, family, stamp, text (the copy of their clubs and shots) }.
    function friend(gid, d) { return set(friendAt(gid, kept().uid), { v: 1, name: d.name, family: d.family || null, stamp: d.stamp || '', text: d.text || '' }); }
    // Their own record has to be there first (a new account's may not have got through yet).
    function person() { return kept() && kept().due ? savePerson() : Promise.resolve(); }
    function groupNow() { var s = kept(); if (!s) throw fault('SIGNED_OUT', 401); if (!s.group) throw fault('NO_GROUP'); return s.group; }
    function withGroup(go) { return new Promise(function (yes) { yes(go(groupNow(), kept().uid)); }); }
    // Everything of theirs in it, before the account goes: their games, their cards in other people's, and them.
    function forget() {
      var s = kept(), gid = s && s.group;
      if (!gid) return Promise.resolve();
      return Promise.all([list(groupAt(gid), 'games', { most: 100 }), read([groupAt(gid)]), list(friendAt(gid, s.uid), 'shots', { only: ['v'] }), list(groupAt(gid), 'people', { only: ['v'] })]).then(function (got) {
        var gone = [], g = plain(got[1][groupAt(gid)]);
        got[0].forEach(function (x) {
          if (x.by === s.uid) { gone.push({ delete: gameAt(gid, x.id) }); return; }
          [0, 1, 2, 3].forEach(function (k) { var d = {}; if (x['p' + k] === s.uid) { d['n' + k] = ''; d['c' + k] = ''; d['x' + k] = true; gone.push(set(gameAt(gid, x.id), d)); } });
        });
        got[2].forEach(function (x) { gone.push({ delete: friendAt(gid, s.uid) + '/shots/' + x.id }); });
        if (g.by === s.uid) gone.push(got[3].length > 1 ? set(groupAt(gid), { from: '' }) : { delete: groupAt(gid) });
        return write(function () { return gone.concat([{ delete: friendAt(gid, s.uid) }]); });
      }).catch(function (e) { if (e.code !== 'PERMISSION_DENIED') throw e; });   // (they've been taken out, so there's nothing of theirs left in it)
    }

    var acc = {
      me: me,
      // A new account: d is { name, email, password, weekly, family }. It's made even if what comes after it
      // (the person's record, the email to confirm the address) doesn't get through; those go up later.
      create: function (d) {
        var name = cleanName(d.name), email = cleanEmail(d.email), bad = trouble({ name: name, email: email, fresh: d.password });
        if (bad) return Promise.reject(fault(bad));
        return auth('signUp', { email: email, password: d.password, displayName: name, returnSecureToken: true }).then(function (r) {
          keep.set(null);
          took(r.idToken, r.refreshToken, r.expiresIn, { name: name, weekly: !!d.weekly, family: d.family || null, made: new Date(clock()).toISOString(), due: true });
          return savePerson().catch(nothing).then(function () { return acc.confirm().catch(nothing); }).then(me);
        });
      },
      signIn: function (email, password) {
        var at = cleanEmail(email), bad = trouble({ email: at, password: password });
        if (bad) return Promise.reject(fault(bad));
        return auth('signInWithPassword', { email: at, password: password, returnSecureToken: true }).then(function (r) {
          var was = kept();
          if (was && was.uid !== r.localId) { keep.set(null); was = null; }
          took(r.idToken, r.refreshToken, r.expiresIn, was ? {} : { name: cleanName(r.displayName).slice(0, LONGEST_NAME) || at.split('@')[0].slice(0, LONGEST_NAME) });
          var uid = kept().uid;
          return read([personAt(uid)]).then(function (d) { return tookPerson(d[personAt(uid)]); }).then(me, function (e) {
            // (without the person's record it isn't known whose page to open, so it's as if he hadn't)
            if (!was) { pass = null; keep.set(null); }
            throw e;
          });
        });
      },
      signOut: function () { pass = null; keep.set(null); },
      // The email with a link to set a new password. It says the same whether or not there's an account, so
      // the page never tells a stranger who has one.
      forgot: function (email) {
        var at = cleanEmail(email), bad = trouble({ email: at });
        if (bad) return Promise.reject(fault(bad));
        return auth('sendOobCode', { requestType: 'PASSWORD_RESET', email: at }).then(nothing, function (e) { if (e.code !== 'EMAIL_NOT_FOUND') throw e; });
      },
      // The email with a link that confirms the address is theirs, when one last went out from here (0: none that this
      // phone knows of), and whether they've tapped it yet.
      confirm: function () { return withPass(function (id) { return auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: id }); }).then(function () { if (kept()) put({ mailed: clock() }); }); },
      mailed: function () { var s = kept(); return (s && s.mailed) || 0; },
      mailFrom: mailFrom(cfg),
      confirmed: function () {
        pass = null;
        return getPass().then(function () {
          var uid = kept().uid;
          return kept().sure ? read([personAt(uid)]).then(function (d) { return tookPerson(d[personAt(uid)]); }).catch(nothing) : null;
        }).then(function () { return !!(kept() && kept().sure); });
      },
      // d: any of { name, weekly, family }. It shows at once, and goes up again later if it can't now.
      change: function (d) {
        var more = { due: true };
        if ('name' in d) { var bad = trouble({ name: d.name }); if (bad) return Promise.reject(fault(bad)); more.name = cleanName(d.name); }
        if ('weekly' in d) more.weekly = !!d.weekly;
        if ('family' in d) more.family = d.family || null;
        put(more);
        return savePerson();
      },
      password: function (old, fresh) {
        var bad = trouble({ password: old, fresh: fresh });
        if (bad) return Promise.reject(fault(bad));
        return auth('signInWithPassword', { email: kept().email, password: old, returnSecureToken: true })
          .then(function (r) { return auth('update', { idToken: r.idToken, password: fresh, returnSecureToken: true }); })
          .then(function (r) { took(r.idToken, r.refreshToken, r.expiresIn); });
      },
      // Everything of theirs, then the account itself. It asks for the password again first, so a phone left
      // lying about can't do it.
      remove: function (password) {
        var bad = trouble({ password: password }), s = kept();
        if (bad) return Promise.reject(fault(bad));
        return auth('signInWithPassword', { email: s.email, password: password, returnSecureToken: true }).then(function (r) {
          took(r.idToken, r.refreshToken, r.expiresIn);
          return read([personAt(s.uid)]).then(function (d) { put({ group: plain(d[personAt(s.uid)]).group || null }); return forget(); }).then(function () { return read([pieceAt(s.uid, 0)], ['n']); }).then(function (d) {
            var head = plain(d[pieceAt(s.uid, 0)]), gone = [];
            for (var i = 0; i < (head.n || 0); i++) gone.push({ delete: pieceAt(s.uid, i) });
            return write(function () { return gone.concat([{ delete: personAt(s.uid) }]); });
          }).then(function () { return auth('delete', { idToken: pass.id }); }).then(function () { acc.signOut(); });
        });
      },

      // The person as the database has them now: a change made on another phone (a group they've joined, say).
      fresh: function () {
        var s = kept();
        if (!s) return Promise.reject(fault('SIGNED_OUT', 401));
        return read([personAt(s.uid)]).then(function (d) { return tookPerson(d[personAt(s.uid)]); }).then(me);
      },

      // ----- The people they play with (firestore.rules has who may do what) -----
      // A new group, with them in it. Its name is what goes in the link.
      makeGroup: function (d) {
        return person().then(function () {
          var gid = newId(24), s = kept();
          return write(function () {
            return [{ update: { name: groupAt(gid), fields: fields({ v: 1, by: s.uid, from: s.name, made: new Date(clock()).toISOString(), out: '' }) }, currentDocument: { exists: false } }, friend(gid, d), inGroup(gid)];
          }).then(function () { put({ group: gid }); return gid; });
        });
      },
      // What a link's to: { by, from (whose it is), out }, or null when there's no such group any more.
      seeGroup: function (gid) { return read([groupAt(gid)]).then(function (d) { return d[groupAt(gid)] ? plain(d[groupAt(gid)]) : null; }); },
      // Into it, and out of the one they were in.
      joinGroup: function (gid, d) {
        return person().then(function () {
          var s = kept(), was = s.group;
          return write(function () { return (was && was !== gid ? [{ delete: friendAt(was, s.uid) }] : []).concat([friend(gid, d), inGroup(gid)]); }).then(function () { put({ group: gid }); return gid; });
        });
      },
      leaveGroup: function () {
        return withGroup(function (gid, uid) { return write(function () { return [{ delete: friendAt(gid, uid) }, inGroup(null)]; }).then(function () { put({ group: null }); }); });
      },
      // Everyone in it, themselves too, without the copies: [{ id (their uid), name, family, stamp, since (when they joined) }].
      friends: function () { return withGroup(function (gid) { return list(groupAt(gid), 'people', { only: ['v', 'name', 'family', 'stamp'] }); }); },
      // The copies of these people's clubs and shots: { uid: { stamp, text } }.
      copies: function (uids) {
        return withGroup(function (gid) {
          return read(uids.map(function (u) { return friendAt(gid, u); })).then(function (d) {
            var out = {};
            uids.forEach(function (u) { var x = d[friendAt(gid, u)]; if (x) { x = plain(x); out[u] = { stamp: x.stamp, text: x.text }; } });
            return out;
          });
        });
      },
      // Their own copy, name and all, when it's changed.
      share: function (d) { return withGroup(function (gid) { return write(function () { return [friend(gid, d)]; }); }); },
      // Somebody taken out by whoever made it, who can't come back in with the same link. out: who has been before.
      takeOut: function (uid, out) {
        return withGroup(function (gid) { return write(function () { return [{ delete: friendAt(gid, uid) }, set(groupAt(gid), { out: ((out || '') + ' ' + uid).trim() })]; }); });
      },

      // ----- A game each plays on their own phone (js/group.js says what's in its record) -----
      // The newest few.
      games: function (most) { return withGroup(function (gid) { return list(groupAt(gid), 'games', { newest: 'made', most: most }); }); },
      game: function (id) { return withGroup(function (gid) { return read([gameAt(gid, id)]).then(function (d) { var x = d[gameAt(gid, id)]; return x ? named(x) : null; }); }); },
      // d: what's in the record. old: games of theirs to clear away.
      startGame: function (d, old) {
        return withGroup(function (gid, uid) {
          var id = newId(20), made = new Date(clock()).toISOString();
          return write(function () {
            return [{ update: { name: gameAt(gid, id), fields: fields(Object.assign({ v: 1, by: uid, made: made, over: false }, d)) }, currentDocument: { exists: false } }].concat((old || []).map(function (x) { return { delete: gameAt(gid, x) }; }));
          }).then(function () { return id; });
        });
      },
      // Any of a game's fields that are theirs to change: their card and whether they've stopped, or, for whoever
      // started it, that it's over and who's out of it.
      play: function (id, d) { return withGroup(function (gid) { var w = set(gameAt(gid, id), d); w.currentDocument = { exists: true }; return write(function () { return [w]; }); }); },

      // ----- Shots somebody hit on this phone, for them to add to their own -----
      give: function (uid, text) {
        return withGroup(function (gid, me) { return write(function () { return [{ update: { name: friendAt(gid, uid) + '/shots/' + newId(20), fields: fields({ v: 1, by: me, from: kept().name, made: new Date(clock()).toISOString(), text: text }) } }]; }); });
      },
      given: function () { return withGroup(function (gid, uid) { return list(friendAt(gid, uid), 'shots', { most: 20 }); }); },
      taken: function (ids) { return withGroup(function (gid, uid) { return write(function () { return ids.map(function (x) { return { delete: friendAt(gid, uid) + '/shots/' + x }; }); }); }); },

      // ----- Their data, as a file -----
      // { text, sha }: sha names this version, for the save made from it. text is null when there's nothing yet.
      getFile: function (again) {
        var s = kept();
        if (!s) return Promise.reject(fault('SIGNED_OUT', 401));
        var uid = s.uid, names = [personAt(uid)], i;
        for (i = 0; i < (s.n || 1); i++) names.push(pieceAt(uid, i));   // (as many pieces as last time)
        return read(names).then(function (d) {
          var head = d[pieceAt(uid, 0)], h = plain(head), rest = [], done = tookPerson(d[personAt(uid)]);
          if (!head) return done.then(function () { return { text: null, sha: null }; });
          for (i = 0; i < h.n; i++) if (!d[pieceAt(uid, i)]) rest.push(pieceAt(uid, i));
          return done.then(function () { return rest.length ? read(rest) : {}; }).then(function (more) {
            var got = [];
            for (var k = 0; k < h.n; k++) got.push(plain(d[pieceAt(uid, k)] || more[pieceAt(uid, k)]));
            var text = joined(got);
            if (text === null) { if ((again || 0) >= 3) throw fault('CONFLICT', 409); return acc.getFile((again || 0) + 1); }
            if (kept() && kept().uid === uid) put({ n: h.n });
            return { text: text, sha: head.updateTime + '/' + h.n };
          });
        });
      },
      // The newest version's name, without the data: a small question, asked every couple of minutes.
      look: function () {
        var s = kept();
        if (!s) return Promise.reject(fault('SIGNED_OUT', 401));
        return read([pieceAt(s.uid, 0)], ['n']).then(function (d) { var h = d[pieceAt(s.uid, 0)]; return h ? h.updateTime + '/' + plain(h).n : null; });
      },
      // Saves it over the version called sha (null: there isn't one yet), and gives the new version's name.
      putFile: function (text, sha) {
        var s = kept(), list = cut(String(text)), stamp = stampOf(clock()), was = sha ? Number(sha.split('/')[1]) || 1 : 0, writes, i;
        if (!s) return Promise.reject(fault('SIGNED_OUT', 401));
        if (list.length > PIECES) return Promise.reject(fault('TOO_BIG'));
        writes = list.map(function (t, k) { return { update: { name: pieceAt(s.uid, k), fields: fields(k ? { stamp: stamp, text: t } : { n: list.length, stamp: stamp, text: t }) } }; });
        writes[0].currentDocument = sha ? { updateTime: sha.split('/')[0] } : { exists: false };
        for (i = list.length; i < was; i++) writes.push({ delete: pieceAt(s.uid, i) });
        return write(function () { return writes; }).then(function (r) {
          if (kept() && kept().uid === s.uid) put({ n: list.length });
          return r.writeResults[0].updateTime + '/' + list.length;
        });
      }
    };
    return acc;
  }

  return { CONFIG: CONFIG, WEEKLY: WEEKLY, make: make, says: says, trouble: trouble, cut: cut, joined: joined, plain: plain, claims: claims, STORE: STORE, PIECE: PIECE, PIECES: PIECES, SHORTEST: SHORTEST, LONGEST_NAME: LONGEST_NAME };
});
