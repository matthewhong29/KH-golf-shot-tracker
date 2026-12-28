#!/usr/bin/env node
// Stamps each script tag in index.html with a short hash of its file (js/app.js?v=1a2b3c4d),
// and each course's files in js/courses.js, which the page loads when a round on it starts.
// GitHub Pages lets phones keep files for 10 minutes, so without it a phone that just loaded
// the new page could run it with the old scripts. With it, a changed script has a new address
// and is fetched fresh, while unchanged ones stay cached.
// index.html has two kinds: the scripts the page starts with (<script defer src=…>), and the big ones
// js/app.js loads when they're used (<script type="later" data-src=…>), which get a hash of the whole
// file too (data-sri), so that a page opened before an update can't run a newer one.
// It also writes the service worker's list (sw.js: index.html and each stamped script) and its
// version, so a deploy that changes a script installs a new worker on the phones.
// Run it after changing any file under js/:   node scripts/stamp.js
// (node tests/core.test.js fails while a stamp is out of date.)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const TAG = /<script defer src="(js\/[\w.-]+\.js)(?:\?v=[0-9a-f]*)?"><\/script>/g;
const LATER = /<script type="later" data-src="(js\/[\w.-]+\.js)(?:\?v=[0-9a-f]*)?"(?: data-sri="[^"]*")?><\/script>/g;
const COURSES = path.join(ROOT, 'js', 'courses.js');
const FILE = /'(js\/courses\/[\w.-]+\.js)(?:\?v=[0-9a-f]*)?'/g;
const SW = path.join(ROOT, 'sw.js');
const SW_VERSION = /const VERSION = '[0-9a-f]*';/;
const SW_SHELL = /const SHELL = \[[^\]]*\];/;

function hashOf(src) {
  return crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, src))).digest('hex').slice(0, 8);
}
// The hash a browser checks a file against before it runs it (its integrity).
function sriOf(src) {
  return 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(path.join(ROOT, src))).digest('base64');
}
// index.html with every script tag stamped with its file's current hash.
function stamped(html) {
  return html.replace(TAG, (m, src) => `<script defer src="${src}?v=${hashOf(src)}"></script>`)
    .replace(LATER, (m, src) => `<script type="later" data-src="${src}?v=${hashOf(src)}" data-sri="${sriOf(src)}"></script>`);
}
// js/courses.js with each course's files stamped the same way.
function stampedCourses(src) {
  return src.replace(FILE, (m, f) => `'${f}?v=${hashOf(f)}'`);
}
// What the service worker keeps for no signal: index.html and every script it names, as stamped.
function shellList(html) {
  return ['index.html'].concat(Array.from(html.matchAll(/<script (?:defer |type="later" data-)src="(js\/[\w.-]+\.js\?v=[0-9a-f]+)"/g), (m) => m[1]));
}
// sw.js with that list, and a version from it (a new list, a new worker).
function swStamped(sw, html) {
  const list = shellList(html), version = crypto.createHash('sha1').update(list.join('\n')).digest('hex').slice(0, 8);
  return sw.replace(SW_VERSION, `const VERSION = '${version}';`)
    .replace(SW_SHELL, `const SHELL = [\n${list.map((u) => `  '${u}'`).join(',\n')}\n];`);
}

if (require.main === module) {
  // the courses' files first: stamping them changes js/courses.js, and so its own stamp
  const cs = fs.readFileSync(COURSES, 'utf8'), cout = stampedCourses(cs), cn = (cs.match(FILE) || []).length;
  if (cout === cs) console.log(`✓ js/courses.js: all ${cn} course file stamps are current`);
  else { fs.writeFileSync(COURSES, cout); console.log(`✓ js/courses.js: stamped ${cn} course files`); }
  const html = fs.readFileSync(INDEX, 'utf8'), out = stamped(html);
  const n = (html.match(TAG) || []).length + (html.match(LATER) || []).length;
  if (out === html) console.log(`✓ index.html: all ${n} script stamps are current`);
  else { fs.writeFileSync(INDEX, out); console.log(`✓ index.html: stamped ${n} scripts`); }
  // the service worker's list, from index.html as it now is
  const sw = fs.readFileSync(SW, 'utf8'), swOut = swStamped(sw, out);
  if (swOut === sw) console.log(`✓ sw.js: its list of ${shellList(out).length} files is current`);
  else { fs.writeFileSync(SW, swOut); console.log(`✓ sw.js: listed ${shellList(out).length} files, version ${(swOut.match(SW_VERSION) || [''])[0].slice(17, 25)}`); }
}
module.exports = { stamped, stampedCourses, hashOf, shellList, swStamped };
