// A pretend GitHub for the browser checks (photo-check.js, cards-check.js, short-check.js, home-check.js, live-check.js, fold-check.js): the
// players' data files as they are here, their versions, what was saved, and a switch for each way a save can fail.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FILES = { dad: 'data/dad_golf_data.json', brother: 'data/brother_golf_data.json', matthew: 'data/matthew_golf_data.json' };
// h.files: each file's text and version; h.puts: the saves ({ file, message }); h.down: no signal;
// h.conflicts: how many saves another phone gets in before (h.meanwhile(f) is what it changed).
function hub() {
  const h = { files: {}, puts: [], down: false, conflicts: 0 };
  Object.values(FILES).forEach((f) => { h.files[f] = { text: fs.readFileSync(path.join(ROOT, f), 'utf8'), sha: 's0' }; });
  h.file = (pid) => JSON.parse(h.files[FILES[pid]].text);
  h.route = async (r) => {
    const q = r.request(), m = /contents\/(data\/[\w.]+)/.exec(q.url());
    if (h.down) return r.abort('internetdisconnected');
    if (!m) return r.fulfill({ json: /contents\/data\?/.test(q.url()) ? Object.keys(h.files).map((f) => ({ path: f, name: path.basename(f), sha: h.files[f].sha })) : {} });
    const f = h.files[m[1]];
    if (!f) return r.fulfill({ status: 404, json: {} });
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
async function until(fn, ms = 6000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 50))) if (await fn()) return true; return false; }
module.exports = { hub, until, FILES };
