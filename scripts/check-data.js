#!/usr/bin/env node
// Checks the data files before they're committed.
// Errors fail the check (exit code 1); warnings are printed for a human to look at.
// Usage:
//   node scripts/check-data.js                    checks data/players.json and every player file it lists
//   node scripts/check-data.js path/to/data.json  checks one player file
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SwingReview = require('../js/review.js');
const TIPS = require('../js/tips.js');
const Book = require('../js/book.js');
const GolfCore = require('../js/core.js');
const Courses = require('../js/courses.js');
const Plan = require('../js/plan.js');
const Short = require('../js/short.js');
const CLUB_RE = /^(Driver|[2-9]w|[2-7]hy|[2-9]i|PW|GW|SW|LW|\d{2}°)$/;
const CORE_KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft'];
// Loose plausibility ranges: outside them is a warning (likely a misread), not an error.
const RANGES = {
  carry_yds: [0, 400], total_yds: [0, 450], ball_speed_mph: [0, 220], launch_deg: [-20, 90],
  apex_ft: [0, 300], landing_deg: [0, 90], hang_time_s: [0, 12], curve_ft: [-500, 500],
  offline_ft: [-700, 700], club_speed_mph: [0, 160], smash_factor: [0, 1.8], spin_rpm: [0, 15000],
};

function readJSON(file, errors) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    errors.push(`not valid JSON, or can't be read: ${e.message}`);
    return null;
  }
}

// Checks one player data file. Returns { errors, warnings, sessions, shots, name }.
// playerId (from players.json) lets swing reviews check their drill links against js/tips.js.
function checkPlayerFile(file, playerId) {
  const errors = [];
  const warnings = [];
  const data = readJSON(file, errors);
  if (!data) return { errors, warnings, sessions: 0, shots: 0 };

  if (!data.player || typeof data.player !== 'object' || !data.player.name) errors.push('top level: "player" needs a "name"');
  if ('rounds_reset' in data && !/^\d{4}-\d{2}-\d{2}$/.test(String(data.rounds_reset))) errors.push('top level: "rounds_reset" must be a day, YYYY-MM-DD (every phone then erases this player\'s rounds from that day or before)');
  if (!Array.isArray(data.sessions)) errors.push('top level: "sessions" must be an array');
  const clubs = data.clubs || {};
  const sessionIds = new Set();
  const shotIds = new Set();

  (data.sessions || []).forEach((s, i) => {
    const where = `session ${s.id || '#' + (i + 1)}`;
    if (!s.id) errors.push(`${where}: missing id`);
    else if (sessionIds.has(s.id)) errors.push(`${where}: duplicate session id`);
    sessionIds.add(s.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) errors.push(`${where}: date must be YYYY-MM-DD`);
    if (!s.device) warnings.push(`${where}: no device`);
    if (!Array.isArray(s.shots)) {
      errors.push(`${where}: "shots" must be an array (use [] for a summary-only session)`);
      return;
    }

    let prevTime = null;
    s.shots.forEach((shot, j) => {
      const w = `${where}, shot ${shot.id || '#' + (j + 1)}`;
      if (!shot.id) errors.push(`${w}: missing id`);
      else if (shotIds.has(shot.id)) errors.push(`${w}: duplicate shot id`);
      shotIds.add(shot.id);

      if (!CLUB_RE.test(shot.club || '')) errors.push(`${w}: club "${shot.club}" isn't a standard name (PW, SW, 9i, 5hy, 5w, Driver…)`);
      else if (!clubs[shot.club]) warnings.push(`${w}: club ${shot.club} is missing from the top-level "clubs" map`);

      if (shot.time != null) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(shot.time)) {
          errors.push(`${w}: time "${shot.time}" must be 24-hour HH:MM`);
        } else {
          if (prevTime && shot.time < prevTime) errors.push(`${w}: ${shot.time} comes before the previous shot's ${prevTime}; keep shots in time order`);
          prevTime = shot.time;
        }
      }

      for (const k of CORE_KEYS) {
        if (!(k in shot)) warnings.push(`${w}: missing key ${k} (use null when the screen doesn't show it)`);
      }
      for (const [k, [lo, hi]] of Object.entries(RANGES)) {
        const v = shot[k];
        if (v == null) continue;
        if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${w}: ${k} must be a number or null`); continue; }
        if (v < lo || v > hi) warnings.push(`${w}: ${k} = ${v} looks out of range; check the photo`);
      }
      // a session marked "shot_level_data": "partial" has shots with only some numbers known
      if (shot.carry_yds == null && s.shot_level_data !== 'partial') warnings.push(`${w}: no carry distance`);
      if ('partial' in shot && shot.partial !== true) warnings.push(`${w}: "partial" should be true (a ball that wasn't a full swing) or left out`);
      // a combine ball: the target it was hit at
      if ('target_yds' in shot && (typeof shot.target_yds !== 'number' || !(shot.target_yds >= 10 && shot.target_yds <= 400))) {
        errors.push(`${w}: "target_yds" must be the combine target in yards (10 to 400), or left out`);
      }
      // a wedge swing for the wedge matrix: how far the lead arm went back, on a clock face
      if ('swing' in shot) {
        if (GolfCore.SWING_LENGTHS.indexOf(shot.swing) < 0) errors.push(`${w}: "swing" must be one of ${GolfCore.SWING_LENGTHS.map((x) => `"${x}"`).join(', ')} (or left out for a full swing)`);
        else if (shot.partial !== true) errors.push(`${w}: a "swing" of ${shot.swing} is a half swing, so it needs "partial": true too`);
      }
      if (typeof shot.carry_yds === 'number' && typeof shot.total_yds === 'number' && shot.total_yds < shot.carry_yds - 5) {
        warnings.push(`${w}: total (${shot.total_yds}) is well short of carry (${shot.carry_yds}); check the photo`);
      }
    });

    // the weather: the temperature at the range, in °F
    if (s.temp_f != null && !(typeof s.temp_f === 'number' && s.temp_f >= -20 && s.temp_f <= 120)) errors.push(`session ${s.id}: "temp_f" must be the temperature in °F (-20 to 120), or left out`);

    // Two rows the same in every field but the id are probably one shot entered twice (rows
    // that only share time, club, carry, total and ball speed can be two real shots).
    const seen = new Map();
    s.shots.forEach((shot) => {
      const key = JSON.stringify(Object.keys(shot).filter((k) => k !== 'id').sort().map((k) => [k, shot[k]]));
      if (seen.has(key)) warnings.push(`${where}: shot ${shot.id} repeats ${seen.get(key)} in every column; check it isn't the same shot twice`);
      else seen.set(key, shot.id);
    });
    // The screen's own averages, when the session kept them: each club's average over every
    // shot in the file should be within a step of the screen's (the screen rounds each shot but
    // averages its unrounded numbers, so half a step can come from the rows and half from the
    // average: Dad's Nov 25 5 hybrid). One that isn't usually means a misread row. (Curve and
    // offline are left out: the screen may average them without their sides.)
    if (s.screen_averages && typeof s.screen_averages === 'object') {
      for (const [club, avgs] of Object.entries(s.screen_averages)) {
        const mine = s.shots.filter((x) => x.club === club);
        if (!mine.length || !avgs || typeof avgs !== 'object') continue;
        for (const [k, want] of Object.entries(avgs)) {
          if (typeof want !== 'number' || !(k in RANGES) || k === 'curve_ft' || k === 'offline_ft') continue;
          const vals = mine.map((x) => x[k]).filter((v) => typeof v === 'number');
          if (vals.length < mine.length) continue;
          const avg = vals.reduce((a2, b2) => a2 + b2, 0) / vals.length, step = Number.isInteger(want) ? 1 : 0.1;
          if (Math.abs(avg - want) > step + 1e-9) warnings.push(`${where}: ${club} ${k} averages ${+avg.toFixed(2)} over the file's ${vals.length} shots but ${want} on the screen; check a row against the photo`);
        }
      }
    }
  });
  // Two sessions on one day with the same device are usually one session (add to it instead),
  // unless both name their venue and the venues differ.
  const byDay = new Map();
  (data.sessions || []).forEach((s) => {
    const k = `${s.date}|${String(s.device || '').toLowerCase()}`;
    const other = byDay.get(k);
    // (dates marked approximate, with a date_note, can coincide)
    if (other && !other.date_note && !s.date_note && !(other.location && s.location && other.location !== s.location)) {
      warnings.push(`sessions ${other.id} and ${s.id} are on the same day with the same device; add the shots to one session`);
    } else if (!other) byDay.set(k, s);
  });

  if (data.baseline_session_id && !sessionIds.has(data.baseline_session_id)) {
    errors.push(`baseline_session_id "${data.baseline_session_id}" doesn't match any session`);
  }

  // personal_goals: [{ id, text, source: "coach" | "me", added: "YYYY-MM-DD", done: false }], and
  // check: false on one the tracker shouldn't measure (js/goals.js)
  let goals = 0;
  if (data.personal_goals != null) {
    if (!Array.isArray(data.personal_goals)) {
      errors.push('"personal_goals" must be an array (use [] for none)');
    } else {
      const goalIds = new Set();
      data.personal_goals.forEach((g, i) => {
        const w = `goal ${g && g.id ? g.id : '#' + (i + 1)}`;
        if (!g || typeof g !== 'object') { errors.push(`${w}: must be an object`); return; }
        if (!g.id) errors.push(`${w}: missing id`);
        else if (goalIds.has(g.id)) errors.push(`${w}: duplicate goal id`);
        goalIds.add(g.id);
        if (typeof g.text !== 'string' || !g.text.trim()) errors.push(`${w}: "text" must be a non-empty string`);
        else if (g.text.length > 140) warnings.push(`${w}: text is ${g.text.length} characters; keep goals short enough to read at a glance`);
        if (g.source !== 'coach' && g.source !== 'me') errors.push(`${w}: "source" must be "coach" or "me"`);
        if (g.added != null && !/^\d{4}-\d{2}-\d{2}$/.test(g.added)) errors.push(`${w}: "added" must be YYYY-MM-DD`);
        if (g.done != null && typeof g.done !== 'boolean') errors.push(`${w}: "done" must be true or false`);
        if (g.check != null && typeof g.check !== 'boolean') errors.push(`${w}: "check" must be true or false`);
      });
      goals = data.personal_goals.length;
    }
  }
  // stat_book_rounds: his real rounds from the Rounds tab's stat book. The page writes them
  // (a phone with a GitHub key saves each round when it's finished): each { v, id, date,
  // course, name, tee, teeName, updated, cards: [{ n, par, yds, tee, app, chips, sand, putts, … }] }.
  let realRounds = 0;
  if (data.stat_book_rounds != null) {
    if (!Array.isArray(data.stat_book_rounds)) {
      errors.push('"stat_book_rounds" must be an array (the page writes it; use [] for none)');
    } else {
      const roundIds = new Set();
      data.stat_book_rounds.forEach((r, i) => {
        const w = `round ${r && r.id ? r.id : '#' + (i + 1)}`;
        if (!Book.okRound(r)) { errors.push(`${w}: needs an id, a date (YYYY-MM-DD) and holes, each with its number and par`); return; }
        if (roundIds.has(r.id)) errors.push(`${w}: duplicate round id`);
        roundIds.add(r.id);
        const odd = [];
        Book.check(r, odd).forEach((m) => errors.push(`${w}: ${m}`));
        odd.forEach((m) => warnings.push(`${w}: ${m}`));
        if (!r.name) warnings.push(`${w}: no course name`);
      });
      realRounds = data.stat_book_rounds.length;
    }
  }
  // stat_book_deleted: rounds deleted on a phone, [{ id, at }] with the time of the delete (the
  // page writes it, so a delete and a change on another phone are settled by which came later).
  if (data.stat_book_deleted != null) {
    if (!Array.isArray(data.stat_book_deleted) || data.stat_book_deleted.some((d) => !d || typeof d.id !== 'string' || !d.id || typeof d.at !== 'string' || isNaN(Date.parse(d.at)))) {
      errors.push('"stat_book_deleted" must be a list of { "id": "<round id>", "at": "<the time it was deleted>" } (the page writes it)');
    }
  }
  // range_plans: the range plans hit (Practice, "Range plan"), [{ id, date, steps: [{ kind, club,
  // balls, from, to, … }] }], for telling that day's shots apart (js/plan.js). The page writes them.
  let plans = 0;
  if (data.range_plans != null) {
    if (!Array.isArray(data.range_plans)) {
      errors.push('"range_plans" must be an array (the page writes it; use [] for none)');
    } else {
      const planIds = new Set();
      data.range_plans.forEach((p, i) => {
        const w = `range plan ${p && p.id ? p.id : '#' + (i + 1)}`, why = Plan.trouble(p);
        if (why) { errors.push(`${w}: ${why}`); return; }
        if (planIds.has(p.id)) errors.push(`${w}: duplicate id`);
        planIds.add(p.id);
      });
      plans = data.range_plans.length;
    }
  }
  // short_game_tests: the putting and chipping tests (Practice, "Short game"), [{ id, test, date,
  // time, where, got: { spot: how many of its 5 counted } }] (js/short.js). The page writes them.
  let tests = 0;
  if (data.short_game_tests != null) {
    if (!Array.isArray(data.short_game_tests)) {
      errors.push('"short_game_tests" must be an array (the page writes it; use [] for none)');
    } else {
      const testIds = new Set();
      data.short_game_tests.forEach((t, i) => {
        const w = `short-game test ${t && t.id ? t.id : '#' + (i + 1)}`, why = Short.trouble(t);
        if (why) { errors.push(`${w}: ${why}`); return; }
        if (testIds.has(t.id)) errors.push(`${w}: duplicate id`);
        testIds.add(t.id);
      });
      tests = data.short_game_tests.length;
    }
  }
  // equipment (optional): { note, hand ("L" or "R"), bag: { "7i": { "model": "Lynx Black Cat", "loft_deg": 33 }, ... } }
  // The page sets each club's launch target from its loft (loft_deg may be null when unknown).
  if (data.equipment != null) {
    const eq = data.equipment, ok = typeof eq === 'object' && !Array.isArray(eq);
    if (!ok) errors.push('"equipment" must be an object');
    if (ok && eq.hand != null && eq.hand !== 'L' && eq.hand !== 'R') errors.push('equipment.hand must be "L" or "R"');
    if (ok && eq.bag != null) {
      if (typeof eq.bag !== 'object' || Array.isArray(eq.bag)) errors.push('equipment.bag must be an object like { "7i": { "model": "…", "loft_deg": 33 } }');
      else Object.entries(eq.bag).forEach(([club, spec]) => {
        const w = `equipment.bag.${club}`;
        if (!CLUB_RE.test(club)) errors.push(`${w}: "${club}" isn't a standard club name`);
        if (!spec || typeof spec !== 'object') { errors.push(`${w} must be an object`); return; }
        if (spec.model != null && typeof spec.model !== 'string') errors.push(`${w}.model must be text`);
        if (spec.loft_deg != null) {
          if (typeof spec.loft_deg !== 'number' || !Number.isFinite(spec.loft_deg)) errors.push(`${w}.loft_deg must be a number of degrees or null`);
          else if (spec.loft_deg < 5 || spec.loft_deg > 65) warnings.push(`${w}.loft_deg = ${spec.loft_deg}° looks out of range`);
        }
      });
    }
  }
  // A session that repeats another's shots is probably one range session added twice under two
  // dates (a past session's stats screens look like a new session's): most of its shots match the
  // other's, club by club, in carry, total, ball speed, launch and landing.
  {
    const sig = (x) => [x.club, x.carry_yds, x.total_yds, x.ball_speed_mph, x.launch_deg, x.landing_deg];
    const full = (x) => x && sig(x).slice(1).filter((v) => typeof v === 'number').length >= 3;
    const list = (data.sessions || []).filter((s) => s && Array.isArray(s.shots));
    list.forEach((b, j) => list.slice(0, j).forEach((a) => {
      const pool = new Map();
      a.shots.filter(full).forEach((x) => { const k = JSON.stringify(sig(x)); pool.set(k, (pool.get(k) || 0) + 1); });
      const mine = b.shots.filter(full);
      let same = 0;
      mine.forEach((x) => { const k = JSON.stringify(sig(x)), n = pool.get(k) || 0; if (n) { same++; pool.set(k, n - 1); } });
      if (mine.length >= 10 && same >= 0.8 * mine.length) warnings.push(`session ${b.id}: ${same} of its ${mine.length} shots match session ${a.id}'s in carry, total, ball speed, launch and landing; check it isn't the same range session added twice`);
    }));
  }
  // combine (optional): the combine's targets, when Matthew sets them ({ targets: [yds], driver: yds
  // or null }); without it, the first combine's are the plan. Every combine should use the plan's
  // targets, or its score won't compare.
  if (data.combine != null) {
    const cb = data.combine;
    if (typeof cb !== 'object' || !Array.isArray(cb.targets) || !cb.targets.length || !cb.targets.every((y) => typeof y === 'number' && y >= 10 && y <= 400)) {
      errors.push('combine: "targets" must be a list of yardages (10 to 400)');
    }
    if (cb && cb.driver != null && !(typeof cb.driver === 'number' && cb.driver >= 50 && cb.driver <= 400)) errors.push('combine: "driver" must be a yardage (50 to 400) or null');
  }
  {
    // the plan the page scores against (GolfCore.combinePlan): the drive from the first combine with one
    const all = GolfCore.combines(data.sessions || []);
    const cp = GolfCore.combinePlan({}, data.sessions || [], data.combine && Array.isArray(data.combine.targets) ? data.combine : null);
    const plan = { targets: cp.targets.map((t) => t.yds), driver: cp.driver ? cp.driver.yds : null };
    all.forEach((c) => {
      const off = c.targets.filter((t) => (t.driver ? t.yds !== plan.driver : plan.targets.indexOf(t.yds) < 0)).map((t) => (t.driver ? 'a drive to ' : '') + t.yds);
      if (off.length) warnings.push(`session ${c.session.id}: combine target${off.length > 1 ? 's' : ''} ${off.join(', ')} aren't the plan's (${plan.targets.join(', ')}${plan.driver ? ', driver ' + plan.driver : ''}), so its score won't compare`);
    });
  }
  // yardage_chart (optional): how far each club goes from an estimate or a fitting, not a range
  // session: { date, source, clubs: { "7i": { carry_yds, total_yds, ball_speed_mph,
  // club_speed_mph } } }, each a number or [low, high]. The game plays it for each club until a
  // range session from its date on has the club.
  let chartClubs = 0;
  if (data.yardage_chart != null) {
    const ch = data.yardage_chart, w = 'yardage_chart';
    if (typeof ch !== 'object' || Array.isArray(ch)) errors.push(`${w} must be an object`);
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ch.date || '')) errors.push(`${w}.date must be the day it was added, YYYY-MM-DD (range sessions from that day on replace it)`);
      if (ch.typed != null && ch.typed !== true) errors.push(`${w}.typed must be true, or left out`);
      if (!ch.clubs || typeof ch.clubs !== 'object' || Array.isArray(ch.clubs) || !Object.keys(ch.clubs).length) errors.push(`${w}.clubs must list each club, like { "7i": { "carry_yds": 153, "total_yds": 160 } }`);
      else Object.entries(ch.clubs).forEach(([club, x]) => {
        const wc = `${w}.clubs.${club}`;
        if (!CLUB_RE.test(club)) errors.push(`${wc}: "${club}" isn't a standard club name`);
        else if (!clubs[club] && !((data.equipment || {}).bag || {})[club]) warnings.push(`${wc}: club ${club} is missing from the top-level "clubs" map`);
        if (!x || typeof x !== 'object' || Array.isArray(x)) { errors.push(`${wc} must be an object`); return; }
        if (x.guess != null && x.guess !== true) errors.push(`${wc}.guess must be true, or left out`);
        if (x.guess === true && ch.typed !== true) warnings.push(`${wc} is a guess, in a chart he didn't type in himself`);
        const mid = {};
        for (const k of ['carry_yds', 'total_yds', 'ball_speed_mph', 'club_speed_mph']) {
          const v = x[k];
          if (v == null) continue;
          const one = typeof v === 'number' && Number.isFinite(v), two = Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) && v[0] <= v[1];
          if (!one && !two) { errors.push(`${wc}.${k} must be a number or a [low, high] range`); continue; }
          mid[k] = one ? v : (v[0] + v[1]) / 2;
          const [lo, hi] = RANGES[k];
          if (mid[k] <= lo || mid[k] > hi) warnings.push(`${wc}.${k} = ${JSON.stringify(v)} looks out of range`);
        }
        if (mid.carry_yds == null) errors.push(`${wc} needs carry_yds`);
        else chartClubs++;
        if (mid.carry_yds != null && mid.total_yds != null && mid.total_yds < mid.carry_yds) warnings.push(`${wc}: total is shorter than carry`);
      });
    }
  }
  // my_courses (optional): the ids of the courses he plays, in the order he starred them (Rounds →
  // Your courses). The page passes over an id it doesn't know, so that's only a warning.
  if (data.my_courses != null) {
    const mine = data.my_courses, known = Courses.list.concat(Courses.cards || []).map((x) => x.id);
    if (!Array.isArray(mine) || !mine.every((id) => typeof id === 'string' && id)) errors.push('"my_courses" must be a list of course ids, like ["sharp-park"]');
    else {
      mine.filter((id, i) => mine.indexOf(id) !== i).forEach((id) => errors.push(`my_courses has "${id}" twice`));
      mine.filter((id) => known.indexOf(id) < 0).forEach((id) => warnings.push(`my_courses: "${id}" isn't a course in js/courses.js`));
    }
  }
  // swing_reviews (optional): frames from a swing video with markup; see CLAUDE.md and js/review.js.
  let reviews = 0;
  if (data.swing_reviews != null) {
    if (!Array.isArray(data.swing_reviews)) errors.push('"swing_reviews" must be an array (use [] for none)');
    else {
      const ids = new Set();
      const tips = playerId ? TIPS[playerId] || TIPS.anyone : null;
      const ctx = {
        fileExists: (src) => fs.existsSync(path.join(ROOT, src)),
        clubOk: (c) => CLUB_RE.test(c),
        sessionExists: (id) => sessionIds.has(id),
        drillExists: tips ? (key) => { const m = /^([\w-]+):(\d+)$/.exec(key); const f = m && tips.focus.find((x) => x.id === m[1]); return !!(f && f.drills[+m[2]]); } : null
      };
      data.swing_reviews.forEach((r) => {
        if (r && r.id) { if (ids.has(r.id)) errors.push(`swing review ${r.id}: duplicate id`); ids.add(r.id); }
        const res = SwingReview.validate(r, ctx);
        errors.push(...res.errors);
        warnings.push(...res.warnings);
      });
      reviews = data.swing_reviews.length;
    }
  }
  return { errors, warnings, sessions: sessionIds.size, shots: shotIds.size, goals, reviews, chartClubs, realRounds, plans, tests, name: data.player && data.player.name };
}

// Checks data/players.json. Returns { errors, warnings, files: [{ id, name, file }] }.
function checkRegistry(file) {
  const errors = [];
  const files = [];
  const reg = readJSON(file, errors);
  if (!reg) return { errors, warnings: [], files };
  if (!Array.isArray(reg.players) || !reg.players.length) {
    errors.push('"players" must be a non-empty array');
    return { errors, warnings: [], files };
  }
  const ids = new Set();
  reg.players.forEach((p, i) => {
    const where = `player ${p && p.id ? p.id : '#' + (i + 1)}`;
    if (!p || typeof p !== 'object') { errors.push(`${where}: must be an object`); return; }
    if (!/^[a-z0-9-]+$/.test(p.id || '')) errors.push(`${where}: id must be lowercase letters, digits or dashes (it's used in ?player=)`);
    else if (ids.has(p.id)) errors.push(`${where}: duplicate id`);
    ids.add(p.id);
    if (!p.name) errors.push(`${where}: missing name`);
    if (!/^data\/[\w.-]+\.json$/.test(p.file || '')) errors.push(`${where}: file must look like data/<name>.json`);
    else if (!fs.existsSync(path.join(ROOT, p.file))) errors.push(`${where}: ${p.file} doesn't exist`);
    else files.push({ id: p.id, name: p.name, file: p.file });
  });
  return { errors, warnings: [], files };
}

function report(label, res) {
  for (const w of res.warnings) console.log(`⚠ ${label}: ${w}`);
  for (const e of res.errors) console.log(`✗ ${label}: ${e}`);
}
function summary(res) {
  return `${res.sessions} sessions, ${res.shots} shots, ${res.goals} goal${res.goals === 1 ? '' : 's'}${res.reviews ? `, ${res.reviews} swing review${res.reviews === 1 ? '' : 's'}` : ''}${res.chartClubs ? `, a yardage chart of ${res.chartClubs} clubs` : ''}${res.realRounds ? `, ${res.realRounds} round${res.realRounds === 1 ? '' : 's'} on the course` : ''}${res.plans ? `, ${res.plans} range plan${res.plans === 1 ? '' : 's'}` : ''}${res.tests ? `, ${res.tests} short-game test${res.tests === 1 ? '' : 's'}` : ''}${res.warnings.length ? `, ${res.warnings.length} warning(s)` : ''}`;
}

// js/tips.js: each drill's animation must draw, and a video id must look like a YouTube id.
function checkTips() {
  const DrillArt = require('../js/drillart.js');
  const errors = [], warnings = [];
  let drills = 0, videos = 0;
  Object.entries(TIPS).forEach(([pid, t]) => (t.focus || []).forEach((f) => (f.drills || []).forEach((d, i) => {
    const w = `${pid}/${f.id}:${i} ${d.name}`;
    drills++;
    if (!d.art) warnings.push(`${w}: no animation`);
    else {
      DrillArt.validate(d.art).forEach((e) => errors.push(`${w}: ${e}`));
      try { d.art.frames.forEach((fr, k) => DrillArt.render(d.art, k, {})); } catch (e) { errors.push(`${w}: animation doesn't draw (${e.message})`); }
    }
    if (d.video) {
      videos++;
      if (!/^[\w-]{11}$/.test(d.video.id || '')) errors.push(`${w}: video id "${d.video.id}" isn't an 11-character YouTube id`);
      if (!d.video.title || !d.video.by) errors.push(`${w}: video needs a title and "by" (the coach)`);
    }
  })));
  return { errors, warnings, drills, videos };
}

let failed = 0;
const arg = process.argv[2];
if (arg) {
  const res = checkPlayerFile(arg);
  report(path.basename(arg), res);
  failed += res.errors.length;
  if (!res.errors.length) console.log(`✓ ${path.basename(arg)}: ${summary(res)}`);
} else {
  const reg = checkRegistry(path.join(ROOT, 'data', 'players.json'));
  report('data/players.json', reg);
  failed += reg.errors.length;
  if (!reg.errors.length) console.log(`✓ data/players.json: ${reg.files.length} players`);
  for (const p of reg.files) {
    const res = checkPlayerFile(path.join(ROOT, p.file), p.id);
    if (res.name && res.name !== p.name) res.warnings.push(`player.name "${res.name}" differs from the name in players.json ("${p.name}")`);
    report(p.file, res);
    failed += res.errors.length;
    if (!res.errors.length) console.log(`✓ ${p.file} (${p.name}): ${summary(res)}`);
  }
  const tips = checkTips();
  report('js/tips.js', tips);
  failed += tips.errors.length;
  if (!tips.errors.length) console.log(`✓ js/tips.js: ${tips.drills} drills, ${tips.videos} with a coach's video${tips.warnings.length ? `, ${tips.warnings.length} warning(s)` : ''}`);
}
if (failed) console.log(`\n${failed} error(s)`);
process.exit(failed ? 1 : 0);
