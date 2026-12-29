// A pretend GitHub for the browser checks (photo-check.js, cards-check.js, short-check.js, home-check.js, live-check.js, fold-check.js): the
// players' data files as they are here, their versions, what was saved, and a switch for each way a save can fail.
// again() makes a day at the range out of a real one, for a check of the week's challenge (ui-check.js too). ours() signs a browser
// in as one of the family, for every check of their pages.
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
// site itself takes no notice of it), or whoever was before, or Dad. (A browser with nothing on it opens on the sign-in page.) Nothing
// it does can reach Google's accounts, which are the real ones. open: that's seen to already.
const GOOGLE = /\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com\//;
async function ours(ctx, open) {
  if (!open) await ctx.route(GOOGLE, (r) => r.abort());
  await ctx.addInitScript(() => {
    const at = 'golfTracker.v3.account', who = new URLSearchParams(window.location.search).get('player');
    localStorage.setItem('golfTracker.v3.family', '1');
    if (who || !localStorage.getItem(at)) localStorage.setItem(at, JSON.stringify({ uid: 'check-' + (who || 'dad'), email: `${who || 'dad'}@example.com`, name: { matthew: 'M2', brother: 'M3' }[who] || 'Dad', sure: true, weekly: false, family: who || 'dad', refresh: 'not-a-real-one' }));
  });
}
async function until(fn, ms = 6000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 50))) if (await fn()) return true; return false; }
module.exports = { hub, until, again, ours, FILES, GOOGLE };
