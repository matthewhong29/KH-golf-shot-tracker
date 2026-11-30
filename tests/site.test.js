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
