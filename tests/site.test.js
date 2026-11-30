// Tests for the whole site (accessibility, offline, the GitHub key, loading). Loaded by tests/core.test.js, which runs them all:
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
  ok(btns.length === 6 && btns.every((b) => /data-action="tab"/.test(b) && /data-tab="\w+"/.test(b) && /type="button"/.test(b)) && /aria-current="page"/.test(btns[0]),
    'the tab bar: six buttons with data-tab, the first marked aria-current="page"');
  ok(!/role="tab|aria-selected/.test(nav + css) && /setAttribute\('aria-current', 'page'\)/.test(app), 'no half-done tabs pattern left (role=tab, aria-selected); render() moves aria-current');
}

// Tab names are 16px everywhere (only the current one shows on a narrow phone, and its button
// takes the width of its name, so it never runs past the edge of the screen).
{
  const tabRules = css.split('}').filter((r) => /nav\.tabs/.test(r));
  ok(!tabRules.some((r) => /font-size:\s*1[0-5](\.\d+)?px/.test(r)), 'no tab bar rule sets text under 16px');
  ok(/nav\.tabs\.compact button\[aria-current="page"\]\{flex:0 0 auto/.test(css), 'on a narrow phone the current tab is as wide as its name');
}
