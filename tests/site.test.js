// Tests for the whole site (accessibility, offline, where a page's data comes from, loading). Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const { eq, ok, section, C } = global.T;

section('site');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const css = (html.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1];

// The tab bar is site navigation: plain buttons, the section shown marked aria-current="page".
{
  const nav = (html.match(/<nav class="tabs"[\s\S]*?<\/nav>/) || [''])[0];
  const btns = nav.match(/<button[^>]*>/g) || [];
  const plain = (list) => list.every((b) => /data-action="tab"/.test(b) && /data-tab="\w+"/.test(b) && /type="button"/.test(b)), of = (list) => list.map((b) => (/data-tab="(\w+)"/.exec(b) || [])[1]);
  ok(plain(btns) && /aria-current="page"/.test(btns[0]), 'the tab bar: buttons with data-tab, the first marked aria-current="page"');
  eq([of(btns), (nav.match(/<span class="tl">([^<]*)/g) || []).map((x) => x.split('>')[1])], [['home', 'stats', 'tips', 'rounds', 'game'], ['Home', 'Stats', 'Practice', 'Rounds', 'Game']], 'five tabs, each with its name');
  // Progress and Sessions are pages of Stats, in a row of their own at its top
  const sub = (html.match(/<nav class="sub-tabs"[\s\S]*?<\/nav>/) || [''])[0], subs = sub.match(/<button[^>]*>/g) || [];
  ok(plain(subs) && /aria-label="Stats pages" hidden/.test(sub), 'Stats’ pages: a nav of their own, hidden until Stats is open');
  eq([of(subs), (sub.match(/<button[^>]*>([^<]*)/g) || []).map((x) => x.split('>')[1])], [['stats', 'progress', 'sessions'], ['Numbers', 'Progress', 'Sessions']], 'Numbers, Progress and Sessions');
  ok(/mark\(\$\$\('nav\.tabs button'\), inStats \? 'stats' : ui\.tab\);\s*mark\(\$\$\('#subTabs button'\), ui\.tab\);/.test(app), 'on any of the three, Stats is the tab you’re on');
  ok(!/role="tab|aria-selected/.test(nav + css) && /setAttribute\('aria-current', 'page'\)/.test(app), 'no half-done tabs pattern left (role=tab, aria-selected); render() moves aria-current');
}

// Tab names are 16px everywhere (only the current one shows on a narrow phone, and its button
// takes the width of its name, so it never runs past the edge of the screen).
{
  const tabRules = css.split('}').filter((r) => /nav\.tabs/.test(r));
  ok(!tabRules.some((r) => /font-size:\s*1[0-5](\.\d+)?px/.test(r)), 'no tab bar rule sets text under 16px');
  ok(/nav\.tabs\.compact button\[aria-current="page"\]\{flex:0 0 auto/.test(css), 'on a narrow phone the current tab is as wide as its name');
}

// Zoomed to 150% and 200% (260 and 195 CSS px): the tab icons stay inside their buttons (icons
// only when even the current tab's name won't fit), and the goals heading keeps its words whole.
{
  ok(/nav\.tabs \.ti\{[^}]*max-width:100%/.test(css) && /nav\.tabs\.bare \.tl\{position:absolute/.test(css.replace(/nav\.tabs\.compact button:not\(\[aria-current="page"\]\) \.tl,/g, '')),
    'tab icons never wider than their buttons, and a bare tab bar hides every name but keeps it for screen readers');
  ok(/\.gb-head\{[^}]*flex-wrap:wrap/.test(css) && /\.gb-title\{[^}]*min-width:min\(100%,8em\)/.test(css), 'the goals heading wraps its button under it rather than squeezing to a letter a line');
  const render = (app.match(/function render\(\) \{[\s\S]*?\n {2}\}/) || [''])[0];
  ok(/\[ui\.tab\]\(\);\s*fitTabs\(\)/.test(render), 'the tab bar is fitted after the tab is drawn (what a tab holds can change the phone’s layout width)');
}

// The selected segment (the player, and every segmented control) is green with a green ring,
// not a white pill on light grey (WCAG 1.4.11 asks 3:1 for a state; #0b7a4b is 4.5:1 on the track).
{
  const sel = ['.players', '.seg', '.pv'].map((k) => (css.match(new RegExp(k.replace('.', '\\.') + ' button\\[aria-pressed="true"\\]\\{([^}]*)\\}')) || ['', ''])[1]);
  ok(sel.every((r) => /color:var\(--g700\)/.test(r) && /inset 0 0 0 2px var\(--g600\)/.test(r)), 'the players, .seg and .pv selected segments share the green text and ring');
}

// A field's edge at 3:1 or more on white (WCAG 1.4.11): inputs, selects and chips use --border-strong.
{
  const lum = (hex) => { const c = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const strong = (css.match(/--border-strong:(#[0-9a-f]{6})/) || [])[1];
  ok(strong && (1.05 / (lum(strong) + 0.05)) >= 3, `--border-strong (${strong}) is at least 3:1 on white`);
  ok(/\ninput,select,textarea\{[^}]*border:1\.5px solid var\(--border-strong\)/.test(css) && /\n\.chip\{[^}]*border:1\.5px solid var\(--border-strong\)/.test(css), 'inputs, selects, textareas and chips have that edge');
}

// On a phone a control reached with the keyboard stops above the bottom tab bar.
ok(/@media \(max-width:1023px\)\{html\{scroll-padding-bottom:calc\(88px \+ env\(safe-area-inset-bottom\)\)\}\}/.test(css), 'phones keep focus clear of the tab bar (scroll-padding-bottom)');

// Smooth scrolling only when the phone isn't set to reduce motion (as the drill animations do).
ok(!/behavior: 'smooth'/.test(app) && (app.match(/behavior: REDUCED \? 'auto' : 'smooth'/g) || []).length >= 3, 'every smooth scroll checks prefers-reduced-motion');

// No colours left from the old look: the loading skeleton and the empty-state drawing use the tokens.
{
  const art = (app.match(/const EMPTY_ART = `([\s\S]*?)`;/) || ['', ''])[1];
  ok(art && !/#[0-9a-f]{3,6}\b/i.test(art) && (art.match(/class="ea-/g) || []).length === 8, 'the empty-state drawing has no colours of its own, only its .ea-* classes');
  ok(!/#e8e5dc|#f5f3ee/i.test(css) && /\.sk\{[^}]*var\(--soft-2\)/.test(css), 'the loading skeleton is grey from the tokens, not the old beige');
}

// Headings: the h1 reads as words, the page's h2 is there for screen readers on a phone, and the
// goals' title is an h3, so its "On the list" and "Done" (h4) don't skip a level.
{
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || ['', ''])[1].replace(/<[^>]+>/g, '');
  eq(h1, 'The H Golf Shot Tracker', 'the h1’s text has a space between its two lines');
  ok(/\n\.page-head\{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect\(0 0 0 0\)/.test(css) && !/\.page-head\{display:none\}/.test(css), 'on a phone the page title is visually hidden, not display:none');
  ok(/<h3 class="gb-title">/.test(app) && /<h4 class="gb-sub">On the list<\/h4>/.test(app), 'the goals’ title is an h3 above its h4s');
}

// Focus survives a redraw: actions, changes and data arriving put the focus back on the control's
// new copy (same id, or same data-action and data-*), or on the part of the page around it.
{
  ok(/actions\[a\.dataset\.action\] && !a\.disabled && mayUse\(a\.dataset\.action\)\) act\(actions\[a\.dataset\.action\], a, e\)/.test(app) && /changes\[el\.dataset\.change\] && mayUse\(el\.dataset\.change\)\) act\(changes\[el\.dataset\.change\], el, e\)/.test(app),
    'clicks and changes go through act(), which keeps the focus');
  ok(/function refresh\(\) \{ const spot = focusSpot\(document\.activeElement\);[^\n]*keepFocus\(spot\); \}/.test(app) && /function refreshGoals\(\) \{ const spot = focusSpot\(document\.activeElement\);[^\n]*keepFocus\(spot\); \}/.test(app),
    'a redraw when data arrives keeps the focus too');
}

// The tab is in the address (#rounds) and the window's title; a session's details are
// a history entry of their own, so Back closes them.
{
  ok(/function savedTab\(\) \{ const h = hashTab\(\); if \(h\) return h;/.test(app) && /want = '#' \+ tabHash\(ui\.tab\)/.test(app) && /function render\(\) \{\s*if \(mode === 'door'\) \{ renderDoor\(\); return; \}\s*saveTab\(ui\.tab\);\s*setURL\(\);/.test(app),
    'the page opens on the tab in its address and keeps the address in step, with nobody’s name or anything else in it');
  // the page's own functions, handed an address: a new visit opens on Home, and so does an old
  // bookmark's #stats, from when the site opened there; Stats' address is #numbers now
  const at = (hash, kept) => new Function('window', 'sessionStorage', 'LS', (app.match(/  const TAB_KEY = [\s\S]*?\n {2}function saveTab/) || [''])[0].replace(/\n {2}function saveTab$/, '') + '\nreturn [savedTab(), tabHash(savedTab())];')({ location: { hash } }, { getItem: () => kept || null }, 'x');
  eq(['', '#stats', '#numbers', '#progress', '#sessions', '#tips', '#rounds', '#game', '#home', '#nonsense'].map((h) => at(h)[0]), ['home', 'home', 'stats', 'progress', 'sessions', 'tips', 'rounds', 'game', 'home', 'home'], 'which tab each address opens on');
  eq([at('', 'rounds')[0], at('', 'stats'), at('#game', 'rounds')[0]], ['rounds', ['stats', 'numbers'], 'game'], 'with no tab in the address, the one open before a reload');
  eq(at('#account'), ['account', 'account'], 'the Account page has one too');
  ok(/document\.title = \(PAGE_HEADS\[ui\.tab\] \? PAGE_HEADS\[ui\.tab\]\[0\] \+ ' · ' : ''\) \+ playerName\(\)/.test(app), 'the title names the tab: “Rounds · Gus · The H Golf”');
  ok(/'open-session'\(b\) \{[^\n]*pushSession\(b\.dataset\.id\)/.test(app) && /'close-session'\(\) \{ if \(pushedSession\(\) === ui\.sessionId\) \{ history\.back\(\); return; \}/.test(app) && /addEventListener\('popstate'/.test(app),
    'opening a session pushes a history entry, its back button and Back close it');
}

// Loading a page: no signal and a fault are told apart, in plain words, and somebody whose shots have never been on this
// phone isn't shown "No sessions yet".
{
  ok(/No signal: \$\{shots\} aren’t on this phone yet\./.test(app) && /No signal: showing \$\{shots\} as this phone saved them last time\./.test(app) && /function whyNot\(\) \{ return bundleError && bundleError\.code && bundleError\.code !== 'OFFLINE' \? ACC\.says\(bundleError\)/.test(app),
    'the banner says “No signal” only when that’s what it is, and anything else the way js/account.js puts it');
  ok(/if \(bundleStatus === 'missing'\) \{\s*return `<div class="card empty-card">\$\{EMPTY_ART\}<h3>Not on this phone yet<\/h3>/.test(app),
    'with nothing loaded, the empty state says the shots aren’t on this phone yet instead of “No sessions yet”');
}

// A page left open keeps up with the account, so a goal changed on another phone or computer shows without a reload: it
// looks again when the page is back on screen, its window gets the focus or Safari restores it, when the phone is back
// online, and every two minutes while it's showing. It asks for the newest version's name first, and reads the whole file
// only when that's changed. Only the goals bar is drawn again when only the goals changed, and a look that fails changes nothing.
{
  ok(/document\.addEventListener\('visibilitychange', \(\) => \{ if \(!document\.hidden\) \{ recheck\(RECHECK_SOON\); frTick\(\); if \(ui\.tab === 'account'\) shLook\(\); \} \}\);/.test(app)
    && /window\.addEventListener\('pageshow', \(e\) => \{ if \(e\.persisted\) recheck\(RECHECK_SOON\); \}\);/.test(app)
    && /window\.addEventListener\('focus', \(\) => recheck\(RECHECK_SOON\)\);/.test(app)
    && /setInterval\(\(\) => \{ if \(!userBusy\(\)\) recheck\(RECHECK_EVERY\); frTick\(\); \}, RECHECK_SOON\);/.test(app)
    && /const RECHECK_SOON = 30000, RECHECK_EVERY = 120000;/.test(app)
    && /fetchBundle\(\); else recheck\(0\); syncGoals\(\); syncRounds\(false\); bkGive\(\); \}\);/.test(app),
    'the account is looked at again back on screen, on focus, restored, back online, and every 2 minutes while showing');
  ok(/if \(mode === 'door' \|\| document\.hidden \|\| navigator\.onLine === false \|\| Date\.now\(\) - lastFetch < Math\.max\(age, fetching \? 60000 : 0\)\) return;/.test(app),
    'never while hidden or offline, nor within 30 s of the last look, nor while one is loading (unless it’s been stuck a minute), nor with nobody signed in');
  ok(/acct\.look\(id === MINE \? null : playerInfo\(\)\.uid\)\.then\(\(now\) => \{/.test(app) && /if \(now === sha && bundleSha === sha\) \{ syncGoals\(\); syncRounds\(false\); \} else fetchBundle\(true\);/.test(app) && /return \{ saved: next, sha \};/.test(app),
    'the version’s name says whether anything changed (a save keeps the one it made), and the whole file is read only then');
  ok(/goalsOnly = changed && onlyDiffers\(d, bundle, 'personal_goals'\)/.test(app) && /refreshWhenFree\(goalsOnly && data\.sessions\.length > 0\)/.test(app)
    && /if \(all\) refresh\(\); else \{ refreshGoals\(\); renderBanner\(\); \}/.test(app) && /if \(!goalsOnly\) refreshAll = true;/.test(app),
    'only the goals bar is drawn again when only the goals changed, unless a full redraw is already waiting');
  const soon = new Function(`let soon = 0, soonCalm = false, upBusy = true, next = null; const SOON = 3000, SOON_CALM = 60000, sent = [];
    const setTimeout = (go, ms) => { next = { go, ms }; return 1; }, clearTimeout = () => { next = null; }, syncSessions = () => { sent.push(1); };
    ${app.slice(app.indexOf('  function soonUp('), app.indexOf('  function loadPlayerState('))}
    return { up: soonUp, fire: () => next.go(), free: () => { upBusy = false; }, now: () => [sent.length, next && next.ms] };`)();
  soon.up(); soon.fire(); const during = soon.now(); soon.free(); soon.fire();
  eq([during, soon.now()], [[0, 3000], [1, null]], 'what’s changed while a save’s still going goes up just after it, not at the next look minutes later');
  ok(/if \(id !== playerId \|\| \(quiet && bundleStatus !== 'missing'\)\) return;/.test(app) && /fetchBundle\(true\)/.test(app), 'a look that doesn’t get through leaves the page as it was');
  ok(/if \(input && typed\) \{ input\.value = typed; \$\('#goalHint'\)\.innerHTML = goalHint\(typed\); \}/.test(app) && /input\.value = ''; \/\/ it's added/.test(app), 'a goal half typed survives the goals bar being drawn again, and adding it empties the box');
}

// The goals bar never invites a first goal before the file has said whether there are any: a
// skeleton line while it loads, and a plain note when it couldn't load.
ok(/if \(!bundle && bundleStatus === 'loading'\) \{\s*el\.innerHTML = `<div class="gb gb-loading" role="status">/.test(app) && /\} aren’t on this phone yet: they come with the shots\./.test(app),
  'goals: a skeleton while the file loads, “not on this phone yet” when it couldn’t');

// Everything anybody saves goes to an account and nowhere else: nothing in the page holds a key to anything, and it only ever
// talks to this site and to Google's sign-in and database (index.html's Content Security Policy).
{
  ok(!/github_pat|ghp_|GH_TOKEN|ghRequest|gh-connect|Authorization/.test(app + html), 'the page has no key to anything, and no box to type one in');
  const csp = (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || '', to = ((/connect-src ([^;]+)/.exec(csp) || [])[1] || '').split(/\s+/);
  ok(to.length > 2 && to.every((x) => ["'self'", 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://firestore.googleapis.com', 'https://api.github.com'].indexOf(x) >= 0), 'the browser keeps it to those', to);
}

// The live swing tracker: Google's body tracker is kept here unchanged, in the last version that doesn't
// report to Google, and nothing the camera sees can leave the phone. (node scripts/track-check.js films a
// drawn golfer with a pretend camera and checks the same thing from outside.)
{
  const dir = path.join(root, 'vendor', 'mediapipe'), sha = (b) => require('crypto').createHash('sha256').update(b).digest('hex'), read = (f) => fs.readFileSync(path.join(dir, f));
  const js = fs.readFileSync(path.join(root, 'js', 'tracker.js'), 'utf8'), mine = app.slice(app.indexOf('  // ----- Practice: the live swing tracker -----'), app.indexOf('  function tipPart('));
  eq(Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, sha(read(f))])), {
    LICENSE: '8707eef0533987efc5b155d64761eeb6e20793f50b9bd1a68dad1cf4719d0ed8',
    'pose_landmarker_full.task': '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1',
    'vision_bundle.js': '7fba4f9807297e229371318df577e96fc9f1b3d93e79075e3798ade2fc790c9e',
    'vision_wasm_internal.js': 'e7fd9858e8e8f221d9b96eddc11f8e077f263e0b7bbd79d3cbe882b134274f8c',
    'vision_wasm_internal.wasm.gz': '957195809120a42386a60b247fd32b3f3db4b3f09273289b47cc0c4c83d9f52e'
  }, 'vendor/mediapipe is MediaPipe Tasks Vision 0.10.35 and its full pose model, unchanged');
  const wasm = require('zlib').gunzipSync(read('vision_wasm_internal.wasm.gz'));
  eq(sha(wasm), '6a5c64584c2ab61c763b6e204afbdbc7ce1caf7f5216187322bca8df94f646bc', 'its program is npm’s own, zipped');
  ok(/Apache License\s+Version 2\.0/.test(String(read('LICENSE'))), 'with its Apache 2.0 licence');
  ok(![read('vision_bundle.js'), read('vision_wasm_internal.js'), wasm].some((b) => /odml\.pa|https?:\/\/[\w.-]*google(apis|-analytics)|\/v1\/log/.test(b.toString('latin1'))), 'none of it knows where Google’s usage reports go');
  ok(/var VERSION = '0\.10\.35'/.test(js) && +(/wasm: (\d+)/.exec(js) || [])[1] === read('vision_wasm_internal.wasm.gz').length && +(/model: (\d+)/.exec(js) || [])[1] === read('pose_landmarker_full.task').length, 'js/tracker.js asks for that version, and knows how big it is');
  ok(/lm = x; shut\(\); self\.postMessage\(\{ ready: true/.test(js) && ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts'].every((k) => js.slice(js.indexOf('var shut'), js.indexOf('self.onmessage')).includes(`'${k}'`)), 'its worker shuts every way out before it says it’s ready');
  eq((js.match(/fetch\(/g) || []).length, 1, 'and only ever fetches its own files');
  // the club's worker has none of its own to fetch, so it shuts them all before it does anything (tests/shaft.test.js runs it)
  const club = fs.readFileSync(path.join(root, 'js', 'shaft.js'), 'utf8'), outs = (s, a, b) => (s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a))).match(/'[A-Za-z]+'(?=, |\])/g) || []).sort();
  ok(!/fetch\(|XMLHttpRequest\(|sendBeacon|https?:/.test(club) && club.indexOf("['fetch'") < club.indexOf('new OffscreenCanvas') && club.indexOf("['fetch'") > club.indexOf('function work(g)'), 'js/shaft.js, which finds his club in the pictures, fetches and sends nothing');
  eq(outs(club, "['fetch'", '].forEach'), outs(js, "['fetch'", '].forEach'), 'and its worker shuts the same ways out');
  eq(outs(fs.readFileSync(path.join(root, 'js', 'live.js'), 'utf8'), "['fetch'", '].forEach'), outs(js, "['fetch'", '].forEach'), 'and so does the one that reads the launch monitor’s screen (tests/live.test.js runs it)');
  ok(mine.length > 20000 && !/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|indexedDB|gh[A-Z]\w*\(|saveLocal|\blocal\./.test(mine), 'the page’s part of it sends nothing, and puts nothing with his shots, goals and rounds');
  ok(/getUserMedia\(\{ audio: false,/.test(mine) && (mine.match(/getUserMedia\(\{/g) || []).length === 1, 'it never asks for the microphone');
  ok(!/vendor\/mediapipe/.test(html) && /var BASE = 'vendor\/mediapipe\/'/.test(js) && !/BODY\.start/.test(app.replace(mine, '')), 'its 13 MB come only when he starts the camera');
}

// Persistent storage (a Safari tab can lose a site's data after 7 days without a visit): asked for at start for somebody
// signed in, or when this phone holds goals, rounds or sessions saved nowhere else.
ok(/if \(signedIn \|\| unsavedHere\(\)\) keepStorage\(\);/.test(app) && /st\.persisted\(\)\.then\(\(yes\) => yes \|\| st\.persist\(\)\)/.test(app),
  'navigator.storage.persist() is asked for at start for somebody signed in or with unsaved changes');

// The service worker: stamp.js keeps its list (index.html and each stamped script) and version in
// step with index.html, so a deploy that changes a script installs a new worker. Its rules: the page
// and the data files from the network first (the last copy only with no signal, a data file's marked),
// stamped scripts from the cache, a course's files and the swing tracker's kept once used, other sites
// never touched.
// (node scripts/offline-check.js runs it in a browser: no signal, and a new deploy.)
{
  const { swStamped, shellList } = require('../scripts/stamp.js');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  ok(swStamped(sw, html) === sw, 'sw.js’s list and version are current (run node scripts/stamp.js)');
  const listed = eval((sw.match(/const SHELL = (\[[^\]]*\]);/) || [])[1] || '[]');
  const tags = Array.from(html.matchAll(/<script (?:defer src|type="later" data-src)="([^"]+)"/g), (m) => m[1]);
  eq(listed, ['index.html'].concat(tags), 'the worker keeps index.html and exactly the scripts index.html names');
  eq([shellList(html).length, (html.match(/<script\b/g) || []).length], [tags.length + 1, tags.length], 'shellList reads them from index.html, and there are no others');
  // js/app.js loads the big ones (part) from the tags index.html keeps for them
  const parts = Object.values(eval('({' + (/const PARTS = \{([\s\S]*?)\n {2}\};/.exec(app) || [])[1] + '})')).map((x) => x[0]), later = Array.from(html.matchAll(/<script type="later" data-src="js\/([\w-]+)\.js/g), (m) => m[1]);
  eq(Array.from(new Set([].concat(...parts))).sort(), later.slice().sort(), 'every part the page loads when it’s used has its tag, and every tag its part');
  ok(later.length === 20 && later.every((f) => !tags.slice(0, tags.length - later.length).some((t) => t.startsWith('js/' + f + '.js'))) && parts.every((l) => l.every((f) => ({ photo: ['photo-net'], live: ['photo', 'live-net'], list: ['photo', 'live', 'files'], pairs: ['track'], coach: ['balls'] }[f] || []).every((n) => l.indexOf(n) >= 0 && l.indexOf(n) < l.indexOf(f)))), 'none of them is fetched as the page opens, and each comes after what it needs');
  ok(Array.from(html.matchAll(/data-sri="([^"]*)"/g)).length === later.length && /s\.integrity = tag\.dataset\.sri/.test(app), 'and each is checked against the page’s own copy before it runs');
  // a button's name written twice in one list: only the last would work
  ['actions', 'changes', 'inputs'].forEach((l) => {
    const names = Array.from((new RegExp(`\\n {2}const ${l} = \\{\\n([\\s\\S]*?)\\n {2}\\};`).exec(app) || ['', ''])[1].matchAll(/^ {4}'?([\w-]+)'?(?:\(|: )/gm), (m) => m[1]);
    eq([names.length > 5, names.filter((n, i) => names.indexOf(n) !== i)], [true, []], `each of ${l}’ names is there once`);
  });
  ok(/if \(url\.origin !== scope\.origin \|\| url\.pathname\.indexOf\(scope\.pathname\) !== 0\) return;/.test(sw) && /if \(req\.method !== 'GET'\) return;/.test(sw), 'requests to other sites (and anything but GET) never reach the worker’s caches');
  ok(/fetch\(e\.request\.url, \{ cache: 'no-cache'/.test(sw) && /headers\.set\('X-Offline-Copy', '1'\)/.test(sw) && /k\.indexOf\(PREFIX\) === 0 && KEEP\.indexOf\(k\) < 0/.test(sw) && (sw.match(/caches\.open\(SHELL_CACHE\)/g) || []).length === 1 && /async function getShell\(\) \{\s*const c = await caches\.open\(SHELL_CACHE\)/.test(sw),
    'the page is revalidated with the site every time; old caches (only this site’s) go when a new worker takes over, and only installing opens this version’s');
  ok(/navigator\.serviceWorker\.register\('sw\.js'\)/.test(app) && /worker-src 'self'/.test(html), 'app.js registers it, and the CSP allows a worker from the site');
  ok(['courses', 'body'].every((k) => new RegExp(`PREFIX \\+ '${k}'`).test(sw)) && /KEEP = \[[^\]]*COURSE_CACHE, BODY_CACHE\]/.test(sw) && !listed.some((f) => /vendor|courses\//.test(f)), 'a new version keeps the courses and the swing tracker’s files he has, and never fetches them all to install');
}
