/* The H Golf Shot Tracker: UI. Needs js/core.js (GolfCore) and js/tips.js (GolfTips). */
(function () {
  'use strict';
  const C = window.GolfCore;
  const TIPS = window.GolfTips || {};
  const PLAN = window.GolfPlan || null;
  const GG = window.GolfGoals || null;
  const SG = window.GolfShort || null;
  const SHAPE = window.GolfShape || null;
  const YR = window.GolfYear || null;
  const LS = 'golfTracker.v3';
  const REGISTRY_URL = 'data/players.json';
  const OPTIONAL_KEYS = ['club_speed_mph', 'smash_factor', 'spin_rpm'];
  // Used until data/players.json loads (and if it can't).
  const DEFAULT_PLAYERS = [
    { id: 'dad', name: 'Dad', file: 'data/dad_golf_data.json' },
    { id: 'matthew', name: 'M2', file: 'data/matthew_golf_data.json' },
    { id: 'brother', name: 'M3', file: 'data/brother_golf_data.json' }
  ];
  // Where goals are saved when a phone has a GitHub key (players.json "github" overrides this).
  const DEFAULT_GITHUB = { repo: 'matthewhong29/KH-golf-shot-tracker', branch: 'main' };
  function validGithub(g) { return g && /^[\w.-]+\/[\w.-]+$/.test(g.repo || '') ? { repo: g.repo, branch: g.branch || 'main' } : null; }
  // A setup link from another phone or computer (Data & backup → Set up another phone or
  // computer) carries the GitHub key in the address's # part, which never goes to the site. It's
  // taken out of the address at once, before anything else reads it, and saved only when he taps
  // Save, after the same checks as a pasted key. null: no key came; '': the link was cut short.
  let setupKey = takeSetupKey();
  function takeSetupKey() {
    const got = C.setupKeyFrom(window.location.hash);
    if (!got) return null;
    try { history.replaceState(history.state, '', window.location.pathname + window.location.search + (got.rest ? '#' + got.rest : '')); } catch (e) { /* sandboxed */ }
    return got.key;
  }

  // ---------------------------------------------------------------------------
  // Players and per-player state
  // ---------------------------------------------------------------------------
  function loadJSON(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function saveJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function validPlayers(list) { return Array.isArray(list) && list.length && list.every((p) => p && p.id && p.file) ? list : null; }
  function urlPlayer() { try { return new URLSearchParams(window.location.search).get('player'); } catch (e) { return null; } }
  function lastPlayer() { try { return localStorage.getItem(LS + '.lastPlayer'); } catch (e) { return null; } }

  // v2 kept Dad's edits under one key; carry them over once.
  (function migrate() {
    try {
      const old = localStorage.getItem('golfTracker.v2');
      if (old && !localStorage.getItem(LS + '.dad.local')) localStorage.setItem(LS + '.dad.local', old);
      const oldB = localStorage.getItem('golfTracker.bundleCache');
      if (oldB && !localStorage.getItem(LS + '.dad.bundle')) localStorage.setItem(LS + '.dad.bundle', oldB);
    } catch (e) { /* storage blocked */ }
  })();

  let players = validPlayers(loadJSON(LS + '.players')) || DEFAULT_PLAYERS;
  let github = validGithub(loadJSON(LS + '.github')) || DEFAULT_GITHUB;
  // The player the link asked for, kept until data/players.json has loaded: a player added since
  // this phone last saw the list isn't in it yet, and the address is rewritten below.
  let askedFor = urlPlayer();
  let playerId = C.resolvePlayer(players, urlPlayer(), lastPlayer());
  let bundle = null;            // this player's data file
  let bundleSha = null;         // its sha on GitHub, when it came from there (to see if it's changed)
  let bundleStatus = 'loading'; // loading | fresh | offline (an older copy) | missing (no copy)
  let bundleError = null;       // why the newest copy didn't load: { kind: 'offline' | 'http' | 'bad', status }
  let local = null;             // this player's edits on this device
  let data = null;              // merged view
  // The tab is in the address (?player=dad#rounds), so a link or a reload opens on it; without
  // one, the tab open before a reload, kept for this browser tab only (a new visit opens on Stats).
  const TAB_KEY = LS + '.tab', TAB_IDS = ['stats', 'progress', 'tips', 'rounds', 'game', 'sessions'];
  function hashTab() { const m = /^#([a-z]+)/.exec(window.location.hash || ''); return m && TAB_IDS.indexOf(m[1]) >= 0 ? m[1] : null; }
  function savedTab() { const h = hashTab(); if (h) return h; try { const t = sessionStorage.getItem(TAB_KEY); return TAB_IDS.indexOf(t) >= 0 ? t : 'stats'; } catch (e) { return 'stats'; } }
  function saveTab(t) { try { sessionStorage.setItem(TAB_KEY, t); } catch (e) { /* private mode: it just opens on Stats */ } }
  // Practice's club, section and the numbers typed into Check a shot, kept on this phone for each
  // player, so a reload (Safari reloads a page left in the background, say while the camera takes
  // the range screen) or a switch to another player and back keeps them. The typed numbers are
  // kept for a range session's few hours; checked: their result was showing.
  const PRACTICE_VIEWS = ['range', 'swing', 'short', 'drills'], CHECK_NUMS = ['carry', 'ball', 'launch', 'off'], CHECK_KEEP_MS = 4 * 3600 * 1000;
  function checkState(ck) {
    const c = {};
    CHECK_NUMS.forEach((k) => { if (C.isNum(ck && ck[k])) c[k] = ck[k]; });
    if (ck && (ck.dir === 'L' || ck.dir === 'R')) c.dir = ck.dir;
    if (ck && ck.unit === 'yds') c.unit = 'yds';  // offline in yards (Rapsodo, Toptracer's games); feet otherwise
    if (ck && ck.checked) c.checked = true;
    return c;
  }
  function savedPractice() {
    const p = loadJSON(key('practice')), out = {};
    if (!p || typeof p !== 'object') return out;
    if (typeof p.club === 'string' && p.club) out.practiceClub = p.club;
    if (PRACTICE_VIEWS.indexOf(p.view) >= 0) out.practiceView = p.view;
    if (p.check && typeof p.check === 'object' && Date.now() - (Number(p.checkAt) || 0) < CHECK_KEEP_MS) out.check = checkState(p.check);
    return out;
  }
  // typed: the check's numbers changed (so they're kept a few hours from now)
  function savePractice(typed) {
    const prev = loadJSON(key('practice'));
    saveJSON(key('practice'), { club: ui.practiceClub || null, view: ui.practiceView, check: checkState(ui.check),
      checkAt: typed || !prev ? Date.now() : Number(prev.checkAt) || 0 });
  }
  // Whether he's in the middle of a range plan on this phone (Practice; plState below): the site opens
  // straight back on it. One left alone for 4 hours is over (plTidy ends it).
  const TRIP_KEEP_MS = 4 * 3600 * 1000;
  function tripGoing() {
    const t = loadJSON(key('trip')), n = PLAN && t && typeof t === 'object' ? t.now : null;
    return !!n && Array.isArray(n.steps) && Date.now() - (Number(n.tapped) || 0) < TRIP_KEEP_MS;
  }
  const ui = freshUI();
  if (setupKey !== null) Object.assign(ui, { tab: 'sessions', sessionsView: 'data' });

  function freshUI() {
    const going = tripGoing();
    return Object.assign({
      tab: going && !hashTab() ? 'tips' : savedTab(), scope: null, dispClub: 'All', progClub: null, progMetric: 'carry_yds', progCmp: 'auto', gapView: 'map', lzCmp: '', lzClub: 'All', statClub: null, shapeClub: 'All', openTip: null,
      rp: { club: 'All', idx: 0, speed: 1, view: 'follow', best: false },
      game: { setup: false, card: false, dir: null, tg: null },
      plan: { open: false, hole: 1, club: null, off: 0 },
      trip: { open: going, done: null, ending: false },
      book: { setup: false, open: null, set: null, home: false, kept: null, gps: false, yards: false, fix: false, as: null, fam: null, from: null, who: false },
      goalsEdit: false, goalsAll: false, goalSrc: 'me', practiceClub: null, check: {}, practiceView: 'range', sgFold: {}, year: null, rvFrame: {}, rvMarks: true,
      sessionsView: 'list', sessionId: null, newSession: false, addMode: null, editNotes: false,
      entry: { club: null, other: false, swing: '', target: null, dir: { curve_ft: null, offline_ft: null } },
      imp: { text: '', parsed: null, columns: null, sig: '', include: {}, flips: {}, defaultClub: '', lateralUnit: 'ft', apexUnit: 'ft' }
    }, savedPractice());
  }
  function playerInfo() { return players.find((p) => p.id === playerId) || players[0]; }
  function key(kind) { return LS + '.' + playerId + '.' + kind; }
  // Goals changed on this device: new ones, edits (done/text) and removals of file goals.
  function emptyGoals() { return { added: [], edits: {}, removed: [] }; }
  // sessions: the ones added on this device, kept whole; edits: { session id: what this device
  // changed in a session from the data file } (C.applyEdits shows it on top of the file's copy);
  // outbox: { session id: true }, the sessions waiting to go into the data file (syncSessions);
  // plans: the range plans finished here that aren't in it yet (js/plan.js), which go up with them.
  function emptyLocal() { return { sessions: [], edits: {}, hidden: [], player: null, baselineSessionId: null, goals: emptyGoals(), outbox: {}, plans: [], tests: [], testsGone: [] }; }
  // This device's edits, checked over, so a corrupt or hand-edited copy can't break the page.
  function loadLocal(k) {
    const d = loadJSON(k || key('local'));
    const l = d && typeof d === 'object' && Array.isArray(d.sessions) ? Object.assign(emptyLocal(), d) : emptyLocal();
    const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    l.sessions = l.sessions.filter((s) => obj(s) && s.id != null && s.id !== '')
      .map((s) => Object.assign({}, s, { id: String(s.id), shots: Array.isArray(s.shots) ? s.shots.filter(obj) : [] }));
    const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : null);
    const edits = obj(l.edits) ? l.edits : {};
    l.edits = {};
    Object.keys(edits).forEach((id) => {
      const e = edits[id];
      if (!obj(e)) return;
      const o = {};
      if (strs(e.notes)) o.notes = strs(e.notes);
      if (strs(e.gone) && e.gone.length) o.gone = strs(e.gone);
      if (Array.isArray(e.added) && e.added.some(obj)) o.added = e.added.filter(obj);
      if (!C.emptyEdit(o)) l.edits[id] = o;
    });
    if (!Array.isArray(l.hidden)) l.hidden = [];
    const box = obj(l.outbox) ? l.outbox : {};
    l.outbox = {};
    Object.keys(box).forEach((id) => { if (box[id] === true) l.outbox[id] = true; });
    l.plans = PLAN ? PLAN.merge(l.plans, []) : [];
    l.tests = SG ? SG.merge(l.tests, []) : Array.isArray(l.tests) ? l.tests : [];
    l.testsGone = strs(l.testsGone) || [];
    if (!obj(l.player)) l.player = null;
    const g = obj(l.goals) ? l.goals : {};
    l.goals = { added: Array.isArray(g.added) ? g.added.filter(obj) : [], edits: obj(g.edits) ? g.edits : {}, removed: Array.isArray(g.removed) ? g.removed : [] };
    return l;
  }
  // A swing review from the data file: its frames are images, so any markup in them is dropped
  // (only the built-in example draws its frames) and the sizes are kept as numbers.
  function safeReview(r) {
    const frames = r.frames.filter((f) => f && typeof f === 'object').map((f) => {
      const o = Object.assign({}, f, { w: Number(f.w) > 0 ? Number(f.w) : 360, h: Number(f.h) > 0 ? Number(f.h) : 640 });
      delete o.svg; delete o.thumb;
      return o;
    });
    return Object.assign({}, r, { frames });
  }
  function saveLocal() { if (!saveJSON(key('local'), local)) toast('Couldn’t save on this device. Export a backup from Data & backup.'); }
  function loadPlayerState() {
    bundle = loadJSON(key('bundle'));
    bundleSha = null;
    bundleStatus = 'loading';
    local = loadLocal();
    data = merge();
    plTidy();
    gmApplyReset();
  }
  // The address says whose page and which tab: ?player=dad#rounds. It's rewritten in place (the
  // history entry keeps its state, which says when a session's details are open, unless the
  // player changed).
  function setURL() {
    try {
      const q = '?player=' + encodeURIComponent(playerId), want = q + '#' + ui.tab;
      if (window.location.search + window.location.hash !== want) history.replaceState(window.location.search === q ? history.state : null, '', window.location.pathname + want);
    } catch (e) { /* file:// or sandboxed */ }
  }
  // A session's details open as a page of their own in the history, so Back closes them.
  function pushSession(id) { try { history.pushState({ session: id }, '', window.location.pathname + '?player=' + encodeURIComponent(playerId) + '#sessions'); } catch (e) { /* sandboxed */ } }
  function pushedSession() { try { return history.state && history.state.session ? String(history.state.session) : null; } catch (e) { return null; } }
  function switchPlayer(id) {
    if (!players.some((p) => p.id === id)) return;
    askedFor = null;
    if (gmMo) gmMotionStop();
    bkGpsStop();
    bkG.mark = null;
    const tab = ui.tab, yards = ui.book.yards;
    playerId = id;
    try { localStorage.setItem(LS + '.lastPlayer', id); } catch (e) { /* ignore */ }
    setURL();
    loadPlayerState();
    Object.assign(ui, freshUI(), { tab }, pic ? { sessionsView: 'photos' } : {});
    ui.book.yards = yards;
    if (pic) Object.assign(pic, { club: null, plan: null });
    render();
    if (!pic || tab !== 'sessions') window.scrollTo(0, 0);
    fetchBundle();
    setTimeout(gmPrefetch, 1500);
  }

  function fileSessions() { return bundle && Array.isArray(bundle.sessions) ? bundle.sessions : []; }
  function fileSession(id) { return fileSessions().find((s) => s.id === id) || null; }
  // Merged view: the file's sessions minus the ones deleted here, each with this device's changes
  // on top, plus the sessions added here (C.mergeLocalSessions). A whole copy of a file session
  // kept by an older version of the page becomes just its changes the first time the file is here.
  function merge() {
    const b = bundle || {};
    if (bundle) {
      const rec = C.reconcileLocal(fileSessions(), local);
      if (rec.changed) { local = rec.local; saveLocal(); }
    }
    const sessions = C.mergeLocalSessions(fileSessions(), local).map((x) => Object.assign({}, x.s, { _source: x.source }));
    return {
      player: local.player || b.player || { name: playerInfo().name },
      clubs: Object.assign({}, b.clubs || {}, local.clubs || {}),
      equipment: b.equipment || null,
      yardageChart: C.yardageChart(b.yardage_chart),
      // the combine's targets when the file sets them ({ targets: [yds], driver: yds }); else the first combine's
      combine: b.combine && typeof b.combine === 'object' ? b.combine : null,
      // local.baselineSessionId: null = use the file's; '' = none (first session per club)
      baseline_session_id: local.baselineSessionId != null ? (local.baselineSessionId || null) : (b.baseline_session_id || null),
      goals: C.mergeGoals(b.personal_goals, local.goals),
      swingNotes: (Array.isArray(b.swing_notes) ? b.swing_notes : []).filter((x) => x && typeof x.note === 'string' && x.note.trim()),
      dataQuality: C.asList(b.data_quality),
      plans: PLAN ? PLAN.merge(b.range_plans, local.plans) : [],
      tests: SG ? SG.merge(b.short_game_tests, local.tests, local.testsGone) : [],
      reviews: (Array.isArray(b.swing_reviews) ? b.swing_reviews : [])
        .filter((r) => r && r.id && Array.isArray(r.frames) && r.frames.length).map(safeReview).filter((r) => r.frames.length)
        .sort((x, y) => String(y.date || '').localeCompare(String(x.date || ''))),
      sessions
    };
  }
  function refresh() { const spot = focusSpot(document.activeElement); data = merge(); render(); keepFocus(spot); }
  // Goals only change the goals bar, so that's all that's drawn again (a full redraw would
  // stop a shot in flight on the Game tab, or clear a number being typed).
  function refreshGoals() { const spot = focusSpot(document.activeElement); data = merge(); renderGoals(); keepFocus(spot); }
  // New data that arrives while he's typing a number or in the middle of a swing waits until
  // he's done, so it never clears what he typed or resets the meter mid-swing. goalsOnly: only
  // the goals changed, so only the goals bar is drawn again (unless a full redraw is waiting).
  let refreshTimer = 0, refreshAll = false;
  function userBusy() {
    const a = document.activeElement;
    if (fvOn()) return true; // a swing video or the live tracker's open over the page
    if (a && (/^(TEXTAREA|SELECT)$/.test(a.tagName) || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range)$/.test(a.type)))) return true;
    return !!gm && (gm.busy || gmSwinging() || (!!gmMo && !!gmMo.phase && gmMo.phase !== 'idle'));
  }
  function refreshWhenFree(goalsOnly) {
    if (!goalsOnly) refreshAll = true;
    clearInterval(refreshTimer); refreshTimer = 0;
    const go = () => { const all = refreshAll; refreshAll = false; if (all) refresh(); else { refreshGoals(); renderBanner(); } };
    if (!userBusy()) { go(); return; }
    renderBanner();
    refreshTimer = setInterval(() => { if (!userBusy()) { clearInterval(refreshTimer); refreshTimer = 0; go(); } }, 700);
  }
  // Whether two copies of a data file differ only in their goals.
  function onlyGoalsDiffer(a, b) {
    if (!a || !b) return false;
    return JSON.stringify(Object.assign({}, a, { personal_goals: null })) === JSON.stringify(Object.assign({}, b, { personal_goals: null }));
  }
  function stripUI(s) { const o = Object.assign({}, s); delete o._source; return o; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function getSession(id) { return data.sessions.find((s) => s.id === id) || null; }
  function baselineSession() { return getSession(data.baseline_session_id); }
  function playerName() { return (data.player && data.player.name) || playerInfo().name; }

  // This device's changes to a session. One added here is changed in place; for one from the data
  // file only the change is kept (local.edits), so the file's later fixes still show under it.
  function ownSession(id) { return local.sessions.find((x) => x.id === id) || null; }
  function editOf(id) { return local.edits[id] || (local.edits[id] = {}); }
  function tidyEdit(id) { if (C.emptyEdit(local.edits[id])) delete local.edits[id]; }
  function setNotes(id, lines) {
    const own = ownSession(id), f = fileSession(id);
    if (own) own.coaching_notes = lines;
    else if (f) {
      const e = editOf(id);
      if (JSON.stringify(C.asList(f.coaching_notes)) === JSON.stringify(lines)) delete e.notes; else e.notes = lines;
      tidyEdit(id);
    } else return;
    saveLocal();
    refresh();
  }
  function addShots(id, list) {
    const s = getSession(id), own = ownSession(id);
    if (!s || !list.length) return;
    if (own) {
      if (!Array.isArray(own.shots)) own.shots = [];
      if (own.shot_level_data === false) own.shot_level_data = true;
      list.forEach((src) => own.shots.push(finalizeShot(own, src)));
    } else {
      const e = editOf(id), cur = { id, shots: C.sessionShots(s).slice() };
      e.added = e.added || [];
      list.forEach((src) => { const shot = finalizeShot(cur, src); cur.shots.push(shot); e.added.push(shot); });
    }
    saveLocal();
    refresh();
  }
  function removeShot(id, shot) {
    const own = ownSession(id);
    if (own) own.shots = (own.shots || []).filter((x) => x !== shot && !(shot.id && x && x.id === shot.id));
    else if (fileSession(id) && shot.id) {
      const e = editOf(id), i = (e.added || []).findIndex((x) => x.id === shot.id);
      if (i >= 0) e.added.splice(i, 1);
      else if ((e.gone || (e.gone = [])).indexOf(shot.id) < 0) e.gone.push(shot.id);
      tidyEdit(id);
    } else return;
    saveLocal();
    refresh();
  }
  function revertSession(id) {
    delete local.edits[id];
    delete local.outbox[id];
    if (fileSession(id)) local.sessions = local.sessions.filter((x) => x.id !== id);
    saveLocal();
    refresh();
  }
  function deleteSession(id) {
    local.sessions = local.sessions.filter((x) => x.id !== id);
    delete local.edits[id];
    delete local.outbox[id];
    if (fileSession(id) && local.hidden.indexOf(id) < 0) local.hidden.push(id);
    saveLocal();
    refresh();
  }

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function tipAttr(lines) { return esc(lines.filter(Boolean).join('\n')); }
  // Line icons on a 24px grid, drawn in the current text colour.
  const ICONS = {
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    flag: '<path d="M6 21V4"/><path d="M6 4.5h11l-2.2 4 2.2 4H6"/>',
    bolt: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>',
    launch: '<path d="M3 20h18"/><path d="M4.5 20 18 6.5"/><path d="M11.5 20a7.5 7.5 0 0 0-2.2-5.3"/>',
    line: '<path d="M12 21V4"/><path d="M7 9l5-5 5 5"/>',
    chevron: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 6.5v7"/><path d="M12 17.5h.01"/>',
    play: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor"/>',
    coach: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
    data: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    camera: '<path d="M4 8h3.2l1.6-2.5h6.4L16.8 8H20a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8z"/><circle cx="12" cy="13.5" r="3.6"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    stack: '<path d="M12 3 3 7.5l9 4.5 9-4.5z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5 12 21l9-4.5"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    pause: '<path d="M9 5.5v13M15 5.5v13"/>',
    replay: '<path d="M4.6 13a7.5 7.5 0 1 0 2.1-6.4"/><path d="M4.5 4.2v4.6h4.6"/>',
    run: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
    screen: '<rect x="3" y="4.5" width="18" height="12" rx="2.2"/><path d="M8.5 20h7M12 16.5V20"/>',
    wind: '<path d="M3 9h9.6a2.7 2.7 0 1 0-2.7-2.7"/><path d="M3 13h14.6a2.9 2.9 0 1 1-2.9 2.9"/><path d="M3 17h6.2a2.1 2.1 0 1 1-2.1 2.1"/>',
    calm: '<circle cx="12" cy="12" r="5.5"/>',
    into: '<path d="M12 4v16"/><path d="M6.5 14.5 12 20l5.5-5.5"/>',
    behind: '<path d="M12 20V4"/><path d="M6.5 9.5 12 4l5.5 5.5"/>',
    across: '<path d="M4 12h16"/><path d="M14.5 6.5 20 12l-5.5 5.5"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    stepback: '<path d="M17 5.5 10 12l7 6.5"/><path d="M6.5 5.5v13"/>',
    stepon: '<path d="M7 5.5l7 6.5-7 6.5"/><path d="M17.5 5.5v13"/>',
    undo: '<path d="M4.5 8.5h10a5 5 0 0 1 0 10H8"/><path d="M8.5 4.5l-4 4 4 4"/>',
    bin: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/><path d="M10.3 10.8v5.2M13.7 10.8v5.2"/>',
    stroke: '<path d="M5.5 18.5l13-13"/><circle cx="4.6" cy="19.4" r="1.6" fill="currentColor"/><circle cx="19.4" cy="4.6" r="1.6" fill="currentColor"/>',
    ring: '<circle cx="12" cy="12" r="8"/>',
    angle: '<path d="M20 19.5H4.5L14.5 4.5"/><path d="M12 19.5a7.6 7.6 0 0 0-3.3-6.3"/>',
    body: '<circle cx="12" cy="5" r="2.6"/><path d="M12 7.8v7M6.8 11.6 12 9.6l5.2 2M12 14.8 8.6 21M12 14.8l3.4 6.2"/>',
    mirror: '<path d="M12 3.5v17" stroke-dasharray="2.2 3.2"/><path d="M9 7 3.5 17H9zM15 7l5.5 10H15z"/>',
    pair: '<rect x="3" y="4" width="7.6" height="16" rx="2"/><rect x="13.4" y="4" width="7.6" height="16" rx="2"/>',
    flip: '<path d="M4 10.5a8 8 0 0 1 14.4-3.3"/><path d="M19 3.2v4.3h-4.3"/><path d="M20 13.5a8 8 0 0 1-14.4 3.3"/><path d="M5 20.8v-4.3h4.3"/>',
    sound: '<path d="M4 9.5v5h3.4l4.6 4v-13l-4.6 4z"/><path d="M15.4 9.2a4.2 4.2 0 0 1 0 5.6"/><path d="M18 6.6a7.8 7.8 0 0 1 0 10.8"/>',
    mute: '<path d="M4 9.5v5h3.4l4.6 4v-13l-4.6 4z"/><path d="M16 9.7l4.6 4.6M20.6 9.7 16 14.3"/>'
  };
  function icon(name, cls) {
    return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function dateParts(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return null;
    return { mon: MONTHS[+m[2] - 1], day: +m[3], weekday: WEEKDAYS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] };
  }
  function longDate(iso) { const d = dateParts(iso); return (d ? d.weekday + ', ' : '') + C.fmtDate(iso); }
  // A session whose date is only roughly known: its own flag (date_approx), or a date note that says
  // so ("on or before Aug 16", "approximate"), like M2's August sessions and Dad's Aug 9 baseline.
  function dateApprox(s) { return C.dateApprox(s); }
  function ordinal(n) { const t = n % 100, u = n % 10; return n + (t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'); }
  // "Sunday, Nov 22, 2026", or for a rough date "Aug 2026 (on or before the 16th)", with no weekday.
  function sessionDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((s && s.date) || '');
    if (!m || !dateApprox(s)) return longDate(s && s.date);
    return `${MONTHS[+m[2] - 1]} ${m[1]} (${/on or before/i.test(String(s.date_note || '')) ? 'on or before' : 'around'} the ${ordinal(+m[3])})`;
  }
  // A tear-off calendar tile for a session date.
  function calTile(iso) {
    const d = dateParts(iso);
    return d ? `<span class="sc-cal" aria-hidden="true"><span class="sc-mon">${d.mon}</span><span class="sc-day">${d.day}</span></span>` : '';
  }
  function clubBadge(c, small, hidden) {
    return `<span class="club-badge${small ? ' sm' : ''}${String(c).length > 3 ? ' long' : ''}"${hidden ? ' aria-hidden="true"' : ''}>${esc(c)}</span>`;
  }
  // "Lynx Black Cat · 33° loft" when the data file lists the player's clubs.
  function clubSpecLine(c) {
    const spec = C.clubSpec(c, data.equipment), loft = C.clubLoft(c, data.equipment);
    return [spec && spec.model, loft != null ? `${C.fmtRaw(loft)}° loft` : ''].filter(Boolean).join(' · ');
  }
  // A session hit with other clubs than today's bag (its `equipment` names them, like Dad's Aug 9
  // baseline with Callaway Edge irons): those clubs, shown instead of the bag's, with the general
  // launch targets. '' when the session used the bag (or names no clubs).
  function otherClubs(sess, club) {
    const spec = C.clubSpec(club, data.equipment), was = sess && typeof sess.equipment === 'string' ? sess.equipment.trim() : '';
    return was && spec && spec.model && was.toLowerCase().indexOf(String(spec.model).toLowerCase()) < 0 ? was : '';
  }
  // tag: 'h3' when the club's name heads its part of the page (Stats: under "Club by club").
  function clubHead(c, other, tag) {
    const spec = other || clubSpecLine(c), t = tag || 'span';
    return `<div class="cc-head">${clubBadge(c, false, true)}<span class="cc-titles"><${t} class="cc-name">${esc(C.clubName(c, data.clubs))}</${t}>${spec ? `<span class="cc-full">${esc(spec)}</span>` : ''}</span></div>`;
  }
  // A stat tile: label, a big number with a small unit, then an optional meter, note and change.
  // The unit stays on the number's line (a no-break space), and a long number is set a size smaller
  // so it fits a phone's tile ("127.2 yds" never splits).
  function kpi(o) {
    const pct = o.meter == null ? null : Math.max(0, Math.min(100, o.meter));
    const d = o.delta;
    return `<div class="kpi${o.flag ? ' work' : ''}"><span class="kpi-l">${esc(o.label)}</span>
      <span class="kpi-v${String(o.value).length >= 7 ? ' kv-xl' : String(o.value).length >= 5 ? ' kv-l' : ''}">${esc(o.value)}${o.unit ? `\u00a0<span class="kpi-u">${esc(o.unit)}</span>` : ''}</span>
      ${pct != null ? `<span class="meter" aria-hidden="true"><span style="width:${f1(pct)}%"></span></span>` : ''}
      ${o.sub ? `<span class="kpi-s">${esc(o.sub)}</span>` : ''}
      ${d ? `<span class="kpi-d ${d.cls}">${d.dir ? `<span aria-hidden="true">${d.dir === 'up' ? '▲' : '▼'} </span><span class="sr">${d.dir === 'up' ? 'Up' : 'Down'} </span>` : ''}${esc(d.text)}</span>` : ''}
      ${o.html || ''}
      ${o.flag ? '<span class="kpi-d nw">Needs work</span>' : ''}</div>`;
  }
  // "1.9" and "yds right", for a big number with its direction spelled out.
  function dirSplit(v, unit, dec) {
    if (!C.isNum(v)) return { value: '—', unit: '' };
    const m = /^(.*?)(?: ([LR]))?$/.exec(dec == null ? C.fmtRawDir(v) : C.fmtDir(v, dec));
    return { value: m[1], unit: unit + (m[2] ? (m[2] === 'L' ? ' left' : ' right') : '') };
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayISO() { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function nowHHMM() { const d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'session'; }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function deviceLine(s) { return [s.device || 'Session', s.bay != null ? 'Bay ' + s.bay : s.location, C.isNum(s.temp_f) ? Math.round(s.temp_f) + '°F' : ''].filter(Boolean).join(' · '); }
  // Sessions that share a date and device are told apart by their clubs, then by number:
  // "Aug 16, 2026 · Toptracer · 7i #2". Among `list` (all the sessions when left out).
  function sessClubs(s) {
    const set = new Set(C.sessionShots(s).map((x) => x.club).filter(Boolean));
    if (C.hasSummary(s)) Object.keys(s.summary).forEach((c) => set.add(c));
    return C.sortClubs(Array.from(set)).join(', ');
  }
  function sessTag(s, list) {
    const dev = C.shortDevice(s.device), same = (list || data.sessions).filter((x) => x.date === s.date && C.shortDevice(x.device) === dev);
    if (same.length < 2) return '';
    const c = sessClubs(s), twins = same.filter((x) => sessClubs(x) === c);
    return (c || 'no shots') + (twins.length > 1 ? ' #' + (twins.findIndex((x) => x.id === s.id) + 1) : '');
  }
  function sessName(s, list) { return [C.fmtDate(s.date), C.shortDevice(s.device), sessTag(s, list)].filter(Boolean).join(' · '); }
  function unitLabel(m) { return m.dir ? 'ft, L/R' : m.unit; }
  // Plain names for numbers the stats don't use, so no raw key ("spin_axis") shows on the page.
  const KEY_NAMES = { spin_axis: 'Spin axis', attack_angle_deg: 'Attack angle', club_path_deg: 'Club path', face_angle_deg: 'Face angle',
    face_to_path_deg: 'Face to path', launch_dir_deg: 'Launch direction', dynamic_loft_deg: 'Dynamic loft', consistency_pct: 'Consistency' };
  function keyName(k) {
    if (C.METRIC[k]) return C.METRIC[k].label;
    const t = KEY_NAMES[k] || String(k).replace(/_(deg|mph|rpm|ft|yds|pct|in|s)$/, '').replace(/_/g, ' ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function shotCount(s) { return C.sessionShots(s).length; }
  function plural(n, w) { return C.plural(n, w); }
  // "PW, 9i and 7i"
  function andList(a) { return a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  // Direction with its unit, golf style: "27 ft R", "9.0 yds L".
  function dirU(v, unit, dec) {
    if (!C.isNum(v)) return '—';
    const m = /^(.*?)( [LR])?$/.exec(dec == null ? C.fmtRawDir(v) : C.fmtDir(v, dec));
    return m[1] + ' ' + (unit === 'yds' && m[1] === '1' ? 'yd' : unit) + (m[2] || '');
  }
  function withUnit(m, v) {
    if (!C.isNum(v)) return '—';
    if (m.dir) return dirU(v, 'ft', m.dec);
    const s = C.fmtAvg(m, v);
    return m.unit === '°' ? s + '°' : m.unit ? s + ' ' + m.unit : s;
  }
  function fillText(s) {
    const pl = data.player || {};
    const h = C.fmtHeight(pl.height_in);
    return String(s || '')
      .replace(/a \{height\} golfer/g, h ? 'a ' + h + ' golfer' : 'your height')
      .replace(/\{height\}/g, h || 'your height')
      .replace(/\{name\}/g, playerName())
      .replace(/\{age\}/g, C.isNum(pl.age) ? String(pl.age) : '');
  }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------------------------------------------------------------------------
  // Chart helpers (SVG strings drawn at the real pixel width; colours from CSS)
  // ---------------------------------------------------------------------------
  // Chart widths are read once for each drawing of a tab (measureCharts), after its HTML is in and
  // before any chart is drawn: reading a width after the previous chart went in would make the
  // browser lay the page out again for each chart.
  // Charts shrink to the room they have (a phone zoomed to 200% leaves about 120px), so the page
  // never scrolls sideways; 240 only for a chart that isn't on screen to measure.
  function chartWidth(w) { return w > 0 ? Math.floor(w) : 240; }
  // How many ticks an axis this wide has room for.
  function tickN(W) { return W < 200 ? 2 : W < 300 ? 3 : W < 420 ? 4 : 6; }
  function measureCharts(sel) {
    const out = {};
    Object.keys(sel).forEach((k) => { const el = $(sel[k]); out[k] = el ? el.getBoundingClientRect().width : 0; });
    return out;
  }
  // How wide a chart label is, without asking the page (a canvas measures it): weight and size as
  // in the chart's CSS.
  let measureCtx = null;
  function textW(str, px, weight) {
    if (!measureCtx) { try { measureCtx = document.createElement('canvas').getContext('2d'); } catch (e) { measureCtx = null; } }
    if (!measureCtx) return String(str).length * px * 0.58;
    measureCtx.font = `${weight || 450} ${px}px Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    return measureCtx.measureText(String(str)).width;
  }
  function niceStep(span, target) {
    const raw = Math.max(span, 1e-9) / Math.max(target, 1);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }
  // minStep: 1 for yards, feet and mph, so a tight spread doesn't get half-yard ticks.
  function ticksFor(lo, hi, target, minStep) {
    if (lo === hi) { lo -= 5; hi += 5; }
    const step = Math.max(minStep || 0, niceStep(hi - lo, target));
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    const ticks = [];
    for (let v = a; v <= b + step / 1000; v += step) ticks.push(Math.round(v * 1000) / 1000);
    return { lo: a, hi: b, step, ticks };
  }
  function lin(d0, d1, r0, r1) { return (v) => r0 + (v - d0) / ((d1 - d0) || 1) * (r1 - r0); }
  function f1(v) { return Math.round(v * 10) / 10; }
  function line(cls, x1, y1, x2, y2) { return `<line class="${cls}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`; }
  function text(cls, x, y, s, anchor) { return `<text class="${cls}" x="${f1(x)}" y="${f1(y)}"${anchor ? ` text-anchor="${anchor}"` : ''}>${esc(s)}</text>`; }
  // A chart: a labelled group whose dots and bars are images with their own labels. The whole
  // chart is the tap target and the one tab stop: a tap picks the nearest dot (chartPick), and the
  // arrow keys move from one to the next (see the keydown handler).
  function svg(w, h, label, body, how) {
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" tabindex="0" aria-label="${esc(label)}. ${esc(how || 'Tap a dot, or use the arrow keys, for its numbers.')}">${body}</svg>`;
  }
  // kind: '' (counts in the numbers), 'mis' (likely mis-hit: hollow) or 'out' (outlier: ringed).
  // Its centre is kept on it, for finding the dot nearest a tap.
  function dotMark(cx, cy, r, tip, kind) {
    const ring = kind === 'out' ? `<circle class="ring" cx="${f1(cx)}" cy="${f1(cy)}" r="${r + 4}"/>` : '';
    return `<g class="pt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" data-cx="${f1(cx)}" data-cy="${f1(cy)}" data-r="${r}">${ring}<circle class="dot${kind ? ' ' + kind : ''}" cx="${f1(cx)}" cy="${f1(cy)}" r="${r}"/></g>`;
  }
  // A session with only a few shots of the club (Progress): a hollow diamond, not a range.
  function fewMark(cx, cy, tip) {
    return `<g class="pt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" data-cx="${f1(cx)}" data-cy="${f1(cy)}" data-r="7"><path class="few" d="M${f1(cx)} ${f1(cy - 8)}L${f1(cx + 8)} ${f1(cy)}L${f1(cx)} ${f1(cy + 8)}L${f1(cx - 8)} ${f1(cy)}Z"/></g>`;
  }
  // A bar's box, for the same: data-x0 … data-y1.
  function barBox(x0, x1, y0, y1) { return `data-x0="${f1(Math.min(x0, x1))}" data-x1="${f1(Math.max(x0, x1))}" data-y0="${f1(y0)}" data-y1="${f1(y1)}"`; }
  // The dot (or average cross) nearest a point in a chart, within 28px; else the bar it's on or
  // within 16px of; else none. So a tap opens the dot under the finger, not whichever of two
  // close dots was drawn last.
  function chartPick(svgEl, x, y) {
    let dot = null, dd = 28, bar = null, bd = 16, oval = null, od = Infinity;
    $$('g.pt', svgEl).forEach((g) => {
      const d = g.dataset;
      if (d.cx != null) { const k = Math.hypot(x - +d.cx, y - +d.cy); if (k < dd) { dd = k; dot = g; } }
      else if (d.ex != null) {
        // an oval (the landing map): the one whose middle the tap is nearest, for its size, within 16px of its edge
        const dx = x - +d.ex, dy = y - +d.ey, dist = Math.hypot(dx, dy), q = Math.hypot(dx / +d.erx, dy / +d.ery);
        const edge = q > 0 ? dist / q : 0;
        if (dist - edge <= 16 && q < od) { od = q; oval = g; }
      } else if (d.x0 != null) { const k = Math.hypot(Math.max(+d.x0 - x, 0, x - +d.x1), Math.max(+d.y0 - y, 0, y - +d.y1)); if (k < bd) { bd = k; bar = g; } }
    });
    return dot || oval || bar;
  }
  // A dot's tooltip, or one for every shot on that very spot (two shots can match in carry and offline).
  function chartTip(g) {
    if (!g || g.dataset.cx == null) return null;
    const same = $$('g.pt[data-cx]', g.ownerSVGElement).filter((x) => x !== g && !x.classList.contains('avgpt') && Math.abs(+x.dataset.cx - +g.dataset.cx) < 1 && Math.abs(+x.dataset.cy - +g.dataset.cy) < 1);
    if (!same.length) return null;
    return [`${same.length + 1} shots on this spot`].concat(...[g].concat(same).map((x) => (x.getAttribute('data-tip') || '').split('\n').filter(Boolean).slice(0, 2)));
  }
  // The picked dot or bar is outlined (the others aren't).
  function chartSelect(g) {
    $$('.chart g.pt.sel').forEach((x) => {
      if (x === g) return;
      x.classList.remove('sel');
      const ring = x.querySelector('.selring');
      if (ring) x.removeChild(ring);
    });
    if (!g || g.classList.contains('sel')) return;
    g.classList.add('sel');
    if (g.dataset.cx != null) {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('class', 'selring'); c.setAttribute('cx', g.dataset.cx); c.setAttribute('cy', g.dataset.cy); c.setAttribute('r', String((+g.dataset.r || 6) + 5));
      g.insertBefore(c, g.firstChild);
    }
  }
  // Where a pointer event is in a chart's own units.
  function chartPoint(svgEl, e) {
    const r = svgEl.getBoundingClientRect(), vb = svgEl.viewBox && svgEl.viewBox.baseVal;
    const sx = vb && vb.width && r.width ? vb.width / r.width : 1, sy = vb && vb.height && r.height ? vb.height / r.height : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  }
  // How a shot counts: 'mis', 'out' or ''.
  function shotKind(entry, s) { return entry.mis.indexOf(s) >= 0 ? 'mis' : (entry.outliers || []).indexOf(s) >= 0 ? 'out' : ''; }
  // "2 mis-hits and 1 outlier"; '' when none.
  function leftOut(nMis, nOut, sep) { return [nMis ? plural(nMis, 'mis-hit') : '', nOut ? plural(nOut, 'outlier') : ''].filter(Boolean).join(sep || ' and '); }
  function rangeMark(x0, x1, cy, tip) {
    return `<g class="pt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" ${barBox(x0, x0 + Math.max(10, x1 - x0), cy - 5, cy + 5)}><rect class="rng" x="${f1(x0)}" y="${f1(cy - 5)}" width="${f1(Math.max(10, x1 - x0))}" height="10" rx="5"/></g>`;
  }
  // Spread overlapping dots up and down (0, −1, +1, −2, +2, … steps of 1.7 radii) so every shot
  // stays visible and has a spot of its own to tap. out.levels: the most steps used either way.
  function swarm(xs, r) {
    const placed = [], out = [];
    let levels = 0;
    xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]).forEach(([x, i]) => {
      for (let k = 0; ; k++) {
        const lv = k % 2 ? -(k + 1) / 2 : k / 2, dy = lv * r * 1.7;
        if (!placed.some((p) => Math.abs(p.x - x) < r * 2.1 && p.dy === dy)) { placed.push({ x, dy }); out[i] = dy; levels = Math.max(levels, Math.abs(lv)); return; }
      }
    });
    out.levels = levels;
    return out;
  }
  function shotTip(s, kind, parked) {
    return tipAttr([
      `${C.fmtRaw(s.carry_yds)} yds carry` + (C.isNum(s.offline_ft) ? ` · ${dirU(s.offline_ft, 'ft')} (${dirU(s.offline_ft / 3, 'yds', 1)})` : ''),
      [s.club, s.time].filter(Boolean).join(' · '),
      kind === 'mis' ? 'Likely mis-hit (thin, topped or fat), left out of the numbers'
        : kind === 'out' ? 'Outlier: far off the usual carry, left out of the numbers but still solid contact' : '',
      parked ? 'Too far off to fit the scale, so it’s drawn at the edge' : ''
    ]);
  }
  // An axis that fits the shots that count, so one topped shot doesn't squash a chart: `core` (solid
  // shots, recorded averages) sets it; a point in `extra` (a mis-hit, an outlier, the end of a
  // recorded range) just past it stretches it, by up to a quarter of its span; one farther off is
  // parked at the edge with an arrow and its number. With nothing in core, everything sets it.
  function fitAxis(core, extra, minSpan) {
    const c = core.filter(C.isNum), x = extra.filter(C.isNum), base = c.length ? c : x;
    if (!base.length) return null;
    let lo = Math.min(...base), hi = Math.max(...base);
    const reach = Math.max(hi - lo, minSpan || 0) * 0.25;
    x.forEach((v) => { if (v < lo && lo - v <= reach) lo = v; if (v > hi && v - hi <= reach) hi = v; });
    return { lo, hi };
  }
  // "16" or "16–18": the numbers of the shots parked at one edge.
  function parkText(vals, fmt) {
    const v = vals.slice().sort((a, b) => a - b), f = fmt || C.fmtRaw;
    return v.length === 1 || f(v[0]) === f(v[v.length - 1]) ? f(v[0]) : `${f(v[0])}–${f(v[v.length - 1])}`;
  }
  // A small arrow at the edge, pointing to where a parked shot really is (dir: 'l', 'r', 'd', 'u').
  function parkArrow(x, y, dir) {
    const d = { l: `M${f1(x)} ${f1(y)}l7 -5v10z`, r: `M${f1(x)} ${f1(y)}l-7 -5v10z`, d: `M${f1(x)} ${f1(y)}l-5 -7h10z`, u: `M${f1(x)} ${f1(y)}l-5 7h10z` }[dir];
    return `<path class="parkarrow" d="${d}"/>`;
  }
  // Rows of a chart along one axis (gapping, progress): the numbers parked off each end of a row go
  // in the margins beside it, so the chart makes room for the widest.
  function parkPads(labelsL, labelsR) {
    const wL = Math.max(0, ...labelsL.map((t) => (t ? textW(t, 16, 650) : 0))), wR = Math.max(0, ...labelsR.map((t) => (t ? textW(t, 16, 650) : 0)));
    return { l: wL ? wL + 24 : 0, r: wR ? wR + 24 : 0 };
  }
  // A line under a chart saying what its arrows mean, when it has any.
  function parkNote(el, txt) {
    let n = el.nextElementSibling && el.nextElementSibling.classList.contains('park-note') ? el.nextElementSibling : null;
    if (!txt) { if (n) n.parentNode.removeChild(n); return; }
    if (!n) { n = document.createElement('p'); n.className = 'hint park-note'; el.parentNode.insertBefore(n, el.nextSibling); }
    n.textContent = txt;
  }
  function parkLabels(g, label, cy, x0, x1, padL, W, padR) {
    // the arrow just outside the edge (clear of a dot drawn on it), the number beyond it
    if (label.l) g.push(parkArrow(padL - 16, cy, 'l'), text('park', padL - 19, cy + 6, label.l, 'end'));
    if (label.r) g.push(parkArrow(W - padR + 16, cy, 'r'), text('park', W - padR + 19, cy + 6, label.r));
  }

  // Carry gapping: a row per club (label above, so the bar gets the full width). When a
  // club name would run into its numbers (long names on small phones), the numbers get
  // their own line.
  function drawGap(el, entries, clubs, width, twoLine) {
    const rows = clubs.map((c) => {
      const e = entries[c];
      return { club: c, e, st: C.metricStat(e, 'carry_yds'), pts: e.shots.filter((s) => C.isNum(s.carry_yds)) };
    }).filter((r) => r.pts.length || (r.st && C.isNum(r.st.min)));
    if (!rows.length) { el.innerHTML = '<p class="empty">No carry data in this session.</p>'; return; }
    const W = chartWidth(width), top = 2, axisH = 32, step = 6 * 1.7;
    // The axis fits the solid shots (fitAxis); a topped shot far short of them is parked at the edge.
    const core = [], extra = [];
    rows.forEach((r) => {
      r.pts.forEach((s) => (shotKind(r.e, s) ? extra : core).push(s.carry_yds));
      if (r.st && r.st.summaryOnly) { core.push(r.st.avg); extra.push(r.st.min, r.st.max); }
    });
    const dom = fitAxis(core, extra, 10), t = ticksFor(dom.lo, dom.hi, tickN(W), 1);
    const off = (v) => (v < t.lo - 1e-9 ? -1 : v > t.hi + 1e-9 ? 1 : 0), clampX = (v) => Math.max(t.lo, Math.min(t.hi, v));
    rows.forEach((r) => {
      const lo = r.pts.filter((s) => off(s.carry_yds) < 0).map((s) => s.carry_yds), hi = r.pts.filter((s) => off(s.carry_yds) > 0).map((s) => s.carry_yds);
      if (r.st && r.st.summaryOnly && C.isNum(r.st.min) && off(r.st.min) < 0) lo.push(r.st.min);
      if (r.st && r.st.summaryOnly && C.isNum(r.st.max) && off(r.st.max) > 0) hi.push(r.st.max);
      r.park = { l: lo.length ? parkText(lo) : '', r: hi.length ? parkText(hi) : '' };
    });
    const pads = parkPads(rows.map((r) => r.park.l), rows.map((r) => r.park.r)), padL = 16 + pads.l, padR = 20 + pads.r;
    const x0 = lin(t.lo, t.hi, padL, W - padR), x = (v) => x0(clampX(v));
    // Each row is as tall as its dots need: past two steps either way, it grows.
    let y = top;
    rows.forEach((r) => {
      r.dys = swarm(r.pts.map((s) => x(s.carry_yds)), 6);
      r.extra = Math.max(0, r.dys.levels - 2) * step;
      r.y0 = y;
      y += (twoLine ? 116 : 94) + 2 * r.extra;
    });
    const H = y + axisH;
    const g = [];
    t.ticks.forEach((v) => { g.push(line('grid', x(v), top, x(v), H - axisH)); g.push(text('tick', x(v), H - 10, C.fmtRaw(v), 'middle')); });
    let prev = null;
    const collide = [];
    rows.forEach((r) => {
      const y0 = r.y0, ty = y0 + 22, tv = twoLine ? y0 + 46 : ty, cy = (twoLine ? y0 + 84 : y0 + 62) + r.extra;
      g.push(text('rowlbl', 16, ty, r.club));
      parkLabels(g, r.park, cy, 0, 0, padL, W, padR);
      if (r.st && C.isNum(r.st.avg)) {
        const gap = prev != null ? `${C.fmtSigned(r.st.avg - prev, 1)} gap` : '', few = r.st.n < 4 ? `${plural(r.st.n, 'solid shot')}` : '';
        const main = `${C.fmtNum(r.st.avg, 1)} yds`;
        let more = gap || few ? ` · ${[gap, few].filter(Boolean).join(' · ')}` : '';
        if (twoLine && textW(main, 16, 750) + textW(more, 16) > W - 36) more = ''; // too narrow even on its own line
        g.push(`<text class="val" x="${f1(W - 20)}" y="${f1(tv)}" text-anchor="end">${esc(main)}${more ? `<tspan class="sub">${esc(more)}</tspan>` : ''}</text>`);
        collide.push(16 + textW(r.club, 16, 700) + 12 > W - 20 - textW(main, 16, 750) - textW(more, 16));
        prev = r.st.avg;
      } else {
        const t = r.st && r.st.allMis ? `all ${r.st.total} were mis-hits` : 'recorded range';
        g.push(text('sub', W - 20, tv, t, 'end'));
        collide.push(16 + textW(r.club, 16, 700) + 12 > W - 20 - textW(t, 16));
      }
      if (r.st && C.isNum(r.st.min) && C.isNum(r.st.max)) {
        g.push(rangeMark(x(r.st.min), x(r.st.max), cy, tipAttr([`${C.fmtRange(r.st.min, r.st.max)} yds`,
          `${r.club} carry range` + (r.st.summaryOnly ? ' (recorded, includes any mis-hits)' : ` · ${plural(r.st.n, 'solid shot')}`)])));
      }
      r.pts.forEach((s, k) => { const kind = shotKind(r.e, s); g.push(dotMark(x(s.carry_yds), cy + r.dys[k], 6, shotTip(s, kind, !!off(s.carry_yds)), kind)); });
      if (r.st && C.isNum(r.st.avg)) {
        const xa = x(r.st.avg);
        g.push(line('halo', xa, cy - 17, xa, cy + 17), line('avg', xa, cy - 17, xa, cy + 17));
      }
    });
    // A club name that would run into its numbers (long names on small phones): the numbers get their own line.
    if (!twoLine && collide.some(Boolean)) { drawGap(el, entries, clubs, width, true); return; }
    el.innerHTML = svg(W, H, 'Carry by club: range and average of solid shots, plus every shot', g.join(''));
    parkNote(el, rows.some((r) => r.park.l || r.park.r) ? 'Arrows: shots too far off to fit the scale (like a topped shot), drawn at its edge, with their carry beside them.' : '');
  }

  // The gapping chart's key, naming only what it draws: no dots for ranges, no gap with one average.
  function gapHint(entries, clubs, hasMis, hasOut) {
    const st = clubs.map((c) => ({ e: entries[c], st: C.metricStat(entries[c], 'carry_yds') }));
    const dots = st.some((r) => r.e.shots.some((x) => C.isNum(x.carry_yds))), ranges = st.filter((r) => r.st && r.st.summaryOnly && C.isNum(r.st.min));
    const avgs = st.filter((r) => r.st && C.isNum(r.st.avg)).length;
    if (!dots && !ranges.length) return '';
    const bar = dots ? 'Bar: shortest to longest solid shot' + (ranges.length ? ', or the recorded range (it includes any mis-hits) for a club with ranges only.' : '.')
      : 'Bar: the recorded range, which includes any mis-hits.';
    const key = hasMis && hasOut ? ' (hollow = likely mis-hit; ringed = outlier, solid but far off the usual carry; both are left out of the numbers)'
      : hasMis ? ' (hollow = likely mis-hit, left out of the numbers)'
        : hasOut ? ' (ringed = outlier, solid but far off the usual carry, left out of the numbers)' : '';
    return `<p class="hint">Carry in yards. ${bar}${avgs ? ' Black line and number: average of solid shots.' : ''}${dots ? ` Dots: every shot${key}.` : ''}${avgs > 1 ? ' “Gap” is the change from the next-shorter club.' : ''}</p>`;
  }

  // ----- Carry gapping, seen from above: where each club's solid shots land (C.landingArea) -----
  // Carry up the page and left or right across, to the same scale, so a long, narrow group
  // looks it. Each club: its solid shots as dots, an oval round their average where about 2 of
  // every 3 land (dashed, as in the game), a cross at the average, and its name and average
  // carry in a column at the right, level with its oval (moved apart when two would touch).
  // A club with under 5 such shots has dots and no oval. An oval is the tap target (chartPick).
  function landingList(entries, clubs) { return clubs.map((c) => ({ club: c, a: C.landingArea(entries[c]) })).filter((x) => x.a); }
  // Then vs now: the older sessions the landing map can be compared with (those before the first
  // one shown), newest first, led by everything before it when there are two or more.
  function lzCmpChoices(sc) {
    const first = sc.sessions.slice().sort(C.compareSessions)[0];
    if (!first) return [];
    const older = data.sessions.filter((s) => shotCount(s) && sc.sessions.indexOf(s) < 0 && C.compareSessions(s, first) < 0).sort(C.compareSessions).reverse();
    const out = older.map((s) => ({ v: s.id, label: sessName(s), short: C.fmtDate(s.date, { short: true }), sessions: [s] }));
    const since = C.fmtDate(first.date, { short: true });
    if (older.length >= 2) out.unshift({ v: 'before', label: `Before ${since} (${plural(older.length, 'session')})`, short: `before ${since}`, sessions: older });
    return out;
  }
  // The comparison picked (ui.lzCmp): its ovals for the clubs on the map now.
  function lzThenFor(sc, list) {
    const choices = lzCmpChoices(sc), pick = choices.find((o) => o.v === ui.lzCmp);
    if (!pick) { ui.lzCmp = ''; return { choices, then: null }; }
    const e = C.clubData(pick.sessions);
    return { choices, then: { label: pick.short, list: landingList(e, list.map((x) => x.club).filter((c) => e[c])).filter((x) => x.a.rx) } };
  }
  // "7 yds longer, moved 4 yds right, 3 yds narrower, 2 yds tighter front to back"
  function lzChangeText(ch) {
    const yd = (v) => { const t = C.fmtNum(Math.abs(v), 0); return `${t} ${t === '1' ? 'yd' : 'yds'}`; }, out = [];
    out.push(Math.abs(ch.carry) < 1 ? 'about the same carry' : `${yd(ch.carry)} ${ch.carry > 0 ? 'longer' : 'shorter'}`);
    if (Math.abs(ch.side) >= 2) out.push(`moved ${yd(ch.side)} ${ch.side > 0 ? 'right' : 'left'}`);
    out.push(Math.abs(ch.wide) < 1 ? 'as wide' : `${yd(ch.wide)} ${ch.wide < 0 ? 'narrower' : 'wider'}`);
    if (Math.abs(ch.deep) >= 1) out.push(`${yd(ch.deep)} ${ch.deep < 0 ? 'tighter' : 'looser'} front to back`);
    return out.join(', ');
  }
  // "12 L to 9 R" across, "104–122 yds" along: where most of a club's shots land.
  function lzSide(a) { return `${C.fmtRawDir(Math.round(a.cx - a.rx))} to ${C.fmtRawDir(Math.round(a.cx + a.rx))}`; }
  function lzCarry(a) { return `${C.fmtNum(a.cy - a.ry, 0)}–${C.fmtNum(a.cy + a.ry, 0)} yds`; }
  function lzTip(club, a, t, label) {
    const then = t ? (a.rx ? `Vs. ${label}: ${lzChangeText(C.landingChange(a, t))}` : `${label[0].toUpperCase() + label.slice(1)}: most landed ${lzCarry(t)}, ${lzSide(t)}`) : null;
    if (!a.rx) return tipAttr([`${club}: ${plural(a.n, 'solid shot')}`, `Too few for an oval (${C.LANDING_MIN} or more)`, `Average ${C.fmtNum(a.cy, 0)} yds carry, ${dirU(a.cx, 'yds', 0)}`].concat(then ? [then] : []));
    return tipAttr([`${club}: most land ${lzCarry(a)}, ${lzSide(a)}`, `Average ${C.fmtNum(a.cy, 0)} yds carry, ${dirU(a.cx, 'yds', 0)}`, `${a.inside} of ${plural(a.n, 'solid shot')} inside the oval`].concat(then ? [then] : []));
  }
  function drawLanding(el, list, width, then) {
    if (!list.length) { el.innerHTML = '<p class="empty">No shots with both a carry and a left or right number.</p>'; return; }
    const W = chartWidth(width), padT = 12, padB = 34, was = new Map(then ? then.list.map((x) => [x.club, x.a]) : []);
    // the extent: every solid shot and every oval, then's too
    let ext = 15, lo = Infinity, hi = -Infinity;
    const grow = (a) => { ext = Math.max(ext, Math.abs(a.cx) + a.rx); lo = Math.min(lo, a.cy - a.ry); hi = Math.max(hi, a.cy + a.ry); };
    list.forEach(({ a }) => {
      a.pts.forEach((p) => { ext = Math.max(ext, Math.abs(p.x)); lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); });
      if (a.rx) grow(a);
    });
    was.forEach(grow);
    let xMax = Math.ceil((ext + 3) / 5) * 5, yLo = Math.floor((lo - 4) / 10) * 10, yHi = Math.ceil((hi + 4) / 10) * 10;
    // the column of names: the club and its average carry, or the club alone when the chart is narrow
    const full = W >= 300, lbl = (x) => (full ? `${x.club} ${C.fmtNum(x.a.cy, 0)}` : x.club);
    // many shots: smaller, lighter dots, so the ovals stand out
    const many = list.reduce((t, x) => t + x.a.n, 0) > 150, dotR = many ? 2.75 : 3.5;
    const colW = Math.ceil(Math.max(...list.map((x) => textW(lbl(x), 16, 700)))) + 22;
    const ty0 = ticksFor(yLo, yHi, 5), padL = Math.ceil(Math.max(...ty0.ticks.map((v) => textW(C.fmtRaw(v), 16, 450)))) + 14;
    const padR = colW, plotW = W - padL - padR;
    let k = plotW / (2 * xMax), plotH = (yHi - yLo) * k;
    const maxH = Math.max(300, Math.min(620, Math.round(window.innerHeight * 0.7))), minH = 260;
    if (plotH > maxH) { k = maxH / (yHi - yLo); plotH = maxH; xMax = plotW / (2 * k); }
    if (plotH < minH) { const more = (minH / k - (yHi - yLo)) / 2; yLo -= more; yHi += more; plotH = minH; }
    const H = Math.round(padT + plotH + padB), sx = (v) => padL + (v + xMax) * k, sy = (v) => padT + (yHi - v) * k;
    const plotB = sy(yLo), plotR = sx(xMax), g = [];
    // a 30-yard fairway, the target line, and the scales
    g.push(`<rect class="fair" x="${f1(sx(-15))}" y="${f1(padT)}" width="${f1(sx(15) - sx(-15))}" height="${f1(plotB - padT)}"/>`);
    let xs = niceStep(2 * xMax, 4);
    while (xs > xMax * 0.95 && xs > 1) xs /= String(xs)[0] === '5' ? 2.5 : 2;
    while (xs * k < textW(C.fmtRawDir(-xs), 16) + 10 && xs < xMax) xs *= 2;
    for (let v = -Math.floor(xMax / xs) * xs; v <= xMax + 1e-6; v += xs) {
      const r = Math.round(v * 1000) / 1000;
      if (r !== 0) g.push(line('grid', sx(r), padT, sx(r), plotB));
      g.push(text('tick', sx(r), plotB + 22, C.fmtRawDir(r), 'middle'));
    }
    ticksFor(yLo, yHi, plotH < 360 ? 5 : 7).ticks.filter((v) => sy(v) >= padT + 8 && sy(v) <= plotB - 10).forEach((v) => {
      g.push(line('grid', padL, sy(v), plotR, sy(v)));
      g.push(text('tick', padL - 7, sy(v) + 5, C.fmtRaw(v), 'end'));
    });
    g.push(line('target', sx(0), padT, sx(0), plotB));
    // the names, level with their ovals, at least 22px apart, and kept inside the chart
    const tags = list.map((x) => ({ x, y: sy(x.a.cy) })).sort((p, q) => q.y - p.y);
    tags.forEach((t, i) => { if (i && t.y > tags[i - 1].y - 22) t.y = tags[i - 1].y - 22; });
    const lowest = Math.min(plotB, H - 8);
    if (tags.length && tags[0].y > lowest) { const d = tags[0].y - lowest; tags.forEach((t) => { t.y -= d; }); }
    const top = tags.length ? tags[tags.length - 1].y : 0;
    if (top < padT + 12) { const d = padT + 12 - top; tags.forEach((t) => { t.y += d; }); }
    const tagY = new Map(tags.map((t) => [t.x.club, t.y])), colX = W - padR + 14;
    // then's ovals, dotted, under today's, with an arrow from where each club landed then to now
    was.forEach((t, club) => {
      const cx = sx(t.cx), cy = sy(t.cy), now = list.find((x) => x.club === club);
      if (!now) g.push(`<ellipse class="lz-then" cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(t.rx * k)}" ry="${f1(t.ry * k)}"/><circle class="lz-then-mid" cx="${f1(cx)}" cy="${f1(cy)}" r="3.5"/>`);
      if (!now || !now.a.rx) return;
      const nx = sx(now.a.cx), ny = sy(now.a.cy), d = Math.hypot(nx - cx, ny - cy);
      if (d < 14) return;
      const ux = (nx - cx) / d, uy = (ny - cy) / d, ex = nx - ux * 7, ey = ny - uy * 7, hx = ex - ux * 7, hy = ey - uy * 7;
      g.push(`<path class="lz-move" d="M${f1(cx + ux * 5)} ${f1(cy + uy * 5)}L${f1(hx)} ${f1(hy)}"/><path class="lz-move-head" d="M${f1(ex)} ${f1(ey)}L${f1(hx - uy * 4.5)} ${f1(hy + ux * 4.5)}L${f1(hx + uy * 4.5)} ${f1(hy - ux * 4.5)}Z"/>`);
    });
    list.forEach((x) => {
      const a = x.a, cx = sx(a.cx), cy = sy(a.cy), rx = a.rx ? a.rx * k : 0, ry = a.ry ? a.ry * k : 0, ly = tagY.get(x.club);
      const right = a.rx ? cx + rx : Math.max(...a.pts.map((p) => sx(p.x))) + 5;
      const hit = a.rx ? `data-ex="${f1(cx)}" data-ey="${f1(cy)}" data-erx="${f1(Math.max(rx, 6))}" data-ery="${f1(Math.max(ry, 6))}"` : `data-cx="${f1(cx)}" data-cy="${f1(cy)}" data-r="6"`;
      const t = was.get(x.club), tip = lzTip(x.club, a, t, then && then.label), parts = [];
      if (t) parts.push(`<ellipse class="lz-then" cx="${f1(sx(t.cx))}" cy="${f1(sy(t.cy))}" rx="${f1(t.rx * k)}" ry="${f1(t.ry * k)}"/><circle class="lz-then-mid" cx="${f1(sx(t.cx))}" cy="${f1(sy(t.cy))}" r="3.5"/>`);
      if (a.rx) parts.push(`<ellipse class="lz-fill" cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}"/>`);
      a.pts.forEach((p) => parts.push(`<circle class="ldot" cx="${f1(sx(p.x))}" cy="${f1(sy(p.y))}" r="${dotR}"/>`));
      if (a.rx) parts.push(`<ellipse class="lz-ring" cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}"/>`);
      parts.push(`<path class="lz-mid" d="M${f1(cx - 5)} ${f1(cy)}h10M${f1(cx)} ${f1(cy - 5)}v10"/>`);
      parts.push(`<path class="lz-lead" d="M${f1(right + 3)} ${f1(cy)}L${f1(colX - 5)} ${f1(ly - 5)}"/>`);
      parts.push(`<text class="lz-t" x="${f1(colX)}" y="${f1(ly)}"><tspan class="lz-c">${esc(x.club)}</tspan>${full ? `<tspan class="lz-n"> ${esc(C.fmtNum(a.cy, 0))}</tspan>` : ''}</text>`);
      g.push(`<g class="pt lz" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" ${hit}>${parts.join('')}</g>`);
    });
    el.innerHTML = svg(W, H, `Where each club lands, seen from above: carry against yards left or right, with an oval where about 2 of every 3 solid shots land${was.size ? `, and dotted, where they landed ${then.label}` : ''}`, g.join(''), 'Tap an oval, or use the arrow keys, for its numbers.');
    el.classList.toggle('lz-many', many);
    // the key says what the names' numbers are only when they're drawn
    const key = el.parentNode && el.parentNode.querySelector('.lz-num');
    if (key) key.hidden = !full;
  }
  // What the landing map draws and leaves out, and its numbers as a table.
  function landingHint(entries, clubs, list, then) {
    const off = clubs.filter((c) => entries[c].solid.some((s) => C.isNum(s.carry_yds)) && !list.some((x) => x.club === c));
    const noSide = list.reduce((t, x) => t + entries[x.club].solid.filter((s) => C.isNum(s.carry_yds) && !C.isNum(s.offline_ft)).length, 0);
    const few = list.filter((x) => !x.a.rx).map((x) => x.club);
    const left = clubs.reduce((t, c) => t + entries[c].mis.length + entries[c].outliers.length, 0);
    const notes = [
      few.length ? `${few.join(', ')}: under ${C.LANDING_MIN} solid shots, so dots and no oval.` : '',
      off.length ? `${off.join(', ')}: no left or right numbers, so not on it (see Carry by club).` : '',
      noSide ? `${plural(noSide, 'shot')} with no left or right number ${noSide === 1 ? 'isn’t' : 'aren’t'} on it.` : '',
      left ? `Likely mis-hits and outliers (${left}) aren’t drawn, as in the averages.` : ''].filter(Boolean).join(' ');
    const was = new Map(then ? then.list.map((x) => [x.club, x.a]) : []);
    const cmpNote = !then ? '' : was.size ? ` Dotted grey: where they landed ${then.label}, with an arrow to where they land now.${list.some((x) => !was.has(x.club)) ? ` ${list.filter((x) => !was.has(x.club)).map((x) => x.club).join(', ')} had no oval ${then.label}.` : ''}` : ` None of these clubs had an oval ${then.label} (${C.LANDING_MIN} or more solid shots), so there’s nothing to compare yet.`;
    const rows = list.filter((x) => x.a.rx).slice().sort((p, q) => q.a.cy - p.a.cy);
    const chg = (x) => { const c = C.landingChange(x.a, was.get(x.club)); return c ? lzChangeText(c) : '–'; };
    const table = rows.length ? `<details class="more"><summary>Landing areas as a table</summary><div class="table-wrap"><table class="matrix lz-table"><thead><tr><th scope="col">Club</th><th scope="col">Most land<span class="u">carry</span></th><th scope="col">Most land<span class="u">left or right</span></th><th scope="col">In the oval</th>${was.size ? `<th scope="col">Vs. ${esc(then.label)}</th>` : ''}</tr></thead><tbody>${rows.map((x) => `<tr><th scope="row">${esc(x.club)}</th><td>${esc(lzCarry(x.a))}</td><td>${esc(lzSide(x.a))}</td><td>${x.a.inside} of ${x.a.n}</td>${was.size ? `<td class="lz-chg">${esc(chg(x))}</td>` : ''}</tr>`).join('')}</tbody></table></div></details>` : '';
    return `<p class="hint">Seen from above, in yards: carry up the page, left and right across, to the same scale. Dots: solid shots. Oval: where about 2 of every 3 land (${C.LANDING_K} standard deviations each way, the same as the game’s oval), with a cross at the average.<span class="lz-num"> The number beside each club is its average carry.</span> Shaded: a 30-yard fairway. Tap an oval for its numbers.${notes ? ' ' + esc(notes) : ''}${esc(cmpNote)}</p>${table}`;
  }

  // Dispersion. Offline is converted from feet to yards so both axes share one scale.
  function dispPoints(entry) {
    return entry.shots.filter((s) => C.isNum(s.offline_ft) && C.isNum(s.carry_yds)).map((s) => ({ s, x: s.offline_ft / 3, y: s.carry_yds, kind: shotKind(entry, s) }));
  }
  function dispBody(pts, o) {
    const sx = (v) => o.padL + (v + o.xMax) * o.k;
    const sy = (v) => o.padT + (o.yHi - v) * o.k;
    const plotB = sy(o.yLo), plotR = sx(o.xMax);
    const g = [];
    const half = Math.min(15, o.xMax);
    g.push(`<rect class="fair" x="${f1(sx(-half))}" y="${f1(o.padT)}" width="${f1(sx(half) - sx(-half))}" height="${f1(plotB - o.padT)}"/>`);
    // Left and right of the line, a step that fits inside the chart (a nice step rounded up
    // can be wider than its half, which left only the 0 labelled): 100 → 50 → 20 → 10 → 5.
    let xs = niceStep(2 * o.xMax, o.small ? 2 : 4);
    while (xs > o.xMax * 0.95 && xs > 1) xs /= String(xs)[0] === '5' ? 2.5 : 2;
    // on a narrow chart, wider steps, so the labels ("15 L") don't run into each other
    while (xs * o.k < textW(C.fmtRawDir(-xs), 16) + 10 && xs < o.xMax) xs *= 2;
    const tx = { ticks: [] };
    for (let v = -Math.floor(o.xMax / xs) * xs; v <= o.xMax + 1e-6; v += xs) tx.ticks.push(Math.round(v * 1000) / 1000);
    tx.ticks.filter((v) => v >= -o.xMax - 1e-6 && v <= o.xMax + 1e-6).forEach((v) => {
      if (v !== 0) g.push(line('grid', sx(v), o.padT, sx(v), plotB));
      g.push(text('tick', sx(v), plotB + 22, C.fmtRawDir(v), 'middle'));
    });
    const ty = ticksFor(o.yLo, o.yHi, o.small ? 4 : 5);
    ty.ticks.filter((v) => sy(v) >= o.padT + 8 && sy(v) <= plotB - 14).forEach((v) => {
      g.push(line('grid', o.padL, sy(v), plotR, sy(v)));
      g.push(text('tick', o.padL - 7, sy(v) + 5, C.fmtRaw(v), 'end'));
    });
    g.push(line('target', sx(0), o.padT, sx(0), plotB));
    // A shot too far off to fit is drawn just inside the edge, with an arrow and its number.
    pts.forEach((p) => {
      const low = p.y < o.yLo - 1e-9, high = p.y > o.yHi + 1e-9, side = Math.abs(p.x) > o.xMax + 1e-9;
      let cx = sx(Math.max(-o.xMax, Math.min(o.xMax, p.x))), cy = sy(Math.max(o.yLo, Math.min(o.yHi, p.y)));
      if (low) { cy -= 8; g.push(parkArrow(cx, plotB + 9, 'd')); }
      if (high) { cy += 8; g.push(parkArrow(cx, o.padT - 1, 'u')); }
      if (side) { cx -= Math.sign(p.x) * 8; g.push(parkArrow(p.x < 0 ? o.padL - 1 : plotR + 1, cy, p.x < 0 ? 'l' : 'r')); }
      if (low || high || side) {
        const lbl = side && !(low || high) ? `${C.fmtRawDir(Math.round(p.x))}` : C.fmtRaw(p.y), right = cx < plotR - 40;
        g.push(text('park', cx + (right ? 11 : -11), cy + 6, lbl, right ? 'start' : 'end'));
      }
      g.push(dotMark(cx, cy, 6, shotTip(p.s, p.kind, low || high || side), p.kind));
    });
    const solid = pts.filter((p) => !p.kind);
    if (solid.length >= 2) {
      const mx = solid.reduce((a, p) => a + p.x, 0) / solid.length, my = solid.reduce((a, p) => a + p.y, 0) / solid.length;
      const cx = sx(mx), cy = sy(my), a = 10;
      const tip = tipAttr([`${C.fmtNum(my, 1)} yds carry · ${dirU(mx, 'yds', 1)}`, 'Average of ' + plural(solid.length, 'solid shot')]);
      g.push(`<g class="pt avgpt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" data-cx="${f1(cx)}" data-cy="${f1(cy)}" data-r="${a}">` +
        line('halo', cx - a, cy, cx + a, cy) + line('halo', cx, cy - a, cx, cy + a) +
        line('avg', cx - a, cy, cx + a, cy) + line('avg', cx, cy - a, cx, cy + a) + '</g>');
    }
    return g.join('');
  }
  const DISP_PARK = 'Arrows: shots too far off to fit the scale (like a topped shot), drawn at its edge, with their carry (or yards off line) beside them.';
  // The scales fit the solid shots (fitAxis): carry up the side, and the same yards either way across.
  function dispAxes(pts) {
    const solid = pts.filter((p) => !p.kind), other = pts.filter((p) => p.kind);
    const y = fitAxis(solid.map((p) => p.y), other.map((p) => p.y), 10);
    const xa = fitAxis([0].concat(solid.map((p) => Math.abs(p.x))), other.map((p) => Math.abs(p.x)), 15);
    return { y, xMax: Math.max(15, Math.ceil((xa.hi + 3) / 5) * 5) };
  }
  function drawDispersion(el, entry, club, width) {
    const pts = dispPoints(entry);
    if (!pts.length) { el.innerHTML = '<p class="empty">No shots with both carry and offline.</p>'; return; }
    const W = chartWidth(width), padL = 46, padR = 22, padT = 12, padB = 34;
    const ax = dispAxes(pts);
    let xMax = ax.xMax, yLo = Math.floor((ax.y.lo - 5) / 10) * 10, yHi = Math.ceil((ax.y.hi + 5) / 10) * 10;
    const plotW = W - padL - padR;
    let k = plotW / (2 * xMax);
    let plotH = (yHi - yLo) * k;
    const maxH = Math.max(260, Math.min(480, Math.round(window.innerHeight * 0.6))), minH = 230;
    if (plotH > maxH) { k = maxH / (yHi - yLo); plotH = maxH; xMax = plotW / (2 * k); }
    if (plotH < minH) { const extra = (minH / k - (yHi - yLo)) / 2; yLo -= extra; yHi += extra; plotH = minH; }
    const H = Math.round(padT + plotH + padB);
    el.innerHTML = svg(W, H, `${club} dispersion: carry against yards left or right`, dispBody(pts, { padL, padT, xMax, yLo, yHi, k }));
    parkNote(el, pts.some((p) => p.y < yLo || p.y > yHi || Math.abs(p.x) > xMax) ? DISP_PARK : '');
  }
  // One panel a club, all on the same scale: the panels' frames go in with the page (facetsHtml),
  // and drawFacets draws into them at the width measured then.
  function facetItems(entries, clubs) { return clubs.map((c) => ({ c, e: entries[c], pts: dispPoints(entries[c]) })).filter((i) => i.pts.length); }
  function facetsHtml(entries, clubs) {
    return facetItems(entries, clubs).map((i) => {
      const car = C.summarize(i.e.solid, 'carry_yds'), off = C.summarize(i.e.solid, 'offline_ft');
      const left = leftOut(i.e.mis.length, i.e.outliers.length, ', ');
      const nums = car.n ? ` · ${C.fmtNum(car.avg, 1)} yds · ${dirU(off.avg / 3, 'yds', 1)}` : ' · all mis-hits';
      return `<div class="facet"><h3 class="facet-h">${esc(i.c)}</h3><div class="fmeta">${plural(i.e.shots.length, 'shot')}${left ? ` (${left})` : ''}${esc(nums)}</div><div class="chart" data-facet="${esc(i.c)}"></div></div>`;
    }).join('');
  }
  function drawFacets(box, entries, clubs, width) {
    const items = facetItems(entries, clubs);
    if (!items.length) return;
    const fw = chartWidth(width), padL = 44, padR = 22, padT = 10, padB = 34;
    const xMax = dispAxes([].concat(...items.map((i) => i.pts))).xMax;
    const k = (fw - padL - padR) / (2 * xMax);
    let parked = false;
    items.forEach((i) => {
      const yd = dispAxes(i.pts).y, lo = yd.lo, hi = yd.hi;
      const plotH = Math.max(170, (hi - lo + 24) * k);
      const span = plotH / k, mid = (lo + hi) / 2;
      const H = Math.round(padT + plotH + padB);
      const o = { padL, padT, xMax, yLo: mid - span / 2, yHi: mid + span / 2, k, small: true };
      if (i.pts.some((p) => p.y < o.yLo || p.y > o.yHi || Math.abs(p.x) > xMax)) parked = true;
      $$('[data-facet]', box).filter((d) => d.getAttribute('data-facet') === i.c)[0].innerHTML = svg(fw, H, `${i.c} dispersion`, dispBody(i.pts, o));
    });
    parkNote(box, parked ? DISP_PARK : '');
  }

  // Average miss by club: bars grow left or right from the target line; values in a column. A thin
  // line through each bar spans the middle 80% of its solid shots (10th to 90th percentile), so a club
  // that misses both ways shows it even when its average is near the line. Clubs in `flagged` (an
  // average miss of 10+ yds, or under half the shots within 10 yds) sit on a soft "needs work" band.
  function drawMiss(el, rows, flagged, width) {
    flagged = flagged || new Set();
    const anyFlag = rows.some((r) => flagged.has(r.club));
    const W = chartWidth(width), narrow = W < 320, top = 4, axisH = 32;
    // narrow: the club and its number on a line of their own above the bar, which gets the whole width
    const rowH = narrow ? (anyFlag ? 84 : 66) : anyFlag ? 66 : 54, padL = narrow ? 12 : 62, padR = narrow ? 12 : 88;
    const H = top + rows.length * rowH + axisH;
    const vals = rows.map((r) => r.st.avg / 3);
    const bands = rows.map((r) => (r.st.n >= 3 ? [C.quantile(r.st.values, 0.1) / 3, C.quantile(r.st.values, 0.9) / 3] : null));
    const D = Math.max(5, ...vals.map(Math.abs), ...bands.filter(Boolean).map((b) => Math.max(Math.abs(b[0]), Math.abs(b[1])))) * 1.08;
    const x = lin(-D, D, padL, W - padR), cx = x(0);
    const g = [];
    rows.forEach((r, i) => { if (flagged.has(r.club)) g.push(`<rect class="nwband" x="1" y="${f1(top + i * rowH + 3)}" width="${f1(W - 2)}" height="${rowH - 6}" rx="10"/>`); });
    const t = ticksFor(-D, D, Math.min(5, tickN(W - padL - padR + 80)));
    t.ticks.filter((v) => Math.abs(v) <= D + 1e-6 && v !== 0).forEach((v) => {
      g.push(line('grid', x(v), top, x(v), H - axisH));
      g.push(text('tick', x(v), H - 10, C.fmtRawDir(v), 'middle'));
    });
    g.push(line('axis', cx, top, cx, H - axisH), text('tick', cx, H - 10, '0', 'middle'));
    rows.forEach((r, i) => {
      const y0r = top + i * rowH, cy = narrow ? y0r + rowH - 22 : y0r + rowH / 2, v = vals[i], h = 20, x1 = x(v);
      const w = Math.abs(x1 - cx), rr = Math.min(5, w / 2, h / 2), y0 = cy - h / 2, y1 = cy + h / 2;
      let path = '';
      if (w >= 0.5) {
        path = v >= 0
          ? `M${f1(cx)} ${f1(y0)}H${f1(x1 - rr)}Q${f1(x1)} ${f1(y0)} ${f1(x1)} ${f1(y0 + rr)}V${f1(y1 - rr)}Q${f1(x1)} ${f1(y1)} ${f1(x1 - rr)} ${f1(y1)}H${f1(cx)}Z`
          : `M${f1(cx)} ${f1(y0)}H${f1(x1 + rr)}Q${f1(x1)} ${f1(y0)} ${f1(x1)} ${f1(y0 + rr)}V${f1(y1 - rr)}Q${f1(x1)} ${f1(y1)} ${f1(x1 + rr)} ${f1(y1)}H${f1(cx)}Z`;
      }
      const left = leftOut(r.e.mis.filter((s) => C.isNum(s.offline_ft)).length, r.e.outliers.filter((s) => C.isNum(s.offline_ft)).length);
      const band = bands[i], within = r.st.values.filter((ft) => Math.abs(ft) <= C.GOALS.lineFt).length;
      const tip = tipAttr([`${dirU(v, 'yds', 1)} (${dirU(r.st.avg, 'ft', 1)})`, `${r.club} average miss · ${plural(r.st.n, 'solid shot')}`,
        band ? `Middle 80%: ${C.fmtRange(band[0], band[1], true)} yds` : '', `${within} of ${r.st.n} within 10 yds of the line`, left ? `Leaves out ${left}` : '']);
      if (narrow) g.push(text('rowlbl', padL, y0r + 24, r.club));
      else g.push(text('rowlbl', padL - 12, cy + 6, r.club, 'end'));
      const bx0 = band ? x(band[0]) : x1, bx1 = band ? x(band[1]) : x1;
      const whisker = band ? line('band', bx0, cy, bx1, cy) + line('band', bx0, cy - 7, bx0, cy + 7) + line('band', bx1, cy - 7, bx1, cy + 7) : '';
      g.push(`<g class="pt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" ${barBox(Math.min(cx, x1, bx0) - 4, Math.max(cx, x1, bx1) + 4, cy - h / 2, cy + h / 2)}>${path ? `<path class="bar" d="${path}"/>` : ''}${whisker}</g>`);
      if (narrow) {
        g.push(text('val', W - padR, y0r + 24, C.fmtDir(v, 1), 'end'));
        if (flagged.has(r.club)) g.push(text('nwtext', padL, y0r + 46, 'needs work'));
      } else if (flagged.has(r.club)) {
        g.push(text('val', W - 10, cy - 2, C.fmtDir(v, 1), 'end'));
        g.push(text('nwtext', W - 10, cy + 19, 'needs work', 'end'));
      } else {
        g.push(text('val', W - 6, cy + 6, C.fmtDir(v, 1), 'end'));
      }
    });
    el.innerHTML = svg(W, H, 'Average miss by club, in yards left or right of the target line', g.join(''));
  }

  // Progress: a row per session for one club and metric (label above each bar).
  function drawProgress(el, P, metricKey, width) {
    const solidMode = metricKey === C.SOLID_METRIC.key;
    const m = solidMode ? C.SOLID_METRIC : C.METRIC[metricKey];
    const rows = P.rows.map((r) => ({ r, st: solidMode ? null : C.metricStat(r.entry, metricKey), p: solidMode ? C.solidPct(r.entry) : null }))
      .filter((x) => solidMode || x.st);
    if (!rows.length) { el.innerHTML = '<p class="empty">No data for this metric.</p>'; return; }
    // On very narrow charts (small phones, or zoomed-in text) the right-hand note gets its own line;
    // narrower still (a phone zoomed to 200%), the number does too, and everything lines up on the left.
    const W = chartWidth(width), narrow = W < 300, tiny = W < 240, rowH = tiny ? 146 : narrow ? 120 : 100, top = 2, axisH = 32;
    let padL = 16, padR = 20;
    const H = top + rows.length * rowH + axisH;
    let t;
    if (solidMode) t = { lo: 0, hi: 100, ticks: [0, 25, 50, 75, 100] };
    else {
      // The axis fits the solid shots' numbers; a recorded range (which keeps any mis-hits, like the
      // Aug PW's 9–95) that runs far past them is parked at the edge with an arrow and its end.
      const core = [], extra = [];
      rows.forEach((x) => { if (x.st.summaryOnly) { core.push(x.st.avg); extra.push(x.st.min, x.st.max); } else core.push(x.st.min, x.st.max, x.st.avg); });
      if (m.dir) core.push(0);
      const dom = fitAxis(core, extra, 0);
      t = dom ? ticksFor(dom.lo, dom.hi, tickN(W), /^(yds|ft|mph)$/.test(m.unit || '') || m.dir ? 1 : 0) : { lo: 0, hi: 1, ticks: [] };
    }
    const off = (v) => (!C.isNum(v) ? 0 : v < t.lo - 1e-9 ? -1 : v > t.hi + 1e-9 ? 1 : 0);
    const fmtP = m.dir ? C.fmtRawDir : C.fmtRaw;
    rows.forEach((row) => { const st = row.st; row.park = { l: st && off(st.min) < 0 ? fmtP(st.min) : '', r: st && off(st.max) > 0 ? fmtP(st.max) : '' }; });
    const pads = parkPads(rows.map((r) => r.park.l), rows.map((r) => r.park.r));
    padL += pads.l; padR += pads.r;
    const x0 = lin(t.lo, t.hi, padL, W - padR), x = (v) => x0(Math.max(t.lo, Math.min(t.hi, v)));
    const fmtT = solidMode ? (v) => v + '%' : m.dir ? C.fmtRawDir : C.fmtRaw;
    const g = [];
    t.ticks.forEach((v) => { g.push(line(m.dir && v === 0 ? 'axis' : 'grid', x(v), top, x(v), H - axisH)); g.push(text('tick', x(v), H - 10, fmtT(v), 'middle')); });
    rows.forEach((row, i) => {
      const s = row.r.session, e = row.r.entry, st = row.st;
      const y0 = top + i * rowH, ty1 = y0 + 22, ty2 = y0 + 44, ty3 = tiny ? y0 + 88 : narrow ? y0 + 66 : ty2, cy = tiny ? y0 + 120 : narrow ? y0 + 94 : y0 + 74;
      const isBase = P.baseline && P.baseline.session.id === s.id;
      g.push(text('rowlbl', 16, ty1, dateApprox(s) ? whenOf(s) : C.fmtDate(s.date)));
      const tag = sessTag(s, P.rows.map((x) => x.session));
      g.push(text('rowsub', 16, ty2, C.shortDevice(s.device) + (tag ? ' · ' + tag : '') + (isBase ? ' · baseline' : '')));
      parkLabels(g, row.park || {}, cy, 0, 0, padL, W, padR);
      let value, sub;
      if (solidMode) {
        value = row.p == null ? 'unknown' : C.roundHalfEven(row.p, 0) + '%';
        sub = row.p == null ? (e.shots.length ? 'no carry to judge by' : 'ranges only') : `${C.solidCount(e)} of ${plural(C.judged(e), 'shot')}`;
        if (row.p != null && row.r.few) {
          g.push(fewMark(x(row.p), cy, tipAttr([`${C.roundHalfEven(row.p, 0)}% solid contact`, `${C.solidCount(e)} of ${plural(C.judged(e), 'shot')} · ${C.fmtDate(s.date)}`, 'Only a few shots, so it isn’t “Latest”'])));
        } else if (row.p != null) {
          g.push(rangeMark(x(0), x(row.p), cy, tipAttr([`${C.roundHalfEven(row.p, 0)}% solid contact`, `${C.solidCount(e)} of ${plural(C.judged(e), 'shot')} · ${C.fmtDate(s.date)}`])));
          g.push(dotMark(x(row.p), cy, 6, tipAttr([`${C.roundHalfEven(row.p, 0)}% solid contact`, C.fmtDate(s.date)]), false));
        }
      } else {
        value = st.allMis ? '—' : C.isNum(st.avg) ? withUnit(m, st.avg) : C.fmtRange(st.min, st.max, m.dir);
        sub = st.allMis ? `all ${st.total} were mis-hits` : st.summaryOnly ? 'recorded range'
          : e.outliers.length ? `${st.n} of ${plural(e.shots.length, 'shot')}` : e.mis.length ? `${st.n} solid of ${e.shots.length}` : plural(st.n, 'shot');
        // a session with only a few shots: a diamond at its average, no range (and it isn't "Latest")
        if (row.r.few && C.isNum(st.avg)) {
          if (!st.allMis) sub = `only ${plural(e.shots.length, 'shot')}`;
          g.push(fewMark(x(st.avg), cy, tipAttr([withUnit(m, st.avg) + (st.n > 1 ? ' average' : ''), `${C.fmtDate(s.date)} · only ${plural(st.n, 'solid shot')}`, 'Too few to set beside the others, so it isn’t “Latest”'])));
        } else {
          if (C.isNum(st.min) && C.isNum(st.max)) {
            g.push(rangeMark(x(st.min), x(st.max), cy, tipAttr([`${C.fmtRange(st.min, st.max, m.dir)} ${m.dir ? 'ft' : m.unit}`.trim(),
              `${m.label} range · ${C.fmtDate(s.date)}` + (st.summaryOnly ? ' (includes any mis-hits)' : '')])));
          }
          if (C.isNum(st.avg)) g.push(dotMark(x(st.avg), cy, 6, tipAttr([withUnit(m, st.avg) + ' average', `${C.fmtDate(s.date)} · ${plural(st.n, 'solid shot')}`]), false));
        }
      }
      if (tiny) { g.push(text('val', 16, y0 + 66, value)); g.push(text('sub', 16, ty3, sub)); }
      else { g.push(text('val', W - 20, ty1, value, 'end')); g.push(text('sub', W - 20, ty3, sub, 'end')); }
    });
    el.innerHTML = svg(W, H, `${m.label} by session`, g.join(''));
    parkNote(el, [rows.some((r) => r.park && (r.park.l || r.park.r)) ? 'Arrow: a recorded range that runs past the scale (it keeps any mis-hits), with where it ends.' : '',
      rows.some((r) => r.r.few) ? `Hollow diamond: a session with under ${C.PROGRESS_MIN} shots of this club, too few to judge by, so “Latest” is the last one with ${C.PROGRESS_MIN} or more.` : ''].filter(Boolean).join(' '));
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function render() {
    saveTab(ui.tab);
    setURL();
    artStop();
    rpStop();
    gmStop();
    // the phone's motion is only read on the Game tab
    if (gmMo && ui.tab !== 'game') gmMotionStop();
    if (ui.tab !== 'rounds') bkGpsStop();
    if (ui.tab !== 'sessions') leaveData();
    renderHeader();
    renderGoals();
    renderBanner();
    // The sections are pages (each has its own address, like #rounds): the one shown is aria-current.
    $$('nav.tabs button').forEach((b) => { if (b.dataset.tab === ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $$('section.view').forEach((v) => { v.hidden = v.dataset.view !== ui.tab; });
    pageHead();
    ({ stats: renderStats, progress: renderProgress, tips: renderTips, rounds: renderRounds, game: renderGame, sessions: renderSessions })[ui.tab]();
    fitTabs(); // after the tab is drawn: what it holds can change the phone's layout width
    lvSync();
  }
  // The page's title on a computer (the tab bar does this job on a phone).
  const PAGE_HEADS = {
    stats: ['Stats', 'Every number from the range screens, club by club.'],
    progress: ['Progress', 'How each club has changed, your personal bests, and your year in one picture.'],
    tips: ['Practice', 'What to aim for at the range, your swing live and on video, your short game, and drills.'],
    rounds: ['Rounds', 'Your stat book on the course, and how far everyone hits each club, wind and all.'],
    game: ['Game', 'Play a real course with your own range shots.'],
    sessions: ['Sessions', 'Every range session, and the numbers behind it.']
  };
  function pageHead() {
    const h = PAGE_HEADS[ui.tab], k = $('#phKicker'), t = $('#phTitle'), sub = $('#phSub');
    if (!h || !k || !t || !sub) return;
    k.textContent = playerName();
    t.textContent = h[0];
    sub.textContent = h[1];
  }
  // Six tabs: when a tab's name won't fit (a narrow phone, or a wide font), only the tab
  // you're on shows its name; the others keep their icons, and their names for screen readers.
  // Narrower still (a phone zoomed to 200%), where that would squeeze the others under 30px,
  // every tab shows just its icon.
  function fitTabs() {
    const nav = $('nav.tabs');
    if (!nav) return;
    nav.classList.remove('compact', 'bare');
    const tight = $$('.tl', nav).some((t) => t.getBoundingClientRect().width > t.parentElement.getBoundingClientRect().width - 4);
    if (!tight) return;
    nav.classList.add('compact');
    if ($$('button:not([aria-current="page"])', nav).some((b) => b.getBoundingClientRect().width < 30)) nav.classList.replace('compact', 'bare');
  }
  function renderHeader() {
    const box = $('#players');
    box.innerHTML = players.map((p) => `<button type="button" data-action="player" data-id="${esc(p.id)}" aria-pressed="${p.id === playerId}">${esc(p.id === playerId ? playerName() : p.name)}</button>`).join('');
    box.hidden = players.length < 2;
    const pl = data.player || {};
    $('#who').innerHTML = [pl.level ? cap(pl.level) : '', C.isNum(pl.age) ? 'Age ' + pl.age : '', C.fmtHeight(pl.height_in)]
      .filter(Boolean).map((t) => `<span class="who-chip">${esc(t)}</span>`).join('');
    document.title = (PAGE_HEADS[ui.tab] ? PAGE_HEADS[ui.tab][0] + ' · ' : '') + playerName() + ' · The H Golf';
    const meta = $('meta[name="apple-mobile-web-app-title"]');
    if (meta) meta.setAttribute('content', playerName() + ' · Golf');
  }
  // ----- Goals pinned above every tab: personal goals and goals from a coach -----
  const GOALS_SHOWN = 3;
  // Goals that check themselves (js/goals.js): what each one measures, and how it's going. Worked
  // out once for the same data, rounds and day, because the bar is drawn again on every render.
  let goalMemo = { data: null, sig: '', me: null, out: {} };
  function goalMe() {
    const rounds = logRounds(), sig = todayISO() + rounds.map((r) => '|' + r.id + (r.updated || '')).join('');
    if (goalMemo.data !== data || goalMemo.sig !== sig) {
      goalMemo = { data, sig, out: {}, me: { sessions: data.sessions, tests: data.tests, names: plClub, rounds: () => rounds, hcp: () => tgIndex(playerId), today: todayISO() } };
    }
    return goalMemo;
  }
  // A goal's measure, or null: nothing in its words the tracker can check, or he's turned that off.
  function goalMeasure(g) { return GG && g ? GG.read(g.text) : null; }
  function goalResult(g) {
    // before his file has loaded there's nothing to measure, which isn't the same as no shots
    if (!GG || !bundle || g.done || g.check === false) return null;
    const memo = goalMe(), k = g.text + '|' + (g.added || '');
    if (!(k in memo.out)) {
      const m = goalMeasure(g);
      try { memo.out[k] = m ? GG.check(g, m, memo.me) : null; } catch (e) { memo.out[k] = null; }
    }
    return memo.out[k];
  }
  // A line with its dates kept whole ("Dec 6" never splits across lines).
  function keepDates(t) { return esc(t).replace(/\b([A-Z][a-z]{2}) (\d{1,2})\b/g, '$1\u00a0$2'); }
  // Under a goal the tracker can check: a bar to its number, and a line that opens where it comes from.
  function goalTrack(g) {
    const r = goalResult(g);
    if (!r) return '';
    const reached = r.state === 'done', inner = `${r.frac == null ? '' : `<span class="meter" aria-hidden="true"><span style="width:${r.frac > 0 ? Math.max(4, Math.round(r.frac * 100)) : 0}%"></span></span>`}
      <span class="gb-line"><span>${reached ? '<strong>Reached:</strong> ' : ''}${keepDates(r.line)}${reached ? '. Tap ✓ to tick it off.' : ''}</span>${r.go ? icon('chevron') : ''}</span>`;
    return r.go ? `<button type="button" class="gb-track" data-action="goal-open" data-id="${esc(g.id)}">${inner}</button>` : `<div class="gb-track">${inner}</div>`;
  }
  // What the tracker makes of a goal as he types it.
  function goalHint(text) {
    if (!GG || text.trim().length < 4) return '';
    const m = GG.read(text);
    return m ? `<strong>The tracker can check this one:</strong> ${esc(GG.what(m, plClub))}.` : 'The tracker can’t measure this one, so it stays here as a reminder.';
  }
  function goalBadge(g) { return `<span class="gb-src ${g.source === 'coach' ? 'coach' : 'me'}">${g.source === 'coach' ? 'From coach' : 'My goal'}</span>`; }
  function renderGoals() {
    const el = $('#goalsBar');
    if (!el) return;
    const goals = data.goals || [];
    const active = goals.filter((g) => !g.done), done = goals.filter((g) => g.done);
    const title = `<h3 class="gb-title"><span class="gb-ico">${icon('target')}</span>${esc(playerName())}’s goals</h3>`;
    if (ui.goalsEdit) {
      // A goal half typed stays, with the cursor, when the bar is drawn again (a save finishing,
      // or goals arriving from another phone).
      const old = $('#goalText'), typed = old ? old.value : '', spot = old && old === document.activeElement ? focusSpot(old) : null;
      const caret = spot ? [old.selectionStart, old.selectionEnd] : null;
      const row = (g) => {
        const m = g.done ? null : goalMeasure(g);
        return `<li class="${g.done ? 'done' : ''}"><div class="gb-body"><span class="gb-text">${esc(g.text)}</span>${goalBadge(g)}</div>
        <div class="gb-acts"><button class="btn small ghost" data-action="goal-done" data-id="${esc(g.id)}">${g.done ? 'Undo' : 'Done'}</button>
        <button class="btn small danger" data-action="goal-remove" data-id="${esc(g.id)}" aria-label="Remove “${esc(g.text)}”">Remove</button></div>
        ${m ? `<label class="gm-check gb-use"><input type="checkbox" data-change="goal-check" data-id="${esc(g.id)}"${g.check === false ? '' : ' checked'}><span>Let the tracker check it<small>${esc(cap(GG.what(m, plClub)))}.</small></span></label>` : ''}</li>`;
      };
      const ideas = GG && bundle ? GG.ideas(goalMe().me, active) : [];
      el.innerHTML = `<div class="gb">
        <div class="gb-head">${title}<button class="btn small" data-action="goals-close">Finish</button></div>
        <div class="gb-add">
          <label for="goalText">New goal</label>
          <input id="goalText" type="text" maxlength="140" placeholder="e.g. Hold your finish for 3 seconds" enterkeyhint="done" data-input="goal-text" aria-describedby="goalHint">
          <p class="gb-hint" id="goalHint" role="status"></p>
          <div class="seg" role="group" aria-label="Who set this goal">
            <button type="button" data-action="goal-src" data-src="coach" aria-pressed="${ui.goalSrc === 'coach'}">From coach</button>
            <button type="button" data-action="goal-src" data-src="me" aria-pressed="${ui.goalSrc !== 'coach'}">My goal</button>
          </div>
          <button class="btn" data-action="goal-add">Add goal</button>
          ${ideas.length ? `<span class="label" id="goalIdeasL">Next steps the tracker can check</span>
          <div class="chips gb-ideas" role="group" aria-labelledby="goalIdeasL">${ideas.map((t) => `<button type="button" class="chip" data-action="goal-idea" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
        </div>
        ${active.length ? `<h4 class="gb-sub">On the list</h4><ul class="gb-edit-list">${active.map(row).join('')}</ul>` : ''}
        ${done.length ? `<h4 class="gb-sub">Done</h4><ul class="gb-edit-list">${done.map(row).join('')}</ul>` : ''}
        ${goalSyncNote()}
        <p class="hint">${ghReady() ? 'Goals save straight to GitHub, so they show on every phone.'
          : 'Goals added here are saved on this phone. To keep them on every phone, add a GitHub key once in Sessions → Data &amp; backup.'}</p>
      </div>`;
      const input = $('#goalText');
      if (input && typed) { input.value = typed; $('#goalHint').innerHTML = goalHint(typed); }
      keepFocus(spot);
      if (input && caret && document.activeElement === input) { try { input.setSelectionRange(caret[0], caret[1]); } catch (e) { /* not a text box */ } }
      return;
    }
    if (!goals.length) {
      // No copy of the file on this phone yet: its goals are still on their way (a line of
      // skeleton), or couldn't come (no signal). Either way, no "add your first goal" prompt.
      if (!bundle && bundleStatus === 'loading') {
        el.innerHTML = `<div class="gb gb-loading" role="status"><div class="gb-head">${title}</div><span class="sr">Loading the goals</span><span class="sk sk-line" aria-hidden="true"></span><span class="sk sk-line short" aria-hidden="true"></span></div>`;
        return;
      }
      el.innerHTML = `<div class="gb gb-empty"><div class="gb-head">${title}<button class="btn small ghost" data-action="goals-edit">+ Add a goal</button></div>
        <p class="gb-note">${!bundle ? `${esc(playerName())}’s goals aren’t on this phone yet: they come with his shots.` : 'Add a goal from a coach, or one of your own, to keep it here as a reminder.'}</p></div>`;
      return;
    }
    const shown = ui.goalsAll ? active : active.slice(0, GOALS_SHOWN);
    el.innerHTML = `<div class="gb">
      <div class="gb-head">${title}<button class="btn small ghost" data-action="goals-edit">Edit</button></div>
      ${active.length ? `<ul class="gb-list">${shown.map((g) => `<li class="gb-item${(goalResult(g) || {}).state === 'done' ? ' reached' : ''}">
          <button class="gb-check" data-action="goal-done" data-id="${esc(g.id)}" aria-label="Mark done: ${esc(g.text)}"><span aria-hidden="true">✓</span></button>
          <div class="gb-body"><span class="gb-text">${esc(g.text)}</span>${goalBadge(g)}${goalTrack(g)}</div></li>`).join('')}</ul>`
        : `<p class="gb-alldone">Every goal is done. Nice work! Tap Edit to add the next one.</p>`}
      ${active.length > GOALS_SHOWN ? `<button class="gb-more" data-action="goals-all">${ui.goalsAll ? 'Show fewer' : `Show all ${active.length} goals`}</button>` : ''}
      ${goalSyncNote()}
    </div>`;
  }
  function addGoal() {
    const input = $('#goalText');
    const text = input ? input.value.trim().replace(/\s+/g, ' ') : '';
    if (!text) { toast('Type a goal first'); if (input) input.focus(); return; }
    input.value = ''; // it's added: the bar is drawn again without it
    const m = goalMeasure({ text });
    const g = { id: 'goal-' + todayISO() + '-' + Math.random().toString(36).slice(2, 6), text, source: ui.goalSrc === 'coach' ? 'coach' : 'me', added: todayISO(), done: false };
    local.goals.added.push(g);
    saveLocal(); refreshGoals();
    toast(m ? 'Goal added. The tracker will check it for you.' : 'Goal added');
    const again = $('#goalText'); if (again) again.focus();
    syncGoals();
  }
  function setGoalDone(id) {
    const g = (data.goals || []).find((x) => x.id === id);
    if (!g) return;
    local.goals.edits[id] = Object.assign({}, local.goals.edits[id], { done: !g.done });
    saveLocal(); refreshGoals();
    toast(g.done ? 'Back on the list' : 'Nice work! Goal done');
    syncGoals();
  }
  // Whether the tracker measures a goal it could: his choice, saved with the goal.
  function setGoalCheck(id, on) {
    if (!(data.goals || []).some((x) => x.id === id)) return;
    local.goals.edits[id] = Object.assign({}, local.goals.edits[id], { check: !!on });
    saveLocal(); refreshGoals();
    syncGoals();
  }
  // Where a goal's number comes from: its session in Stats, its club in Progress, the practice log,
  // the combine or the Rounds tab.
  function openGoal(id) {
    const g = (data.goals || []).find((x) => x.id === id), go = (g && goalResult(g) || {}).go;
    if (!go) return;
    ui.openTip = null; hideTip(); ui.tab = go.tab;
    if (go.session) ui.scope = go.session;
    if (go.club) { if (go.tab === 'stats') ui.statClub = go.club; else ui.progClub = go.club; }
    if (go.metric) ui.progMetric = go.metric;
    if (go.at === 'combine') ui.practiceView = 'range';
    if (go.at === 'short') ui.practiceView = 'short';
    if (go.tab === 'rounds') Object.assign(ui.book, { open: null, fam: null, setup: false, home: true, yards: false }); // his rounds, not the hole he's on
    render();
    const at = go.tab === 'stats' && go.club ? '#clubSection' : go.at === 'log' ? '#logSection' : go.at === 'all' ? '#progAllCard' : go.at === 'combine' ? '#combineCard' : go.at === 'short' ? '#sg-' + go.test : go.tab === 'progress' ? '#progTrendCard' : '';
    const sec = (at && $(at)) || $('#view-' + go.tab);
    if (sec) sec.scrollIntoView({ block: 'start' });
  }
  function removeGoal(id) {
    const g = (data.goals || []).find((x) => x.id === id);
    if (!g || !confirm(`Remove this goal?\n\n“${g.text}”`)) return;
    const before = local.goals.added.length;
    local.goals.added = local.goals.added.filter((x) => x.id !== id);
    if (local.goals.added.length === before && local.goals.removed.indexOf(id) < 0) local.goals.removed.push(id);
    delete local.goals.edits[id];
    saveLocal(); refreshGoals();
    toast('Goal removed');
    syncGoals();
  }

  // ----- Saving goals straight to the GitHub repo -----
  // A phone with a fine-grained GitHub key (Contents: read and write on this repo
  // only) writes each goal change into the player's data file, so every phone sees
  // it. The key stays in this browser; it is never part of the site or the repo.
  // Without a key, goals stay on the phone as local changes, as before.
  const GH_TOKEN = LS + '.githubToken';
  let ghBusy = false;
  let ghError = '';
  function ghToken() { try { return localStorage.getItem(GH_TOKEN) || ''; } catch (e) { return ''; } }
  function ghReady() { return !!(github && ghToken()); }
  function pendingGoals() { const g = local.goals; return g.added.length + Object.keys(g.edits).length + g.removed.length; }
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }
  // raw: ask for the file itself (Accept: application/vnd.github.raw) and return its text.
  async function ghRequest(method, path, body, token, raw) {
    const r = await fetch(`https://api.github.com/repos/${github.repo}/${path}`, {
      method, cache: 'no-store',
      headers: Object.assign({ Authorization: 'Bearer ' + (token || ghToken()), Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' },
        body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    if (!r.ok) { const e = new Error('GitHub ' + r.status); e.status = r.status; throw e; }
    return raw ? r.text() : r.json();
  }
  // The file's text and its sha (which a save must name). Past 1 MB the contents API leaves the
  // file out (no content, encoding "none"), so then it's fetched raw, keeping the sha from here.
  async function ghGetFile(file, token) {
    const path = `contents/${file}?ref=${encodeURIComponent(github.branch)}&t=${Date.now()}`;
    const j = await ghRequest('GET', path, null, token);
    if (typeof j.content !== 'string' || !j.content || j.encoding === 'none') return { text: await ghRequest('GET', path, null, token, true), sha: j.sha };
    return { text: b64decode(j.content), sha: j.sha };
  }
  // Ask the browser to keep this site's storage: in a Safari tab, WebKit may clear a site's data
  // after 7 days without a visit, which would take goals and rounds not yet on GitHub, sessions
  // added here, and the key. Asked when a key is saved, and at start when this phone holds
  // changes that aren't saved anywhere else.
  function keepStorage() {
    try {
      const st = navigator.storage;
      if (st && st.persist && st.persisted) st.persisted().then((yes) => yes || st.persist()).catch(() => {});
    } catch (e) { /* not offered here */ }
  }
  function unsavedHere() {
    return players.some((p) => {
      const l = loadJSON(LS + '.' + p.id + '.local'), bk = loadJSON(LS + '.' + p.id + '.book');
      const g = l && typeof l === 'object' && l.goals && typeof l.goals === 'object' ? l.goals : {};
      const goals = (Array.isArray(g.added) ? g.added.length : 0) + Object.keys(g.edits || {}).length + (Array.isArray(g.removed) ? g.removed.length : 0);
      const sessions = (l && Array.isArray(l.sessions) ? l.sessions.length : 0) + (l && l.edits && typeof l.edits === 'object' ? Object.keys(l.edits).length : 0) + (l ? ['plans', 'tests', 'testsGone'].reduce((n, k) => n + (Array.isArray(l[k]) ? l[k].length : 0), 0) : 0);
      const rounds = bk && Array.isArray(bk.rounds) ? (bk.v !== 2 ? bk.rounds.length : Object.keys(bk.pending || {}).length + (Array.isArray(bk.gone) ? bk.gone.length : 0)) : 0;
      return goals + sessions + rounds > 0;
    });
  }
  // Can this key save to the repo? Any key can read a public repo, so reading proves nothing.
  // Making a blob needs Contents: write, and makes no commit: no branch or file changes (the
  // same small text every time, so it's one unreferenced object that GitHub tidies away).
  function ghCanWrite(token) {
    return ghRequest('POST', 'git/blobs', { content: 'The H Golf Shot Tracker: checking the key can save', encoding: 'utf-8' }, token)
      .catch((e) => { if (e.status === 403 || e.status === 404) e.readOnly = true; throw e; });
  }
  // Why a key couldn't be added, in words that say what to change on GitHub.
  function ghKeyText(e) {
    const name = esc(github.repo.split('/')[1]);
    if (e && e.readOnly) return `This key can read the repo but can’t save to it. On GitHub, edit the key: under Repository access pick ${name}, and under Permissions change Contents to “Read and write”. Then paste it here again.`;
    if (e && e.status === 401) return 'GitHub didn’t accept the key. Check it was copied in full, or make a new one (it may have expired).';
    if (e && (e.status === 403 || e.status === 404)) return `This key can’t open ${name}. On GitHub, edit the key and pick ${name} under Repository access.`;
    return ghErrorText(e);
  }
  function ghErrorText(e) {
    if (e && e.status === 401) return 'GitHub didn’t accept the key. It may have expired; make a new one in Data & backup.';
    if (e && (e.status === 403 || e.status === 404)) return 'The key can’t write to the repo. It needs Contents: Read and write for KH-golf-shot-tracker.';
    if (e && (e.status === 409 || e.status === 422)) return 'Someone else saved at the same moment. Tap Try again.';
    return navigator.onLine === false ? 'This phone is offline; it will upload next time.' : 'Couldn’t reach GitHub; it will try again next time.';
  }
  // Write this phone's goal changes into the player's data file on GitHub. Only the
  // changes that were sent are cleared, so a goal added mid-save isn't lost.
  async function syncGoals() {
    if (!ghReady() || ghBusy || !pendingGoals()) return;
    const myLocal = local, myKey = key('local'), myBundleKey = key('bundle'), pid = playerId;
    const file = playerInfo().file, who = playerName();
    const snap = clone(myLocal.goals);
    ghBusy = true; ghError = ''; renderGoals();
    try {
      let saved = null, sha = null;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const f = await ghGetFile(file);
        const obj = JSON.parse(f.text);
        const next = C.applyGoals(obj, snap);
        if (!next) { saved = obj; sha = f.sha; break; }
        try {
          const put = await ghRequest('PUT', `contents/${file}`, {
            message: `Update ${who}’s goals from the tracker`,
            content: b64encode(JSON.stringify(next, null, 2) + (f.text.endsWith('\n') ? '\n' : '')),
            sha: f.sha, branch: github.branch
          });
          saved = next; sha = put && put.content ? put.content.sha : null;
        } catch (e) { if (e.status !== 409 && e.status !== 422) throw e; }
      }
      if (!saved) throw Object.assign(new Error('conflict'), { status: 409 });
      const g = myLocal.goals;
      const sentIds = snap.added.map((x) => x.id);
      g.added = g.added.filter((x) => sentIds.indexOf(x.id) < 0);
      Object.keys(snap.edits).forEach((id) => { if (JSON.stringify(g.edits[id]) === JSON.stringify(snap.edits[id])) delete g.edits[id]; });
      g.removed = g.removed.filter((id) => snap.removed.indexOf(id) < 0);
      saveJSON(myKey, myLocal);
      saveJSON(myBundleKey, saved);
      if (pid === playerId) { bundle = saved; bundleSha = sha; refreshWhenFree(); }
      toast('Saved to GitHub. It will show on every phone.');
    } catch (e) {
      ghError = ghErrorText(e);
      toast('Saved on this phone. ' + ghError);
    } finally {
      ghBusy = false;
      if (pid === playerId) renderGoals();
    }
    if (pid === playerId && !ghError && pendingGoals()) syncGoals();
    else if (pid === playerId) syncRounds(false);
  }
  // Write this phone's finished rounds, and the ones deleted here, into the player's data file
  // ("stat_book_rounds"), so every phone has them. A round goes up when it's finished (or a
  // hole of a finished one is changed); the one being played stays on the phone till then.
  // Only what was sent, and hasn't changed since, is cleared. loud: he just did something,
  // so say how it went; otherwise it's quiet and waits a minute after a failure. This phone can
  // keep everyone's cards for a round (the Rounds tab), so the other players' go up too, each into
  // his own file, once the page's player's own changes are up (syncOthers). rk: how each player's
  // last save went, { [player's id]: { busy, error, failedAt } }.
  const rk = {};
  function rkOf(id) { return rk[id] || (rk[id] = { busy: false, error: '', failedAt: 0 }); }
  function rkRetry() { Object.keys(rk).forEach((id) => { rk[id].error = ''; }); }
  function rkHeld(id) { return !!rkOf(id).error && Date.now() - rkOf(id).failedAt < 60000; }
  // Whether that player has a finished or deleted round here that isn't in his file yet.
  function bkWaiting(id) {
    const raw = BK ? loadJSON(bkKey(id)) : null;
    if (!raw || (raw.v === 2 && !Object.keys(raw.pending || {}).length && !(raw.gone || []).length)) return false;
    const box = bkOutbox(bkState(id));
    return box.puts.length + box.dels.length > 0;
  }
  function syncOthers() {
    if (!BK || !ghReady() || ghBusy) return;
    const p = players.find((x) => x.id !== playerId && !rkHeld(x.id) && bkWaiting(x.id));
    if (p) syncRounds(false, p.id);
  }
  // Cards saved together say so once: when they're all up, or as soon as one can't go.
  let rkTell = null; // { ids, ok: what to say }
  function rkTold() {
    if (!rkTell) return;
    const left = rkTell.ids.filter(bkWaiting), bad = left.find((id) => rkOf(id).error);
    if (left.length && !bad) return;
    toast(left.length ? 'Saved on this phone. ' + rkOf(bad).error : rkTell.ok);
    rkTell = null;
  }
  function bkOutbox(s) {
    return { puts: s.rounds.filter((r) => s.pending[r.id] && r.done && bkPlayed(r) > 0), dels: s.gone.map((id) => ({ id, at: (s.goneAt || {})[id] || '' })) };
  }
  function bkCommitMsg(who, box, fileObj) {
    const had = Array.isArray(fileObj.stat_book_rounds) ? fileObj.stat_book_rounds : [];
    if (box.puts.length === 1 && !box.dels.length) {
      const r = box.puts[0];
      return `${had.some((x) => x && x.id === r.id) ? 'Update' : 'Add'} ${who}’s round at ${r.name} (${r.date}) from the tracker`;
    }
    if (!box.puts.length && box.dels.length === 1) {
      const r = had.find((x) => x && x.id === box.dels[0].id);
      return `Delete ${who}’s round${r ? ` at ${r.name} (${r.date})` : ''} from the tracker`;
    }
    return `Update ${who}’s rounds from the tracker`;
  }
  async function syncRounds(loud, id) {
    if (!BK || !ghReady() || ghBusy) return;
    const pid = id || playerId, mine = pid === playerId, info = players.find((p) => p.id === pid), how = rkOf(pid);
    if (!info) return;
    if (!loud && rkHeld(pid)) { if (mine) syncOthers(); return; }
    const file = info.file, who = mine ? playerName() : info.name, myKey = bkKey(pid), myBundleKey = LS + '.' + pid + '.bundle';
    const box = bkOutbox(bkState(pid));
    if (!box.puts.length && !box.dels.length) { if (mine) syncSessions(false); return; }
    const sent = box.puts.map((r) => ({ id: r.id, updated: r.updated || '' }));
    ghBusy = true; how.busy = true; how.error = ''; bkSyncNote();
    try {
      let saved = null, sha = null;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const f = await ghGetFile(file);
        const obj = JSON.parse(f.text);
        const next = BK.applyRounds(obj, box.puts, box.dels);
        if (!next) { saved = obj; sha = f.sha; break; }
        try {
          const put = await ghRequest('PUT', `contents/${file}`, {
            message: bkCommitMsg(who, box, obj),
            content: b64encode(JSON.stringify(next, null, 2) + (f.text.endsWith('\n') ? '\n' : '')),
            sha: f.sha, branch: github.branch
          });
          saved = next; sha = put && put.content ? put.content.sha : null;
        } catch (e) { if (e.status !== 409 && e.status !== 422) throw e; }
      }
      if (!saved) throw Object.assign(new Error('conflict'), { status: 409 });
      const st = loadJSON(myKey);
      if (st && Array.isArray(st.rounds)) {
        st.pending = st.pending || {};
        sent.forEach((x) => { const r = st.rounds.find((q) => q && q.id === x.id); if (!r || (r.updated || '') === x.updated) delete st.pending[x.id]; });
        const sentDels = box.dels.map((d) => d.id);
        st.gone = (st.gone || []).filter((id) => sentDels.indexOf(id) < 0);
        if (st.goneAt) sentDels.forEach((id) => { if (st.gone.indexOf(id) < 0) delete st.goneAt[id]; });
        saveJSON(myKey, st);
      }
      saveJSON(myBundleKey, saved);
      if (pid === playerId) { bundle = saved; bundleSha = sha; }
      if (loud) toast(box.puts.length ? `Saved to GitHub. ${box.puts.length > 1 ? 'The rounds' : 'The round'} will show on every phone.` : 'Deleted on every phone.');
    } catch (e) {
      how.error = ghErrorText(e);
      how.failedAt = Date.now();
      if (loud) toast('Saved on this phone. ' + how.error);
    } finally {
      ghBusy = false;
      how.busy = false;
      bkSyncNote();
    }
    rkTold();
    // then whatever else is waiting: the page's player's own things first, then the others' cards
    if (pid === playerId && !how.error) { syncGoals(); if (bkOutbox(bkState()).puts.length) syncRounds(false); else syncSessions(false); }
    syncOthers();
  }
  // Write this phone's sessions that are waiting (local.outbox: from photos, or ones he tapped Save
  // for every phone on) into the player's data file (C.putSessions: in time order, and a shot
  // another phone added meanwhile isn't added twice), the range plans finished here (local.plans,
  // PLAN.put), and the short-game tests done and deleted here (local.tests and testsGone, SG.put).
  // What was sent comes off this phone's list; a shot added during the save stays, and goes up next.
  // loud, and a minute's wait after a failure, as for the rounds.
  let seBusy = false, seError = '', seFailedAt = 0;
  function sessionOutbox() { return Object.keys(local.outbox).filter((id) => ownSession(id) || (fileSession(id) && !C.emptyEdit(local.edits[id]))); }
  function sessionCommitMsg(who, sent, plans, short, file) {
    if (!sent.length && !plans.length) {
      const list = short.tests.length ? short.tests : SG.merge(file.short_game_tests, []).filter((t) => short.gone.indexOf(t.id) >= 0), one = short.tests.length && short.gone.length ? null : list.length === 1 ? list[0] : null;
      return one ? `${short.tests.length ? 'Add' : 'Delete'} ${who}’s ${SG.testOf(one.test).name.toLowerCase()} from ${one.date} from the tracker` : `Update ${who}’s short-game tests from the tracker`;
    }
    if (!sent.length) return `Add ${who}’s range plan${plans.length > 1 ? 's' : ''} from ${andList(plans.map((p) => p.date))} from the tracker`;
    const one = sent.length === 1 ? sent[0] : null, shots = one ? (one.session ? one.session.shots : one.edit.added || []) : [];
    if (!one) return `Update ${who}’s sessions from the tracker`;
    const clubs = C.sortClubs(Array.from(new Set(shots.map((x) => x.club)))).join(', ');
    return shots.length ? `Add ${C.plural(shots.length, 'shot')} for ${who} from ${one.date}${clubs ? ` (${clubs})` : ''} from the tracker` : `Update ${who}’s ${one.date} session from the tracker`;
  }
  async function syncSessions(loud) {
    if (!ghReady() || ghBusy) return;
    if (!loud && seError && Date.now() - seFailedAt < 60000) return;
    const pid = playerId, file = playerInfo().file, who = playerName(), myKey = key('local'), myBundleKey = key('bundle');
    const sent = [];
    sessionOutbox().forEach((id) => {
      const s = getSession(id), own = ownSession(id), why = C.fileTrouble(own || s);
      if (why) { delete local.outbox[id]; saveLocal(); if (loud) toast(`Saved on this phone only: ${why}`); return; }
      sent.push(own ? { id, date: own.date, session: clone(stripUI(own)) } : { id, date: s && s.date, edit: clone(local.edits[id]) });
    });
    const plans = clone(local.plans), short = { tests: clone(local.tests), gone: local.testsGone.slice() };
    if (!sent.length && !plans.length && !short.tests.length && !short.gone.length) { syncOthers(); return; }
    ghBusy = true; seBusy = true; seError = ''; sessionSyncNote();
    try {
      let saved = null, sha = null;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const f = await ghGetFile(file);
        const obj = JSON.parse(f.text);
        let next = sent.length ? C.putSessions(obj, sent) : null;
        if (plans.length) next = PLAN.put(next || obj, plans) || next;
        if (SG && (short.tests.length || short.gone.length)) next = SG.put(next || obj, short.tests, short.gone) || next;
        if (!next) { saved = obj; sha = f.sha; break; }
        try {
          const put = await ghRequest('PUT', `contents/${file}`, {
            message: sessionCommitMsg(who, sent, plans, short, obj),
            content: b64encode(JSON.stringify(next, null, 2) + (f.text.endsWith('\n') ? '\n' : '')),
            sha: f.sha, branch: github.branch
          });
          saved = next; sha = put && put.content ? put.content.sha : null;
        } catch (e) { if (e.status !== 409 && e.status !== 422) throw e; }
      }
      if (!saved) throw Object.assign(new Error('conflict'), { status: 409 });
      const L = pid === playerId ? local : loadLocal(myKey);
      sent.forEach((q) => {
        const own = L.sessions.find((x) => x.id === q.id), e = L.edits[q.id];
        if (q.session && own) {
          // the file has it now; shots added here during the save are kept as a change to it
          const had = new Set(q.session.shots.map((x) => x.id)), late = own.shots.filter((x) => !had.has(x.id));
          L.sessions = L.sessions.filter((x) => x !== own);
          if (late.length) L.edits[q.id] = { added: late }; else delete L.outbox[q.id];
        } else if (q.edit && e) {
          const ids = new Set((q.edit.added || []).map((x) => x.id)), gone = q.edit.gone || [];
          const left = {};
          if (Array.isArray(e.notes) && JSON.stringify(e.notes) !== JSON.stringify(q.edit.notes)) left.notes = e.notes;
          const added = (e.added || []).filter((x) => !ids.has(x.id)), more = (e.gone || []).filter((id) => gone.indexOf(id) < 0);
          if (added.length) left.added = added;
          if (more.length) left.gone = more;
          if (C.emptyEdit(left)) { delete L.edits[q.id]; delete L.outbox[q.id]; } else L.edits[q.id] = left;
        } else delete L.outbox[q.id];
      });
      L.plans = L.plans.filter((p) => !plans.some((q) => q.id === p.id));
      L.tests = L.tests.filter((t) => !short.tests.some((q) => q.id === t.id));
      L.testsGone = L.testsGone.filter((id) => short.gone.indexOf(id) < 0);
      saveJSON(myKey, L);
      saveJSON(myBundleKey, saved);
      if (pid === playerId) { bundle = saved; bundleSha = sha; refreshWhenFree(); }
      if (loud) toast(sent.length ? 'Saved to GitHub. It will show on every phone.' : plans.length ? 'The plan is saved for every phone.' : short.tests.length ? 'The test is saved for every phone.' : 'Deleted on every phone.');
    } catch (e) {
      seError = ghErrorText(e);
      seFailedAt = Date.now();
      if (loud) toast('Saved on this phone. ' + seError);
    } finally {
      ghBusy = false;
      seBusy = false;
      if (pid === playerId) sessionSyncNote();
    }
    if (pid === playerId && !seError) { syncGoals(); syncRounds(false); if (sessionOutbox().length || local.plans.length || local.tests.length || local.testsGone.length) syncSessions(false); }
    syncOthers();
  }
  // Where an open session is saved, under its heading: nothing to say for one in the file.
  function sessionSyncHtml(s) {
    if (!s || s._source === 'file') return '';
    if (!ghReady()) return 'Saved on this phone only. <button type="button" class="link-btn" data-action="open-gh">Save for every phone</button>';
    if (!local.outbox[s.id]) return `<button type="button" class="btn small" data-action="session-share">Save for every phone</button>`;
    if (seBusy) return 'Saving to GitHub…';
    return `<span class="warn">Not on other phones yet.${seError ? ' ' + esc(seError) : ''}</span> <button type="button" class="link-btn" data-action="session-sync">Try again</button>`;
  }
  function sessionSyncNote() {
    const el = $('#seSync');
    if (el && ui.tab === 'sessions' && ui.sessionId) el.innerHTML = sessionSyncHtml(getSession(ui.sessionId));
    const pl = $('#plSync');
    if (pl && ui.trip.done) pl.innerHTML = plSyncHtml(ui.trip.done);
    const sg = $('#sgSync');
    if (sg) sg.innerHTML = sgSyncHtml();
  }
  // Where the rounds are saved: for the tab (r = null), or for one round's summary.
  function bkSyncHtml(s, r) {
    if (!ghReady()) return `Rounds are saved on this phone only. <button type="button" class="link-btn" data-action="open-gh">Save them for every phone</button>`;
    if (r && !r.done) return 'This round goes up for every phone when you finish it.';
    const box = bkOutbox(s), waiting = r ? !!s.pending[r.id] : box.puts.length + box.dels.length > 0, mine = rkOf(playerId);
    if (mine.busy && waiting) return 'Saving to GitHub…';
    if (waiting) return `<span class="warn">Not on other phones yet.${mine.error ? ' ' + esc(mine.error) : ''}</span> <button type="button" class="link-btn" data-action="bk-sync">Try again</button>`;
    // the others' cards this phone kept, when they haven't gone up yet
    const others = r ? '' : bkCardsSyncHtml(players.filter((p) => p.id !== playerId).map((p) => p.id));
    return others || `<span class="ok">✓ Saved for every phone.</span>${r ? '' : ' Each round goes up when you finish it.'}`;
  }
  // The same for these players' cards kept here: '' when none of them is waiting.
  function bkCardsSyncHtml(ids) {
    const left = ids.filter(bkWaiting), bad = left.find((id) => rkOf(id).error);
    if (!left.length) return '';
    if (left.some((id) => rkOf(id).busy)) return 'Saving to GitHub…';
    return `<span class="warn">${esc(andList(left.map((id) => tgName(id) + '’s')))} ${left.length > 1 ? 'cards aren’t' : 'card isn’t'} on other phones yet.${bad ? ' ' + esc(rkOf(bad).error) : ''}</span> <button type="button" class="link-btn" data-action="bk-sync">Try again</button>`;
  }
  function bkSyncNote() {
    const el = $('#bkSync');
    if (!el || ui.tab !== 'rounds') return;
    if (ui.book.fam && !ui.book.open) { el.innerHTML = bkFamSyncHtml(ui.book.fam); return; }
    const s = bkState(), r = ui.book.open ? bkRound(s, ui.book.open) : null;
    el.innerHTML = bkSyncHtml(s, r) + (r ? '' : ' <button type="button" class="link-btn" data-action="bk-export">Save a copy</button>');
  }

  // Status line under the goals: where the latest change is saved.
  function goalSyncNote() {
    if (ghBusy && pendingGoals()) return '<p class="gb-sync">Saving to GitHub…</p>';
    if (!pendingGoals()) return ghReady() && (data.goals || []).length ? '<p class="gb-sync ok">✓ Saved for every phone</p>' : '';
    if (!ghReady()) return '<p class="gb-sync">Saved on this phone only. <button class="link-btn" data-action="open-gh">Save for every phone</button></p>';
    return `<p class="gb-sync warn">Not on other phones yet. ${esc(ghError)} <button class="link-btn" data-action="gh-retry">Try again</button></p>`;
  }

  function loadKind() { return (bundleError && bundleError.kind) || 'offline'; }
  function whyNot() {
    const k = loadKind();
    return k === 'offline' ? 'No signal' : k === 'http' ? `The site answered ${bundleError.status || 'with an error'}` : 'The newest copy didn’t download properly';
  }
  function bannerHtml() {
    if (bundleStatus !== 'offline' && bundleStatus !== 'missing') return '';
    const who = esc(playerName()), file = esc(playerInfo().file), k = loadKind();
    const again = ' <button type="button" class="link-btn" data-action="reload-data">Try again</button>';
    if (bundleStatus === 'offline') {
      return k === 'offline' ? `No signal: showing ${who}’s shots as this phone saved them last time.`
        : `${whyNot()}, so this is the copy of ${who}’s shots this phone saved last time.${again}`;
    }
    if (data.sessions.length) return `${whyNot()}: only the sessions added on this phone are shown.${again}`;
    if (window.location.protocol === 'file:') return `Couldn’t load ${file}. If you opened index.html straight from your computer, serve the folder instead (for example python3 -m http.server), or use Sessions → Data &amp; backup → Import JSON.`;
    return k === 'offline' ? `No signal: ${who}’s shots aren’t on this phone yet.${again}`
      : k === 'http' ? `Couldn’t load ${who}’s shots: the site answered ${bundleError.status || 'with an error'}.${again}`
        : `${who}’s shots didn’t download properly.${again}`;
  }
  function renderBanner() {
    const el = $('#banner');
    const msg = bannerHtml();
    el.innerHTML = msg ? `<span>${msg}</span>` : ''; // one line of text, its button inline
    el.hidden = !msg;
  }
  // The file's state for Data & backup: "Loaded data/dad_golf_data.json", or why not.
  function fileStatusWords() {
    if (bundleStatus === 'fresh') return 'Loaded';
    if (bundleStatus === 'loading') return 'Loading';
    if (bundleStatus === 'offline') return whyNot() + '. Showing this phone’s last copy of';
    return loadKind() === 'offline' ? 'No signal, so this phone doesn’t have' : 'Couldn’t load';
  }
  // Its colours are the design's tokens (the .ea-* rules in index.html).
  const EMPTY_ART = `<svg class="empty-art" viewBox="0 0 200 130" aria-hidden="true">
    <circle class="ea-sky" cx="100" cy="64" r="62"/>
    <path class="ea-ground" d="M14 108c28-15 58-21 88-21s58 6 84 21v6H14z"/>
    <ellipse class="ea-green" cx="134" cy="98" rx="32" ry="7.5"/>
    <path class="ea-pole" d="M136 34v62" stroke-width="4" stroke-linecap="round"/>
    <path class="ea-flag" d="M138.5 34l25 9.5-25 9.5z"/>
    <path class="ea-path" d="M34 104C44 40 92 24 115 88" stroke-width="4.5" stroke-linecap="round" stroke-dasharray=".01 12"/>
    <ellipse class="ea-hole" cx="136" cy="97.5" rx="5.5" ry="2"/>
    <circle class="ea-ball" cx="118" cy="94" r="6.5" stroke-width="2.5"/>
  </svg>`;
  function skeleton() {
    return `<div class="skel" role="status"><span class="sr">Loading</span>
      <div class="card"><span class="sk sk-title"></span><div class="sk-tiles"><span class="sk sk-tile"></span><span class="sk sk-tile"></span><span class="sk sk-tile"></span><span class="sk sk-tile"></span></div><span class="sk sk-line"></span><span class="sk sk-line short"></span></div>
      <div class="card"><span class="sk sk-title"></span><span class="sk sk-line"></span><span class="sk sk-line"></span><span class="sk sk-line short"></span></div></div>`;
  }
  // Photos and videos go to Matthew, who adds them with Claude; on his own page, straight to
  // Claude. (His page is the player id matthew: the others' relationship reads "Matthew's
  // father" and "Matthew's brother", which a word match on Matthew would catch.)
  function isMatthew() { return playerId === 'matthew'; }
  function sendTo(what) { return isMatthew() ? `send the ${what} to Claude` : `text the ${what} to Matthew`; }
  function emptyState(onSessionsTab) {
    if (bundleStatus === 'loading' && !data.sessions.length) return skeleton();
    if (bundleStatus === 'missing' && window.location.protocol !== 'file:') {
      return `<div class="card empty-card">${EMPTY_ART}<h3>Not on this phone yet</h3>
        <p>${loadKind() === 'offline' ? `${esc(playerName())}’s shots load the first time the page opens with signal.` : `${esc(playerName())}’s shots didn’t load. Try again in a minute.`}</p>
        <p><button type="button" class="btn small ghost" data-action="reload-data">Try again</button></p></div>`;
    }
    return `<div class="card empty-card">${EMPTY_ART}<h3>No sessions yet</h3>
      <p>${!PHOTO ? `After a range session, ${sendTo('screen photos')}.` : onSessionsTab ? `After a range session, tap “Add shots from photos” above, or ${sendTo('photos')}.` : `After a range session, add your photos of the screen on the Sessions tab, or ${sendTo('photos')}.`}</p>
      <p class="hint">${onSessionsTab ? 'You can also tap “+ New session” and type the shots in.' : 'You can type shots in there too.'}</p></div>`;
  }

  // ----- Stats -----
  function scopeInfo() {
    const withShots = data.sessions.filter((s) => shotCount(s));
    let id = ui.scope;
    if (id !== 'all' && !getSession(id)) id = null;
    if (id === 'all' && !withShots.length) id = null;
    // By default the latest session with enough shots to say something (5 or more), or else
    // the latest with any.
    const enough = withShots.filter((s) => shotCount(s) >= 5);
    if (!id) id = enough.length ? enough[enough.length - 1].id : withShots.length ? withShots[withShots.length - 1].id : (data.sessions.length ? data.sessions[data.sessions.length - 1].id : null);
    ui.scope = id;
    // the pooled choice: his latest sessions, about his last 250 shots, so old ones don't hold the numbers back
    if (id === 'all') { const recent = C.recentSessions(withShots); return { id, sessions: recent, all: withShots, cut: recent.length < withShots.length }; }
    const s = getSession(id);
    return { id, sessions: s ? [s] : [], session: s };
  }
  function scopeOptions(cur) {
    const opts = data.sessions.slice().reverse().map((s) => {
      const n = shotCount(s);
      return `<option value="${esc(s.id)}"${s.id === cur ? ' selected' : ''}>${esc(sessName(s))} (${n ? plural(n, 'shot') : 'ranges only'})</option>`;
    });
    const recent = C.recentSessions(data.sessions), total = recent.reduce((a, s) => a + shotCount(s), 0);
    const cut = recent.length < data.sessions.filter((s) => shotCount(s)).length;
    if (total) opts.push(`<option value="all"${cur === 'all' ? ' selected' : ''}>${cut ? `Recent sessions (${plural(total, 'shot')}, since ${esc(C.fmtDate(recent[0].date, { short: true }))})` : `All sessions (${plural(total, 'shot')})`}</option>`);
    return opts.join('');
  }
  function cellHtml(m, s) {
    if (!s) return '<td class="muted">—</td>';
    if (s.allMis) return `<td><span class="v">—</span><span class="n">all ${s.total} were mis-hits</span></td>`;
    const avg = C.isNum(s.avg) ? C.fmtAvg(m, s.avg) : '—';
    const part = s.n && s.n < s.of ? `<span class="n">${s.n} of ${s.of}</span>` : '';
    return `<td><span class="v">${esc(avg)}</span><span class="r">${esc(C.fmtRange(s.min, s.max, m.dir))}</span>${part}</td>`;
  }
  function matrixTable(entries, clubs) {
    if (!clubs.length) return '<p class="empty">No club data in this session.</p>';
    const head = `<thead><tr><th scope="col">Club</th>${clubs.map((c) => `<th scope="col" title="${esc(C.clubName(c, data.clubs))}">${esc(c)}</th>`).join('')}</tr></thead>`;
    const shotsRow = `<tr><th scope="row">Shots</th>${clubs.map((c) => {
      const e = entries[c];
      if (!e.shots.length) return '<td><span class="v">—</span><span class="n">ranges only</span></td>';
      return `<td><span class="v">${e.shots.length}</span>${e.mis.length ? `<span class="n">${plural(e.mis.length, 'mis-hit')}</span>` : ''}${e.outliers.length ? `<span class="n">${plural(e.outliers.length, 'outlier')}</span>` : ''}</td>`;
    }).join('')}</tr>`;
    const rows = [shotsRow], missing = [];
    C.METRICS.forEach((m) => {
      const stats = clubs.map((c) => C.metricStat(entries[c], m.key));
      if (stats.every((s) => !s)) { missing.push(m.label.toLowerCase()); return; }
      rows.push(`<tr><th scope="row">${esc(m.label)}${m.unit ? `<span class="u">${esc(unitLabel(m))}</span>` : ''}</th>${stats.map((s) => cellHtml(m, s)).join('')}</tr>`);
    });
    const anyMis = clubs.some((c) => entries[c].mis.length), anyOut = clubs.some((c) => entries[c].outliers.length);
    const leftOutText = [anyMis ? 'likely mis-hits (the hollow dots on the charts)' : '', anyOut ? 'outliers (the ringed dots)' : ''].filter(Boolean).join(' and ');
    const swipe = clubs.length > 2 ? `<p class="swipe-hint">Swipe the table sideways to see all ${clubs.length} clubs →</p>` : '';
    return `${swipe}<div class="table-wrap"><table class="matrix">${head}<tbody>${rows.join('')}</tbody></table></div>
      <p class="hint">Each cell shows the average, then lowest–highest. ${leftOutText ? `Averages and ranges leave out ${leftOutText}. ` : ''}“3 of 9” means only some ${anyMis || anyOut ? 'solid ' : ''}shots had that number. Curve and offline are in feet; L = left, R = right.${missing.length ? ' Not measured: ' + esc(missing.join(', ')) + '.' : ''}</p>`;
  }
  // ----- One club at a time: goals, "needs work" and plain-language numbers -----
  const PLAIN = {
    solid_pct: ['Solid contact', 'Shots that weren’t likely mis-hits'],
    carry_yds: ['Carry', 'How far it flies in the air'],
    total_yds: ['Total', 'Carry plus roll'],
    ball_speed_mph: ['Ball speed', 'How fast the ball leaves the club'],
    launch_deg: ['Launch', 'How steeply it starts climbing'],
    apex_ft: ['Peak height', 'Highest point of the flight'],
    landing_deg: ['Landing angle', 'How steeply it comes down'],
    hang_time_s: ['Hang time', 'Seconds in the air'],
    curve_ft: ['Curve', 'How much it bends in the air'],
    offline_ft: ['Offline', 'Where it finishes, left or right of the target'],
    club_speed_mph: ['Club speed', 'How fast the club head is moving'],
    smash_factor: ['Smash factor', 'Ball speed ÷ club speed; higher means better contact'],
    spin_rpm: ['Spin', 'Backspin, in revolutions per minute']
  };
  // The first of the drills for a focus (C.focusDrills) that this player has.
  function focusDrillKey(focus, club) { return C.focusDrills(focus, club).find((k) => drillFor(k)) || null; }
  const NW_PILL = '<span class="nw-pill">Needs work</span>';
  // Every club in the bag plus any he has hit: model, loft and launch target.
  function clubsCard(clubsHit) {
    const bag = (data.equipment && data.equipment.bag) || {};
    const list = C.sortClubs(Array.from(new Set(Object.keys(bag).concat(clubsHit))));
    if (!list.length) return '';
    const rows = list.map((c) => {
      const spec = C.clubSpec(c, data.equipment), loft = C.clubLoft(c, data.equipment), win = C.launchWindow(c, data.equipment);
      const what = [spec && spec.model, loft != null ? `${C.fmtRaw(loft)}°` : spec ? 'loft not listed' : 'not listed yet'].filter(Boolean).join(' · ');
      return `<li>${clubBadge(c, true, true)}<span class="aim-k">${esc(C.clubName(c, data.clubs))}<small>${esc(what)}</small></span><span class="aim-v">${win ? `${win[0]}–${win[1]}°` : '—'}<small>${loft != null ? 'from its loft' : 'general target'}</small></span></li>`;
    }).join('');
    return `<div class="card"><div class="card-head"><span class="head-ico">${icon('launch')}</span><h3 class="card-title">Your clubs and launch targets</h3></div>
      <p class="note">${list.some((c) => C.clubLoft(c, data.equipment) != null) ? 'The launch a solid strike should have with each club, worked out from its loft.' : 'The launch a solid strike should have with each club. These are general targets for now: once your clubs’ lofts are listed, each is worked out from its loft.'}</p>
      <ul class="aim-list">${rows}</ul>
      ${data.equipment && data.equipment.note ? `<p class="hint">${esc(data.equipment.note)}</p>` : ''}</div>`;
  }
  function yds(n) { return n === '1' ? n + ' yd' : n + ' yds'; }
  function goalRow(g) {
    let target, now;
    if (g.id === 'carry') { target = `${g.lo}–\u2060${g.hi} yds`; now = `${g.n} of ${plural(g.of, 'shot')} landed in it (goal: 7 of 10)`; }
    else if (g.id === 'line') { target = 'Within 10 yds of your target'; now = `${g.n} of ${plural(g.of, 'shot')} (goal: 8 of 10)`; }
    else if (g.id === 'launch') { target = `${g.lo}–\u2060${g.hi}°`; now = `${C.fmtNum(g.avg, 1)}° average${g.status === 'high' ? `, ${C.fmtNum(g.avg - g.hi, 1)}° above the window` : g.status === 'low' ? `, ${C.fmtNum(g.lo - g.avg, 1)}° below the window` : ''}`; }
    else { target = '9 of 10 swings'; now = `${g.n} of ${g.of} solid`; }
    const note = g.id === 'carry' ? `<span class="g-note">The same distance every time: within ${Math.round((g.hi - g.lo) / 2)} yds of your typical ${g.typical}.${C.isNum(g.pureCarry) ? ` A pure strike carries about ${g.pureCarry}.` : ''}</span>` : '';
    // The state sits in the top corner and the words wrap round it, so a narrow phone keeps the width.
    return `<li class="goal${g.met ? ' met' : ''}"><div class="g-main"><span class="g-state">${g.few ? 'Too few shots to judge' : g.met ? '✓ On target' : 'Keep working'}</span><span class="g-label">${esc(g.label)}</span><span class="g-target">${esc(target)}</span>${note}</div>
      <p class="g-now">${esc(now)}</p></li>`;
  }
  function statRow(label, desc, value, sub, flagged) {
    return `<div class="stat-row${flagged ? ' work' : ''}"><dt><span class="sl">${esc(label)}</span><span class="sd">${esc(desc)}</span>${flagged ? NW_PILL : ''}</dt>
      <dd><span class="sv">${esc(value)}</span>${sub ? `<span class="sv-sub">${esc(sub)}</span>` : ''}</dd></div>`;
  }
  // Where a club's miss comes from (js/shape.js), after its "needs work" line: " It starts 4 yds left
  // and curves 11 yds more to the left." Only when every shot behind that line has the numbers for it.
  function missWhy(e, club, spread) {
    const p = SHAPE ? SHAPE.ofClub(club, e.solid) : null, t = p && p.n === C.summarize(e.solid, 'offline_ft').n ? SHAPE.why(p, spread) : '';
    return t ? ' ' + t : '';
  }
  function clubCard(entries, club, scopeAll, sess) {
    const e = entries[club], other = otherClubs(sess, club), eq = other ? null : data.equipment;
    const flags = C.needsWork(e);
    const flagKeys = new Set(flags.map((f) => f.key));
    // His usual numbers with the club (Practice's: the last 3 sessions), to measure this session
    // against, rather than working out a second set from it.
    const U = other || !statsCtx || !statsCtx.usual ? null : statsCtx.usual[club];
    const uRef = U ? C.strikeReference(U.pooled, club, eq) : null;
    const G = C.clubGoals(e, club, eq, U ? { typical: U.typical, ref: uRef } : undefined);
    const nMis = e.mis.length, nOut = e.outliers.length;
    const clockOnly = e.easy && e.easy.length && e.easy.every((x) => C.SWING_LENGTHS.indexOf(x.swing) >= 0);
    const shotsLine = !e.shots.length && e.easy && e.easy.length
      ? `${clockOnly ? plural(e.easy.length, 'wedge swing') : plural(e.easy.length, 'warm-up or half swing', 'warm-up or half swings')} and no full swings, so there are no numbers for it in this session${e.easy.some((x) => x.swing) ? '; the wedge swings are in Practice’s wedge matrix' : ''}.`
      : !e.shots.length ? 'Ranges only; individual shots weren’t recorded.'
      : (nMis ? `${plural(e.shots.length, 'shot')}: ${C.solidCount(e)} solid, ${plural(nMis, 'likely mis-hit')}` : `${plural(e.shots.length, 'shot')}, all solid`)
        + (nMis && nOut ? ` (the mis-hit${nMis > 1 ? 's' : ''} and ${plural(nOut, 'outlier')} are left out of the numbers)`
          : nMis ? ' (left out of the numbers)'
            : nOut ? `; ${plural(nOut, 'outlier')}, far off the usual carry, ${nOut > 1 ? 'are' : 'is'} left out of the numbers` : '')
        + (e.easy && e.easy.length ? `, plus ${plural(e.easy.length, 'warm-up or half swing', 'warm-up or half swings')} that ${e.easy.length > 1 ? 'aren’t' : 'isn’t'} counted` : '');
    const rows = [];
    if (e.shots.length && C.solidPct(e) != null) {
      rows.push(statRow(PLAIN.solid_pct[0], PLAIN.solid_pct[1], C.roundHalfEven(C.solidPct(e), 0) + '%',
        `${C.solidCount(e)} of ${plural(C.judged(e), 'shot')}`, flagKeys.has('solid_pct')));
    }
    C.METRICS.forEach((m) => {
      const s = C.metricStat(e, m.key);
      if (!s) return;
      const [label, desc] = PLAIN[m.key] || [m.label, ''];
      let value, sub;
      if (s.allMis) { value = '—'; sub = `all ${s.total} were mis-hits`; }
      else {
        value = C.isNum(s.avg) ? withUnit(m, s.avg) : '—';
        const unit = m.dir ? ' ft' : m.unit === '°' ? '°' : m.unit ? ' ' + m.unit : '';
        const range = C.isNum(s.min) && C.isNum(s.max) ? (s.summaryOnly ? 'recorded range ' : 'range ') + C.fmtRange(s.min, s.max, m.dir) + unit : '';
        const asYds = m.key === 'offline_ft' && C.isNum(s.avg) && Math.abs(s.avg) >= 1.5 ? `about ${yds(C.fmtNum(Math.abs(s.avg) / 3, 0))} ${s.avg < 0 ? 'left' : 'right'}` : '';
        const part = s.n && s.n < s.of ? `${s.n} of ${s.of} shots` : '';
        sub = [asYds, range, part].filter(Boolean).join(' · ');
      }
      rows.push(statRow(label, desc, value, sub, flagKeys.has(m.key)));
    });
    let tiles = '';
    if (e.shots.length) {
      const car = C.metricStat(e, 'carry_yds'), off = C.metricStat(e, 'offline_ft'), ref = G && G.ref, sp = C.solidPct(e);
      const t = [];
      if (car && C.isNum(car.avg)) t.push(kpi({ label: 'Average carry', value: C.fmtNum(car.avg, 1), unit: 'yds', sub: `range ${C.fmtRange(car.min, car.max)}\u00a0yds`, flag: flagKeys.has('carry_yds') }));
      const today = C.median(e.solid.map((x) => x.carry_yds).filter(C.isNum));
      if (C.isNum(today)) {
        t.push(kpi({ label: 'Typical carry', value: String(C.roundHalfEven(today, 0)), unit: 'yds',
          sub: U && C.isNum(U.typical) ? `${scopeAll ? 'all sessions' : 'today'}, usually ${U.typical} (${poolWords(U)})` : scopeAll ? 'all sessions' : 'this session' }));
      } else if (ref) t.push(kpi({ label: 'Pure strike', value: String(ref.carry), unit: 'yds', sub: `from your best ${plural(ref.n, 'shot')}` }));
      if (sp != null) t.push(kpi({ label: 'Solid contact', value: C.roundHalfEven(sp, 0) + '%', meter: sp, sub: `${C.solidCount(e)} of ${C.judged(e)}`, flag: flagKeys.has('solid_pct') }));
      if (off && C.isNum(off.avg)) {
        const d = dirSplit(off.avg / 3, 'yds', 1);
        t.push(kpi({ label: 'Average miss', value: d.value, unit: d.unit, sub: `${dirU(off.avg, 'ft', 1)} on the screen`, flag: flagKeys.has('offline_ft') }));
      }
      tiles = `<div class="kpis four">${t.join('')}</div>`;
    }
    const dk = G ? focusDrillKey(G.focus, club) : null, dd = dk ? drillFor(dk) : null;
    const goals = G ? `<div class="goals">
        <h4 class="goals-title"><span class="head-ico">${icon('target')}</span>Goals for your ${esc(club)}</h4>
        <div class="focus-line"><span class="fl-label">Focus</span><span class="fl-text">${esc(G.focus.text)}</span>
          ${dd ? `<button class="btn ghost small" data-action="goto-tip" data-goto="${esc(dk.split(':')[0])}" data-drill="${esc(dk)}">Drill: ${esc(fillText(dd.name))} →</button>` : ''}</div>
        <ul class="goal-list">${G.goals.map(goalRow).join('')}</ul>
        <p class="hint">${U ? `The distance zone is around your usual typical carry and pure strike (${esc(poolWords(U))}, as on Practice); the rest of the goals come from ${scopeAll ? 'all of your sessions' : 'your shots in this session'}.` : `Goals come from ${scopeAll ? 'all of your sessions' : 'your shots in this session'}.`} They move as you improve. Launch windows are ballpark targets for a modest swing speed.</p>
      </div>` : '';
    return `<div class="club-card">
      ${clubHead(club, other, 'h3')}
      <p class="cc-shots">${esc(shotsLine)}${scopeAll && lastHitText(club) ? ` ${esc(lastHitText(club))}.` : ''}</p>
      ${tiles}
      ${flags.length ? `<div class="work-box">${NW_PILL}<ul>${flags.map((f) => `<li>${esc(cap(f.text))}.${f.kind === 'direction' ? esc(missWhy(e, club, f.key === 'offline_spread')) : ''}</li>`).join('')}</ul></div>` : ''}
      ${goals}
      ${rows.length ? `<h4 class="cc-sub">The numbers</h4>
      <dl class="stat-list">${rows.join('')}</dl>
      <p class="hint">${clubNumbersNote(e, sess, nOut)} Curve and offline are in feet; L = left, R = right.</p>` : ''}
    </div>`;
  }
  // What the club card's numbers are: from its shots (mis-hits left out), or the session's recorded
  // ranges or averages (which include any mis-hits, unless the session's summary note says otherwise).
  function clubNumbersNote(e, sess, nOut) {
    const fromSum = C.METRICS.map((m) => ({ m, st: C.metricStat(e, m.key) })).filter((x) => x.st && x.st.summaryOnly);
    const avgOnly = fromSum.length && fromSum.every((x) => !C.isNum(x.st.min) && !C.isNum(x.st.max)), what = avgOnly ? 'averages' : 'ranges';
    const note = sess ? summaryNote(sess) : '';
    const sumText = !fromSum.length ? '' : (e.shots.length ? `${cap(joinAnd(fromSum.map((x) => x.m.label.toLowerCase())))} ${fromSum.length > 1 ? 'are' : 'is'} the session’s recorded ${what}` : `These are the session’s recorded ${what}`) +
      (note ? `. ${note}` : `, which include any mis-hits.`);
    const shotText = e.shots.length ? `Averages and ranges${fromSum.length ? ' from the shots' : ''} leave out likely mis-hits${nOut ? ' and outliers (shots far off the usual carry, which still count as solid contact)' : ''}.` : '';
    return [shotText, sumText].filter(Boolean).join(' ');
  }
  // "last hit Nov 1" (or "Aug 2026" for a rough date), for a club in "All sessions".
  function lastHitText(club) {
    const x = statsCtx && statsCtx.lastHit && statsCtx.lastHit[club];
    if (!x) return '';
    const m = /^(\d{4})-(\d{2})/.exec(x.date || '');
    return 'Last hit ' + (dateApprox(x) && m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : C.fmtDate(x.date, { short: true }));
  }
  function workBox(work) {
    if (!work) return '';
    return `<div class="work-box">${NW_PILL}<div class="work-list">${work.clubs.map((w) =>
      `<button class="work-row" data-action="focus-club" data-club="${esc(w.club)}"><span class="wr-club">${esc(w.club)}</span><span class="wr-text">${esc(w.flags.map((f) => cap(f.text)).join('. '))}.${lastHitText(w.club) ? `<span class="wr-when">${esc(lastHitText(w.club))}</span>` : ''}</span>${icon('chevron', 'chev')}</button>`).join('')}</div>
      <p class="wr-hint">Tap a club to see its goals.</p></div>`;
  }

  // The session before this one that has shots, for "vs last time" changes. Each is
  // judged club by club over the clubs hit both times (GolfCore.rateChange), so a day of
  // mostly hybrids isn't set against a day of mostly wedges, and only a change bigger than
  // the luck of a few shots gets an arrow.
  // It must have 5 or more full swings with a club this one has, as the default session pick wants 5
  // shots (one 9 iron recalled from memory isn't a session to measure against).
  function prevShotSession(s) {
    if (!s) return null;
    const list = data.sessions.slice().sort(C.compareSessions), i = list.findIndex((x) => x.id === s.id);
    const count = (x) => { const o = {}; C.fullSwings(C.sessionShots(x)).forEach((y) => { o[y.club] = (o[y.club] || 0) + 1; }); return o; };
    const mine = count(s);
    for (let j = i - 1; j >= 0; j--) {
      const c = count(list[j]);
      if (Object.keys(c).some((k) => mine[k] && c[k] >= 5)) return { session: list[j] };
    }
    return null;
  }
  // Each shot of a session as { club, ok } for a rate: solid contact, or on line (solid shots).
  function rateShots(s, kind) {
    const mis = C.sessionMishits([s]);
    return C.fullSwings(C.sessionShots(s)).map((x) => ({ club: x.club, ok: kind === 'solid' ? (C.judgeable(x) ? !mis.has(x) : null)
      : mis.has(x) || !C.isNum(x.offline_ft) ? null : Math.abs(x.offline_ft) <= C.GOALS.lineFt }));
  }
  function rateDelta(prev, cur, kind) {
    const rc = C.rateChange(rateShots(prev.session, kind), rateShots(cur, kind)), ps = prev.session;
    // Another session the same day is "your earlier session that day"; a day with several gets its device and clubs.
    // A date that's only roughly known (M2's August sessions) is named by its month, never "that day".
    const sameDay = data.sessions.filter((x) => x.date === ps.date).length > 1, rough = dateApprox(ps) || dateApprox(cur);
    const month = (x) => { const m = /^(\d{4})-(\d{2})/.exec(x.date || ''); return m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : ''; };
    const when = rough && ps.date === cur.date ? `your ${C.shortDevice(ps.device)} session before this one (${month(ps)})`
      : ps.date === cur.date ? 'your earlier session that day'
        : (dateApprox(ps) ? month(ps) : C.fmtDate(ps.date, { short: true })) + (sameDay ? ` (${[C.shortDevice(ps.device), sessTag(ps)].filter(Boolean).join(' ')})` : '');
    if (!rc) return null;
    const same = rc.clubs.length < new Set(C.sessionShots(cur).map((x) => x.club)).size ? ', same clubs' : '';
    if (!rc.sig) return { cls: 'same', text: `About the same as ${when}${same}` };
    const d = Math.round(Math.abs(rc.d));
    return { cls: rc.d > 0 ? 'up' : 'down', dir: rc.d > 0 ? 'up' : 'down', text: `${d} ${d === 1 ? 'point' : 'points'} vs ${when}${same}` };
  }
  // The session's coaching notes, when it has any, and its data caveats behind a small link.
  function sessionNotesHtml(s) {
    const notes = C.asList(s.coaching_notes), dn = dataNotes(s), dq = data.dataQuality || [];
    return `${notes.length ? `<h4 class="sum-h">Coaching notes</h4><ul class="hl">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
        <div class="row-actions"><button class="btn small ghost" data-action="goto-notes" data-id="${esc(s.id)}">Edit notes</button></div>` : ''}
      ${dn.length || dq.length ? `<details class="more data-notes"><summary>Data notes (${dn.length + dq.length})</summary>${listHtml(dn)}${dataQualityHtml()}</details>` : ''}`;
  }
  // The records a session set, against every session before it (GolfGoals.newBests): in its summary,
  // and on its own page, which is what shows right after its photos are added.
  const PB_SHOWN = 6;
  function newBestsHtml(s) {
    const list = GG && s ? GG.newBests(data.sessions, s.id) : [];
    const more = list.length - PB_SHOWN;
    return list.length ? `<h4 class="sum-h">New personal bests</h4><ul class="pb">${list.slice(0, PB_SHOWN).map((b) => { const w = GG.bestWords(b, plClub); return `<li>${icon('trend')}<span><strong>${esc(w.head)}:</strong> ${esc(w.text)}<small>${keepDates(w.was)}</small></span></li>`; }).join('')}</ul>${more > 0 ? `<p class="hint">And ${more} more: Progress has all your personal bests.</p>` : ''}` : '';
  }
  // The session at a glance: big numbers, any new records, then what needs work, then the highlights.
  function sessionSummary(sc, hl, work) {
    const isAll = sc.id === 'all', shots = [], mis = new Set(), odd = new Set(), balls = [];
    sc.sessions.forEach((s) => {
      C.sessionShots(s).forEach((x) => balls.push(x));
      C.fullSwings(C.sessionShots(s)).forEach((x) => shots.push(x));
      C.sessionMishits([s]).forEach((x) => mis.add(x));
      C.sessionOutliers([s]).forEach((x) => odd.add(x));
    });
    // Solid contact and on line count outliers; the longest carry leaves them out.
    const solid = shots.filter((x) => !mis.has(x));
    const tiles = [], skip = new Set(['work']);
    if (shots.length) {
      const prev = isAll ? null : prevShotSession(sc.session);
      const clubs = new Set(balls.map((x) => x.club));
      tiles.push(kpi({ label: 'Shots', value: String(balls.length), sub: plural(clubs.size, 'club') + (isAll ? ` · ${plural(sc.sessions.length, 'session')}` : '') }));
      // solid contact from the shots it can judge (a carry or a launch)
      const judged = shots.filter(C.judgeable), sj = judged.filter((x) => !mis.has(x)).length, sp = judged.length ? sj / judged.length * 100 : null;
      if (sp != null) tiles.push(kpi({ label: 'Solid contact', value: C.roundHalfEven(sp, 0) + '%', meter: sp, sub: `${sj} of ${judged.length}${balls.length > judged.length ? ' full swings' : ''}`, delta: prev ? rateDelta(prev, sc.session, 'solid') : null }));
      const off = solid.filter((x) => C.isNum(x.offline_ft));
      if (off.length) {
        const on = off.filter((x) => Math.abs(x.offline_ft) <= C.GOALS.lineFt).length, lp = on / off.length * 100;
        tiles.push(kpi({ label: 'On line', value: C.roundHalfEven(lp, 0) + '%', meter: lp, sub: `${on} of ${off.length} within 10 yds`, delta: prev ? rateDelta(prev, sc.session, 'line') : null }));
      }
      const carried = solid.filter((x) => C.isNum(x.carry_yds) && !odd.has(x));
      if (carried.length) {
        const best = carried.reduce((a, b) => (b.carry_yds > a.carry_yds ? b : a));
        tiles.push(kpi({ label: 'Longest carry', value: C.fmtRaw(best.carry_yds), unit: 'yds', sub: C.clubName(best.club, data.clubs) }));
      }
      skip.add('count'); skip.add('solid');
    }
    const items = hl.filter((h) => !skip.has(h.id));
    const sub = isAll ? `${plural(sc.sessions.length, 'session')} with shots` : sc.session ? `${sessionDate(sc.session)} · ${deviceLine(sc.session)}` : '';
    return `<div class="card summary">
      <div class="sum-hero"><div class="card-head"><span class="head-ico">${icon(isAll ? 'stack' : 'calendar')}</span><div><h3 class="card-title">${isAll ? 'All sessions' : 'Session summary'}</h3>${sub ? `<p class="sum-sub">${esc(sub)}</p>` : ''}</div></div>
      ${tiles.length ? `<div class="kpis four">${tiles.join('')}</div>` : ''}</div>
      ${isAll ? '' : newBestsHtml(sc.session)}
      ${workBox(work)}
      ${items.length ? `<h4 class="sum-h">Highlights</h4><ul class="hl">${items.map((h) => `<li>${esc(h.text)}</li>`).join('')}</ul>` : ''}
      ${isAll || !sc.session ? '' : sessionNotesHtml(sc.session)}
    </div>`;
  }

  // ----- Shot replay: each shot's flight drawn from its numbers, on a course -----
  // The pin sits at his typical finish with that club (C.pinFor). Pick the camera: after the ball, as
  // television follows one (in 3D, the default there), from the tee box (the golfer's view), from the
  // side (the whole arc), or above the green (where it landed and how close it finished). Switching
  // mid-shot cuts to the new camera without restarting. "Play all" runs the shots in order and keeps
  // the earlier tracers of the same club, like a range session's pattern. "Best 10"
  // shows each club's best shots flying together (C.bestShots), a picture of his ideal
  // flight, with their average numbers.
  // In 3D the hole is SC.madeHole's, drawn by js/scene.js like the Game tab's (s3…, further down); a
  // phone that can't has js/flight.js's drawing.
  const FL = window.GolfFlight;
  const RP_NEXT = 1.2, RP_SPEEDS = [1, 2, 4];
  const RP_VIEWS = [['follow', 'Follow'], ['tee', 'Tee box'], ['side', 'Side'], ['green', 'Green']];   // (Follow in 3D only)
  const RP_VIEW_WORDS = { follow: 'following the ball', tee: 'from the tee box', side: 'from the side', green: 'above the green' };
  let rp = null;
  function rpView(d3) { return ui.rp.view === 'follow' && !(d3 == null ? rp && rp.d3 : d3) ? 'tee' : ui.rp.view; }
  function rpItems(sessions) {
    const out = [];
    sessions.slice().sort(C.compareSessions).forEach((s) => {
      const mis = C.sessionMishits([s]), odd = C.sessionOutliers([s]), easy = C.sessionPractice([s]);
      C.sessionShots(s).forEach((x) => {
        if (x.club && C.isNum(x.carry_yds) && x.carry_yds > 0) out.push({ shot: x, session: s, kind: easy.has(x) ? easy.get(x) : mis.has(x) ? 'mis' : odd.has(x) ? 'out' : '' });
      });
    });
    return out;
  }
  function replayCard(items, scopeId) {
    if (!FL || !items.length) return '';
    // A different session (or all of them) starts again from its first shot.
    if (ui.rp.scope !== scopeId) Object.assign(ui.rp, { scope: scopeId, idx: 0 });
    const clubs = C.sortClubs(Array.from(new Set(items.map((i) => i.shot.club))));
    if (ui.rp.club !== 'All' && clubs.indexOf(ui.rp.club) < 0) { ui.rp.club = 'All'; ui.rp.idx = 0; }
    const chips = clubs.length > 1 ? `<div class="chips rp-clubs" role="group" aria-label="Club to replay">${['All'].concat(clubs).map((c) =>
      `<button class="chip" data-action="rp-club" data-club="${esc(c)}" aria-pressed="${c === ui.rp.club}">${c === 'All' ? 'All clubs' : esc(c)}</button>`).join('')}</div>` : '';
    const d3 = s3On();
    return `<h2>Shot replay</h2>
      <div class="card replay${d3 ? ' d3' : ''}" id="replay">
        <p class="note">Watch each shot fly on a course, drawn from the range screen’s numbers.${!d3 && s3Can() ? ' (This phone is set to simple graphics, on the Game tab.)' : ''}</p>
        ${chips}
        <div class="seg rp-views" role="group" aria-label="Camera">${RP_VIEWS.filter(([id]) => d3 || id !== 'follow').map(([id, label]) =>
          `<button type="button" data-action="rp-view" data-view="${id}" aria-pressed="${id === rpView(d3)}">${label}</button>`).join('')}</div>
        <div class="rp-stage">
          <canvas class="rp-canvas" role="img" aria-label="Shot replay" data-action="rp-play"></canvas>
          <p class="rp-wait" role="status" hidden>Getting the course ready…</p>
          <button type="button" class="rp-big" data-action="rp-play" aria-label="Play this shot">${icon('run')}</button>
        </div>
        <div class="rp-bar">
          <button type="button" class="rp-nav prev" data-action="rp-step" data-d="-1" aria-label="Previous shot">${icon('chevron')}</button>
          <div class="rp-what" aria-live="polite"></div>
          <button type="button" class="rp-nav" data-action="rp-step" data-d="1" aria-label="Next shot">${icon('chevron')}</button>
        </div>
        <div class="rp-ctrl">
          <button type="button" class="btn small rp-play" data-action="rp-play"></button>
          <button type="button" class="btn small ghost rp-all" data-action="rp-all" aria-pressed="false">Play all</button>
          <button type="button" class="btn small ghost rp-best" data-action="rp-best" aria-pressed="false">Best 10</button>
          <button type="button" class="btn small ghost rp-speed" data-action="rp-speed"></button>
        </div>
        <p class="rp-avg"></p>
        <div class="kpis four rp-nums"></div>
        <p class="rp-line"></p>
        <p class="hint rp-hint"></p>
      </div>`;
  }
  function rpStop() {
    if (!rp) return;
    if (rp.raf) cancelAnimationFrame(rp.raf);
    if (rp.io) rp.io.disconnect();
    if (rp.near) rp.near.disconnect();
    rp = null;
  }
  function rpMount(items, entries, width) {
    rpStop();
    const card = $('#replay');
    if (!card || !FL) return;
    const canvas = $('.rp-canvas', card), ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx) { card.hidden = true; return; }
    if (RP_VIEWS.every(([id]) => id !== ui.rp.view)) ui.rp.view = 'follow';
    rp = { card, canvas, ctx, items, entries, list: [], clubs: {}, bgs: new Map(), idx: 0, t: 0, playing: false, autoPaused: false, phase: 'idle', past: [], all: false, raf: 0, last: 0, shotGreen: null,
      d3: s3On(), seen: false, after: null, whole: false, want: false, near: null };
    rpSize(width);
    rpFilter();
    rpShow(ui.rp.idx, false);
    if (rp.d3) rpNear();
    if ('IntersectionObserver' in window) {
      rp.io = new IntersectionObserver((en) => en.forEach((e) => {
        if (!rp) return;
        if (!e.isIntersecting && rp.playing) rpPause(true);
        else if (e.isIntersecting && rp.autoPaused) rpResume();
      }), { threshold: 0.3 });
      rp.io.observe(canvas);
    }
  }
  function rpSize(width) {
    const w = chartWidth(width);
    // in 3D the picture is taller, and on a phone runs from edge to edge of the card
    const h = Math.round(rp.d3 ? Math.max(220, Math.min(w * (w < 600 ? 0.9 : 0.56), 540, window.innerHeight * 0.72)) : Math.min(460, Math.max(200, w * 0.62)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    rp.canvas.width = Math.round(w * dpr);
    rp.canvas.height = Math.round(h * dpr);
    rp.canvas.style.height = h + 'px';
    rp.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Object.assign(rp, { w, h, dpr, clubs: {}, bgs: new Map(), after: null, shotGreen: null });
  }
  // The shots to step through: every shot (with the chosen club), or with Best 10 each
  // club's best shots, best first, each marked with its place.
  function rpFilter() {
    if (!ui.rp.best) { rp.list = ui.rp.club === 'All' ? rp.items : rp.items.filter((i) => i.shot.club === ui.rp.club); return; }
    const clubs = ui.rp.club === 'All' ? C.sortClubs(Array.from(new Set(rp.items.map((i) => i.shot.club)))) : [ui.rp.club];
    rp.list = [];
    clubs.forEach((c) => {
      const best = C.bestShots(rp.entries[c], c, data.equipment, 10, rpAim(c));
      best.forEach((shot, k) => {
        const it = rp.items.find((x) => x.shot === shot);
        if (it) rp.list.push(Object.assign(it, { rank: k + 1, of: best.length }));
      });
    });
  }
  // The pure-strike carry Best 10 ranks against: his usual one (Practice's), the same as the club card's.
  function rpAim(club) {
    const U = statsCtx && statsCtx.usual && statsCtx.usual[club], r = U ? C.strikeReference(U.pooled, club, data.equipment) : null;
    return r ? r.carry : null;
  }
  // With Best 10, the club's other best shots stay on screen as faint tracers.
  function rpBestPast() { return rp.list.filter((i) => i !== rp.item && i.shot.club === rp.item.shot.club).map(rpTraj).filter(Boolean); }
  function rpTraj(item) {
    if (item.traj === undefined) {
      const club = item.shot.club, win = C.launchWindow(club, data.equipment);
      item.traj = FL.trajectory(item.shot, { kind: C.clubKind(club), club, launch: win ? (win[0] + win[1]) / 2 : null });
    }
    return item.traj;
  }
  // The green and the ground around it, for framing the view above the green.
  function rpGreenPts(pin) { return [{ x: -20, y: 0, z: pin - 22 }, { x: 20, y: 0, z: pin - 22 }, { x: -20, y: 0, z: pin + 22 }, { x: 20, y: 0, z: pin + 22 }]; }
  // The course and a camera for each view, once per club, framed to fit every shot with
  // that club (with Best 10, just its best shots, so they show bigger) so the view holds
  // still from shot to shot. Above the green, it frames the shots that finished near the
  // green; a shot that finished farther away gets its own.
  function rpClub(club) {
    const key = club + (ui.rp.best ? ' best' : '');
    if (rp.clubs[key]) return rp.clubs[key];
    // the pin at the middle of where the replay finishes his solid shots (C.pinFor), so it agrees with the balls
    const byShot = new Map(rp.items.filter((i) => i.shot.club === club).map((i) => [i.shot, i]));
    const pin = C.pinFor(rp.entries[club], club, data.equipment, (sh) => { const it = byShot.get(sh), t = it && rpTraj(it); return t ? t.rest.z : null; }), trs = [];
    (ui.rp.best ? rp.list : rp.items).forEach((i) => { if (i.shot.club === club) { const t = rpTraj(i); if (t) trs.push(t); } });
    const pts = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: pin + 15 }, { x: -13, y: 0, z: pin }, { x: 13, y: 0, z: pin }, { x: 0, y: 2.4, z: pin }];
    trs.forEach((t) => FL.keyPoints(t).forEach((p) => pts.push(p)));
    const near = rpGreenPts(pin);
    trs.forEach((t) => { [t.land, t.rest].forEach((p) => { if (Math.hypot(p.x, p.z - pin) <= 40) near.push(p); }); });
    let seed = pin * 131;
    for (let k = 0; k < club.length; k++) seed = (seed * 31 + club.charCodeAt(k)) >>> 0;
    const course = FL.course(pin, Math.max(...pts.map((p) => p.z)), seed), c = rp.clubs[key] = { club, pin, course };
    if (rp.d3) {
      // The hole in 3D: clear out past the widest of all his shots with the club, so Best 10 has the same one.
      let far = pin + 15, left = 0, right = 0;
      rp.items.forEach((i) => { const t = i.shot.club === club && rpTraj(i); if (t) FL.keyPoints(t).forEach((p) => { far = Math.max(far, p.z); left = Math.max(left, -p.x); right = Math.max(right, p.x); }); });
      return Object.assign(c, { pts, near, spec: { pin, far: Math.ceil(far / 10) * 10, left: Math.ceil(left / 6) * 6, right: Math.ceil(right / 6) * 6, seed }, g3: null });
    }
    return Object.assign(c, { tee: FL.fitTee(pts, rp.w, rp.h), side: FL.fitSide(pts, rp.w, rp.h), green: FL.fitGreen(near, rp.w, rp.h) });
  }
  // The camera for the chosen view and this shot.
  function rpCam() {
    const v = rpView(), c = rp.c, tr = rp.cur;
    if (v !== 'green') return c[v];
    if ([tr.land, tr.rest].every((p) => FL.inside(c.green, p, 0.06))) return c.green;
    if (!rp.shotGreen) rp.shotGreen = FL.fitGreen(rpGreenPts(c.pin).concat([tr.land, tr.rest]), rp.w, rp.h);
    return rp.shotGreen;
  }
  // The course drawn once for each camera, so a frame only adds the ball and tracers.
  function rpBg(cam) {
    let bg = rp.bgs.get(cam);
    if (!bg) {
      bg = document.createElement('canvas');
      bg.width = rp.canvas.width;
      bg.height = rp.canvas.height;
      const b = bg.getContext('2d');
      b.setTransform(rp.dpr, 0, 0, rp.dpr, 0, 0);
      FL.drawCourse(b, cam, rp.c.course);
      rp.bgs.set(cam, bg);
    }
    return bg;
  }
  function rpShow(i, play) {
    if (!rp || !rp.list.length) return;
    if (rp.raf) { cancelAnimationFrame(rp.raf); rp.raf = 0; }
    rp.idx = ui.rp.idx = Math.max(0, Math.min(rp.list.length - 1, i));
    rp.item = rp.list[rp.idx];
    rp.cur = rpTraj(rp.item);
    // Keep only this club's drawn backgrounds (each is a full-size picture), and drop
    // the last shot's own view of the green.
    if (rp.c && rp.c.club !== rp.item.shot.club) { rp.bgs.clear(); rp.c.g3 = null; }
    if (rp.shotGreen) rp.bgs.delete(rp.shotGreen);
    if (rp.after && rp.after.end) rp.bgs.delete(rp.after.end);
    rp.c = rpClub(rp.item.shot.club);
    Object.assign(rp, { shotGreen: null, t: 0, phase: 'idle', playing: false, autoPaused: false, after: null, whole: ui.rp.best && !play, want: false });
    // Best 10 opens on the finished picture: all the best flights, this one highlighted.
    if (ui.rp.best) Object.assign(rp, { past: rpBestPast(), t: play ? 0 : rp.cur.duration, phase: play ? 'idle' : 'done' });
    rpInfo();
    if (play) rpPlay();
    else { rpDraw(); rpControls(); }
  }
  function rpDraw() {
    if (!rp || !rp.cur) return;
    if (rp.d3) { rpDraw3(); return; }
    const cam = rpCam();
    rp.ctx.clearRect(0, 0, rp.w, rp.h);
    FL.drawFrame(rp.ctx, { cam, view: rpView(), course: rp.c.course, bg: rpBg(cam), past: rp.past, cur: rp.cur, t: rp.t, hud: rp.phase !== 'idle' });
  }

  // The replay in 3D. The first hole is made by a worker, with the pictures it's drawn with (r3Prepare),
  // once the card comes near the screen; after that a club's hole takes a moment, and the last few are kept.
  const r3 = { ready: false, making: null, holes: new Map() };
  function r3Keep(spec, W) {
    const k = JSON.stringify(spec);
    r3.holes.delete(k);
    r3.holes.set(k, W);
    if (r3.holes.size > 4) r3.holes.delete(r3.holes.keys().next().value);
    return W;
  }
  function r3Hole(spec) { const W = r3.holes.get(JSON.stringify(spec)) || (r3.ready ? SC.madeHole(spec) : null); return W && r3Keep(spec, W); }
  function r3Prepare(spec) {
    if (r3.ready || !s3On()) return Promise.resolve(s3On());
    if (!r3.making) {
      s3Mark('start');
      r3.making = Promise.all([SC.makeHole(spec), SC.ready()]).then(([W]) => { r3Keep(spec, W); r3.ready = true; return true; })
        .catch((e) => { s3.off = true; s3Mark(null); console.warn('The replay stays flat: ' + e.message); return false; })
        .then((ok) => { r3.making = null; return ok; });
    }
    return r3.making;
  }
  function rpNear() {
    const me = rp, go = () => { rp.near = null; rp.seen = true; rpReady(); };
    if (!('IntersectionObserver' in window)) { go(); return; }
    rp.near = new IntersectionObserver((en, io) => { if (en.some((e) => e.isIntersecting)) { io.disconnect(); if (rp === me) go(); } }, { rootMargin: '500px 0px' });
    rp.near.observe(rp.canvas);
  }
  // Drawn as soon as it's ready, and played if he's already asked for that.
  function rpReady() {
    const me = rp;
    r3Prepare(rp.c.spec).then((ok) => {
      if (rp !== me) { s3Mark(null); return; }
      if (!ok) { rpFlat(); return; }
      rpDraw();
      if (rp === me && rp.want) rpPlay();
    });
  }
  // 3D gave out: the same shot, drawn simply.
  function rpFlat() {
    const follow = $('[data-view="follow"]', rp.card), { card, items, entries } = rp;
    card.classList.remove('d3');
    $('.rp-wait', card).hidden = true;
    if (follow) follow.remove();
    rpMount(items, entries, $('.rp-stage', card).getBoundingClientRect().width);
    $$('[data-action="rp-view"]', card).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.view === rpView())));
  }
  // This club's hole, with the replay's cameras over it, or null until it can be drawn; and a shot laid over it.
  function rpScene() {
    const c = rp.c;
    if (!c.g3) {
      const W = r3Hole(c.spec);
      if (!W) return null;
      const cams = SC.madeCams(W, c.pts, rp.w, rp.h);
      c.g3 = { W, hv: W.hv, yAt: W.maps.yAt, cams, green: cams.overGreen(c.near), course: Object.assign({}, c.course, { gy: W.maps.yAt }), shots: new Map() };
    }
    return c.g3;
  }
  function rpOn(g, tr) {
    let o = g.shots.get(tr);
    if (!o) g.shots.set(tr, o = SC.onGround(FL.place(tr, 0, 0, 0), g.yAt, g.hv.sun));
    return o;
  }
  // After the ball it's SC.shotCams' camera; a shot shown finished before it's played (Best 10, or with
  // less motion asked for) is seen whole, from the tee. A phone that shows stills gets two: from the
  // tee, then where it lands.
  function rpCam3(g, tr, t) {
    const v = rpView();
    if (v === 'side') return g.cams.side;
    if (v === 'green') {
      if ([tr.land, tr.rest].every((p) => FL.inside(g.green, p, 0.06))) return g.green;
      return rp.shotGreen || (rp.shotGreen = g.cams.overGreen(rpGreenPts(rp.c.pin).concat([tr.land, tr.rest])));
    }
    if (v === 'tee' || rp.whole) return g.cams.tee(tr);
    const f = rp.after || (rp.after = SC.shotCams(tr, rp.w, rp.h, { pin: { x: 0, z: rp.c.pin } }));
    if (!s3.still) return f.at(t);
    return t < f.cut ? g.cams.tee(tr) : f.end || (f.end = f.at(tr.duration));
  }
  const RP_ASIDE = { key: 'right', of: (t) => t.x > 14 };   // the trees between the hole and the camera at its side
  function rpDraw3() {
    const g = rp.seen ? rpScene() : null, wait = $('.rp-wait', rp.card);   // (made only once the card is near)
    wait.hidden = !!g;
    if (!g) {
      const sky = rp.ctx.createLinearGradient(0, 0, 0, rp.h);
      [[0, '#7ea9d6'], [0.56, '#d9e7f1'], [0.57, '#7fa55c'], [1, '#527f3a']].forEach(([at, c]) => sky.addColorStop(at, c));
      rp.ctx.fillStyle = sky;
      rp.ctx.fillRect(0, 0, rp.w, rp.h);
      return;
    }
    const v = rpView(), tr = rpOn(g, rp.cur), t = Math.min(rp.t, tr.duration), cam = rpCam3(g, tr, t), pin = { x: 0, z: rp.c.pin }, live = rp.playing && !s3.still, held = rp.playing && s3.still, p = s3Pace();
    let bg = held ? rp.bgs.get(cam) : null;
    if (!bg) {
      bg = s3Draw(g, cam, Object.assign({ k: live ? p.k : rp.dpr, fine: live ? p.fine : 1, pin, hole: GM.dist(cam, pin) < 70, t: performance.now() / 1000 },
        v === 'side' ? { without: RP_ASIDE } : { skip: SC.inTheWay(cam, v === 'green' ? pin : rp.after && t >= rp.after.cut ? tr.land : tr.origin, v === 'green' ? 6 : 3.5) }));
      if (!bg) { rpFlat(); return; }
      if (held) {   // kept, so a frame only adds the ball
        const kept = document.createElement('canvas');
        kept.width = rp.canvas.width; kept.height = rp.canvas.height;
        kept.getContext('2d').drawImage(bg, 0, 0, kept.width, kept.height);
        rp.bgs.set(cam, bg = kept);
      }
    }
    g.course.under = v === 'side';   // (the yardages)
    rp.ctx.clearRect(0, 0, rp.w, rp.h);
    FL.drawFrame(rp.ctx, { cam, view: v, course: g.course, bg, past: rp.past.map((q) => rpOn(g, q)), cur: tr, t, hud: rp.phase !== 'idle', shot: SC.drawShot, marks: v !== 'green' });
  }

  function rpPlay() {
    if (!rp || !rp.cur) return;
    if (rp.d3 && !rpScene()) { rp.want = true; rpControls(); rpReady(); return; }
    if (rp.phase === 'idle' || rp.phase === 'done') Object.assign(rp, { t: 0, phase: 'flight', whole: false });
    rp.want = false;
    if (REDUCED) { rpEnd(); return; }
    Object.assign(rp, { playing: true, autoPaused: false, last: 0 });
    if (rp.d3) s3Pace().begin();
    rpControls();
    rp.raf = requestAnimationFrame(rpTick);
  }
  function rpTick(ts) {
    if (!rp || !rp.playing) return;
    rp.raf = 0;
    const gap = rp.last ? ts - rp.last : 0;
    rp.last = ts;
    rp.t += Math.min(0.05, gap / 1000) * ui.rp.speed;
    if (rp.d3 && gap && !s3.still && s3Pace().took(gap).poor) s3.still = true;
    const T = rp.cur.duration;
    if (rp.t < T) rp.phase = 'flight';
    else if (!rp.all) { Object.assign(rp, { t: T, phase: 'done', playing: false }); rpDraw(); rpControls(); return; }
    else {
      rp.phase = 'hold';
      if (rp.t >= T + RP_NEXT) { rpAdvance(); return; }
    }
    rpDraw();
    rp.raf = requestAnimationFrame(rpTick);
  }
  // Straight to the end: for phones that ask for less motion.
  function rpEnd() {
    Object.assign(rp, { playing: false, t: rp.cur.duration, phase: 'done', whole: true });
    rpDraw();
    rpControls();
  }
  // Play all: on to the next shot, keeping this tracer when the club stays the same.
  function rpAdvance() {
    if (rp.idx >= rp.list.length - 1) {
      Object.assign(rp, { all: false, playing: false, phase: 'done' });
      rpDraw();
      rpControls();
      return;
    }
    const next = rp.list[rp.idx + 1];
    if (next.shot.club === rp.item.shot.club) { rp.past.push(rp.cur); if (rp.past.length > 40) rp.past.shift(); } else rp.past = [];
    rpShow(rp.idx + 1, true);
  }
  // With reduced motion, Play all draws every shot with the club at once.
  function rpAllAtOnce() {
    const same = rp.list.filter((i) => i.shot.club === rp.item.shot.club);
    const past = same.slice(0, -1).map(rpTraj).filter(Boolean);
    rp.all = false;
    rpShow(rp.list.indexOf(same[same.length - 1]), false);
    Object.assign(rp, { past, t: rp.cur.duration, phase: 'done', whole: true });
    rpDraw();
    rpControls();
  }
  function rpPause(auto) {
    if (!rp || !rp.playing) return;
    if (rp.raf) cancelAnimationFrame(rp.raf);
    Object.assign(rp, { raf: 0, playing: false, autoPaused: !!auto });
    if (rp.d3) rpDraw();   // drawn sharp now it's still
    rpControls();
  }
  function rpResume() {
    if (!rp || rp.playing) return;
    Object.assign(rp, { playing: true, autoPaused: false, last: 0 });
    if (rp.d3) s3Pace().begin();
    rpControls();
    rp.raf = requestAnimationFrame(rpTick);
  }
  function rpToggle() {
    if (!rp) return;
    if (rp.playing) rpPause(false);
    else if (rp.phase === 'idle' || rp.phase === 'done') rpPlay();
    else rpResume();
  }
  function rpControls() {
    if (!rp) return;
    const started = rp.phase !== 'idle' && rp.phase !== 'done';
    const label = rp.playing ? 'Pause' : started ? 'Resume' : rp.phase === 'done' ? 'Replay' : 'Play';
    const pb = $('.rp-play', rp.card);
    pb.innerHTML = `${icon(rp.playing ? 'pause' : rp.phase === 'done' ? 'replay' : 'run')}<span>${label}</span>`;
    const big = $('.rp-big', rp.card);
    big.hidden = rp.playing || rp.want || rp.phase === 'done';
    big.setAttribute('aria-label', started ? 'Resume the shot' : 'Play this shot');
    $('.rp-all', rp.card).setAttribute('aria-pressed', String(rp.all));
    $('.rp-best', rp.card).setAttribute('aria-pressed', String(!!ui.rp.best));
    const sp = $('.rp-speed', rp.card);
    sp.textContent = ui.rp.speed + '× speed';
    const nav = $$('.rp-nav', rp.card);
    nav[0].disabled = rp.idx <= 0;
    nav[1].disabled = rp.idx >= rp.list.length - 1;
  }
  function ftDir(ft, what) {
    if (!C.isNum(ft)) return '';
    const r = Math.round(Math.abs(ft));
    return r ? `${what} ${r} ft ${ft < 0 ? 'left' : 'right'}` : '';
  }
  // The shot's numbers under the picture, and what the picture says for screen readers.
  function rpInfo() {
    const it = rp.item, s = it.shot, tr = rp.cur, pin = rp.c.pin, name = C.clubName(s.club, data.clubs);
    const many = new Set(rp.items.map((i) => i.session.id)).size > 1;
    const tag = it.kind === 'partial' && s.swing ? `${s.swing} wedge swing` : { mis: 'Likely mis-hit', out: 'Outlier', 'warm-up': 'Warm-up swing', partial: 'Half swing or drill ball' }[it.kind] || '';
    const best = ui.rp.best && it.rank;
    $('.rp-what', rp.card).innerHTML = `<span class="t">${esc(name)} · ${best ? `best ${it.rank} of ${it.of}` : `shot ${rp.idx + 1} of ${rp.list.length}`}</span>
      <span class="s">${esc([many ? C.fmtDate(it.session.date, { short: true }) : '', s.time, tag].filter(Boolean).join(' · '))}</span>`;
    // With no offline number the side is a guess: only the distance along the line, and no "on the green".
    const sideKnown = C.isNum(s.offline_ft), dz = tr.rest.z - pin, dx = sideKnown ? tr.rest.x : 0, d = Math.hypot(dx, dz);
    const onGreen = sideKnown && (dx / 11) * (dx / 11) + (dz / 13) * (dz / 13) <= 1;
    const along = Math.abs(dz) >= 1 ? `${Math.round(Math.abs(dz))} ${dz < 0 ? 'short' : 'long'}` : '';
    const away = sideKnown ? [along, Math.abs(dx) >= 1 ? `${Math.round(Math.abs(dx))} ${dx < 0 ? 'left' : 'right'}` : ''].filter(Boolean).join(' · ')
      : `${along || 'pin high'}, line not measured`;
    const yd = (v) => `${v} ${v === 1 ? 'yd' : 'yds'}`;
    const rolled = C.isNum(s.total_yds) ? (tr.roll >= 0.5 ? `rolled ${yd(Math.round(tr.roll))}` : tr.roll <= -0.5 ? `spun back ${yd(Math.round(-tr.roll))}` : 'stopped where it landed') : 'total not on the screen';
    $('.rp-nums', rp.card).innerHTML = [
      kpi({ label: 'Carry', value: C.fmtRaw(s.carry_yds), unit: 'yds', sub: C.isNum(s.ball_speed_mph) ? `${C.fmtRaw(s.ball_speed_mph)} mph ball speed` : '' }),
      kpi({ label: 'Total', value: C.isNum(s.total_yds) ? C.fmtRaw(s.total_yds) : '—', unit: C.isNum(s.total_yds) ? 'yds' : '', sub: rolled }),
      kpi({ label: 'To the pin', value: String(Math.round(d)), unit: Math.round(d) === 1 ? 'yd' : 'yds', sub: !sideKnown ? away : d < 1 ? 'next to the pin' : onGreen ? `on the green · ${away}` : away }),
      kpi({ label: 'Peak height', value: C.isNum(s.apex_ft) ? C.fmtRaw(s.apex_ft) : '—', unit: C.isNum(s.apex_ft) ? 'ft' : '', sub: [C.isNum(s.launch_deg) ? `launch ${C.fmtRaw(s.launch_deg)}°` : '', C.isNum(s.landing_deg) ? `lands ${C.fmtRaw(s.landing_deg)}°` : ''].filter(Boolean).join(' · ') })
    ].join('');
    const bend = ftDir(s.curve_ft, 'curved'), side = ftDir(s.offline_ft, 'finished');
    $('.rp-line', rp.card).textContent = bend && side ? `${cap(bend)} in the air and ${side} of the target line.`
      : bend ? `${cap(bend)} in the air.` : side ? `${cap(side)} of the target line.`
        : C.isNum(s.curve_ft) || C.isNum(s.offline_ft) ? 'Straight down the target line.' : '';
    $('.rp-avg', rp.card).textContent = best ? rpBestAverage(s.club, name, it.of) : '';
    const words = { launch: 'launch angle', apex: 'peak height', landing: 'landing angle', hang: 'time in the air', total: 'roll', curve: 'curve', offline: 'direction' };
    const est = tr.estimated.filter((k) => words[k]).map((k) => words[k]);
    const aim = best ? rpAim(s.club) : null, ref = best && aim == null ? C.strikeReference(rp.entries[s.club], s.club, data.equipment) : null;
    // the shots the pin went by: his solid shots, or his half swings when the club had nothing else
    const pe = rp.entries[s.club], pinWhat = pe && !(pe.shots || []).length && (pe.easy || []).length ? 'half swings' : 'solid shots';
    $('.rp-hint', rp.card).textContent = (best ? `Best ${it.of}: the solid shots that came closest to an ideal one, ranked by the yards each landed short of ${aim != null ? `your usual pure strike (${aim} yds)` : `a pure strike${ref ? ` (${ref.carry} yds)` : ''}`} plus the yards it finished off line. ` : '') +
      ({ total: `The pin is at your typical finish with the ${name.toLowerCase()}${many ? ' over these sessions' : ' in this session'}: ${pin} yds, the middle of your ${pinWhat}, carry plus roll, so about half finish short of it and half past. `,
        carry: `The pin is at your typical finish with the ${name.toLowerCase()}${many ? ' over these sessions' : ' in this session'}: ${pin} yds, the middle of your ${pinWhat}’ carry plus an estimated roll (the screen didn’t give where they finished). ` })[C.pinBasis(rp.entries[s.club], s.club, data.equipment)] +
      (est.length ? `Not on the screen, so estimated: ${est.join(', ')}.` : 'Everything is drawn from the screen’s numbers.');
    rpLabel();
  }
  // "Your best 10 with the 5 hybrid average 133 yds carry, 140 total, 65 ft high, landing at 40°."
  function rpBestAverage(club, name, n) {
    const shots = rp.list.filter((i) => i.shot.club === club).map((i) => i.shot);
    const avg = (k) => { const st = C.summarize(shots, k); return st.n ? Math.round(st.avg) : null; };
    const carry = avg('carry_yds'), total = avg('total_yds'), apex = avg('apex_ft'), land = avg('landing_deg');
    const parts = [carry != null ? `${carry} yds carry` : '', total != null ? `${total} total` : '', apex != null ? `${apex} ft high` : '', land != null ? `landing at ${land}°` : ''].filter(Boolean);
    if (!parts.length) return '';
    return n === 1 ? `Your best shot with the ${name.toLowerCase()}: ${parts.join(', ')}.` : `Your best ${n} with the ${name.toLowerCase()} average ${parts.join(', ')}.`;
  }
  // What the picture shows, for screen readers.
  function rpLabel() {
    const it = rp.item, s = it.shot, tr = rp.cur, pin = rp.c.pin, sideKnown = C.isNum(s.offline_ft), d = sideKnown ? Math.hypot(tr.rest.x, tr.rest.z - pin) : Math.abs(tr.rest.z - pin);
    const which = ui.rp.best && it.rank ? `best shot ${it.rank} of ${it.of}, shown with the others` : `shot ${rp.idx + 1} of ${rp.list.length}`;
    rp.canvas.setAttribute('aria-label', `Replay ${RP_VIEW_WORDS[rpView()]} of ${which}, ${C.clubName(s.club, data.clubs)}: ${C.fmtRaw(s.carry_yds)} yards carry, finished ${Math.round(d) === 1 ? '1 yard' : Math.round(d) + ' yards'} ${sideKnown ? 'from' : tr.rest.z < pin ? 'short of' : 'past'} the pin${sideKnown ? '' : ' (its line wasn’t measured)'}.`);
  }

  // What the pooled choice holds: his latest sessions back to about 250 shots (C.recentSessions), and
  // the clubs it leaves out because he hasn't hit them since.
  function recentNote(sc, clubs) {
    const ranges = data.sessions.some((s) => C.isSummaryOnly(s)) ? ' Sessions with ranges only aren’t in it; pick one in the menu to see its ranges.' : '';
    if (!sc.cut) return ranges ? `<p class="note" style="margin-bottom:14px">“All sessions” pools every session with individual shots.${ranges}</p>` : '';
    const n = sc.sessions.reduce((a, s) => a + shotCount(s), 0);
    // the clubs he hasn't hit lately, and when he last did: "SW and 5w: you last hit them on Nov 10"
    const last = {};
    sc.all.slice().sort(C.compareSessions).forEach((x) => C.sessionShots(x).forEach((y) => { if (y.club) last[y.club] = x; }));
    const gone = C.sortClubs(Object.keys(last)).filter((c) => clubs.indexOf(c) < 0), when = (c) => C.fmtDate(last[c].date, { short: true });
    const one = gone.every((c) => when(c) === when(gone[0]));
    const goneTxt = !gone.length ? '' : one ? ` ${andList(gone)} ${gone.length === 1 ? 'isn’t' : 'aren’t'} in them: you last hit ${gone.length === 1 ? 'it' : 'them'} on ${when(gone[0])}.`
      : ` ${andList(gone)} aren’t in them: you last hit them on ${andList(gone.map((c) => `${when(c)} (${c})`))}.`;
    return `<p class="note" style="margin-bottom:14px">Recent sessions: your latest ${plural(sc.sessions.length, 'session')}, about your last ${C.RECENT_SHOTS} shots (${n} since ${esc(C.fmtDate(sc.sessions[0].date, { short: true }))}), so older ones don’t hold these numbers back.${esc(goneTxt)} Pick a session in the menu to see an older one; Progress keeps them all.</p>`;
  }
  function renderStats() {
    const el = $('#view-stats');
    if (!data.sessions.length) { el.innerHTML = emptyState(); return; }
    const sc = scopeInfo();
    const entries = C.clubData(sc.sessions);
    const clubs = C.sortClubs(Object.keys(entries));
    const hl = C.buildHighlights(sc.sessions, baselineSession());
    const dispClubs = clubs.filter((c) => dispPoints(entries[c]).length);
    const missRows = clubs.map((c) => ({ club: c, e: entries[c], st: C.summarize(entries[c].solid, 'offline_ft') })).filter((r) => r.st.n);
    const hasMis = clubs.some((c) => entries[c].mis.length), hasOut = clubs.some((c) => entries[c].outliers.length);
    const flagsBy = {};
    clubs.forEach((c) => { flagsBy[c] = C.needsWork(entries[c]); });
    if (!ui.statClub || clubs.indexOf(ui.statClub) < 0) ui.statClub = clubs[0];
    // a club that misses on average, or sprays both ways (its average can sit near the line)
    const dirFlagged = new Set(clubs.filter((c) => flagsBy[c].some((f) => f.key === 'offline_ft' || f.key === 'offline_spread')));
    const spreadFlagged = clubs.some((c) => dirFlagged.has(c) && flagsBy[c].some((f) => f.key === 'offline_spread')), avgFlagged = clubs.some((c) => flagsBy[c].some((f) => f.key === 'offline_ft'));
    const work = hl.find((h) => h.id === 'work');
    const replayItems = rpItems(sc.sessions);
    const clubChips = clubs.map((c) => {
      const nw = flagsBy[c].length;
      return `<button class="chip${nw ? ' nw' : ''}" data-action="stat-club" data-club="${esc(c)}" aria-pressed="${c === ui.statClub}"${nw ? ` aria-label="${esc(c)}, needs work"` : ''}>${esc(c)}${nw ? '<span class="nw-dot" aria-hidden="true"></span>' : ''}</button>`;
    }).join('');

    // What the cards drawn on their own (a club chip, a dispersion chip) need: kept until the next render.
    // When each club was last hit, for "All sessions" (a club flagged from a session long ago says so).
    const lastHit = {};
    sc.sessions.slice().sort(C.compareSessions).forEach((x) => C.sessionShots(x).forEach((y) => { if (y.club) lastHit[y.club] = x; }));
    statsCtx = { sc, entries, clubs, dispClubs, hasMis, hasOut, lastHit: sc.id === 'all' ? lastHit : null, usual: practiceClubs(), lzList: landingList(entries, clubs), shList: shapeList(entries, clubs) };
    statsCtx.lzCmp = lzThenFor(sc, statsCtx.lzList);
    const shape = statsCtx.shList.length || shapeRecent().length ? `<h2>Shot shape</h2><div class="card" id="shapeCard">${shapeCardHtml()}</div>` : '';
    const disp = dispClubs.length ? `<h2>Dispersion</h2><div class="card" id="dispCard">${dispCardHtml()}</div>` : '';

    el.innerHTML = `
      <div class="filters"><label for="scope">Session</label><select id="scope" data-change="scope">${scopeOptions(sc.id)}</select></div>
      ${sc.id === 'all' ? recentNote(sc, clubs) : ''}
      ${sessionSummary(sc, hl, work)}
      ${replayCard(replayItems, sc.id)}
      ${clubs.length ? `<h2 id="clubSection">Club by club</h2>
      <div class="card">
        <div class="chips" role="group" aria-label="Club">${clubChips}</div>
        ${clubs.some((c) => flagsBy[c].length) ? '<p class="nw-key"><span class="nw-dot" aria-hidden="true"></span> marks a club that needs work</p>' : ''}
        <div id="clubCardBox">${clubCard(entries, ui.statClub, sc.id === 'all', sc.session)}</div>
        <details class="more"><summary>Compare all clubs in one table</summary>${matrixTable(entries, clubs)}</details>
      </div>` : ''}
      <h2>Carry gapping</h2>
      <div class="card" id="gapCard">${gapCardHtml()}</div>
      ${shape}
      ${disp}
      ${missRows.length >= 2 ? `<h2>Average miss by club</h2><div class="card"><div class="chart" id="missChart"></div><p class="hint">Bars: the average offline of solid shots${hasOut ? ' (outliers left out)' : ''}, in yards; to the right means right of the target line. The thin line through each bar spans the middle 80% of its shots, so a club that misses both ways shows it even when its average sits near the line.${missRows.some((r) => dirFlagged.has(r.club)) ? ` Clubs marked “needs work” ${[avgFlagged ? `average ${C.NEEDS_WORK.missYds} yds or more off line` : '', spreadFlagged ? 'finish fewer than half their shots within 10 yds of it' : ''].filter(Boolean).join(', or ')}.` : ''}</p></div>` : ''}
    `;
    const cw = measureCharts({ gap: '#gapChart', shape: '#shapeChart', disp: '#dispChart', facet: '#facets [data-facet]', miss: '#missChart', rp: '#replay .rp-stage' });
    rpMount(replayItems, entries, cw.rp);
    drawGapChart(cw.gap);
    drawShape(cw.shape);
    drawDispCharts(cw);
    if ($('#missChart')) drawMiss($('#missChart'), missRows, dirFlagged, cw.miss);
  }
  let statsCtx = null;
  // The carry gapping card: the landing map (where each club lands, seen from above), or a row a
  // club. The map is first, unless no shot has a left or right number.
  function gapView() { return statsCtx.lzList.length && ui.gapView !== 'rows' ? 'map' : 'rows'; }
  function gapCardHtml() {
    const { entries, clubs, hasMis, hasOut, lzList, lzCmp } = statsCtx, view = gapView();
    const seg = lzList.length ? `<div class="seg gap-view" role="group" aria-label="Carry gapping view">${[['map', 'Landing areas'], ['rows', 'Carry by club']]
      .map(([v, l]) => `<button type="button" data-action="gap-view" data-view="${v}" aria-pressed="${v === view}">${l}</button>`).join('')}</div>` : '';
    // then vs now: an older session's ovals, dotted, under these
    const cmp = view === 'map' && lzCmp && lzCmp.choices.length ? `<div class="filters lz-cmp"><label for="lzCmp">Compare with</label><select id="lzCmp" data-change="lz-cmp"><option value="">Nothing</option>${lzCmp.choices.map((o) => `<option value="${esc(o.v)}"${o.v === ui.lzCmp ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>` : '';
    if (ui.lzClub !== 'All' && !lzList.some((x) => x.club === ui.lzClub)) ui.lzClub = 'All';
    const pick = view === 'map' && lzList.length > 1 ? `<div class="chips lz-clubs" role="group" aria-label="Club on the map">${['All'].concat(lzList.map((x) => x.club)).map((c) => `<button type="button" class="chip" data-action="lz-club" data-club="${esc(c)}" aria-pressed="${c === ui.lzClub}">${c === 'All' ? 'All clubs' : esc(c)}</button>`).join('')}</div>` : '';
    return `${seg}${cmp}${pick}<div class="chart" id="gapChart"></div>${view === 'map' ? landingHint(entries, clubs, lzList, lzCmp && lzCmp.then) : gapHint(entries, clubs, hasMis, hasOut)}`;
  }
  function drawGapChart(width) {
    const el = $('#gapChart');
    if (!el) return;
    if (gapView() === 'map') {
      const one = (l) => (ui.lzClub === 'All' ? l : l.filter((x) => x.club === ui.lzClub)), then = statsCtx.lzCmp && statsCtx.lzCmp.then;
      drawLanding(el, one(statsCtx.lzList), width, then && Object.assign({}, then, { list: one(then.list) }));
    }
    else drawGap(el, statsCtx.entries, statsCtx.clubs, width);
  }
  function dispSingle() {
    const x = statsCtx, d = x.dispClubs;
    if (ui.dispClub !== 'All' && d.indexOf(ui.dispClub) < 0) ui.dispClub = 'All';
    return d.length === 1 ? d[0] : (ui.dispClub !== 'All' ? ui.dispClub : null);
  }
  // The dispersion card: a club's chart with its numbers, or a panel for every club.
  function dispCardHtml() {
    const { entries, clubs, dispClubs, hasMis, hasOut } = statsCtx, single = dispSingle();
    let inner;
    if (single) {
      const e = entries[single];
      const car = C.summarize(e.solid, 'carry_yds'), off = C.summarize(e.solid, 'offline_ft');
      const spread = C.isNum(off.min) ? off.max - off.min : null;
      const miss = dirSplit(off.avg / 3, 'yds', 1);
      inner = `<div class="kpis four">
          ${kpi({ label: 'Shots', value: String(e.shots.length), sub: [e.mis.length ? `${C.solidCount(e)} solid · ${plural(e.mis.length, 'mis-hit')}` : '', e.outliers.length ? plural(e.outliers.length, 'outlier') : ''].filter(Boolean).join(' · ') || C.clubName(single, data.clubs) })}
          ${kpi({ label: 'Average carry', value: car.n ? C.fmtNum(car.avg, 1) : '—', unit: car.n ? 'yds' : '', sub: car.n ? `${C.fmtRange(car.min, car.max)} yds` : 'all mis-hits' })}
          ${kpi({ label: 'Average miss', value: miss.value, unit: miss.unit, sub: C.isNum(off.avg) ? `${dirU(off.avg, 'ft', 1)} on the screen` : '' })}
          ${kpi({ label: 'Left to right spread', value: C.isNum(spread) ? C.fmtNum(spread / 3, 1) : '—', unit: C.isNum(spread) ? 'yds' : '', sub: C.isNum(spread) ? `${C.fmtRange(off.min, off.max, true)} ft` : '' })}
        </div><div class="chart" id="dispChart"></div>`;
    } else {
      inner = `<div class="facets" id="facets">${facetsHtml(entries, dispClubs)}</div>`;
    }
    const shotsForTable = single ? entries[single].shots : [].concat(...clubs.map((c) => entries[c].shots));
    const misSet = new Set([].concat(...clubs.map((c) => entries[c].mis))), outSet = new Set([].concat(...clubs.map((c) => entries[c].outliers)));
    return `${dispClubs.length > 1 ? `<div class="chips" role="group" aria-label="Club">${['All'].concat(dispClubs).map((c) => `<button class="chip" data-action="disp-club" data-club="${esc(c)}" aria-pressed="${c === (single || 'All')}">${c === 'All' ? 'All clubs' : esc(c)}</button>`).join('')}</div>` : ''}
      ${inner}
      <p class="hint">${single ? '' : 'Each panel is one club, all drawn to the same scale. '}Up is carry in yards; across is yards left or right of the target line. The cross is the average of solid shots${hasOut ? ', leaving out outliers' : ''}. The pale green band is a 30-yard-wide fairway.${hasMis ? ' Hollow dots are likely mis-hits.' : ''}${hasOut ? ' Ringed dots are outliers: solid, but far off the usual carry.' : ''}</p>
      <details class="more"><summary>Show as a table</summary>${shotTable(shotsForTable, misSet, outSet)}</details>`;
  }
  function drawDispCharts(cw) {
    const single = dispSingle();
    if ($('#dispChart')) drawDispersion($('#dispChart'), statsCtx.entries[single], single, cw.disp);
    if ($('#facets')) drawFacets($('#facets'), statsCtx.entries, statsCtx.dispClubs, cw.facet);
  }
  // A dispersion chip draws only its card again (its table stays open or shut), so the replay keeps
  // playing and the page stays where it is.
  function renderDispCard() {
    const card = $('#dispCard');
    if (!card || !statsCtx) { renderStats(); return; }
    const open = !!$('details.more[open]', card);
    card.innerHTML = dispCardHtml();
    if (open) { const d = $('details.more', card); if (d) d.open = true; }
    drawDispCharts(measureCharts({ disp: '#dispChart', facet: '#facets [data-facet]' }));
  }
  // A club chip (or a "needs work" row) draws only the club's card; the chips change in place.
  function renderClubCard() {
    const box = $('#clubCardBox');
    if (!box || !statsCtx) { renderStats(); return; }
    $$('[data-action="stat-club"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.club === ui.statClub)));
    box.innerHTML = clubCard(statsCtx.entries, ui.statClub, statsCtx.sc.id === 'all', statsCtx.sc.session);
  }
  // The dispersion chart as a table, in the chart's units (yards), three columns so it fits a
  // phone: the club and time, the carry (with "mis-hit" or "outlier" under it) and the offline.
  function shotTable(shots, misSet, outSet) {
    const rows = C.sortClubs(Array.from(new Set(shots.map((s) => s.club)))).map((c) => shots.filter((s) => s.club === c))
      .reduce((a, b) => a.concat(b), [])
      .filter((s) => C.isNum(s.carry_yds) || C.isNum(s.offline_ft))
      .map((s) => {
        const tag = misSet.has(s) ? 'mis-hit' : outSet && outSet.has(s) ? 'outlier' : '';
        return `<tr${tag ? ` class="${tag === 'mis-hit' ? 'mis' : 'out'}"` : ''}><th scope="row"><span class="v">${esc(s.club)}</span>${s.time ? `<span class="n">${esc(s.time)}</span>` : ''}</th>` +
          `<td><span class="v">${C.fmtRaw(s.carry_yds)}</span>${tag ? `<span class="n">${tag}</span>` : ''}</td><td><span class="v">${C.isNum(s.offline_ft) ? esc(C.fmtDir(s.offline_ft / 3, 1)) : '—'}</span></td></tr>`;
      });
    return `<div class="table-wrap"><table class="matrix disp-table"><thead><tr><th scope="col">Shot</th><th scope="col">Carry<span class="u">yds</span></th><th scope="col">Offline<span class="u">yds, L/R</span></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }

  // ----- Stats: shot shape (js/shape.js) -----
  // A ball finishes off line because of the line it starts on, how it curves, or both. The card splits
  // every solid shot into the two: all the clubs on one chart, or one club's flights seen from above,
  // how its shots split and which of the two to work on.
  function shapeList(entries, clubs) { return SHAPE ? clubs.map((c) => SHAPE.ofClub(c, entries[c].solid)).filter((p) => p && p.n >= SHAPE.SHOWN) : []; }
  // The same from his recent sessions, for a session with too little of it (worked out once a render).
  function shapeRecent() {
    if (statsCtx.sc.id === 'all') return statsCtx.shList;
    if (!statsCtx.shRecent) { const e = C.clubData(C.recentSessions(data.sessions)); statsCtx.shRecent = shapeList(e, C.sortClubs(Object.keys(e))); }
    return statsCtx.shRecent;
  }
  // What the session menu calls them.
  function recentWord() { return C.recentSessions(data.sessions).length < data.sessions.filter((s) => shotCount(s)).length ? 'recent' : 'all'; }
  function shapeSingle() {
    const L = statsCtx.shList;
    if (ui.shapeClub !== 'All' && !L.some((p) => p.club === ui.shapeClub)) ui.shapeClub = 'All';
    return L.length === 1 ? L[0] : L.find((p) => p.club === ui.shapeClub) || null;
  }
  function shapeHand() { return tgHand(playerId) === 'L' ? -1 : 1; }
  function shapeCardHtml() {
    const { shList: L, sc } = statsCtx, one = shapeSingle();
    if (!L.length) {
      return `<p class="note">${sc.session && C.sessionShots(sc.session).length ? 'This session’s shots don’t have both a curve and an offline number, so there’s no shape to show.' : 'This session has no shots to split.'} ${recentWord() === 'all' ? 'All your sessions together do' : 'Your recent sessions do'}.</p>
        <button type="button" class="btn ghost small sh-go" data-action="shape-recent">Show ${recentWord()} sessions</button>`;
    }
    const chips = L.length > 1 ? `<div class="chips" role="group" aria-label="Club">${['All'].concat(L.map((p) => p.club)).map((c) => `<button type="button" class="chip" data-action="shape-club" data-club="${esc(c)}" aria-pressed="${c === (one ? one.club : 'All')}">${c === 'All' ? 'All clubs' : esc(c)}</button>`).join('')}</div>` : '';
    return chips + (one ? shapeOneHtml(one) : shapeBagHtml(L));
  }
  // Every club: the pattern through the bag, then the chart.
  function shapeBagHtml(L) {
    const { entries, clubs } = statsCtx, say = SHAPE.bag(L, plClub, shapeHand());
    const few = L.filter((p) => p.n < SHAPE.PATTERN).map((p) => `${p.club} (${p.n})`), off = clubs.filter((c) => entries[c].solid.length && !L.some((p) => p.club === c));
    const notes = [
      few.length ? `Only a few shots, so a rough idea: ${few.join(', ')}.` : '',
      off.length ? `Not here, with under ${SHAPE.SHOWN} shots that have a curve and an offline number: ${off.join(', ')}.` : ''].filter(Boolean).join(' ');
    return `<div class="sh-say">${say.map((t) => `<p>${esc(t)}</p>`).join('')}</div>
      <div class="chart" id="shapeChart"></div>
      <p class="hint">Averages of solid shots, in yards left or right of the target line. The upright mark is where the ball would finish with no curve, the bar is the curve, and the dot is where it finishes. Tap a club above to see its flights and what to work on.${notes ? ' ' + esc(notes) : ''}</p>`;
  }
  // One club: what it does on average, its flights, how the shots split, and what to work on.
  function shapeOneHtml(p) {
    const y = SHAPE.yards(p), h = shapeHand(), name = plClub(p.club), golf = SHAPE.golfName(p, h), t = SHAPE.title(p);
    const cell = (v, l, cls) => `<span class="sh-n${cls || ''}"><b>${esc(C.fmtRawDir(v))}</b><span>${l}</span></span>`;
    const adv = SHAPE.advice(p), dk = adv && adv.kind ? focusDrillKey({ kind: adv.kind }, p.club) : null, dd = dk ? drillFor(dk) : null, sw = SHAPE.swing(p, h);
    const pct = p.share == null ? null : Math.round(p.share * 20) * 5;
    // too few shots to say why: his other sessions may have more of the club
    const more = adv || statsCtx.sc.id === 'all' ? null : shapeRecent().find((q) => q.club === p.club && q.n > p.n);
    return `<div class="sh-one">
      <div class="sh-top">
        <h3 class="sh-title">${esc(cap(name))}: ${esc(t.charAt(0).toLowerCase() + t.slice(1))}</h3>
        <p class="sh-sub">${esc([golf, plural(p.n, 'solid shot')].filter(Boolean).join(' · '))}</p>
        <div class="sh-eq" aria-hidden="true">${cell(y.start, 'Starts')}<span class="sh-op">+</span>${cell(y.curve, 'Curves')}<span class="sh-op">=</span>${cell(y.finish, 'Finishes', ' end')}</div>
        <p>${esc(SHAPE.sentence(p, name))}</p>
      </div>
      <div class="sh-pic"><div class="chart" id="shapeChart"></div>
        <p class="hint">Seen from above and stretched sideways, in yards. Thin lines: each solid shot, to where it stopped. Bold: the average. Dashed: the average with no curve. Shaded: a 30-yard fairway.</p></div>
      <div class="sh-rest">
        <h4 class="cc-sub">Shot by shot</h4>
        <div role="img" aria-label="${esc(shapeCounts(p))}">${shapeRow('Starts', p.starts)}${shapeRow('Curves', p.curves)}</div>
        <p class="hint">L: left. R: right. Grey: near the line, or nearly straight.</p>
        <h4 class="cc-sub">${adv && !adv.kind ? 'On line' : 'What sends it off line'}</h4>
        ${adv && adv.kind && pct != null ? `<div class="sh-split" role="img" aria-label="About ${pct}% the start line and ${100 - pct}% the curve"><span class="sh-parts" aria-hidden="true"><span style="flex-grow:${pct}"></span><span class="k" style="flex-grow:${100 - pct}"></span></span><span class="sh-ends" aria-hidden="true"><span>Start line ${pct}%</span><span>Curve ${100 - pct}%</span></span></div>` : ''}
        <p>${adv ? esc(adv.text) : `${SHAPE.CAUSE} or more solid shots will show whether the start line or the curve costs more. There are ${p.n} here.`}${dk === 'strike:1' && adv.kind === 'curve' ? ' The gate drill helps with that too: it has steps for a usual curve and for a hook.' : ''}</p>
        ${dd ? `<button type="button" class="btn ghost small" data-action="goto-tip" data-goto="${esc(dk.split(':')[0])}" data-drill="${esc(dk)}">Drill: ${esc(fillText(dd.name))} →</button>` : ''}
        ${more ? `<button type="button" class="btn ghost small" data-action="shape-recent">Show ${recentWord()} sessions (${plural(more.n, 'shot')})</button>` : ''}
        ${sw ? `<details class="more"><summary>Clubface and swing path</summary><p>Worked out from where it starts and how it curves, not measured: ${esc(sw.text)}</p></details>` : ''}
      </div>
    </div>`;
  }
  // The counts as a bar, left to right, and in words for a screen reader.
  function shapeRow(label, c) {
    const seg = (k, s) => (c[k] ? `<span class="${k}" style="flex-grow:${c[k]}">${c[k]}${s}</span>` : '');
    return `<div class="sh-row" aria-hidden="true"><span class="sh-k">${label}</span><span class="sh-track">${seg('left', ' L')}${seg('mid', '')}${seg('right', ' R')}</span></div>`;
  }
  function shapeCounts(p) {
    return `Of ${plural(p.n, 'solid shot')}, ${p.starts.left} started left, ${p.starts.mid} near the line and ${p.starts.right} right; ${p.curves.left} curved left, ${p.curves.mid} flew nearly straight and ${p.curves.right} curved right.`;
  }
  function drawShape(width) {
    const el = $('#shapeChart'), one = el && shapeSingle();
    if (one) drawShapeOne(el, one, width); else if (el) drawShapeBag(el, statsCtx.shList, width);
  }
  // A chip draws only this card again (its details stay open or shut).
  function renderShapeCard() {
    const card = $('#shapeCard');
    if (!card || !statsCtx) { renderStats(); return; }
    const open = !!$('details.more[open]', card);
    card.innerHTML = shapeCardHtml();
    if (open) { const d = $('details.more', card); if (d) d.open = true; }
    drawShape(measureCharts({ s: '#shapeChart' }).s);
  }
  // A row a club: an upright mark where it starts, a bar for the curve and a dot where it finishes,
  // with the three numbers beside it, or above it on a phone.
  function drawShapeBag(el, L, width) {
    const W = chartWidth(width), narrow = W < 480, top = 34, axisH = 32, rowH = narrow ? 62 : 46;
    // each number's right edge; only the finish when even they don't fit
    const cols = [['Starts', 'start', 142], ['Curves', 'curve', 76], ['Finishes', 'finish', 0]].slice(W < 236 ? 2 : 0).map(([l, k, o]) => ({ l, k, x: W - 4 - o }));
    const padL = narrow ? 14 : 66, padR = narrow ? 14 : 214, H = top + L.length * rowH + axisH;
    const D = Math.max(5, ...L.map((p) => Math.max(Math.abs(p.start), Math.abs(p.finish)))) * 1.08, x = lin(-D, D, padL, W - padR), cx = x(0), g = [];
    cols.forEach((c) => g.push(text('sub', c.x, 20, c.l, 'end')));
    // the scale runs down the chart, or on a phone only through each row's marks, clear of its numbers
    const rowC = (i) => top + i * rowH + (narrow ? rowH - 20 : rowH / 2);
    const down = (cls, v) => { if (!narrow) g.push(line(cls, x(v), top, x(v), H - axisH)); else L.forEach((p, i) => g.push(line(cls, x(v), rowC(i) - 12, x(v), rowC(i) + 12))); };
    ticksFor(-D, D, Math.min(5, tickN(W - padL - padR + 80))).ticks.filter((v) => Math.abs(v) <= D + 1e-6 && v !== 0).forEach((v) => { down('grid', v); g.push(text('tick', x(v), H - 10, C.fmtRawDir(v), 'middle')); });
    down('axis', 0);
    g.push(text('tick', cx, H - 10, '0', 'middle'));
    L.forEach((p, i) => {
      const y0 = top + i * rowH, cy = rowC(i), ty = narrow ? y0 + 24 : cy + 6, y = SHAPE.yards(p), xs = x(p.start), xf = x(p.finish);
      const tip = tipAttr([`${p.club}: ${SHAPE.title(p).toLowerCase()}`, `Starts ${C.fmtRawDir(y.start)}, curves ${C.fmtRawDir(y.curve)}`, `Finishes ${dirU(y.finish, 'yds', 0)} · ${plural(p.n, 'solid shot')}`]);
      g.push(narrow ? text('rowlbl', 4, ty, p.club) : text('rowlbl', padL - 14, ty, p.club, 'end'));
      cols.forEach((c) => g.push(text(c.k === 'finish' ? 'val' : 'num', c.x, ty, C.fmtRawDir(y[c.k]), 'end')));
      g.push(`<g class="pt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" ${barBox(Math.min(xs, xf) - 12, Math.max(xs, xf) + 12, y0 + 4, y0 + rowH - 4)}>` +
        `${line('sh-curve', xs, cy, xf, cy)}${line('sh-start', xs, cy - 12, xs, cy + 12)}<circle class="dot" cx="${f1(xf)}" cy="${f1(cy)}" r="7"/></g>`);
    });
    el.innerHTML = svg(W, H, 'Where each club starts, how it curves and where it finishes, in yards left or right of the target line', g.join(''), 'Tap a row, or use the arrow keys, for its numbers.');
  }
  // One club's flights from above: each solid shot's, thin, to a dot where it stopped; the average,
  // bold, to a cross; and the average's start line, dashed. Sideways is stretched to fill the chart.
  function drawShapeOne(el, p, width) {
    const W = chartWidth(width), padT = 12, padB = 34, padR = 12;
    const far = Math.max(p.total, ...p.rows.map((r) => r.total)), yHi = far * 1.03, yt = ticksFor(0, yHi, 4).ticks.filter((v) => v > 0 && v < yHi * 0.97);
    const padL = Math.ceil(Math.max(...yt.map((v) => textW(C.fmtRaw(v), 16, 450)), 0)) + 14, plotW = Math.max(40, W - padL - padR);
    // the sideways extent: the fairway and every finish (a flight swings out to half its start line at most)
    const xMax = Math.max(16, Math.abs(p.start), ...p.rows.map((r) => Math.max(Math.abs(r.finish), Math.abs(r.start) / 2))) * 1.06;
    const plotH = Math.round(Math.max(260, Math.min(420, W * 1.1))), H = padT + plotH + padB, kx = plotW / (2 * xMax);
    const sx = (v) => padL + (v + xMax) * kx, sy = (v) => padT + (yHi - v) / yHi * plotH, plotB = sy(0), g = [];
    g.push(`<rect class="fair" x="${f1(sx(-15))}" y="${padT}" width="${f1(30 * kx)}" height="${f1(plotB - padT)}"/>`);
    let xs = niceStep(2 * xMax, 4);
    while (xs > xMax * 0.95 && xs > 1) xs /= String(xs)[0] === '5' ? 2.5 : 2;
    while (xs * kx < textW(C.fmtRawDir(-xs), 16) + 10 && xs < xMax) xs *= 2;
    for (let v = -Math.floor(xMax / xs) * xs; v <= xMax + 1e-6; v += xs) {
      const r = Math.round(v * 1000) / 1000;
      if (r !== 0) g.push(line('grid', sx(r), padT, sx(r), plotB));
      g.push(text('tick', sx(r), plotB + 22, C.fmtRawDir(r), 'middle'));
    }
    yt.forEach((v) => g.push(line('grid', padL, sy(v), W - padR, sy(v)), text('tick', padL - 7, sy(v) + 5, C.fmtRaw(v), 'end')));
    g.push(line('target', sx(0), padT, sx(0), plotB));
    // A shot, flight and roll, as one smooth curve: it leaves along its start line and bends evenly
    // to where it stopped, so the gap from the start line's end is its curve, as in the numbers.
    const flight = (r) => `M${f1(sx(0))} ${f1(plotB)}Q${f1(sx(r.start / 2))} ${f1(sy(r.total / 2))} ${f1(sx(r.finish))} ${f1(sy(r.total))}`;
    p.rows.forEach((r) => {
      const y = SHAPE.yards(r), cx = sx(r.finish), cy = sy(r.total);
      const tip = tipAttr([`Starts ${C.fmtRawDir(y.start)}, curves ${C.fmtRawDir(y.curve)}`, `Finishes ${dirU(y.finish, 'yds', 0)} · ${C.fmtRaw(r.shot.carry_yds)} yds carry`, [p.club, r.shot.time].filter(Boolean).join(' · ')]);
      g.push(`<g class="pt sh-shot" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" data-cx="${f1(cx)}" data-cy="${f1(cy)}" data-r="4.5"><path class="sh-fl" d="${flight(r)}"/><circle class="dot" cx="${f1(cx)}" cy="${f1(cy)}" r="4.5"/></g>`);
    });
    // the average, and its start line
    const y = SHAPE.yards(p), ax = sx(p.finish), ay = sy(p.total), a = 9;
    const tip = tipAttr([`Starts ${C.fmtRawDir(y.start)}, curves ${C.fmtRawDir(y.curve)}`, `Finishes ${dirU(y.finish, 'yds', 0)}: the average of ${plural(p.n, 'solid shot')}`]);
    g.push(line('sh-line', sx(0), plotB, sx(p.start), ay));
    g.push(`<path class="sh-avg" d="${flight(p)}"/>`);
    g.push(`<g class="pt avgpt" tabindex="-1" role="img" data-tip="${tip}" aria-label="${tip}" data-cx="${f1(ax)}" data-cy="${f1(ay)}" data-r="${a}">` +
      line('halo', ax - a, ay, ax + a, ay) + line('halo', ax, ay - a, ax, ay + a) + line('avg', ax - a, ay, ax + a, ay) + line('avg', ax, ay - a, ax, ay + a) + '</g>');
    el.innerHTML = svg(W, H, `${C.clubName(p.club, data.clubs)}: every solid shot’s flight seen from above, and the average`, g.join(''));
  }

  // ----- Progress -----
  const TREND_WORDS = { better: ['', 'A little better', 'Better', 'Much better'], worse: ['', 'A little worse', 'Worse', 'Much worse'] };
  function trendIcon(t) {
    const n = t.dir === 'same' ? 0 : t.level;
    if (!n) return '<svg class="tr-ico" viewBox="0 0 14 20" aria-hidden="true"><path d="M2.5 10h9"/></svg>';
    const ys = { 1: [7.5], 2: [4.5, 10.5], 3: [1.5, 7.5, 13.5] }[n], up = t.dir === 'better';
    const d = ys.map((y) => (up ? `M2.5 ${y + 4.5}L7 ${y}L11.5 ${y + 4.5}` : `M2.5 ${y}L7 ${y + 4.5}L11.5 ${y}`)).join('');
    return `<svg class="tr-ico" viewBox="0 0 14 20" aria-hidden="true"><path d="${d}"/></svg>`;
  }
  // Solid contact as the trend wants it: the share, and the counts behind it.
  function solidStat(e) { return { avg: C.solidPct(e), n: C.solidCount(e), of: C.judged(e) }; }
  // Up arrows for better, down arrows for worse; more arrows for a bigger change. A
  // change within the luck of his shots is "about the same".
  // The shot counts behind it are printed under the badge (a tooltip can't show on a phone), and
  // with under 5 shots on either side there's no arrow (C.trend): "Too few to tell".
  function trendBadge(t) {
    if (!t) return '';
    const unsure = t.few && t.dir === 'same';
    const full = t.basis === 'best' ? 'Can’t tell' : unsure ? 'Too few shots to tell' : t.dir === 'same' ? 'About the same' : TREND_WORDS[t.dir][t.level];
    const word = t.basis === 'best' ? 'Can’t tell' : unsure ? 'Too few to tell' : t.dir === 'same' ? 'Same' : t.dir === 'better' ? 'Better' : 'Worse';
    const c = t.counts || [], n = (v) => (C.isNum(v) ? String(v) : 'ranges only');
    const counts = c.length && (C.isNum(c[0]) || C.isNum(c[1])) ? `${t.basis === 'best' ? 'ranges only' : n(c[0])} vs ${plural(C.isNum(c[1]) ? c[1] : 0, 'shot')}` : '';
    return `<span class="trend ${t.dir} l${t.dir === 'same' ? 0 : t.level}">${trendIcon(t)}<span aria-hidden="true">${word}</span><span class="sr">${esc(full)}</span></span>${counts ? `<span class="tr-n">${esc(counts)}</span>` : ''}`;
  }
  function progValue(m, st) {
    if (!st) return { value: '—', sub: 'not recorded' };
    if (st.allMis) return { value: '—', sub: `all ${st.total} were mis-hits` };
    const deg = m.unit === '°';
    if (C.isNum(st.avg)) {
      if (m.dir) { const d = dirSplit(st.avg, 'ft', m.dec); return { value: d.value, unit: d.unit, sub: 'average' }; }
      return { value: C.fmtAvg(m, st.avg) + (deg ? '°' : ''), unit: deg ? '' : m.unit, sub: `average of ${plural(st.n, 'solid shot')}` };
    }
    if (C.isNum(st.min) && C.isNum(st.max)) return { value: C.fmtRange(st.min, st.max, m.dir) + (deg ? '°' : ''), unit: deg ? '' : m.dir ? 'ft' : m.unit, sub: 'recorded range' };
    return { value: '—', sub: '' };
  }
  // Baseline and latest side by side, with the change, for the metric on the chart.
  function progKpis(P, m, word) {
    if (P.rows.length < 2 || !P.baseline || !P.latest || P.baseline === P.latest) return '';
    const b = P.baseline, l = P.latest, since = `since ${C.fmtDate(b.session.date, { short: true })}`;
    word = word || 'Baseline';
    const lb = (word, r) => `${word} · ${whenOf(r.session)}`;
    if (m.key === C.SOLID_METRIC.key) {
      const pa = C.solidPct(b.entry), pl = C.solidPct(l.entry);
      const v = (pc, e) => (pc == null ? { value: '—', sub: e.shots.length ? 'no carry to judge by' : 'ranges only' } : { value: C.roundHalfEven(pc, 0) + '%', meter: pc, sub: `${C.solidCount(e)} of ${C.judged(e)}` });
      const t = pa != null && pl != null ? C.trend('solid_pct', solidStat(b.entry), solidStat(l.entry)) : null;
      const extra = t ? trendBadge(t) + `<span class="kpi-s">${esc(C.fmtSigned(C.roundHalfEven(pl, 0) - C.roundHalfEven(pa, 0), 0))} points ${since}</span>` : '';
      return `<div class="kpis">${kpi(Object.assign({ label: lb(word, b) }, v(pa, b.entry)))}${kpi(Object.assign({ label: lb('Latest', l), html: extra }, v(pl, l.entry)))}</div>`;
    }
    const a = C.metricStat(b.entry, m.key), c = C.metricStat(l.entry, m.key);
    const t = C.trend(m.key, a, c, { window: C.launchWindow(P.club || ui.progClub, data.equipment) });
    let change = '';
    if (!m.dir && a && c && C.isNum(a.avg) && C.isNum(c.avg) && !a.summaryOnly && !c.summaryOnly) {
      const txt = C.fmtSigned(c.avg - a.avg, m.dec);
      change = `${txt}${m.unit === '°' ? '°' : ' ' + m.unit} ${since}`;
    }
    const extra = trendBadge(t) + (change ? `<span class="kpi-s">${esc(change)}</span>` : '');
    return `<div class="kpis">${kpi(Object.assign({ label: lb(word, b) }, progValue(m, a)))}${kpi(Object.assign({ label: lb('Latest', l), html: extra }, progValue(m, c)))}</div>`;
  }
  // What Progress sets the latest beside: the baseline, the previous session, or the first one with
  // shots (5 or more when there is one). By default the baseline, unless it kept only ranges (Dad's
  // Aug 9): then the first with shots, since ranges can't say better or worse. Choices that are the
  // same session as one before them are left out.
  function progCompare(P) {
    const all = [['base', P.baseline, 'Baseline'], ['prev', P.prev, 'Previous'], ['first', P.first, 'First']], opts = [];
    all.forEach(([id, row, word]) => {
      if (!row || row === P.latest) return;
      const same = opts.find((o) => o.row === row);
      if (same) same.alias.push(id); else opts.push({ id, row, word, alias: [id] });
    });
    const rangesBase = !!P.baseline && !P.baseline.entry.shots.length;
    let pick = opts.find((o) => o.alias.indexOf(ui.progCmp) >= 0);
    const auto = !pick;
    if (!pick) pick = (rangesBase && opts.find((o) => o.alias.indexOf('first') >= 0)) || opts[0] || null;
    return { opts, pick, auto, rangesBase };
  }
  // "Nov 22", or "Aug 2026" for a session whose date is only roughly known.
  function whenOf(x) {
    const m = /^(\d{4})-(\d{2})/.exec((x && x.date) || '');
    return dateApprox(x) && m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : C.fmtDate(x && x.date, { short: true });
  }
  // ----- Progress: the trend over time (C.trendOver), for every club and for the one picked -----
  const OVER_WORDS = { better: ['', 'Improving a little', 'Improving', 'Improving a lot'], worse: ['', 'Slipping a little', 'Slipping', 'Slipping a lot'] };
  // Unclear: a wavy line (the change might be real, but the shots vary too much to tell yet).
  const UNCLEAR_ICO = '<svg class="tr-ico" viewBox="0 0 14 20" aria-hidden="true"><path d="M1.8 11.2C3.4 8.4 5.2 8.4 7 11.2S10.6 14 12.2 11.2"/></svg>';
  // Up arrows improving, down arrows slipping, a dash flat; none for a metric with no better or worse.
  function overBadge(T) {
    if (!T || !T.line || !T.dir) return '';
    const unclear = T.dir === 'same' && T.unclear;
    const word = T.crossed ? 'Overshot' : unclear ? 'Unclear' : T.dir === 'same' ? 'Flat' : T.dir === 'better' ? 'Improving' : 'Slipping';
    const full = T.crossed ? `Overshot: from ${T.crossed === 'down' ? 'above' : 'below'} the launch window to ${T.crossed === 'down' ? 'below' : 'above'} it`
      : unclear ? 'Unclear: your shots vary too much to tell yet' : T.dir === 'same' ? 'Flat: no real change' : OVER_WORDS[T.dir][T.level];
    return `<span class="trend ${T.dir} l${T.level}">${unclear ? UNCLEAR_ICO : trendIcon(T)}<span aria-hidden="true">${word}</span><span class="sr">${esc(full)}</span></span>`;
  }
  function overWord(T) {
    if (!T.line) return 'one session so far';
    if (!T.dir) return 'no verdict';
    if (T.crossed) return `overshot, from ${T.crossed === 'down' ? 'above' : 'below'} the launch window to ${T.crossed === 'down' ? 'below' : 'above'} it`;
    if (T.dir === 'same') return T.unclear ? 'unclear, your shots vary too much to tell yet' : 'flat';
    return OVER_WORDS[T.dir][T.level].toLowerCase();
  }
  // What the trend is of: for curve and offline, how far the shots finish from the line (no side).
  function overWhat(m) {
    return m.key === C.SOLID_METRIC.key ? 'solid contact' : m.key === 'curve_ft' ? 'how much it bends'
      : m.key === 'offline_ft' ? 'how far off the line' : m.label.toLowerCase();
  }
  // Its numbers: whole yards, feet, mph and percent; degrees and seconds to a tenth.
  function overDec(m) { return m.key === C.SOLID_METRIC.key || m.dir || /^(yds|ft|mph|rpm)$/.test(m.unit || '') ? 0 : m.dec; }
  function overUnit(m) { return m.key === C.SOLID_METRIC.key ? '%' : m.dir ? 'ft' : m.unit || ''; }
  function overNum(m, v) {
    if (!C.isNum(v)) return '—';
    const s = C.fmtNum(v, overDec(m)), u = overUnit(m);
    return u === '%' || u === '°' ? s + u : u ? s + ' ' + u : s;
  }
  // The change along the line, short: "+6 yds", "+1 yd", "+5 points", "+1.2°"; for curve and
  // offline, which way it went: "3 ft closer", "2 ft less bend".
  function overChange(m, d) {
    if (!C.isNum(d)) return '';
    const dec = overDec(m), r = C.roundHalfEven(d, dec), one = Math.abs(r) === 1;
    if (m.dir) {
      const n = C.fmtNum(Math.abs(r), dec);
      if (!r) return `±${n} ft`;
      return m.key === 'curve_ft' ? `${n} ft ${r < 0 ? 'less' : 'more'} bend` : `${n} ft ${r < 0 ? 'closer' : 'farther'}`;
    }
    const s = C.fmtSigned(d, dec), u = overUnit(m);
    if (m.key === C.SOLID_METRIC.key) return `${s} ${one ? 'point' : 'points'}`;
    if (u === '°') return s + '°';
    if (u === 'yds') return `${s} ${one ? 'yd' : 'yds'}`;
    return u ? `${s} ${u}` : s;
  }
  // The same, as a sentence's start: "9 ft closer to the line on average".
  function overPhrase(m, d) {
    if (!m.dir) return overChange(m, d);
    const r = C.roundHalfEven(d, 0), n = C.fmtNum(Math.abs(r), 0);
    if (m.key === 'curve_ft') return !r ? 'About the same bend on average' : `${n} ft ${r < 0 ? 'less' : 'more'} bend on average`;
    return !r ? 'About as close to the line on average' : `${n} ft ${r < 0 ? 'closer to' : 'farther off'} the line on average`;
  }
  // The scale: at least twice the change that counts as "a lot" (C.TREND's last step), so a
  // change too small to matter looks small, and a flat trend looks flat.
  function overDomain(T, key, win) {
    const ys = T.points.map((p) => p.y).concat(T.line ? [T.line.y0, T.line.y1] : []);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const t = C.TREND[key], mid = (lo + hi) / 2;
    const need = !t ? Math.max(Math.abs(mid) * 0.15, 1) : t.better === 'line' ? 2 * t.steps[2] * Math.max(mid, 3) : 2 * t.steps[2] * (t.rel ? Math.abs(mid) : 1);
    if (hi - lo < need) { lo = mid - need / 2; hi = mid + need / 2; }
    const pad = (hi - lo) * 0.1;
    lo -= pad; hi += pad;
    // launch: the club's window is in view when it's near
    if (win && win[0] - hi < (hi - lo) && lo - win[1] < (hi - lo)) { lo = Math.min(lo, win[0] - 0.5); hi = Math.max(hi, win[1] + 0.5); }
    if (key === C.SOLID_METRIC.key) { if (lo < 0) { hi -= lo; lo = 0; } if (hi > 100) { lo = Math.max(0, lo - (hi - 100)); hi = 100; } }
    else if (t && t.better === 'line' && lo < 0) { hi -= lo; lo = 0; }
    return { lo, hi };
  }
  // A trend line kept within lo..hi (solid contact can't pass 100% or go under 0): its part inside.
  function clipLine(L, lo, hi) {
    if (L.y0 === L.y1) return L;
    const at = (v) => L.d0 + (L.d1 - L.d0) * (v - L.y0) / (L.y1 - L.y0);
    const end = (d, v) => (v > hi ? [at(hi), hi] : v < lo ? [at(lo), lo] : [d, v]);
    const a = end(L.d0, L.y0), b = end(L.d1, L.y1);
    return { d0: a[0], y0: a[1], d1: b[0], y1: b[1] };
  }
  const shownLine = (T, key) => (key === C.SOLID_METRIC.key ? clipLine(T.line, 0, 100) : T.line);
  // One club's trend, small: its sessions' dots and the line through them, no axes (the row has the
  // numbers). The latest dot is a little bigger.
  function sparkSvg(T, key, W, H) {
    const P = T.points, pad = 7;
    if (!P.length) return '';
    const dom = overDomain(T, key), y = lin(dom.lo, dom.hi, H - pad, pad);
    const x = T.line ? lin(T.line.d0, T.line.d1, pad, W - pad) : () => W / 2;
    const g = [];
    if (T.line) { const L = shownLine(T, key); g.push(`<line class="tline ${T.dir || 'none'}" x1="${f1(x(L.d0))}" y1="${f1(y(L.y0))}" x2="${f1(x(L.d1))}" y2="${f1(y(L.y1))}"/>`); }
    P.forEach((p, i) => { const end = i === P.length - 1; g.push(`<circle class="dot" cx="${f1(x(p.day))}" cy="${f1(y(p.y))}" r="${end ? 5 : 4}"/>`); });
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">${g.join('')}</svg>`;
  }
  const nb = (s) => String(s).replace(/ /g, ' ');
  // "12 ft off", "8 ft bend": a club's latest number, for curve and offline with what it is.
  function overNow(m, v) { return overNum(m, v) + (m.key === 'offline_ft' ? ' off' : m.key === 'curve_ft' ? ' bend' : ''); }
  // Every club's trend for the metric on the chart: its line, latest number and verdict. A club
  // with no session of 5 or more shots for it isn't listed; one with a single session gets one line.
  function progAllCard(list, m, club) {
    const rows = list.filter((x) => x.T.points.length);
    if (!rows.length) return '';
    const noVerdict = !C.TREND[m.key];
    return `<div class="card" id="progAllCard"><h3 class="card-title">Every club: ${esc(overWhat(m))}</h3>
      <p class="hint" style="margin-top:0">Each club’s last ${C.TREND_SPAN} sessions with ${C.PROGRESS_MIN} or more shots, oldest to newest, and the line that fits them.${noVerdict ? ' Higher isn’t always better here, so there’s no verdict.' : ''} Tap a club to see it below.</p>
      <ul class="tr-list">${rows.map(({ club: c, T }) => {
        const last = T.points[T.points.length - 1], chg = T.line ? overChange(m, T.change) : '';
        const name = `${c}: ${overWord(T)}. Latest ${overNow(m, last.y)}${chg ? `; ${chg} along the trend` : ''}.`;
        const head = `<span class="tr-head"><span class="tr-club">${esc(c)}</span> <span class="tr-now">${esc(nb(overNow(m, last.y)))}</span></span>`;
        const btn = (cls, body) => `<li><button type="button" class="tr-row${cls}" data-action="prog-trend" data-club="${esc(c)}" aria-pressed="${c === club}" aria-label="${esc(name)}">${body}</button></li>`;
        if (!T.line) return btn(' one', `${head}<span class="tr-v"><span class="tr-one">${T.points.length > 1 ? `${plural(T.points.length, 'session')}, 1 day` : '1 session'}</span></span>`);
        return btn('', `${head}<span class="tr-v">${overBadge(T)}</span><span class="tr-spark" data-club="${esc(c)}"></span><span class="tr-chg">${esc(nb(chg))}</span>`);
      }).join('')}</ul></div>`;
  }
  // The picked club's trend: what the line says, the chart, and how to read it. win: the club's
  // launch window.
  function progTrendCard(T, m, club, win) {
    const solid = m.key === C.SOLID_METRIC.key, n = T.points.length, of = solid ? 'shots' : 'solid shots';
    let lead = '';
    if (!n) lead = `<p class="note">No session with ${C.PROGRESS_MIN} or more ${of} of the ${esc(club)} for this yet.</p>`;
    else if (!T.line) lead = n > 1 ? `<p class="note">${plural(n, 'session')} with ${C.PROGRESS_MIN} or more ${of} of the ${esc(club)} so far, all on ${esc(whenOf(T.points[0].session))}. The trend line shows up after a session on another day.</p>`
      : `<p class="note">One session with ${C.PROGRESS_MIN} or more ${of} of the ${esc(club)} so far. The trend line shows up after the next one.</p>`;
    else {
      const span = `from ${whenOf(T.points[0].session)} to ${whenOf(T.points[n - 1].session)}, over ${n} sessions`;
      // launch: which way it went from the club's window, or that it stayed inside it
      const launch = m.key === 'launch_deg' && win, inside = (y) => y >= win[0] && y <= win[1];
      const stayed = launch && T.dir === 'same' && inside(T.line.y0) && inside(T.line.y1);
      const way = launch && T.dir && T.dir !== 'same' ? `, ${T.dir === 'better' ? 'toward' : 'away from'} this club’s launch window` : '';
      const says = overPhrase(m, T.change) + (m.dir ? ', ' : ' ') + span + way;
      const txt = !T.dir ? `${says}. Higher isn’t always better, so there’s no verdict.`
        : T.crossed ? `${says}: from ${T.crossed === 'down' ? 'above' : 'below'} this club’s launch window right past it to ${T.crossed === 'down' ? 'below' : 'above'} it.`
        : T.dir !== 'same' ? `${says}.`
        : stayed ? `${says}, inside this club’s launch window throughout.`
        : T.unclear ? `${says}, but your shots vary too much to tell that from luck yet.`
        : T.sig ? `${says}: too small to matter.` : `${says}: within your usual ups and downs.`;
      lead = `<div class="tr-lead">${overBadge(T)}<span class="tr-say">${esc(txt)}</span></div>`;
    }
    const off = (why) => T.left.filter((x) => x.why === why).map((x) => whenOf(x.session));
    const ranges = off('ranges'), few = off('few'), blind = off('blind'), isnt = (a) => (a.length === 1 ? 'it isn’t' : 'they aren’t');
    const devices = Array.from(new Set(T.points.map((p) => C.shortDevice(p.session.device))));
    const notes = [T.older ? `It shows your last ${C.TREND_SPAN} of ${T.older + n} sessions.` : '',
      few.length ? `${andList(few)} had under ${C.PROGRESS_MIN} ${of} of it, so ${isnt(few)} on the chart.` : '',
      ranges.length ? `${andList(ranges)} kept only ranges, so ${isnt(ranges)} on the chart.` : '',
      blind.length ? `${andList(blind)} had no carry or launch to judge the strike by, so ${isnt(blind)} on the chart.` : '',
      devices.length > 1 ? `These sessions mix ${andList(devices)}, which measure a little differently.` : ''].filter(Boolean).join(' ');
    const dot = solid ? 'share of solid shots' : m.key === 'curve_ft' ? 'average bend, from its solid shots'
      : m.key === 'offline_ft' ? 'average distance off the line, from its solid shots' : 'average, from its solid shots';
    return `<div class="card" id="progTrendCard"><h3 class="card-title">${esc(club)}: ${esc(overWhat(m))}${m.dir ? ',' : ''} over time</h3>${lead}<div class="chart" id="progTrend"></div>
      ${n ? `<p class="hint">Dots: each session’s ${dot}. Line: the trend through them.${m.key === 'launch_deg' ? ' Shaded: this club’s launch window.' : ''}${notes ? ' ' + esc(notes) : ''}</p>
      ${T.line ? `<details class="more"><summary>How the trend works</summary><p class="hint">The line is the straight one that fits your last ${C.TREND_SPAN} sessions best, each counted by how sure its number is (more shots and a tighter spread count for more). It reads Improving or Slipping only when the change along it is bigger than luck could make, judging by your shots’ spread and how much your sessions vary from one day to the next, so one good or bad day doesn’t make a trend. Unclear: the change might be real, but your shots vary too much to tell yet. Flat: no real change either way.${m.key === 'launch_deg' ? ' Overshot: launch went right past this club’s window, from one side of it to the other.' : ''}${C.TREND[m.key] ? '' : ' Higher isn’t always better for this one, so it gets no verdict.'}${m.key === 'launch_deg' ? ' Launch counts as improving when it moves toward this club’s window.' : ''} Sessions with under ${C.PROGRESS_MIN} ${of} of the club, and ones that kept only ranges, aren’t on it.</p></details>` : ''}` : ''}</div>`;
  }
  function drawTrend(el, T, m, width, win) {
    if (!el) return;
    const P = T.points;
    if (!P.length) { el.innerHTML = ''; return; }
    const solid = m.key === C.SOLID_METRIC.key;
    const W = chartWidth(width), top = 14, axisH = 40, padR = 16, plotH = W < 300 ? 150 : 170, H = top + plotH + axisH;
    const dom = overDomain(T, m.key, win);
    const t = ticksFor(dom.lo, dom.hi, W < 300 ? 3 : 4, /^(yds|ft|mph|rpm|%)$/.test(overUnit(m)) ? 1 : 0);
    // the unit on every tick for % and degrees, else on the top one ("95 yds")
    const u = overUnit(m), top1 = t.ticks[t.ticks.length - 1];
    const tick = (v) => C.fmtRaw(v) + (u === '%' || u === '°' ? u : u && v === top1 ? ' ' + u : '');
    const padL = Math.ceil(Math.max(...t.ticks.map((v) => textW(tick(v), 16, 450)))) + 16;
    const y = lin(t.lo, t.hi, top + plotH, top), x0 = padL + 14, x1 = W - padR - 14;
    const x = T.line ? lin(T.line.d0, T.line.d1, x0, x1) : () => (x0 + x1) / 2;
    const g = [];
    if (win) {
      const a = Math.max(win[0], t.lo), b = Math.min(win[1], t.hi);
      if (b > a) g.push(`<rect class="fair" x="${f1(padL)}" y="${f1(y(b))}" width="${f1(W - padR - padL)}" height="${f1(y(a) - y(b))}"/>`);
    }
    t.ticks.forEach((v) => { g.push(line('grid', padL, y(v), W - padR, y(v))); g.push(text('tick', padL - 8, y(v) + 5, tick(v), 'end')); });
    g.push(line('axis', padL, top + plotH, W - padR, top + plotH));
    // the sessions' dates along the bottom, as many as fit; the first and last always
    const kept = [];
    P.forEach((p, i) => {
      const s = whenOf(p.session), w = textW(s, 16, 450), cx = Math.max(w / 2, Math.min(W - w / 2, x(p.day)));
      const box = { s, cx, l: cx - w / 2, r: cx + w / 2, last: i === P.length - 1 };
      while (box.last && kept.length > 1 && kept[kept.length - 1].r + 10 > box.l) kept.pop();
      if (!kept.length || kept[kept.length - 1].r + 10 <= box.l) kept.push(box);
    });
    kept.forEach((b) => g.push(text('tick', b.cx, H - 12, b.s, 'middle')));
    if (T.line) { const L = shownLine(T, m.key); g.push(`<line class="tline ${T.dir || 'none'}" x1="${f1(x(L.d0))}" y1="${f1(y(L.y0))}" x2="${f1(x(L.d1))}" y2="${f1(y(L.y1))}"/>`); }
    const fitted = (d) => { const v = T.line.y0 + (T.line.y1 - T.line.y0) * (d - T.line.d0) / (T.line.d1 - T.line.d0); return solid ? Math.max(0, Math.min(100, v)) : v; };
    P.forEach((p) => {
      const s = p.session, when = dateApprox(s) ? whenOf(s) : C.fmtDate(s.date);
      const what = solid ? ' solid contact' : m.key === 'offline_ft' ? ' off the line on average' : m.key === 'curve_ft' ? ' of bend on average' : ' average';
      const tip = tipAttr([overNum(m, p.y) + what,
        `${when} · ${C.shortDevice(s.device)} · ${solid ? `${Math.round(p.y * p.n / 100)} of ${plural(p.n, 'shot')}` : plural(p.n, 'solid shot')}`,
        T.line ? `The trend line here: ${overNum(m, fitted(p.day))}` : '']);
      g.push(dotMark(x(p.day), y(p.y), 6, tip, ''));
    });
    el.innerHTML = svg(W, H, `${ui.progClub} ${solid ? 'solid contact' : m.label.toLowerCase()} over time`, g.join(''));
  }
  function renderProgress() {
    const el = $('#view-progress');
    const hit = C.sortClubs(Object.keys(C.clubData(data.sessions)));
    if (!data.sessions.length || !hit.length) { el.innerHTML = emptyState(); return; }
    const PF = {}, metricsOf = (P) => (P.rows.some((r) => r.entry.shots.length) ? [C.SOLID_METRIC] : [])
      .concat(C.METRICS.filter((m) => P.rows.some((r) => C.metricStat(r.entry, m.key))));
    hit.forEach((c) => { PF[c] = C.progressFor(data.sessions, c, data.baseline_session_id); });
    // a club hit only with half swings (the wedge matrix's) has nothing to follow here
    const clubs = hit.filter((c) => metricsOf(PF[c]).length);
    if (!clubs.length) {
      el.innerHTML = `<div class="card"><p class="note">Progress follows your full swings, and so far your sessions have only half swings (the wedge swings are in Practice’s wedge matrix). It shows up after a session of full swings.</p></div>${progBestsHtml()}${yrHtml()}${progLogHtml()}`;
      return;
    }
    if (clubs.indexOf(ui.progClub) < 0) ui.progClub = clubs.find((c) => PF[c].rows.length >= 2) || clubs[0];
    const club = ui.progClub;
    const P = PF[club];
    const metrics = metricsOf(P);
    if (!metrics.some((m) => m.key === ui.progMetric)) ui.progMetric = metrics.some((m) => m.key === 'carry_yds') ? 'carry_yds' : metrics[0].key;
    const m = metrics.find((x) => x.key === ui.progMetric);
    // the trend over time: this club's, and every club's for the same metric
    const overOf = (c) => C.trendOver(PF[c].rows, m.key, { window: C.launchWindow(c, data.equipment) });
    const allT = clubs.map((c) => ({ club: c, T: overOf(c) })), T = allT.find((x) => x.club === club).T;
    const base = baselineSession();
    const rangeOnly = P.rows.filter((r) => !r.entry.shots.length).map((r) => C.fmtDate(r.session.date));
    const cmp = progCompare(P), pk = cmp.pick, PC = pk ? Object.assign({}, P, { baseline: pk.row }) : P;
    const day = (r) => whenOf(r.session);
    const cmpSeg = cmp.opts.length > 1 ? `<span class="label" id="progCmpL" style="margin-top:6px">Compare with</span>
        <div class="seg prog-cmp" role="group" aria-labelledby="progCmpL">${cmp.opts.map((o) => `<button type="button" data-action="prog-cmp" data-cmp="${o.id}" aria-pressed="${o === pk}">${esc(o.word)} · ${esc(day(o.row))}</button>`).join('')}</div>` : '';
    // his year in a picture comes first at the turn of the year, when it's wanted
    const year = yrHtml(), first = /-(12|01)-/.test(todayISO());
    el.innerHTML = `
      ${first ? year : ''}
      <div class="filters">
        <span class="label">Club</span>
        <div class="chips" role="group" aria-label="Club">${clubs.map((c) => {
          // a club with nothing to compare yet says so on its chip
          const one = !progCompare(PF[c]).pick;
          return `<button class="chip${one ? ' one' : ''}" data-action="prog-club" data-club="${esc(c)}" aria-pressed="${c === club}">${esc(c)}${one ? '<span class="chip-n">1 session</span>' : ''}</button>`;
        }).join('')}</div>
        <label for="progMetric" style="margin-top:6px">Metric</label>
        <select id="progMetric" data-change="prog-metric">${metrics.map((x) => `<option value="${x.key}"${x.key === m.key ? ' selected' : ''}>${esc(x.label)}${x.key === C.SOLID_METRIC.key ? ' %' : ''}</option>`).join('')}</select>
        ${cmpSeg}
      </div>
      ${progAllCard(allT, m, club)}
      ${progTrendCard(T, m, club, C.launchWindow(club, data.equipment))}
      ${pk && cmp.auto && cmp.rangesBase && pk.id !== 'base' ? `<p class="note" style="margin-bottom:14px">The ${esc(C.fmtDate(P.baseline.session.date))} baseline kept only ranges, which can’t say better or worse, so this compares your latest with ${pk.id === 'first' ? 'your first session with shots' : 'your previous session'} (${esc(day(pk.row))}). Pick Baseline to set the ranges side by side.</p>` : ''}
      ${pk && pk.id === 'base' && P.fallback && P.baseline ? `<p class="note" style="margin-bottom:14px">${base ? `The ${esc(C.fmtDate(base.date))} baseline has no ${esc(club)}, so` : 'No baseline session is set, so'} the first ${esc(club)} session (${esc(C.fmtDate(P.baseline.session.date))}) is its baseline.</p>` : ''}
      ${pk && P.latest && typeof pk.row.session.equipment === 'string' && pk.row.session.equipment && pk.row.session.equipment !== P.latest.session.equipment
        ? `<p class="note" style="margin-bottom:14px">The ${esc(C.fmtDate(pk.row.session.date))} session was hit with ${esc(pk.row.session.equipment)}, so some of the change since then is the clubs, not just the swing.</p>` : ''}
      ${pk && P.latest && C.shortDevice(pk.row.session.device) !== C.shortDevice(P.latest.session.device)
        ? `<p class="note" style="margin-bottom:14px">${esc(C.shortDevice(pk.row.session.device))} (${esc(whenOf(pk.row.session))}) and ${esc(C.shortDevice(P.latest.session.device))} (${esc(whenOf(P.latest.session))}) measure a little differently, so some of the change may be the device, not just your swing.</p>` : ''}
      ${pk && P.latest && C.tempGap(pk.row.session, P.latest.session, whenOf(pk.row.session), whenOf(P.latest.session)) ? `<p class="note" style="margin-bottom:14px">${esc(C.tempGap(pk.row.session, P.latest.session, whenOf(pk.row.session), whenOf(P.latest.session)))}</p>` : ''}
      <div class="card"><h3 class="card-title">${esc(club)}: ${esc(m.label.toLowerCase())}${m.key === C.SOLID_METRIC.key ? ' %' : ''} by session</h3>${pk ? progKpis(PC, m, pk.word) : ''}<div class="chart" id="progChart"></div>
        <p class="hint">${m.key === C.SOLID_METRIC.key ? `Share of shots that weren’t likely mis-hits${P.rows.some((r) => r.entry.outliers.length) ? ' (outliers count as solid)' : ''}.` : `Bar: lowest to highest. Dot and number: average. Solid shots only${P.rows.some((r) => r.entry.outliers.length) ? ', leaving out outliers' : ''}.`}${m.dir ? ' Feet; L = left, R = right.' : ''}${rangeOnly.length ? ` ${esc(rangeOnly.join(', '))} recorded ranges only, so ${rangeOnly.length > 1 ? 'their' : 'its'} numbers include any mis-hits and ${rangeOnly.length > 1 ? 'their' : 'its'} solid-contact rate is unknown.` : ''}</p></div>
      ${P.rows.length < 2 || !pk
        ? `<div class="card"><p class="note">${P.rows.length < 2 ? `Only one session with the ${esc(club)} so far.` : `Only one session with ${C.PROGRESS_MIN} or more shots of the ${esc(club)} so far.`} Progress shows up after the next one.</p></div>`
        : `<h2>Since ${esc(C.fmtDate(pk.row.session.date))}</h2><div class="card">${progTable(PC, pk.word)}</div>`}
      ${progBestsHtml()}
      ${first ? '' : year}
      ${progLogHtml()}
    `;
    // measure every chart first, then draw them, so the page is laid out once
    const w = measureCharts({ p: '#progChart', t: '#progTrend' });
    const sparks = $$('.tr-spark', el).map((s) => ({ s, w: Math.floor(s.getBoundingClientRect().width) }));
    drawTrend($('#progTrend'), T, m, w.t, m.key === 'launch_deg' ? C.launchWindow(club, data.equipment) : null);
    sparks.forEach(({ s, w: sw }) => { const x = allT.find((a) => a.club === s.dataset.club); if (x && sw > 0) s.innerHTML = sparkSvg(x.T, m.key, sw, 44); });
    drawProgress($('#progChart'), P, m.key, w.p);
  }
  // ----- Progress: his personal bests, over every session (js/goals.js) -----
  function progBestsHtml() {
    const B = GG ? GG.bests(data.sessions) : null;
    if (!B) return '';
    const when = (x) => whenOf(x.session);
    const tiles = [
      B.run ? kpi({ label: 'Longest run', value: String(B.run.v), unit: 'in a row', sub: `Solid and on line, ${when(B.run)}` }) : '',
      B.line ? kpi({ label: 'Straightest day', value: C.roundHalfEven(B.line.v, 0) + '%', sub: `${B.line.n} of ${B.line.of} on line, ${when(B.line)}` }) : '',
      B.solid ? kpi({ label: 'Best contact', value: C.roundHalfEven(B.solid.v, 0) + '%', sub: `${B.solid.n} of ${B.solid.of} solid, ${when(B.solid)}` }) : '',
      B.combine ? kpi({ label: 'Best combine', value: String(B.combine.v), unit: 'of 100', sub: when(B.combine) }) : ''
    ].concat(SG ? SG.KINDS.map((k) => SG.testOf(k).bands.map((b) => {
      const top = SG.best(data.tests, k, b);
      return top ? kpi({ label: k === 'chip' ? 'Best chipping, within 5 ft' : `Best putting, ${b.name}`, value: Math.round(top.pct) + '%', sub: `${top.made} of ${top.of}, ${C.fmtDate(top.t.date, { short: true })}, ${sgPlace(top.t)}` }) : '';
    })).flat() : []).filter(Boolean);
    const clubs = C.sortClubs(Object.keys(B.clubs).filter((c) => B.clubs[c].carry || B.clubs[c].speed));
    if (!tiles.length && !clubs.length) return '';
    const cell = (b) => (b ? `<td><span class="v">${C.roundHalfEven(b.v, 0)}</span><span class="r">${esc(when(b))}</span></td>` : '<td>—</td>');
    return `<h2 id="bestSection">Personal bests</h2>
      <div class="card">
        ${tiles.length ? `<div class="kpis four pb-kpis">${tiles.join('')}</div>` : ''}
        ${clubs.length ? `<div class="table-wrap"><table class="matrix pb-t"><thead><tr><th scope="col">Club</th><th scope="col">Longest carry<span class="u">yds</span></th><th scope="col">Fastest ball<span class="u">mph</span></th></tr></thead>
          <tbody>${clubs.map((c) => `<tr><th scope="row" title="${esc(C.clubName(c, data.clubs))}">${esc(c)}</th>${cell(B.clubs[c].carry)}${cell(B.clubs[c].speed)}</tr>`).join('')}</tbody></table></div>` : ''}
        <p class="hint">From solid, full swings: likely mis-hits, outliers and half swings don’t count. Straightest day and best contact need a day of ${GG.BEST_DAY} full swings or more.</p>
      </div>`;
  }
  // ----- Progress: his year as one picture, to text (js/year.js) -----
  // The picture's made when he asks, and shown before it's shared. yrPic: the one made here, { key (what
  // it says, so one with old numbers goes), url, blob, file, name }, or { key, bad } when it couldn't be.
  let yrPic = null;
  function yrNow() {
    const list = YR ? YR.years(data.sessions) : [], today = todayISO(), year = list.indexOf(ui.year) >= 0 ? ui.year : YR && YR.pick(list, today);
    const R = year ? YR.of(data.sessions, year, logRounds()) : null;
    if (!R) return null;
    const asOf = +today.slice(0, 4) === year ? today : '', alt = YR.alt(R, playerName(), data.clubs);
    return { list, R, asOf, alt, key: [alt, R.map.length, asOf].join('|') };
  }
  function yrHtml() {
    const y = yrNow();
    return y ? `<h2 id="yearSection">Your ${y.R.year}</h2><div class="card yr" id="yrCard">${yrCardHtml(y)}</div>` : '';
  }
  function yrCardHtml(y) {
    const R = y.R, pic = yrPic && yrPic.key === y.key ? yrPic : null, can = pic && pic.file && navigator.canShare && navigator.canShare({ files: [pic.file] });
    return `${y.list.length > 1 ? `<div class="chips" role="group" aria-label="Year">${y.list.map((v) => `<button type="button" class="chip" data-action="yr-year" data-v="${v}" aria-pressed="${v === R.year}">${v}</button>`).join('')}</div>` : ''}
      ${pic && pic.url ? `<img class="yr-pic" src="${pic.url}" alt="${esc(y.alt)}">
        <div class="row-actions">${can ? '<button type="button" class="btn primary" data-action="yr-share">Share</button>' : ''}<button type="button" class="btn ${can ? 'ghost' : 'primary'}" data-action="yr-save">Save it</button></div>`
      : `<p class="note">${esc(plural(R.shots, 'shot'))} in ${esc(YR.when(R))}. Put it in one picture to text: your best run${R.map.length >= YR.MAP_MIN ? ', your longest shot and where the balls finished' : ' and your longest shot'}.</p>
        ${pic ? '<p class="note" role="status">The picture couldn’t be made on this browser.</p>' : ''}
        <div class="row-actions"><button type="button" class="btn primary" data-action="yr-make">Make the picture</button></div>`}
      ${R.bare.length ? `<p class="hint">The shots from ${esc(R.bare.map(whenOf).join(' and '))} weren’t saved one by one, so they aren’t counted.</p>` : ''}`;
  }
  function yrPaint() {
    const box = $('#yrCard'), y = box && yrNow();
    if (y) box.innerHTML = yrCardHtml(y);
  }
  async function yrMake() {
    const y = yrNow(), name = `${playerId}-${y.R.year}.png`, who = playerName(), names = data.clubs;
    if (yrPic && yrPic.url) URL.revokeObjectURL(yrPic.url);
    yrPic = null;
    let made = { key: y.key, bad: true };
    try {
      // its lettering first, or the picture would come out in another typeface
      if (document.fonts && document.fonts.load) await Promise.all(['800 62px Inter', '550 32px Inter'].map((f) => document.fonts.load(f).catch(() => {})));
      const blob = await new Promise((yes) => YR.draw(document.createElement('canvas'), y.R, { who, names, asOf: y.asOf }).toBlob(yes, 'image/png'));
      if (blob) {
        made = { key: y.key, url: URL.createObjectURL(blob), blob, file: null, name };
        try { made.file = new File([blob], name, { type: 'image/png' }); } catch (e) { /* an older browser: save only */ }
      }
    } catch (e) { /* it says so */ }
    yrPic = made;
    yrPaint();
  }
  // ----- Progress: the practice log (range days on a calendar, weeks in a row) -----
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const LOG_OPEN = 2; // months shown; the rest are under "Earlier months"
  // Finished rounds from the Rounds tab's stat book, for the calendar.
  function logRounds() {
    try { return BK ? bkDone(bkState()).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) : []; } catch (e) { return []; }
  }
  function progLogHtml() {
    // a session counts once it has shots (or a screen's ranges): one just made, still empty, doesn't
    const today = todayISO(), t0 = C.dayOf(today), sessions = data.sessions.filter((s) => s && C.dayOf(s.date) != null && (shotCount(s) || C.hasSummary(s)));
    if (!sessions.length) return '';
    const exact = sessions.filter((s) => !dateApprox(s)), rounds = logRounds();
    const balls = (list) => list.reduce((a, s) => a + shotCount(s), 0);
    const st = C.weekStreak(sessions, today);
    const last30 = exact.filter((s) => { const d = C.dayOf(s.date); return d <= t0 && d > t0 - 30; });
    const latest = sessions.slice().sort(C.compareSessions)[sessions.length - 1], first = sessions.slice().sort(C.compareSessions)[0];
    const short = (iso) => C.fmtDate(iso, { short: true }).replace(' ', '\u00a0'), when = (x) => whenOf(x).replace(' ', '\u00a0');
    const weeksSub = st.current
      ? (st.thisWeek ? (st.best > st.current ? `Your best is ${st.best}` : st.current > 1 ? 'Your best yet' : 'Once a week keeps it going') : 'Go by Sunday to keep it going')
      : (st.best > 1 ? `Your best: ${st.best} (${short(st.bestFrom)} to ${short(st.bestTo)})` : 'Once a week starts one');
    const tiles = [
      kpi({ label: 'Last 30 days', value: String(last30.length), unit: last30.length === 1 ? 'session' : 'sessions', sub: last30.length ? `${plural(balls(last30), 'shot')} recorded` : `Last one: ${when(latest)}` }),
      kpi({ label: 'Weeks in a row', value: String(st.current), unit: st.current === 1 ? 'week' : 'weeks', sub: weeksSub }),
      kpi({ label: 'All time', value: String(sessions.length), unit: sessions.length === 1 ? 'session' : 'sessions', sub: `${plural(balls(sessions), 'shot')} since ${when(first)}` })
    ].filter(Boolean);
    // what happened each day, and which months to draw: this one, and any with a session or a round
    const days = {}, rough = {}, months = new Set([today.slice(0, 7)]);
    const dayOfIso = (iso) => days[iso] || (days[iso] = { sessions: [], rounds: [] });
    exact.forEach((s) => { dayOfIso(s.date.slice(0, 10)).sessions.push(s); months.add(s.date.slice(0, 7)); });
    sessions.filter(dateApprox).forEach((s) => { const k = s.date.slice(0, 7); (rough[k] || (rough[k] = [])).push(s); months.add(k); });
    rounds.forEach((r) => { dayOfIso(r.date).rounds.push(r); months.add(r.date.slice(0, 7)); });
    const keys = [...months].filter((k) => k <= today.slice(0, 7)).sort().reverse();
    // newest first, with the empty months between them on one line
    const blocks = [];
    keys.forEach((k, i) => {
      blocks.push({ cal: calMonthHtml(k, days, rough[k], today) });
      const next = keys[i + 1];
      if (!next) return;
      const gap = [];
      for (let y = +k.slice(0, 4), m = +k.slice(5) - 1; ;) {
        m--; if (m < 0) { m = 11; y--; }
        const g = `${y}-${pad2(m + 1)}`;
        if (g <= next) break;
        gap.push(g);
      }
      if (gap.length) blocks.push({ gap: logGapText(gap.reverse()) });
    });
    // the first months open; the rest (and the gap before them) under "Earlier months"
    let shown = 0, cut = blocks.length;
    blocks.forEach((b, i) => { if (b.cal && ++shown === LOG_OPEN) cut = i + 1; });
    const part = (list) => list.map((b) => b.cal || `<p class="cal-gap">${esc(b.gap)}</p>`).join('');
    const earlier = blocks.slice(cut);
    return `<h2 id="logSection">Practice log</h2>
      <div class="card log">
        <div class="kpis four log-kpis">${tiles.join('')}</div>
        <div class="log-cals">${part(blocks.slice(0, cut))}</div>
        ${earlier.length ? `<details class="more"><summary>Earlier months</summary><div class="log-cals">${part(earlier)}</div></details>` : ''}
        <p class="cal-key"><span class="cal-key-i"><span class="cal-key-dot range" aria-hidden="true"></span>Range session</span>${rounds.length ? '<span class="cal-key-i"><span class="cal-key-dot round" aria-hidden="true"></span>Round on the course</span>' : ''}</p>
        <p class="hint">Tap a day to open it${rounds.length ? ' (a range session in Stats, a round in Rounds)' : ' in Stats'}. A week runs Monday to Sunday, and any range session keeps the weeks in a row going. The best run counts solid full swings, one after another, that finished within ${C.GOALS.lineFt / 3} yds of the line; a half swing or the warm-up doesn’t break it.</p>
      </div>`;
  }
  // "No range sessions in October." / "… in September or October." / "… from June to August."
  function logGapText(list) {
    const name = (k, year) => MONTH_NAMES[+k.slice(5) - 1] + (year ? ' ' + k.slice(0, 4) : '');
    const a = list[0], z = list[list.length - 1], yrs = a.slice(0, 4) !== z.slice(0, 4);
    return 'No range sessions ' + (list.length === 1 ? `in ${name(a)}` : list.length === 2 ? `in ${name(a, yrs)} or ${name(z, yrs)}` : `from ${name(a, yrs)} to ${name(z, yrs)}`) + '.';
  }
  // One month, Monday first. A range day is a filled green circle and a round a green ring; each
  // opens it. Sessions with a rough date are counted under the month.
  function calMonthHtml(k, days, rough, today) {
    const y = +k.slice(0, 4), m = +k.slice(5) - 1;
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<td></td>');
    let count = 0, played = 0;
    for (let d = 1; d <= n; d++) {
      const iso = `${k}-${pad2(d)}`, x = days[iso], p = dateParts(iso), now = iso === today ? ' aria-current="date"' : '';
      const cls = ['cal-d', x && x.sessions.length ? 'range' : '', x && x.rounds.length ? 'round' : '', now ? 'today' : ''].filter(Boolean).join(' ');
      if (!x) { cells.push(`<td><span class="${cls}"${now}><span class="cal-dot">${d}</span></span></td>`); continue; }
      count += x.sessions.length; played += x.rounds.length;
      const what = [x.sessions.length ? `${plural(x.sessions.length, 'range session')} (${plural(x.sessions.reduce((a, s) => a + shotCount(s), 0), 'shot')})` : '',
        ...x.rounds.map((r) => `a round at ${r.name}, ${BK.stats([r]).score}`)].filter(Boolean).join(' and ');
      const act = x.sessions.length ? `data-action="prog-day" data-id="${esc(x.sessions[x.sessions.length - 1].id)}"` : `data-action="prog-round" data-id="${esc(x.rounds[0].id)}"`;
      cells.push(`<td><button type="button" class="${cls}" ${act} aria-label="${esc(`${p.weekday}, ${p.mon} ${d}: ${what}`)}"${now}><span class="cal-dot" aria-hidden="true">${d}</span></button></td>`);
    }
    while (cells.length % 7) cells.push('<td></td>');
    const rows = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(`<tr>${cells.slice(i, i + 7).join('')}</tr>`);
    const head = WEEKDAYS.slice(1).concat(WEEKDAYS[0]).map((w) => `<th scope="col"><span aria-hidden="true">${w[0]}</span><span class="sr">${w}</span></th>`).join('');
    const extra = rough && rough.length ? `<p class="cal-note">${rough.length === 1 ? 'One more session' : `${rough.length} more sessions`} this month, on ${rough.length === 1 ? 'a day' : 'days'} not recorded.</p>` : '';
    const total = count + (rough ? rough.length : 0);
    return `<div class="cal-month"><div class="cal-head"><h3 class="cal-title" id="cal-${k}">${MONTH_NAMES[m]} ${y}</h3><span class="cal-n">${total || played ? [total ? plural(total, 'session') : '', played ? plural(played, 'round') : ''].filter(Boolean).join(' · ') : 'No sessions yet'}</span></div>
      <table class="cal" aria-labelledby="cal-${k}"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>${extra}</div>`;
  }
  function statCell(m, s) {
    if (!s) return '<span class="muted">—</span>';
    if (s.allMis) return `<span class="v">—</span><span class="n">all ${s.total} were mis-hits</span>`;
    return (C.isNum(s.avg) ? `<span class="v">${esc(C.fmtAvg(m, s.avg))}</span>` : '') + `<span class="r">${esc(C.fmtRange(s.min, s.max, m.dir))}</span>`;
  }
  function progTable(P, word) {
    const b = P.baseline, l = P.latest;
    const pa = C.solidPct(b.entry), pl = C.solidPct(l.entry);
    const pctCell = (p, e) => p == null ? `<span class="v">—</span><span class="n">unknown (${e.shots.length ? 'no carry to judge by' : 'ranges only'})</span>` : `<span class="v">${C.roundHalfEven(p, 0)}%</span><span class="r">${C.solidCount(e)} of ${C.judged(e)}</span>`;
    const solidT = pa != null && pl != null ? C.trend('solid_pct', solidStat(b.entry), solidStat(l.entry)) : null;
    const solidRow = (b.entry.shots.length || l.entry.shots.length)
      ? `<tr><th scope="row">Solid contact</th><td>${pctCell(pa, b.entry)}</td><td>${pctCell(pl, l.entry)}${trendBadge(solidT)}${pa != null && pl != null ? `<span class="chg">${esc(C.fmtSigned(pl - pa, 0))} points</span>` : ''}</td></tr>` : '';
    const win = C.launchWindow(P.club || ui.progClub, data.equipment);
    const rows = C.METRICS.map((m) => {
      const a = C.metricStat(b.entry, m.key), c = C.metricStat(l.entry, m.key);
      if (!a && !c) return '';
      const t = C.trend(m.key, a, c, { window: win });
      const d = C.compareStats(a, c);
      let change = '';
      if (d) {
        if (m.dir) {
          if (t && t.basis === 'line') change = `${m.key === 'curve_ft' ? 'average bend' : 'average distance off line'} ${C.fmtNum(t.from, 1)} → ${C.fmtNum(t.to, 1)} ft`;
          else if (C.isNum(d.spreadA) && C.isNum(d.spreadB)) change = `spread ${C.fmtRaw(d.spreadA)} → ${C.fmtRaw(d.spreadB)} ft`;
        } else if ((a && a.summaryOnly) || (c && c.summaryOnly)) {
          // A recorded range keeps every swing, mis-hits too, so the other side's lowest and highest
          // come from all its swings as well (as the Stats highlight does), never solid shots only.
          const all = (st, e) => (st && st.summaryOnly ? st : C.summarize(e.shots, m.key));
          const A = all(a, b.entry), B = all(c, l.entry), dd = C.compareStats(A, B), parts = [];
          if (dd && C.isNum(dd.dMin)) parts.push('low ' + C.fmtSigned(dd.dMin));
          if (dd && C.isNum(dd.dMax)) parts.push('high ' + C.fmtSigned(dd.dMax));
          const shotSide = a && a.summaryOnly ? B : A;
          if (parts.length) change = `all swings${C.isNum(shotSide.min) ? ` (${C.fmtRange(shotSide.min, shotSide.max)} ${a && a.summaryOnly ? 'now' : 'then'})` : ''}: ${parts.join(' · ')}`;
        } else if (C.isNum(d.dAvg)) {
          // both from solid shots: the average (a longer list of shots has a wider lowest-to-highest)
          change = 'avg ' + C.fmtSigned(d.dAvg, m.dec);
        }
      }
      return `<tr><th scope="row">${esc(m.label)}${m.unit ? `<span class="u">${esc(unitLabel(m))}</span>` : ''}</th><td>${statCell(m, a)}</td><td>${statCell(m, c)}${trendBadge(t)}${change ? `<span class="chg">${esc(change)}</span>` : ''}</td></tr>`;
    }).join('');
    const head = (r, label) => `${label}<span class="u">${esc([C.fmtDate(r.session.date, { short: true }), C.shortDevice(r.session.device), sessTag(r.session)].filter(Boolean).join(' · '))}</span>`;
    return `<div class="table-wrap"><table class="matrix cmp"><thead><tr><th scope="col">Metric</th><th scope="col">${head(b, word || 'Baseline')}</th><th scope="col">${head(l, 'Latest')}</th></tr></thead><tbody>${solidRow}${rows}</tbody></table></div>
      <p class="hint trend-key"><span class="trend better l2">${trendIcon({ dir: 'better', level: 2 })}<span aria-hidden="true">Better</span></span> <span class="trend worse l2">${trendIcon({ dir: 'worse', level: 2 })}<span aria-hidden="true">Worse</span></span>
        Up arrows: better; down arrows: worse; more arrows, a bigger change.</p>
      <details class="more"><summary>How the arrows work</summary><p class="hint">An arrow shows only when the change is bigger than the spread of your shots could make by luck, so a few more shots one way don’t count as better or worse, and with under ${C.PROGRESS_MIN} shots on either side there’s no arrow at all. Launch is better when it moves toward your club’s target window; curve and offline when your shots finish closer to the line on average. Against a session that kept only ranges, your longest shots are set side by side with no arrow, since a longer list of shots has a longer longest. Peak height, landing angle and hang time get no arrow, since higher isn’t always better.</p></details>
      <p class="hint">Each cell shows the average (when individual shots exist), then lowest–highest, from solid shots. Changes are latest minus the earlier session: the average, or against a recorded range (which keeps every swing) the lowest and highest of all swings.</p>`;
  }

  // ----- Practice (the "tips" tab): numbers to aim for at the range, a live shot check, then tips -----
  // Each club: its most recent session with enough carries to judge (GOALS.minShots, 3), or else its
  // most recent with shots (what to work on now), and its last 3 (PRACTICE_POOL) with a solid carry
  // pooled for its yardages, so they move as he improves but one bad day doesn't move them, and a
  // session with no carry (a ball-speed-only screen) doesn't push out one that has them. Mis-hits
  // and outliers are judged within each session.
  const PRACTICE_POOL = 3;
  // sessions: data.sessions, or the ones before a day (the combine's targets as they were then).
  // who: another player's data (tgData's), for everyone's yardages on the Rounds tab.
  function practiceClubs(sessions, who) {
    sessions = sessions || (who || data).sessions;
    const out = {}, newest = {}, recent = {}, recentAny = {};
    const keep = (o, c, s) => { const r = o[c] || (o[c] = []); if (r.length < PRACTICE_POOL) r.push(s); };
    sessions.slice().sort(C.compareSessions).reverse().forEach((s) => {
      if (!C.sessionShots(s).length) return;
      const e = C.clubData([s]);
      Object.keys(e).forEach((c) => {
        if (!e[c].shots.length) return;
        if (!newest[c]) newest[c] = { entry: e[c], session: s };
        if (!out[c] && e[c].shots.filter((x) => C.isNum(x.carry_yds)).length >= C.GOALS.minShots) out[c] = { entry: e[c], session: s };
        if (e[c].solid.some((x) => C.isNum(x.carry_yds))) keep(recent, c, s);
        keep(recentAny, c, s);
      });
    });
    Object.keys(newest).forEach((c) => { if (!out[c]) out[c] = newest[c]; if (!recent[c]) recent[c] = recentAny[c]; });
    const stand = chartStandIns(sessions, who);
    Object.keys(out).forEach((c) => {
      const pooled = C.clubData(recent[c])[c], carries = pooled.solid.map((x) => x.carry_yds).filter(C.isNum);
      const typical = carries.length ? C.roundHalfEven(C.median(carries), 0) : null, chart = stand[c] || null;
      // play: the number to play on the course (the chart's while it stands in for the club);
      // carries: how many solid shots the typical carry comes from (some screens give no carry)
      Object.assign(out[c], { pooled, sessions: recent[c], typical, carries: carries.length, chart, play: chart ? C.chartMid(chart.carry_yds) : typical, last: newest[c].session.date || '' });
    });
    return out;
  }
  // The clubs a yardage chart (M2's) stands in for, as the Game plays it (GolfGame.playPools): each
  // club on it until a range session from the chart's date on has the club. { club: its chart numbers }
  function chartStandIns(sessions, who) {
    const d = who || data, ch = d.yardageChart, out = {};
    if (!ch) return out;
    const since = GM ? GM.clubPools((sessions || d.sessions).filter((x) => (x.date || '') >= ch.date), d.equipment) : {};
    Object.keys(ch.clubs).forEach((c) => { if (!since[c]) out[c] = ch.clubs[c]; });
    return out;
  }
  // Numbers more than about 6 weeks old are shown muted: his swing has likely moved on since.
  const OLD_DAYS = 42;
  function daysSince(iso) { const t = Date.parse(iso || ''); return isFinite(t) ? (Date.parse(todayISO()) - t) / 864e5 : 0; }
  const FEW_CARRIES = 4;  // fewer solid shots with a carry than this, and the typical carry says how many
  function fewCarries(sel) { return sel.carries < FEW_CARRIES ? ` from ${sel.carries === 1 ? 'just 1 shot' : `only ${sel.carries} shots`} so far` : ''; }
  // A pure strike from only a few shots (the top quarter of 12 or fewer) says how many, so it doesn't
  // look as sure as one from 16.
  const FEW_PURE = 4;
  function pureFrom(r) { return r && r.n < FEW_PURE ? `\u00a0from\u00a0${plural(r.n, 'shot')}` : ''; }
  function chartNum(v) { return Array.isArray(v) ? `${C.fmtRaw(v[0])}–${C.fmtRaw(v[1])}` : C.isNum(v) ? C.fmtRaw(v) : ''; }
  // "May 1" or "May 3–Aug 16": the dates of a club's sessions
  function dateSpan(sessions) {
    const ds = sessions.map((x) => x.date).filter(Boolean).sort();
    if (!ds.length) return '';
    const a = C.fmtDate(ds[0], { short: true }), b = C.fmtDate(ds[ds.length - 1], { short: true });
    return a === b ? a : `${a}–${b}`;
  }
  // How his latest session with the club went, from its goals' counts ("Your Nov 22 session: 12 of 26
  // in the zone, 15 of 26 on line, 25 of 26 solid."), and where the numbers to aim for come from.
  function sessionWords(iso) { return C.fmtDate(iso, { short: String(iso || '').slice(0, 4) === todayISO().slice(0, 4) }); }
  // Which sessions a club's usual numbers come from, in words ("your last 3 sessions"), for the Stats card.
  function poolWords(sel) { const ss = sel.sessions || []; return ss.length > 1 ? `your last ${ss.length} sessions` : `your ${sessionWords((ss[0] || sel.session).date)} session`; }
  function howItWent(sel, G) {
    const cnt = (id, words) => { const g = G.goals.find((x) => x.id === id); return g && g.of ? `${g.n} of ${g.of} ${words}` : ''; };
    const how = [cnt('carry', 'in the zone'), cnt('line', 'on line'), cnt('contact', 'solid')].filter(Boolean).join(', ');
    const from = sel.sessions.length > 1 ? `your last ${sel.sessions.length} sessions` : sel.sessions[0] === sel.session ? 'that session' : `your ${sessionWords(sel.sessions[0].date)} session`;
    return `Your ${sessionWords(sel.session.date)} session${how ? `: ${how}` : ''}. The numbers to aim for come from ${from}.`;
  }
  function numOrNull(id) { const el = $('#' + id); const v = el ? parseFloat(el.value) : NaN; return isFinite(v) ? v : null; }
  function readCheckInputs() {
    ui.check = Object.assign({}, ui.check, { carry: numOrNull('ckCarry'), ball: numOrNull('ckBall'), launch: numOrNull('ckLaunch'), off: numOrNull('ckOff') });
  }
  function runCheck() {
    readCheckInputs();
    const ck = ui.check, c = ui.practiceClub, sel = practiceClubs()[c];
    if (!sel) return;
    if (ck.carry == null && ck.ball == null && ck.launch == null && ck.off == null) { toast('Type at least one number from the screen'); const f = $('#ckCarry'); if (f) f.focus(); return; }
    if (ck.off && !ck.dir) { toast('Tap Left or Right for the offline number'); return; }
    // The limits the data check uses, so a typo isn't judged as a shot.
    const bad = [['ckCarry', ck.carry, 1, 400, 'carry'], ['ckBall', ck.ball, 5, 220, 'ball speed'], ['ckLaunch', ck.launch, -20, 90, 'launch'], ['ckOff', ck.off, 0, ck.unit === 'yds' ? 233 : 700, 'offline']]
      .find((x) => x[1] != null && (x[1] < x[2] || x[1] > x[3]));
    if (bad) { toast(`That ${bad[4]} looks wrong. Check the number on the screen.`); const f = $('#' + bad[0]); if (f) f.focus(); return; }
    ck.result = checkNow(ck, c, sel);
    ck.checked = !!ck.result;
    savePractice(true);
    renderTips();
    const r = $('#checkResult'); if (r) r.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
  }
  // The check for the numbers typed: offline is in feet or yards, with its side.
  function checkNow(ck, c, sel) {
    const off = ck.off == null ? null : (ck.dir === 'L' ? -1 : 1) * Math.abs(ck.off) * (ck.unit === 'yds' ? 3 : 1);
    return C.checkShot(sel.pooled, c, { carry_yds: ck.carry, ball_speed_mph: ck.ball, launch_deg: ck.launch, offline_ft: off, offline_unit: ck.unit === 'yds' ? 'yds' : 'ft' }, data.equipment);
  }
  function checkResultHtml(r) {
    const good = r.verdict === 'pure' || r.verdict === 'good';
    return `<div class="check-result ${esc(r.verdict)}" role="status" id="checkResult"><span class="cr-ico">${icon(good ? 'check' : 'alert')}</span><div class="cr-body"><p class="check-title">${esc(r.title)}</p>
      <ul class="check-lines">${r.lines.map((l) => `<li><span class="ck ${l.ok === true ? 'ok' : l.ok === false ? 'bad' : ''}" aria-hidden="true">${l.ok === true ? '✓' : l.ok === false ? '✗' : '~'}</span><span>${esc(l.text)}</span></li>`).join('')}</ul></div></div>`;
  }
  function practiceCard(c, sel, t) {
    const e = sel.entry, G = C.clubGoals(e, c, data.equipment, { typical: sel.typical }), r = C.strikeReference(sel.pooled, c, data.equipment), m = r ? r.metrics : {};
    const zone = G.goals.find((g) => g.id === 'carry');
    const win = C.launchWindow(c, data.equipment);
    const flags = C.needsWork(e);
    const aim = [];
    if (zone) aim.push(['flag', 'Distance', 'The same distance every time', `${zone.lo}–${zone.hi} yds`, `your typical ${zone.typical} yds${C.isNum(sel.typical) ? fewCarries(sel) : ''}${r ? ` · pure strike about ${r.carry}${pureFrom(r)}` : ''}`]);
    // ball speed in whole mph everywhere, the pure-strike speed rounded down as checkShot uses it
    if (m.ball_speed_mph) aim.push(['bolt', 'Ball speed', 'Shows a centred strike', `${C.pureSpeed(r)}+ mph`, `your pure strikes: ${C.fmtRange(C.pureSpeed(r), Math.max(C.pureSpeed(r), Math.round(m.ball_speed_mph.max)))} mph`]);
    if (win) aim.push(['launch', 'Launch', 'How steeply it starts', `${win[0]}–${win[1]}°`, m.launch_deg ? `your pure strikes: about ${C.fmtNum(m.launch_deg.avg, 0)}°` : '']);
    aim.push(['line', 'On line', 'Left or right of target', 'within 10 yds', '30 ft or less on the screen']);
    const look = [];
    if (m.apex_ft) look.push(`peak height about ${C.fmtNum(m.apex_ft.avg, 0)} ft`);
    if (m.landing_deg) look.push(`landing about ${C.fmtNum(m.landing_deg.avg, 0)}°`);
    if (m.total_yds) look.push(`total about ${C.fmtNum(m.total_yds.avg, 0)} yds`);
    const drillKey = focusDrillKey(G.focus, c), drill = drillKey ? drillFor(drillKey) : null;
    const ck = ui.check || {};
    if (ck.checked && !ck.result) ck.result = checkNow(ck, c, sel);  // a reload shows the check again
    const val = (v) => (v == null ? '' : esc(String(v)));
    return `
      ${clubHead(c)}
      ${sel.chart ? `<p class="note cc-chart">Your yardage chart says ${esc(chartNum(sel.chart.carry_yds))} yds, the number to play until a range session from ${esc(C.fmtDate(data.yardageChart.date, { short: true }))} on has this club. The numbers below are from your range shots before it (${esc(dateSpan(sel.sessions))}).</p>` : ''}
      <p class="cc-shots">${esc(howItWent(sel, G))}</p>
      ${flags.length ? `<div class="work-box">${NW_PILL}<ul>${flags.map((f) => `<li>${esc(cap(f.text))}.</li>`).join('')}</ul></div>` : ''}
      <h4 class="cc-sub">Aim for</h4>
      <ul class="aim-list targets">${aim.map((a) => `<li><span class="aim-ico">${icon(a[0])}</span><span class="aim-k">${esc(a[1])}</span><span class="aim-v">${esc(a[3])}</span>
        <span class="aim-s">${esc(a[2])}${a[4] ? `<span class="aim-n">${esc(cap(a[4]))}</span>` : ''}</span></li>`).join('')}</ul>
      ${look.length ? `<p class="pure-look">Your pure strikes also show ${esc(look.join(', '))}.</p>` : ''}
      <div class="focus-line" style="margin-top:14px"><span class="fl-label">Focus</span><span class="fl-text">${esc(G.focus.text)}</span>${G.focus.why ? `<span class="fl-why">${esc(G.focus.why)}</span>` : ''}</div>
      ${drill ? `<details class="focus-drill"><summary>Drill: ${esc(fillText(drill.name))}</summary>
        ${artHtml(drill.art, drillKey, fillText(drill.name))}
        <ol>${drill.steps.map((s) => `<li>${esc(fillText(s))}</li>`).join('')}</ol>
        <p class="reps"><strong>Reps:</strong> ${esc(fillText(drill.reps))}</p>
        ${drillVideo(drill)}</details>` : ''}
      <h4 class="cc-sub">Check a shot</h4>
      <p class="note">Type the numbers from the range screen to see how this ${esc(c)} shot compares.</p>
      <div class="check-grid" style="margin-top:10px">
        <div class="field"><label for="ckCarry">Carry (yds)</label><input id="ckCarry" type="number" inputmode="decimal" data-input="check" value="${val(ck.carry)}"></div>
        <div class="field"><label for="ckBall">Ball speed (mph)</label><input id="ckBall" type="number" inputmode="decimal" data-input="check" value="${val(ck.ball)}"></div>
        <div class="field"><label for="ckLaunch">Launch (°)</label><input id="ckLaunch" type="number" inputmode="decimal" data-input="check" value="${val(ck.launch)}"></div>
        <div class="field"><label for="ckOff">Offline (${ck.unit === 'yds' ? 'yds' : 'ft'})</label><input id="ckOff" type="number" inputmode="decimal" data-input="check" value="${val(ck.off)}"></div>
      </div>
      <div class="ck-segs">
        <div class="seg" role="group" aria-label="Offline direction">
          <button type="button" data-action="check-dir" data-dir="L" aria-pressed="${ck.dir === 'L'}">◀ Left</button>
          <button type="button" data-action="check-dir" data-dir="R" aria-pressed="${ck.dir === 'R'}">Right ▶</button>
        </div>
        <div class="seg" role="group" aria-label="Offline in feet or yards, as the screen shows it">
          <button type="button" data-action="check-unit" data-v="ft" aria-pressed="${ck.unit !== 'yds'}">ft</button>
          <button type="button" data-action="check-unit" data-v="yds" aria-pressed="${ck.unit === 'yds'}">yds</button>
        </div>
      </div>
      <div class="row-actions"><button class="btn" data-action="check-shot">Check this shot</button>${ck.result ? '<button class="btn ghost" data-action="check-clear">Clear</button>' : ''}</div>
      ${ck.result ? checkResultHtml(ck.result) : ''}`;
  }
  // ----- Drill animations: the stage plays the frames; the strip under it jumps to one -----
  const DA = window.DrillArt;
  const REDUCED = (() => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  const ART_HOLD = 1700, ART_MOVE = 700;
  let artBoxes = [], artIO = null, artClock = null;
  // Where the camera goes and what to get in the picture, for swing videos.
  const FILM_ART = { scene: 'camera', auto: false, frames: [
    { view: 'face', cap: 'Face-on: in front of you, across the ball, 10 ft away' },
    { scene: 'framing', view: 'face', cap: 'Phone at hip height; whole body, club and ball in' },
    { view: 'dtl', cap: 'Down the line: behind your hands, aimed at the target' },
    { scene: 'framing', view: 'dtl', cap: 'Same height; your whole body, the club and the ball' }
  ] };
  function drillFor(key) {
    if (key === 'film') return { name: 'How to film your swing', art: FILM_ART };
    const m = /^([\w-]+):(\d+)$/.exec(key || ''), t = TIPS[playerId];
    const f = m && t ? t.focus.find((x) => x.id === m[1]) : null;
    return f ? f.drills[+m[2]] || null : null;
  }
  function artLabel(name, art, i) { return `${name}, step ${i + 1} of ${art.frames.length}: ${art.frames[i].cap}`; }
  function artHtml(art, key, name) {
    if (!DA || !art || !Array.isArray(art.frames) || !art.frames.length) return '';
    const auto = !REDUCED && art.auto !== false;
    return `<div class="da-box" data-art="${esc(key)}" data-name="${esc(name)}">
      <div class="da-stage" data-action="art-play">${DA.render(art, 0, { label: artLabel(name, art, 0) })}</div>
      <div class="da-strip" role="group" aria-label="${esc(name)}: steps">${art.frames.map((fr, i) => `<button type="button" class="da-step" data-action="art-step" data-i="${i}" aria-pressed="${i === 0}" aria-label="Step ${i + 1}: ${esc(fr.cap)}">${DA.render(art, i, { thumb: true })}<span class="da-num" aria-hidden="true">${i + 1}</span></button>`).join('')}</div>
      <div class="da-foot"><p class="da-cap"><span class="da-capn" aria-hidden="true">1</span><span class="da-capt">${esc(art.frames[0].cap)}</span></p>
        <button type="button" class="da-play" data-action="art-play" aria-label="${auto ? 'Pause' : 'Play'} the animation">${icon(auto ? 'pause' : 'run')}</button></div>
    </div>`;
  }
  function artStop() {
    if (artIO) { artIO.disconnect(); artIO = null; }
    clearInterval(artClock);
    artClock = null;
    artBoxes.forEach((b) => { if (b.raf) cancelAnimationFrame(b.raf); });
    artBoxes = [];
  }
  // Animations play only while on screen, and not at all when the phone asks for reduced motion.
  function artStart() {
    artStop();
    if (!DA) return;
    artBoxes = $$('.da-box').filter((el) => !el.closest('[hidden]')).map((el) => {
      const d = drillFor(el.dataset.art);
      return d && d.art ? { el, art: d.art, name: el.dataset.name, i: 0, playing: !REDUCED && d.art.auto !== false, visible: false, next: 0, raf: 0, u: 0 } : null;
    }).filter(Boolean);
    if (!artBoxes.length) return;
    artFit();
    if ('IntersectionObserver' in window) {
      artIO = new IntersectionObserver((entries) => entries.forEach((en) => {
        const b = artBoxes.find((x) => x.el === en.target);
        if (!b) return;
        b.visible = en.isIntersecting;
        if (b.visible && !b.next) b.next = performance.now() + 900;
      }), { threshold: 0.5 });
      artBoxes.forEach((b) => artIO.observe(b.el));
    } else {
      artBoxes.forEach((b) => { b.visible = true; b.next = performance.now() + 900; });
    }
    artClock = setInterval(artTick, 200);
  }
  function artMark(b) {
    $$('.da-step', b.el).forEach((x, k) => x.setAttribute('aria-pressed', String(k === b.i)));
    b.el.querySelector('.da-capn').textContent = String(b.i + 1);
    b.el.querySelector('.da-capt').textContent = b.art.frames[b.i].cap;
  }
  function artShow(b, i) {
    b.i = i;
    b.el.querySelector('.da-stage').innerHTML = DA.render(b.art, i, { label: artLabel(b.name, b.art, i), u: b.u });
    artMark(b);
  }
  // How big each picture shows (its view-box units per CSS px), so DrillArt keeps its text at 16px or
  // more when the picture is small (a narrow phone, or zoomed in); redrawn when that changes.
  function artFit() {
    artBoxes.forEach((b) => {
      const svg = b.el.querySelector('.da-stage svg'), w = svg ? svg.getBoundingClientRect().width : 0;
      const u = w ? Math.round(240 / w * 100) / 100 : 0;
      if (u === b.u) return;
      const was = 16 * b.u > 17;
      b.u = u;
      if ((was || 16 * u > 17) && !b.raf) artShow(b, b.i);
    });
  }
  let artFitTimer = null;
  window.addEventListener('resize', () => { clearTimeout(artFitTimer); artFitTimer = setTimeout(artFit, 200); });
  function artTick() {
    const now = performance.now();
    artBoxes.forEach((b) => {
      if (!b.playing || !b.visible || b.raf || document.hidden || !b.next || now < b.next) return;
      const from = b.i, to = (b.i + 1) % b.art.frames.length;
      // Back to the start, or a scene that doesn't move: cut straight to the next frame.
      if (to === 0 || !DA.moves(b.art)) { artShow(b, to); b.next = now + ART_HOLD + (to === 0 ? 500 : 0); return; }
      b.i = to;
      artMark(b);
      const stage = b.el.querySelector('.da-stage'), t0 = now;
      const step = (ts) => {
        const t = Math.min(1, (ts - t0) / ART_MOVE);
        if (t < 1) { stage.innerHTML = DA.tween(b.art, from, to, t, { label: artLabel(b.name, b.art, to), u: b.u }); b.raf = requestAnimationFrame(step); }
        else { b.raf = 0; artShow(b, to); b.next = performance.now() + ART_HOLD; }
      };
      b.raf = requestAnimationFrame(step);
    });
  }
  function artBox(el) { const box = el.closest('.da-box'); return artBoxes.find((x) => x.el === box) || null; }
  function artPlayButton(b) {
    const btn = b.el.querySelector('.da-play');
    btn.innerHTML = icon(b.playing ? 'pause' : 'run');
    btn.setAttribute('aria-label', (b.playing ? 'Pause' : 'Play') + ' the animation');
  }
  // A coach's video: a thumbnail that loads YouTube's player only when tapped.
  function drillVideo(d) {
    const v = d.video;
    if (!v || !/^[\w-]{11}$/.test(v.id || '')) {
      return `<a class="btn ghost small look" href="${esc(C.youtubeSearchUrl(d.search))}" target="_blank" rel="noopener">${icon('play')}Look it up on YouTube</a>`;
    }
    return `<div class="vid">
      <button type="button" class="vid-btn" data-action="play-video" data-id="${esc(v.id)}" aria-label="Play the coach’s video: ${esc(v.title)}">
        <img src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt="" loading="lazy" decoding="async">
        <span class="vid-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></span>
      </button>
      <div class="vid-meta"><span class="vid-k">Coach’s video</span><span class="vid-title">${esc(v.title)}</span>
        <span class="vid-by">${esc(v.by || '')}${v.note ? ' · ' + esc(v.note) : ''}</span></div>
      <a class="vid-open" href="https://www.youtube.com/watch?v=${esc(v.id)}" target="_blank" rel="noopener">Open in YouTube <span aria-hidden="true">↗</span></a>
    </div>`;
  }
  // A yardage chart (M2's): each club's numbers, and which ones the game plays now.
  function chartCard() {
    const ch = data.yardageChart;
    if (!ch) return '';
    const since = GM ? GM.clubPools(data.sessions.filter((x) => (x.date || '') >= ch.date), data.equipment) : {};
    const fmt = chartNum;
    // short to long by how far each goes, as a yardage chart reads (a hybrid can go past the next iron)
    const clubs = C.sortClubs(Object.keys(ch.clubs)).sort((a, b) => C.chartMid(ch.clubs[a].carry_yds) - C.chartMid(ch.clubs[b].carry_yds));
    const rows = clubs.map((c) => {
      const x = ch.clubs[c];
      const sub = [x.total_yds ? `${fmt(x.total_yds)}\u00a0total` : '', x.ball_speed_mph ? `ball\u00a0${fmt(x.ball_speed_mph)}\u00a0mph` : '', x.club_speed_mph ? `club\u00a0${fmt(x.club_speed_mph)}\u00a0mph` : ''].filter(Boolean).join(' · ');
      return `<li class="yc-row">${clubBadge(c, true)}<span class="yr-main"><span class="yr-top"><span class="yr-carry">${fmt(x.carry_yds)} <span class="yr-u">yds carry</span></span>${since[c] ? '<span class="yc-now">Range sessions now</span>' : ''}</span>
        ${sub ? `<span class="yr-sub">${esc(sub)}</span>` : ''}</span></li>`;
    }).join('');
    const left = clubs.filter((c) => !since[c]).length;
    return `<div class="card"><div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">Your yardage chart</h3></div>
      <p class="note">${esc(ch.source || 'How far each club goes, from a chart rather than a range session.')}</p>
      <ul class="yard-list yc-list">${rows}</ul>
      <p class="hint">${left ? `Your yardages, the game and the Rounds tab’s club picks use these numbers for ${left === clubs.length ? 'every club' : plural(left, 'club')} until a range session from ${esc(C.fmtDate(ch.date, { short: true }))} on has it. Then your range shots take over, mis-hits and all.` : 'Your range sessions since this chart have every club now, so those are your numbers.'}</p></div>`;
  }
  const HERO_ART = `<svg class="hero-art" viewBox="0 0 160 110" aria-hidden="true"><path d="M6 106C24 32 90 8 126 86" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-dasharray=".01 13"/><path d="M140 20v78" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M143 20l17 7-17 7z" fill="currentColor"/><circle cx="128" cy="94" r="7" fill="currentColor"/></svg>`;
  // ----- Practice: the wedge matrix (each wedge's carry at 7:30, 9:00 and 10:30, and a full swing) -----
  // A clock face with the golfer at its centre, seen face on: the lead arm back to each length.
  const SWING_ARMS = [[7.5, '7:30', 'halfway between straight down and level'], [9, '9:00', 'level with the ground'], [10.5, '10:30', 'halfway between level and straight up']];
  // len: only that length's arm (the range plan's step for it); all three without.
  function swingClockSvg(len) {
    const cx = 128, cy = 74, r = 52, at = (h, k) => { const a = (h / 12) * 2 * Math.PI; return [cx + Math.sin(a) * r * k, cy - Math.cos(a) * r * k]; };
    const ticks = [0, 3, 6, 9].map((h) => { const [x0, y0] = at(h, 0.84), [x1, y1] = at(h, 1); return `<line class="wc-tick" x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}"/>`; }).join('');
    const shown = SWING_ARMS.filter((a) => !len || a[1] === len), arms = shown.map(([h, l]) => {
      const [x, y] = at(h, 0.92), [lx, ly] = at(h, 1.22);
      return `<line class="wc-arm" x1="${cx}" y1="${cy}" x2="${f1(x)}" y2="${f1(y)}"/><circle class="wc-hand" cx="${f1(x)}" cy="${f1(y)}" r="5"/><text class="wc-l" x="${f1(lx)}" y="${f1(ly + 6)}" text-anchor="end">${l}</text>`;
    }).join('');
    return `<svg class="wc" viewBox="0 0 200 150" width="200" height="150" role="img" aria-label="A clock face with you at its centre: the lead arm back to ${shown.map((a) => `${a[1]} (${a[2]})`).join(', ').replace(/, ([^,]*)$/, ' or $1')}.">
      <circle class="wc-face" cx="${cx}" cy="${cy}" r="${r}"/>${ticks}${arms}<circle class="wc-mid" cx="${cx}" cy="${cy}" r="6"/></svg>`;
  }
  function wedgeCard(pc) {
    const M = C.wedgeMatrix(data.sessions, PRACTICE_POOL);
    const bag = Object.keys((data.equipment && data.equipment.bag) || {});
    const clubs = C.sortClubs([...new Set(Object.keys(pc).concat(bag, Object.keys(data.clubs || {}), Object.keys(M)))]).filter((c) => C.WEDGES.test(c));
    if (!clubs.length) return '';
    const have = clubs.some((c) => M[c]);
    const short = (iso) => C.fmtDate(iso, { short: true });
    const none = '<td><span class="wm-none">—</span><span class="sr">none yet</span></td>';
    const cell = (c, len) => {
      const m = M[c] && M[c][len];
      if (!m) return none;
      const lines = [`${c} ${len}: ${m.carry} yds`, `the middle of ${plural(m.n, 'shot')}${m.n > 1 ? `, ${m.low}–${m.high} yds` : ''}`, m.sessions.length > 1 ? `${plural(m.sessions.length, 'session')}, the last ${short(m.last)}` : short(m.last)];
      return `<td><button type="button" class="wm-cell${m.n < 3 ? ' few' : ''}" data-tip="${tipAttr(lines)}" aria-label="${esc(lines.join(', '))}">${m.carry}${m.n < 3 ? '<span class="wm-few" aria-hidden="true">*</span>' : ''}</button></td>`;
    };
    // a full swing: Your yardages' number, or the yardage chart's for a wedge it stands in for
    const stand = chartStandIns();
    const full = (c) => {
      const p = pc[c], chart = !p && stand[c] ? C.chartMid(stand[c].carry_yds) : null, v = p ? p.play : chart;
      if (!C.isNum(v)) return none;
      const lines = [`${c} full swing: ${v} yds`, !p || p.chart ? 'from your yardage chart' : `your typical carry, from ${plural(p.carries, 'solid shot')}`];
      return `<td><button type="button" class="wm-cell full" data-tip="${tipAttr(lines)}" aria-label="${esc(lines.join(', '))}">${v}</button></td>`;
    };
    const few = clubs.some((c) => C.SWING_LENGTHS.some((l) => M[c] && M[c][l] && M[c][l].n < 3));
    return `<div class="card wm"><div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">Wedge matrix</h3></div>
      <div class="wm-top"><p class="note">How far each wedge carries with a shorter swing, for the shots between your full wedges: the lead arm back to 7:30, 9:00 or 10:30 on a clock face, with the same rhythm each time.${have ? '' : ' Nothing’s marked yet, so only the full swings are in.'}</p>${swingClockSvg()}</div>
      <div class="table-wrap"><table class="matrix wm-t"><thead><tr><th scope="col">Club</th>${C.SWING_LENGTHS.map((l) => `<th scope="col">${l}</th>`).join('')}<th scope="col">Full</th></tr></thead>
        <tbody>${clubs.map((c) => `<tr><th scope="row">${esc(c)}</th>${C.SWING_LENGTHS.map((l) => cell(c, l)).join('')}${full(c)}</tr>`).join('')}</tbody></table></div>
      <p class="hint">Carries in yds: the middle of each swing’s shots${have ? `, from its last ${PRACTICE_POOL} sessions (tap one for how many)` : ''}. Full is your typical carry from Your yardages${clubs.some((c) => !pc[c] && stand[c]) || clubs.some((c) => pc[c] && pc[c].chart) ? ' (your yardage chart’s, until a range session has the club)' : ''}.${few ? ' * from fewer than 3 shots so far.' : ''} To fill it in, ${PLAN ? 'start your range plan at the top of this page: it has the wedge swings in it, and it knows which balls were which when you add the photos. Or ' : ''}hit 5 or so balls with each wedge at each length, then pick the swing when you add a shot on the Sessions tab, or ${esc(sendTo('photos'))} and say which balls were which (“the SW shots from 1:05 to 1:09 were 9:00”).</p></div>`;
  }
  // ----- Practice: the combine (the same targets every time, 3 balls at each, scored 0 to 100) -----
  // The clubs he carries: his bag, or without one listed, every club he's hit.
  function carried(pc) { const bag = Object.keys((data.equipment && data.equipment.bag) || {}); return bag.length ? bag : Object.keys(pc); }
  // The number each club he carries plays (Your yardages', or the yardage chart's for a club it
  // stands in for).
  function combinePlays(pc, sessions) {
    const plays = {}, stand = chartStandIns(sessions), bag = (data.equipment && data.equipment.bag) || {}, any = !Object.keys(bag).length;
    Object.keys(pc).forEach((c) => { if (C.isNum(pc[c].play) && (any || bag[c])) plays[c] = pc[c].play; });
    Object.keys(stand).forEach((c) => { if (plays[c] == null) { const v = C.chartMid(stand[c].carry_yds); if (C.isNum(v)) plays[c] = v; } });
    return plays;
  }
  // The plan (C.combinePlan), with the targets his first combine started with: the plan his
  // numbers gave just before its session, so balls added one at a time never shrink it.
  function combinePlanFor(pc) {
    const first = data.combine ? null : C.combines(data.sessions)[0];
    let start = null;
    if (first) {
      const before = data.sessions.filter((x) => C.compareSessions(x, first.session) < 0);
      start = C.combinePlan(combinePlays(practiceClubs(before), before), [], null);
    }
    return C.combinePlan(combinePlays(pc || practiceClubs()), data.sessions, data.combine, start);
  }
  function combineCard(pc) {
    const plan = combinePlanFor(pc), list = C.combines(data.sessions);
    if (!plan.targets.length && !list.length) return '';
    const short = (iso) => C.fmtDate(iso, { short: true });
    const z = C.COMBINE.zeroAt, nBalls = (plan.targets.length + (plan.driver ? 1 : 0)) * C.COMBINE.balls;
    const planList = `<ol class="cb-plan">${plan.targets.map((t) => `<li><span class="cb-t">${t.yds} yds</span>${t.club ? `<span class="cb-c">${esc(C.clubName(t.club, data.clubs))}</span>` : ''}</li>`).join('')}${plan.driver ? `<li><span class="cb-t">Driver</span><span class="cb-c">${plan.driver.yds} yds or more, on line</span></li>` : ''}</ol>`;
    const how = `<p class="hint">${C.COMBINE.balls} balls at each target, shortest first${plan.driver ? ', then 3 drives' : ''}: ${nBalls} balls. Each ball scores up to 100: 100 on the target, down to 0 at a miss of a quarter of its distance (${Math.round(z * (plan.targets[0] ? plan.targets[0].yds : 100))} yds at ${plan.targets[0] ? plan.targets[0].yds : 100}), long, short, left or right.${plan.driver ? ' A drive only loses points for falling short of its number or missing the line.' : ''} Your score is the average of every ball, mis-hits and all, and it’s only ever compared with your own.${!plan.driver && ((data.equipment && data.equipment.bag && data.equipment.bag.Driver) || (data.clubs || {}).Driver) ? ' Your driver has no range numbers yet, so there’s no drive in it; once it has, 3 drives join the end.' : ''} ${plan.from === 'yardages' ? 'These targets come from your typical carries now; your first combine keeps them, so every combine after it compares.' : plan.from === 'first' ? `These are your first combine’s targets (${esc(short(plan.session.date))}), kept so every combine compares.` : 'These are the targets set in your data file.'} ${PLAN ? 'It’s at the end of your range plan, at the top of this page, which marks each ball’s target when you add the photos. Or hit' : 'Hit'} them in order, then ${esc(sendTo('photos'))} and say it was the combine, or pick each ball’s target when you add it on the Sessions tab.</p>`;
    if (!list.length) {
      return `<div class="card cb" id="combineCard"><div class="card-head"><span class="head-ico">${icon('target')}</span><h3 class="card-title">Combine</h3></div>
        <p class="note">A test you can repeat: the same targets every time, scored out of 100, so you can see your distance control and aim improve.</p>
        <h4 class="cc-sub">Your targets</h4>${planList}${how}</div>`;
    }
    const last = list[list.length - 1], prev = list.length > 1 ? list[list.length - 2] : null;
    const best = list.reduce((a, b) => (b.score > a.score ? b : a));
    // the change from the last one, on the targets both hit: an arrow only when it's bigger than luck
    const sh = C.combineShared(prev, last), ch = sh ? C.combineChange(sh.a, sh.b) : null, was = prev ? short(prev.session.date) : '';
    const delta = !ch ? null : ch.sig ? { cls: ch.d > 0 ? 'up' : 'down', dir: ch.d > 0 ? 'up' : 'down', text: `${plural(Math.abs(ch.d), 'point')} since ${was}` }
      : { cls: 'same', text: `About the same as ${was}${ch.d ? ` (${ch.d > 0 ? '+' : '−'}${Math.abs(ch.d)})` : ''}` };
    const tiles = [
      kpi({ label: 'Latest', value: String(last.score), unit: 'of 100', sub: `${short(last.session.date)} · ${plural(last.balls, 'ball')}`, delta }),
      kpi({ label: 'Best', value: String(best.score), unit: 'of 100', sub: best === last ? 'This one' : short(best.session.date) })
    ];
    const rows = last.targets.map((t) => `<tr><th scope="row">${t.driver ? `${t.yds}+ yds` : `${t.yds} yds`}</th><td>${esc(t.club || '')}</td><td>${t.n}</td><td><span class="cb-bar" aria-hidden="true"><span style="width:${t.score}%"></span></span><span class="cb-s">${t.score}</span></td></tr>`).join('');
    const hist = list.slice().reverse().map((c) => `<li><span class="cb-hd">${esc(short(c.session.date))}</span><span class="cb-bar" aria-hidden="true"><span style="width:${c.score}%"></span></span><span class="cb-s">${c.score}</span></li>`).join('');
    // combines that weren't hit to the plan's targets (another target, or one left out)
    const key = (t) => (t.driver ? 'D' : 'T') + t.yds, want = plan.targets.map((t) => 'T' + t.yds).concat(plan.driver ? ['D' + plan.driver.yds] : []);
    const odd = list.filter((c) => { const k = c.targets.map(key); return k.length !== want.length || k.some((x) => want.indexOf(x) < 0); });
    return `<div class="card cb" id="combineCard"><div class="card-head"><span class="head-ico">${icon('target')}</span><h3 class="card-title">Combine</h3></div>
      <div class="kpis">${tiles.join('')}</div>
      <h4 class="cc-sub">${esc(short(last.session.date))}, target by target</h4>
      <div class="table-wrap"><table class="matrix cb-tab"><thead><tr><th scope="col">Target</th><th scope="col">Club</th><th scope="col">Balls</th><th scope="col">Score</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${list.length > 1 ? `<h4 class="cc-sub">Every combine</h4><ul class="cb-hist">${hist}</ul>` : ''}
      ${sh && !sh.same ? `<p class="note">${esc(short(last.session.date))} and ${esc(was)} didn’t have the same targets, so the change is on the ${plural(sh.n, 'target')} both had.</p>` : ''}
      ${odd.length ? `<p class="note">${esc(odd.map((c) => short(c.session.date)).join(', '))} didn’t have exactly your targets, so ${odd.length > 1 ? 'they don’t' : 'it doesn’t'} quite compare.</p>` : ''}
      <details class="more"><summary>Your targets and how it’s scored</summary>${planList}${how}</details></div>`;
  }
  // ----- Practice: the range plan (js/plan.js): a bucket built from his latest numbers, and hit a
  // step at a time -----
  // key('trip') keeps what he picks for a plan ({ size, club, wedge, off }) and, while he's hitting
  // one, now: { id, date, steps, at (the step he's on), tapped (his last tap, in ms) }. A step's from
  // and to are the phone's clock. When it's over, the plan goes into local.plans, and from there into
  // the data file (syncSessions), so the day's shots can be matched to its steps on any phone
  // (picPlan) and by scripts/photo-read.js.
  // ui.trip: open (the plan shows in place of Practice), done (the plan he's just finished), ending
  // (he's tapped End the plan and is being asked).
  const PL_QUICK = 20;  // seconds: too short to have hit a ball, when he skips a step
  const PL_WAIT = 7;    // days a finished plan asks for its photos
  function plState() {
    const t = loadJSON(key('trip')), o = t && typeof t === 'object' ? t : {}, n = o.now, str = (v) => (typeof v === 'string' ? v : '');
    const st = { size: PLAN.SIZES.indexOf(o.size) >= 0 ? o.size : 0, club: str(o.club), wedge: str(o.wedge), off: o.off && typeof o.off === 'object' ? o.off : {}, now: null };
    if (n && typeof n === 'object' && str(n.id) && Array.isArray(n.steps) && n.steps.length && n.steps.every((s) => s && PLAN.KINDS.indexOf(s.kind) >= 0 && s.balls > 0 && (s.kind !== 'wedge' || C.SWING_LENGTHS.indexOf(s.swing) >= 0))) {
      st.now = { id: n.id, date: str(n.date), steps: n.steps, at: gmClamp(Math.round(+n.at) || 0, 0, n.steps.length - 1), tapped: Number(n.tapped) || 0 };
    }
    return st;
  }
  function plStore(st) { if (!saveJSON(key('trip'), st)) toast('Couldn’t save on this phone'); }
  function plClock(ms) { const d = ms ? new Date(ms) : new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad2).join(':'); }
  function plSpent(s) { return (PLAN.minutes(plClock()) - PLAN.minutes(s.from || plClock())) * 60; }
  // What a plan is built from: Practice's clubs and what else the page knows (PLAN.build's me).
  function plInfo(pc) {
    const clubs = {}, last = (has) => data.sessions.reduce((m, s) => (String(s.date || '') > m && C.sessionShots(s).some(has) ? String(s.date) : m), '');
    Object.keys(pc).forEach((c) => { clubs[c] = { entry: pc[c].entry, typical: pc[c].typical, last: pc[c].last, date: pc[c].session.date || '' }; });
    return { clubs, have: carried(pc), matrix: C.wedgeMatrix(data.sessions, PRACTICE_POOL), combine: combinePlanFor(pc),
      lastCombine: last((x) => C.isNum(x.target_yds)), lastWedges: last((x) => !!x.swing), equipment: data.equipment, today: todayISO(), drill: focusDrillKey };
  }
  function plBuild(st, pc) { return PLAN.build(plInfo(pc), st.size || PLAN.usualSize(data.sessions), st); }
  // The newest finished plan whose shots aren't in yet.
  function plWaiting() {
    const p = data.plans[data.plans.length - 1];
    return p && daysSince(p.date) <= PL_WAIT && !data.sessions.some((s) => s.date === p.date && shotCount(s)) ? p : null;
  }

  // ----- In words -----
  function plClub(c) { const n = C.clubName(c, data.clubs); return n.charAt(0).toLowerCase() + n.slice(1); }
  function plDrill(k) { const d = drillFor(k); return d ? fillText(d.name) : 'Drill'; }
  function plName(s) { return PLAN.name(s, plClub, plDrill); }
  function plBalls(steps) { return steps.reduce((n, s) => n + (s.skipped ? 0 : s.balls), 0); }
  function plMins(balls) { return Math.max(5, 5 * Math.round(balls * PLAN.pace(data.sessions) / 300)); }
  // "a warm-up, your 4 iron and 7 iron, pitching wedge swings, 3 clubs with old numbers and the combine"
  function plSummary(plan) {
    const on = plan.blocks.filter((b) => !b.off), of = (id) => on.find((b) => b.id === id), work = on.filter((b) => /^(work|more)/.test(b.id));
    return joinAnd([of('warm') ? 'a warm-up' : '', work.length ? `your ${joinAnd(work.map((b) => plClub(b.club)))}` : '', of('wedges') ? `${plClub(of('wedges').club)} swings` : '',
      of('fresh') ? (of('fresh').clubs.length === 1 ? `your ${plClub(of('fresh').clubs[0])}` : `${of('fresh').clubs.length} clubs with old numbers`) : '', of('combine') ? 'the combine' : ''].filter(Boolean));
  }
  // The rows at the top of Practice: start a plan, or carry on with the one he's in the middle of;
  // and the photos the last one is waiting for.
  function plTeaser(pc) {
    if (!PLAN) return '';
    const st = plState(), wait = st.now ? null : plWaiting(), row = (action, ico, title, desc, more) => `<button type="button" class="setting-row pl-row${more || ''}" data-action="${action}"><span class="head-ico">${icon(ico)}</span><span class="set-text"><span class="set-title">${esc(title)}</span><span class="set-desc">${esc(desc)}</span></span>${icon('chevron', 'chev')}</button>`;
    if (st.now) return row('pl-open', 'run', 'Carry on with your range plan', `Step ${st.now.at + 1} of ${st.now.steps.length}: ${plName(st.now.steps[st.now.at])}`, ' on');
    const plan = plBuild(st, pc);
    return (wait && PHOTO ? row('pl-photos', 'camera', `Add your shots from ${C.fmtDate(wait.date, { short: true })}`, 'Photos of the All shots list: your plan marks which balls were which') : '')
      + (plan.blocks.length ? row('pl-open', 'target', 'Range plan', plan.balls ? `${plural(plan.balls, 'ball')} for your next trip: ${plSummary(plan)}` : 'Pick what goes in it') : '');
  }

  // ----- Setting one up -----
  // A part of the plan: its title, and what it is.
  function plBlock(b, me) {
    const short = (iso) => C.fmtDate(iso, { short: true });
    if (b.id === 'warm') return ['Warm-up', `Easy swings with your ${plClub(b.club)}, kept out of your numbers.`];
    if (b.id === 'wedges') return [`Wedge swings: ${plClub(b.club)}`, `${b.steps[0].balls} each to ${joinAnd(b.steps.map((s) => s.swing))}, for your wedge matrix.`];
    if (b.id === 'fresh') {
      const never = b.clubs.filter((c) => !me.clubs[c] || !me.clubs[c].last), n = b.clubs.length;
      return ['Fresh numbers', `${b.steps[0].balls} full swings ${n > 1 ? 'each ' : ''}with your ${joinAnd(b.clubs.map(plClub))}. ${never.length === n ? `${n > 1 ? 'They have' : 'It has'} no range numbers yet.` : `${n > 1 ? 'Their' : 'Its'} numbers are more than 6 weeks old${never.length ? ', or missing' : ''}.`}`];
    }
    if (b.id === 'combine') {
      const yds = b.steps.filter((s) => s.club !== 'Driver').map((s) => s.target_yds), list = C.combines(data.sessions), was = list[list.length - 1];
      return ['Combine', `${b.steps[0].balls} balls each at ${joinAnd(yds.map(String))} yds${yds.length < b.steps.length ? `, then ${b.steps[0].balls} drives` : ''}, scored out of 100. ${was ? `Last time: ${was.score}, on ${short(was.session.date)}.` : 'Your first one sets the targets, so every one after it compares.'}`];
    }
    const why = b.need.focus && b.need.focus.why, d = b.steps.find((s) => s.kind === 'drill'), full = b.steps[b.steps.length - 1];
    return [`${b.id === 'work' ? 'Work on' : 'Then'} your ${plClub(b.club)}`, `${why ? `${b.need.date ? short(b.need.date) + ': ' : ''}${why} ` : ''}${d ? `${plDrill(d.drill)}${d.club !== b.club ? ` with your ${plClub(d.club)}` : ''} for ${d.balls} balls, then ${full.balls} full swings.` : `${full.balls} full swings.`}`];
  }
  function plSetupHtml(st, pc) {
    const me = plInfo(pc), usual = data.sessions.some((s) => shotCount(s) >= 20) ? PLAN.usualSize(data.sessions) : 0, size = st.size || usual || 60, plan = PLAN.build(me, size, st), spare = size - plan.balls;
    const need = PLAN.needs(me)[0], auto = PLAN.wedgeFor(me), wedges = C.sortClubs(me.have.filter((c) => C.WEDGES.test(c)));
    const pick = (id, label, first, list, cur) => `<div class="field"><label for="${id}">${label}</label><select id="${id}" data-change="${id === 'plClub' ? 'pl-club' : 'pl-wedge'}"><option value="">${esc(first)}</option>${list.map((c) => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(C.clubName(c, data.clubs))}</option>`).join('')}</select></div>`;
    const rows = plan.blocks.map((b) => {
      const w = plBlock(b, me);
      return `<li><label class="gm-check pl-block${b.off ? ' off' : ''}"><input type="checkbox" data-change="pl-block" data-id="${esc(b.id)}"${b.off ? '' : ' checked'}><span class="pl-bt"><span class="pl-bn">${esc(w[0])}</span><span class="pl-bw">${esc(w[1])}</span></span><span class="pl-bc">${b.balls}<span class="sr"> balls</span></span></label></li>`;
    }).join('');
    return `<button class="back" data-action="pl-close">${icon('chevron')}Practice</button>
      <h2 id="plTitle" tabindex="-1">Range plan</h2>
      <p class="lead">A bucket built from your latest numbers. Start it at the range, and it takes you through it a step at a time.</p>
      <div class="card"><h3>How many balls?</h3>
        <div class="chips pl-sizes" role="group" aria-label="Balls">${PLAN.SIZES.map((n) => `<button type="button" class="chip" data-action="pl-size" data-n="${n}" aria-pressed="${n === size}">${n}</button>`).join('')}</div>
        ${usual ? `<p class="hint">Your usual trip is about ${usual}.</p>` : ''}</div>
      <div class="card"><h3>${plan.balls ? `${plural(plan.balls, 'ball')}, about ${plMins(plan.balls)} minutes` : 'Nothing picked'}</h3>
        <ul class="plain pl-blocks">${rows}</ul>
        ${spare >= 5 && plan.balls ? `<p class="hint">That leaves ${spare} of the ${size} for whatever you like.</p>` : ''}
        <details class="more"${ui.trip.clubs ? ' open' : ''} id="plClubs"><summary>Change the clubs</summary>
          ${pick('plClub', 'Club to work on', `The one that needs it most${need ? ` (${plClub(need.club)})` : ''}`, C.sortClubs(me.have), st.club)}
          ${wedges.length > 1 ? pick('plWedge', 'Wedge swings with', `Pick for me${auto ? ` (${plClub(auto)})` : ''}`, wedges, st.wedge) : ''}</details></div>
      <button class="btn primary block pl-start" data-action="pl-start"${plan.balls ? '' : ' disabled'}>Start</button>
      <p class="hint">Tap Done after the last ball of each step. At the end, take photos of the range’s All shots list and add them here: the times tell which balls were which, so the wedge swings and the combine fill in by themselves.</p>`;
  }

  // ----- Hitting it -----
  // The numbers to aim for on a step, as [label, value] pairs.
  function plAims(s, pc) {
    const k = pc[s.club], stand = chartStandIns()[s.club], out = [];
    if (s.kind === 'full' || s.kind === 'fresh') {
      const G = k && !k.chart ? C.clubGoals(k.entry, s.club, data.equipment, { typical: k.typical }) : null, zone = G && G.goals.find((g) => g.id === 'carry');
      if (zone) out.push(['Carry', `${zone.lo}–${zone.hi} yds`]);
      else if (stand) out.push(['Your chart says', `${chartNum(stand.carry_yds)} yds`]);
      out.push(['Offline', `${C.GOALS.lineFt} ft or less`]);
    }
    if (s.kind === 'wedge') {
      const m = (C.wedgeMatrix(data.sessions, PRACTICE_POOL)[s.club] || {})[s.swing];
      if (m) out.push(['Last time', `${m.carry} yds`]);
    }
    return out;
  }
  // What to do on a step, in a line or two.
  function plTodo(now, pc) {
    const s = now.steps[now.at], k = pc[s.club];
    if (s.kind === 'warm') return 'Easy swings to loosen up. They’re kept out of your numbers.';
    if (s.kind === 'drill') return s.partial ? 'Easy half swings, kept out of your full-swing numbers.' : 'Full swings, so they count in your numbers.';
    if (s.kind === 'wedge') return `Lead arm back to ${s.swing}, ${SWING_ARMS.find((a) => a[1] === s.swing)[2]}, with the rhythm of a full swing.`;
    if (s.kind === 'fresh') return k && k.last ? `You last hit it on ${sessionWords(k.last)}, so these bring its numbers up to date.` : 'It has no range numbers yet, so these are its first.';
    if (s.kind === 'target') {
      if (s.club === 'Driver') return `Past ${s.target_yds} yds and on line. A drive only loses points for falling short or missing the line.`;
      const first = now.steps.find((x) => x.kind === 'target') === s;
      return `${s.club ? `About your ${plClub(s.club)}, but any club except the driver is fine.` : 'Any club except the driver.'}${first ? ' Each ball scores up to 100 by how close it finishes.' : ''}`;
    }
    const G = k ? C.clubGoals(k.entry, s.club, data.equipment, { typical: k.typical }) : null;
    return G && !G.focus.few ? G.focus.text : 'Every ball counts in your numbers.';
  }
  // When a step was hit: "10:02 to 10:09 AM"
  function plWhen(s) { const a = C.clockTime(s.from.slice(0, 5)), b = C.clockTime(s.to.slice(0, 5)); return `${a.slice(-3) === b.slice(-3) ? a.slice(0, -3) : a} to ${b}`; }
  function plListHtml(steps, at) {
    return `<ol class="pl-list">${steps.map((s, i) => `<li class="${s.skipped ? 'skip' : at == null || i < at ? 'done' : i === at ? 'now' : ''}"${i === at ? ' aria-current="step"' : ''}>${!s.skipped && (at == null || i < at) ? icon('check') : `<span class="pl-n" aria-hidden="true">${i + 1}</span>`}<span class="pl-lt">${esc(plName(s))}<span>${s.skipped ? 'Skipped' : `${plural(s.balls, 'ball')}${s.from && s.to ? ` · ${plWhen(s)}` : ''}`}</span></span></li>`).join('')}</ol>`;
  }
  // How a step is done, under its card: the drill's animation and steps, or the clock face.
  function plHow(s) {
    const d = s.kind === 'drill' ? drillFor(s.drill) : null;
    if (d) {
      return `<div class="card pl-how"><h3>${esc(fillText(d.name))}</h3>${artHtml(d.art, s.drill, fillText(d.name))}
        <ol>${d.steps.map((x) => `<li>${esc(fillText(x))}</li>`).join('')}</ol>${drillVideo(d)}</div>`;
    }
    return s.kind === 'wedge' ? `<div class="card pl-how"><h3>Back to ${s.swing}</h3>${swingClockSvg(s.swing)}</div>` : '';
  }
  function plRunHtml(st, pc) {
    const now = st.now, i = now.at, s = now.steps[i], n = now.steps.length, next = now.steps[i + 1], target = s.kind === 'target', drive = target && s.club === 'Driver';
    const all = plBalls(now.steps), done = plBalls(now.steps.slice(0, i)), before = now.steps.slice(0, i).reverse().find((x) => !x.skipped);
    const title = target ? 'Combine' : s.kind === 'wedge' ? `Swing to ${s.swing}` : s.kind === 'warm' ? 'Warm-up' : s.kind === 'drill' ? plDrill(s.drill) : 'Full swings';
    // the shots are told apart by club too, so the range's screen has to know which one he's hitting
    const pick = target && !drive ? (!before || before.kind !== 'target' ? 'Pick the club you use on the range’s screen each time you change.' : '')
      : s.club && (!before || before.club !== s.club) ? `Pick the ${plClub(s.club)} on the range’s screen.` : '';
    const aims = plAims(s, pc);
    return `<div class="pl-top"><button class="back" data-action="pl-close">${icon('chevron')}Practice</button><p><strong>Step ${i + 1} of ${n}</strong><span>${done} of ${all} balls hit</span></p></div>
      <div class="pic-bar pl-bar" aria-hidden="true"><i style="width:${f1(100 * done / Math.max(1, all))}%"></i></div>
      <div class="card pl-now">
        <div class="cc-head">${s.club ? clubBadge(s.club, false, true) : ''}<div class="cc-titles"><h2 class="cc-name" id="plTitle" tabindex="-1">${esc(title)}</h2><span class="cc-full">${target ? `Target ${now.steps.filter((x, j) => x.kind === 'target' && j <= i).length} of ${now.steps.filter((x) => x.kind === 'target').length}` : esc(C.clubName(s.club, data.clubs))}</span></div></div>
        <p class="pl-big">${target ? `${s.target_yds}${drive ? '+' : ''} <span>yds</span> <span class="pl-x">${s.balls} balls</span>` : `${s.balls} <span>balls</span>`}</p>
        ${pick ? `<p class="pl-pick">${icon('screen')}<span>${esc(pick)}</span></p>` : ''}
        <p class="pl-do">${esc(plTodo(now, pc))}</p>
        ${aims.length ? `<dl class="pl-aims">${aims.map((a) => `<div><dt>${esc(a[0])}</dt><dd>${esc(a[1])}</dd></div>`).join('')}</dl>` : ''}
        <button class="btn primary block pl-done" data-action="pl-next">${next ? 'Done' : 'Done: finish the plan'}</button>
        ${next ? `<p class="pl-next">Next: ${esc(plName(next))}, ${nb(plural(next.balls, 'ball'))}</p>` : ''}
        <div class="row-actions pl-minor">${i ? '<button class="btn small ghost" data-action="pl-back" aria-label="Back a step">Back</button>' : ''}<button class="btn small ghost" data-action="pl-skip" aria-label="Skip this step">Skip</button></div>
      </div>
      ${plHow(s)}
      <details class="more pl-all"><summary>The whole plan</summary>${plListHtml(now.steps, i)}</details>
      ${ui.trip.ending ? `<div class="card pl-end" id="plEnd" tabindex="-1"><h3>End the plan here?</h3><p class="note">What you’ve hit so far is kept, so your photos can still be marked from it.</p>
        <div class="row-actions"><button class="btn small" data-action="pl-finish">Finish here</button><button class="btn small ghost" data-action="pl-keep">Keep going</button><button class="btn small danger" data-action="pl-drop">Throw it away</button></div></div>`
      : '<button type="button" class="link-btn pl-endb" data-action="pl-end">End the plan</button>'}`;
  }

  // ----- Finished -----
  // Where its times are saved: under the finished plan.
  function plSyncHtml(id) {
    if (!data.plans.some((x) => x.id === id)) return '';
    if (!local.plans.some((x) => x.id === id)) return '<span class="ok">✓ Its times are saved for every phone.</span>';
    if (!ghReady()) return `Its times are only on this phone, so add the photos on this one. Or ${isMatthew() ? 'send the photos to Claude' : 'text the photos to Matthew'} with the plan’s times: <button type="button" class="link-btn" data-action="pl-copy">Copy the times</button>`;
    if (seBusy) return 'Saving its times to GitHub…';
    return `<span class="warn">Its times aren’t on other phones yet.${seError ? ' ' + esc(seError) : ''}</span> <button type="button" class="link-btn" data-action="pl-sync">Try again</button>`;
  }
  // The plan's times to paste into a message.
  function plText(p) {
    return [`${playerName()}’s range plan, ${C.fmtDate(p.date)} (times by this phone’s clock)`]
      .concat(p.steps.map((s) => `${s.from}–${s.to} ${plName(s)}, ${plural(s.balls, 'ball')}${s.partial && s.kind === 'drill' ? ' (half swings)' : s.kind === 'target' && s.club === 'Driver' ? ` (${s.target_yds} yds or more)` : ''}`)).join('\n');
  }
  function plDoneHtml(p) {
    const mins = Math.round(PLAN.minutes(p.steps[p.steps.length - 1].to) - PLAN.minutes(p.steps[0].from));
    return `<button class="back" data-action="pl-close">${icon('chevron')}Practice</button>
      <h2 id="plTitle" tabindex="-1">Plan finished</h2>
      <div class="card"><h3>Now add your shots</h3>
        <p class="note">Before you leave, take photos of the range’s All shots list: straight on, every column showing, and a few of the same rows in each photo as in the one before. Then add them here, now or later, and each ball is marked from the plan.</p>
        ${PHOTO ? `<div class="row-actions"><button class="btn primary block" data-action="pl-photos">${icon('camera')}Add shots from photos</button></div>` : ''}
        <p class="se-sync" id="plSync">${plSyncHtml(p.id)}</p></div>
      <div class="card"><h3>${plural(plBalls(p.steps), 'ball')}${mins > 1 ? ` in ${mins} minutes` : ''}</h3>${plListHtml(p.steps, null)}</div>`;
  }
  function plHtml(pc) {
    const st = plState(), p = ui.trip.done && !st.now ? data.plans.find((x) => x.id === ui.trip.done) : null;
    return `<div class="pl">${st.now ? plRunHtml(st, pc) : p ? plDoneHtml(p) : plSetupHtml(st, pc)}</div>`;
  }
  // The plan from its top, with the focus on its heading, so a screen reader reads the new step.
  function plShow() {
    renderTips();
    $('#view-tips').scrollIntoView({ block: 'start' });
    const h = $('#plTitle');
    if (h) h.focus({ preventScroll: true });
  }
  // The plan's over: the steps he hit are kept with their times, for the photos. null: none were.
  function plFinish(st) {
    const p = PLAN.forFile(st.now);
    st.now = null;
    plStore(st);
    Object.assign(ui.trip, { ending: false, done: p.steps.length ? p.id : null });
    if (!p.steps.length) return null;
    local.plans = PLAN.merge(local.plans, [p]).slice(-PLAN.KEEP);
    saveLocal();
    data = merge();
    return p;
  }
  // A plan left alone for 4 hours is over too: its last step is taken to have ended about when its
  // balls would have been hit.
  function plTidy() {
    if (!PLAN) return;
    const st = plState(), now = st.now;
    if (!now || Date.now() - now.tapped < TRIP_KEEP_MS) return;
    const s = now.steps[now.at];
    s.to = plClock(now.tapped + 1000 * Math.max(180, 1.5 * s.balls * PLAN.pace(data.sessions)));
    plFinish(st);
    Object.assign(ui.trip, { open: false, done: null });
  }
  function plRunning() { return !!PLAN && !!plState().now; }
  // The steps he's hit so far of the plan he's in the middle of, the one he's on up to now.
  function plSoFar(now) {
    return PLAN.forFile({ id: now.id, date: now.date, steps: now.steps.map((s, i) => (i === now.at && s.from && plSpent(s) >= PL_QUICK ? Object.assign({}, s, { to: plClock().slice(0, 5) }) : s)) });
  }
  // A choice on the setup page, kept for this plan.
  function plPick(fn) {
    const st = plState(), box = $('#plClubs');
    ui.trip.clubs = !!box && box.open;
    fn(st);
    plStore(st);
    renderTips();
  }
  // His taps: Done, Skip and Back. A second tap within a second is taken as a slip of the thumb.
  let plTapped = 0;
  function plStep(how) {
    if (Date.now() - plTapped < 900) return;
    plTapped = Date.now();
    const st = plState(), now = st.now;
    if (!now) { plShow(); return; }
    const s = now.steps[now.at], t = plClock();
    ui.trip.ending = false;
    if (how === 'back') {
      if (!now.at) return;
      const p = now.steps[now.at - 1], from = s.from;
      delete s.from; delete s.to;
      if (p.skipped) { delete p.skipped; p.from = from || t; }
      delete p.to;
      now.at--;
    } else {
      if (how === 'skip' && plSpent(s) < PL_QUICK) { delete s.from; s.skipped = true; } else s.to = t;
      if (now.at === now.steps.length - 1) { plOver(st); return; }
      now.at++;
      now.steps[now.at].from = t;
    }
    now.tapped = Date.now();
    plStore(st);
    plShow();
  }
  function plOver(st) {
    const p = plFinish(st);
    if (!p) toast('Nothing was hit, so the plan isn’t kept');
    plShow();
    syncSessions(true);
  }
  // ----- Practice: the short-game tests (js/short.js): the putts and chips the range can't see -----
  // key('short') keeps a test he's in the middle of as he taps, so a locked phone loses nothing:
  // { putt: { where, got: { spot: how many }, tapped }, chip: … (null: none), last: { putt: where the
  // last one was } }. A finished one goes into local.tests, and from there into the data file
  // (syncSessions), as one deleted goes by local.testsGone.
  function sgState() {
    const d = loadJSON(key('short')), o = d && typeof d === 'object' ? d : {}, st = { last: {} };
    SG.KINDS.forEach((k) => {
      const T = SG.testOf(k), r = o[k], got = {}, place = (w) => (SG.placeOf(k, w) ? w : T.where[0][0]);
      st.last[k] = place((o.last || {})[k]);
      st[k] = null;
      if (!r || typeof r !== 'object') return;
      T.spots.forEach((s) => { const v = (r.got || {})[s]; if (C.isNum(v) && v % 1 === 0 && v >= 0 && v <= SG.BALLS) got[s] = v; });
      st[k] = { where: place(r.where), got, tapped: Number(r.tapped) || 0 };
    });
    return st;
  }
  function sgStore(st) { if (!saveJSON(key('short'), st)) toast('Couldn’t save on this phone'); }
  function sgPlace(t) { return SG.placeOf(t.test, t.where).toLowerCase(); }
  function sgView() {
    const st = sgState();
    return SG.KINDS.map((k) => `<div class="card sg" id="sg-${k}">${sgCardHtml(k, st)}</div>`).join('') + `<p class="se-sync" id="sgSync">${sgSyncHtml()}</p>`;
  }
  function sgCardHtml(kind, st) {
    const T = SG.testOf(kind), run = (st || sgState())[kind], list = data.tests.filter((t) => t.test === kind);
    return `<div class="card-head"><span class="head-ico">${icon(kind === 'putt' ? 'flag' : 'target')}</span><h3 class="card-title" id="sg-${kind}-h" tabindex="-1">${T.name}</h3></div>
      ${run ? sgRunHtml(T, run) : list.length ? sgDoneHtml(T, list) : `<p class="note">${sgIntro(T)}</p><div class="row-actions"><button type="button" class="btn primary" data-action="sg-start" data-test="${kind}">Start the ${T.name.toLowerCase()}</button></div>`}
      ${sgHowHtml(T, !run && !list.length)}`;
  }
  function sgIntro(T) {
    const n = T.spots.length * SG.BALLS, from = `${SG.BALLS} from each spot, ${T.spots[0]} to ${T.spots[T.spots.length - 1]} ${T.unit}`;
    return T.id === 'putt' ? `${n} putts, ${from}, counting the ones that drop. It takes about 10 minutes, and scores you against golfers of each handicap.`
      : `${n} chips to a towel, ${from}, counting the ones that stop within 5 ft of it. It takes about 10 minutes, and scores you against golfers of each handicap.`;
  }
  // A test he's doing: a row of 0 to 5 for each spot.
  function sgRunHtml(T, run) {
    const chip = T.id === 'chip', S = SG.score({ test: T.id, got: run.got }), left = T.spots.length - S.n;
    const rows = T.spots.map((s) => `<div class="bk-cells sg-row" role="group" aria-label="From ${s} ${T.unit}, how many of ${SG.BALLS} ${chip ? 'stopped within 5 ft' : 'dropped'}"><span class="sg-at">${s} ${T.unit}</span>${Array.from({ length: SG.BALLS + 1 }, (q, n) =>
      `<button type="button" data-action="sg-got" data-test="${T.id}" data-spot="${s}" data-v="${n}" aria-pressed="${run.got[s] === n}">${n}</button>`).join('')}</div>`).join('');
    const part = S.bands.filter((b) => b.n).map((b) => `${b.made} of ${b.of} ${chip ? 'within 5 ft' : 'from ' + b.band.name}`), need = S.bands[0].band.spots.filter((s) => !C.isNum(run.got[s]));
    return `<p class="note">${SG.BALLS} ${chip ? 'chips' : 'putts'} from each spot. Tap how many ${chip ? 'stopped within 5 ft of the towel' : 'dropped'}.</p>
      <div class="chips sg-where" role="group" aria-label="Where you are">${T.where.map(([v, l]) => `<button type="button" class="chip" data-action="sg-where" data-test="${T.id}" data-v="${v}" aria-pressed="${run.where === v}">${l}</button>`).join('')}</div>
      <div class="sg-rows">${rows}</div>
      <p class="sg-sofar" role="status">${part.length ? `${esc(andList(part))}${left ? ` so far, ${plural(left, 'spot')} to go` : ''}.` : 'Nothing marked yet.'}</p>
      ${S.n && need.length ? `<p class="hint">For a score against other golfers it needs ${esc(SG.spotWords(T.id, need))} too.</p>` : ''}
      <div class="row-actions"><button type="button" class="btn primary" data-action="sg-save" data-test="${T.id}"${S.n ? '' : ' disabled'}>${S.n && left ? 'Save what’s marked' : 'Save the test'}</button><button type="button" class="btn ghost" data-action="sg-drop" data-test="${T.id}">${S.n ? 'Throw it away' : 'Cancel'}</button></div>`;
  }
  // His latest test: its score, what that is on the course, and the ones before.
  function sgDoneHtml(T, list) {
    const t = list[list.length - 1], S = SG.score(t), chip = T.id === 'chip', short = (iso) => C.fmtDate(iso, { short: true }), full = S.bands.filter((b) => b.full);
    const tiles = (full.length ? full : [Object.assign({ band: null }, S)]).map((b) => {
      const c = b.band ? SG.change(list, t, b.band) : null, top = b.band ? SG.best(list, T.id, b.band, t.where) : null, first = !top || list.filter((x) => x.where === t.where && SG.tally(x.got, b.band.spots).full).length < 2;
      const was = c ? short(c.was.date) : '', delta = !c ? null : c.sig ? { cls: c.d > 0 ? 'up' : 'down', dir: c.d > 0 ? 'up' : 'down', text: `${Math.abs(c.d)} ${c.d > 0 ? 'more' : 'fewer'} than ${was}` }
        : { cls: 'same', text: `About the same as ${was}${c.d ? ` (${c.d > 0 ? '+' : '−'}${Math.abs(c.d)})` : ''}` };
      return kpi({ label: chip ? 'Within 5 ft' : b.band ? `From ${b.band.name}` : `From ${SG.spotWords(T.id, T.spots.filter((s) => C.isNum(t.got[s])))}`, value: Math.round(b.pct) + '%', meter: b.pct,
        sub: `${b.made} of ${b.of}${first ? '' : top.t === t ? ', your best' : `, best ${top.made}`}`, delta });
    });
    const steady = full.map((b) => ({ b, l: SG.lately(list, t, b.band) })).filter((x) => x.l);
    const table = full.length ? `<h4 class="cc-sub">What golfers do on the course</h4>
      <div class="table-wrap"><table class="matrix sg-t"><thead><tr><th scope="col"><span class="sr">Golfer</span></th>${full.map((b) => `<th scope="col">${esc(b.band.name)}</th>`).join('')}</tr></thead><tbody>
        <tr class="sg-you"><th scope="row">You</th>${full.map((b) => `<td>${Math.round(b.pct)}%</td>`).join('')}</tr>
        ${full[0].band.norms.map((r, i) => `<tr><th scope="row">${esc(r.who)}</th>${full.map((b) => { const q = SG.rungs(b.band, b.pct)[i]; return `<td>${q.got ? '<span class="sg-ok" aria-hidden="true">✓</span><span class="sr">You reach </span>' : ''}${q.pct}%</td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div>` : '';
    const drill = sgDrill(T.id), d = drill && drillFor(drill);
    return `<p class="sg-when">${esc(C.fmtDate(t.date))} · ${esc(SG.placeOf(T.id, t.where))}</p>
      <div class="kpis">${tiles.join('')}</div>
      ${full.map((b) => `<p class="sg-say">${esc(SG.says(t, b))}</p>`).join('')}
      ${steady.length ? `<p class="sg-say">Your last ${SG.RECENT} there together: ${esc(andList(steady.map((x) => `${Math.round(x.l.pct)}% ${chip ? 'within 5 ft' : 'from ' + x.b.band.name}`)))}. That’s steadier than any one test.</p>` : ''}
      <div class="row-actions"><button type="button" class="btn primary" data-action="sg-start" data-test="${T.id}">Do the test again</button>${d ? `<button type="button" class="btn ghost" data-action="goto-tip" data-goto="short" data-drill="${esc(drill)}">Drill: ${esc(fillText(d.name))} ${icon('chevron')}</button>` : ''}</div>
      ${table}
      ${full.length ? `<p class="hint">${chip ? '' : t.where === 'mat' ? 'A flat mat is easier than a real green, so aim to beat these, not just match them. ' : ''}${full[0].of} ${chip ? 'chips' : 'putts'} is a small sample: a couple either way is luck.</p>` : `<p class="hint">To see how it compares with other golfers, do ${chip ? `all ${T.spots.length} spots` : `every spot from ${T.bands[0].name}`}.</p>`}
      <details class="more"${sgFold(T.id, 'all', false)}><summary data-action="sg-fold" data-test="${T.id}" data-v="all">Every test (${list.length})</summary><ul class="sg-all">${list.slice().reverse().map((x) => `<li><span><strong>${esc(C.fmtDate(x.date))}</strong> <span class="muted">${esc(sgPlace(x))}</span><br>${esc(SG.line(x))}</span><button type="button" class="icon-btn" data-action="sg-del" data-id="${esc(x.id)}" aria-label="Delete the test from ${esc(C.fmtDate(x.date))}">×</button></li>`).join('')}</ul></details>`;
  }
  // The player's own drill for it, from the Drills section ('short:0'), or ''.
  function sgDrill(kind) {
    const t = TIPS[playerId], f = t && Array.isArray(t.focus) ? t.focus.find((x) => x.id === 'short') : null;
    const i = f ? f.drills.findIndex((d) => (kind === 'putt' ? /putt/i : /chip|up.and.down/i).test(d.search || d.name)) : -1;
    return i < 0 ? '' : 'short:' + i;
  }
  function sgHowHtml(T, open) {
    const li = T.id === 'putt' ? [`Mark the spots 3 to 9 ft from the hole, a foot apart (tape, tees or coins). Short of room? Stop where the room does: the first four are enough for a score.`,
      'No hole at home? Cut a paper circle 4¼ in wide, a real hole’s size. A putt counts if it rolls over it and stops within 2 ft.',
      '5 putts from each spot, nearest first, and every one counts. On a green, go round the hole, so it isn’t the same putt 5 times.']
      : ['Lay a towel down and pace out 5, 10, 15 and 20 yds from it: a big step is about a yard. Make sure there’s no window behind it.',
        '5 chips from each spot, nearest first, with the same club every time.',
        'Count the ones that stop within 5 ft of the towel, about two steps. Short of room? Do the spots you can; the averages need all four.'];
    const src = T.id === 'putt' ? 'The averages are from real rounds: Shot Scope’s golfers at each handicap, putting from 3 to 6 and 6 to 9 ft, and the PGA Tour’s from the same spots as yours (published by MyGolfSpy and GOLF.com). 6 ft counts in both.'
      : 'The averages are from real rounds: Shot Scope’s golfers at each handicap, chipping from inside 25 yds, good lies and bad (published by MyGolfSpy).';
    return `<details class="more"${sgFold(T.id, 'how', open)}><summary data-action="sg-fold" data-test="${T.id}" data-v="how">How to do it</summary><ol class="sg-how">${li.map((x) => `<li>${x}</li>`).join('')}</ol><p class="hint">${src}</p></details>`;
  }
  // Where the tests are saved: under both of them.
  function sgSyncHtml() {
    if (!SG || !(data.tests.length + local.testsGone.length)) return '';
    if (!(local.tests.length + local.testsGone.length)) return '<span class="ok">✓ Saved for every phone.</span>';
    if (!ghReady()) return 'Saved on this phone only. <button type="button" class="link-btn" data-action="open-gh">Save for every phone</button>';
    if (seBusy) return 'Saving to GitHub…';
    return `<span class="warn">Not on other phones yet.${seError ? ' ' + esc(seError) : ''}</span> <button type="button" class="link-btn" data-action="sg-sync">Try again</button>`;
  }
  // Whether one of a card's parts is open: as he last left it (ui.sgFold), so a save that redraws the
  // page doesn't close the list he's in, or as it starts.
  function sgFold(kind, part, open) {
    const was = ui.sgFold[kind + ':' + part];
    return (was === undefined ? open : was) ? ' open' : '';
  }
  // One of the cards drawn again; top: on to its next stage, from its heading for a screen reader, with
  // how to do it open or not as that stage starts.
  function sgPaint(kind, top) {
    const box = $('#sg-' + kind);
    if (!box) return;
    if (top) delete ui.sgFold[kind + ':how'];
    box.innerHTML = sgCardHtml(kind);
    const note = $('#sgSync');
    if (note) note.innerHTML = sgSyncHtml();
    if (top) { box.scrollIntoView({ block: 'start' }); $(`#sg-${kind}-h`).focus({ preventScroll: true }); }
  }
  function sgRunning(kind, fn) {
    const st = sgState();
    if (!st[kind]) return;
    fn(st[kind], st);
    sgStore(st);
    sgPaint(kind);
  }
  function sgSave(kind) {
    const st = sgState(), run = st[kind];
    if (!run || !Object.keys(run.got).length) return;
    // the day and time of his last tap, for one finished earlier and saved now
    const d = new Date(run.tapped || Date.now()), date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, clock = [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad2);
    local.tests = SG.merge(local.tests, [{ id: `${kind}-${date}-${clock.join('')}`, test: kind, date, time: clock.slice(0, 2).join(':'), where: run.where, got: run.got }]);
    saveLocal();
    st[kind] = null; st.last[kind] = run.where;
    sgStore(st);
    data = merge();
    renderGoals();
    sgPaint(kind, true);
    if (ghReady()) syncSessions(true); else toast('Saved on this phone');
  }
  function sgDelete(id) {
    const t = data.tests.find((x) => x.id === id);
    if (!t || !confirm(`Delete the ${SG.testOf(t.test).name.toLowerCase()} from ${C.fmtDate(t.date)}?\n\n${SG.line(t)}.`)) return;
    const own = local.tests.some((x) => x.id === id);
    local.tests = local.tests.filter((x) => x.id !== id);
    // (one that's on its way up as he deletes it comes off the file next time)
    if ((!own || seBusy) && local.testsGone.indexOf(id) < 0) local.testsGone.push(id);
    saveLocal();
    data = merge();
    renderGoals();
    sgPaint(t.test);
    toast('Test deleted');
    if (local.testsGone.length) syncSessions(true);
  }

  function renderTips() {
    const el = $('#view-tips');
    const t = TIPS[playerId];
    plTidy();
    const pc = practiceClubs();
    if (PLAN && ui.trip.open) { el.innerHTML = plHtml(pc); artStart(); return; }
    const clubs = C.sortClubs(Object.keys(pc));
    if (clubs.length && (!ui.practiceClub || !pc[ui.practiceClub])) ui.practiceClub = clubs[0];
    const refs = {};
    clubs.forEach((c) => { refs[c] = C.strikeReference(pc[c].pooled, c, data.equipment); });
    const longest = Math.max(1, ...clubs.map((c) => pc[c].chart ? C.chartMid(pc[c].chart.carry_yds) : Math.max(refs[c] ? refs[c].carry : 0, pc[c].typical || 0)));
    const charted = clubs.filter((c) => pc[c].chart);
    const latestHit = clubs.reduce((m, c) => (pc[c].last > m ? pc[c].last : m), '');
    // how old a club's numbers are: its newest session in the pool
    const numbersDate = (c) => pc[c].sessions.reduce((m, x) => (String(x.date || '') > m ? String(x.date || '') : m), '');
    const isOld = (c) => !pc[c].chart && daysSince(numbersDate(c)) > OLD_DAYS;
    const rows = clubs.map((c) => {
      const e = pc[c].entry, r = refs[c], ty = pc[c].typical, nw = C.needsWork(e).length, ch = pc[c].chart;
      let sub = [r ? `pure strike\u00a0${r.carry}${pureFrom(r)}` : '', r && r.metrics.ball_speed_mph ? `${C.pureSpeed(r)}+\u00a0mph ball\u00a0speed` : '',
        pc[c].carries < FEW_CARRIES ? `only ${plural(pc[c].carries, 'solid shot')} with a carry so far` : '',
        pc[c].last && (pc[c].last < latestHit || isOld(c)) ? `last hit ${C.fmtDate(pc[c].last, { short: true })}` : ''].filter(Boolean).join(' · ');
      // A club the chart stands in for leads with the chart's number; the older range numbers go under it, dated.
      if (ch) sub = `Range, ${dateSpan(pc[c].sessions)}: ${[C.isNum(ty) ? `typical\u00a0${ty}${fewCarries(pc[c])}` : '', r ? `pure strike\u00a0${r.carry}${pureFrom(r)}` : ''].filter(Boolean).join(' · ')}`;
      const big = ch ? C.chartMid(ch.carry_yds) : C.isNum(ty) ? ty : r ? r.carry : null;
      const bigTxt = ch ? `${chartNum(ch.carry_yds)} <span class="yr-u">yds · your chart</span>` : big != null ? `${big} <span class="yr-u">yds</span>` : '—';
      return `<li><button class="yard-row${isOld(c) ? ' old' : ''}" data-action="practice-club" data-club="${esc(c)}" aria-pressed="${c === ui.practiceClub}">
        ${clubBadge(c, true)}
        <span class="yr-main"><span class="yr-top"><span class="yr-carry">${bigTxt}</span>${nw ? NW_PILL : ''}</span>
          ${big != null ? (() => {
            // the typical carry, then on to the pure strike, with its number at the end
            const w = big / longest * 100, pure = !ch && r && r.carry > big ? (r.carry - big) / longest * 100 : 0;
            return `<span class="yr-bar" aria-hidden="true"><span class="yr-track"><span class="yr-typ" style="width:${f1(w)}%"></span>${pure ? `<span class="yr-pure" style="left:${f1(w)}%;width:${f1(pure)}%"></span>` : ''}</span>${pure ? `<span class="yr-pn" style="left:${f1(w + pure)}%">${r.carry}</span>` : ''}</span>`;
          })() : ''}
          ${sub ? `<span class="yr-sub">${esc(sub)}</span>` : ''}</span>
        ${icon('chevron', 'chev')}</button></li>`;
    }).join('');
    const view = PRACTICE_VIEWS.indexOf(ui.practiceView) < 0 || (ui.practiceView === 'short' && !SG) ? 'range' : ui.practiceView;
    const heads = {
      range: ['At the range', 'Pick the club you’re hitting, aim for its numbers, and check a shot against them.'],
      swing: ['Your swing', 'Step through a swing video and time your tempo. Reviews with the fixes marked are here too.'],
      short: ['Your short game', 'Two tests of what the range can’t see, putting and chipping: the same every time, at home or on a practice green.'],
      drills: ['Tips & drills', t ? fillText(t.intro) : 'Drills for each part of the game.']
    };
    const sections = [['range', 'Range'], ['swing', 'Swing']].concat(SG ? [['short', 'Short game']] : [], [['drills', 'Drills']]);
    const latest = (data.reviews || [])[0];
    const rangeView = `${plTeaser(pc)}${latest ? `<button class="setting-row rv-teaser" data-action="practice-view" data-view="swing"><span class="head-ico">${icon('play')}</span><span class="set-text"><span class="set-title">Swing review: ${esc(C.fmtDate(latest.date, { short: true }))}${latest.club ? ' · ' + esc(C.clubName(latest.club, data.clubs)) : ''}</span><span class="set-desc">${esc(reviewTeaser(latest))}</span></span>${icon('chevron', 'chev')}</button>` : ''}
      ${clubs.length ? `
        <div class="card"><div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">Your yardages</h3></div>
          <p class="note">How far each club usually carries: the middle of your solid shots, the number to play on the course. The bar’s lighter end runs on to how far a pure strike goes, with its number. Tap a club for its numbers.${charted.length ? ` Your yardage chart’s number leads for ${charted.length === clubs.length ? 'every club' : plural(charted.length, 'club')} until a range session from ${esc(C.fmtDate(data.yardageChart.date, { short: true }))} on has it, as in the game; your earlier range numbers are under it.` : ''}</p>
          <ul class="yard-list">${rows}</ul>
          <button type="button" class="link-btn wy-go" data-action="wy-open">Everyone’s yardages, and what the wind does to them</button>
          <p class="hint">A pure strike is one of your best-struck shots: the top quarter by ball speed, launched at a normal height. Each club uses its last ${PRACTICE_POOL} sessions, so these grow as you improve, and one bad day doesn’t move them.${clubs.some(isOld) ? ' Numbers in grey are more than 6 weeks old: hit those clubs again to bring them up to date.' : ''}</p></div>
        ${chartCard()}
        ${wedgeCard(pc)}
        ${combineCard(pc)}
        <div class="card" id="practiceCard">${practiceCard(ui.practiceClub, pc[ui.practiceClub], t)}</div>
        ${clubsCard(clubs)}`
      : `<div class="card"><h3 class="card-title">Numbers to aim for</h3><p>After ${esc(playerName())}’s first range session, each club’s pure-strike distance and the numbers to aim for show up here, with a quick way to check a shot.</p></div>${chartCard()}`}`;
    const drillsView = t ? `${t.focus.map((f, i) => focusCard(f, i, true)).join('')}
        <div class="card lesson"><div class="card-head"><span class="head-ico">${icon('coach')}</span><h3 class="card-title">Check it with a coach</h3></div><p style="margin-top:6px">${esc(fillText(t.lesson))}</p></div>`
      : `<div class="card"><p class="empty">No drills for ${esc(playerName())} yet. ${data.sessions.some((x) => shotCount(x)) ? 'His range sessions are in, so ask Claude for a plan built from them.' : 'Once his first range sessions are in, ask Claude for a plan built from them.'}</p></div>`;
    el.innerHTML = `
      <div class="hero">${HERO_ART}<span class="hero-k">Practice</span><h2>${esc(heads[view][0])}</h2>
        <p>${esc(heads[view][1])}</p>
        <div class="pv${sections.length > 3 ? ' four' : ''}" role="group" aria-label="Practice sections">${sections.map(([id, label]) =>
          `<button type="button" data-action="practice-view" data-view="${id}" aria-pressed="${id === view}">${label}</button>`).join('')}</div></div>
      ${view === 'swing' ? swingView() : view === 'short' ? sgView() : view === 'drills' ? drillsView : rangeView}`;
    artStart();
  }
  // ----- Swing reviews: key frames from a swing video, marked up, with numbered notes -----
  const SR = window.SwingReview;
  function reviewTeaser(r) {
    const n = (r.fixes || []).length;
    return n ? `${n === 1 ? 'One thing' : n + ' things'} to work on` : 'See the marked-up frames';
  }
  function reviewById(id) { return id === 'example' ? exampleReview() : (data.reviews || []).find((r) => r.id === id) || null; }
  function rvFrameHtml(r, i) {
    const f = r.frames[i], mk = SR ? SR.markup(f) : { svg: '', pins: [] };
    const fw = Number(f.w) || 1, fh = Number(f.h) || 1, ratio = Math.round(fw / fh * 1000) / 1000;
    const media = f.svg || `<img src="${esc(f.src)}" alt="" width="${fw}" height="${fh}" decoding="async">`;
    const pins = mk.pins.map((p) => `<span class="rv-pin ${p.kind}${p.n == null ? ' lab' : ''}${p.at ? ' at-' + p.at : ''}" style="left:${f1(p.x)}%;top:${f1(p.y)}%">${p.n != null ? `<b>${esc(String(p.n))}</b>` : ''}${p.label ? `<span>${esc(p.label)}</span>` : ''}</span>`).join('');
    const notes = (f.notes || []).map((n) => {
      const kind = SR && SR.KINDS[n.kind] ? n.kind : 'ref';
      return `<li class="${kind}"><span class="rv-num${n.n == null ? ' dot' : ''}" aria-hidden="true">${n.n != null ? esc(String(n.n)) : ''}</span><span><strong>${esc(SR ? SR.KINDS[kind] : '')}${n.n != null ? ' ' + esc(String(n.n)) : ''}:</strong> ${esc(n.text)}</span></li>`;
    }).join('');
    return `<div class="rv-stage"><div class="rv-media${ui.rvMarks ? '' : ' clean'}" data-swipe="${esc(r.id)}" style="aspect-ratio:${fw} / ${fh};max-width:calc(min(64vh, 560px) * ${ratio})" role="img" aria-label="${esc(f.label || 'Frame ' + (i + 1))}${(f.notes || []).length ? ': ' + esc(f.notes.map((n) => n.text).join(' ')) : ''}">${media}${mk.svg}${pins}</div></div>
      <div class="rv-bar">
        <button type="button" class="rv-nav" data-action="rv-frame" data-id="${esc(r.id)}" data-i="${i - 1}" aria-label="Previous frame"${i ? '' : ' disabled'}>${icon('chevron', 'flip')}</button>
        <div class="rv-strip" role="group" aria-label="Frames">${r.frames.map((fr, k) => `<button type="button" class="rv-thumb" data-action="rv-frame" data-id="${esc(r.id)}" data-i="${k}" aria-pressed="${k === i}" aria-label="Frame ${k + 1}: ${esc(fr.label || '')}"><span class="rv-timg">${fr.thumb || fr.svg || `<img src="${esc(fr.src)}" alt="" loading="lazy" decoding="async">`}</span><span class="rv-tlabel">${esc(fr.label || String(k + 1))}</span></button>`).join('')}</div>
        <button type="button" class="rv-nav" data-action="rv-frame" data-id="${esc(r.id)}" data-i="${i + 1}" aria-label="Next frame"${i < r.frames.length - 1 ? '' : ' disabled'}>${icon('chevron')}</button>
      </div>
      <div class="rv-tools"><span class="rv-where">Frame ${i + 1} of ${r.frames.length}${f.label ? `: <strong>${esc(f.label)}</strong>` : ''}${C.isNum(f.time_s) ? ` · ${esc(f.time_s.toFixed(2))} s` : ''}</span>
        <button type="button" class="btn small ghost" data-action="rv-marks" aria-pressed="${ui.rvMarks}">${ui.rvMarks ? 'Hide the lines' : 'Show the lines'}</button></div>
      ${notes ? `<ol class="rv-notes">${notes}</ol>` : ''}`;
  }
  function reviewCard(r) {
    const i = Math.max(0, Math.min((ui.rvFrame[r.id] || 0), r.frames.length - 1));
    const sess = r.session_id ? getSession(r.session_id) : null;
    const meta = [r.id === 'example' ? '' : longDate(r.date), SR && SR.VIEWS[r.view], sess ? `from the ${C.shortDevice(sess.device)} session` : ''].filter(Boolean).join(' · ');
    const good = (r.good || []).filter(Boolean), fixes = (r.fixes || []).filter((x) => x && x.text);
    return `<article class="card rv" data-review="${esc(r.id)}">
      ${r.id === 'example' ? '<span class="rv-example">Example: a drawing, not a real swing</span>' : ''}
      <div class="cc-head">${r.club ? clubBadge(r.club, false, true) : `<span class="head-ico">${icon('play')}</span>`}<span class="cc-titles"><span class="cc-name">${esc(r.title || (r.club ? C.clubName(r.club, data.clubs) : 'Swing review'))}</span>${meta ? `<span class="cc-full">${esc(meta)}</span>` : ''}</span></div>
      ${r.summary ? `<p class="rv-sum">${esc(r.summary)}</p>` : ''}
      <div class="rv-viewer" data-review="${esc(r.id)}">${rvFrameHtml(r, i)}</div>
      ${good.length ? `<h4 class="cc-sub">What’s working</h4><ul class="rv-good">${good.map((g) => `<li>${icon('check')}<span>${esc(g)}</span></li>`).join('')}</ul>` : ''}
      ${fixes.length ? `<h4 class="cc-sub">What to work on</h4><ol class="rv-fix">${fixes.map((x, k) => {
        const d = x.drill ? drillFor(x.drill) : null;
        return `<li><span class="rv-fixn" aria-hidden="true">${k + 1}</span><span class="rv-fixt">${esc(x.text)}${d ? `<button class="btn small ghost" data-action="goto-tip" data-goto="${esc(x.drill.split(':')[0])}" data-drill="${esc(x.drill)}">Drill: ${esc(fillText(d.name))} ${icon('chevron')}</button>` : ''}</span></li>`;
      }).join('')}</ol>` : ''}
    </article>`;
  }
  // What a review looks like, drawn with the drill figure, until the first real one arrives.
  const EXAMPLES = {};
  function exampleReview() {
    if (EXAMPLES[playerId] || !DA) return EXAMPLES[playerId] || null;
    const art = { scene: 'swing', club: 'iron', frames: ['address', 'top', 'impact', 'finish'].map((pose) => ({ pose, cap: pose })) };
    const fr = (i, label, marks, notes) => ({ svg: DA.render(art, i, {}), thumb: DA.render(art, i, { thumb: true }), w: 240, h: 200, label, marks, notes });
    const pt = (i) => DA.points(art, i), r1 = (v) => Math.round(v * 10) / 10;
    const a = pt(0), top = pt(1), imp = pt(2), fin = pt(3);
    const headLine = { type: 'line', from: [r1(a.head[0]), 12], to: [r1(a.head[0]), 176], kind: 'ref', dash: true };
    const ex = {
      id: 'example', club: '7i', view: 'face-on', title: '7 iron, face-on',
      summary: 'Send a swing video and it comes back like this: the key frames, with lines drawn on them, numbered notes, and the drills that fix what they show.',
      frames: [
        fr(0, 'Address', [headLine, { type: 'circle', at: a.head.map(r1), r: 16, kind: 'good', n: 1 }],
          [{ n: 1, kind: 'good', text: 'Head over the ball and weight even. The dashed line marks where your head starts.' }]),
        fr(1, 'Top', [headLine, { type: 'circle', at: top.head.map(r1), r: 16, kind: 'issue', n: 1 }, { type: 'arrow', from: [r1(top.head[0] - 30), r1(top.head[1] + 28)], to: [r1(a.head[0] - 2), r1(top.head[1] + 28)], kind: 'fix', n: 2 }],
          [{ n: 1, kind: 'issue', text: 'Your head has slid back, away from the target, off the dashed line.' }, { n: 2, kind: 'fix', text: 'Turn your chest instead, and keep your head over the ball.' }]),
        fr(2, 'Impact', [{ type: 'line', from: imp.hands.map(r1), to: [r1(imp.hands[0]), 190], kind: 'ref', dash: true }, { type: 'arrow', from: [r1(imp.hands[0] + 28), r1(imp.hands[1] + 22)], to: [r1(imp.hands[0] + 5), r1(imp.hands[1] + 4)], kind: 'good', n: 1 }],
          [{ n: 1, kind: 'good', text: 'Hands ahead of the ball at impact: the dashed line from your hands is past the ball.' }]),
        fr(3, 'Finish', [{ type: 'line', from: [r1(fin.leadFoot[0]), 176], to: [r1(fin.leadFoot[0]), 58], kind: 'ref', dash: true }, { type: 'dot', at: [r1(fin.leadFoot[0]), 172], r: 5, kind: 'fix', n: 1 }],
          [{ n: 1, kind: 'fix', text: 'Finish balanced over your front foot, belt buckle to the target, and hold it.' }])
      ],
      good: ['Steady posture at address', 'Hands ahead at impact'],
      fixes: (playerId === 'brother' ? [{ text: 'Keep your head still through the backswing' }, { text: 'Hold a balanced finish' }]
        : [{ text: 'Keep your head still through the backswing', drill: 'turn:1' }, { text: 'Hold a balanced finish', drill: 'turn:2' }])
        .map((x) => (x.drill && !drillFor(x.drill) ? { text: x.text } : x))
    };
    EXAMPLES[playerId] = ex;
    return ex;
  }
  function filmGuide(open) {
    return `<details class="card rv-film"${open ? ' open' : ''}><summary><span class="head-ico">${icon('play')}</span><span>How to film your swing</span></summary>
      <div class="rv-film-body">
        <p class="note">Two camera spots show the most. Tap the pictures to see where the phone goes and what to get in the picture.</p>
        ${artHtml(FILM_ART, 'film', 'How to film your swing')}
        <ul class="rv-tips">
          <li><strong>Face-on:</strong> straight in front of you, across the ball, pointing at your belt buckle.</li>
          <li><strong>Down the line:</strong> behind you, on a line through your hands that runs parallel to the target line, pointing at the target.</li>
          <li>About 10 feet away, at hip height, and level, not tilted. Use a stand or lean the phone on your bag.</li>
          <li>Get your whole body, the ball, and the club at the top of your swing in the picture, with a little room above it. Don’t zoom; move the phone instead.</li>
          <li>Use slow motion if your phone has it, in good light. Film 3 to 5 swings with one club, then open the video here to step through it. For a review, ${sendTo('video')} with the date and the club.</li>
        </ul>
      </div></details>`;
  }
  // Notes on his swing kept in the data file (swing_notes: { date, source, note }), newest first.
  function swingNotesHtml() {
    const list = (data.swingNotes || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (!list.length) return '';
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const when = (d) => { const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(d || ''); return !m ? '' : m[3] ? C.fmtDate(d) : `${MON[+m[2] - 1]} ${m[1]}`; };
    return `<div class="card"><div class="card-head"><span class="head-ico">${icon('coach')}</span><h3 class="card-title">Swing notes</h3></div>
      <ul class="sw-notes">${list.map((x) => `<li><span>${esc(x.note)}${x.source || x.date ? `<span class="muted"> (${esc([when(x.date), x.source].filter(Boolean).join(', '))})</span>` : ''}</span></li>`).join('')}</ul></div>`;
  }
  function swingView() {
    const list = data.reviews || [], mine = ltCard() + fvCard();
    fvLoad(); // (his kept swings come in when they've been read)
    if (list.length) return mine + swingNotesHtml() + list.map(reviewCard).join('') + filmGuide(false);
    const ex = exampleReview();
    return `${mine}${swingNotesHtml()}<div class="card"><div class="card-head"><span class="head-ico">${icon('play')}</span><h3 class="card-title">No swing reviews yet</h3></div>
        <p class="note">Film a few swings and ${sendTo('video')}. Claude pulls out the key frames (setup, top, impact and finish), draws on them to show what’s happening, and adds the fixes and drills here.</p></div>
      ${filmGuide(true)}
      ${ex ? reviewCard(ex) : ''}`;
  }
  // ----- Practice: swing videos -----
  // He opens one from his phone, steps through it a frame at a time, marks its moments (which times
  // his tempo) and draws on it; two he's kept can be compared side by side. A kept video is saved on
  // this phone only (IndexedDB): no video, picture or time of one is ever sent anywhere, and they
  // aren't in the backup. js/swing.js does the sums (window.GolfSwing).
  const SWING = window.GolfSwing;
  let fv = null;       // the video that's open
  let duo = null;      // the two being compared
  let fvKept = null;   // the swings kept on this phone (everyone's), once they've been read
  let fvNoStore = false; // this browser won't keep any
  let fvAllShown = false, fvLastClub = null, fvSpeed = 1;

  // The phone's store: 'swings' (each with its moments, its lines and a small still) and 'videos' (the
  // files themselves, one for all the swings from it).
  let fvDbP = null;
  function fvDb() {
    if (!fvDbP) {
      fvDbP = new Promise((yes, no) => {
        const r = window.indexedDB.open('golfTracker.swings', 1);
        r.onupgradeneeded = () => ['swings', 'videos'].forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
        r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); fvDbP = null; }; d.onclose = () => { fvDbP = null; }; yes(d); };
        r.onerror = () => no(r.error);
        r.onblocked = () => no(new Error('blocked'));
      });
      fvDbP.catch(() => { fvDbP = null; });
    }
    return fvDbP;
  }
  // One piece of work on it, all or nothing: resolves with what `go`'s request found once it's done.
  function fvTx(stores, mode, go) {
    return fvDb().then((db) => new Promise((yes, no) => {
      const t = db.transaction(stores, mode), r = go(t);
      t.oncomplete = () => yes(r ? r.result : undefined);
      t.onabort = () => no(t.error || new Error('stopped'));
    }));
  }
  function fvLoad() {
    if (fvKept || fvLoad.p) return fvLoad.p || Promise.resolve();
    fvLoad.p = fvTx(['swings'], 'readonly', (t) => t.objectStore('swings').getAll())
      .then((list) => { fvKept = (list || []).filter((s) => s && s.id && s.marks && typeof s.marks === 'object'); if (fvKept.length) keepStorage(); }, () => { fvNoStore = true; fvKept = []; })
      .then(() => { fvLoad.p = null; fvCardPaint(); fvShotsPaint(); });
    return fvLoad.p;
  }
  // His swings, newest first.
  function fvMine() {
    const at = (s) => String(s.date || '') + ' ' + String(s.time || '') + ' ' + String(s.added || '');
    return (fvKept || []).filter((s) => s.player === playerId).sort((a, b) => at(b).localeCompare(at(a)));
  }
  function fvTempo(s) { return SWING.tempo(s.marks, s.slow, s.fps); }
  function fvWhole(s) { return SWING.whole(s.marks, s.slow, s.dur || 0); }
  function fvId() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
  // In Safari on an iPhone, and not from its Home Screen: what a page keeps is cleared once Safari's been
  // used for a week without opening the page. A Home Screen page has its own store, which isn't.
  function fvSafari() { return navigator.standalone === false && navigator.maxTouchPoints > 0; }
  function mb(n) { return n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB'; }

  // The shot it was, when he said: "121 carry, 6 yds R".
  function fvShot(s) {
    const x = s.shot && getSession(s.shot.session), shot = x && C.sessionShots(x).find((y) => y.id === s.shot.id);
    return shot || null;
  }
  function fvShotWords(x) {
    const off = C.isNum(x.offline_ft) ? Math.round(x.offline_ft / 3) : null;
    return [C.isNum(x.carry_yds) ? C.fmtRaw(x.carry_yds) + ' carry' : C.isNum(x.total_yds) ? C.fmtRaw(x.total_yds) + ' total' : '', off == null ? '' : off ? dirU(off, 'yds') : 'dead straight'].filter(Boolean).join(', ');
  }
  function fvName(s) { return s.club ? C.clubName(s.club, data.clubs) : 'Swing'; }

  // ----- Its card on Practice's Swing page -----
  function fvCard() {
    if (!SWING) return '';
    const list = fvMine(), shown = fvAllShown ? list : list.slice(0, 4), times = SWING.tempos(list.map(fvTempo)), whole = list.filter(fvWhole).length;
    const files = {}; list.forEach((s) => { files[s.video] = s.size || 0; });
    const room = Object.keys(files).reduce((t, k) => t + files[k], 0);
    return `<div class="card" id="fvCard"><div class="card-head"><span class="head-ico">${icon('play')}</span><h3 class="card-title">Your swing on video</h3></div>
      <p class="note">${list.length ? 'Open another, or go back to one you’ve kept.' : 'Film a swing, or pick one you have. Step through it frame by frame, time your tempo, draw lines on it, and compare it with your next one.'}</p>
      <button type="button" class="btn block fv-pick" data-action="fv-pick">${icon('camera')}Open a swing video</button>
      ${shown.length ? `<ul class="fv-list">${shown.map((s) => {
        const t = fvTempo(s), shot = fvShot(s), say = [t ? SWING.tempoTitle(t) : '', shot ? fvShotWords(shot) : ''].filter(Boolean).join(' · ');
        return `<li><button type="button" class="fv-item" data-action="fv-kept" data-id="${esc(s.id)}">${s.still ? `<img class="fv-thumb" src="${esc(s.still)}" alt="">` : `<span class="fv-thumb">${icon('play')}</span>`}
          <span class="fv-it"><strong>${esc(fvName(s))}</strong><span>${esc([C.fmtDate(s.date), SR && SR.VIEWS[s.view]].filter(Boolean).join(' · '))}</span>${say ? `<span>${esc(say)}</span>` : ''}${s.note ? `<span class="fv-note">${esc(s.note)}</span>` : ''}</span>${icon('chevron', 'chev')}</button></li>`;
      }).join('')}</ul>
        ${list.length > shown.length ? `<button type="button" class="link-btn" data-action="fv-all">Show all ${list.length}</button>` : ''}
        ${times ? `<p class="fv-avg">${esc(SWING.temposSay(times))}</p>` : ''}
        ${whole > 1 ? `<button type="button" class="btn ghost block" data-action="duo-open">${icon('pair')}Compare two swings</button>` : ''}` : ''}
      <p class="hint">${fvNoStore ? 'You can open and draw on videos here, but this browser won’t keep them (a private window won’t).' : list.length ? `Kept on this phone only (${esc(mb(room))}): never uploaded, and not in the backup.${fvSafari() ? ' Safari clears them if you don’t open this page for a week. Opened from your Home Screen, it won’t.' : ''}` : 'Your videos stay on this phone. Nothing is uploaded.'}</p></div>`;
  }
  function fvCardPaint() {
    const el = $('#fvCard');
    if (!el || fvOn()) return;
    const spot = focusSpot(document.activeElement);
    el.outerHTML = fvCard();
    keepFocus(spot);
  }

  // On a session's page, each shot he's kept a swing of has a button that opens it: { shot's id → swing's }.
  function fvFilms(s) {
    const m = new Map();
    if (SWING) fvMine().forEach((k) => { if (k.shot && k.shot.session === s.id && !m.has(k.shot.id)) m.set(k.shot.id, k.id); });
    return m;
  }
  function fvShotsKey(s) { return Array.from(fvFilms(s)).join(); }
  function fvShotsPaint() {
    const box = $('#shotCard'), s = box && getSession(ui.sessionId);
    if (!s || box.dataset.films === fvShotsKey(s)) return;
    box.dataset.films = fvShotsKey(s);
    box.innerHTML = `<h3>Shots</h3>${shotList(s)}`;
  }

  // ----- A video on the screen: fitted to its room, zoomed with two fingers, its lines over it -----
  function vpMake(stage) {
    stage.innerHTML = '<div class="fv-pic"><video muted playsinline preload="auto" disablepictureinpicture tabindex="-1" aria-hidden="true"></video><div class="fv-ink"></div></div><div class="fv-pins" aria-hidden="true"></div>';
    const p = { st: stage, pic: $('.fv-pic', stage), v: $('video', stage), ink: $('.fv-ink', stage), pins: $('.fv-pins', stage), w: 0, h: 0, dur: 0, times: [0], fps: 30, film: null,
      z: { k: 1, x: 0, y: 0 }, fit: null, url: '', want: null, asked: null, busy: false, dog: 0, ptr: new Map(), one: null, two: null, lines: [], sel: -1, ghost: null, flip: false };
    p.v.muted = true;
    p.v.addEventListener('seeked', () => vpSeeked(p));
    return p;
  }
  // The film's own notes: its moov box, wherever it is in the file, without reading the picture.
  async function vpFilm(file) {
    const bytes = async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
    try {
      for (let at = 0, n = 0; at + 8 <= file.size && n < 80; n++) {
        const h = SWING.boxHead(await bytes(at, at + 16), file.size - at);
        if (!h) return null;
        if (h.type === 'moov') return h.size > 6e7 ? null : SWING.readFilm(await bytes(at + h.head, at + h.size));
        at += h.size;
      }
    } catch (e) { /* not a file it can read: the page counts 30 frames a second */ }
    return null;
  }
  // Resolves once it can be shown; rejects when this browser can't play it.
  function vpLoad(p, file) {
    p.url = URL.createObjectURL(file);
    const v = p.v, meta = new Promise((yes, no) => { v.addEventListener('loadedmetadata', () => yes(), { once: true }); v.addEventListener('error', () => no(new Error('video')), { once: true }); });
    v.src = p.url;
    v.load();
    return Promise.all([meta, vpFilm(file)]).then(([, film]) => {
      if (!v.videoWidth || isFinite(v.duration)) return film;
      // a recording that never wrote down how long it is says so once it's been to its end
      return new Promise((yes) => { v.addEventListener('durationchange', () => { if (isFinite(v.duration)) yes(film); }); v.currentTime = 1e7; setTimeout(() => yes(film), 4000); });
    }).then((film) => {
      if (!v.videoWidth) throw new Error('video');
      const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0, own = film && film.times.length > 1 && (!dur || Math.abs(film.times[film.times.length - 1] - dur) < 1 + dur * 0.05);
      Object.assign(p, { w: v.videoWidth, h: v.videoHeight, film: own ? film : null, dur: dur || (own ? film.times[film.times.length - 1] : 0) });
      p.times = own ? film.times : SWING.evenFrames(p.dur, 30);
      p.fps = SWING.fpsOf(p.times);
      vpFit(p);
    });
  }
  function vpShut(p) {
    clearTimeout(p.dog);
    try { p.v.pause(); p.v.removeAttribute('src'); p.v.load(); } catch (e) { /* already gone */ }
    if (p.url) URL.revokeObjectURL(p.url);
  }
  // Going to a time: one look at a time, and the newest asked for next, so dragging never queues up
  // a hundred. (dog: an iPhone sometimes never says it got there.)
  function vpSeek(p, t) {
    p.want = t;
    if (p.busy) return;
    p.busy = true;
    p.asked = t;
    clearTimeout(p.dog);
    p.dog = setTimeout(() => vpSeeked(p), 1200);
    p.v.currentTime = t;
  }
  function vpSeeked(p) {
    if (!p.busy) return;
    clearTimeout(p.dog);
    p.busy = false;
    if (p.want != null && Math.abs(p.want - p.asked) > 1e-4) vpSeek(p, p.want);
  }
  function vpFrame(p, i) { return SWING.inFrame(p.times, i, p.dur); }
  // Its picture at a time, once it's really on the screen: for a still.
  function vpShow(p, t) {
    return new Promise((yes) => {
      const v = p.v;
      let done = false;
      const end = () => { if (done) return; done = true; v.removeEventListener('seeked', there); yes(); };
      const there = () => setTimeout(end, 160);
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => { if (Math.abs(v.currentTime - t) < 0.01) setTimeout(end, 30); });
      v.addEventListener('seeked', there);
      setTimeout(end, 2500);
      p.want = null;
      v.currentTime = t;
    });
  }
  // Fits it to its room, and puts it back where he'd zoomed to.
  function vpFit(p) {
    const W = p.st.clientWidth, H = p.st.clientHeight;
    if (!p.w || !W || !H) return;
    const k = Math.min(W / p.w, H / p.h), w = p.w * k, h = p.h * k;
    p.fit = { x: (W - w) / 2, y: (H - h) / 2, w, h, W, H };
    p.pic.style.width = f1(w) + 'px';
    p.pic.style.height = f1(h) + 'px';
    vpPlace(p);
  }
  function vpPlace(p) {
    const f = p.fit, z = p.z;
    if (!f) return;
    // no gap at an edge it reaches past; in the middle of the room it doesn't fill
    const hold = (v, size, room, base) => (size <= room ? (room - size) / 2 - base : Math.max(room - size - base, Math.min(-base, v)));
    z.x = hold(z.x, f.w * z.k, f.W, f.x);
    z.y = hold(z.y, f.h * z.k, f.H, f.y);
    p.pic.style.transform = `translate(${f1(f.x + z.x)}px,${f1(f.y + z.y)}px) scale(${Math.round(z.k * 1000) / 1000})`;
    vpInk(p);
    if (p.zoomed) p.zoomed(z.k > 1.01);
  }
  function vpScale(p) { return p.fit.w * p.z.k / p.w; } // screen pixels for each of the video's
  function vpPt(p, e) {
    const r = p.st.getBoundingClientRect(), k = vpScale(p), x = (e.clientX - r.left - p.fit.x - p.z.x) / k;
    return [p.flip ? p.w - x : x, (e.clientY - r.top - p.fit.y - p.z.y) / k];
  }
  // Its lines, as thick on the screen however big the video or the zoom; the chosen one's ends; and
  // each angle's degrees, in its open side.
  function vpInk(p) {
    if (!p.fit || !SR) return;
    const k = vpScale(p), all = p.ghost ? p.lines.concat(p.ghost) : p.lines, hs = p.lines[p.sel] ? SWING.handles(p.lines[p.sel]) : [];
    p.ink.innerHTML = !all.length ? '' : SR.markup({ w: p.w, h: p.h, u: 1.15 / k, marks: all }).svg.replace('</svg>', hs.map((h) => `<circle class="fv-h" cx="${f1(h[0])}" cy="${f1(h[1])}" r="${f1(9 / k)}" stroke-width="${f1(3 / k)}"/>`).join('') + '</svg>');
    p.pins.innerHTML = all.filter((m) => m.type === 'angle').map((m) => {
      const a = SWING.inside(m, 34 / k), x = p.fit.x + p.z.x + (p.flip ? p.w - a[0] : a[0]) * k, y = p.fit.y + p.z.y + a[1] * k;
      return `<span class="fv-deg" style="left:${f1(x)}px;top:${f1(y)}px">${SR.degrees(m)}°</span>`;
    }).join('');
  }
  // Fingers on it: two zoom and move it. One does what `on` says, or moves it once it's zoomed:
  // on.down(e) → true when it has taken hold of a line, on.move(e, dx, dy), on.up(), on.tap(), on.drop().
  function vpTouch(p, on) {
    const st = p.st, two = () => { const [a, b] = Array.from(p.ptr.values()), r = st.getBoundingClientRect(); return { x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
    // the spot of the picture under (x, y) then, z0, stays under the fingers now
    const zoom = (x0, y0, z0, x, y, k) => { p.z.k = Math.max(1, Math.min(6, k)); p.z.x = x - p.fit.x - (x0 - p.fit.x - z0.x) / z0.k * p.z.k; p.z.y = y - p.fit.y - (y0 - p.fit.y - z0.y) / z0.k * p.z.k; vpPlace(p); };
    st.addEventListener('pointerdown', (e) => {
      if (!p.fit || (e.pointerType === 'mouse' && e.button) || e.target.closest('button')) return;
      try { st.setPointerCapture(e.pointerId); } catch (err) { /* not every browser */ }
      p.ptr.set(e.pointerId, [e.clientX, e.clientY]);
      if (p.ptr.size === 1) p.one = { x: e.clientX, y: e.clientY, z: Object.assign({}, p.z), far: false, held: !!on.down(e) };
      else if (p.ptr.size === 2) {
        if (p.one) on.drop();
        p.one = null;
        p.two = Object.assign(two(), { z: Object.assign({}, p.z) });
      }
    });
    st.addEventListener('pointermove', (e) => {
      if (!p.ptr.has(e.pointerId)) return;
      p.ptr.set(e.pointerId, [e.clientX, e.clientY]);
      if (p.two && p.ptr.size > 1) { st.parentElement.classList.add('moving'); const m = two(); zoom(p.two.x, p.two.y, p.two.z, m.x, m.y, p.two.z.k * m.d / p.two.d); return; }
      const o = p.one;
      if (!o) return;
      const dx = e.clientX - o.x, dy = e.clientY - o.y;
      if (!o.far && Math.hypot(dx, dy) < 6) return;
      o.far = true;
      st.parentElement.classList.add('moving'); // (what's written over the picture goes faint)
      if (o.held || p.z.k <= 1.01) on.move(e, dx, dy); else { p.z.x = o.z.x + dx; p.z.y = o.z.y + dy; vpPlace(p); }
    });
    const up = (e) => {
      if (!p.ptr.delete(e.pointerId)) return;
      if (!p.ptr.size) st.parentElement.classList.remove('moving');
      if (p.two) { if (p.ptr.size < 2) p.two = null; return; }
      const o = p.one;
      p.one = null;
      if (!o) return;
      if (e.type === 'pointercancel') on.drop(); else if (o.far) on.up(); else on.tap(e);
    };
    st.addEventListener('pointerup', up);
    st.addEventListener('pointercancel', up);
    st.addEventListener('wheel', (e) => {
      if (!p.fit) return;
      e.preventDefault();
      const r = st.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      zoom(x, y, Object.assign({}, p.z), x, y, p.z.k * Math.exp(-e.deltaY / 400));
    }, { passive: false });
  }

  // ----- The window they all use: it fills the screen over the page, and Back closes it -----
  function fvOn() { return fv || duo || lt; }
  function fvShell(label, html) {
    const el = document.createElement('div');
    el.id = 'fv';
    el.className = 'fv';
    el.tabIndex = -1;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', label);
    el.innerHTML = html + '<div id="fvSheet"></div>';
    document.body.appendChild(el);
    document.body.classList.add('fv-on');
    [$('aside.side'), $('main')].forEach((x) => { if (x) x.inert = true; });
    try { if (!(history.state && history.state.swing)) history.pushState({ swing: 1 }, ''); } catch (e) { /* sandboxed */ }
    el.addEventListener('keydown', fvKey);
    fvHold(el);
    el.focus({ preventScroll: true });
    return el;
  }
  function fvUnshell() {
    const el = $('#fv');
    if (el) el.remove();
    document.body.classList.remove('fv-on');
    [$('aside.side'), $('main')].forEach((x) => { if (x) x.inert = false; });
  }
  // Leaving: Back does it (popstate below), so the history is as it was.
  function fvLeave() {
    let pushed = false;
    try { pushed = !!(history.state && history.state.swing); } catch (e) { /* sandboxed */ }
    if (pushed) history.back(); else fvShut();
  }
  // Back, with one open: a sheet over it closes first, and a swing he'd be losing is asked about; the live
  // tracker says what the session came to. (gone: he's said so already, or deleted it)
  function fvBack() {
    const o = fvOn(), last = lt ? 'ltdone' : 'leave', stay = o.gone ? null : o.sheet && o.sheet !== last ? '' : !o.sheet && (fv ? fvUnkept() : lt && lt.swings.length) ? last : null;
    if (stay == null) { fvShut(); return; }
    try { history.pushState({ swing: 1 }, ''); } catch (e) { /* sandboxed */ }
    fvSheet(stay);
  }
  function fvShut() {
    if (fv) { fvPause(); fvSaveNow(); if (fv.ro) fv.ro.disconnect(); if (fv.eyes) fv.eyes(); vpShut(fv.p); if (fv.pic) URL.revokeObjectURL(fv.pic.url); }
    if (duo) { duoPause(); if (duo.ro) duo.ro.disconnect(); duo.s.forEach((x) => { if (x) vpShut(x.p); }); if (duo.pic) URL.revokeObjectURL(duo.pic.url); }
    if (lt) ltEnd();
    const back = (fvOn() || {}).back, next = lt && lt.next;
    fv = null;
    duo = null;
    lt = null;
    fvUnshell();
    if (ui.tab === 'tips' && ui.practiceView === 'swing') { fvCardPaint(); ltCardPaint(); } else fvShotsPaint();
    keepFocus(back);
    if (next) actions['goto-tip']({ dataset: next }); // a drill he tapped in the tracker
  }
  // A sheet over it: keeping it, the tempo, what to check, a picture, or leaving without keeping it.
  const FV_SHEETS = {
    keep: () => fvKeepSheet(), tempo: () => fvTempoSheet(), check: () => fvCheckSheet(), pic: () => fvPicSheet(), ltswing: () => ltSwingSheet(), ltdone: () => ltDoneSheet(),
    leave: () => `${fvSheetTop('Keep this swing?')}<p class="note">If you close it now, the moments and lines you marked are gone.</p>
      <div class="row-actions"><button type="button" class="btn" data-action="fv-sheet" data-v="keep">Keep it</button><button type="button" class="btn ghost" data-action="fv-drop">Close without keeping</button></div>`
  };
  function fvSheetTop(title) { return `<div class="fv-sh-top"><h2 id="fvShT" tabindex="-1">${esc(title)}</h2><button type="button" class="fv-x" data-action="fv-sheet" data-v="" aria-label="Close this">${icon('close')}</button></div>`; }
  function fvSheet(name) {
    const o = fvOn(), box = $('#fvSheet');
    if (!o || !box) return;
    if (fv) fvPause(); else if (duo) duoPause();
    const was = o.sheet;
    o.sheet = name || null;
    if (!name && fv) fv.form = null;
    Array.from(o.el.children).forEach((x) => { if (x !== box) x.inert = !!name; });
    box.innerHTML = name ? `<div class="fv-shade" data-action="fv-sheet" data-v=""></div><div class="fv-sheet" role="dialog" aria-modal="true" aria-labelledby="fvShT">${FV_SHEETS[name]()}</div>` : '';
    if (name && name !== was) { const t = $('#fvShT'); if (t) t.focus({ preventScroll: true }); } else if (!name) o.el.focus({ preventScroll: true });
  }

  // ----- One video -----
  // One swing in it: its moments (in the film's seconds), how many times slowed down it is, its lines
  // (js/review.js's marks) and, once kept, what's saved of it.
  // (slow: the same as his last one's until it's worked out, as he'll likely film the same way)
  function fvNew() { const last = fvMine()[0]; return { marks: {}, slow: last && !(last.fps > 100) && last.slow || 1, lines: [], undo: [], kept: null }; }
  function fvCur() { return fv.swings[fv.at]; }
  function fvHas(k) { return SWING.has(fvCur().marks, k); }
  function fvUnkept() { return fv.swings.some((s) => !s.kept && (Object.keys(s.marks).length || s.lines.length)); }
  function fvAtFrame(t) { return SWING.frameAt(fv.p.times, t); }

  // A file he picked. One he's kept swings from opens with them.
  function fvPicked(file) {
    fvLoad().then(() => {
      const kept = fvMine().filter((s) => s.size === file.size && s.name === file.name);
      fvOpen(file, kept, kept[0] ? kept[0].id : null);
    });
  }
  function fvOpenKept(id) {
    const s = (fvKept || []).find((x) => x.id === id);
    if (!s) return;
    fvTx(['videos'], 'readonly', (t) => t.objectStore('videos').get(s.video)).then((r) => {
      if (!r || !r.blob) throw new Error('gone');
      fvOpen(r.blob, fvMine().filter((x) => x.video === s.video), id);
    }).catch(() => toast('That video isn’t on this phone any more'));
  }
  function fvOpen(file, kept, id) {
    if (fvOn()) return;
    const back = focusSpot(document.activeElement);
    const el = fvShell('Swing video', `<div class="fv-top">
        <button type="button" class="fv-x" data-action="fv-close" aria-label="Close the video">${icon('close')}</button>
        <div class="seg" role="group" aria-label="What to do with it"><button type="button" data-action="fv-mode" data-v="time">Tempo</button><button type="button" data-action="fv-mode" data-v="lines">Lines</button></div>
        <button type="button" class="btn small" id="fvKeepBtn" data-action="fv-sheet" data-v="keep" disabled>Keep</button></div>
      <div class="fv-stage" id="fvStage"><div class="fv-view" id="fvView"></div>
        <div class="fv-cap" id="fvCap" hidden><p></p><button type="button" class="fv-x" data-action="fv-cap" aria-label="Hide this">${icon('close')}</button></div>
        <button type="button" class="fv-fit next" id="fvNext" data-action="fv-strike" hidden></button>
        <button type="button" class="fv-fit" id="fvFit" data-action="fv-fit" hidden>Whole picture</button>
        <p class="fv-wait" id="fvWait" role="status">Opening the video…</p></div>
      <div class="fv-panel" inert>
        <div class="fv-say" id="fvSay"></div>
        <div class="fv-barrow"><div class="fv-bar" id="fvBar" role="slider" tabindex="0" aria-label="Where you are in the video" aria-valuemin="0"><span class="fv-rail"><span class="fv-track"></span><span class="fv-ticks" id="fvTicks"></span><span class="fv-knob"></span></span></div><span class="fv-time" id="fvTime"></span></div>
        <div class="fv-ctl">
          <button type="button" data-action="fv-speed" id="fvSpeed"></button>
          <button type="button" data-action="fv-step" data-v="-1" aria-label="Back one frame">${icon('stepback')}</button>
          <button type="button" class="go" data-action="fv-play" id="fvPlay"></button>
          <button type="button" data-action="fv-step" data-v="1" aria-label="On one frame">${icon('stepon')}</button>
          <button type="button" data-action="fv-range" id="fvRange">Swing</button></div>
        <div class="fv-row" id="fvRow"></div></div>`);
    const p = vpMake($('#fvView'));
    fv = { el, p, file, back, video: kept.length ? kept[0].video : null, i: 0, at: 0, mode: 'time', only: false, playing: false, raf: 0, tool: null, kind: 'ref', cap: '', heard: [], hearing: true, mom: null, sheet: null, form: null, pic: null, gone: false, touched: false, finds: [], after: null,
      swings: kept.length ? kept.slice().reverse().map((k) => ({ marks: Object.assign({}, k.marks), slow: k.slow || 1, slowSet: !!k.slowSet, lines: (k.lines || []).map(clone), undo: [], kept: k })) : [fvNew()] };
    if (id) fv.at = Math.max(0, fv.swings.findIndex((s) => s.kept && s.kept.id === id));
    p.zoomed = (z) => { const b = $('#fvFit'); if (b) b.hidden = !z; };
    fvTouches();
    if (window.ResizeObserver) { fv.ro = new ResizeObserver(() => { if (fv) vpFit(fv.p); }); fv.ro.observe($('#fvStage')); }
    const me = fv;
    vpLoad(p, file).then(() => {
      if (fv !== me) return;
      $('#fvWait').hidden = true;
      $('.fv-panel', el).inert = false;
      $('#fvKeepBtn').disabled = false;
      el.classList.add('ready');
      fv.ready = true;
      const s = fvCur();
      fv.only = !!SWING.whole(s.marks, s.slow, p.dur);
      p.lines = s.lines;
      fvPaint();
      fvGo(fvAtFrame(SWING.has(s.marks, 'start') ? s.marks.start : 0));
      // an iPhone can hold back a video's first picture until it's played: a nudge, if it hasn't come
      setTimeout(() => { if (fv === me && !fv.playing && p.v.readyState < 2) { const r = p.v.play(); if (r) r.then(() => { if (fv === me && !fv.playing) { p.v.pause(); fvGo(fv.i); } }, () => {}); } }, 1500);
      return fvListen(file, p.film, p.dur).catch(() => []).then((heard) => {
        if (fv !== me) return;
        fv.hearing = false;
        fv.heard = heard.filter((h) => h.t < p.dur);
        // nothing touched yet: on to the loudest strike, which is likely his own, and a look for its top
        if (!fv.touched && !Object.keys(fvCur().marks).length && fv.heard.length) {
          const t = fv.heard.reduce((a, b) => (b.loud > a.loud ? b : a)).t;
          fvGo(fvAtFrame(t));
          fvFind(t);
        }
        fvPaint();
      });
    }).catch(() => {
      if (fv !== me) return;
      const hevc = /quicktime|mp4|m4v/i.test(file.type || '') || /\.(mov|mp4|m4v)$/i.test(file.name || '');
      $('#fvWait').innerHTML = `<span><strong>This browser can’t play that video.</strong><br>${hevc ? 'An iPhone films in a format some browsers can’t open. It opens in Safari on the iPhone; or set the iPhone’s Camera settings, Formats, to Most Compatible before you film.' : 'Try one filmed with the phone’s own camera.'}</span>`;
      el.classList.add('dead');
      fv.gone = true;
    });
  }
  // The strikes in its sound. The sound alone is a small part of the file, so only that's read (and
  // not a long film's: opened up, it'd fill a phone's memory).
  async function fvListen(file, film, dur) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Ctx || dur > 300) return [];
    const open = (b) => new Promise((yes, no) => { const r = new Ctx(1, 1, 44100).decodeAudioData(b, yes, no); if (r && r.then) r.then(yes, no); });
    let snd = null, from = 0;
    if (film && film.sound) {
      const s = film.sound, runs = [];
      let size = 0;
      s.spots.forEach((x) => { const r = runs[runs.length - 1]; if (r && r.end === x.off) r.end += x.size; else runs.push({ off: x.off, end: x.off + x.size }); size += x.size + 7; });
      if (size > 4e7) return [];
      const parts = await Promise.all(runs.map((r) => file.slice(r.off, r.end).arrayBuffer())), out = new Uint8Array(size);
      let k = 0, o = 0;
      s.spots.forEach((x) => {
        while (runs[k].end <= x.off || runs[k].off > x.off) k++;
        out.set(SWING.aacHeader(s, x.size), o);
        out.set(new Uint8Array(parts[k], x.off - runs[k].off, x.size), o + 7);
        o += x.size + 7;
      });
      snd = await open(out.buffer).catch(() => null);
      if (snd) from = s.at;
    }
    if (!snd) {
      if (film && film.silent || file.size > 6e7) return [];
      snd = await open(await file.arrayBuffer());
    }
    // (the sound of it takes a hundredth of a second to reach a phone three yards away)
    return SWING.strikes(snd.getChannelData(0), snd.sampleRate).map((h) => ({ t: Math.max(0, h.t + from - 0.009), loud: h.loud }));
  }

  // Where the bar and the playing run from and to: the whole film, or just this swing.
  function fvSpan() {
    const s = fvCur(), w = fv.only ? SWING.whole(s.marks, s.slow, fv.p.dur) : null;
    return w ? [Math.max(0, w.start - 0.35 * s.slow), Math.min(fv.p.dur, w.end + 0.35 * s.slow)] : [0, fv.p.dur];
  }
  function fvGo(i) {
    if (fv.playing) fvPause(true);
    fv.i = Math.max(0, Math.min(fv.p.times.length - 1, i));
    vpSeek(fv.p, vpFrame(fv.p, fv.i));
    fvAt();
  }
  // He's moving it himself: it stops looking for him.
  function fvHands() { fv.touched = true; if (fv.after) { fv.after = null; fvPaint(); } }
  function fvStep(n) { fvHands(); fvGo(fv.i + n); }
  function fvPlay() {
    const v = fv.p.v, [a, b] = fvSpan(), t = fv.p.times[fv.i];
    if (t < a - 0.02 || t >= b - 1.5 / fv.p.fps || v.ended) { fv.i = fvAtFrame(a); fv.p.want = null; v.currentTime = a; }
    fvHands();
    fv.playing = true;
    fv.mom = null;
    v.playbackRate = fvSpeed;
    const r = v.play();
    if (r) r.catch(() => { if (fv && fv.playing) fvPause(); });
    cancelAnimationFrame(fv.raf);
    fv.raf = requestAnimationFrame(fvTick);
    fvAt();
  }
  // Stops on the frame that's showing.
  function fvPause(quiet) {
    if (!fv || !fv.playing) return;
    fv.playing = false;
    cancelAnimationFrame(fv.raf);
    fv.p.v.pause();
    fv.i = fvAtFrame(fv.p.v.currentTime);
    if (quiet) return;
    vpSeek(fv.p, vpFrame(fv.p, fv.i));
    fvAt();
  }
  function fvTick() {
    if (!fv || !fv.playing) return;
    const v = fv.p.v, [a, b] = fvSpan(), i = fvAtFrame(v.currentTime);
    if (i !== fv.i) { fv.i = i; fvAt(); }
    if (!v.seeking && (v.ended || v.currentTime >= b - 0.002)) {
      if (!fv.only) { fvPause(); return; }
      v.currentTime = a; // one swing goes round and round
      if (v.paused) v.play().catch(() => {});
    }
    fv.raf = requestAnimationFrame(fvTick);
  }

  // What changes with the frame.
  function fvAt() {
    const p = fv.p, s = fvCur(), t = p.times[fv.i], [a, b] = fvSpan(), f = b > a ? Math.max(0, Math.min(1, (t - a) / (b - a))) : 0, bar = $('#fvBar');
    if (!bar) return;
    bar.style.setProperty('--at', (f * 100).toFixed(2) + '%');
    const said = fvClock(t);
    $('#fvTime').textContent = said;
    if (!fv.playing) {
      bar.setAttribute('aria-valuemax', String(p.times.length - 1));
      bar.setAttribute('aria-valuenow', String(fv.i));
      bar.setAttribute('aria-valuetext', `${fvClockWords(t)}, frame ${fv.i + 1} of ${p.times.length}`);
    }
    const play = $('#fvPlay');
    if (play.dataset.on !== String(fv.playing)) { play.dataset.on = String(fv.playing); play.innerHTML = icon(fv.playing ? 'pause' : 'run'); play.setAttribute('aria-label', fv.playing ? 'Pause' : 'Play'); }
    $$('#fvRow .fv-mom').forEach((el) => { const k = el.dataset.v; el.setAttribute('aria-pressed', String(SWING.has(s.marks, k) && fvAtFrame(s.marks[k]) === fv.i)); });
    // several strikes in it: which one this is, and on to the next
    const nx = $('#fvNext'), many = fv.heard.length, k = many > 1 && fv.mode !== 'lines' ? fvStrikeNow() : -1, now = k < 0 ? '' : `${k + 1} of ${many}`;
    if (nx.dataset.now !== now) {
      nx.dataset.now = now;
      nx.hidden = !now;
      nx.innerHTML = `Strike ${now}${icon('chevron')}`;
      nx.dataset.v = String((k + 1) % many);
      nx.setAttribute('aria-label', `Strike ${k + 1} of the ${many} it heard. Go to the next one`);
    }
    // he went to a moment and stepped off it: it can move here
    const mv = $('#fvMove');
    if (mv) { const off = !!fv.mom && !fv.playing && SWING.has(s.marks, fv.mom) && fvAtFrame(s.marks[fv.mom]) !== fv.i; mv.hidden = !off; if (off) mv.textContent = `Move ${SWING.NAMES[fv.mom]} here`; }
  }
  // The time there: in the swing's real seconds from impact, once that's marked; else the video's own.
  function fvClock(t) {
    const s = fvCur();
    if (!SWING.has(s.marks, 'hit')) return `${Math.floor(t / 60)}:${pad2(Math.floor(t % 60))}.${Math.floor(t * 10 % 10)}`;
    const d = Math.round((t - s.marks.hit) / s.slow * 100) / 100;
    return (d < 0 ? '−' : d > 0 ? '+' : '') + Math.abs(d).toFixed(2) + ' s';
  }
  function fvClockWords(t) {
    const s = fvCur();
    if (!SWING.has(s.marks, 'hit')) return `${t.toFixed(1)} seconds in`;
    const d = Math.round((t - s.marks.hit) / s.slow * 100) / 100;
    return d ? `${Math.abs(d).toFixed(2)} seconds ${d < 0 ? 'before' : 'after'} impact` : 'impact';
  }

  // Everything round the picture that doesn't change with the frame.
  const FV_FIND = { hit: 'Step to where the club meets the ball, then tap Impact.', top: 'Step to where the club stops going back, then tap Top.', start: 'Step to the last frame before the club moves, then tap Start.' };
  const FV_KINDS = [['ref', 'White'], ['issue', 'Orange'], ['fix', 'Green'], ['good', 'Blue']];
  const FV_SPEEDS = [[1, '1×', 'normal'], [0.5, '½×', 'half'], [0.25, '¼×', 'a quarter'], [0.125, '⅛×', 'an eighth']];
  function fvPaint() {
    if (!fv || !fv.ready) return;
    const p = fv.p, s = fvCur(), next = SWING.nextMoment(s.marks), tempo = SWING.tempo(s.marks, s.slow, p.fps), lines = fv.mode === 'lines';
    $$('.fv-top .seg button', fv.el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === fv.mode)));
    fv.el.classList.toggle('drawing', lines && !!fv.tool);
    const kb = $('#fvKeepBtn');
    kb.innerHTML = s.kept ? `${icon('check')}Kept` : 'Keep';
    kb.className = 'btn small' + (s.kept ? ' ghost' : '');
    const say = $('#fvSay');
    if (lines) {
      say.innerHTML = `<div class="fv-inks"><div role="group" aria-label="Colour">${FV_KINDS.map(([k, name]) => `<button type="button" class="fv-sw ${k}" data-action="fv-kind" data-v="${k}" aria-pressed="${k === fvKindNow()}" aria-label="${name}"><span></span></button>`).join('')}</div>
        <button type="button" class="fv-tool" data-action="fv-undo" aria-label="Undo"${s.undo.length ? '' : ' disabled'}>${icon('undo')}</button>
        <button type="button" class="fv-tool" data-action="fv-del" aria-label="${s.lines[p.sel] ? 'Delete this line' : 'Delete every line'}"${s.lines.length ? '' : ' disabled'}>${icon('bin')}</button></div>`;
    } else {
      say.innerHTML = (tempo ? `<button type="button" class="fv-tempo" data-action="fv-sheet" data-v="tempo"><strong>${esc(SWING.tempoTitle(tempo))}</strong><span>${esc(SWING.tempoTimes(tempo))}</span>${icon('chevron')}</button>`
        : `<p>${fv.after ? (fv.after === 'top' ? 'Looking for the top…' : 'Looking for the start…') : fv.hearing && next === 'hit' ? 'Listening for the strike…' : esc(FV_FIND[next] || '')}</p>`) +
        '<button type="button" class="btn small ghost" id="fvMove" data-action="fv-move" hidden></button>';
    }
    $('#fvRow').innerHTML = lines
      ? [['line', 'Line', 'stroke'], ['circle', 'Circle', 'ring'], ['angle', 'Angle', 'angle']].map(([k, name, ic]) => `<button type="button" data-action="fv-tool" data-v="${k}" aria-pressed="${fv.tool === k}">${icon(ic)}${name}</button>`).join('') +
        `<button type="button" data-action="fv-sheet" data-v="check">${icon('body')}Checks</button>`
      : SWING.MOMENTS.map((k) => {
        const set = SWING.has(s.marks, k), name = SWING.NAMES[k], when = !set ? 'Set' : k === 'hit' || !SWING.has(s.marks, 'hit') ? icon('check') : fvClock(s.marks[k]);
        return `<button type="button" class="fv-mom${set ? ' set' : ''}${k === next ? ' next' : ''}" data-action="fv-mom" data-v="${k}" aria-label="${set ? `${name}: ${esc(fvClockWords(s.marks[k]))}. Go to it` : `Set ${name} at this frame`}"><span>${name}</span><span class="s">${when}</span></button>`;
      }).join('');
    const sp = FV_SPEEDS.find((x) => x[0] === fvSpeed) || FV_SPEEDS[0], spb = $('#fvSpeed');
    spb.textContent = sp[1];
    spb.setAttribute('aria-label', `Playing at ${sp[2]} speed. Change it`);
    const rg = $('#fvRange'), can = !!SWING.whole(s.marks, s.slow, p.dur);
    rg.classList.toggle('off', !can);
    rg.disabled = !can;
    rg.setAttribute('aria-pressed', String(fv.only));
    rg.setAttribute('aria-label', fv.only ? 'Showing just this swing. Show the whole video' : 'Show just this swing');
    const [a, b] = fvSpan(), at = (t) => ((t - a) / (b - a) * 100).toFixed(2) + '%', on = (t) => t >= a && t <= b;
    $('#fvTicks').innerHTML = (fv.only ? '' : fv.heard.filter((h) => on(h.t)).map((h) => `<i class="hear" style="left:${at(h.t)}"></i>`).join('')) +
      SWING.MOMENTS.filter((k) => SWING.has(s.marks, k) && on(s.marks[k])).map((k) => `<i class="${k}" style="left:${at(s.marks[k])}"></i>`).join('');
    const cap = $('#fvCap');
    cap.hidden = !lines || !fv.cap;
    $('p', cap).textContent = fv.cap;
    p.lines = s.lines;
    vpInk(p);
    fvAt();
  }

  // A moment marked where he is, then on to about where the next one is.
  function fvMark(k) {
    const s = fvCur(), t = fv.p.times[fv.i], first = !SWING.has(s.marks, k), why = SWING.outOfOrder(s.marks, k, t);
    if (why) { toast(why); return; }
    fvHands();
    s.marks[k] = t;
    if (!s.slowSet && (SWING.has(s.marks, 'hit') && Object.keys(s.marks).length > 1 || fv.p.fps > 100)) s.slow = SWING.slowOf(s.marks, fv.p.fps);
    const next = first && k !== 'end' ? SWING.nextMoment(s.marks) : null;
    fv.mom = next ? null : k;
    if (first && !next && k !== 'end') fv.only = true;
    fvChanged();
    if (next) fvOnTo(next);
    fvPaint();
  }
  // On to about where the next moment is: where a look at the picture finds it, or by the usual timing
  // when that can't tell. It stays where it is while it looks, and not for long.
  function fvOnTo(k) {
    const me = fv, s = fvCur(), m = s.marks, job = SWING.has(m, 'hit') && k !== 'hit' ? fvFind(m.hit) : null;
    const go = (t) => fvGo(fvAtFrame(t == null ? SWING.guess(m, k, s.slow, fv.p.dur) : t));
    if (!job) { go(null); return; }
    fv.after = k;
    Promise.race([job.top.then((x) => (k === 'start' && x ? job.start : null)), new Promise((yes) => setTimeout(yes, 2500))]).then(() => {
      if (fv !== me || fvCur() !== s || fv.after !== k) return;
      fv.after = null;
      const x = job.got;
      if (x && !s.slowSet && !SWING.has(m, 'top')) s.slow = x.slow;
      // (its start goes with its top: no use when his own top is somewhere else)
      go(!x ? null : k === 'top' ? x.top : x.start != null && SWING.has(m, 'top') && Math.abs(m.top - x.top) < 0.12 * x.slow ? x.start : null);
      fvPaint();
    });
  }
  // A look at the picture for the top and the start of the swing with a strike at `hit`: on a copy of the
  // video that's never seen, so what he's looking at doesn't jump about, and only while he isn't moving
  // it. One for each strike: { hit, top, start: promises that resolve when each is known, got: what is }.
  function fvFind(hit) {
    const had = fv.finds.find((x) => Math.abs(x.hit - hit) < 0.3);
    if (had) return had;
    const me = fv, job = { hit, got: null };
    const eyes = Promise.all(fv.finds.map((x) => x.start)).then(() => fvEyes(me)); // one at a time
    job.top = eyes.then((look) => SWING.findTop(look, hit, me.p.fps)).then((x) => { job.got = x; return x; }).catch(() => null);
    job.start = job.top.then((x) => (x ? eyes.then((look) => SWING.findStart(look, x, me.p.fps)).then((t) => { x.start = t; }) : null)).catch(() => null)
      .then(() => eyes.then((look) => look.shut(), () => {}));
    fv.finds.push(job);
    return job;
  }
  // The unseen copy: → look(t), a promise of the picture there, small and grey.
  function fvEyes(me) {
    if (fv !== me) return Promise.reject(new Error('stopped'));
    const p = me.p, v = document.createElement('video'), c = document.createElement('canvas'), k = Math.sqrt(9600 / (p.w * p.h)), by = Date.now() + 20000;
    v.className = 'fv-eyes';
    v.muted = v.playsInline = true;
    ['muted', 'playsinline', 'aria-hidden'].forEach((a) => v.setAttribute(a, a === 'aria-hidden' ? 'true' : ''));
    v.tabIndex = -1;
    v.preload = 'auto';
    c.width = Math.max(8, Math.round(p.w * k));
    c.height = Math.max(8, Math.round(p.h * k));
    const x = c.getContext('2d', { willReadFrequently: true }), wait = (ms) => new Promise((yes) => setTimeout(yes, ms));
    const once = (type, ms) => new Promise((yes, no) => { v.addEventListener(type, yes, { once: true }); v.addEventListener('error', no, { once: true }); setTimeout(no, ms); });
    const shut = me.eyes = () => { if (me.eyes === shut) me.eyes = null; try { v.removeAttribute('src'); v.load(); } catch (e) { /* already gone */ } v.remove(); };
    const look = async (t) => {
      while (fv === me && (fv.playing || p.busy)) await wait(50); // his own looking comes first
      if (fv !== me || Date.now() > by) { shut(); throw new Error('stopped'); }
      const there = once('seeked', 3000);
      v.currentTime = vpFrame(p, SWING.frameAt(p.times, t));
      await there;
      x.drawImage(v, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
      for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
      return { g, w: c.width };
    };
    look.shut = shut;
    me.el.appendChild(v);
    const ready = once('loadeddata', 6000);
    v.src = p.url;
    return ready.then(() => look, (e) => { shut(); throw e; });
  }
  // The strike this swing is, or the nearest to where he is.
  function fvStrikeNow() {
    const s = fvCur(), t = SWING.has(s.marks, 'hit') ? s.marks.hit : fv.p.times[fv.i];
    return fv.heard.reduce((best, h, i) => (Math.abs(h.t - t) < Math.abs(fv.heard[best].t - t) ? i : best), 0);
  }
  // Another strike in the same video is a swing of its own: the one he's marked there, or a new one.
  function fvStrike(j) {
    const t = fv.heard[j].t, had = fv.swings.findIndex((s) => SWING.has(s.marks, 'hit') && Math.abs(s.marks.hit - t) < 0.7 * s.slow);
    fvSwing(had, had >= 0 ? fv.swings[had].marks.hit : t);
    if (had < 0) fvFind(t);
  }
  function fvSwing(had, t) {
    fvSaveNow();
    const s = fvCur();
    if (had >= 0) fv.at = had;
    else if (Object.keys(s.marks).length || s.lines.length) { fv.swings.push(fvNew()); fv.at = fv.swings.length - 1; }
    const now = fvCur();
    Object.assign(fv, { mom: null, after: null, touched: true, only: !!SWING.whole(now.marks, now.slow, fv.p.dur) });
    fv.p.sel = -1;
    fv.p.lines = now.lines;
    fvPaint();
    fvGo(fvAtFrame(t));
  }

  // ----- Drawing on it -----
  const FV_DRAW = { line: 'Drag along it on the picture.', circle: 'Drag out from the middle of it.', angle: 'Drag from the corner along one side, then move the other side to match.' };
  function fvKindNow() { const m = fvCur().lines[fv.p.sel]; return m ? m.kind : fv.kind; }
  function fvStack() { const s = fvCur(); s.undo.push(JSON.stringify(s.lines)); if (s.undo.length > 40) s.undo.shift(); }
  function fvLines(lines, sel) { const s = fvCur(); s.lines = lines; fv.p.lines = lines; fv.p.sel = sel; fvChanged(); fvPaint(); }
  function fvTouches() {
    const p = fv.p;
    let from = 0, held = null, was = null, pt = null;
    const all = {
      down(e) {
        from = fv.i;
        held = null;
        if (!fv.ready) return false;
        pt = vpPt(p, e);
        if (fv.mode !== 'lines') return false;
        if (fv.tool) return true;
        held = SWING.grab(fvCur().lines, p.sel, pt, 24 / vpScale(p));
        was = held && fvCur().lines[held.mark];
        return !!held;
      },
      move(e, dx, dy) {
        if (!fv.ready) return;
        if (fv.mode === 'lines' && fv.tool) { p.ghost = SWING.drawn(fv.tool, pt, vpPt(p, e), fv.kind); vpInk(p); return; }
        if (held) {
          const s = fvCur(), k = vpScale(p);
          if (!all.moving) { all.moving = true; fvStack(); p.sel = held.mark; }
          s.lines = s.lines.slice();
          s.lines[held.mark] = held.handle < 0 ? SWING.moved(was, dx / k, dy / k) : SWING.reshaped(was, held.handle, vpPt(p, e));
          p.lines = s.lines;
          vpInk(p);
          return;
        }
        // across the picture, a frame for every few pixels
        const i = Math.max(0, Math.min(p.times.length - 1, from + Math.round(dx / 7)));
        if (i !== fv.i) { fvHands(); fvGo(i); }
      },
      up() {
        if (p.ghost) {
          const m = p.ghost;
          p.ghost = null;
          fv.tool = null;
          if (/^Drag /.test(fv.cap)) fv.cap = '';
          fvStack();
          fvLines(fvCur().lines.concat(m), fvCur().lines.length);
        } else if (all.moving) { all.moving = false; fvLines(fvCur().lines, p.sel); }
        held = null;
      },
      drop() {
        if (all.moving) { all.moving = false; const s = fvCur(); s.lines = JSON.parse(s.undo.pop() || '[]'); p.lines = s.lines; }
        p.ghost = null;
        held = null;
        vpInk(p);
      },
      tap() {
        if (!fv.ready) return;
        if (fv.mode === 'lines' && fv.tool) return;
        if (held) { p.sel = held.mark; held = null; fvPaint(); return; }
        if (fv.mode === 'lines' && p.sel >= 0) { p.sel = -1; fvPaint(); return; }
        if (fv.playing) fvPause(); else fvPlay();
      }
    };
    vpTouch(p, all);
    fvBarTouch($('#fvBar'), (f) => { const [a, b] = fvSpan(); fvHands(); fvGo(fvAtFrame(a + f * (b - a))); });
  }
  // A bar he can take hold of anywhere: to(f), 0 to 1 along it.
  function fvBarTouch(bar, to) {
    const go = (e) => { const r = bar.getBoundingClientRect(); to(Math.max(0, Math.min(1, (e.clientX - r.left - 14) / Math.max(1, r.width - 28)))); };
    bar.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button) return; try { bar.setPointerCapture(e.pointerId); } catch (err) { /* not every browser */ } bar.dataset.on = '1'; go(e); });
    bar.addEventListener('pointermove', (e) => { if (bar.dataset.on) go(e); });
    ['pointerup', 'pointercancel'].forEach((t) => bar.addEventListener(t, () => { delete bar.dataset.on; }));
  }
  // A step button held down keeps stepping (and the click when he lets go doesn't count as another).
  function fvHold(el) {
    let timer = 0;
    el.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-action="fv-step"]');
      clearTimeout(timer);
      if (!b || (e.pointerType === 'mouse' && e.button)) return;
      delete b.dataset.held;
      const go = () => {
        const o = fv || duo;
        if (!o || !b.isConnected) return;
        b.dataset.held = '1';
        if (!(fv ? fv.p.busy : duo.s.some((x) => x && x.p.busy))) (fv ? fvStep : duoStep)(+b.dataset.v);
        timer = setTimeout(go, 80);
      };
      timer = setTimeout(go, 420);
    });
    ['pointerup', 'pointercancel', 'pointerout'].forEach((t) => el.addEventListener(t, () => clearTimeout(timer)));
  }
  function fvKey(e) {
    if (lt) {
      if (e.key === 'Escape') { e.preventDefault(); if (lt.sheet) fvSheet(''); else fvLeave(); }
      else if (e.key === ' ' && lt.rep && !lt.sheet && e.target.tagName !== 'BUTTON') { e.preventDefault(); lt.rep.on = !lt.rep.on; }
      return;
    }
    const o = fv || duo, step = fv ? fvStep : duoStep, field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
    if (e.key === 'Escape') { e.preventDefault(); if (o.sheet) fvSheet(''); else if (fv && (fv.tool || fv.p.sel >= 0)) { fv.tool = null; fv.p.sel = -1; fv.cap = ''; fvPaint(); } else fvLeave(); return; }
    if (field || o.sheet || !o.ready || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^Arrow(Left|Right|Up|Down)$/.test(e.key)) { e.preventDefault(); step(/Right|Up/.test(e.key) ? 1 : -1); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); step(e.key === 'PageUp' ? 10 : -10); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); step(e.key === 'End' ? 1e6 : -1e6); }
    else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); actions[fv ? 'fv-play' : 'duo-play'](); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && fv && fv.mode === 'lines' && fv.p.sel >= 0) { e.preventDefault(); actions['fv-del'](); }
  }

  // ----- The sheets -----
  function fvTempoSheet() {
    const s = fvCur(), t = SWING.tempo(s.marks, s.slow, fv.p.fps), others = fvMine().filter((x) => fvWhole(x) && (!s.kept || x.id !== s.kept.id)).length;
    return `${fvSheetTop('Your tempo')}
      <p class="fv-big">${esc(SWING.tempoTitle(t))}</p><p class="note">${esc(SWING.tempoTimes(t))}. ${esc(SWING.tempoTrust(t))}</p>
      <p class="note">${esc(SWING.TOUR)}</p>
      <div class="field"><span class="label" id="fvSlowL">Is the video slowed down?</span><div class="chips" role="group" aria-labelledby="fvSlowL">${SWING.SLOWS.map((k) => `<button type="button" class="chip" data-action="fv-slow" data-v="${k}" aria-pressed="${k === s.slow}">${k === 1 ? 'Normal speed' : k + '× slower'}</button>`).join('')}</div>
        <p class="hint">${fv.p.fps > 100 ? 'It has ' + Math.round(fv.p.fps) + ' frames a second and plays at real speed.' : s.slow === 1 ? 'It looks like normal speed. Slow motion from a phone is usually 4 or 8 times slower.' : 'If your phone slowed down only part of the swing, the tempo is off: in Photos, stretch the slow part over the whole swing, then open it again.'}</p></div>
      <div class="row-actions"><button type="button" class="btn" data-action="fv-pic">Make a picture of it</button>
        ${s.kept && others ? '<button type="button" class="btn ghost" data-action="fv-duo">Compare it with another</button>' : ''}
        <button type="button" class="btn ghost" data-action="fv-another">Time another swing in this video</button></div>`;
  }
  function fvCheckSheet() {
    const rows = (view) => SWING.CHECKS.filter((c) => c.view === view).map((c) => `<li><button type="button" class="fv-chk" data-action="fv-check" data-v="${c.id}"><strong>${esc(c.name)}</strong><span>${esc(c.look)}</span></button></li>`).join('');
    const mine = fvCur().kept && fvCur().kept.view, order = mine === 'down-the-line' ? ['down-the-line', 'face-on'] : ['face-on', 'down-the-line'];
    return `${fvSheetTop('What to check')}<p class="note">Each puts its lines on the picture for you to move into place at the start of your swing. Then play it and watch them.</p>
      ${order.map((v) => `<h3 class="fv-chk-h">${v === 'face-on' ? 'Filmed face-on' : 'Filmed from down the line'}</h3><ul class="fv-chks">${rows(v)}</ul>`).join('')}`;
  }
  // When it was filmed: the video's own day and time, or the file's day.
  function fvFilmed() {
    const f = fv.p.film && fv.p.film.filmed, of = (d) => ({ date: d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()), time: pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) });
    if (f && f.date) return { date: f.date, time: f.time };
    if (f && f.utc) return of(new Date(f.utc));
    return { date: fv.file.lastModified ? of(new Date(fv.file.lastModified)).date : todayISO(), time: '' };
  }
  function fvForm() {
    if (fv.form) return fv.form;
    const s = fvCur(), k = s.kept, sib = fv.swings.map((x) => x.kept).filter(Boolean)[0], at = fvFilmed(), hit = SWING.has(s.marks, 'hit') ? s.marks.hit : 0;
    fv.form = k ? { club: k.club || '', view: k.view || '', date: k.date, time: k.time || '', shot: k.shot ? k.shot.session + '|' + k.shot.id : '', note: k.note || '' }
      : { club: sib ? sib.club || '' : fvLastClub && data.clubs[fvLastClub] ? fvLastClub : '', view: sib ? sib.view || '' : '', date: at.date, time: at.time ? SWING.later(at.time, hit) : '', shot: '', note: '' };
    return fv.form;
  }
  function fvKeepSheet() {
    const s = fvCur(), f = fvForm(), clubs = C.sortClubs(Object.keys(data.clubs));
    return `${fvSheetTop(s.kept ? 'This swing' : 'Keep this swing')}
      ${s.kept ? '' : `<p class="note">It’s saved on this phone only, with its moments and lines (${esc(mb(fv.file.size))}).</p>${fvSafari() ? '<p class="note">Safari clears it if you don’t open this page for a week. To hold on to your swings, tap Share, then Add to Home Screen, and open and keep them there.</p>' : ''}`}
      <div class="grid2"><div class="field"><label for="fvClub">Club</label><select id="fvClub" data-change="fv-form" data-k="club"><option value="">Not sure</option>${clubs.map((c) => `<option value="${esc(c)}"${c === f.club ? ' selected' : ''}>${esc(C.clubName(c, data.clubs))}</option>`).join('')}</select></div>
        <div class="field"><label for="fvDate">Day</label><input type="date" id="fvDate" data-change="fv-form" data-k="date" value="${esc(f.date)}" max="${todayISO()}"></div></div>
      <div class="field"><span class="label" id="fvViewL">Filmed from</span><div class="seg fv-views" role="group" aria-labelledby="fvViewL">${[['face-on', 'Face-on'], ['down-the-line', 'Down the line']].map(([v, name]) => `<button type="button" data-action="fv-view" data-v="${v}" aria-pressed="${f.view === v}">${name}</button>`).join('')}</div></div>
      <div id="fvShots">${fvShotsHtml()}</div>
      <div class="field"><label for="fvNote">Note</label><input type="text" id="fvNote" data-input="fv-note" maxlength="140" placeholder="What you were working on" value="${esc(f.note)}"></div>
      <div class="row-actions"><button type="button" class="btn" data-action="fv-save">${s.kept ? 'Save' : 'Keep it'}</button>${s.kept ? '<button type="button" class="btn danger" data-action="fv-delete">Delete this swing</button>' : ''}</div>`;
  }
  // Which range shot it was, when there's a session that day: the ones hit about then first.
  function fvShotsHtml() {
    const f = fvForm(), day = data.sessions.filter((s) => s.date === f.date && C.sessionShots(s).length);
    if (!day.length) return '';
    const near = SWING.shotsNear(day, { date: f.date, time: f.time }), is = new Set(near.map((n) => n.shot));
    const opt = (s, x) => { const v = s.id + '|' + x.id; return `<option value="${esc(v)}"${v === f.shot ? ' selected' : ''}>${esc([x.time, x.club, fvShotWords(x)].filter(Boolean).join(' · '))}</option>`; };
    const rest = [].concat(...day.map((s) => C.sessionShots(s).filter((x) => !is.has(x) && (!f.club || x.club === f.club || s.id + '|' + x.id === f.shot)).map((x) => opt(s, x))));
    return `<div class="field"><label for="fvShot">Which shot was it?</label><select id="fvShot" data-change="fv-form" data-k="shot"><option value="">Not sure</option>
      ${near.length ? `<optgroup label="Hit about then">${near.map((n) => opt(n.session, n.shot)).join('')}</optgroup>` : ''}${rest.length ? `<optgroup label="${near.length ? 'The rest of that day' : 'That day'}">${rest.join('')}</optgroup>` : ''}</select></div>`;
  }

  // ----- Keeping it -----
  // The shot picked on the form ("session id|shot id"), as it's kept.
  function fvShotOf(f) { const i = f.shot.indexOf('|'); return i > 0 ? { session: f.shot.slice(0, i), id: f.shot.slice(i + 1) } : null; }
  function fvRecord(s, f) {
    const p = fv.p, k = s.kept || {}, now = new Date().toISOString();
    return { id: k.id || fvId(), player: k.player || playerId, video: fv.video || fvId(), name: fv.file.name || k.name || '', size: fv.file.size, club: f.club || null, view: f.view || null, date: f.date, time: f.time || '', shot: fvShotOf(f), note: f.note.trim(),
      marks: Object.assign({}, s.marks), slow: s.slow, slowSet: !!s.slowSet, lines: s.lines, w: p.w, h: p.h, dur: p.dur, fps: p.fps, still: k.still || '', added: k.added || now, updated: now };
  }
  function fvPut(rec, video) {
    return fvTx(video ? ['swings', 'videos'] : ['swings'], 'readwrite', (t) => { if (video) t.objectStore('videos').put(video); t.objectStore('swings').put(rec); });
  }
  // He's told it's kept only once the store gives the whole video back: a browser can take one and lose it.
  function fvReadBack(rec) {
    return fvTx(['videos'], 'readonly', (t) => t.objectStore('videos').get(rec.video)).then((r) => {
      if (!r || !r.blob || r.blob.size !== rec.size) throw new Error('lost');
      return r.blob.slice(rec.size - 1).arrayBuffer();
    }).then((b) => { if (b.byteLength !== 1) throw new Error('lost'); })
      .catch((e) => fvTx(['swings', 'videos'], 'readwrite', (t) => { t.objectStore('swings').delete(rec.id); t.objectStore('videos').delete(rec.video); }).catch(() => {}).then(() => { throw e; }));
  }
  async function fvSave() {
    const me = fv, s = fvCur(), f = fvForm(), was = fv.i;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) { toast('Pick the day you filmed it'); return; }
    const rec = fvRecord(s, f), first = !fv.video;
    if (!rec.still || !s.kept || s.kept.marks.hit !== rec.marks.hit) { rec.still = await fvStill(SWING.has(rec.marks, 'hit') ? fvAtFrame(rec.marks.hit) : was); if (fv !== me) return; fvGo(was); }
    try {
      await fvPut(rec, first ? { id: rec.video, blob: me.file } : null);
      if (first) await fvReadBack(rec);
    } catch (e) {
      toast(e && e.name === 'QuotaExceededError' ? `This phone hasn’t the room for it (${mb(rec.size)}). Trim it in Photos, or delete one you don’t need.` : 'This browser won’t keep videos here. A private window won’t.');
      return;
    }
    keepStorage();
    fvLastClub = rec.club || fvLastClub;
    fvKept = (fvKept || []).filter((x) => x.id !== rec.id).concat(rec);
    if (fv !== me) { fvCardPaint(); return; }
    fv.video = rec.video;
    s.kept = rec;
    fvSheet('');
    fvPaint();
    toast(first ? 'Kept on this phone' : 'Saved');
  }
  // A kept swing's changes save themselves.
  function fvChanged() { const s = fvCur(); if (!s.kept) return; clearTimeout(fv.saver); fv.dirty = s; fv.saver = setTimeout(fvSaveNow, 600); }
  function fvSaveNow() {
    const s = fv && fv.dirty;
    if (!s) return;
    clearTimeout(fv.saver);
    fv.dirty = null;
    const k = s.kept, rec = Object.assign({}, k, { marks: Object.assign({}, s.marks), slow: s.slow, slowSet: !!s.slowSet, lines: s.lines, updated: new Date().toISOString() });
    s.kept = rec;
    fvKept = (fvKept || []).filter((x) => x.id !== rec.id).concat(rec);
    fvPut(rec, null).catch(() => toast('That change couldn’t be saved on this phone'));
  }
  // The video goes with the last swing kept from it.
  function fvDelete() {
    const s = fvCur(), k = s.kept, last = !(fvKept || []).some((x) => x.video === k.video && x.id !== k.id);
    fv.dirty = null;
    clearTimeout(fv.saver);
    return fvTx(['swings', 'videos'], 'readwrite', (t) => { t.objectStore('swings').delete(k.id); if (last) t.objectStore('videos').delete(k.video); }).then(() => {
      fvKept = fvKept.filter((x) => x.id !== k.id);
      toast('Swing deleted');
      if (!fv) { fvCardPaint(); return; }
      fv.gone = true;
      fvLeave();
    }, () => toast('It couldn’t be deleted. Try again.'));
  }
  // A small still of a frame, its lines on it, for the list.
  async function fvStill(i) {
    const p = fv.p;
    await vpShow(p, vpFrame(p, i));
    try {
      const h = 240, w = Math.round(p.w / p.h * h), c = document.createElement('canvas');
      c.width = w; c.height = h;
      fvDrawOn(c.getContext('2d'), p, 0, 0, w, h, fvCur().lines);
      return c.toDataURL('image/jpeg', 0.75);
    } catch (e) { return ''; }
  }

  // ----- A picture to share: the four moments in a row (or two and two when the video's wide), with
  // the lines and the tempo; two swings, one over the other -----
  const FV_INK = { ref: '#ffffff', issue: '#ff7a45', fix: '#34d17d', good: '#5fb4ff' };
  function fvDrawOn(x, p, X, Y, W, H, lines, flip) {
    const k = W / p.w;
    x.save();
    x.beginPath(); x.rect(X, Y, W, H); x.clip();
    x.translate(X, Y);
    if (flip) { x.translate(W, 0); x.scale(-1, 1); }
    x.drawImage(p.v, 0, 0, W, H);
    x.lineCap = x.lineJoin = 'round';
    const stroke = (m, path) => [['rgba(0,0,0,.55)', 2.2], [FV_INK[m.kind] || '#fff', 1]].forEach(([c, n]) => { x.strokeStyle = c; x.lineWidth = Math.max(1.5, H / 170) * n; x.setLineDash(m.dash && n === 1 ? [H / 60, H / 80] : []); x.beginPath(); path(); x.stroke(); });
    const to = (a, b) => { x.moveTo(a[0] * k, a[1] * k); x.lineTo(b[0] * k, b[1] * k); };
    lines.forEach((m) => {
      if (m.type === 'line') stroke(m, () => to(m.from, m.to));
      else if (m.type === 'circle') stroke(m, () => x.arc(m.at[0] * k, m.at[1] * k, m.r * k, 0, 7));
      else if (m.type === 'angle') stroke(m, () => { to(m.vertex, m.a); to(m.vertex, m.b); });
    });
    x.restore();
    lines.filter((m) => m.type === 'angle').forEach((m) => {
      const a = SWING.inside(m, H / 14 / k), at = [X + (flip ? W - a[0] * k : a[0] * k), Y + a[1] * k], t = SR.degrees(m) + '°', s = Math.max(12, Math.round(H / 24));
      x.font = `700 ${s}px Inter, system-ui, sans-serif`;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      const w = x.measureText(t).width + s * 0.7;
      x.fillStyle = 'rgba(16,24,40,.88)'; x.fillRect(at[0] - w / 2, at[1] - s * 0.72, w, s * 1.44);
      x.fillStyle = '#fff'; x.fillText(t, at[0], at[1]);
    });
  }
  // rows: [{ p, marks, slow, lines, fps, flip, title, sub }], or from the live tracker { p: its size, sw: its
  // moments, tempo, times, still(moment) → a canvas of it, title, sub } → a JPEG
  async function fvPicture(rows) {
    if (document.fonts && document.fonts.load) await Promise.all(['700 20px Inter', '500 20px Inter'].map((f) => document.fonts.load(f).catch(() => {})));
    const W = 1200, pad = 44, gap = 14, tall = rows.every((r) => r.p.h >= r.p.w), n = tall ? 4 : 2, w = (W - pad * 2 - gap * (n - 1)) / n;
    const hs = rows.map((r) => Math.round(w * r.p.h / r.p.w)), rowH = hs.map((h) => 128 + (h + 52) * (4 / n)), foot = 66, H = pad + rowH.reduce((a, b) => a + b + 26, 0) + foot;
    const c = document.createElement('canvas');
    c.width = W; c.height = Math.round(H);
    const x = c.getContext('2d'), text = (t, X, Y, font, fill, align) => { x.font = font + ' Inter, system-ui, sans-serif'; x.fillStyle = fill; x.textAlign = align || 'left'; x.textBaseline = 'alphabetic'; x.fillText(t, X, Y); };
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    let y = pad;
    for (let r = 0; r < rows.length; r++) {
      const o = rows[r], m = o.sw || SWING.whole(o.marks, o.slow, o.p.dur), t = !o.sw && SWING.tempo(o.marks, o.slow, o.fps), slow = o.slow || 1;
      text(o.title, pad, y + 42, '750 44px', '#0d1117');
      text(o.sub, pad, y + 88, '500 28px', '#363e48');
      text(o.tempo || SWING.tempoTitle(t), W - pad, y + 42, '750 44px', '#0b7a4b', 'right');
      text(o.times || SWING.tempoTimes(t), W - pad, y + 88, '500 28px', '#363e48', 'right');
      for (let i = 0; i < 4; i++) {
        const k = SWING.MOMENTS[i], X = pad + (i % n) * (w + gap), Y = y + 116 + Math.floor(i / n) * (hs[r] + 52), s = Math.round((m[k] - m.hit) / slow * 100) / 100;
        if (o.still) x.drawImage(await o.still(k), X, Y, w, hs[r]);
        else { await vpShow(o.p, vpFrame(o.p, SWING.frameAt(o.p.times, m[k]))); fvDrawOn(x, o.p, X, Y, w, hs[r], o.lines, o.flip); }
        text(SWING.NAMES[k], X, Y + hs[r] + 34, '700 26px', '#0d1117');
        if (k !== 'hit') text((s < 0 ? '−' : '+') + Math.abs(s).toFixed(2) + ' s', X + x.measureText(SWING.NAMES[k]).width + 12, Y + hs[r] + 34, '500 26px', '#5b6470');
      }
      y += rowH[r] + 26;
    }
    // the mark: the green tile, its H and flag, as in favicon.svg
    const L = 40 / 48;
    x.save(); x.translate(pad, H - foot + 4); x.scale(L, L);
    x.fillStyle = '#0b7a4b'; x.beginPath(); if (x.roundRect) x.roundRect(0, 0, 48, 48, 12); else x.rect(0, 0, 48, 48); x.fill();
    x.fillStyle = '#fff'; x.fill(new Path2D('M12.5 14h5.2v8.3h9.2V14h5.2v21h-5.2v-8.2h-9.2V35h-5.2z')); x.fill(new Path2D('M32 5.6l7.4 3-7.4 3z'));
    x.strokeStyle = '#fff'; x.lineWidth = 2; x.lineCap = 'round'; x.stroke(new Path2D('M31.2 14.6V6.2'));
    x.restore();
    text('The H Golf', pad + 54, H - foot + 34, '750 28px', '#0d1117');
    return new Promise((yes, no) => c.toBlob((b) => (b ? yes(b) : no(new Error('picture'))), 'image/jpeg', 0.9));
  }
  function fvSub(k) { return [C.fmtDate(k.date), SR && SR.VIEWS[k.view]].filter(Boolean).join(' · '); }
  function fvPicSheet() {
    const o = fvOn(), pic = o.pic, can = pic && pic.file && navigator.canShare && navigator.canShare({ files: [pic.file] });
    return `${fvSheetTop('Picture')}${pic === 'bad' ? '<p class="note">The picture couldn’t be made on this browser.</p>' : !pic ? '<p class="note" role="status">Making the picture…</p>'
      : `<img class="fv-made" src="${pic.url}" alt="${esc(pic.alt)}"><div class="row-actions">${can ? '<button type="button" class="btn" data-action="fv-share">Share</button>' : ''}<button type="button" class="btn${can ? ' ghost' : ''}" data-action="fv-savepic">Save it</button></div>`}`;
  }
  // Makes it and shows it, before anything is shared.
  function fvMakePic(rows, name, alt, after) {
    const o = fvOn();
    if (o.pic && o.pic.url) URL.revokeObjectURL(o.pic.url);
    o.pic = null;
    fvSheet('pic');
    return fvPicture(rows).then((blob) => {
      let file = null;
      try { file = new File([blob], name, { type: 'image/jpeg' }); } catch (e) { /* an older browser: save only */ }
      o.pic = { url: URL.createObjectURL(blob), blob, file, name, alt };
    }, () => { o.pic = 'bad'; }).then(() => {
      if (fvOn() !== o) { if (o.pic && o.pic.url) URL.revokeObjectURL(o.pic.url); return; }
      after();
      if (o.sheet === 'pic') { const box = $('.fv-sheet', o.el); if (box) { box.innerHTML = fvPicSheet(); $('#fvShT').focus({ preventScroll: true }); } }
    });
  }

  // ----- Two swings side by side, stepped and played together -----
  // The one on the right follows the one on the left (GolfSwing.across): moment for moment, or both at
  // real speed from impact. s: [{ rec, p, m: its moments with the finish filled in }].
  function duoOpen(right) {
    if (fvOn()) return;
    const list = fvMine().filter(fvWhole);
    if (list.length < 2) { toast('Mark the start, the top and impact on two swings and keep them first'); return; }
    const b = list.find((s) => s.id === right) || list[0], rest = list.filter((s) => s !== b), a = rest.find((s) => s.view === b.view && s.club === b.club) || rest.find((s) => s.view === b.view) || rest[0];
    const back = focusSpot(document.activeElement);
    const side = (n) => `<div class="duo-side"><select id="duoPick${n}" data-change="duo-pick" data-n="${n}" aria-label="The swing on the ${n ? 'right' : 'left'}">${list.map((s) => `<option value="${esc(s.id)}">${esc([fvName(s), C.fmtDate(s.date, { short: true }), SWING.tempoTitle(fvTempo(s))].join(' · '))}</option>`).join('')}</select><div class="fv-stage"><div class="fv-view" id="duoView${n}"></div><p class="fv-wait" role="status">Opening the video…</p></div><p class="duo-t" id="duoT${n}"></p></div>`;
    const el = fvShell('Compare two swings', `<div class="fv-top"><button type="button" class="fv-x" data-action="fv-close" aria-label="Close">${icon('close')}</button><h2>Compare two swings</h2><button type="button" class="btn small ghost" data-action="duo-pic">Picture</button></div>
      <div class="duo-pics" id="duoPics">${side(0)}${side(1)}</div>
      <div class="fv-panel duo-panel">
        <div class="fv-barrow"><div class="fv-bar" id="duoBar" role="slider" tabindex="0" aria-label="Where you are in the swing" aria-valuemin="0"><span class="fv-rail"><span class="fv-track"></span><span class="fv-ticks" id="duoTicks"></span><span class="fv-knob"></span></span></div><span class="fv-time" id="duoTime"></span></div>
        <div class="fv-ctl">
          <button type="button" data-action="duo-speed" id="duoSpeed"></button>
          <button type="button" data-action="fv-step" data-v="-1" aria-label="Back one frame">${icon('stepback')}</button>
          <button type="button" class="go" data-action="duo-play" id="duoPlay"></button>
          <button type="button" data-action="fv-step" data-v="1" aria-label="On one frame">${icon('stepon')}</button>
          <button type="button" data-action="duo-flip" id="duoFlip" aria-label="Turn the right one round, like a mirror">${icon('mirror')}</button></div>
        <div class="seg duo-how" role="group" aria-label="How to line them up"><button type="button" data-action="duo-how" data-v="moments">Same moments</button><button type="button" data-action="duo-how" data-v="real">Real speed</button></div>
        <p class="duo-say" id="duoSay"></p></div>`);
    duo = { el, back, s: [null, null], i: 0, how: 'moments', playing: false, raf: 0, sheet: null, pic: null, ready: false };
    if (window.ResizeObserver) { duo.ro = new ResizeObserver(() => { if (duo) duo.s.forEach((x) => { if (x) vpFit(x.p); }); }); $$('.fv-stage', el).forEach((x) => duo.ro.observe(x)); }
    fvBarTouch($('#duoBar'), (f) => { const x = duoSpan(); if (x) duoGo(SWING.frameAt(duo.s[0].p.times, x[0] + f * (x[1] - x[0]))); });
    duoPick(0, a.id);
    duoPick(1, b.id);
  }
  function duoPick(n, id) {
    const rec = (fvKept || []).find((s) => s.id === id), old = duo.s[n], me = duo;
    if (!rec) return;
    duoPause();
    if (old) vpShut(old.p);
    const st = $('#duoView' + n), wait = st.parentElement.querySelector('.fv-wait');
    wait.hidden = false;
    wait.textContent = 'Opening the video…';
    $('#duoPick' + n).value = id;
    const p = vpMake(st), x = duo.s[n] = { rec, p, m: fvWhole(rec), ok: false };
    p.lines = rec.lines || [];
    p.flip = !!old && old.p.flip;
    let from = 0;
    vpTouch(p, { down() { from = duo.i; return false; }, move(e, dx) { duoGo(from + Math.round(dx / 7)); }, up() {}, drop() {}, tap() { if (duo.ready) actions['duo-play'](); } });
    duoReady();
    fvTx(['videos'], 'readonly', (t) => t.objectStore('videos').get(rec.video)).then((r) => { if (!r || !r.blob) throw new Error('gone'); return vpLoad(p, r.blob); }).then(() => {
      if (duo !== me || duo.s[n] !== x) { vpShut(p); return; }
      wait.hidden = true;
      x.ok = true;
      if (!n) duo.i = SWING.frameAt(p.times, x.m.start);
      duoReady();
    }).catch(() => { if (duo === me && duo.s[n] === x) wait.textContent = 'This video can’t be opened'; });
  }
  function duoReady() {
    const [a, b] = duo.s;
    duo.ready = !!(a && b && a.ok && b.ok);
    // two wide videos sit one over the other
    $('#duoPics').classList.toggle('over', !!(a && b) && a.rec.w > a.rec.h && b.rec.w > b.rec.h);
    duoPaint();
    if (duo.ready) { duo.s.forEach((x) => vpFit(x.p)); duoGo(duo.i); }
  }
  function duoSpan() { const a = duo.s[0]; return a && [Math.max(0, a.m.start - 0.3 * a.m.slow), Math.min(a.p.dur || a.m.end, a.m.end + 0.2 * a.m.slow)]; }
  // Where the right one should be when the left one's at t.
  function duoOther(t) { const [a, b] = duo.s; return Math.max(0, Math.min(b.p.dur, SWING.across(a.m, b.m, t, duo.how))); }
  function duoGo(i) {
    if (!duo.ready) return;
    if (duo.playing) duoPause(true);
    const [a, b] = duo.s, x = duoSpan(), lo = SWING.frameAt(a.p.times, x[0]), hi = SWING.frameAt(a.p.times, x[1]);
    duo.i = Math.max(lo, Math.min(hi, i));
    vpSeek(a.p, vpFrame(a.p, duo.i));
    vpSeek(b.p, vpFrame(b.p, SWING.frameAt(b.p.times, duoOther(a.p.times[duo.i]))));
    duoAt();
  }
  function duoStep(n) { duoGo(duo.i + n); }
  function duoPlay() {
    if (!duo.ready) return;
    const [a, b] = duo.s, x = duoSpan();
    if (a.p.times[duo.i] >= x[1] - 2 / a.p.fps) { a.p.want = null; a.p.v.currentTime = x[0]; b.p.want = null; b.p.v.currentTime = duoOther(x[0]); }
    duo.playing = true;
    // the one filmed slowest plays at the speed he picked, and the other slower to match
    a.p.v.playbackRate = Math.max(0.0625, fvSpeed * a.m.slow / Math.max(a.m.slow, b.m.slow));
    a.p.v.play().catch(() => duoPause());
    cancelAnimationFrame(duo.raf);
    duo.raf = requestAnimationFrame(duoTick);
    duoAt();
  }
  function duoPause(quiet) {
    if (!duo || !duo.playing) return;
    duo.playing = false;
    cancelAnimationFrame(duo.raf);
    duo.s.forEach((x) => x.p.v.pause());
    duo.i = SWING.frameAt(duo.s[0].p.times, duo.s[0].p.v.currentTime);
    if (!quiet) duoGo(duo.i);
  }
  function duoTick() {
    if (!duo || !duo.playing) return;
    const [a, b] = duo.s, va = a.p.v, vb = b.p.v, x = duoSpan(), t = va.currentTime, i = SWING.frameAt(a.p.times, t);
    if (i !== duo.i) { duo.i = i; duoAt(); }
    if (!va.seeking && (va.ended || t >= x[1] - 0.002)) {
      va.currentTime = x[0];
      vb.currentTime = duoOther(x[0]);
      if (va.paused) va.play().catch(() => {});
    } else if (!va.seeking && !vb.seeking) {
      // keeping step: a little faster or slower as it drifts, a jump when it's well off, and frame by
      // frame when it'd have to play slower than a browser can
      const want = duoOther(t), off = want - vb.currentTime, pace = va.playbackRate * SWING.paceAt(a.m, b.m, t, duo.how);
      if (pace < 0.0625 || want <= 0 || want >= b.p.dur) {
        if (!vb.paused) vb.pause();
        const j = SWING.frameAt(b.p.times, want);
        if (j !== SWING.frameAt(b.p.times, vb.currentTime)) vb.currentTime = vpFrame(b.p, j);
      } else {
        if (vb.paused) vb.play().catch(() => {});
        if (Math.abs(off) > 0.12 * b.m.slow) vb.currentTime = want;
        else {
          const r = Math.max(0.0625, Math.min(8, pace * (1 + Math.max(-0.5, Math.min(0.5, off / (0.15 * b.m.slow))))));
          if (Math.abs(r / vb.playbackRate - 1) > 0.03) vb.playbackRate = r;
        }
      }
    }
    duo.raf = requestAnimationFrame(duoTick);
  }
  function duoAt() {
    const a = duo.s[0], x = duoSpan(), bar = $('#duoBar');
    if (!bar || !a || !a.ok) return;
    const t = a.p.times[duo.i], d = Math.round((t - a.m.hit) / a.m.slow * 100) / 100;
    bar.style.setProperty('--at', (Math.max(0, Math.min(1, (t - x[0]) / (x[1] - x[0]))) * 100).toFixed(2) + '%');
    $('#duoTime').textContent = (d < 0 ? '−' : d > 0 ? '+' : '') + Math.abs(d).toFixed(2) + ' s';
    if (!duo.playing) { bar.setAttribute('aria-valuemax', String(a.p.times.length - 1)); bar.setAttribute('aria-valuenow', String(duo.i)); bar.setAttribute('aria-valuetext', d ? `${Math.abs(d).toFixed(2)} seconds ${d < 0 ? 'before' : 'after'} impact` : 'impact'); }
    const play = $('#duoPlay');
    if (play.dataset.on !== String(duo.playing)) { play.dataset.on = String(duo.playing); play.innerHTML = icon(duo.playing ? 'pause' : 'run'); play.setAttribute('aria-label', duo.playing ? 'Pause' : 'Play'); }
  }
  function duoPaint() {
    duo.s.forEach((x, n) => {
      if (!x) return;
      const t = fvTempo(x.rec);
      $('#duoT' + n).innerHTML = `<strong>${esc(SWING.tempoTitle(t))}</strong> ${esc(SWING.tempoTimes(t).replace(/ s /g, ' ').replace(/ s$/, ''))}`;
      x.p.st.classList.toggle('flip', x.p.flip);
      vpInk(x.p);
    });
    const sp = FV_SPEEDS.find((x) => x[0] === fvSpeed) || FV_SPEEDS[0], spb = $('#duoSpeed');
    spb.textContent = sp[1];
    spb.setAttribute('aria-label', `Playing at ${sp[2]} speed. Change it`);
    $('#duoFlip').setAttribute('aria-pressed', String(!!(duo.s[1] && duo.s[1].p.flip)));
    $$('.duo-how button', duo.el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === duo.how)));
    $('#duoSay').textContent = duo.how === 'moments' ? 'Start, top, impact and finish line up, so you compare positions.' : 'Both at real speed and together at impact, so you see which is quicker.';
    const a = duo.s[0], x = duoSpan();
    $('#duoTicks').innerHTML = a ? SWING.MOMENTS.filter((k) => a.m[k] >= x[0] && a.m[k] <= x[1]).map((k) => `<i class="${k}" style="left:${((a.m[k] - x[0]) / (x[1] - x[0]) * 100).toFixed(2)}%"></i>`).join('') : '';
    duoAt();
  }

  // ----- Practice: the live swing tracker -----
  // The phone stands where it can see him. js/tracker.js (window.GolfTracker) finds his joints in its
  // camera's pictures, and js/track.js (window.GolfTrack) makes a swing of them: lines on him as he moves,
  // and right after each swing his tempo, what his head, hips and back did, and what to work on.
  // No picture ever leaves the phone, and none is kept once the window's closed: only what each session came
  // to, in numbers, on this phone (key('track')), and those aren't in the data files or the backup.
  const TRACK = window.GolfTrack, BODY = window.GolfTracker;
  let lt = null; // the window, when it's open
  // The camera's last few seconds are kept, small, so that a swing can be gone back to once it's over.
  const LT_LONG = 3.4, LT_MOST = 210, LT_SIDE = 324, LT_CLIPS = 10, LT_SESSIONS = 30;
  const LT_SOUNDS = [['off', 'Off', 'No sound.'], ['beeps', 'Beeps', 'A beep when it can see you’re set, and two when it’s read your swing.'], ['voice', 'Voice', 'The beeps, then your tempo and the thing to work on, out loud.']];
  // (an iPhone on silent keeps a page quiet too)
  function ltSoundSay() { return LT_SOUNDS.find((x) => x[0] === lt.sound)[2] + (lt.sound !== 'off' && 'standalone' in navigator && navigator.maxTouchPoints > 0 ? ' Take your iPhone off silent to hear it.' : ''); }
  const LT_CANT = { camera: 'This browser doesn’t let a page use the camera. Open the tracker in Safari or Chrome instead.', old: 'This needs a newer phone or browser: an iPhone with iOS 16.4 or later, or an up-to-date Chrome.' };
  const LT_CAM = {
    blocked: ['Camera’s off', navigator.standalone ? 'Close the tracker and open it again, then tap Allow when it asks for the camera.' : 'Tap the button beside the page’s address, open this website’s settings and allow the camera. Then try again.'],
    none: ['No camera', 'There’s no camera here that a page can use.'],
    busy: ['Camera’s busy', 'Another app or tab is using it. Close that, then try again.'],
    gone: ['Camera stopped', 'Something else took it, or it was unplugged.'],
    idle: ['Still there?', 'Nobody’s been in the picture for a while, so the camera’s off to save your battery.']
  };
  const LT_IDLE = 240; // seconds with nobody there before it's turned off

  // ----- What this phone remembers of it -----
  function ltSaved() {
    const s = loadJSON(key('track')), o = s && typeof s === 'object' ? s : {};
    return Object.assign({}, o, { sessions: Array.isArray(o.sessions) ? o.sessions.filter((x) => x && x.n > 0 && x.date) : [] });
  }
  function ltSave(more) { saveJSON(key('track'), Object.assign(ltSaved(), more)); }
  // His height: what he's picked on this phone, until the one in his data file changes.
  function ltFileTall() { const h = data.player && data.player.height_in; return C.isNum(h) ? h : null; }
  function ltTall() { const s = ltSaved(), of = ltFileTall(); return s.tall > 0 && (s.of || null) === of ? s.tall : of; }

  // ----- Its card on Practice's Swing page -----
  function ltPast(s) {
    return [`${C.fmtDate(s.date)}: ${s.n} swing${s.n === 1 ? '' : 's'}`, s.tempo ? `, ${s.tempo.mean.toFixed(1)} to 1${s.timed > 1 ? ' on average' : ''}` : '', '.', s.most ? ` ${s.most.title} in ${s.most.n} of them.` : ''].join('');
  }
  function ltCard() {
    if (!TRACK || !BODY) return '';
    const no = BODY.can(), past = ltSaved().sessions.slice(-3).reverse();
    return `<div class="card" id="ltCard"><div class="card-head"><span class="head-ico">${icon('body')}</span><h3 class="card-title">Track your swing live</h3></div>
      <p class="note">Stand your phone where it can see you, and swing. It draws lines on your body as you move. Right after each swing it tells you your tempo, what your head and hips did, and what to work on.</p>
      ${no ? `<p class="hint">${esc(LT_CANT[no])}</p>` : `<button type="button" class="btn block fv-pick" data-action="lt-open">${icon('body')}Track my swing</button>`}
      ${past.length ? `<ul class="lt-past">${past.map((s) => `<li>${esc(ltPast(s))}</li>`).join('')}</ul>` : ''}
      <p class="hint">It all happens on this phone. Nothing is sent, and no picture is kept.</p></div>`;
  }
  function ltCardPaint() {
    const el = $('#ltCard');
    if (!el || fvOn()) return;
    const spot = focusSpot(document.activeElement);
    el.outerHTML = ltCard();
    keepFocus(spot);
  }

  // ----- The window: first, where to stand the phone -----
  function ltOpen() {
    if (fvOn() || !TRACK || !BODY || BODY.can()) return;
    const back = focusSpot(document.activeElement), saved = ltSaved();
    const el = fvShell('Track your swing live', `<div class="fv-top">
        <button type="button" class="fv-x" data-action="fv-close" aria-label="Close the tracker">${icon('close')}</button>
        <h2>Swing tracker</h2>
        <button type="button" class="lt-snd lt-only" id="ltSnd" data-action="lt-sound"></button>
        <button type="button" class="fv-x lt-only" id="ltFlip" data-action="lt-flip" aria-label="Use the other camera" hidden>${icon('flip')}</button></div>
      <div class="lt-setup" id="ltSetup"></div>
      <div class="fv-stage lt-stage" id="ltStage"><video id="ltVideo" muted playsinline autoplay disablepictureinpicture tabindex="-1" aria-hidden="true"></video><canvas id="ltInk" aria-hidden="true"></canvas>
        <canvas class="lt-show" id="ltShow" role="img" aria-label="" hidden></canvas><p class="lt-tag" id="ltTag" hidden></p>
        <p class="fv-wait" id="ltWait" role="status">Starting the camera…</p></div>
      <div class="fv-panel lt-panel" id="ltPanel" aria-live="polite"></div>`);
    el.classList.add('lt', 'setup', 'ready');
    lt = { el, back, id: Date.now(), sheet: null, pic: null, gone: false, next: null, v: $('#ltVideo'), tall: ltTall(), sound: LT_SOUNDS.some((x) => x[0] === saved.sound) ? saved.sound : 'beeps', cam: saved.cam === 'environment' ? 'environment' : 'user',
      on: false, turn: 0, stream: null, flip: true, camBad: '', eng: null, got: 0, bad: '', ring: [], pool: [], live: [], vw: 0, vh: 0, w: 0, h: 0, px: null, hold: false, asking: false, asked: 0, after: 0,
      words: null, nextIs: '', nextAt: 0, set: null, offAt: 0, beeped: -9, to: 0, swings: [], count: 0, show: null, shownAt: 0, rep: null, ac: null, lock: null };
    lt.v.muted = true;
    lt.v.addEventListener('resize', () => ltFit());
    if (window.ResizeObserver) { lt.ro = new ResizeObserver(() => ltFit()); lt.ro.observe($('#ltStage')); }
    ltTouch();
    ltSetup();
  }
  function ltSetup() {
    const way = (i, name, text) => `<li><span class="lt-way" aria-hidden="true">${DA ? DA.render(FILM_ART, i, { thumb: true }) : ''}</span><span><strong>${name}</strong> ${text}</span></li>`, tall = [];
    for (let h = 42; h <= 82; h++) tall.push(`<option value="${h}"${h === lt.tall ? ' selected' : ''}>${esc(C.fmtHeight(h))}</option>`);
    $('#ltSetup').innerHTML = `<div class="lt-setin">
      <p class="note">Stand the phone up 8 to 10 feet from you, screen toward you, leaning on your bag or a chair. It works from either side:</p>
      <ul class="lt-ways">${way(0, 'Face-on', 'looks at your chest. Best for tempo, and it follows your head and hips. Start with this one.')}${way(2, 'Down the line', 'looks past your hands at the target. It shows if you keep the angle of your back and stay back from the ball.')}</ul>
      <div class="field"><label for="ltTall">How tall are you?</label><select id="ltTall" data-change="lt-tall"><option value="">Not sure</option>${tall.join('')}</select><p class="hint">It measures how far you move by your height.</p></div>
      <div class="field"><span class="label" id="ltSoundL">Sound</span><div class="seg fv-views" role="group" aria-labelledby="ltSoundL">${LT_SOUNDS.map((x) => `<button type="button" data-action="lt-sound" data-v="${x[0]}" aria-pressed="${lt.sound === x[0]}">${x[1]}</button>`).join('')}</div><p class="hint" id="ltSoundH">${esc(ltSoundSay())}</p></div>
      <p class="hint">Every swing counts, practice ones too. It all happens on this phone: nothing is sent, and the pictures are gone when you close it. The first time, it fetches the body tracker (${mb(BODY.SIZE)}).</p>
      <div class="lt-go"><button type="button" class="btn block" data-action="lt-go">Start the camera</button></div></div>`;
  }
  function ltGo() {
    lt.el.classList.remove('setup');
    lt.el.focus({ preventScroll: true }); // (the button he tapped is gone, and the keys work from in here)
    ltAudio();
    ltVoice('Step back until I can see all of you.');
    ltSndPaint();
    ltCamera();
    ltEngine();
    ltPaint();
  }

  // ----- The camera -----
  function ltCamera() {
    const me = lt, turn = ++lt.turn, wait = $('#ltWait');
    ltCamOff();
    Object.assign(lt, { camBad: '', set: null, words: null, live: [], here: 0 });
    wait.hidden = false;
    ltAwake();
    ltPaint();
    const bad = (why) => { if (lt === me && turn === me.turn) ltCamBad(why); };
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: lt.cam, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } }).then((stream) => {
      if (lt !== me || turn !== me.turn) { stream.getTracks().forEach((t) => t.stop()); return; }
      const track = stream.getVideoTracks()[0], set = track.getSettings ? track.getSettings() : {};
      me.stream = stream;
      me.flip = (set.facingMode || me.cam) !== 'environment'; // (his own camera shows him as a mirror does)
      track.addEventListener('ended', () => bad('gone'));
      me.v.classList.toggle('flip', me.flip);
      me.v.srcObject = stream;
      me.on = true;
      me.v.play().catch(() => { /* it plays by itself once it has a picture */ });
      ltNext();
      navigator.mediaDevices.enumerateDevices().then((l) => { const b = $('#ltFlip'); if (b && lt === me) b.hidden = l.filter((d) => d.kind === 'videoinput').length < 2; }, () => {});
    }, (e) => bad({ NotAllowedError: 'blocked', SecurityError: 'blocked', NotReadableError: 'busy', AbortError: 'busy' }[e && e.name] || 'none'));
  }
  function ltCamBad(why) {
    ltCamOff();
    ltDoze();
    Object.assign(lt, { camBad: why, set: null });
    $('#ltWait').hidden = true;
    ltInk(null);
    ltPaint();
  }
  function ltCamOff() {
    lt.on = false;
    if (lt.v.cancelVideoFrameCallback && lt.vf) lt.v.cancelVideoFrameCallback(lt.vf);
    cancelAnimationFrame(lt.raf);
    if (lt.stream) lt.stream.getTracks().forEach((t) => t.stop());
    lt.stream = null;
    lt.v.srcObject = null;
  }
  // The body tracker's own files come in while he's standing the phone up.
  function ltEngine() {
    const me = lt;
    Object.assign(lt, { eng: null, got: 0, bad: '' });
    ltPaint();
    BODY.start((k) => { if (lt === me) { me.got = k; ltPaint(); } }).then((eng) => {
      if (lt !== me) { eng.stop(); return; }
      me.eng = eng;
      ltPaint();
      ltLook();
    }, (e) => { if (lt === me) { me.bad = e.message === 'net' ? 'net' : 'broken'; ltPaint(); } });
  }
  function ltEngBad() {
    if (!lt || !lt.eng) return;
    lt.eng.stop();
    Object.assign(lt, { eng: null, bad: 'broken' });
    ltPaint();
  }
  // The screen stays on while it's watching. (The phone lets go of that by itself when the page is hidden.)
  function ltAwake() {
    const me = lt, held = () => me.lock && !me.lock.released, free = (w) => w.release().catch(() => {});
    if (!navigator.wakeLock || held()) return;
    try { navigator.wakeLock.request('screen').then((w) => { if (lt !== me || !me.on && me.camBad || held()) free(w); else me.lock = w; }, () => {}); } catch (e) { /* not offered here */ }
  }
  function ltDoze() { const w = lt.lock; lt.lock = null; if (w) w.release().catch(() => {}); }
  // Out of sight, the camera's let go; back again, it starts where it was.
  function ltSeen() {
    if (lt.el.classList.contains('setup')) return;
    if (document.hidden) { if (lt.on) { ltCamOff(); lt.asleep = true; } return; }
    if (!lt.asleep) return;
    lt.asleep = false;
    if (lt.ac && lt.ac.state !== 'running') lt.ac.resume().catch(() => {});
    ltCamera();
  }

  // ----- Its pictures -----
  function ltNext() {
    const v = lt.v;
    if (v.requestVideoFrameCallback) lt.vf = v.requestVideoFrameCallback(ltFrame);
    else lt.raf = requestAnimationFrame((now) => { if (!lt || !lt.on) return; if (v.currentTime === lt.vt) ltNext(); else { lt.vt = v.currentTime; ltFrame(now, null); } });
  }
  // One picture: kept, small, with when it was taken by the phone's clock and by the camera's.
  function ltFrame(now, meta) {
    if (!lt || !lt.on) return;
    ltNext();
    const v = lt.v, t = (meta && meta.presentationTime || now) / 1000;
    if (!v.videoWidth) return;
    if (lt.vw !== v.videoWidth || lt.vh !== v.videoHeight) ltSize();
    const wait = $('#ltWait');
    if (!wait.hidden) wait.hidden = true;
    if (!lt.hold) ltKeep(t, !meta ? null : meta.captureTime != null ? meta.captureTime / 1000 : meta.mediaTime);
    ltLook();
  }
  // The picture's size, at the start and when the phone's turned on its side: what came before doesn't fit it.
  function ltSize() {
    const v = lt.v, k = LT_SIDE / Math.min(v.videoWidth, v.videoHeight), c = document.createElement('canvas');
    ltDrop(lt.ring.map((e) => e.c).concat(lt.pool));
    Object.assign(lt, { vw: v.videoWidth, vh: v.videoHeight, w: Math.round(v.videoWidth * k), h: Math.round(v.videoHeight * k), ring: [], pool: [], live: [], set: null, px: c });
    c.width = lt.w; c.height = lt.h;
    ltFit();
  }
  // (a canvas made tiny gives its memory back at once; Safari would hold on to it)
  function ltDrop(list) { list.forEach((c) => { if (c) c.width = c.height = 0; }); }
  function ltKeep(t, cam) {
    const r = lt.ring;
    while (r.length && (t - r[0].t > LT_LONG || r.length >= LT_MOST)) { const e = r.shift(); if (e.c) lt.pool.push(e.c); e.c = null; }
    let c = lt.pool.pop();
    if (!c) { c = document.createElement('canvas'); c.width = lt.w; c.height = lt.h; }
    c.getContext('2d', { alpha: false }).drawImage(lt.v, 0, 0, lt.w, lt.h);
    r.push({ t, cam, c, p: null, w: null, seen: false });
  }
  function ltPixels(e) {
    const x = lt.px.getContext('2d', { alpha: false, willReadFrequently: true });
    x.drawImage(e.c, 0, 0);
    return x.getImageData(0, 0, lt.w, lt.h);
  }
  // The newest one, looked at whenever the tracker's free: about ten a second until he's set up, then as
  // many as the phone can do.
  function ltLook() {
    const me = lt, e = me && me.ring[me.ring.length - 1];
    if (!e || !me.eng || me.asking || me.hold || me.sheet || e.seen || document.hidden) return;
    if (e.t - me.asked < (me.eng.where === 'page' ? 0.12 : me.set ? 0.025 : 0.09)) return;
    me.asking = true;
    me.asked = e.t;
    e.seen = true;
    me.eng.read(ltPixels(e)).then((r) => {
      me.asking = false;
      if (lt !== me || me.hold) return;
      if (r) { e.p = r.p; e.w = r.w; }
      ltSaw(e);
      ltLook();
    }, () => { me.asking = false; if (lt === me) ltEngBad(); });
  }
  function ltSaw(e) {
    const now = e.t, me = lt, o = { height: me.tall };
    if (e.p && e.p.length) me.live.push(e);
    while (me.live.length && me.live[0].t < now - 6.5) me.live.shift();
    if (e.p || !me.here) me.here = now;
    if (now - me.here > LT_IDLE) { ltCamBad('idle'); return; }
    const rough = TRACK.swung(me.live, now, { height: me.tall, after: me.after });
    if (rough) { ltRead(rough); return; }
    ltCue(TRACK.cue(me.live, Object.assign(o, { now, w: me.w, h: me.h })), now);
    ltInk(e.p ? e : null);
  }

  // ----- What to tell him before he swings -----
  // Once he's set, his lines go on and stay through his waggle and his swing, until he walks off.
  function ltCue(c, now) {
    const me = lt, a = c.k === 'ready' ? TRACK.stance(c.still, me.tall, me.to) : null;
    if (a) {
      if (!me.set) { me.set = { a, at: now, since: now, st: {} }; if (now - me.beeped > 3) { me.beeped = now; ltBeep(1); } }
      else if (!me.set.st.up || me.set.st.past) Object.assign(me.set, { a, at: now, st: {} }); // (he may have shuffled his feet)
      me.offAt = 0;
    } else if (me.set) {
      const f = me.live[me.live.length - 1], far = f && f.p ? Math.abs(TRACK.moved(f, me.set.a).hips) > 16 : true;
      if (!far && !/nobody|back|near|side/.test(c.k)) me.offAt = 0; else if (!me.offAt) me.offAt = now;
      if ((me.offAt && now - me.offAt > 0.8) || now - me.set.at > 9) me.set = null;
    }
    if (me.set) c = { k: 'ready', big: 'Swing', small: 'Whenever you’re ready.' };
    // (what it says has to hold for a moment, or it'd flicker as he walks in)
    const id = c.k + c.small;
    if (id !== me.nextIs) { me.nextIs = id; me.nextAt = now; }
    if (!me.words || c.k === 'ready' || now - me.nextAt > 0.35) me.words = { k: c.k, big: c.big, small: c.small };
    // a swing on the screen gives way to the camera when he's set up for the next one
    if (me.show && me.set && now - me.shownAt > 5 && now - me.set.since > 0.8) ltShow(null);
    ltPaint();
  }

  // ----- A swing: back over the camera's pictures of it -----
  async function ltRead(rough) {
    const me = lt;
    Object.assign(me, { hold: true, set: null, words: null });
    ltInk(null);
    ltShow(null);
    const all = Array.from(new Set(me.live.concat(me.ring))).filter((e) => e.t > rough.start - 1.2).sort((a, b) => a.t - b.t);
    const ts = TRACK.clock(all.map((e) => ({ now: e.t, cam: e.cam }))), last = all[all.length - 1].t;
    let bad = 0, r = null, clip = [];
    // two at a time, so the tracker's never waiting for the page
    const see = async (list) => {
      const one = async () => {
        while (list.length && lt === me && me.eng) {
          const e = list.shift();
          if (e.seen || !e.c) continue;
          e.seen = true;
          const x = await me.eng.read(ltPixels(e)).catch(() => { bad++; return null; });
          if (x) { e.p = x.p; e.w = x.w; }
        }
      };
      await Promise.all([one(), one()]);
    };
    const read = () => TRACK.read(all.map((e, i) => (e.p ? { t: ts[i], p: e.p, w: e.w } : null)).filter(Boolean), { height: me.tall });
    const among = (a, b) => all.filter((e, i) => ts[i] > a && ts[i] < b);
    try {
      const pics = ltClip(among(rough.start - 0.5, rough.end + 0.5));
      await see(TRACK.wanted(ts, rough).map((i) => all[i]));
      if (lt !== me) return;
      r = read();
      if (!r) { await see(among(rough.start - 0.8, rough.end + 0.4)); if (lt !== me) return; r = read(); }
      clip = await pics;
    } catch (e) { r = null; }
    if (lt !== me) return;
    me.ring.forEach((e) => { if (e.c) me.pool.push(e.c); e.c = null; });
    Object.assign(me, { ring: [], live: [], hold: false, after: last });
    if (bad > 3) { ltEngBad(); return; }
    if (!r) { ltPaint(); return; } // it wasn't one after all: on to the next
    const w = r.swing, s = { n: ++me.count, m: r.m, checks: r.checks, fixes: r.fixes, sw: { start: w.start, top: w.top, hit: w.hit, end: w.end }, frames: w.frames.map((f) => ({ t: f.t, p: f.p })), w: me.w, h: me.h, clip: null };
    const list = clip.map((x) => ({ t: ts[all.indexOf(x.e)], blob: x.blob })).filter((x) => x.t > w.start - 0.3 && x.t < w.end + 0.25).sort((a, b) => a.t - b.t);
    if (list.length > 5) s.clip = list;
    if (r.m.view === 'face' && r.m.address) me.to = r.m.address.to;
    me.swings.push(s);
    me.swings.slice(0, -LT_CLIPS).forEach((x) => { x.clip = null; });
    ltNumbers();
    ltShow(s);
    ltBeep(2);
    ltVoice(TRACK.speak(r));
  }
  // The pictures its replay needs, as JPEGs, which take a tenth of the room.
  async function ltClip(list) {
    const out = [], one = async () => { while (list.length) { const e = list.shift(), blob = e.c && await new Promise((yes) => e.c.toBlob(yes, 'image/jpeg', 0.82)); if (blob) out.push({ e, blob }); } };
    await Promise.all([one(), one(), one()]);
    return out;
  }
  // What the session's come to, kept as it goes in case the page is shut under it.
  function ltNumbers() {
    const s = TRACK.session(lt.swings), rest = ltSaved().sessions.filter((x) => x.id !== lt.id), t = s.tempo, r1 = (v) => Math.round(v * 100) / 100;
    if (s.n) rest.push({ id: lt.id, date: lt.date = lt.date || todayISO(), n: s.n, timed: s.timed, tempo: t && { mean: r1(t.mean), low: r1(t.low), high: r1(t.high) }, most: s.most, rows: s.rows });
    ltSave({ sessions: rest.slice(-LT_SESSIONS) });
  }

  // ----- Lines on him -----
  function ltFit() {
    if (!lt || !lt.vw) return;
    const st = $('#ltStage'), k = Math.min(st.clientWidth / lt.vw, st.clientHeight / lt.vh), d = Math.min(2, window.devicePixelRatio || 1), c = $('#ltInk');
    if (!(k > 0)) return;
    c.width = Math.max(1, Math.round(lt.vw * k * d));
    c.height = Math.max(1, Math.round(lt.vh * k * d));
    lt.d = d;
    ltInk(lt.last);
    if (lt.rep) ltRoom();
  }
  // The live picture's: his body, and once he's set the lines he's measured against, orange when he's outside them.
  function ltInk(e) {
    const c = $('#ltInk'), x = c.getContext('2d'), set = lt.set, out = e && set ? TRACK.live(e, set.a, set.st) : null;
    lt.last = e;
    x.clearRect(0, 0, c.width, c.height);
    if (e || set) ltDraw(x, c.width, { w: lt.w, u: lt.d || 1, flip: lt.flip, p: e && e.p, a: set && set.a, out });
    if (!lt.show) ltTag(out ? out.say : '', true);
  }
  function ltTag(words, out) {
    const el = $('#ltTag');
    el.hidden = !words;
    el.classList.toggle('out', !!out);
    if (el.textContent !== words) el.textContent = words;
  }
  // The part of a swing's picture to show him in: all of him, with room for his hands at the top, as wide as
  // the place it's going (shape: wide by high). With nobody measured in it, all of it.
  function ltBox(s, shape) {
    const a = s.m.address, tall = a && a.height * a.ppi, in01 = (v, most) => Math.max(0, Math.min(most, v));
    if (!a) return { x: 0, y: 0, w: s.w, h: s.h };
    const h = Math.min(s.h, a.feet[1] - a.head[1] + 0.6 * tall), w = Math.min(s.w, h * shape);
    return { x: in01(a.hips[0] + (a.view === 'line' ? a.to * 0.1 * tall : 0) - w / 2, s.w - w), y: in01(a.head[1] - 0.45 * tall, s.h - h), w, h };
  }
  // On a canvas W wide of a picture w wide, or of the part of it in box. u: the canvas's dots in one of the
  // screen's; p: his points; a: him at address; out: which lines he's outside; pic: the picture itself, when
  // it's a replay.
  function ltDraw(x, W, o) {
    const b = o.box || { x: 0, y: 0, w: o.w }, k = W / b.w, u = o.u, X = (v) => ((o.flip ? o.w - v : v) - b.x) * k, Y = (v) => (v - b.y) * k, a = o.a, out = o.out || {}, p = o.p;
    if (o.pic) x.drawImage(o.pic, b.x, b.y, b.w, b.h, 0, 0, x.canvas.width, x.canvas.height);
    x.save();
    x.lineCap = x.lineJoin = 'round';
    const stroke = (ink, wide, path, dash) => [['rgba(0,0,0,.5)', wide + 2.4], [ink, wide]].forEach(([c, n], i) => { x.strokeStyle = c; x.lineWidth = n * u; x.setLineDash(dash && i ? [9 * u, 8 * u] : []); x.beginPath(); path(); x.stroke(); });
    const line = (ink, wide, A, B, dash) => stroke(ink, wide, () => { x.moveTo(X(A[0]), Y(A[1])); x.lineTo(X(B[0]), Y(B[1])); }, dash);
    const dot = (P, r, ink) => { x.setLineDash([]); x.beginPath(); x.arc(X(P[0]), Y(P[1]), r * u, 0, 7); x.fillStyle = ink; x.fill(); x.lineWidth = 1.5 * u; x.strokeStyle = 'rgba(0,0,0,.55)'; x.stroke(); };
    if (a) {
      const ink = (bad) => (bad ? FV_INK.issue : FV_INK.ref), tall = a.height * a.ppi, wide = (bad) => (bad ? 4.5 : 2.6);
      if (a.view === 'face') [-1, 1].forEach((d) => line(ink(out.hips), wide(out.hips), [a.hips[0] + d * a.wide, a.hips[1] - 0.1 * tall], [a.hips[0] + d * a.wide, a.feet[1]], true));
      else {
        line(ink(out.hips), wide(out.hips), [a.seat, a.hips[1] - 0.12 * tall], [a.seat, a.feet[1]], true);
        line(ink(out.back), wide(out.back), a.hips, [a.head[0] + (a.head[0] - a.hips[0]) * 0.2, a.head[1] + (a.head[1] - a.hips[1]) * 0.2], true);
      }
      stroke(ink(out.head), wide(out.head), () => x.arc(X(a.head[0]), Y(a.head[1]), a.r * 1.1 * k, 0, 7));
    }
    if (p) {
      TRACK.BONES.forEach(([i, j]) => { const s = Math.min(p[i][2], p[j][2]); if (s < 0.3) return; x.globalAlpha = s < 0.6 ? 0.45 : 1; line(FV_INK.fix, 3.6, p[i], p[j]); });
      x.globalAlpha = 1;
      [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].forEach((i) => { if (p[i][2] >= 0.6) dot(p[i], 3.2, '#fff'); });
      dot(TRACK.mid(p, [7, 8]), 5, out.head ? FV_INK.issue : FV_INK.fix);
      dot(TRACK.mid(p, [23, 24]), 5, out.hips ? FV_INK.issue : FV_INK.fix);
    }
    if (a && a.view === 'face' && a.to && !o.bare) {
      // which way the target is: under his feet, or over them when there's no room
      const d = o.flip ? -a.to : a.to, s = 17 * u, y = Math.min(x.canvas.height - 1.1 * s, Y(a.feet[1]) + 2.6 * s), cx = X(a.hips[0]) + d * 0.2 * a.height * a.ppi * k;
      x.font = `700 ${s}px Inter, system-ui, sans-serif`;
      x.textBaseline = 'middle'; x.textAlign = 'center';
      const w = x.measureText('Target').width, L = 2.2 * s, all = w + 0.6 * s + L, x0 = Math.max(0.6 * s, Math.min(x.canvas.width - all - 0.6 * s, cx - all / 2)), tx = d > 0 ? x0 + w / 2 : x0 + L + 0.6 * s + w / 2, a0 = d > 0 ? x0 + w + 0.6 * s : x0 + L, a1 = a0 + d * L;
      x.fillStyle = 'rgba(16,24,40,.72)'; x.beginPath(); if (x.roundRect) x.roundRect(x0 - 0.6 * s, y - 0.85 * s, all + 1.2 * s, 1.7 * s, 0.85 * s); else x.rect(x0 - 0.6 * s, y - 0.85 * s, all + 1.2 * s, 1.7 * s); x.fill();
      x.fillStyle = '#fff'; x.fillText('Target', tx, y);
      x.setLineDash([]); x.strokeStyle = '#fff'; x.lineWidth = 2.6 * u; x.beginPath(); x.moveTo(a0, y); x.lineTo(a1, y); x.moveTo(a1 - d * 0.45 * s, y - 0.4 * s); x.lineTo(a1, y); x.lineTo(a1 - d * 0.45 * s, y + 0.4 * s); x.stroke();
    }
    x.restore();
  }

  // ----- A swing on the screen: its replay, round and round -----
  function ltShow(s) {
    const c = $('#ltShow');
    ltHalt();
    lt.show = s;
    lt.shownAt = lt.ring.length ? lt.ring[lt.ring.length - 1].t : performance.now() / 1000;
    c.hidden = !(s && s.clip);
    ltTag(s && !s.clip ? 'Only your last ' + LT_CLIPS + ' swings keep their pictures' : '');
    ltPaint();
    if (!s || !s.clip) return;
    const reel = TRACK.reel(s.sw);
    c.setAttribute('aria-label', `Your swing ${s.n}, slowly, with lines on your body`);
    lt.rep = { s, reel, on: !REDUCED, u: REDUCED ? reel.to(s.sw.hit) : 0, was: 0, i: -1, got: new Map(), raf: 0 };
    ltRoom();
    lt.rep.raf = requestAnimationFrame(ltTick);
  }
  // As much of the picture as there's room for.
  function ltRoom() {
    const c = $('#ltShow'), st = $('#ltStage'), q = lt.rep, b = q.box = ltBox(q.s, st.clientWidth / Math.max(1, st.clientHeight)), k = Math.min(st.clientWidth / b.w, st.clientHeight / b.h) * (lt.d || 1);
    if (!(k > 0)) return;
    c.width = Math.round(b.w * k); c.height = Math.round(b.h * k);
    q.i = -1;
    ltPic();
  }
  function ltHalt() {
    const q = lt.rep;
    if (!q) return;
    lt.rep = null;
    cancelAnimationFrame(q.raf);
    q.got.forEach((g) => { if (g.pic && g.pic.close) g.pic.close(); g.gone = true; });
  }
  function ltTick(now) {
    const q = lt && lt.rep;
    if (!q) return;
    q.raf = requestAnimationFrame(ltTick);
    if (q.on && !lt.sheet) q.u = (q.u + Math.min(100, now - (q.was || now)) / 1000) % q.reel.len;
    q.was = now;
    ltPic();
  }
  // The picture for where the replay is, once it's been unpacked; the next few are got ready.
  function ltPic() {
    const q = lt.rep, l = q.s.clip, t = q.reel.at(q.u);
    let i = 0;
    while (i < l.length - 1 && l[i + 1].t + l[i].t <= 2 * t) i++;
    if (q.i >= 0) ltTag(`Swing ${q.s.n}: ${TRACK.moment(q.s.sw, t)}`);
    q.got.forEach((g, j) => { if (j < i - 1 || j > i + 8) { if (g.pic && g.pic.close) g.pic.close(); g.gone = true; q.got.delete(j); } });
    for (let j = i; j < Math.min(l.length, i + (q.on ? 6 : 2)); j++) if (!q.got.has(j)) {
      const g = {};
      q.got.set(j, g);
      createImageBitmap(l[j].blob).then((pic) => { if (g.gone) { if (pic.close) pic.close(); return; } g.pic = pic; if (lt && lt.rep === q && !q.on) { q.i = -1; ltPic(); } }, () => {});
    }
    const g = q.got.get(i);
    if (!g || !g.pic || i === q.i) return;
    q.i = i;
    const c = $('#ltShow'), s = q.s;
    ltDraw(c.getContext('2d'), c.width, Object.assign(ltOn(s, l[i].t), { pic: g.pic, box: q.box, u: lt.d || 1 }));
    ltTag(`Swing ${s.n}: ${TRACK.moment(s.sw, t)}`);
  }
  // His points at a moment of a swing, and which lines he was outside then (up to the strike: after it, his
  // head and hips are free to go).
  function ltOn(s, t) {
    const p = TRACK.between(s.frames, t), a = s.m.address;
    return { w: s.w, p, a, out: a && t <= s.sw.hit + 0.04 ? TRACK.live({ p }, a) : null };
  }
  // A tap stops it and starts it; a finger across it steps through it.
  function ltTouch() {
    const c = $('#ltShow');
    let from = null;
    c.addEventListener('pointerdown', (e) => { const q = lt && lt.rep; if (!q || (e.pointerType === 'mouse' && e.button)) return; try { c.setPointerCapture(e.pointerId); } catch (err) { /* not every browser */ } from = { x: e.clientX, u: q.u, far: false }; });
    c.addEventListener('pointermove', (e) => {
      const q = lt && lt.rep;
      if (!q || !from) return;
      const dx = e.clientX - from.x;
      if (!from.far && Math.abs(dx) < 6) return;
      from.far = true;
      q.on = false;
      q.u = Math.max(0, Math.min(q.reel.len - 0.01, from.u + dx / Math.max(200, c.clientWidth) * q.reel.len * 0.8));
      ltPic();
    });
    c.addEventListener('pointerup', () => { const q = lt && lt.rep; if (q && from && !from.far) q.on = !q.on; from = null; });
    c.addEventListener('pointercancel', () => { from = null; });
  }

  // ----- Under the picture: big enough to read from where he stands -----
  function ltTone(s) { return s.fixes.length ? 'fix' : 'good'; }
  function ltVerdict(s) {
    if (s.fixes.length) return s.fixes[0].title;
    return !s.checks.length ? 'Tempo only' : s.checks.some((c) => c.tone === 'ok') ? 'Nothing to fix' : 'All good';
  }
  function ltTempo(s) { return s.m.slow ? 'a slow one' : TRACK.ratio(s.m); }
  const LT_ICO = { good: 'check', ok: 'check', fix: 'alert' };
  // Every swing so far, the newest first, after the way back to the camera.
  function ltStrip() {
    if (!lt.swings.length) return '';
    return `<div class="lt-strip" role="group" aria-label="Your swings"><button type="button" class="lt-tab" data-action="lt-live" aria-pressed="${!lt.show}">Live</button>${lt.swings.slice().reverse().map((s) => `<button type="button" class="lt-tab ${ltTone(s)}" data-action="lt-swing" data-n="${s.n}" aria-pressed="${lt.show === s}" aria-label="${esc(`Swing ${s.n}: ${ltTempo(s)}, ${ltVerdict(s)}`)}">${s.n}<i aria-hidden="true"></i></button>`).join('')}</div>`;
  }
  function ltBand(k, big, small, more) { return `<div class="lt-cue ${k}"><strong>${esc(big)}</strong><span>${esc(small)}</span>${more || ''}</div>`; }
  function ltResult(s) {
    const m = s.m;
    return `<div class="lt-res"><div class="lt-num">${m.slow ? '<strong class="w">Slow swing</strong>' : `<strong>${m.tempo.ratio.toFixed(1)}</strong><span>to 1</span>`}<small>${m.slow ? 'Its tempo<br>doesn’t count' : esc(TRACK.tempoTimes(m)).replace(', ', '<br>')}</small></div>
      <p class="lt-verdict ${ltTone(s)}">${icon(LT_ICO[ltTone(s)])}<span>${esc(ltVerdict(s))}</span></p>
      ${s.checks.length ? `<ul class="lt-chks">${s.checks.map((c) => `<li class="${c.tone}">${icon(LT_ICO[c.tone])}<span>${esc(c.name)}</span><strong>${esc(cap(c.short))}</strong></li>`).join('')}</ul>` : '<p class="lt-why">Turn the phone to look straight at your chest, or straight down your target line, and it can check your body too.</p>'}
      <div class="lt-acts"><button type="button" class="btn small" data-action="lt-more">${s.fixes.length ? 'What to do' : 'See it all'}</button>${ltStrip()}</div></div>`;
  }
  function ltPanel() {
    const again = (what) => `<button type="button" class="btn" data-action="lt-again" data-v="${what}">${lt.camBad === 'idle' ? 'Start again' : 'Try again'}</button>`, w = lt.words;
    if (lt.camBad) return ltBand('bad', LT_CAM[lt.camBad][0], LT_CAM[lt.camBad][1], again('cam'));
    if (lt.bad) return ltBand('bad', lt.bad === 'net' ? 'No signal' : 'It stopped', lt.bad === 'net' ? 'The body tracker didn’t come in. Check your signal, then try again.' : 'This phone couldn’t run the body tracker. Closing other apps and tabs can help.', again('eng'));
    if (lt.hold) return ltBand('busy', 'One second', 'Reading your swing.');
    if (lt.show) return ltResult(lt.show);
    if (!lt.eng) { const n = Math.floor(lt.got * 100); return ltBand('', 'Getting ready', n >= 100 ? 'Nearly there. Stand the phone up where it can see all of you.' : `Stand the phone up where it can see all of you. The body tracker’s ${n}% in.`, `<i class="lt-bar" aria-hidden="true" style="--at:${n}%"></i>`); }
    return (w ? ltBand(w.k, w.big, w.small) : ltBand('', 'One second', 'Looking for you.')) + ltStrip();
  }
  function ltPaint() {
    if (!lt || lt.el.classList.contains('setup')) return;
    const box = $('#ltPanel'), html = ltPanel();
    if (lt.html === html) return;
    const spot = focusSpot(document.activeElement);
    lt.html = html;
    box.classList.toggle('res', !!lt.show && !lt.hold);
    box.innerHTML = html;
    keepFocus(spot);
  }

  // ----- Sound -----
  // (made on a tap, because a phone won't let a page make any before one)
  function ltAudio() {
    if (lt.sound === 'off') return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!lt.ac) lt.ac = new AC();
      if (lt.ac.state !== 'running') lt.ac.resume().catch(() => {});
    } catch (e) { lt.ac = null; }
  }
  function ltBeep(n) {
    if (lt.sound === 'off' || !lt.ac) return;
    for (let i = 0; i < n; i++) {
      const c = lt.ac, t = c.currentTime + 0.02 + i * 0.16, o = c.createOscillator(), g = c.createGain();
      o.frequency.value = n > 1 && !i ? 660 : 880;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + 0.16);
    }
  }
  function ltVoice(words) {
    if (lt.sound !== 'voice' || !window.speechSynthesis || !words) return;
    try {
      const u = new SpeechSynthesisUtterance(words);
      u.lang = 'en-US';
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      lt.said = u; // (held, or Chrome can lose it halfway)
    } catch (e) { /* no voice here */ }
  }
  function ltSndPaint() {
    const b = $('#ltSnd'), i = LT_SOUNDS.findIndex((x) => x[0] === lt.sound);
    b.innerHTML = icon(lt.sound === 'off' ? 'mute' : 'sound') + LT_SOUNDS[i][1];
    b.setAttribute('aria-label', `Sound: ${LT_SOUNDS[i][1]}. Change it`);
  }

  // ----- Its sheets: one swing in full, and what the session came to -----
  // The drills for a fault, by name, that this player has.
  function ltDrills(names) {
    const t = TIPS[playerId], out = [];
    if (t) names.forEach((n) => t.focus.forEach((f) => f.drills.forEach((d, i) => { if (out.length < 2 && d.name === n && !out.some((x) => x.name === n)) out.push({ name: n, go: f.id, drill: f.id + ':' + i }); })));
    return out;
  }
  function ltDrillBtns(names) { return ltDrills(names).map((d) => `<button type="button" class="btn small ghost" data-action="lt-drill" data-goto="${esc(d.go)}" data-drill="${esc(d.drill)}">Drill: ${esc(fillText(d.name))} →</button>`).join(''); }
  function ltSwingSheet() {
    const s = lt.show, m = s.m, moments = [['start', 'Address'], ['top', 'Top'], ['hit', 'Impact'], ['end', 'Finish']], b = ltBox(s, 0.6), rest = s.checks.filter((c) => !s.fixes.some((f) => f.id === c.id));
    return `${fvSheetTop('Swing ' + s.n)}
      ${s.clip ? `<div class="lt-stills">${moments.map(([k, name]) => `<figure><canvas data-k="${k}" width="${Math.round(b.w * 1.2)}" height="${Math.round(b.h * 1.2)}" role="img" aria-label="You at ${name.toLowerCase()}"></canvas><figcaption>${name}</figcaption></figure>`).join('')}</div>` : ''}
      <p class="fv-big">${m.slow ? 'Slow swing' : esc(TRACK.ratio(m))}</p><p class="note">${m.slow ? esc(TRACK.tempoSay(m)) : `${esc(TRACK.tempoTimes(m))}. ${esc(TRACK.tempoTrust(m))}`}</p>${m.slow ? '' : `<p class="note">${esc(TRACK.tempoSay(m))}</p>`}
      ${s.fixes.map((f) => `<div class="lt-fix"><h3>${esc(f.title)}</h3><p>${esc(f.text)} ${esc(f.why)}</p><p><strong>${esc(f.go)}</strong></p>${ltDrillBtns(f.drills)}</div>`).join('')}
      ${rest.length ? `<h3 class="fv-chk-h">${s.fixes.length ? 'The rest of it' : 'What it saw'}</h3><ul class="lt-saw">${rest.map((c) => `<li class="${c.tone}">${icon(LT_ICO[c.tone])}<span><strong>${esc(c.name)}</strong> ${esc(c.text)}</span></li>`).join('')}</ul>` : ''}
      ${s.checks.length ? `<p class="hint">${lt.tall ? 'Its inches are usually good to about one either way.' : 'Without your height, its inches can be 15% out.'} It can’t see the club, or how far you turn.</p>` : ''}
      <div class="row-actions">${s.clip ? '<button type="button" class="btn" data-action="lt-pic">Make a picture of it</button>' : ''}<button type="button" class="btn ghost" data-action="lt-drop">Leave this one out</button></div>`;
  }
  // The four stills, once the sheet's up.
  function ltStills(s) {
    if (!s.clip) return Promise.resolve();
    return Promise.all($$('.lt-stills canvas', lt.el).map((c) => ltStill(s, s.sw[c.dataset.k]).then((o) => { ltDraw(c.getContext('2d'), c.width, Object.assign(o, { box: ltBox(s, 0.6), u: c.width / Math.max(60, c.clientWidth) * 0.62, bare: true })); }, () => {})));
  }
  function ltStill(s, t) {
    const x = s.clip.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    return createImageBitmap(x.blob).then((pic) => Object.assign(ltOn(s, x.t), { pic }));
  }
  function ltDoneSheet() {
    const s = TRACK.session(lt.swings), f = s.most && TRACK.WHY[s.most.k];
    return `${fvSheetTop('Your session')}
      <p class="fv-big">${s.tempo ? esc(s.tempo.mean.toFixed(1)) + ' to 1' : s.n + (s.n === 1 ? ' swing' : ' swings')}</p><p class="note">${s.tempo ? `${s.n === 1 ? 'One swing' : `Your average over ${s.timed === s.n ? s.n : s.timed + ' of ' + s.n} swings`}. ${s.timed > 1 ? esc(s.say) : ''}` : 'All slow ones, so there’s no tempo.'}</p>
      ${s.rows.length ? `<ul class="lt-rows">${s.rows.map((r) => `<li><span>${esc(r.name)}</span><i aria-hidden="true"><b style="width:${Math.round(100 * r.good / r.of)}%"></b></i><strong>${r.good} of ${r.of}</strong></li>`).join('')}</ul>` : ''}
      ${f ? `<div class="lt-fix"><h3>${esc(f[0])}: ${s.most.n} of ${s.most.of}</h3><p>${esc(f[1])}</p><p><strong>${esc(f[2])}</strong></p>${ltDrillBtns(f[3])}</div>` : s.rows.length ? '<p class="note">Nothing came up more than once.</p>' : ''}
      <p class="hint">These numbers stay on this phone, on Practice’s Swing page. The pictures go when you close it.</p>
      <div class="row-actions"><button type="button" class="btn" data-action="lt-done">Done</button><button type="button" class="btn ghost" data-action="fv-sheet" data-v="">Keep going</button></div>`;
  }
  function ltEnd() {
    const me = lt;
    ltHalt();
    ltCamOff();
    if (me.eng) me.eng.stop();
    if (me.ro) me.ro.disconnect();
    ltDoze();
    if (me.ac) me.ac.close().catch(() => {});
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (me.pic && me.pic.url) URL.revokeObjectURL(me.pic.url);
    ltDrop(me.ring.map((e) => e.c).concat(me.pool, me.px));
  }

  function focusCard(f, i, openFirst) {
    const call = f.callout ? C.sessionCallout(f.callout, data.sessions) : null;
    const drills = f.drills.map((d, di) => `<div class="drill" id="drill-${esc(f.id)}-${di}">
        <h4>${esc(fillText(d.name))}</h4>
        ${artHtml(d.art, f.id + ':' + di, fillText(d.name))}
        <ol>${d.steps.map((s) => `<li>${esc(fillText(s))}</li>`).join('')}</ol>
        <p class="reps"><strong>Reps:</strong> ${esc(fillText(d.reps))}</p>
        ${drillVideo(d)}
      </div>`).join('');
    const open = ui.openTip ? f.id === ui.openTip : !!openFirst && i === 0;
    return `<details class="card focus" data-focus="${esc(f.id)}"${open ? ' open' : ''}>
      <summary><span class="fnum" aria-hidden="true">${i + 1}</span><h3 class="focus-h">${esc(fillText(f.title))}</h3></summary>
      <div class="focus-body">
        <p class="why"><strong>Why it matters:</strong> ${esc(fillText(f.why))}</p>
        ${call ? `<div class="callout"><p class="ctitle">${esc(call.title)}</p><p>${esc(call.text)}</p></div>` : ''}
        ${drills}
      </div>
    </details>`;
  }

  // ----- Game: play a real course with your own shots -----
  // Three ways to hit a shot. The real swing (the swing pad): he drags back and swipes up
  // through the ball, and GolfGame reads it like a launch monitor (backswing, tempo, path,
  // strike) and flies the ball by the ball-flight laws from his own clubs' face, path,
  // distances and scatter (GolfGame.swingShot). The swing meter: three taps, and the
  // timing picks one of his real range shots (GolfGame.pickShot). From the range, he
  // types in the shot he just hit. Where the phone can draw the course in 3D (js/scene.js) the
  // canvas shows it from behind the ball, facing his aim, with a little map in the corner, and
  // follows the shot as television does; otherwise it shows the hole from above for aiming, then the
  // shot from behind the ball. Each stroke is saved as it's hit, so a reload carries on where he was.
  // Rounds are saved on this phone, for each player.
  const GM = window.GolfGame, COURSES = window.GolfCourses, GC = window.GolfClub;
  const GM_HOLD = 1.1;      // seconds a finished shot stays on screen before the map comes back
  const GM_POS0 = -0.32;    // the swing meter's left end, past the line
  const GM_PUTT_END = 1.1;  // the putting meter's right end
  const GM_NUDGE = 3;       // yds the aim moves for each ◀ ▶ tap
  // How far to aim a club that has no shots yet (only from the range), yds.
  const GM_GUESS = { Driver: 200, '3w': 180, '5w': 170, '7w': 160, '3hy': 170, '4hy': 160, '5hy': 150, '6hy': 140, '3i': 165, '4i': 155, '5i': 145, '6i': 135, '7i': 125, '8i': 115, '9i': 105, PW: 95, GW: 85, SW: 72, LW: 58 };
  const GM_CLUB_RE = /^(Driver|[2-9]w|[2-7]hy|[2-9]i|PW|GW|SW|LW)$/;
  const GM_HOLES = { all: '18 holes', front: 'Front 9', back: 'Back 9' };
  const GM_MODES = [['swing', 'Real swing'], ['meter', 'Swing meter'], ['live', 'From the range']];
  const GM_MODE_OK = { swing: 1, meter: 1, live: 1 };
  // The course maps are OpenStreetMap's (ODbL), which asks for this wherever they're shown.
  const GM_MAP_CREDIT = '<p class="gm-src">Course map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · Elevation: <a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noopener">USGS 3DEP</a></p>';
  const GM_FROM = { rough: 'from the rough', bunker: 'from the sand', trees: 'punched out from under the trees' };
  const GM_WHERE = { fairway: 'In the fairway', rough: 'In the rough', bunker: 'In a bunker', trees: 'Under the trees', green: 'On the green', fringe: 'On the fringe', tee: 'On the tee' };
  let gm = null;
  // The clubs he plays: his range shots, or (with a yardage chart) the chart's numbers for each
  // club on it until a range session from the chart's date on has that club.
  // his clubs as the game plays them: each from his recent shots (about his last 250), or all of
  // them for a club he hasn't hit lately
  function gmPools() { return GM.playPools(data.sessions, data.equipment, data.yardageChart, (list) => C.recentSessions(list)); }
  function gmClamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function gmState() { const st = loadJSON(key('game')); return st && typeof st === 'object' ? st : {}; }
  function gmStore(st) { if (!saveJSON(st && st.tg ? TG_KEY : key('game'), st)) toast('Couldn’t save the round on this phone'); }
  function gmCourse(id) { return COURSES ? COURSES.get(id) || COURSES.list[0] : null; }
  // The settings for the next round. The real swing is the way to play now: settings
  // saved before it existed (v < 2) move from the swing meter to it.
  function gmSettings(st, pools) {
    const set = Object.assign({ course: COURSES.list[0].id, tee: 'white', holes: 'all', one: 1, mode: Object.keys(pools).length ? 'swing' : 'live', easy: false, hand: 'R' }, st.last && typeof st.last === 'object' ? st.last : {});
    if (!GM_MODE_OK[set.mode] || (set.mode === 'meter' && !(set.v >= 2))) set.mode = Object.keys(pools).length ? 'swing' : 'live';
    // anything a saved copy holds that this course doesn't have goes back to the default
    if (!COURSES.get(set.course)) set.course = COURSES.list[0].id;
    const course = gmCourse(set.course);
    if (course && !course.tees.some((t) => t.id === set.tee)) set.tee = course.tees.some((t) => t.id === 'white') ? 'white' : course.tees[0].id;
    if (!GM_HOLES[set.holes] && set.holes !== 'one') set.holes = 'all';
    if (course && !course.holes.some((h) => h.n === +set.one)) set.one = 1;
    set.easy = set.easy === true;
    set.hand = set.hand === 'L' ? 'L' : 'R';
    set.v = 2;
    return set;
  }
  function gmHand() { if (gm && gm.who) return gm.who.hand; const st = gm ? gm.st : gmState(); return st.last && st.last.hand === 'L' ? 'L' : 'R'; }
  // Whose shots these are: in a game together, the player whose turn it is (his clubs, his bag,
  // his sessions); otherwise the player whose page this is.
  function gmD() { return gm && gm.who ? gm.who.data : data; }
  function gmTeeName(course, id) { const t = course.tees.find((x) => x.id === id); return t ? t.name : cap(id); }
  function gmHolesOf(set, course) {
    const all = course.holes.map((h) => h.n);
    return set.holes === 'front' ? all.filter((n) => n <= 9) : set.holes === 'back' ? all.filter((n) => n >= 10) : set.holes === 'one' ? [+set.one] : all;
  }
  // The saved round, if it's one this page can carry on with: a known course and tees, and
  // holes with their shots. Anything else is set aside rather than breaking the tab.
  function gmRound(st) {
    const r = st.round, course = r && typeof r === 'object' && COURSES ? COURSES.get(r.course) : null;
    if (!course || r.v !== 1 || !Array.isArray(r.cards) || !r.cards.length || !course.tees.some((t) => t.id === r.tee)) return null;
    const holes = new Set(course.holes.map((h) => h.n)), num = (v) => typeof v === 'number' && isFinite(v);
    const okCard = (c) => !!c && typeof c === 'object' && holes.has(c.n) && num(c.par) && num(c.strokes) && Array.isArray(c.shots) && c.shots.every((x) => x && typeof x === 'object');
    if (!r.cards.every(okCard)) return null;
    if (!(Number.isInteger(r.idx) && r.idx >= 0 && r.idx < r.cards.length)) r.idx = Math.max(0, r.cards.findIndex((c) => !c.done));
    if (r.ball && !(typeof r.ball === 'object' && num(r.ball.x) && num(r.ball.z))) delete r.ball;
    return r;
  }
  function gmFtText(ft) { const r = Math.round(ft); return r <= 1 ? 'a foot' : r + ' ft'; }
  function gmYds(d) { const r = Math.round(d); return r === 1 ? '1 yd' : r + ' yds'; }

  // A saved round this page can't draw (from an older version, or a corrupt copy) is set aside
  // and a new one can start, rather than leaving the tab blank.
  function renderGame() {
    try { renderGameNow(); } catch (e) {
      const st = gmState(), t = tgState();
      if (tgShowing && t.match) {
        gmStop();
        t.match = null; tgStore(t);
        toast('The game together couldn’t be read, so it was set aside');
        try { renderGameNow(); return; } catch (e2) { /* fall through */ }
      } else if (st.round) {
        gmStop();
        delete st.round; gmStore(st);
        toast('The saved round couldn’t be read, so it was set aside');
        try { renderGameNow(); return; } catch (e2) { /* fall through */ }
      }
      $('#view-game').innerHTML = '<div class="card"><p class="empty">The game didn’t load. Reload the page to try again.</p></div>';
    }
  }
  function renderGameNow() {
    const el = $('#view-game');
    if (!GM || !COURSES || !FL) { el.innerHTML = '<div class="card"><p class="empty">The game didn’t load. Reload the page to try again.</p></div>'; return; }
    const st = gmState(), pools = gmPools(), round = gmRound(st), t = tgState(), m = tgMatch(t);
    // A game together shows when it was picked, or when it's under way and a round alone isn't.
    // With both under way and neither picked (after a reload or a change of player), the setup
    // shows both, each with its Carry on.
    const going = !!round && round.cards.some((c) => !c.done), together = !!m && !m.over;
    if (ui.game.tg == null && going && together) ui.game.setup = true;
    tgShowing = !!m && !ui.game.setup && (ui.game.tg === true || (ui.game.tg == null && together));
    if (tgShowing) { renderTogether(el, t, m); return; }
    if (!round || ui.game.setup) { el.innerHTML = gmSetupHtml(st, pools, round); gpMount(); tgFetchAll(); return; }
    if (round.cards.every((c) => c.done)) { el.innerHTML = gmOverHtml(round); return; }
    if (!COURSES.loaded(round.course) || s3Waiting(round.course)) { gmLoadCourse(el, round.course); return; }
    el.innerHTML = gmPlayHtml(round);
    gmMount(st, round, pools);
  }

  // A course's map and heights are fetched when a round on it starts (GolfCourses.load), if
  // they weren't fetched ahead of time (gmPrefetch). While they come in the card says so,
  // with a way back to the setup; if they don't, it says why and offers to try again. Each
  // load acts only on the card that asked for it: the same player, still waiting for that
  // course, with no game on the screen. again: the action that tries again (a game together's
  // is tg-continue, so it stays in the game).
  let gmLoadTok = 0, gmScrollOnLoad = false;
  function gmLoadCourse(el, id, again) {
    const c = gmCourse(id), tok = ++gmLoadTok, who = playerId, back = '<button class="btn ghost" data-action="gm-new">Back</button>';
    const mine = () => tok === gmLoadTok && who === playerId && ui.tab === 'game' && !gm && !ui.game.setup;
    el.innerHTML = `<div class="card"><p class="note">Loading ${esc(c.name)}…</p><div class="row-actions">${back}</div></div>`;
    COURSES.load(id).then((course) => {
      const n = $('.note', el);
      if (mine() && n && s3Waiting(id)) n.textContent = `Getting ${c.name} ready…`;
      return s3Prepare(course);
    }).then(() => {
      if (!mine()) return;
      renderGame();
      if (gmScrollOnLoad && gm) gmScrollTop();
      gmScrollOnLoad = false;
    }, (e) => {
      if (!mine()) return;
      el.innerHTML = `<div class="card"><p class="empty">${esc(e.message)}. Check the connection, then try again.</p>
        <div class="row-actions"><button class="btn" data-action="${again || 'gm-continue'}">Try again</button>${back}</div></div>`;
    });
  }
  // Soon after the page is up (and on switching player), the course of the round in progress
  // and the one picked last are fetched quietly, so either plays with no signal later.
  function gmPrefetch() {
    if (!COURSES) return;
    const st = gmState(), last = st.last && COURSES.get(st.last.course) ? st.last.course : COURSES.list[0].id;
    const tm = tgState().match;
    [st.round && st.round.course, tm && tm.course, last].forEach((id) => { if (id && COURSES.get(id)) { COURSES.prefetch(id); if (s3On()) COURSES.sky(id); } });
  }

  // ----- The course in 3D -----
  // js/scene.js draws any view of a hole as it looks from there: the real ground, mown grass, sand and
  // water, the trees and their shadows, and the hills beyond. A course's world is put together once a
  // visit (s3Prepare, nearly all of it in a worker); then one renderer draws each picture, which a stage
  // copies onto its own canvas before drawing the ball, the aim and the words over it. A phone that
  // can't draw WebGL 2 on a graphics card keeps the flat drawing (js/flight.js), and one too slow to
  // move the pictures smoothly (SC.pacer) gets still ones (s3.still).
  const SC = window.GolfScene;
  const s3 = { off: !SC, still: false, worlds: new Map(), making: new Map(), pace: null, mark: null };
  // This phone's graphics (LS.graphics): nothing for 3D, 'simple' for the flat drawing (his own choice,
  // before a round), or 'closed' when 3D shut the page here, as a phone short of memory does before opening
  // it again by itself. It's found out from a mark, 'trying', that's down while 3D starts up and while its
  // first shot is in the air: one still there when the page opens was never taken up.
  const GFX_KEY = LS + '.graphics';
  if (loadJSON(GFX_KEY) === 'trying') saveJSON(GFX_KEY, 'closed');
  function s3Simple() { const g = loadJSON(GFX_KEY); return g === 'simple' || g === 'closed' ? g : ''; }
  function s3Mark(what) {
    if (what === s3.mark) return;
    s3.mark = what;
    try { if (what) saveJSON(GFX_KEY, 'trying'); else if (loadJSON(GFX_KEY) === 'trying') localStorage.removeItem(GFX_KEY); } catch (e) { /* no storage: no mark */ }
  }
  window.addEventListener('pagehide', () => s3Mark(null));   // (he's leaving: not a page that shut itself)
  document.addEventListener('visibilitychange', () => { if (document.hidden) s3Mark(null); });
  function s3Can() { return !s3.off && SC.supported(); }
  function s3On() { return s3Can() && !s3Simple(); }
  function s3Waiting(id) { return s3On() && !s3.worlds.has(id); }
  function s3Prepare(course) {
    if (!s3Waiting(course.id)) return Promise.resolve(s3On());
    if (!s3.making.has(course.id)) {
      s3Mark('start');
      s3.making.set(course.id, COURSES.sky(course.id).then((c) => SC.skyLand(c.sky)).catch(() => null)   // (the hills are only for looks)
        .then(() => Promise.all([SC.make(course, GM.groundOf(course), GM.madeBoxes(course)), SC.ready()]))
        .then(([W, S]) => {
          if (s3.worlds.size > 1) s3.worlds.delete(s3.worlds.keys().next().value);
          s3.worlds.set(course.id, W);
          S.world(W);
          return true;
        }).catch((e) => { s3.off = true; s3Mark(null); console.warn('The course stays flat: ' + e.message); return false; })
        .then((ok) => { s3.making.delete(course.id); return ok; }));
    }
    return s3.making.get(course.id);
  }
  function s3Pace() { return s3.pace || (s3.pace = SC.pacer(Math.min(2, window.devicePixelRatio || 1))); }
  // A hole in its course's world: what SC.draw needs for it, and the ground's height at a spot.
  function s3Hole(H, course) {
    const W = s3On() ? s3.worlds.get(course.id) : null;
    return W ? { W, hv: SC.holeOf(H, course, W.maps), yAt: W.maps.yAt } : null;
  }
  // One view of a hole (g: s3Hole's), on the renderer's canvas to copy from at once; null when it can't be
  // drawn. A phone may take the graphics card away from a page left in the background, so it tries again once.
  function s3Draw(g, cam, o) {
    for (let go = 0; go < 2 && !s3.off; go++) {
      const S = SC.renderer();
      if (!S) break;
      try {
        S.world(g.W);
        S.draw(Object.assign({ cam, k: 1 }, g.hv, o));
        if (!S.gl.isContextLost()) { if (s3.mark === 'start') s3Mark(null); return S.cv; }
      } catch (e) { if (!S.gl.isContextLost()) { console.warn('The course goes flat: ' + e.message); break; } }
      S.lost = true;
    }
    s3.off = true;
    s3Mark(null);
    return null;
  }
  // GolfFlight's cameras stand over level ground at 0: one put over the real ground at a spot y yds up.
  function s3Lift(cam, g, y) { return g ? FL.camera(cam.x, Math.max(cam.y + y, g.yAt(cam.x, cam.z) + 1.5), cam.z, cam.pitch, cam.vfov, cam.w, cam.h, cam.yaw) : cam; }

  // ----- Before a round: the course, tees, holes and how shots are played -----
  function gmChip(k, v, label, cur) {
    return `<button type="button" class="chip" data-action="gm-set" data-k="${k}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${label}</button>`;
  }
  function gmSetupHtml(st, pools, round) {
    const set = gmSettings(st, pools), course = gmCourse(set.course), clubs = GM.clubList(pools).map((p) => p.club);
    // Clubs that play the yardage chart (all of them, for M2 until his next range session).
    const charted = clubs.filter((c) => pools[c].chart), allChart = clubs.length > 0 && charted.length === clubs.length;
    const plays = allChart ? 'Each club plays its yardage chart numbers' : charted.length ? 'Each club plays your real shots, or your yardage chart’s numbers' : 'Each club plays your real shots';
    const live = set.mode === 'live' || !clubs.length, mode = live ? 'live' : set.mode, lefty = set.hand === 'L';
    const t = round ? GM.totals(round) : null, next = round ? round.cards.find((c) => !c.done) : null;
    const tgs = tgState(), tm = tgMatch(tgs), tgGoing = tm && !tm.over ? tgGoingHtml(tm) : '';
    const going = round && next ? `<div class="card">
        <div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">Round in progress</h3></div>
        <p class="note">${esc(gmCourse(round.course).name)}, ${esc(gmTeeName(gmCourse(round.course), round.tee))} tees: hole ${next.n} is next${t.played ? `, ${GM.toParText(t.toPar)} after ${plural(t.played, 'hole')}` : ''}.</p>
        <div class="row-actions"><button class="btn" data-action="gm-continue">Carry on</button></div></div>` : '';
    return `${going}${tgGoing}
      <h2>${(round && next) || tgGoing ? 'Or start a new round' : 'Play a round'}</h2>
      <div class="card gm-setup">
        <div class="gm-hero"><div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">${esc(course.name)}</h3></div>
        ${COURSES.list.length > 1 ? `<div class="chips gm-courses" role="group" aria-label="Course">${COURSES.list.map((c) => gmChip('course', c.id, esc(c.name), set.course)).join('')}</div>` : ''}
        <p class="note">${esc(course.place)} · par ${COURSES.par(course)}. ${esc(course.blurb)}</p></div>
        <ul class="gm-how">
          ${allChart ? '' : `<li>Every shot flies like your real range shots with that club${C.recentSessions(data.sessions).length < data.sessions.filter((s) => shotCount(s)).length ? `, from about your last ${C.RECENT_SHOTS}` : ''}: its distance, its height and your usual shape.${C.recentSessions(data.sessions).length < data.sessions.filter((s) => shotCount(s)).length ? ` A club with fewer than ${GM.RECENT_SOLID} solid shots among them plays all its shots.` : ''} The number on each club is how far it usually goes, so a pure strike flies past it.</li>`}
          ${charted.length ? `<li>${allChart ? 'Every club plays its numbers from your yardage chart' : `Clubs on your yardage chart (${esc(charted.join(', '))}) play its numbers`} until a range session from ${esc(C.fmtDate(data.yardageChart.date, { short: true }))} on has them. Your swing still sends them left or right, and a badly timed one is a mis-hit.</li>` : ''}
          <li><strong>Real swing:</strong> put your thumb on the ball, drag down for the backswing, then swipe up through the ball. A gold ring rises at the pace of a perfect tempo: 3 : 1, back to down.</li>
          <li>Quick from the top shuts the face, so it starts ${lefty ? 'right' : 'left'}; slow leaves it open, so it starts ${lefty ? 'left' : 'right'}. Swipe up and to the ${lefty ? 'left' : 'right'} for a draw, up and to the ${lefty ? 'right' : 'left'} for a fade.</li>
          <li>${s3On() ? 'You stand behind the ball. Drag the view sideways to turn, tap where you want to aim, or open the little map to pick a spot' : 'Tap the map to aim'}. The oval shows where most of your shots with that club finish.</li>
          <li>At the range? Choose <strong>From the range</strong> and type in each shot from the screen to play the hole live. ${lvCan() ? 'On a Mac with the iPad mirrored to it, the page can read each shot off the Rapsodo screen by itself.' : ''}</li>
        </ul>
        <div class="field"><span class="label" id="gmTeeL">Tees</span><div class="chips" role="group" aria-labelledby="gmTeeL">${course.tees.map((x) => gmChip('tee', x.id, `${esc(x.name)} · ${x.yds.toLocaleString('en-US')} yds`, set.tee)).join('')}</div></div>
        <div class="field"><span class="label" id="gmHolesL">Holes</span><div class="chips" role="group" aria-labelledby="gmHolesL">${[['all', 'All 18'], ['front', 'Front 9'], ['back', 'Back 9'], ['one', 'One hole']].map(([v, l]) => gmChip('holes', v, l, set.holes)).join('')}</div>
          ${set.holes === 'one' ? `<div class="chips gm-holes" role="group" aria-label="Which hole">${course.holes.map((h) => gmChip('one', h.n, String(h.n), set.one)).join('')}</div>
          <p class="hint">Hole ${+set.one}: par ${course.holes[+set.one - 1].par}, ${course.holes[+set.one - 1].yds[set.tee] || '–'} yds. ${esc(course.holes[+set.one - 1].note)}</p>` : ''}</div>
        <div class="field"><span class="label" id="gmModeL">Shots</span><div class="chips" role="group" aria-labelledby="gmModeL">${GM_MODES.filter(([v]) => clubs.length || v === 'live').map(([v, l]) => gmChip('mode', v, l, mode)).join('')}</div>
          <p class="hint">${live ? 'After each shot at the range, type in its carry and offline from the screen, and it plays on the hole. You can switch during a round.'
            : mode === 'meter' ? `Three taps: start the swing, set the power, then tap on the yellow line. Early pulls it ${lefty ? 'right' : 'left'}, late pushes it ${lefty ? 'left' : 'right'}. ${plays}: ${esc(clubs.join(', '))}.`
            : `A swing like a real one: your tempo sets the clubface and the way you swipe sets the path, so you see what starts a ball left or right and what curves it. ${plays}${charted.length ? '' : ', with your usual shape'}: ${esc(clubs.join(', '))}.`}</p></div>
        ${live ? '' : `<label class="gm-check"><input type="checkbox" data-change="gm-easy"${set.easy ? ' checked' : ''}> Easy: more room for error</label>
        <label class="gm-check"><input type="checkbox" data-change="gm-hand"${lefty ? ' checked' : ''}> I play left-handed</label>`}
        ${s3Can() ? `<label class="gm-check"><input type="checkbox" data-change="gm-simple"${s3Simple() ? ' checked' : ''}> Simple graphics: for a phone that’s slow or gets hot</label>
        ${s3Simple() === 'closed' ? '<p class="hint">The 3D course was too much for this phone last time and closed the page, so the holes are drawn simply here. Untick the box to try 3D again.</p>' : ''}` : ''}
        <div class="row-actions"><button class="btn block primary" data-action="gm-start">${icon('flag')}<span>Tee off</span></button></div>
        <p class="gm-src">Pars and yardages come from the course scorecard, and the holes from OpenStreetMap’s map of the course: its fairways, greens, tee boxes and bunkers, ${esc(course.water)} and the boundary. The trees are placed between the holes. The most a hole can cost is double par.</p>
        ${GM_MAP_CREDIT}
      </div>
      <div id="tgBox">${tgSetupHtml(tgs, set, course)}</div>
      <div id="gpBox">${gpHtml(set, course, pools)}</div>
      ${gmHistoryHtml(st, course, round)}`;
  }
  function gmHistoryHtml(st, course, round) {
    const hist = (st.history || []).filter((r) => r && C.isNum(r.strokes));
    const erase = round || hist.length ? `<div class="row-actions"><button class="btn ghost small" data-action="gm-erase">Erase all rounds</button></div>` : '';
    if (!hist.length) return erase ? `<div class="card">${erase}</div>` : '';
    // The best 18 at this course from each set of tees, longest tees first.
    const best = {};
    hist.forEach((r) => { const k = r.tee || ''; if (r.holes === 18 && r.course === course.id && (!best[k] || r.strokes < best[k].strokes)) best[k] = r; });
    const bestTees = course.tees.map((x) => x.id).filter((id) => best[id]).concat(Object.keys(best).filter((id) => !course.tees.some((x) => x.id === id)));
    const known = (r) => COURSES.get(r.course);
    const MODE_WORDS = { swing: 'real swing', meter: 'swing meter', live: 'from the range' };
    const modesText = (r) => { const m = Array.isArray(r.modes) && r.modes.length ? r.modes : [r.mode]; return m.length === 1 && m[0] === 'swing' ? '' : ' · ' + m.map((x) => MODE_WORDS[x] || x).join(' and '); };
    const withText = (r) => { const w = Array.isArray(r.with) ? r.with.filter((x) => typeof x === 'string' && x) : []; return w.length ? ' · with ' + andList(w) : ''; };
    return `<h2>Your rounds</h2><div class="card"><ul class="plain gm-rounds">${hist.slice(0, 8).map((r) => `<li><span>${esc(C.fmtDate(r.date, { short: true }))} · ${esc(known(r) ? known(r).name : 'Another course')} · ${esc(r.label || plural(r.holes, 'hole'))} · ${esc(known(r) ? gmTeeName(known(r), r.tee) : cap(String(r.tee || '')))}${esc(modesText(r))}${esc(withText(r))}</span>
      <span class="sc">${r.strokes} (${GM.toParText(r.toPar)})</span></li>`).join('')}</ul>
      ${bestTees.length ? `<p class="hint">Best 18 holes at ${esc(course.name)}: ${bestTees.map((id) => { const b = best[id]; return `${id ? esc(gmTeeName(course, id)) + ' tees ' : ''}${b.strokes} (${GM.toParText(b.toPar)}) on ${esc(C.fmtDate(b.date, { short: true }))}`; }).join('; ')}.</p>` : ''}${erase}</div>`;
  }
  // ----- The hole planner: his real shots with a club, laid on a hole from its tee -----
  // A hole of the course and tees chosen above, a club, and every shot the game plays with it
  // (GolfGame.planShots: his solid shots and his mis-hits from his recent sessions), each played
  // down the line he aims exactly as the game plays a full swing off the tee (GolfGame.playShot):
  // flown its own carry and left-right, then rolled out over the real ground. The counts say
  // where they finish. The aim starts down
  // the middle (the hole's line of play) and is his to move, with a tap on the map or the
  // buttons; the page never suggests one. ui.plan: { open, hole, club, off }. gp: the hole and
  // its map, drawn once: the camera is the hole's, from the tee out past his longest shot with
  // any club, so the map stays still while he tries clubs and aims; and the plans so far.
  let gp = null;
  const GP_LIES = ['green', 'fringe', 'fairway', 'rough', 'bunker', 'trees', 'water', 'ob'];
  const GP_IN = { green: 'on the green', fringe: 'on the fringe', fairway: 'in the fairway', rough: 'in the rough', bunker: 'in a bunker', trees: 'under the trees', water: 'in the water', ob: 'out of bounds' };
  const GP_MAX_OFF = 60, GP_AMBER = '#ffb020';
  function gpAir(course) { return 1 + GM.AIR_K * (course.altitudeFt || 0); }
  function gpChip(action, v, label, cur, extra) {
    return `<button type="button" class="chip" data-action="${action}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${label}${extra || ''}</button>`;
  }
  function gpHoleOf(course) { const n = +ui.plan.hole; return course.holes.some((h) => h.n === n) ? n : course.holes[0].n; }
  // The club picked, or the one he'd likely hit off this tee: on a par 3 the one whose number is
  // nearest the yardage, on a longer hole the longest that doesn't usually go past the green.
  function gpClubOf(pools, course, n, tee) {
    const list = GM.clubList(pools);
    if (!list.length) return null;
    if (ui.plan.club && pools[ui.plan.club]) return ui.plan.club;
    const def = course.holes.find((h) => h.n === n), yds = def.yds[tee] || 0, air = gpAir(course), goes = (p) => GM.planYds(p) * air;
    if (def.par === 3) return list.reduce((b, p) => (Math.abs(goes(p) - yds) < Math.abs(goes(b) - yds) ? p : b)).club;
    const fit = list.filter((p) => goes(p) <= yds + 10);
    return (fit.length ? fit[fit.length - 1] : list[0]).club;
  }
  function gpHtml(set, course, pools) {
    const list = GM.clubList(pools);
    if (!list.length) return '';
    if (!ui.plan.open) {
      return `<h2>Plan a tee shot</h2><div class="card gp">
        <p class="note">Lay your real shots with a club on any hole at ${esc(course.name)} and see where they finish: in the fairway, the rough, the sand, the water or the trees.</p>
        <div class="row-actions"><button type="button" class="btn" data-action="gp-open">${icon('target')}<span>Plan a tee shot</span></button></div></div>`;
    }
    const n = gpHoleOf(course), def = course.holes.find((h) => h.n === n), club = gpClubOf(pools, course, n, set.tee), air = gpAir(course);
    return `<h2>Plan a tee shot</h2><div class="card gp">
      <p class="note">Your shots with a club hit from the ${esc(gmTeeName(course, set.tee))} tees at ${esc(course.name)} (the course and tees above): every one the game plays, flown and rolled out over the hole just as the game plays it.</p>
      <div class="field"><span class="label" id="gpHoleL">Hole</span><div class="chips gm-holes" role="group" aria-labelledby="gpHoleL">${course.holes.map((h) => gpChip('gp-hole', h.n, String(h.n), n)).join('')}</div>
        <p class="hint">Hole ${n}: par ${def.par}, ${def.yds[set.tee] || '–'} yds. ${esc(def.note)}</p></div>
      <div class="field"><span class="label" id="gpClubL">Club</span><div class="chips gm-clubs" role="group" aria-labelledby="gpClubL">${list.slice().reverse().map((p) => gpChip('gp-club', p.club, esc(p.club), club, `<span class="cd">${Math.round(GM.planYds(p) * air)}</span>`)).join('')}</div></div>
      <p class="note gp-wait" hidden></p>
      <div class="gp-grid"><div class="gp-map">
        <div class="gm-stage gp-stage"><canvas class="gm-canvas gp-canvas" role="img" aria-label="Hole ${n} from the tee"></canvas></div>
        <div class="gp-aim">
          <button type="button" class="btn small ghost" data-action="gp-aim" data-d="-5" aria-label="Aim 5 yards farther left">◀ Left</button>
          <button type="button" class="btn small ghost" data-action="gp-aim" data-d="0" aria-label="Aim down the middle">Middle</button>
          <button type="button" class="btn small ghost" data-action="gp-aim" data-d="5" aria-label="Aim 5 yards farther right">Right ▶</button>
        </div>
        <p class="gp-aim-t" aria-live="polite"></p></div>
        <div class="gp-out"></div></div>
      ${GM_MAP_CREDIT}
    </div>`;
  }
  function gpWait(box, text, retry) {
    const w = $('.gp-wait', box);
    w.innerHTML = esc(text) + (retry ? ' <button type="button" class="btn small" data-action="gp-retry">Try again</button>' : '');
    w.hidden = false;
    $('.gp-stage', box).hidden = true;
    $('.gp-aim', box).hidden = true;
    $('.gp-out', box).innerHTML = '';
  }
  // Draws the planner once the setup page is up, fetching the course's map first if it isn't here.
  function gpMount() {
    const box = $('#gpBox .gp'), canvas = box && $('.gp-canvas', box);
    if (!canvas) return;
    const set = gmSettings(gmState(), gmPools()), course = gmCourse(set.course);
    if (!COURSES.loaded(course.id)) {
      gpWait(box, `Loading the map of ${course.name}…`);
      const who = playerId;
      COURSES.load(course.id).then(() => { if (who === playerId && ui.tab === 'game' && $('#gpBox .gp') === box) gpMount(); },
        (e) => { if (who === playerId && $('#gpBox .gp') === box) gpWait(box, `${e.message}. Check the connection, then try again.`, true); });
      return;
    }
    if (!canvas.dataset.on) { canvas.dataset.on = '1'; canvas.addEventListener('click', gpTap); }
    gpDraw(box, set, course);
    // the same map in 3D, once the course's world is together (so a round on it starts at once, too)
    if (s3Waiting(course.id)) {
      const who = playerId, mine = () => who === playerId && ui.tab === 'game' && $('#gpBox .gp') === box;
      setTimeout(() => { if (mine()) s3Prepare(course).then((ok) => { if (ok && mine()) gpMount(); }); }, 500);
    }
  }
  function gpResize() { if ($('#gpBox .gp-canvas')) gpMount(); }
  // The hole from above, out past the farthest shot he has with any club (or just past the
  // green, if that's nearer), 40 yds either side of the line of play, drawn once.
  function gpHole(k, course, n, tee, pools, w, h, dpr) {
    const H = GM.buildHole(course, n, tee), st = H.start, air = H.air || 1, s0 = GM.toHole(H, st.x, st.z).s;
    let far = 0;
    Object.keys(pools).forEach((c) => (pools[c].ranked || []).concat(pools[c].mis || []).forEach((x) => {
      if (C.isNum(x.carry_yds) && x.carry_yds > 0) far = Math.max(far, GM.totalOf(x) * air);
    }));
    const reach = Math.min(H.L + 24, s0 + far + 30), hd = GM.headingTo(st, GM.planAim(H, Math.min(far, H.L), 0));
    const pts = [st, FL.offsetPoint(st.x, st.z, hd, -12, 0)];
    H.path.forEach((q) => { if (q.s >= s0 - 8 && q.s <= reach) pts.push(FL.offsetPoint(q.x, q.z, q.h, 0, -40), FL.offsetPoint(q.x, q.z, q.h, 0, 40)); });
    const cam = FL.fitTop(pts, w, h, hd, 0.04), bg = document.createElement('canvas');
    bg.width = Math.round(w * dpr);
    bg.height = Math.round(h * dpr);
    const b = bg.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g3 = s3Hole(H, course), img = g3 && s3Draw(g3, cam, { k: dpr, flat: true });
    if (img) b.drawImage(img, 0, 0, w, h); else FL.drawHole(b, cam, H, null, {});
    return { k, H, cam, bg, w, h, dpr, green: { x: H.green.x, z: H.green.z }, plans: new Map() };
  }
  // Where about two of every three solid shots finish: an oval round their middle, 1.5 standard
  // deviations each way along the shot and across it (from the shots as they finish on the hole,
  // or, with fewer than 3, from the club's numbers, as on the game's map).
  function gpZone(H, pool, res, typ) {
    const st = H.start, hd = res.heading, air = H.air || 1, sh = Math.sin(hd), ch = Math.cos(hd);
    const pts = res.shots.filter((x) => !x.mis).map((x) => ({ a: (x.x - st.x) * sh + (x.z - st.z) * ch, s: (x.x - st.x) * ch - (x.z - st.z) * sh }));
    const mean = (v) => v.reduce((t, x) => t + x, 0) / v.length, sd = (v) => { const m = mean(v); return Math.sqrt(v.reduce((t, x) => t + (x - m) * (x - m), 0) / (v.length - 1)); };
    if (pts.length >= 3) {
      const a = pts.map((p) => p.a), sv = pts.map((p) => p.s);
      return { c: FL.offsetPoint(st.x, st.z, hd, mean(a), mean(sv)), rz: Math.max(3, 1.5 * sd(a)), rx: Math.max(3, 1.5 * sd(sv)), hd };
    }
    const sp = pool.spread;
    return { c: FL.offsetPoint(st.x, st.z, hd, typ, sp.off * air), rz: Math.max(3, 1.5 * sp.lenSd * air), rx: Math.max(3, 1.5 * sp.offSd * air), hd };
  }
  function gpPlan(club, pool) {
    const key = club + '|' + ui.plan.off;
    let p = gp.plans.get(key);
    if (!p) {
      const H = gp.H, typ = GM.planYds(pool) * (H.air || 1), aim = GM.planAim(H, typ, ui.plan.off), res = GM.planShots(H, pool, aim, null, { equip: data.equipment });
      p = { typ, aim, res, zone: gpZone(H, pool, res, typ) };
      gp.plans.set(key, p);
    }
    return p;
  }
  function gpAimText() { const o = Math.round(ui.plan.off); return o === 0 ? 'Aimed down the middle' : `Aimed ${gmYds(Math.abs(o))} ${o < 0 ? 'left' : 'right'} of the middle`; }
  function gpBad(x) { return GM.PLAN_TROUBLE.indexOf(x.lie) >= 0; }
  function gpPaint(ctx, plan) {
    const cam = gp.cam, st = gp.H.start, z = plan.zone, ring = [];
    ctx.clearRect(0, 0, gp.w, gp.h);
    ctx.drawImage(gp.bg, 0, 0, gp.w, gp.h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let i = 0; i < 48; i++) {
      const a = 2 * Math.PI * i / 48, q = FL.offsetPoint(z.c.x, z.c.z, z.hd, z.rz * Math.sin(a), z.rx * Math.cos(a)), sc = FL.project(cam, q.x, 0, q.z);
      if (sc) ring.push(sc);
    }
    if (ring.length > 2) {
      ctx.beginPath();
      ring.forEach((q, i) => { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fill();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const end = FL.offsetPoint(st.x, st.z, plan.res.heading, plan.typ, 0);
    gmPathOnMap(ctx, cam, [[st.x, st.z], [end.x, end.z]], 'rgba(0,0,0,0.3)', 4, [7, 6]);
    gmPathOnMap(ctx, cam, [[st.x, st.z], [end.x, end.z]], 'rgba(255,255,255,0.95)', 2, [7, 6]);
    // the shots, those in trouble last so they show on top
    plan.res.shots.slice().sort((a, b) => gpBad(a) - gpBad(b)).forEach((x) => {
      const q = FL.project(cam, x.x, 0, x.z);
      if (!q) return;
      const col = gpBad(x) ? GP_AMBER : '#ffffff';
      ctx.beginPath();
      ctx.arc(q.x, q.y, 4.5, 0, 2 * Math.PI);
      if (x.mis) {
        ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke();
        ctx.lineWidth = 2.2; ctx.strokeStyle = col; ctx.stroke();
      } else {
        ctx.fillStyle = col; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
      }
    });
    const g = FL.project(cam, gp.green.x, 0, gp.green.z);
    if (g && g.x > -20 && g.x < gp.w + 20 && g.y > -30 && g.y < gp.h + 30) gmFlag(ctx, cam, gp.green);
    gmDot(ctx, cam, st.x, st.z, 5.5, '#ffffff', 'rgba(0,0,0,0.6)');
    const q = FL.project(cam, end.x, 0, end.z);
    if (q) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, 2 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(q.x - 14, q.y); ctx.lineTo(q.x - 5, q.y); ctx.moveTo(q.x + 5, q.y); ctx.lineTo(q.x + 14, q.y);
      ctx.moveTo(q.x, q.y - 14); ctx.lineTo(q.x, q.y - 5); ctx.moveTo(q.x, q.y + 5); ctx.lineTo(q.x, q.y + 14); ctx.stroke();
    }
    // how far he usually hits it, beside the line halfway out, clear of where the shots finish
    const m = FL.offsetPoint(st.x, st.z, plan.res.heading, plan.typ / 2, 0), mq = FL.project(cam, m.x, 0, m.z);
    if (mq) FL.pill(ctx, cam, mq.x + 44, mq.y + 14, gmYds(plan.typ));
  }
  // The clubs to compare off this tee, aimed the same way, longest first: on a par 3 the four
  // whose numbers are nearest the yardage, on a longer hole the four longest that don't
  // usually go past the green; always with the one picked, and only clubs with real shots.
  function gpCompare(pools, def, tee, air, club) {
    const yds = def.yds[tee] || 0, goes = (p) => GM.planYds(p) * air;
    const real = GM.clubList(pools).filter((p) => !p.chart);
    let pick = def.par === 3 ? real.slice().sort((a, b) => Math.abs(goes(a) - yds) - Math.abs(goes(b) - yds)).slice(0, 4)
      : real.filter((p) => goes(p) <= yds + 10).slice(-4);
    if (pools[club] && !pools[club].chart && pick.indexOf(pools[club]) < 0) pick = pick.slice(0, 3).concat(pools[club]);
    const order = GM.clubList(pools);
    return pick.sort((a, b) => order.indexOf(b) - order.indexOf(a));
  }
  function gpOutHtml(plan, pools, club, def, tee, air) {
    const pool = pools[club], r = plan.res, name = C.clubName(club, data.clubs).toLowerCase();
    if (pool.chart) {
      return `<p class="note">Your ${esc(name)} plays your yardage chart’s ${Math.round(plan.typ)} yds until a range session from ${esc(C.fmtDate(data.yardageChart.date, { short: true }))} on has it, so there are no real shots to lay on the hole yet. The oval is that distance with an ordinary golfer’s spread; hit the club at the range and your own shots show here. Tap the map to aim anywhere.</p>`;
    }
    if (!r.n) return `<p class="note">None of your shots with the ${esc(name)} have a left-right number, so they can’t be laid on the hole.</p>`;
    const main = def.par === 3 ? 'green' : 'fairway', got = r.counts[main] || 0, pc = (v, n) => Math.round(100 * v / n) + '%';
    const head = `<p class="gp-head"><strong>${got} of ${r.n}</strong> ${GP_IN[main]}${r.trouble ? `, <strong>${r.trouble}</strong> in trouble` : ', none in trouble'}.</p>`;
    const rows = GP_LIES.filter((l) => r.counts[l]).map((l) => `<li${GM.PLAN_TROUBLE.indexOf(l) >= 0 ? ' class="bad"' : ''}><span class="k">${esc(GM.LIE_WORDS[l])}</span><span class="v">${r.counts[l]}</span><span class="pc">${pc(r.counts[l], r.n)}</span></li>`).join('');
    const skip = r.noSide ? `<p class="hint">${plural(r.noSide, 'more shot')} without a left-right number ${r.noSide === 1 ? 'isn’t' : 'aren’t'} on the map.</p>` : '';
    const cmp = gpCompare(pools, def, tee, air, club).map((p) => ({ p, x: gpPlan(p.club, p).res })).filter((o) => o.x.n >= 3);
    const table = cmp.length > 1 ? `<h4 class="gp-ct">Club by club, aimed the same way</h4>
      <table class="gp-cmp"><thead><tr><th scope="col">Club</th><th scope="col">Goes</th><th scope="col">${def.par === 3 ? 'Green' : 'Fairway'}</th><th scope="col">Trouble</th></tr></thead>
      <tbody>${cmp.map((o) => `<tr${o.p.club === club ? ' class="cur" aria-current="true"' : ''}><th scope="row"><button type="button" class="gp-pick" data-action="gp-club" data-v="${esc(o.p.club)}">${esc(o.p.club)}<span>${plural(o.x.n, 'shot')}</span></button></th>
        <td>${Math.round(GM.planYds(o.p) * air)}</td><td>${pc(o.x.counts[main] || 0, o.x.n)}</td><td>${pc(o.x.trouble, o.x.n)}</td></tr>`).join('')}</tbody></table>` : '';
    const key = `<p class="hint">Each dot is one of your shots: filled for solid contact, a ring for a mis-hit, amber in trouble (sand, trees, water or out of bounds). The oval is where about two of every three solid ones finish. The middle is the hole’s line of play; tap the map to aim anywhere.</p>`;
    return `${head}<ul class="plain gp-counts">${rows}</ul>${skip}${key}${table}`;
  }
  function gpLabel(n, def, club, plan) {
    const r = plan.res, name = C.clubName(club, data.clubs).toLowerCase();
    const where = GP_LIES.filter((l) => r.counts[l]).map((l) => `${r.counts[l]} ${GP_IN[l]}`);
    return `Hole ${n} from the tee, par ${def.par}: ${r.n ? `your ${plural(r.n, 'shot')} with the ${name}` : `where your ${name} goes`}, ${gpAimText().toLowerCase()}${where.length ? '. ' + andList(where) : ''}.`;
  }
  function gpDraw(box, set, course) {
    const canvas = $('.gp-canvas', box), ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx) { gpWait(box, 'This phone can’t draw the hole.'); return; }
    $('.gp-wait', box).hidden = true;
    $('.gp-stage', box).hidden = false;
    $('.gp-aim', box).hidden = false;
    const pools = gmPools(), n = gpHoleOf(course), def = course.holes.find((h) => h.n === n), club = gpClubOf(pools, course, n, set.tee), pool = pools[club];
    const w = Math.max(240, Math.floor(canvas.parentElement.getBoundingClientRect().width));
    const h = Math.round(Math.min(480, Math.max(280, w), Math.max(220, (window.innerHeight || 800) * 0.7)));
    const dpr = Math.min(2, window.devicePixelRatio || 1), k = [playerId, course.id, set.tee, n, w, h, dpr, s3.worlds.has(course.id) && !s3.off, Object.keys(pools).map((c) => c + ':' + (pools[c].ranked || []).length + '/' + (pools[c].mis || []).length).join()].join('|');
    if (!gp || gp.k !== k) gp = gpHole(k, course, n, set.tee, pools, w, h, dpr);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const plan = gpPlan(club, pool);
    gpPaint(ctx, plan);
    canvas.setAttribute('aria-label', gpLabel(n, def, club, plan));
    $('.gp-aim-t', box).textContent = gpAimText();
    $('.gp-out', box).innerHTML = gpOutHtml(plan, pools, club, def, set.tee, gp.H.air || 1);
  }
  // A tap on the map aims through that spot (only its direction counts); one behind the tee doesn't.
  function gpTap(e) {
    if (!gp) return;
    const box = $('#gpBox .gp'), canvas = e.currentTarget, r = canvas.getBoundingClientRect(), p = FL.unproject(gp.cam, e.clientX - r.left, e.clientY - r.top);
    if (!p || !box) return;
    const H = gp.H, st = H.start, pools = gmPools(), set = gmSettings(gmState(), pools), course = gmCourse(set.course);
    const club = gpClubOf(pools, course, gpHoleOf(course), set.tee), pool = pools[club];
    if (!pool) return;
    const typ = GM.planYds(pool) * (H.air || 1), mid = GM.planAim(H, typ, 0), hd = GM.headingTo(st, mid);
    if ((p.x - st.x) * Math.sin(hd) + (p.z - st.z) * Math.cos(hd) < 5) return;
    ui.plan.off = gmClamp(Math.round(GM.planOff(H, typ, p.x, p.z)), -GP_MAX_OFF, GP_MAX_OFF);
    gpDraw(box, set, course);
  }
  // The planner's card again (a new hole or club), keeping the page where it is.
  function gpRefresh() {
    const wrap = $('#gpBox');
    if (!wrap) return;
    const st = gmState(), pools = gmPools(), set = gmSettings(st, pools);
    wrap.innerHTML = gpHtml(set, gmCourse(set.course), pools);
    gpMount();
  }

  // A rounds reset from the data file ("rounds_reset": "YYYY-MM-DD"): the first time a phone
  // sees it, it erases this player's round in progress and past rounds from that day or
  // before (so test rounds go from every phone). Rounds played after that are kept.
  function gmApplyReset() {
    const day = bundle && /^\d{4}-\d{2}-\d{2}$/.test(String(bundle.rounds_reset || '')) ? bundle.rounds_reset : null;
    if (!day) return false;
    const st = gmState();
    if (st.resetApplied === day) return false;
    st.history = (st.history || []).filter((r) => r && r.date && r.date > day);
    if (st.round && !(st.round.started && st.round.started > day)) delete st.round;
    st.resetApplied = day;
    gmStore(st);
    if (gm) gmStop();
    return true;
  }

  // ----- During a round -----
  function gmPlayHtml(round, who, m) {
    const course = gmCourse(round.course), card = round.cards[round.idx], def = course.holes.find((h) => h.n === card.n), t = GM.totals(round);
    return `<div class="gm-top">
        <div class="gm-title"><h2>${who ? `<span class="gm-who">${esc(who.name)}</span>` : ''}Hole ${card.n} <span class="gm-par">· par ${card.par} · ${card.yds} yds</span></h2>
          <span class="gm-total">${t.played ? `${GM.toParText(t.toPar)} after ${plural(t.played, 'hole')}` : `${esc(gmTeeName(course, round.tee))} tees`}</span></div>
        <p class="gm-note">${esc(def ? def.note : '')}</p>
      </div>
      <div class="card game" id="game">
        <div class="gm-stage"><canvas class="gm-canvas" role="img" aria-label="The hole"></canvas>
          <div class="gm-cap" aria-live="polite" hidden></div>
          <button type="button" class="gm-look" data-action="gm-look" hidden><canvas class="gm-mini" width="168" height="208" aria-hidden="true"></canvas><span>Map</span></button>
          <button type="button" class="gm-skip" data-action="gm-skip" hidden>Skip ▸▸</button></div>
        <p class="gm-status" aria-live="polite"></p>
        <div class="gm-hit"></div>
        <div class="gm-msg" aria-live="polite" hidden></div>
        <div class="gm-controls"></div>
        <div class="row-actions gm-actions">
          <button type="button" class="btn small ghost" data-action="gm-card" aria-expanded="${!!ui.game.card}">Scorecard</button>
          <button type="button" class="btn small ghost" data-action="gm-pickup">Pick up</button>
          <button type="button" class="btn small ghost" data-action="${who ? 'tg-quit' : 'gm-quit'}">${who ? 'End game' : 'End round'}</button>
        </div>
        <div class="gm-scorecard"${ui.game.card ? '' : ' hidden'}>${ui.game.card ? (who && m ? tgCardHtml(m, tgSum(m)) : gmScorecardHtml(round)) : ''}</div>
        ${GM_MAP_CREDIT}
      </div>`;
  }
  function gmScorecardHtml(round) {
    const t = GM.totals(round);
    return `<div class="gm-sc">${round.cards.map((c, i) => {
      const cur = i === round.idx && !c.done;
      const n = `<span class="n">${c.n} · par ${c.par}</span>`;
      if (!c.done && !cur) return `<div class="h">${n}<span class="p">${c.yds} yds</span></div>`;
      return `<div class="h${cur ? ' cur' : ''}${c.done && c.score < c.par ? ' under' : ''}">${n}
        <span class="s">${c.done ? c.score : c.strokes || '–'}</span>
        <span class="p">${c.done ? esc(c.picked ? 'Picked up' : GM.scoreName(c.score, c.par)) : 'Playing'}</span></div>`;
    }).join('')}</div>
      <p class="gm-sc-sum"><span>${t.played} of ${plural(t.holes, 'hole')}</span><span>${plural(t.strokes, 'stroke')}</span><span>${GM.toParText(t.toPar)}</span></p>`;
  }
  function gmOverHtml(round) {
    const course = gmCourse(round.course), t = GM.totals(round);
    return `<h2>Round over</h2>
      <div class="card"><div class="gm-done"><span class="big">${t.strokes}</span>
        <span class="s">${GM.toParText(t.toPar)} · ${esc(round.label || plural(t.holes, 'hole'))} at ${esc(course.name)}, ${esc(gmTeeName(course, round.tee))} tees</span></div>
        ${gmScorecardHtml(round)}
        ${gmSwingSummary([].concat(...round.cards.map((c) => c.shots || [])), 'this round')}
        <div class="row-actions"><button class="btn block" data-action="gm-new">${icon('flag')}<span>Play again</span></button></div></div>`;
  }

  function gmMount(st, round, pools, who) {
    gmStop();
    const box = $('#game'), canvas = $('.gm-canvas', box), ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx) { $('.gm-controls', box).innerHTML = '<p class="empty">This phone can’t draw the hole.</p>'; return; }
    const course = gmCourse(round.course), card = round.cards[round.idx];
    const H = GM.buildHole(course, card.n, round.tee), pin = GM.pinFor(H, round.seed);
    // A round started with the swing meter before the real swing existed moves to it once.
    if (round.mode === 'meter' && !(round.v2 >= 2)) round.mode = 'swing';
    round.v2 = 2;
    if (!GM_MODE_OK[round.mode] || (round.mode !== 'live' && !Object.keys(pools).length)) round.mode = 'live';
    gm = { st, round, card, course, H, pin, pools, who: who || null, box, canvas, ctx, phase: 'aim', aim: null, club: null, busy: false, raf: 0, meter: null, meterEl: null, pad: null, lastSwing: null, bgs: new Map(), g3: s3Hole(H, course) };
    if (!card.done && !round.ball) round.ball = { x: H.start.x, z: H.start.z, lie: 'tee' };
    gm.ball = round.ball || { x: pin.x, z: pin.z, lie: 'green' };
    if (card.done) { gm.phase = 'holed'; gm.ballHidden = true; }
    gmLayout();
    canvas.addEventListener('click', gmCanvasTap);
    gmDragOn(canvas);
    if (card.done) { gmView(); gmControls(); gmDraw(); return; }
    // In a game together the hole's flyover plays once, for the first to play it.
    const intro = !card.strokes && !card.intro && !(who && who.seen) && !REDUCED;
    gm.quiet = intro;   // the view waits for the flyover to finish
    gmNewSpot();
    gm.quiet = false;
    if (intro) gmIntro();
  }
  function gmStop() {
    if (!gm) return;
    if (gm.raf) cancelAnimationFrame(gm.raf);
    if (gm.live) cancelAnimationFrame(gm.live);
    if (gm.meter && gm.meter.raf) cancelAnimationFrame(gm.meter.raf);
    if (gm.pad && gm.pad.raf) cancelAnimationFrame(gm.pad.raf);
    if (s3.mark === 'shot') s3Mark(null);
    gm = null;
  }
  // How a round is laid out. Flat, the map sits in its card with the pad, the meter or the range form
  // under it. In 3D the picture is the game: it runs from edge to edge, with the hole and the distance on
  // it, and with the swing pad (gm.tall) it's as tall as the screen allows, because the pad is laid over
  // its lower part (gm.over): the ball he swings at is the one in the picture. On its map from above he
  // only picks a spot. A phone held sideways hasn't the height, so the pad (or the meter) goes beside
  // the picture (gm.side), and both stay on the screen.
  function gmUnder() { return window.innerWidth < 360 ? 88 : 64; }   // px kept under a tall picture for the pad's words
  function gmTall() { return !!gm.g3 && gm.round.mode === 'swing' && gm.phase !== 'holed' && !(gmMo && gmMo.on) && gmRoom() - gmUnder() >= 380; }
  function gmBeside() { return !!gm.g3 && gm.round.mode !== 'live' && gm.phase !== 'holed' && !(gmMo && gmMo.on) && gmRoom() < 380 && gm.box.clientWidth >= 540; }
  function gmLayout() {
    const d3 = !!gm.g3, tall = gmTall(), over = tall && (gm.phase !== 'aim' || gm.st.look !== 'map'), side = !tall && gmBeside(), size = !gm.w || gm.turned || gm.d3 !== d3 || gm.tall !== tall || gm.side !== side;
    Object.assign(gm, { d3, tall, over, side, turned: false });
    gm.box.classList.toggle('d3', d3);
    gm.box.classList.toggle('side', side);
    $('.gm-hit', gm.box).classList.toggle('over', over);
    if (size) gmSize();
    return size;
  }
  // The room on the screen: its height with the browser's own bars showing (100svh, so nothing jumps as
  // they come and go), less the tabs along a phone's bottom.
  function gmRoom() {
    let el = $('#gmRoom');
    if (!el) { el = document.createElement('div'); el.id = 'gmRoom'; el.setAttribute('aria-hidden', 'true'); document.body.appendChild(el); }
    const nav = $('nav.tabs');
    return (el.offsetHeight || window.innerHeight || 800) - (nav && getComputedStyle(nav).position === 'fixed' ? nav.offsetHeight : 0);
  }
  function gmSize() {
    const w = Math.max(240, Math.floor(gm.canvas.parentElement.getBoundingClientRect().width)), room = gmRoom(), phone = w < 640;
    // Flat, square up to 520 px, but never taller than 80% of the screen (a phone held sideways).
    const h = Math.round(!gm.g3 ? Math.min(520, Math.max(280, w), Math.max(220, (window.innerHeight || 800) * 0.8))
      : gm.side ? Math.max(240, room) : gm.tall ? Math.min(room - gmUnder(), phone ? 1.5 * w : 0.6 * w + 90) : Math.min(Math.max(280, room - 240), phone ? 1.05 * w : 0.5 * w + 70));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    gm.canvas.width = Math.round(w * dpr);
    gm.canvas.height = Math.round(h * dpr);
    gm.canvas.style.height = h + 'px';
    gm.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Object.assign(gm, { w, h, dpr, viewKey: null, eyeBg: null, covers: null });
    gm.bgs.clear();
  }
  // How low the ball sits in the picture (SC.behindCam's low): right under the pad's own ball.
  function gmLow() { return gm.over ? 1 - 2 * (GM_PAD.h - GM_PAD.y0) / gm.h : null; }
  function gmLie() { return gm.ball.lie || 'fairway'; }
  function gmPutting() { return gm.club === 'Putter'; }
  // The clubs he can pick: with the swing meter, the ones he has range shots with;
  // from the range, everything in his bag too.
  function gmClubs() {
    const withShots = GM.clubList(gm.pools).map((p) => p.club);
    if (gm.round.mode !== 'live') return withShots;
    const all = new Set(withShots);
    Object.keys(gmD().clubs || {}).forEach((c) => all.add(c));
    const bag = gmD().equipment && gmD().equipment.bag;
    if (bag && typeof bag === 'object' && !Array.isArray(bag)) Object.keys(bag).forEach((c) => all.add(c));
    return C.sortClubs(Array.from(all).filter((c) => GM_CLUB_RE.test(c)));
  }
  function gmReach(club) {
    const p = gm.pools[club], f = GM.lieFactor(club, gmLie()).dist;
    return (p ? GM.planYds(p) : GM_GUESS[club] || 120) * f;
  }
  // The real ground: how much higher a spot is than the ball (yds, + uphill), how far it
  // plays with this club (its landing angle), and the slope of the lie facing it.
  function gmRise(at) { const G = gm.H.ground; return (GM.heightAt(G, at.x, at.z) - GM.heightAt(G, gm.ball.x, gm.ball.z)) / 3; }
  // (with the shot type in play: a chip comes down shallower, so a climb costs it more), and
  // in the thin air of a course up a mountain, shorter by as much as the ball carries farther.
  function gmPlays(at, club) {
    const c = club || gm.club, pool = gm.pools[c];
    return GM.playsLike(GM.dist(gm.ball, at), gmRise(at), pool ? GM.typeLanding(pool, club || gmPutting() ? 'normal' : gmShotType()) : GM.landingOf(c)) / (gm.H.air || 1);
  }
  // The slope of his stance toward `at`. A tee box is level (the 6-yd heights only see the hill
  // round it, as on a green), so a tee shot has none.
  function gmSlopeTo(at) { return gmLie() === 'tee' ? null : GM.slopeAt(gm.H.ground, gm.ball.x, gm.ball.z, GM.headingTo(gm.ball, at)); }
  function gmLieSlope(at) { return GM.lieSlope(gmSlopeTo(at || gmAimPoint()), gm.club, gmHand(), gmD().equipment); }
  function gmSuggest() {
    const list = gmClubs(), d = GM.playsLike(GM.dist(gm.ball, gm.pin), gmRise(gm.pin), 46) / (gm.H.air || 1);
    const withShots = {};
    list.forEach((c) => { if (gm.pools[c]) withShots[c] = gm.pools[c]; });
    const c = GM.suggestClub(withShots, d, gmLie());
    if (c) return c;
    // From the range with no shots yet: the shortest club that gets there by the usual distances.
    const byGuess = list.slice().sort((a, b) => (GM_GUESS[a] || 0) - (GM_GUESS[b] || 0));
    return byGuess.find((x) => (GM_GUESS[x] || 0) * (GM.LIE[gmLie()] || GM.LIE.fairway).dist >= d - 3) || byGuess[byGuess.length - 1] || null;
  }
  // Where this club's shot wants to finish from here (GolfGame.aimFor), whatever the shot
  // type: worked out once for each club and spot.
  function gmTarget() {
    const k = gm.club + '@' + gm.ball.x.toFixed(2) + ',' + gm.ball.z.toFixed(2);
    if (gm.targetKey !== k) Object.assign(gm, { targetKey: k, target: GM.aimFor(gm.H, gm.ball, gm.pin, gmReach(gm.club), gm.pools[gm.club] ? gm.pools[gm.club].landing : GM.landingOf(gm.club)) });
    return gm.target;
  }
  // What the shots on offer depend on: the lie, how far it is to the pin and to the green's
  // edge, and how far the green is above the ball (for a chip's club).
  function gmShotCtx() {
    const H = gm.H, b = gm.ball, pin = gm.pin, d = GM.dist(b, pin), hd = GM.headingTo(b, pin);
    let toGreen = d;
    for (let s = 0; s < d; s += 1) { const q = FL.offsetPoint(b.x, b.z, hd, s, 0), l = GM.lieAt(H, q.x, q.z); if (l === 'green' || l === 'fringe') { toGreen = s; break; } }
    return { lie: gmLie(), d, toGreen, rise: gmRise(pin), hand: gmHand(), club: gm.club };
  }
  // The shots on offer from here (GolfGame.shotTypes), worked out once for each club and spot.
  function gmShotOptions() {
    const k = gm.club + '@' + gm.ball.x.toFixed(2) + ',' + gm.ball.z.toFixed(2);
    if (gm.optKey !== k) {
      const ctx = gmShotCtx();
      Object.assign(gm, { optKey: k, shotCtx: ctx, shotTypes: gmPutting() || gm.round.mode === 'live' ? [] : GM.shotTypes(ctx) });
    }
    return gm.shotTypes;
  }
  // The shot in play: the one he picked, or else his plain shot (normal; a pitch round the
  // green, a punch from under the trees). The game never suggests a shape: reading the shot
  // is his to do (Matthew's call).
  function gmShotType() {
    const types = gmShotOptions().filter((t) => GM.shotFits(t, gm.club));
    if (gm.shot && types.indexOf(gm.shot) >= 0) return gm.shot;
    return types.filter((t) => GM.plainShot(t))[0] || types[0] || 'normal';
  }
  // His aim, or the default for this club from this spot (worked out once for each):
  // straight at the spot it wants, whatever his usual shape. Allowing for a draw or a fade
  // is his to think about (Matthew's call), so the game neither aims off for one nor names
  // it; the oval still shows where his shots with the club tend to finish.
  function gmAimPoint() {
    if (gm.aim) return gm.aim;
    const k = gm.round.mode + ':' + gm.club + ':' + gmShotType() + '@' + gm.ball.x.toFixed(2) + ',' + gm.ball.z.toFixed(2);
    if (gm.autoKey !== k) Object.assign(gm, { autoKey: k, autoAim: gmTarget() });
    return gm.autoAim;
  }
  // Where a perfect real swing with this club, aimed at `at`, finishes: yds right (+) or
  // left of the aim, and the shape. Only for the real swing (the meter's best shots fly
  // straight), and worked out once for each club, spot and distance.
  function gmShapeAt(at) {
    const pool = gm.pools[gm.club];
    if (gm.round.mode !== 'swing' || !pool || gmPutting()) return null;
    const type = gmShotType(), d = gmPlays(at), k = gm.club + ':' + type + '@' + gm.ball.x.toFixed(1) + ',' + gm.ball.z.toFixed(1) + ':' + Math.round(d) + ':' + Math.round(GM.headingTo(gm.ball, at) * 20) + ':' + gmHand() + (gm.round.easy ? 'e' : '');
    gm.shapes = gm.shapes || new Map();
    if (!gm.shapes.has(k)) gm.shapes.set(k, GM.shapeAllowance(pool, GM.strokeFor(pool, d, gmLie(), type), gmLie(), { hand: gmHand(), easy: gm.round.easy, equip: gmD().equipment, slope: gmSlopeTo(at), type }));
    return gm.shapes.get(k);
  }
  // A new spot for the ball (a new hole, or after a shot): pick the club and the view.
  function gmNewSpot() {
    gmFade();
    gm.face = null;
    gm.aim = null;
    gm.ballHidden = false;
    gm.rollPos = null;
    const lie = gmLie(), ft = GM.dist(gm.ball, gm.pin) * 3;
    gm.club = lie === 'green' || (lie === 'fringe' && ft < 90) ? 'Putter' : gmSuggest();
    gm.shot = null;   // every shot starts as his plain one
    gm.suggClub = gm.club;
    gm.phase = gmPutting() ? 'putt' : 'aim';
    gmView();
    gmControls();
    gmDraw();
    gmClipWarm();
  }
  // While he aims, the swing clip's drawing and the club in his hands are readied, so the
  // clip starts the moment he swings.
  let gmWarmT = 0;
  function gmClipWarm() {
    clearTimeout(gmWarmT);
    if (!GC || gmClipOff || REDUCED || !gm || gm.club === 'Putter') return;
    const club = gm.club;
    gmWarmT = setTimeout(() => { try { if (gm && gm.club === club) GC.prepare(club, gmLoft(club)); } catch (e) { /* the clip just won't play */ } }, 400);
  }
  // ----- The stage: what he sees of the hole -----
  // In 3D he stands behind the ball facing his aim, the way he'd play it (or sees the hole from above,
  // if he'd rather: gm-look), putts from behind the ball too, and sees all of it from above once the
  // hole is over. The flat drawing shows it from above throughout.
  function gmEye() { return !!gm.g3 && (gm.phase === 'putt' || gm.phase === 'roll' || (gm.phase === 'aim' && gm.st.look !== 'map')); }
  // Straight down on the hole, from a spot to the green, the green at the top (`top` px down, clear of
  // what's written there).
  function gmTopCam(b, w, h, top) {
    const H = gm.H, green = { x: H.green.x, z: H.green.z }, hd = GM.dist(b, green) > 3 ? GM.headingTo(b, green) : H.green.rot, s0 = GM.toHole(H, b.x, b.z).s;
    const pts = [b, gm.pin, green, FL.offsetPoint(b.x, b.z, hd, -10, 0)];
    H.path.forEach((q) => { if (q.s >= s0 - 8 && q.s <= H.L + 24) pts.push(FL.offsetPoint(q.x, q.z, q.h, 0, -30), FL.offsetPoint(q.x, q.z, q.h, 0, 30)); });
    return FL.fitTop(pts, w, h, hd, 0.03, top);
  }
  // The camera in use (gm.cam). From above: the hole from the ball to the green; on the green (or
  // putting from the fringe), close in on the ball and the hole; and once the hole is over, all of it,
  // with every shot.
  function gmView() {
    if (gmEye()) { gmEyeCam(0); return; }
    const H = gm.H, pin = gm.pin, whole = gm.phase === 'holed', b = whole ? H.start : gm.ball;
    const close = !whole && (gm.phase === 'putt' || gm.phase === 'roll');
    const vk = (whole ? 'hole:' : close ? 'putt:' : 'map:') + b.x.toFixed(2) + ',' + b.z.toFixed(2);
    if (gm.viewKey !== vk || !gm.mapBg) {
      gm.viewKey = vk;
      let cam;
      if (close) {
        const hd = GM.dist(b, pin) > 0.3 ? GM.headingTo(b, pin) : H.green.rot, d = GM.dist(b, pin), pad = Math.max(5, d * 0.3);
        const pts = [b, pin];
        [[-pad, -pad], [pad, -pad], [-pad, d + pad], [pad, d + pad]].forEach(([s, a]) => pts.push(FL.offsetPoint(b.x, b.z, hd, a, s)));
        cam = FL.fitTop(pts, gm.w, gm.h, hd, 0.06);
      } else cam = gmTopCam(b, gm.w, gm.h, gm.g3 && gm.w < 640 ? (whole ? 72 : 104) : 0);
      gm.mapCam = cam;
      gm.bgs.clear();
      gm.mapBg = gmBg(cam, {});
    }
    gm.cam = gm.mapCam;
  }
  // The camera behind the ball. It faces the aim, turning to a new one over about a quarter of a second
  // (gm.face: which way it faces now, and how far off the spot it faces is; dt: s since the last frame).
  function gmTurn(a) { return ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; }
  function gmFaceOff() { const b = gm.ball, at = gmAimPoint(); return { turn: gm.face ? gmTurn(GM.headingTo(b, at) - gm.face.hd) : 0, d: GM.dist(b, at), hd: GM.headingTo(b, at) }; }
  function gmEyeCam(dt) {
    const g = gm.g3, b = gm.ball;
    if (gm.phase !== 'aim') gm.cam = SC.puttCam(g.yAt, b, gm.pin, gm.w, gm.h, gm.rolled || 0, gmLow());
    else {
      const to = gmFaceOff();
      if (!gm.face || s3.still || REDUCED) gm.face = { hd: to.hd, d: to.d };
      else if (dt) { const k = 1 - Math.exp(-dt * 11); gm.face = { hd: gm.face.hd + to.turn * k, d: gm.face.d + (to.d - gm.face.d) * k }; }
      gm.cam = SC.behindCam(g.yAt, b, FL.offsetPoint(b.x, b.z, gm.face.hd, Math.max(2, gm.face.d), 0), gm.w, gm.h, gmLow());
    }
    gm.cam.gy = g.yAt;
  }
  // The hole drawn once for a camera, so a frame only adds what moves: in 3D (level, for the map from
  // above, or opts.o3 as SC.draw takes it), or flat.
  function gmBg(cam, opts) {
    let bg = gm.bgs.get(cam);
    if (!bg) {
      bg = document.createElement('canvas');
      bg.width = gm.canvas.width;
      bg.height = gm.canvas.height;
      const b = bg.getContext('2d');
      b.setTransform(gm.dpr, 0, 0, gm.dpr, 0, 0);
      const img = gm.g3 && s3Draw(gm.g3, cam, Object.assign({ k: gm.dpr, pin: gm.pin }, opts.o3 || { flat: true, flag: false }));
      if (img) b.drawImage(img, 0, 0, gm.w, gm.h);
      else { if (gm.g3) gm.g3 = null; FL.drawHole(b, cam, gm.H, gm.pin, opts); }
      gm.bgs.set(cam, bg);
    }
    return bg;
  }
  // The picture from behind the ball: on the renderer's own canvas, to copy at once, or, on a phone that
  // shows stills, a copy kept while the camera stays put. A resting picture is drawn as sharp as the
  // screen, one that's moving as sharply as keeps up (s3Pace).
  function gmEyeBg() {
    const cam = gm.cam, key = [cam.x, cam.y, cam.z, cam.yaw, cam.pitch].map((v) => v.toFixed(3)).join();
    if (s3.still && gm.eyeBg && gm.eyeBg.key === key) return gm.eyeBg.bg;
    const p = s3Pace(), quick = gm.phase === 'roll' || gm.fast, img = s3Draw(gm.g3, cam, { k: s3.still ? gm.dpr : quick ? p.k : Math.min(gm.dpr, p.k * 1.5), fine: quick ? p.fine : 1, pin: gm.pin, hole: GM.dist(cam, gm.pin) < 60, skip: SC.inTheWay(cam, gm.ball, 3), t: performance.now() / 1000 });
    if (!img || !s3.still) return img;
    const bg = document.createElement('canvas');
    bg.width = gm.canvas.width;
    bg.height = gm.canvas.height;
    bg.getContext('2d').drawImage(img, 0, 0, bg.width, bg.height);
    gm.eyeBg = { key, bg };
    return bg;
  }

  // ----- What's drawn over it: the ball, this hole's shots so far, the aim and where shots finish -----
  // A spot on the ground, on the picture: level from above, or on the real ground (cam.gy).
  function gmAt(cam, x, z) { return FL.project(cam, x, cam.gy ? cam.gy(x, z) + 0.03 : 0, z); }
  function gmPathOnMap(ctx, cam, pts, color, width, dash) {
    let runs = [];
    if (!cam.gy) runs = [pts.map((p) => gmAt(cam, p[0], p[1])).filter(Boolean)];
    else {   // laid over the real ground, and broken where a rise hides it
      let run = [];
      pts.slice(1).forEach((q, i) => {
        const p = pts[i], n = Math.max(2, Math.min(48, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3)));
        for (let j = i ? 1 : 0; j <= n; j++) {
          const x = p[0] + (q[0] - p[0]) * j / n, z = p[1] + (q[1] - p[1]) * j / n, o = SC.sees(cam, cam.gy, x, z) ? gmAt(cam, x, z) : null;
          if (o) run.push(o); else if (run.length) { runs.push(run); run = []; }
        }
      });
      runs.push(run);
    }
    ctx.setLineDash(dash || []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    runs.forEach((scr) => {
      if (scr.length < 2) return;
      ctx.beginPath();
      scr.forEach((o, i) => { if (i) ctx.lineTo(o.x, o.y); else ctx.moveTo(o.x, o.y); });
      ctx.stroke();
    });
    ctx.setLineDash([]);
  }
  function gmDot(ctx, cam, x, z, r, fill, edge) {
    const q = gmAt(cam, x, z);
    if (!q) return null;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(q.x, q.y, r, 0, 2 * Math.PI);
    ctx.fill();
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.stroke(); }
    return q;
  }
  function gmFlag(ctx, cam, pin) {
    const q = gmAt(cam, pin.x, pin.z);
    if (!q) return;
    ctx.fillStyle = '#111a15';
    ctx.beginPath(); ctx.arc(q.x, q.y, 3.5, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - 24); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - 24); ctx.stroke();
    ctx.fillStyle = '#e8463a';
    ctx.beginPath(); ctx.moveTo(q.x, q.y - 24); ctx.lineTo(q.x + 14, q.y - 19.5); ctx.lineTo(q.x, q.y - 15); ctx.closePath(); ctx.fill();
  }
  // Where most of his shots with the club finish: an oval around the aim (1.5 standard
  // deviations each way, about two of every three solid shots), moved by his average
  // miss, and smaller for a smaller swing. Worked out once for each club, shot, spot and aim.
  function gmZonePts(aim) {
    const pool = gm.pools[gm.club], b = gm.ball;
    if (!pool) return [];
    const key = [gm.club, gmShotType(), gm.round.mode, !!gm.round.easy, gmHand(), aim.x.toFixed(2), aim.z.toFixed(2), b.x.toFixed(2), b.z.toFixed(2)].join('|');
    if (!gm.zone || gm.zone.key !== key) {
      const hd = GM.headingTo(b, aim), lie = gmLie(), f = GM.lieFactor(gm.club, lie), p = GM.powerFor(pool, gmPlays(aim), lie, gmShotType()), k = p * f.dist, sp = pool.spread;
      const shape = gmShapeAt(aim), c = FL.offsetPoint(aim.x, aim.z, hd, 0, shape ? shape.side : sp.off * k * f.spray);
      const rx = Math.max(2, 1.5 * sp.offSd * k * f.spray), rz = Math.max(2, 1.5 * sp.lenSd * k), pts = [];
      for (let i = 0; i < 40; i++) { const a = 2 * Math.PI * i / 40; pts.push(FL.offsetPoint(c.x, c.z, hd, rz * Math.sin(a), rx * Math.cos(a))); }
      gm.zone = { key, pts };
    }
    return gm.zone.pts;
  }
  function gmZone(ctx, cam, aim) {
    const pts = gmZonePts(aim).map((q) => gmAt(cam, q.x, q.z)).filter(Boolean);
    if (pts.length < 3) return;
    ctx.beginPath();
    // from behind the ball a far one is seen nearly edge on, so it's kept tall enough to make out
    const xs = pts.map((o) => o.x), ys = pts.map((o) => o.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (cam.gy && y1 - y0 < 8) ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.max(4, (x1 - x0) / 2), 4, 0, 0, 2 * Math.PI);
    else { pts.forEach((o, i) => { if (i) ctx.lineTo(o.x, o.y); else ctx.moveTo(o.x, o.y); }); ctx.closePath(); }
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fill();
    ctx.setLineDash(cam.gy ? [5, 4] : [6, 5]);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = cam.gy ? 1.6 : 2;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Over the hole from above.
  function gmAbove(ctx, cam) {
    const b = gm.rollPos || gm.ball;
    gm.card.shots.forEach((s) => {
      const pts = s.track && s.track.length > 1 ? s.track : s.from && s.to ? [s.from, s.to] : null;
      if (!pts) return;
      gmPathOnMap(ctx, cam, pts, 'rgba(0,0,0,0.35)', 4);
      gmPathOnMap(ctx, cam, pts, 'rgba(255,255,255,0.85)', 2);
      gmDot(ctx, cam, pts[0][0], pts[0][1], 3, 'rgba(255,255,255,0.9)');
    });
    if (gm.phase === 'aim') {
      const aim = gmAimPoint(), d = GM.dist(b, aim);
      gmZone(ctx, cam, aim);
      gmPathOnMap(ctx, cam, [[b.x, b.z], [aim.x, aim.z]], 'rgba(255,255,255,0.95)', 2, [7, 6]);
      const q = gmAt(cam, aim.x, aim.z);
      if (q) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, 2 * Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(q.x - 14, q.y); ctx.lineTo(q.x - 5, q.y); ctx.moveTo(q.x + 5, q.y); ctx.lineTo(q.x + 14, q.y);
        ctx.moveTo(q.x, q.y - 14); ctx.lineTo(q.x, q.y - 5); ctx.moveTo(q.x, q.y + 5); ctx.lineTo(q.x, q.y + 14); ctx.stroke();
        FL.pill(ctx, cam, q.x, q.y - 12, gmYds(d));
      }
    }
    if (gm.phase === 'putt' && GM.dist(b, gm.pin) > 0.2) {
      gmPathOnMap(ctx, cam, [[b.x, b.z], [gm.pin.x, gm.pin.z]], 'rgba(255,255,255,0.95)', 2, [7, 6]);
      const m = FL.offsetPoint(b.x, b.z, GM.headingTo(b, gm.pin), GM.dist(b, gm.pin) / 2, 0), q = gmAt(cam, m.x, m.z);
      if (q) FL.pill(ctx, cam, q.x + 40, q.y + 14, gmFtText(GM.dist(b, gm.pin) * 3));
    }
    gmFlag(ctx, cam, gm.pin);
    if (!gm.ballHidden) gmDot(ctx, cam, b.x, b.z, 5.5, '#ffffff', 'rgba(0,0,0,0.6)');
  }
  // The distance on the marker: above it, or where the scoreboard or the map button would cover that, beside
  // it or under it.
  function gmTag(ctx, cam, q, top, text) {
    if (!gm.covers) {
      const c = gm.canvas.getBoundingClientRect();
      gm.covers = ['.gm-status', '.gm-look:not([hidden])'].map((k) => $(k, gm.box)).filter(Boolean).map((el) => { const r = el.getBoundingClientRect(); return { x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height }; });
    }
    return FL.pill(ctx, cam, q.x, q.y - top + 9, text, gm.covers)
      || FL.pill(ctx, cam, q.x + 24 + text.length * 4.3, q.y - top / 2 + 24, text, gm.covers)
      || FL.pill(ctx, cam, q.x, q.y + 46, text);
  }
  // Over the view from behind the ball: where his shots finish, the line out to the aim and a marker
  // standing on it with its distance (so it shows behind a rise too), the putt's line, and the ball.
  function gmAhead(ctx, cam) {
    const b = gm.rollPos || gm.ball, pin = gm.pin;
    if (gm.phase === 'aim') {
      const aim = gmAimPoint(), d = GM.dist(b, aim), from = FL.offsetPoint(b.x, b.z, GM.headingTo(b, aim), Math.min(2.5, d * 0.3), 0);
      gmZone(ctx, cam, aim);
      gmPathOnMap(ctx, cam, [[from.x, from.z], [aim.x, aim.z]], 'rgba(255,255,255,0.85)', 1.8, [6, 7]);
      const q = gmAt(cam, aim.x, aim.z);
      if (q) {
        const atPin = GM.dist(aim, pin) < 1.5, top = atPin ? Math.max(28, 2.45 * q.s) : Math.max(30, 2 * q.s);
        if (!atPin) {
          [['rgba(0,0,0,0.4)', 3.6], ['#ffffff', 1.8]].forEach(([c, w]) => {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - top); ctx.stroke();
          });
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.ellipse(q.x, q.y, 4.5, 2.2, 0, 0, 2 * Math.PI); ctx.fill();
        }
        const plays = Math.round(gmPlays(aim) * (gm.H.air || 1));
        gmTag(ctx, cam, q, top, Math.abs(gmRise(aim)) >= 1.5 && plays !== Math.round(d) ? `${gmYds(d)} · plays ${plays}` : gmYds(d));
      }
    }
    if (gm.phase === 'putt' && GM.dist(b, pin) > 0.2) {
      gmPathOnMap(ctx, cam, [[b.x, b.z], [pin.x, pin.z]], 'rgba(255,255,255,0.8)', 1.8, [5, 6]);
      const m = FL.offsetPoint(b.x, b.z, GM.headingTo(b, pin), GM.dist(b, pin) / 2, 0), q = gmAt(cam, m.x, m.z);
      if (q) FL.pill(ctx, cam, q.x + 48, q.y + 16, gmFtText(GM.dist(b, pin) * 3));
    }
    if (!gm.ballHidden) SC.drawBall(ctx, cam, b.x, cam.gy(b.x, b.z) + 0.0233, b.z, { gy: cam.gy, sun: gm.g3.hv.sun, min: 4, deep: gm.phase === 'aim' && /^(rough|trees)$/.test(gmLie()) ? 1 : 0 });
  }
  // One picture of the stage. False when 3D has stopped working (gmDraw then draws it flat).
  function gmPaint() {
    const ctx = gm.ctx, eye = gmEye(), bg = eye ? gmEyeBg() : gm.mapBg;
    if (!bg) return false;
    ctx.clearRect(0, 0, gm.w, gm.h);
    ctx.drawImage(bg, 0, 0, gm.w, gm.h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (eye) gmAhead(ctx, gm.cam); else gmAbove(ctx, gm.cam);
    if (gm.fade) {   // the last view dissolving into this one
      const u = (performance.now() - gm.fade) / 350;
      if (u >= 1) gm.fade = 0;
      else { ctx.globalAlpha = 1 - u * u * (3 - 2 * u); ctx.drawImage(gm.fadeCv, 0, 0, gm.w, gm.h); ctx.globalAlpha = 1; }
    }
    return true;
  }
  function gmDraw() {
    if (!gm || gm.quiet || gm.phase === 'intro') return;
    gmView();
    gmMini();
    if (!gmPaint()) {
      gmFlat();
      if (!gm.busy) gmControls();   // (its layout too)
      gmView();
      gmMini();
      gmPaint();
    }
    gmLabel();
    gmAlive();
  }
  // 3D has stopped working: the round carries on with the flat drawing.
  function gmFlat() { gm.g3 = null; gm.viewKey = null; gm.mapBg = null; gm.fade = 0; gm.bgs.clear(); }
  // Keeps what's on the stage now, to dissolve into the next view (in 3D, on a phone that can move it).
  function gmFade() {
    if (!gm.g3 || s3.still || REDUCED || !gm.shown) return;
    const c = gm.fadeCv || (gm.fadeCv = document.createElement('canvas'));
    c.width = gm.canvas.width;
    c.height = gm.canvas.height;
    c.getContext('2d').drawImage(gm.canvas, 0, 0);
    gm.fade = performance.now();
  }
  // A little map in the corner of the view from behind the ball: where he is, his aim and the green. It's
  // the button to the full one, which has one back.
  function gmMini() {
    const btn = $('.gm-look', gm.box), on = !!gm.g3 && gm.phase === 'aim' && !gm.busy, eye = on && gmEye();
    gm.shown = true;
    gm.box.classList.toggle('air', /^(intro|clip|flight)$/.test(gm.phase));   // nothing's over the picture while a film plays
    gm.box.classList.toggle('rolling', gm.phase === 'roll');
    if (!btn) return;
    if (btn.hidden !== !on || btn.classList.contains('back') !== !eye) gm.covers = null;
    btn.hidden = !on;
    if (!on) return;
    btn.classList.toggle('back', !eye);
    $('span', btn).textContent = eye ? 'Map' : 'Behind the ball';
    btn.setAttribute('aria-label', eye ? 'Map: see the hole from above' : 'Behind the ball: aim from there');
    if (!eye) return;
    const cv = $('canvas', btn), x = cv.getContext('2d'), w = 84, h = 104, b = gm.ball, aim = gmAimPoint(), key = b.x.toFixed(2) + ',' + b.z.toFixed(2);
    if (!gm.mini || gm.mini.key !== key) {
      const cam = gmTopCam(b, w, h), img = s3Draw(gm.g3, cam, { k: 2, flat: true, flag: false }), bg = document.createElement('canvas');
      if (!img) return;
      bg.width = w * 2;
      bg.height = h * 2;
      bg.getContext('2d').drawImage(img, 0, 0);
      gm.mini = { key, cam, bg };
    }
    const cam = gm.mini.cam, q = FL.project(cam, gm.pin.x, 0, gm.pin.z);
    x.setTransform(2, 0, 0, 2, 0, 0);
    x.drawImage(gm.mini.bg, 0, 0, w, h);
    gmPathOnMap(x, cam, [[b.x, b.z], [aim.x, aim.z]], 'rgba(0,0,0,0.35)', 3.4);
    gmPathOnMap(x, cam, [[b.x, b.z], [aim.x, aim.z]], '#ffffff', 1.6);
    gmDot(x, cam, aim.x, aim.z, 2.6, '#ffffff');
    if (q) { x.fillStyle = '#e8463a'; x.beginPath(); x.arc(q.x, q.y, 3, 0, 2 * Math.PI); x.fill(); }
    gmDot(x, cam, b.x, b.z, 3.2, '#ffffff', 'rgba(0,0,0,0.6)');
  }
  // The view from behind the ball stays alive: the flag waves, the trees stir, the water moves, and the
  // camera turns to a new aim. Every frame while it turns or dissolves, 20 a second otherwise; and it
  // rests 20 s after the last touch, while he swings and when it's off the screen, to spare the battery.
  function gmAlive() {
    if (!gm.g3 || s3.still || REDUCED) return;
    gm.restAt = performance.now() + 20000;
    if (!gm.live && (gmEye() || gm.fade)) { gm.liveAt = 0; gm.live = requestAnimationFrame(gmLiveTick); }
  }
  function gmLiveTick(ts) {
    if (!gm) return;
    gm.live = 0;
    const eye = gmEye();
    if (gm.busy || gm.phase === 'intro' || s3.still || (!eye && !gm.fade)) { gm.fast = false; return; }
    const off = eye && gm.phase === 'aim' && gm.face ? gmFaceOff() : null, fast = !!gm.fade || !!gm.moved || (!!off && (Math.abs(off.turn) > 0.0006 || Math.abs(off.d - gm.face.d) > 0.3));
    if (!fast && performance.now() > gm.restAt) { gm.fast = false; gmPaint(); return; }
    gm.live = requestAnimationFrame(gmLiveTick);
    const gap = gm.liveAt ? ts - gm.liveAt : 0;
    if (gmSwinging() || (!fast && gap && gap < 48)) return;
    if (gm.liveN = ((gm.liveN || 0) + 1) % 12, !gm.liveN) { const r = gm.canvas.getBoundingClientRect(); gm.away = r.bottom < 0 || r.top > window.innerHeight; }
    if (gm.away) return;
    const p = s3Pace();
    if (fast && !gm.fast) p.begin();
    else if (fast && gap) { p.took(gap); if (p.poor) { s3.still = true; gm.fast = false; gm.fade = 0; gmDraw(); return; } }
    gm.fast = fast;
    gm.liveAt = ts;
    if (gm.moved) { gm.moved = false; gmAimText(); gmMini(); }
    if (eye) gmEyeCam(Math.min(0.05, (gap || 16) / 1000));
    if (!gmPaint()) gmDraw();
  }
  // On the view from behind the ball, a finger drawn sideways turns him, as if he had hold of the picture.
  function gmDragOn(canvas) {
    let from = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!gm) return;
      gm.dragged = false;
      from = e.isPrimary && gm.phase === 'aim' && !gm.busy && gmEye() && !s3.still && !gmSwinging() ? { id: e.pointerId, x: e.clientX, aim: gmAimPoint(), F: gm.cam.F, on: false } : null;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.id || !gm || gm.busy || gm.phase !== 'aim') return;
      const dx = e.clientX - from.x, b = gm.ball;
      if (!from.on) {
        if (Math.abs(dx) < 8) return;
        from.on = gm.dragged = true;
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* it turns all the same */ }
      }
      const hd = GM.headingTo(b, from.aim) - Math.atan(dx / from.F), d = GM.dist(b, from.aim);
      gm.aim = gmPinned(FL.offsetPoint(b.x, b.z, hd, d, 0));
      gm.face = { hd, d };
      gm.moved = true;
      gmAlive();
    });
    const up = () => { if (from && from.on && gm) { gm.moved = true; gmAlive(); } from = null; };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  }
  // An aim that's all but at the pin (about its distance, and within half a degree of it) is at the pin.
  function gmPinned(at) {
    const b = gm.ball, d = GM.dist(b, gm.pin), off = Math.abs(gmTurn(GM.headingTo(b, at) - GM.headingTo(b, gm.pin)));
    return Math.abs(GM.dist(b, at) - d) < Math.max(4, d * 0.06) && off < 0.009 ? { x: gm.pin.x, z: gm.pin.z } : { x: at.x, z: at.z };
  }
  // A tap on that view turns him that way. The aim keeps its distance: the map is for picking a spot.
  function gmTurnTo(sx, sy) {
    const cam = gm.cam, b = gm.ball, d = GM.dist(b, gmAimPoint()), X = (sx - cam.w / 2) / cam.F, f = cam.cp + (sy - cam.h / 2) / cam.F * cam.sp;
    const hd = Math.atan2(cam.sy * f + cam.cy * X, cam.cy * f - cam.sy * X), ux = Math.sin(hd), uz = Math.cos(hd), cx = cam.x - b.x, cz = cam.z - b.z, m = cx * ux + cz * uz, k = m * m - cx * cx - cz * cz + d * d;
    if (k < 0) return;
    const t = -m + Math.sqrt(k), q = gmAt(cam, gm.pin.x, gm.pin.z), at = { x: cam.x + ux * t, z: cam.z + uz * t }, dp = GM.dist(b, gm.pin);
    // (right on the flag, when that's about how far he's aiming: at the pin)
    gm.aim = q && Math.abs(q.x - sx) < 16 && Math.abs(dp - d) < Math.max(6, dp * 0.1) ? { x: gm.pin.x, z: gm.pin.z } : gmPinned(at);
    gmAimText();
    gmDraw();
  }
  // A hole's intro, the way television opens one, with the hole's card: in 3D, a flight up from behind the
  // tee, down the hole and in to its green (SC.flyover); on a phone that shows stills, or with the flat
  // drawing, three views of it (from high behind the tee, over the landing area, the green from the
  // approach), each pushing in slowly and dissolving into the next. A tap or Skip ends it. Once a hole.
  function gmIntro() {
    const g = gm.g3, fly = g ? SC.flyover(gm.H, gm.pin, g.yAt, gm.w, gm.h) : null, live = !!fly && !s3.still;
    const cams = live ? [] : fly ? [0.06, 0.5, 1].map((u) => fly.at(u * fly.T)) : FL.introCams(gm.H, gm.pin, gm.w, gm.h), bgs = [], card = gm.card, me = gm;
    const still = (c) => gmBg(c, { near: 0, o3: { hole: true, skip: SC && fly ? SC.inTheWay(c, null, 4) : null } });
    card.intro = true;
    gmStore(gm.st);
    gm.busy = true;
    const back = gm.phase;
    gm.phase = 'intro';
    gmMini();
    const cap = $('.gm-cap', gm.box), skip = $('.gm-skip', gm.box), def = gm.course.holes[card.n - 1];
    if (cap) {
      cap.innerHTML = `<span class="gc-k">Hole ${card.n}</span><span class="gc-t">Par ${card.par} · ${card.yds} yds</span>${def && def.note ? `<span class="gc-s">${esc(def.note)}</span>` : ''}`;
      cap.hidden = false;
    }
    if (skip) skip.hidden = false;
    gm.canvas.setAttribute('aria-label', `Hole ${card.n}, par ${card.par}, ${card.yds} yards: a look along the hole`);
    const p = live ? s3Pace().begin() : null;
    if (!live) {
      bgs.push(still(cams[0]));
      let next = 1;
      const more = () => { if (gm !== me || !gm.intro) return; if (next < cams.length) { bgs.push(still(cams[next++])); setTimeout(more, 40); } };
      setTimeout(more, 80);
    }
    const SHOT = 1.9, FADE = 0.55, total = live ? fly.T + 0.8 : cams.length * SHOT - FADE;
    let t = 0, last = 0;
    const zoom = (img, k, a) => { gm.ctx.globalAlpha = a; gm.ctx.drawImage(img, -(k - 1) * gm.w / 2, -(k - 1) * gm.h / 2, gm.w * k, gm.h * k); gm.ctx.globalAlpha = 1; };
    const end = () => {
      if (gm !== me || !gm.intro) return;
      if (gm.raf) cancelAnimationFrame(gm.raf);
      gm.raf = 0;
      gm.intro = null;
      cams.forEach((c) => gm.bgs.delete(c));
      if (cap) cap.hidden = true;
      if (skip) skip.hidden = true;
      gm.shown = true;
      gmFade();
      gm.phase = back;
      gm.busy = false;
      if (gm.turned) gmControls(); else gmDraw();   // (turned during it: laid out again)
    };
    // The flight's picture at t; false when it can't be drawn.
    const flown = (ts) => {
      const cam = fly.at(t), img = s3Draw(g, cam, { k: p.k, fine: p.fine, pin: gm.pin, hole: GM.dist(cam, gm.pin) < 60, t: ts / 1000 });
      if (img) gm.ctx.drawImage(img, 0, 0, gm.w, gm.h);
      return !!img;
    };
    gm.intro = { end };
    const tick = (ts) => {
      if (gm !== me || !gm.intro) return;
      const gap = last ? ts - last : 0;
      last = ts;
      t += Math.min(0.05, gap / 1000);
      if (live) {
        if (gap) p.took(gap);
        if (p.poor) s3.still = true;
        if (p.poor || !flown(ts)) { end(); return; }
      } else {
        const i = Math.min(Math.floor(t / SHOT), cams.length - 1), u = (t - i * SHOT) / SHOT;
        gm.ctx.clearRect(0, 0, gm.w, gm.h);
        if (bgs[i]) zoom(bgs[i], 1 + 0.07 * Math.min(1.3, u), 1);
        const f = (t - (i + 1) * SHOT + FADE) / FADE;
        if (f > 0 && bgs[i + 1]) zoom(bgs[i + 1], 1, Math.min(1, f));
      }
      if (t >= total) { end(); return; }
      gm.raf = requestAnimationFrame(tick);
    };
    if (live) flown(performance.now()); else zoom(bgs[0], 1, 1);
    gm.raf = requestAnimationFrame(tick);
  }
  function gmLabel() {
    const b = gm.ball, d = GM.dist(b, gm.pin), where = (GM_WHERE[b.lie] || GM.LIE_WORDS[b.lie] || '').toLowerCase();
    const eye = gmEye();
    let s = `Hole ${gm.card.n} from ${eye ? 'behind the ball' : 'above'}. The ball is ${where || 'in play'}, ${gmPutting() ? gmFtText(d * 3) + ' from the hole' : gmYds(d) + ' from the pin'}.`;
    if (gm.phase === 'aim') s += ` Aiming ${gmYds(GM.dist(b, gmAimPoint()))} with the ${C.clubName(gm.club, gmD().clubs).toLowerCase()}.`;
    gm.canvas.setAttribute('aria-label', s);
    gm.canvas.classList.toggle('aim', gm.phase === 'aim' && !eye);
    gm.canvas.classList.toggle('eye', gm.phase === 'aim' && eye);
  }
  function gmStatusText() {
    const card = gm.card, b = gm.ball, d = GM.dist(b, gm.pin);
    if (card.done) return `Hole ${card.n}: ${card.picked ? 'picked up' : plural(card.score, 'stroke')}`;
    const where = GM_WHERE[b.lie] || GM.LIE_WORDS[b.lie] || '';
    const far = gmPutting() || b.lie === 'green' ? `${gmFtText(d * 3)} from the hole` : `${gmYds(d)} to the pin`;
    const slope = gmPutting() || b.lie === 'green' ? '' : GM.slopeWords(GM.lieSlope(gmSlopeTo(gm.pin), gm.club || '7i', gmHand(), gmD().equipment));
    return [`Shot ${card.strokes + 1}`, where + (slope ? ', ' + slope : ''), far, card.penalties ? plural(card.penalties, 'penalty stroke') : ''].filter(Boolean).join(' · ');
  }

  // The hole and the distance: a line under the map, or on the picture in 3D.
  function gmStatus() {
    const el = $('.gm-status', gm.box), card = gm.card, b = gm.ball;
    gm.covers = null;
    if (!gm.g3) { el.textContent = gmStatusText(); return; }
    const green = gmPutting() || b.lie === 'green', d = GM.dist(b, gm.pin), n = Math.max(1, Math.round(green ? d * 3 : d)), where = GM_WHERE[b.lie] || GM.LIE_WORDS[b.lie] || '';
    const slope = green ? '' : GM.slopeWords(GM.lieSlope(gmSlopeTo(gm.pin), gm.club || '7i', gmHand(), gmD().equipment));
    const top = `<span class="hk">${gm.who ? esc(gm.who.name) + ' · ' : ''}Hole ${card.n} · Par ${card.par}</span> `;
    el.innerHTML = card.done ? `${top}<span class="hs">${card.picked ? 'Picked up' : plural(card.score, 'stroke')}</span>`
      : `${top}<span class="hd"><b>${n}</b> ${green ? 'ft to the hole' : n === 1 ? 'yd to the pin' : 'yds to the pin'}</span> <span class="hs">Shot ${card.strokes + 1}${where ? ' · ' + esc(where + (slope ? ', ' + slope : '')) : ''}${card.penalties ? ' · ' + plural(card.penalties, 'penalty stroke') : ''}</span>`;
  }

  // ----- Controls under the map -----
  // Each club with how far it usually goes here (GolfGame.planYds, the number the game plans
  // with): up a mountain, farther in the thin air.
  function gmClubChips() {
    const clubs = gmClubs().slice(), air = gm.H.air || 1;
    if (gmLie() === 'fringe' || gmLie() === 'green') clubs.unshift('Putter');
    return `<div class="chips gm-clubs" role="group" aria-label="Club">${clubs.map((c) => {
      const p = gm.pools[c];
      return `<button type="button" class="chip" data-action="gm-club" data-club="${esc(c)}" aria-pressed="${c === gm.club}">${esc(c)}${p ? `<span class="cd">${Math.round(GM.planYds(p) * air)}</span>` : ''}</button>`;
    }).join('')}</div>${air > 1.005 ? `<p class="hint gm-air">Thin air up here: the ball carries about ${Math.round((air - 1) * 100)}% farther, and these numbers allow for it.</p>` : ''}`;
  }
  // The shot to hit: the ones that make sense from here, and what the one picked does. It
  // starts as his plain shot; a shape is his to choose, with nothing suggested.
  function gmShotChips() {
    const types = gmShotOptions(), cur = gmShotType();
    if (types.length < 2) return '';
    return `<div class="gm-label"><span>Shot</span></div>
      <div class="chips gm-shots" role="group" aria-label="Shot">${types.map((ty) => `<button type="button" class="chip" data-action="gm-shot" data-type="${ty}" aria-pressed="${ty === cur}">${esc(GM.SHOTS[ty].name)}</button>`).join('')}</div>
      <p class="hint gm-shot-say">${esc(GM.shotSay(cur, gmHand()))}</p>`;
  }
  // On the picture, the club in his hands, to change without leaving it.
  function gmClubSel() {
    const air = gm.H.air || 1, clubs = gmClubs().slice();
    if (gmLie() === 'fringe') clubs.unshift('Putter');
    return `<label class="gm-clubsel"><span class="sr">Club</span><select data-change="gm-club">${clubs.map((c) => {
      const p = gm.pools[c];
      return `<option value="${esc(c)}"${c === gm.club ? ' selected' : ''}>${esc(c)}${p ? ` · ${Math.round(GM.planYds(p) * air)}` : ''}</option>`;
    }).join('')}</select></label>`;
  }
  function gmMeterHtml(kind) {
    return `<div class="gm-meter" id="gmMeter" role="button" tabindex="0" data-kind="${kind}">
      <div class="gm-track" aria-hidden="true"><span class="gm-zone"></span><span class="gm-line"></span><span class="gm-target"></span><span class="gm-fill"></span><span class="gm-needle"></span></div>
      <div class="gm-ticks" aria-hidden="true">${kind === 'putt' ? '<span class="l">Short</span><span class="r">Long</span>'
        : `<span class="c" style="left:${gmPct('swing', 0)}%">Line</span><span class="r">${GM.ownStroke(gmShotType()) ? 'Full chip' : 'Full swing'}</span>`}</div>
      <p class="gm-meter-text"></p>
    </div>`;
  }
  function gmLiveHtml() {
    const lie = gmLie(), f = GM.LIE[lie], dir = ui.game.dir;
    const lieNote = f && f.dist < 1 ? ` From the ${lie === 'trees' ? 'trees it’s a low punch, about 40%' : lie === 'bunker' ? 'sand it goes about 20%' : 'rough it goes about 10%'} shorter than on the range.` : '';
    const typed = `<p class="hint">Hit your ${esc(C.clubName(gm.club, gmD().clubs).toLowerCase())} at the range, then type in what the screen shows.${lieNote}</p>
      <div class="grid2">
        <div class="field"><label for="gmCarry">Carry (yds)</label><input id="gmCarry" type="number" inputmode="decimal" min="1"></div>
        <div class="field"><label for="gmTotal">Total (yds)</label><input id="gmTotal" type="number" inputmode="decimal" placeholder="if shown"></div>
      </div>
      <div class="field"><label for="gmOff">Offline (ft)</label><input id="gmOff" type="number" inputmode="decimal" placeholder="0 if straight"></div>
      <div class="seg" role="group" aria-label="Offline direction">
        <button type="button" data-action="gm-dir" data-dir="L" aria-pressed="${dir === 'L'}">◀ Left</button>
        <button type="button" data-action="gm-dir" data-dir="R" aria-pressed="${dir === 'R'}">Right ▶</button>
      </div>
      <button type="button" class="btn block" data-action="gm-live">Play this shot</button>`;
    // While the screen is being read, typing a shot in is still there, folded away.
    return `<div class="gm-live">${lvHtml()}${lvOn() ? `${lieNote ? `<p class="hint">${esc(lieNote.trim())}</p>` : ''}<details class="more gm-lv-type"><summary>Type a shot in instead</summary>${typed}</details>` : typed}</div>`;
  }
  // The controls: where the shot is hit (the swing pad, the meter or the range form)
  // right under the map, then the message about the last shot, then the clubs, the aim
  // and the way to play.
  function gmControls() {
    const hit = $('.gm-hit', gm.box), box = $('.gm-controls', gm.box);
    if (!box || !hit) return;
    const turned = gm.turned, fresh = !gm.busy && gmLayout();
    gmStatus();
    gmControlsNow(hit, box);
    if (fresh) { gmDraw(); if (turned && gm.g3) gmScrollTop(); }   // (a new size starts blank)
  }
  function gmControlsNow(hit, box) {
    if (gm.pad && gm.pad.raf) cancelAnimationFrame(gm.pad.raf);
    gm.meter = null;
    gm.meterEl = null;
    gm.pad = null;
    if (gm.phase === 'holed') {
      const card = gm.card, r = gm.round, t = GM.totals(r), nxt = r.cards[r.idx + 1];
      const name = card.picked ? 'Picked up' : GM.scoreName(card.score, card.par);
      const tm = gm.who ? tgMatch(gm.st) : null, up = tm ? tgCurrent(tm) : null;
      const go = gm.who ? (up ? `Pass the phone to ${esc(up.name)}` : `See hole ${card.n}’s scores`) : nxt ? `Next: hole ${nxt.n}` : 'See your round';
      hit.innerHTML = '';
      box.innerHTML = `<div class="gm-done"><span class="big">${esc(name)}</span>
        <span class="s">${card.picked ? `Double par: ${card.score}` : plural(card.score, 'stroke')} on hole ${card.n} · ${GM.toParText(t.toPar)} after ${plural(t.played, 'hole')}</span>
        ${gmSwingSummary(card.shots, 'this hole')}
        <button type="button" class="btn block" data-action="gm-next">${go}</button></div>`;
      $('[data-action="gm-pickup"]', gm.box).disabled = true;
      lvAfterControls();
      return;
    }
    $('[data-action="gm-pickup"]', gm.box).disabled = false;
    const real = gm.round.mode === 'swing', noPools = !Object.keys(gm.pools).length;
    const modes = `<div class="seg gm-modes" role="group" aria-label="How to play the shot">${GM_MODES.map(([v, l]) =>
      `<button type="button" data-action="gm-mode" data-v="${v}" aria-pressed="${gm.round.mode === v}"${v !== 'live' && noPools ? ' disabled' : ''}>${l}</button>`).join('')}</div>`;
    if (gm.phase === 'putt') {
      const ft = GM.dist(gm.ball, gm.pin) * 3;
      const chips = gmLie() === 'fringe' ? `<div class="gm-label"><span>Club</span><span class="sg">Putt it, or chip with a club</span></div>${gmClubChips()}` : '';
      const label = gm.over ? '' : `<div class="gm-label"><span>Putter · ${gmFtText(ft)}</span></div>`;
      hit.innerHTML = ft <= GM.TAP_IN
        ? `${label}<div class="gm-tap"><button type="button" class="btn block" data-action="gm-tapin">Tap it in</button></div>`
        : real ? label + gmPadHtml('putt')
          : `<div class="gm-label"><span>Putter · ${gmFtText(ft)}</span><span class="sg">Stop on the yellow line</span></div>${gmMeterHtml('putt')}`;
      box.innerHTML = chips + modes;
      if (ft > GM.TAP_IN) { if (real) gmPadSetup('putt'); else gmMeterSetup('putt'); }
      lvAfterControls();
      return;
    }
    const sugg = gm.suggClub || gmSuggest();
    // (on the 3D picture's map from above he picks a spot; he swings from behind the ball)
    const onMap = gm.tall && !gm.over;
    hit.innerHTML = onMap ? '<p class="note gm-onmap">Tap where you want to aim, then tap <b>Behind the ball</b> to swing.</p>'
      : gm.round.mode === 'live' ? gmLiveHtml() : real ? gmPadHtml('swing') : gmMeterHtml('swing');
    box.innerHTML = `<div class="gm-label"><span>Club</span>${sugg ? `<span class="sg">Suggested: ${esc(C.clubName(sugg, gmD().clubs).toLowerCase())}</span>` : ''}</div>
      ${gmClubChips()}
      ${gmShotChips()}
      <div class="gm-aimrow">
        <button type="button" class="btn small ghost" data-action="gm-nudge" data-d="-1" aria-label="Aim a little left">◀</button>
        <p class="gm-aimtext" aria-live="polite"></p>
        <button type="button" class="btn small ghost" data-action="gm-nudge" data-d="1" aria-label="Aim a little right">▶</button>
      </div>
      ${modes}`;
    if (onMap) { /* no pad */ } else if (real) gmPadSetup('swing'); else if (gm.round.mode !== 'live') gmMeterSetup('swing');
    gmAimText();
    lvThumb();
    lvAfterControls();
  }
  // A swing (or a putt) that's under way: nothing else changes until it's hit.
  function gmSwinging() { return !!gm && ((gm.meter && gm.meter.phase !== 'ready') || (gm.pad && gm.pad.phase === 'swing') || (!!gmMo && gmMo.phase === 'swing')); }
  function gmAimText() {
    const el = $('.gm-aimtext', gm.box);
    if (!el) return;
    const aim = gmAimPoint(), d = GM.dist(gm.ball, aim), pool = gm.pools[gm.club];
    const atPin = GM.dist(aim, gm.pin) < 1.5, rise = gmRise(aim), plays = gmPlays(aim);
    // The climb to the spot, when it's worth a club's thought: "plays 163, 21 ft uphill". Every
    // number here is in yards on this course: up a mountain, the club numbers allow for the
    // thin air (gmClubChips), so the climb is all "plays" is about.
    const air = gm.H.air || 1;
    const climb = Math.abs(rise) >= 1.5 ? `plays ${Math.round(plays * air)}, ${Math.round(Math.abs(rise) * 3)} ft ${rise > 0 ? 'uphill' : 'downhill'}` : '';
    let sub = '';
    if (gm.round.mode === 'live') sub = pool ? `Your ${C.clubName(gm.club, gmD().clubs).toLowerCase()} usually goes about ${Math.round(GM.planYds(pool) * air)}` : `Tap the ${gmEye() ? 'view' : 'map'} to aim`;
    else if (pool) {
      const type = gmShotType(), sc = GM.strokeScale(type, pool), p = GM.strokeFor(pool, plays, gmLie(), type), full = gmReach(gm.club) * (type === 'normal' ? 1 : GM.planReach(type, pool)) * sc;
      const what = GM.ownStroke(type) ? GM.SHOTS[type].name.toLowerCase() + ' stroke' : 'swing';
      // Out of reach only when it's the pin or a spot he picked: the spot the game picks is
      // within a normal full swing, and a shot that goes shorter (a fade, a high one) just
      // comes up a little short of it. 3 yds short is still in reach, as for the suggested club.
      sub = plays > full + 3 && (gm.aim || atPin) ? `Out of reach: a full ${what} goes about ${Math.round(full * air)}` : p >= 0.97 ? `A full ${what}` : `About ${/^(8\d?|11|18)$/.test(String(Math.round(p * 100))) ? 'an' : 'a'} ${Math.round(p * 100)}% ${what}`;
    }
    el.innerHTML = `Aiming ${gmYds(d)}${atPin ? ' at the pin' : ''}${climb ? `<span class="s">${esc(climb)}</span>` : ''}<span class="s">${esc(sub)}</span>`;
    if (gm.meter && gm.meter.kind === 'swing' && gm.meter.phase === 'ready') gmMeterSetup('swing');
    if (gm.pad && gm.pad.kind === 'swing' && gm.pad.phase !== 'swing') { gm.pad.target = gmPadTarget('swing'); gmPadDraw(); }
  }
  function gmMsg(title, line, sub, kind) {
    const el = $('.gm-msg', gm.box);
    if (!el) return;
    el.className = 'gm-msg' + (kind ? ' ' + kind : '');
    el.innerHTML = `<span class="t">${esc(title)}</span>${line ? `<span>${esc(line)}</span>` : ''}${sub ? `<span class="s">${esc(sub)}</span>` : ''}`;
    el.hidden = false;
  }
  // The same with a swing report (already made safe) under it.
  function gmMsgHtml(title, line, html, kind) {
    const el = $('.gm-msg', gm.box);
    if (!el) return;
    el.className = 'gm-msg' + (kind ? ' ' + kind : '');
    el.innerHTML = `<span class="t">${esc(title)}</span>${line ? `<span>${esc(line)}</span>` : ''}${html || ''}`;
    el.hidden = false;
  }

  // ----- The meters -----
  function gmSwingCfg() { return gm.round.easy ? GM.METER.easy : GM.METER.normal; }
  function gmPuttCfg() { return gm.round.easy ? GM.PUTT.easy : GM.PUTT.normal; }
  function gmPct(kind, pos) { return kind === 'putt' ? gmClamp(pos / GM_PUTT_END, 0, 1) * 100 : gmClamp((pos - GM_POS0) / (1 - GM_POS0), 0, 1) * 100; }
  function gmMeterSetup(kind) {
    const el = $('#gmMeter', gm.box);
    if (!el) return;
    const old = gm.meter && gm.meter.kind === kind && gm.meter.phase !== 'ready' ? gm.meter : null;
    const m = old || { kind, phase: 'ready', t0: 0, t1: 0, power: 0, raf: 0 };
    if (kind === 'swing') {
      const cfg = gmSwingCfg(), pool = gm.pools[gm.club];
      m.target = pool ? GM.strokeFor(pool, gmPlays(gmAimPoint()), gmLie(), gmShotType()) : 1;
      m.win = cfg.win;
      if (m.phase === 'ready') m.backT = GM.meterBackTime(m.target, gm.round.easy);
      const z0 = gmPct('swing', -cfg.win), z1 = gmPct('swing', cfg.win);
      $('.gm-zone', el).style.left = z0 + '%';
      $('.gm-zone', el).style.width = (z1 - z0) + '%';
      $('.gm-line', el).style.left = gmPct('swing', 0) + '%';
      $('.gm-target', el).style.left = gmPct('swing', m.target) + '%';
      $('.gm-target', el).hidden = m.target >= 0.97;
    } else {
      const cfg = gmPuttCfg(), ft = GM.dist(gm.ball, gm.pin) * 3;
      m.target = GM.puttTarget(ft);
      m.win = cfg.win;
      if (m.phase === 'ready') m.sweep = GM.puttSweep(m.target, gm.round.easy);
      const z0 = gmPct('putt', m.target - cfg.win), z1 = gmPct('putt', m.target + cfg.win);
      $('.gm-zone', el).style.left = z0 + '%';
      $('.gm-zone', el).style.width = (z1 - z0) + '%';
      $('.gm-line', el).style.left = gmPct('putt', m.target) + '%';
      $('.gm-target', el).hidden = true;
    }
    gm.meter = m;
    gm.meterEl = el;
    if (!el.dataset.bound) {
      el.dataset.bound = '1';
      el.addEventListener('pointerdown', (e) => { if (e.button > 0) return; e.preventDefault(); gmTap(e.timeStamp); });
      el.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); gmTap(); } });
    }
    gmMeterPaint(m.phase === 'ready' ? 0 : m.power);
    gmMeterText();
  }
  function gmMeterText(word) {
    const m = gm.meter, el = gm.meterEl;
    if (!m || !el) return;
    if (word) m.word = word;
    const txt = (m.phase === 'done' && m.word) || (m.kind === 'putt' ? (m.phase === 'run' ? 'Tap on the yellow line!' : 'Tap to start the putt')
      : m.phase === 'back' ? 'Tap to set the power' + (m.target < 0.97 ? ' (the white line)' : '') : m.phase === 'down' ? 'Tap on the yellow line!' : 'Tap to start your swing');
    $('.gm-meter-text', el).textContent = txt;
    el.setAttribute('aria-label', `${m.kind === 'putt' ? 'Putting' : 'Swing'} meter. ${txt}`);
    el.classList.toggle('off', !!gm.busy || m.phase === 'done');
  }
  function gmMeterPaint(pos) {
    const m = gm.meter, el = gm.meterEl;
    if (!m || !el) return;
    $('.gm-needle', el).style.left = gmPct(m.kind, pos) + '%';
    const fill = $('.gm-fill', el);
    if (m.kind === 'swing') {
      const a = gmPct('swing', 0), top = m.phase === 'down' || m.phase === 'done' ? m.power : Math.max(0, pos);
      fill.style.left = a + '%';
      fill.style.width = Math.max(0, gmPct('swing', top) - a) + '%';
    } else {
      fill.style.left = '0%';
      fill.style.width = gmPct('putt', Math.max(0, pos)) + '%';
    }
  }
  // The downswing comes back a little slower after a short backswing, so a chip can
  // still be timed (GolfGame.meterDownSpeed).
  function gmDownSpeed(m) { return GM.meterDownSpeed(m.power, gm.round.easy); }
  function gmBackT(m) { return m.backT || gmSwingCfg().back; }
  function gmSweep(m) { return m.sweep || gmPuttCfg().sweep; }
  function gmMeterLoop() {
    const m = gm && gm.meter;
    if (!m) return;
    m.raf = 0;
    const now = performance.now();
    if (m.kind === 'swing') {
      const cfg = gmSwingCfg();
      if (m.phase === 'back') {
        const pos = (now - m.t0) / 1000 / gmBackT(m);
        if (pos >= 1) { Object.assign(m, { power: 1, phase: 'down', t1: m.t0 + gmBackT(m) * 1000 }); gmMeterText(); } else gmMeterPaint(pos);
      }
      if (m.phase === 'down') {
        const pos = m.power - (now - m.t1) / 1000 * gmDownSpeed(m);
        if (pos <= cfg.end) { gmMeterPaint(cfg.end); gmSwingDone(cfg.end); return; }
        gmMeterPaint(pos);
      }
    } else if (m.phase === 'run') {
      const pos = (now - m.t0) / 1000 / gmSweep(m);
      if (pos >= GM_PUTT_END) { gmMeterPaint(GM_PUTT_END); gmPuttDone(GM_PUTT_END); return; }
      gmMeterPaint(pos);
    }
    if (m.phase === 'back' || m.phase === 'down' || m.phase === 'run') m.raf = requestAnimationFrame(gmMeterLoop);
  }
  // A tap on the meter, timed by the tap itself rather than the last frame drawn.
  function gmTap(ts) {
    if (gm && gm.intro) { gm.intro.end(); return; }   // a tap during a hole's intro skips it
    if (!gm || gm.busy || !gm.meter) return;
    const m = gm.meter, pn = performance.now(), now = typeof ts === 'number' && ts > pn - 1000 && ts <= pn + 5 ? ts : pn;
    if (m.kind === 'swing') {
      if (!gm.pools[gm.club]) { toast('No range shots with this club yet. Play it from the range.'); return; }
      if (m.phase === 'ready') { Object.assign(m, { phase: 'back', t0: now }); gmMeterText(); m.raf = m.raf || requestAnimationFrame(gmMeterLoop); }
      else if (m.phase === 'back') { Object.assign(m, { power: gmClamp((now - m.t0) / 1000 / gmBackT(m), 0.03, 1), phase: 'down', t1: now }); gmMeterText(); }
      else if (m.phase === 'down') { const pos = m.power - (now - m.t1) / 1000 * gmDownSpeed(m); gmMeterPaint(pos); gmSwingDone(pos); }
    } else if (m.phase === 'ready') { Object.assign(m, { phase: 'run', t0: now }); gmMeterText(); m.raf = m.raf || requestAnimationFrame(gmMeterLoop); }
    else if (m.phase === 'run') { const pos = (now - m.t0) / 1000 / gmSweep(m); gmMeterPaint(pos); gmPuttDone(pos); }
  }
  function gmMeterStop() {
    const m = gm.meter;
    if (m && m.raf) cancelAnimationFrame(m.raf);
    if (m) Object.assign(m, { raf: 0, phase: 'done' });
  }
  // A swing (or a putt) that's under way stops if the page goes to the background.
  function gmMeterReset() {
    if (gm && gm.pad && gm.pad.phase === 'swing') gmPadCancel();
    if (!gm || !gm.meter || gm.busy) return;
    if (gm.meter.raf) cancelAnimationFrame(gm.meter.raf);
    gm.meter = null;
    gmMeterSetup(gm.phase === 'putt' ? 'putt' : 'swing');
  }
  function gmRnd() { return FL.rng((Math.random() * 4294967296) >>> 0); }

  // ----- The swing pad: a real swing -----
  // The ball seen from above, with the target straight up the dashed line. He puts a
  // thumb on it, drags down for the backswing (the marks show a quarter, half, three
  // quarters and full; red past full) and swipes up through the ball. His finger leaves
  // a trail, white going back and gold coming through, and once he turns at the top a
  // gold ring rises to the ball at the pace of a perfect tempo, so he can see if he beat
  // it (quick) or lagged it (slow). GolfGame.readSwing reads the swipe when it's a little
  // past the ball. The trail stays, with its tempo, until his next swing. For a putt the
  // marks are how far it rolls, and the gold line is this putt.
  const GM_PAD = { h: 214, y0: 54, full: 120, ball: 30, follow: 26, after: 0.12, topGap: 6, maxT: 8 };
  const GM_PUTT_TICKS = [10, 20, 30, 45];
  const GM_PAD_FONT = "'Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
  function gmPadHtml(kind) {
    const putt = kind === 'putt', mo = gmMo && gmMo.on;
    const label = mo ? (putt ? 'Putting with the phone: hold still, then make your stroke' : 'Swinging the phone: hold still, then swing')
      : putt ? 'Putting pad: drag down from the ball for the backstroke, then stroke up through it' : 'Swing pad: drag down from the ball for the backswing, then swipe up through it';
    return `<div class="gm-pad${mo ? ' mo' : ''}${gm.over ? ' over' : ''}" id="gmPad" data-kind="${kind}" tabindex="0" role="group" aria-label="${label}">
      <canvas class="gm-pad-c" aria-hidden="true"></canvas>${gm.over && (!putt || gmLie() === 'fringe') ? gmClubSel() : ''}
      <div class="gm-pad-row"><p class="gm-pad-text" aria-live="polite"></p>
        <button type="button" class="gm-practice" data-action="gm-practice" aria-pressed="${!!ui.game.practice}" aria-label="${putt ? 'Practice stroke: one that doesn’t count' : 'Practice swing: one that doesn’t count'}">Practice</button></div>
      ${gmMotionHtml(kind)}
    </div>`;
  }
  // ----- Swinging the phone -----
  // He holds the phone like a grip, the screen facing the target like the clubface, and
  // swings it (GolfGame.readMotion reads its gyroscope). It's offered on phones and
  // tablets, after a word on safety, and he can go back to the pad any time. The state
  // lives here, not on the round, so it carries on from shot to shot and hole to hole.
  let gmMo = null;
  function gmMotionAvail() {
    return typeof window !== 'undefined' && typeof window.DeviceMotionEvent !== 'undefined'
      && ((navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches));
  }
  // Before every shot with the phone, a ready check: his grip and the screen, the space round
  // him, a smooth swing. Its "I'm ready" starts watching for the swing (the first time, the
  // fuller check also asks the phone for its motion), so it's one tap a shot. While it's
  // watching, Cancel stops it; after the shot, a miss or a cancel, the check comes back.
  function gmMotionHtml(kind) {
    if (!gmMotionAvail()) return '';
    const putt = kind === 'putt', first = !!(gmMo && gmMo.ask);
    if (first || (gmMo && gmMo.on && !gmMotionArmed())) {
      const items = first
        ? ['Hold it in both hands like the grip of a club, the screen facing the target like the clubface, and hold on tight. A case with a wrist strap helps.',
          'Make sure no one is near you and there’s nothing you could hit.',
          'Swing smoothly, not hard. It reads how far back you go, your tempo and where the screen faces at impact, not your speed: a half-speed swing is plenty.']
        : ['Both hands on it, the screen to the target, holding tight', 'No one near you, nothing you could hit', putt ? 'A smooth stroke' : 'Smooth, not hard'];
      const title = first ? 'Before you swing the phone' : putt ? 'Before you putt' : 'Before you swing';
      return `<div class="gm-mo" id="gmMo"><div class="gm-mo-ask${first ? '' : ' each'}" role="group" aria-label="${title}">
        <p class="t">${title}</p>
        <ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>
        <div class="gm-mo-btns"><button type="button" class="gm-practice on gm-mo-arm" data-action="${first ? 'gm-motion-go' : 'gm-motion-arm'}">I’m ready</button>
          <button type="button" class="gm-practice" data-action="${first ? 'gm-motion-no' : 'gm-motion'}">${first ? 'Not now' : 'Use the pad'}</button></div>
      </div></div>`;
    }
    return gmMo && gmMo.on
      ? `<div class="gm-mo" id="gmMo"><div class="gm-mo-row"><button type="button" class="gm-practice on gm-mo-arm" data-action="gm-motion-arm" aria-pressed="true">Cancel</button>
          <button type="button" class="gm-practice" data-action="gm-motion">Use the pad</button></div></div>`
      : '<div class="gm-mo" id="gmMo"><div class="gm-mo-row"><p class="gm-mo-safe">Or hold your phone like a club and swing it.</p><button type="button" class="gm-practice" data-action="gm-motion">Swing the phone</button></div></div>';
  }
  // Nothing he does with the phone counts until he's set up and taps I'm ready on the ready
  // check: then it lets him get set (GM_MO.set s, turning the screen to the target and
  // taking his grip), waits for him to keep still, and beeps (and buzzes, where the phone
  // can) for him to swing, as he can't see the screen at address. One swing a tap: after
  // it, a miss, or GM_MO.timeout s without a swing, the ready check comes back.
  const GM_MO = { set: 1.5, timeout: 30 };
  function gmMotionArmed() { return !!gmMo && gmMo.on && /^(set|wait|ready|swing)$/.test(gmMo.phase || ''); }
  // The ready check, or Cancel while it's watching, drawn again under the pad.
  function gmMotionButtons() {
    const p = gm && gm.pad, box = p && $('#gmMo', p.el);
    if (!box) return;
    const had = box.contains(document.activeElement), tmp = document.createElement('div');
    tmp.innerHTML = gmMotionHtml(p.kind);
    if (!tmp.firstElementChild) return;
    box.replaceWith(tmp.firstElementChild);
    if (had) { const b = $('#gmMo .gm-mo-arm', p.el); if (b) b.focus({ preventScroll: true }); }
  }
  // He's ready: watch for the swing (get set, keep still, the beep, then the swing).
  function gmMotionArm() {
    if (!gm || gm.busy || !gmMo || !gmMo.on) return;
    if (gm.pad && gm.pad.kind === 'swing' && !gm.pools[gm.club]) { toast('No range shots with this club yet. Play it from the range.'); return; }
    gmBeepInit();
    Object.assign(gmMo, { phase: 'set', setUntil: null, armedAt: null, buf: [], samples: [], stillSince: null, movingSince: null, word: '', miss: '' });
    gmMotionButtons();
    gmMotionText();
    gmPadDraw();
  }
  // Back to waiting for a tap on Ready, saying why if there's a reason.
  function gmMotionIdle(miss) {
    if (!gmMo) return;
    Object.assign(gmMo, { phase: 'idle', buf: [], samples: [], stillSince: null, movingSince: null, setUntil: null, armedAt: null, theta: 0, miss: miss || '' });
    gmMotionButtons();
    gmMotionText();
    gmPadDraw();
  }
  // The beep that says "swing", made with the tap on Ready (a page can only start sound
  // from a tap).
  let gmAudio = null;
  function gmBeepInit() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      gmAudio = gmAudio || new AC();
      if (gmAudio.state === 'suspended') gmAudio.resume();
    } catch (err) { gmAudio = null; }
  }
  function gmBeep() {
    try { if (navigator.vibrate) navigator.vibrate(40); } catch (err) { /* no vibration here */ }
    if (!gmAudio) return;
    try {
      const t0 = gmAudio.currentTime, o = gmAudio.createOscillator(), g = gmAudio.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.2, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      o.connect(g);
      g.connect(gmAudio.destination);
      o.start(t0);
      o.stop(t0 + 0.18);
    } catch (err) { /* no sound here */ }
  }
  const GM_MO_WHY = {
    noThrough: 'Swing back down through the ball to hit it.',
    noBack: 'Take the phone back further, then swing through.',
    still: 'Hold still, then swing.',
    tooFast: 'Too quick for the phone to follow: swing a little gentler.',
    long: 'That took too long.',
    idle: 'No swing for a while, so it stopped watching.'
  };
  // Asking for the motion has to happen right in the tap (iPhones ask the player first).
  // arm: he's just said he's ready, so start watching for the swing straight away.
  function gmMotionStart(arm) {
    const go = () => {
      gmMo = { on: true, phase: 'idle', buf: [], samples: [], stillSince: null, theta: 0, got: false, word: '' };
      window.addEventListener('devicemotion', gmMotionEvent);
      setTimeout(() => {
        if (gmMo && gmMo.on && !gmMo.got) { gmMotionStop(); toast('This phone isn’t sharing its motion with the page. Swipe on the pad instead.'); }
      }, 2000);
      if (gm) gmControls();
      if (arm) gmMotionArm();
    };
    const DM = window.DeviceMotionEvent;
    if (DM && typeof DM.requestPermission === 'function') {
      DM.requestPermission().then((r) => {
        if (r === 'granted') go();
        else { gmMo = null; if (gm) gmControls(); toast('Motion wasn’t allowed. To swing the phone, allow motion for this site in the browser’s settings (on an iPhone, Motion & Orientation Access), then try again.'); }
      }).catch(() => { gmMo = null; if (gm) gmControls(); toast('The phone wouldn’t share its motion. Swipe on the pad instead.'); });
    } else go();
  }
  function gmMotionStop() {
    window.removeEventListener('devicemotion', gmMotionEvent);
    gmMo = null;
    if (gm) gmControls();
  }
  function gmMotionText(word) {
    const p = gm && gm.pad;
    if (!p || !gmMo || !gmMo.on) return;
    if (word != null) gmMo.word = word;
    const putt = p.kind === 'putt', cue = GM.motionCue(Math.min(1, p.target), putt), ph = gmMo.phase, go = 'I’m ready';
    const txt = ph === 'swing' ? '…'
      : ph === 'set' ? 'Get set: grip it, the screen facing the target, then keep still.'
        : ph === 'wait' ? 'Keep still…'
          : ph === 'ready' ? `${putt ? 'Putt' : 'Swing'}! This one wants ${cue}.`
            : gmMo.word ? gmMo.word
              : gmMo.miss ? `${gmMo.miss} Set up again, then tap ${go}.`
                : `${ui.game.practice ? (putt ? 'Practice stroke. ' : 'Practice swing. ') : ''}This one wants ${cue}. Set up to the ball, then tap ${go}.`;
    const t = $('.gm-pad-text', p.el);
    if (t && t.textContent !== txt) t.textContent = txt;
    p.el.classList.toggle('off', !!gm.busy);
  }
  function gmMotionEvent(e) {
    const mo = gmMo;
    if (!mo || !mo.on) { window.removeEventListener('devicemotion', gmMotionEvent); return; }
    const r = e.rotationRate;
    if (!r || r.alpha == null || r.beta == null || r.gamma == null) return;
    mo.got = true;
    if (mo.phase === 'idle') return;  // not set up yet: nothing he does counts
    const p = gm && gm.pad, t = e.timeStamp / 1000;
    if (!p || gm.busy || (gm.phase !== 'aim' && gm.phase !== 'putt') || (p.kind === 'swing' && !gm.pools[gm.club])) { gmMotionIdle(''); return; }
    // Just tapped Ready: let him get set, then wait for him to keep still.
    if (mo.phase === 'set') {
      if (mo.setUntil == null) Object.assign(mo, { setUntil: t + GM_MO.set, armedAt: t });
      if (t < mo.setUntil) return;
      Object.assign(mo, { phase: 'wait', stillSince: null, buf: [] });
      gmMotionText();
      gmPadDraw();
    }
    if (mo.phase !== 'swing' && t - mo.armedAt > GM_MO.timeout) { gmMotionIdle(GM_MO_WHY.idle); return; }
    const g = e.accelerationIncludingGravity, smp = { t, w: [r.beta, r.gamma, r.alpha] };
    if (g && g.x != null) smp.g = [g.x, g.y, g.z];
    const putt = p.kind === 'putt', rate = Math.hypot(r.alpha, r.beta, r.gamma), M = GM.MOTION;
    const still = putt ? M.stillPutt : M.still, start = putt ? M.startPutt : M.start;
    if (mo.phase === 'wait' || mo.phase === 'ready') {
      mo.buf.push(smp);
      while (mo.buf.length > 2 && t - mo.buf[0].t > 0.5) mo.buf.shift();
      if (mo.phase === 'ready') {
        // Ready: a turn past `start` is the swing (the slow first inches of the takeaway
        // are kept, from the buffer); stirring that never gets there is only fidgeting,
        // and after half a second of it he has to settle again.
        if (rate > start) {
          Object.assign(mo, { phase: 'swing', samples: mo.buf.slice(), began: t, word: '', miss: '', movingSince: null });
          gm.lastSwing = null;
          gmMotionText();
          return;
        }
        if (rate < still) mo.movingSince = null;
        else if (mo.movingSince == null) mo.movingSince = t;
        else if (t - mo.movingSince > 0.5) { Object.assign(mo, { phase: 'wait', stillSince: null, movingSince: null }); gmMotionText(); gmPadDraw(); }
        return;
      }
      if (rate < still) { if (mo.stillSince == null) mo.stillSince = t; } else mo.stillSince = null;
      if (mo.stillSince != null && t - mo.stillSince >= 0.5) { mo.phase = 'ready'; gmBeep(); gmMotionText(''); gmPadDraw(); }
      return;
    }
    if (mo.phase !== 'swing') return;
    mo.samples.push(smp);
    const sw = GM.readMotion(mo.samples, { putt, hand: gmHand() });
    mo.theta = sw.theta || 0;
    if (!mo.drawing) { mo.drawing = true; requestAnimationFrame(() => { if (gmMo) { gmMo.drawing = false; gmPadDraw(); } }); }
    if (sw.ok && t - sw.tImpact >= 0.25) { gmMotionFinish(sw); return; }
    if (!sw.ok && (sw.why === 'tooFast' || t - mo.began > GM_PAD.maxT)) gmMotionMiss(sw.why === 'tooFast' ? 'tooFast' : 'long');
    // Stopped again without coming through: not a swing.
    else if (!sw.ok && rate < still && t - mo.began > 0.6) {
      const quiet = mo.samples.slice(-8).every((q) => Math.hypot(q.w[0], q.w[1], q.w[2]) < still);
      if (quiet) gmMotionMiss(sw.why === 'noThrough' ? 'noThrough' : 'noBack');
    }
  }
  // A swing that couldn't be read: what went wrong, said until he taps Ready again.
  function gmMotionMiss(why) {
    gmMo.word = '';
    gmMotionIdle(GM_MO_WHY[why] || GM_MO_WHY.still);
  }
  function gmMotionFinish(sw) {
    const p = gm.pad, putt = p.kind === 'putt';
    Object.assign(gmMo, { phase: 'idle', buf: [], samples: [], stillSince: null, setUntil: null, armedAt: null, word: '', miss: '' });
    gmMotionButtons();
    p.last = gm.lastSwing = { samples: null, sw, kind: p.kind, word: '', motion: true, theta: sw.turn };
    ui.game.shown = true;
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* no vibration here */ }
    if (ui.game.practice) { gmPractice(sw); return; }
    if (putt) gmRealPutt(sw); else gmRealSwing(sw);
  }
  // The dial: the swing seen from in front, the ball at the bottom and the club going back
  // round (clockwise for a right-hander), with quarters, full and past full, a gold line
  // for this shot, and the club where the phone is (or where the last swing turned).
  function gmMotionDraw(p) {
    const c = p.ctx, w = p.w, h = p.h, putt = p.kind === 'putt', M = GM.MOTION, full = putt ? M.puttFull : M.full;
    const cx = w / 2, cy = 98, R = 68, dir = gmHand() === 'L' ? -1 : 1;
    // a turn of th (° of the phone) to a point on the dial: 240° of dial is a full one
    const at = (th, r) => { const a = (th * 240 / full) * Math.PI / 180; return [cx - dir * Math.sin(a) * r, cy + Math.cos(a) * r]; };
    c.clearRect(0, 0, w, h);
    c.lineCap = 'round';
    c.textBaseline = 'middle';
    c.font = '650 15px ' + GM_PAD_FONT;
    // the arc of the backswing, and past full in red
    const arc = (a0, a1, col, lw) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); for (let k = 0; k <= 40; k++) { const q = at(a0 + (a1 - a0) * k / 40, R); if (k) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); } c.stroke(); };
    arc(0, full, 'rgba(255,255,255,0.28)', 6);
    arc(full * 1.02, full * 1.3, 'rgba(232,70,58,0.5)', 6);
    const marks = putt ? GM_PUTT_TICKS.map((ft) => [gmPuttTickDepth(ft), ft + ' ft']) : [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, 'Full']];
    c.fillStyle = 'rgba(255,255,255,0.88)';
    marks.forEach(([d, label]) => {
      if (d > 1.3) return;
      const a = at(d * full, R - 8), b = at(d * full, R + 8), q = at(d * full, R + 21);
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      c.textAlign = 'center'; c.fillText(label, q[0], q[1]);
    });
    // the ball, the target line for this shot, and the club
    c.fillStyle = '#ffffff';
    const ball = at(0, R + 4);
    c.beginPath(); c.arc(ball[0], ball[1], 6, 0, Math.PI * 2); c.fill();
    const tg = at(Math.min(1.3, p.target) * full, R + 10);
    c.setLineDash([7, 5]); c.strokeStyle = '#f2c94c'; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(tg[0], tg[1]); c.stroke(); c.setLineDash([]);
    const mo = gmMo, live = mo && mo.phase === 'swing', last = gm.lastSwing && gm.lastSwing.motion && gm.lastSwing.kind === p.kind ? gm.lastSwing : null;
    const th = live ? Math.max(-full * 0.6, mo.theta) : last ? last.theta : 0, head = at(th, R - 6);
    c.strokeStyle = live || !last ? '#ffffff' : 'rgba(255,255,255,0.6)'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(head[0], head[1]); c.stroke();
    c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(cx, cy, 6, 0, Math.PI * 2); c.fill();
    if (last && !live && last.sw) {
      c.textAlign = 'center'; c.fillStyle = gmTempoColor(last.sw.tempo);
      c.fillText(`${GM.ratioText(last.sw.ratio)} · back ${Math.round(last.sw.depth * 100)}%`, cx, h - 14);
    }
    const word = mo && !live ? { set: 'Get set…', wait: 'Keep still…', ready: putt ? 'Putt!' : 'Swing!' }[mo.phase] : '';
    if (word) { c.textAlign = 'center'; c.fillStyle = mo.phase === 'ready' ? '#b9f2c9' : '#f2c94c'; c.clearRect(0, h - 28, w, 28); c.fillText(word, cx, h - 14); }
  }
  // How far back to drag for this shot: the swing it needs, or for a putt the backstroke
  // that rolls it a foot past.
  function gmPadTarget(kind) {
    if (kind === 'putt') return gmClamp(GM.puttDepth(GM.dist(gm.ball, gm.pin) * 3, gm.round.easy), 0.05, 1.25);
    const pool = gm.pools[gm.club];
    return pool ? GM.strokeFor(pool, gmPlays(gmAimPoint()), gmLie(), gmShotType()) : 1;
  }
  function gmPuttTickDepth(ft) { const c = GM.PUTT_SWING.normal; return Math.pow(ft / c.full, 1 / c.exp); }
  function gmPadSetup(kind) {
    const el = $('#gmPad', gm.box);
    if (gm.pad && gm.pad.raf) cancelAnimationFrame(gm.pad.raf);
    if (!el) return;
    const cv = $('.gm-pad-c', el), w = Math.max(200, Math.floor(cv.getBoundingClientRect().width || el.getBoundingClientRect().width)), h = GM_PAD.h;
    const dpr = Math.min(2, window.devicePixelRatio || 1), ctx = cv.getContext ? cv.getContext('2d') : null;
    if (!ctx) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const last = gm.lastSwing && gm.lastSwing.kind === kind ? gm.lastSwing : null;
    gm.pad = { kind, el, cv, ctx, w, h, x0: gm.over ? w / 2 : Math.round(w / 2), y0: GM_PAD.y0, full: GM_PAD.full, over: gm.over, dpr, phase: 'ready', samples: [], raf: 0, target: gmPadTarget(kind), word: last ? last.word : '', last };
    // Until his first swing, the pad shows how: a thumb going back and through at the
    // tempo it wants, three times (not when the phone asks for less motion).
    const pad = gm.pad;
    if (!REDUCED && !ui.game.shown && !last && !(gmMo && gmMo.on)) { pad.demo = { t0: performance.now(), y: null }; pad.raf = requestAnimationFrame((ts) => gmPadDemo(ts, pad)); }
    if (!el.dataset.bound) {
      el.dataset.bound = '1';
      cv.addEventListener('pointerdown', gmPadDown);
      cv.addEventListener('pointermove', gmPadMove);
      cv.addEventListener('pointerup', gmPadUp);
      cv.addEventListener('pointercancel', gmPadCancel);
      el.addEventListener('keydown', (e) => {
        if (e.target === el && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); toast('The swing pad needs a finger or a mouse. To play with the keys, choose Swing meter.'); }
      });
    }
    gmPadText();
    gmPadDraw();
  }
  function gmPadText(word) {
    const p = gm && gm.pad;
    if (!p) return;
    if (gmMo && gmMo.on) { gmMotionText(word); return; }
    if (word != null) p.word = word;
    const putt = p.kind === 'putt';
    const txt = (p.phase !== 'swing' && ui.game.practice) ? (putt ? 'Practice stroke: it won’t count.' : 'Practice swing: it won’t count.')
      : p.word || (putt ? 'Back to the gold line, then up through the ball.' : 'Drag down from the ball, then swipe up through it.');
    const t = $('.gm-pad-text', p.el);
    if (t.textContent !== txt) t.textContent = txt;
    p.el.classList.toggle('off', !!gm.busy);
  }
  // Tempo in a colour: green on it, gold a touch off, orange well off.
  function gmTempoColor(e) { const q = Math.abs(e); return q < 0.07 ? '#b9f2c9' : q < 0.15 ? '#f2c94c' : '#ffc2ad'; }
  function gmPadDraw(now) {
    const p = gm && gm.pad;
    if (!p) return;
    if (gmMo && gmMo.on) { gmMotionDraw(p); return; }
    const c = p.ctx, w = p.w, h = p.h, x0 = p.x0, y0 = p.y0, F = p.full, putt = p.kind === 'putt', live = p.phase === 'swing', over = p.over;
    c.shadowColor = 'transparent';
    c.clearRect(0, 0, w, h);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.textBaseline = 'middle';
    c.font = '650 16px ' + GM_PAD_FONT;
    // On the picture, a dark edge round everything written on it, so it reads on sunlit grass.
    const edge = (on) => { if (over) Object.assign(c, { shadowColor: on ? 'rgba(3,22,12,0.85)' : 'transparent', shadowBlur: on ? 4 * p.dpr : 0 }); };
    edge(true);
    // The target line, straight up (on the picture, the aim's line is, so only the way back).
    c.setLineDash([5, 7]);
    c.strokeStyle = over ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.32)';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(x0, over ? y0 + 26 : 18); c.lineTo(x0, h - 6); c.stroke();
    c.setLineDash([]);
    c.fillStyle = 'rgba(255,255,255,0.6)';
    if (!over) { c.beginPath(); c.moveTo(x0, 6); c.lineTo(x0 - 6, 17); c.lineTo(x0 + 6, 17); c.closePath(); c.fill(); }
    // Past full (red), the backswing marks, and how far back this shot wants.
    if (!putt) {
      const top = y0 + 1.02 * F, low = Math.min(h - (over ? 0 : 2), y0 + 1.32 * F);
      if (over) {
        const g = c.createLinearGradient(x0 - 80, 0, x0 + 80, 0);
        [[0, 0], [0.32, 0.42], [0.68, 0.42], [1, 0]].forEach(([at, a]) => g.addColorStop(at, `rgba(236,72,52,${a})`));
        edge(false);
        c.fillStyle = g;
        c.fillRect(x0 - 80, top, 160, low - top);
        edge(true);
      } else { c.fillStyle = 'rgba(232,70,58,0.24)'; c.fillRect(x0 - 64, top, 128, low - top); }
    }
    const chip = !putt && GM.ownStroke(gmShotType());
    const marks = putt ? GM_PUTT_TICKS.map((ft) => [gmPuttTickDepth(ft), ft + ' ft']) : [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, chip ? 'Full chip' : 'Full']];
    const tY = y0 + Math.min(1.3, p.target) * F, full = !putt && p.target >= 0.97;
    marks.forEach(([d, label]) => {
      const y = y0 + d * F, left = over && !putt && d === 1;   // (his club is in the right corner of the picture)
      if (y > h - 8 || (full && d === 1) || (left && y - tY < 19)) return;
      c.strokeStyle = over ? '#ffffff' : 'rgba(255,255,255,0.5)';
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(left ? x0 - 26 : x0 + 12, y); c.lineTo(left ? x0 - 12 : x0 + 26, y); c.stroke();
      c.fillStyle = over ? '#ffffff' : 'rgba(255,255,255,0.88)';
      c.textAlign = left ? 'right' : 'left';
      c.fillText(label, left ? x0 - 62 : x0 + 32, y);
    });
    if (!putt && y0 + 1.17 * F < h - 8) {
      c.fillStyle = over ? '#ffc9bf' : 'rgba(255,190,180,0.95)';
      c.textAlign = over ? 'right' : 'left';
      c.fillText('Over', over ? x0 - 62 : x0 + 32, y0 + (over ? 1.18 : 1.17) * F);
    }
    c.setLineDash([7, 5]);
    c.strokeStyle = '#f2c94c';
    c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(x0 - 56, tY); c.lineTo(x0 + 8, tY); c.stroke();
    c.setLineDash([]);
    c.textAlign = 'right';
    c.fillStyle = '#f2c94c';
    const tl = putt ? 'This putt' : full ? 'Full' : Math.round(p.target * 100) + '%';
    c.fillText(c.measureText(tl).width > x0 - 70 ? (putt ? 'Putt' : tl) : tl, x0 - 62, tY);
    // The swing: in progress, or the last one, fainter.
    const tr = live ? p.samples : p.last ? p.last.samples : null, iTop = live ? p.iMax : p.last ? p.last.iTop : 0;
    if (tr && tr.length > 1) {
      const sx = tr[0].x - x0, sy = tr[0].y - y0;
      const seg = (a, b, color, width) => {
        if (b <= a) return;
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        for (let i = a; i <= b; i++) { const q = tr[i]; if (i === a) c.moveTo(q.x - sx, q.y - sy); else c.lineTo(q.x - sx, q.y - sy); }
        c.stroke();
      };
      seg(0, Math.min(iTop, tr.length - 1), live ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.4)', 5);
      seg(Math.min(iTop, tr.length - 1), tr.length - 1, live ? '#f2c94c' : 'rgba(242,201,76,0.65)', 5);
      // The ring at a perfect tempo's pace, from the top to the ball.
      if (live && p.top) {
        const t = (now != null ? now : performance.now()) / 1000 - p.off;
        const u = (t - p.top.t) / Math.max(0.05, p.top.ideal), top = { x: p.top.x - sx, y: p.top.y - sy };
        const k = Math.pow(Math.min(1, Math.max(0, u)), 1.6), gx = top.x + (x0 - top.x) * k, gy = top.y + (y0 - top.y) * k;
        c.strokeStyle = '#f2c94c';
        c.lineWidth = 3;
        c.beginPath(); c.arc(gx, gy, 11, 0, 2 * Math.PI); c.stroke();
        if (u > 1) {
          const f = Math.min(1, (u - 1) * 3);
          c.strokeStyle = `rgba(242,201,76,${(1 - f).toFixed(2)})`;
          c.beginPath(); c.arc(x0, y0, 11 + 14 * f, 0, 2 * Math.PI); c.stroke();
        }
      }
      // After a swing: the line it came through on, and where it met the ball.
      if (!live && p.last && p.last.sw) {
        const sw = p.last.sw, a = sw.angle * Math.PI / 180, cx = sw.cross.x - sx, off = Math.abs(sw.angle) >= 3 ? '#ffc2ad' : 'rgba(255,255,255,0.95)';
        c.strokeStyle = off;
        c.lineWidth = 3;
        c.beginPath(); c.moveTo(cx - Math.sin(a) * 44, y0 + Math.cos(a) * 44); c.lineTo(cx + Math.sin(a) * 34, y0 - Math.cos(a) * 34); c.stroke();
        c.fillStyle = off;
        const ax = cx + Math.sin(a) * 40, ay = y0 - Math.cos(a) * 40;
        c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax - Math.cos(a) * 6 - Math.sin(a) * 9, ay - Math.sin(a) * 6 + Math.cos(a) * 9); c.lineTo(ax + Math.cos(a) * 6 - Math.sin(a) * 9, ay + Math.sin(a) * 6 + Math.cos(a) * 9); c.closePath(); c.fill();
      }
    }
    // How to swing, until his first one: a faint thumb back and through.
    if (p.demo && p.demo.y != null) {
      c.fillStyle = p.demo.gold ? 'rgba(242,201,76,0.3)' : 'rgba(255,255,255,0.2)';
      c.strokeStyle = p.demo.gold ? '#f2c94c' : 'rgba(255,255,255,0.75)';
      c.lineWidth = 2.5;
      c.beginPath(); c.arc(x0, p.demo.y, 15, 0, 2 * Math.PI); c.fill(); c.stroke();
    }
    // The ball; on the picture it's there already, so a ring to put his thumb on (its edge outside it
    // only: nothing dulls the ball).
    if (over) {
      c.save();
      c.beginPath(); c.rect(0, 0, w, h); c.arc(x0, y0 - 2, 18, 0, 2 * Math.PI, true); c.clip();
      c.strokeStyle = 'rgba(255,255,255,0.95)';
      c.lineWidth = 4;
      c.beginPath(); c.arc(x0, y0 - 2, 18, 0, 2 * Math.PI); c.stroke();
      c.restore();
    } else {
      c.fillStyle = '#ffffff';
      c.strokeStyle = 'rgba(0,0,0,0.55)';
      c.lineWidth = 2;
      c.beginPath(); c.arc(x0, y0, 9, 0, 2 * Math.PI); c.fill(); c.stroke();
    }
    // The numbers: how far back while swinging, then the last swing's tempo and backswing.
    c.textAlign = 'left';
    c.font = '750 16px ' + GM_PAD_FONT;
    if (live) {
      const d = Math.max(0, (tr[p.iMax].y - tr[0].y) / F);
      c.textAlign = 'right';
      c.fillStyle = !putt && d > 1.02 ? '#ffc2ad' : '#ffffff';
      c.fillText(putt ? Math.round(GM.puttLength(d, gm.round.easy)) + ' ft' : d > 1.02 ? 'Over!' : Math.round(d * 100) + '%', w - 12, 22);
    } else if (p.last && p.last.sw) {
      const sw = p.last.sw, tt = 'Tempo ' + GM.ratioText(sw.ratio);
      c.fillStyle = gmTempoColor(sw.tempo);
      c.fillText(c.measureText(tt).width < x0 - 22 ? tt : GM.ratioText(sw.ratio), 12, 22);
      c.font = '650 16px ' + GM_PAD_FONT;
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.fillText('Goal ' + GM.goalText(sw.target), 12, 44);
      c.textAlign = 'right';
      const bt = putt ? Math.round(GM.puttLength(sw.depth, gm.round.easy)) + ' ft' : Math.round(sw.depth * 100) + '% back';
      c.fillText(c.measureText(bt).width < w - x0 - 22 ? bt : bt.replace(' back', ''), w - 12, 22);
    } else {
      c.font = '650 16px ' + GM_PAD_FONT;
      c.fillStyle = 'rgba(255,255,255,0.85)';
      const goal = GM.goalText(putt ? 2 : GM.tempoTarget(p.target, false)), long = 'Tempo goal ' + goal;
      c.fillText(c.measureText(long).width < x0 - 26 ? long : 'Goal ' + goal, 12, 22);
    }
  }
  const GM_DEMO = { rest: 0.35, back: 0.75, after: 1.4, times: 3 };
  function gmPadDemo(ts, p) {
    if (!gm || gm.pad !== p || !p.demo || p.phase !== 'ready') return;
    p.raf = 0;
    const d = GM_DEMO, goal = p.kind === 'putt' ? 2 : GM.tempoTarget(Math.min(1, p.target)), down = d.back / goal, cycle = d.rest + d.back + down + d.after;
    const t = (ts - p.demo.t0) / 1000, k = Math.floor(t / cycle), u = t - k * cycle, D = Math.min(1, p.target) * p.full;
    if (k >= d.times) { p.demo = null; gmPadDraw(); return; }
    let y = null, gold = false;
    if (u < d.rest) y = p.y0;
    else if (u < d.rest + d.back) { const v = (u - d.rest) / d.back; y = p.y0 + D * v * v * (3 - 2 * v); }
    else if (u < d.rest + d.back + down) { const v = (u - d.rest - d.back) / down; y = p.y0 + D - (D + GM_PAD.follow) * Math.pow(v, 1.6); gold = true; }
    else if (u < d.rest + d.back + down + 0.35) { y = p.y0 - GM_PAD.follow; gold = true; }
    Object.assign(p.demo, { y, gold });
    gmPadDraw();
    p.raf = requestAnimationFrame((t2) => gmPadDemo(t2, p));
  }
  function gmPadPt(p, e) { return { t: e.timeStamp / 1000, x: e.clientX - p.rect.left, y: e.clientY - p.rect.top }; }
  function gmPadDown(e) {
    const p = gm && gm.pad;
    if (!p || !e.isPrimary || e.button > 0 || (gmMo && gmMo.on)) return;
    e.preventDefault();
    if (gm.intro) { gm.intro.end(); return; }
    if (gm.busy || p.phase === 'swing' || (gm.phase !== 'aim' && gm.phase !== 'putt')) return;
    if (p.kind === 'swing' && !gm.pools[gm.club]) { toast('No range shots with this club yet. Play it from the range.'); return; }
    if (p.raf) cancelAnimationFrame(p.raf);
    p.raf = 0;
    p.demo = null;
    try { p.cv.setPointerCapture(e.pointerId); } catch (err) { /* the swipe still works inside the pad */ }
    p.rect = p.cv.getBoundingClientRect();
    // Event times and the page clock usually agree; if not, the ring keeps to the page clock.
    const off = performance.now() / 1000 - e.timeStamp / 1000;
    Object.assign(p, { phase: 'swing', pid: e.pointerId, samples: [gmPadPt(p, e)], iMax: 0, top: null, tMove: null, crossT: 0, last: null, off: Math.abs(off) > 5 ? off : 0, began: performance.now() });
    gm.lastSwing = null;
    gmPadText(p.kind === 'putt' ? 'Back… and through.' : 'Back… and through the ball.');
    if (!p.raf) p.raf = requestAnimationFrame(gmPadLoop);
  }
  function gmPadAdd(p, q) {
    const sm = p.samples, last = sm[sm.length - 1];
    // The same point twice (a coalesced event and its own) is dropped; a finger resting at
    // the same spot a moment later is kept, as it says how long it stayed there.
    if (q.t < last.t || (q.t === last.t && q.x === last.x && q.y === last.y)) return;
    sm.push(q);
    const y0 = sm[0].y, i = sm.length - 1;
    if (p.tMove == null && Math.hypot(q.x - sm[0].x, q.y - y0) > GM.SWIPE.still) p.tMove = last.t;
    if (q.y > sm[p.iMax].y) { p.iMax = i; p.top = null; }
    const depth = (sm[p.iMax].y - y0) / p.full;
    if (!p.top && depth >= GM.SWIPE.minDepth && sm[p.iMax].y - q.y >= GM_PAD.topGap) {
      const back = Math.max(0.05, sm[p.iMax].t - (p.tMove != null ? p.tMove : sm[0].t));
      p.top = { t: sm[p.iMax].t, x: sm[p.iMax].x, y: sm[p.iMax].y, ideal: back / GM.tempoTarget(Math.min(depth, 1.35), p.kind === 'putt') };
    }
    if (p.top && !p.crossT && q.y <= y0) p.crossT = q.t;
    if (p.crossT && (q.y <= y0 - GM_PAD.follow || q.t - p.crossT >= GM_PAD.after)) gmPadFinish();
  }
  function gmPadMove(e) {
    const p = gm && gm.pad;
    if (!p || p.phase !== 'swing' || e.pointerId !== p.pid) return;
    e.preventDefault();
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    (list && list.length ? list : [e]).forEach((ev) => { if (p.phase === 'swing') gmPadAdd(p, gmPadPt(p, ev)); });
  }
  function gmPadUp(e) {
    const p = gm && gm.pad;
    if (!p || p.phase !== 'swing' || e.pointerId !== p.pid) return;
    gmPadAdd(p, gmPadPt(p, e));
    if (p.phase === 'swing') gmPadFinish();
  }
  function gmPadCancel(e) {
    const p = gm && gm.pad;
    if (!p || p.phase !== 'swing' || (e && e.pointerId !== p.pid)) return;
    if (p.raf) cancelAnimationFrame(p.raf);
    Object.assign(p, { phase: 'ready', raf: 0, samples: [] });
    gmPadText('Swing stopped. Try again.');
    gmPadDraw();
  }
  function gmPadLoop(ts) {
    const p = gm && gm.pad;
    if (!p) return;
    p.raf = 0;
    if (p.phase !== 'swing') return;
    const now = performance.now();
    if (p.crossT && now / 1000 - p.off - p.crossT >= GM_PAD.after) { gmPadFinish(); return; }
    if (now - p.began > GM_PAD.maxT * 1000) { gmPadCancel(); return; }
    gmPadDraw(now);
    p.raf = requestAnimationFrame(gmPadLoop);
  }
  const GM_SWING_WHY = {
    noThrough: 'Swipe all the way up through the ball to hit it.',
    noBack: 'Drag further down for a backswing, then swipe up through the ball.',
    still: 'Drag down from the ball, then swipe up through it.'
  };
  function gmPadFinish() {
    const p = gm && gm.pad;
    if (!p || p.phase !== 'swing') return;
    p.phase = 'done';
    if (p.raf) cancelAnimationFrame(p.raf);
    p.raf = 0;
    try { if (p.cv.hasPointerCapture && p.cv.hasPointerCapture(p.pid)) p.cv.releasePointerCapture(p.pid); } catch (err) { /* already let go */ }
    const putt = p.kind === 'putt', sw = GM.readSwing(p.samples, { full: p.full, ball: GM_PAD.ball, putt });
    if (!sw.ok) {
      Object.assign(p, { phase: 'ready', samples: [] });
      gmPadText(GM_SWING_WHY[sw.why] || GM_SWING_WHY.still);
      gmPadDraw();
      return;
    }
    p.last = gm.lastSwing = { samples: p.samples, sw, iTop: p.iMax, kind: p.kind, word: '' };
    ui.game.shown = true;
    // A tick at impact, on phones that can.
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* no vibration here */ }
    if (ui.game.practice) { gmPractice(sw); return; }
    if (putt) gmRealPutt(sw); else gmRealSwing(sw);
  }
  // The words on the pad after a swing: its tempo and what the ball did.
  function gmPadWord(rep, what) {
    const w = `${GM.tempoWord(rep)} (${GM.ratioText(rep.ratio)})${what ? ' · ' + what : ''}`;
    if (gm.lastSwing) gm.lastSwing.word = w;
    gmPadText(w);
    gmPadDraw();
  }
  // A practice swing: the report of what a swing like that does, and no shot.
  function gmPractice(sw) {
    const p = gm.pad;
    ui.game.practice = false;
    p.phase = 'ready';
    const b = $('.gm-practice', p.el);
    if (b) b.setAttribute('aria-pressed', 'false');
    if (p.kind === 'putt') {
      const ft = GM.dist(gm.ball, gm.pin) * 3, r = GM.puttSwing(ft, sw, gmRnd(), gmLie(), { easy: gm.round.easy, hand: gmHand(), still: true });
      gmPadWord(r.rep, 'practice');
      gmMsgHtml('Practice stroke', `A stroke like that rolls about ${gmFtText(r.rep.len)}${r.holed ? ', and it would drop' : ''}.`, gmPuttReportHtml(r.rep, ft, true));
      return;
    }
    const out = GM.swingShot(gm.pools[gm.club], sw, { lie: gmLie(), easy: gm.round.easy, hand: gmHand(), still: true, slope: gmSlopeTo(gmAimPoint()), equip: gmD().equipment, type: gmShotType() });
    const r = out.rep, side = Math.round(Math.abs(r.side));
    gmPadWord(r, 'practice');
    gmMsgHtml(`Practice swing · ${r.shape}`, `A swing like that: ${Math.round(r.carry * (gm.H.air || 1))} yds carry${side >= 1 ? `, ${gmYds(side)} ${r.side < 0 ? 'left' : 'right'}` : ', on line'}.`, gmSwingReportHtml(r, true));
  }
  function gmRealSwing(sw) {
    const rnd = gmRnd(), lie = gmLie(), out = GM.swingShot(gm.pools[gm.club], sw, { lie, rnd, easy: gm.round.easy, hand: gmHand(), slope: gmSlopeTo(gmAimPoint()), equip: gmD().equipment, type: gmShotType() });
    if (!out) { gmPadCancel(); return; }
    gmPadWord(out.rep, out.rep.mis ? out.rep.shape.toLowerCase() + ', ' + GM_MIS_WORD[out.rep.mis].toLowerCase() : out.rep.shape.toLowerCase());
    gmPlay(out.shot, { kind: 'real', rep: out.rep, power: sw.power, rnd, lie });
  }
  function gmRealPutt(sw) {
    const ft = GM.dist(gm.ball, gm.pin) * 3, res = GM.puttSwing(ft, sw, gmRnd(), gmLie(), { easy: gm.round.easy, hand: gmHand() });
    gmPadWord(res.rep, '');
    gmPutt(ft, res, res.rep);
  }

  // ----- After a real swing: what it did and why -----
  const GM_MIS_WORD = { thin: 'Thin', fat: 'Fat', shank: 'Shank', toe: 'Off the toe' };
  function gmStrikeWord(rep) {
    if (rep.mis) return GM_MIS_WORD[rep.mis];
    const u = rep.strike, mid = (gm.round.easy ? GM.SWING.easy : GM.SWING.normal).strikeMid;
    if (Math.abs(u) <= mid) return 'Middle';
    return (Math.abs(u) < 1 ? 'Toward the ' : 'Off the ') + (u > 0 ? 'heel' : 'toe');
  }
  // The impact from above, the target straight up, its angles drawn four times as big:
  // the path (blue arrow), the face (orange, square to where it points) and the ball's
  // flight (green), starting mostly where the face points and curving away from the path.
  function gmFacePathSvg(rep) {
    const K = 4, h = rep.hand, rad = (d) => gmClamp(d * K, -40, 40) * Math.PI / 180;
    const pr = rad(h * rep.path), fr = rad(h * rep.face), sr = rad(rep.start), er = rad(Math.atan2(rep.side, Math.max(rep.carry, 1)) * 180 / Math.PI);
    const bx = 50, by = 66, n = (v) => (Math.round(v * 10) / 10).toFixed(1);
    const p0 = [bx - Math.sin(pr) * 30, by + Math.cos(pr) * 30], p1 = [bx + Math.sin(pr) * 22, by - Math.cos(pr) * 22];
    const head = (x, y, a) => `M${n(x)} ${n(y)}L${n(x - Math.cos(a) * 4.5 - Math.sin(a) * 7)} ${n(y - Math.sin(a) * 4.5 + Math.cos(a) * 7)}L${n(x + Math.cos(a) * 4.5 - Math.sin(a) * 7)} ${n(y + Math.sin(a) * 4.5 + Math.cos(a) * 7)}Z`;
    const fc = [bx, by + 6], f0 = [fc[0] - Math.cos(fr) * 14, fc[1] - Math.sin(fr) * 14], f1 = [fc[0] + Math.cos(fr) * 14, fc[1] + Math.sin(fr) * 14];
    const top = 10, rise = by - top, end = [bx + Math.tan(er) * rise, top], ctl = [bx + Math.tan(sr) * rise * 0.6, by - rise * 0.6];
    return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <line x1="50" y1="4" x2="50" y2="96" stroke="#8d9a92" stroke-width="1.5" stroke-dasharray="4 4"/>
      <path d="M${n(bx)} ${n(by)}Q${n(ctl[0])} ${n(ctl[1])} ${n(end[0])} ${n(end[1])}" fill="none" stroke="#136641" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="${n(end[0])}" cy="${n(end[1])}" r="3" fill="#136641"/>
      <line x1="${n(p0[0])}" y1="${n(p0[1])}" x2="${n(p1[0])}" y2="${n(p1[1])}" stroke="#1f4b80" stroke-width="3" stroke-linecap="round"/>
      <path d="${head(p1[0], p1[1], pr)}" fill="#1f4b80"/>
      <line x1="${n(f0[0])}" y1="${n(f0[1])}" x2="${n(f1[0])}" y2="${n(f1[1])}" stroke="#9a2b0c" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="${bx}" cy="${by}" r="4.5" fill="#fff" stroke="#2e3b33" stroke-width="1.5"/>
    </svg>`;
  }
  // The ball-flight laws, for this shot: it started where the face pointed (mostly) and
  // curved away from the path, by how open or shut the face was to it.
  function gmBallWord(rep) {
    const deg = (d) => (Math.round(Math.abs(d) * 10) / 10).toFixed(1) + '°';
    const st = Math.abs(rep.start) < 0.5 ? 'The ball started on line' : `The ball started ${deg(rep.start)} ${rep.start < 0 ? 'left' : 'right'}`;
    const why = Math.abs(rep.face) < 0.5 ? ' (the face was square)' : ' (where the face pointed)';
    const f2p = rep.f2p, cv = Math.abs(rep.curve) < 1.5 ? ' and flew straight' : ` and curved ${gmYds(Math.abs(rep.curve))} ${rep.curve < 0 ? 'left' : 'right'}`;
    const cause = Math.abs(rep.curve) < 1.5 ? (Math.abs(f2p) < 1 ? ', the face square to the path' : '') : Math.abs(f2p) < 0.5 ? '' : `, the face ${deg(f2p)} ${f2p > 0 ? 'open' : 'shut'} to the path`;
    return `${st}${rep.mis === 'shank' ? ' (off the hosel)' : why}${cv}${cause}.`;
  }
  // What the phone itself did at impact, as it read it (the club gets a share of it).
  function gmPhoneWord(rep) {
    const deg = (d) => (Math.round(Math.abs(d) * 10) / 10).toFixed(1) + '°';
    const f = rep.phoneFace, pth = rep.phonePath;
    const fw = !C.isNum(f) ? '' : Math.abs(f) < 1 ? 'the screen square' : `the screen ${deg(f)} ${f > 0 ? 'open' : 'shut'}`;
    const pw = !C.isNum(pth) ? '' : Math.abs(pth) < 1 ? 'swinging straight along the line' : `swinging ${deg(pth)} ${pth > 0 ? 'in-to-out' : 'out-to-in'}`;
    return `The phone at impact: ${[fw, pw].filter(Boolean).join(', ')}.`;
  }
  function gmRealShotLine(rep) {
    const r = rep.real;
    if (!r || r.made) return '';
    const sess = gmSessionOf(r), name = C.clubName(rep.club, gmD().clubs).toLowerCase();
    if (r.chart) return `${rep.mis ? 'A mis-hit with' : 'Struck like'} your ${name} on your yardage chart${rep.mis ? '' : `: ${C.fmtRaw(Math.round(r.carry_yds))} yds carry`}.`;
    return `${rep.mis ? 'A mis-hit like' : 'Struck like'} your ${name}${sess ? ` on ${C.fmtDate(sess.date, { short: true })}` : ''}${r.time ? ` at ${r.time}` : ''}: ${C.fmtRaw(r.carry_yds)} yds carry.`;
  }
  function gmSwingReportHtml(rep, practice) {
    const name = C.clubName(rep.club, gmD().clubs).toLowerCase();
    const rows = [
      ['Tempo', `${GM.ratioText(rep.ratio)} <span class="w">(goal ${GM.goalText(rep.target)})</span>`],
      ['Back', `${Math.round(rep.depth * 100)}%${rep.depth > 1.02 ? ' <span class="w">(past full)</span>' : ''}`],
      ['<span class="k path"></span>Path', esc(GM.pathWord(rep.path))],
      ['<span class="k face"></span>Face', esc(GM.faceWord(rep.face))],
      ['Strike', esc(gmStrikeWord(rep))]
    ];
    if (rep.motion) rows.pop();  // the phone can't feel where it was struck
    // A good swing that still curved off: that's the spread in his own shots with the club
    // (his face and path wander from swing to swing), and worth saying so. A planned draw
    // or fade moves them on purpose (rep.plan), and when it came off that's no spread.
    const tips = GM.swingTips(rep), own = GM.ownShapeText(rep, name), plan = rep.plan || { face: 0, path: 0 }, v = GM.shotVerdict(rep);
    const spread = rep.own && !(v && v.ok && (rep.type === 'draw' || rep.type === 'fade')) && (Math.abs(rep.face - rep.own.face - plan.face) > 2 || Math.abs(rep.path - rep.own.path - plan.path) > 2.5) && rep.shape !== 'Straight';
    const good = `<b>${esc(GM.tempoWord(rep))}</b>${Math.abs(rep.angle) < 4 ? ' and a straight swipe' : ''}`
      + (spread ? `, and still a ${esc(rep.shape.toLowerCase())}: that’s the spread in your own ${esc(name)} shots. Even good swings vary.` : ': nicely done.' + (own ? ' ' + esc(own) : ''));
    const tip = tips.length ? tips.slice(0, 2).map(esc).join(' ') : good;
    const foot = practice ? (rep.pMis >= 0.05 ? `About ${Math.round(rep.pMis * 100)} in 100 swings like that would be mis-hit.` : '') : gmRealShotLine(rep);
    const planned = v ? `<p class="gm-plan${v.ok ? ' ok' : ''}"><b>${esc(GM.SHOTS[rep.type].name)}:</b> ${esc(v.text)}</p>` : '';
    return `${planned}<div class="gm-rep">${gmFacePathSvg(rep)}<ul class="gm-rep-l">${rows.map(([k, v2]) => `<li><b>${k}</b> ${v2}</li>`).join('')}</ul></div>
      <p class="gm-law"><span class="k ball"></span>${esc(gmBallWord(rep))}</p>${rep.motion ? `<p class="gm-law">${esc(gmPhoneWord(rep))}</p>` : ''}
      <p class="gm-tip">${tip}</p>${foot ? `<span class="s gm-real">${esc(foot)}</span>` : ''}`;
  }
  function gmPuttReportHtml(rep, ft, practice) {
    const past = rep.len - ft, startW = Math.abs(rep.start) < 0.3 ? 'on line' : `${(Math.round(Math.abs(rep.start) * 10) / 10).toFixed(1)}° ${rep.start < 0 ? 'left' : 'right'}`;
    const rows = [
      ['Tempo', `${GM.ratioText(rep.ratio)} <span class="w">(goal ${GM.goalText(rep.target)})</span>`],
      ['Pace', past >= 0 ? (past < 0.5 ? 'just reached the hole' : `${gmFtText(past)} past`) : `${gmFtText(-past)} short`],
      ['Start', esc(startW)]
    ];
    const tips = GM.swingTips(rep, true);
    if (past < -0.3) tips.push(rep.motion ? 'Short: take it back a little further.' : 'Short: drag back a little further.');
    else if (past > 4) tips.push('Long: a shorter backstroke, at the same tempo.');
    const tip = tips.length ? tips.slice(0, 2).map(esc).join(' ') : `<b>${esc(GM.tempoWord(rep))}</b> and a good pace${practice ? '.' : ': nicely done.'}`;
    return `<div class="gm-rep gm-rep-putt"><ul class="gm-rep-l">${rows.map(([k, v]) => `<li><b>${k}</b> ${v}</li>`).join('')}</ul></div><p class="gm-tip">${tip}</p>`;
  }
  // How his real swings went (this hole's, or the round's): how many were on tempo,
  // within 10% of the goal; which way the rest missed; his most common shape.
  function gmSwingSummary(shots, when) {
    const sw = shots.filter((s) => s && s.sw && C.isNum(s.sw.r));
    if (!sw.length) return '';
    const full = sw.filter((s) => s.kind === 'real'), putts = sw.filter((s) => s.kind === 'putt');
    const part = (list, what) => {
      if (!list.length) return '';
      const e = list.map((s) => Math.log(s.sw.r / (s.sw.g || 3))), on = e.filter((v) => Math.abs(v) <= 0.1).length;
      const quick = e.filter((v) => v > 0.1).length, slow = e.filter((v) => v < -0.1).length;
      return `${on} of ${plural(list.length, what)} on tempo${quick || slow ? ` (${[quick ? quick + ' quick' : '', slow ? slow + ' slow' : ''].filter(Boolean).join(', ')})` : ''}`;
    };
    const shapes = {};
    full.forEach((s) => { if (s.sw.s) shapes[s.sw.s] = (shapes[s.sw.s] || 0) + 1; });
    const order = Object.keys(shapes).sort((a, b) => shapes[b] - shapes[a]), top = order[0];
    const often = top && shapes[top] >= 2 && (order.length < 2 || shapes[top] > shapes[order[1]]);
    const bits = [part(full, 'swing'), part(putts, 'putt')].filter(Boolean).join('; ');
    return `<p class="gm-swing"><b>Your tempo ${esc(when)}:</b> ${esc(bits)}.${often ? ` Most often: ${esc(top.toLowerCase())} (${shapes[top]} of ${full.length}).` : ''}</p>`;
  }

  // ----- Hitting a shot -----
  function gmSwingDone(pos) {
    gmMeterStop();
    const m = gm.meter, e = GM.timingOf(pos, gm.round.easy), pool = gm.pools[gm.club];
    gmMeterText(GM.timingWord(e));
    const rnd = gmRnd(), pick = GM.pickShot(pool, e, rnd, gmHand());
    const type = gmShotType();
    const power = m.power * GM.strokeScale(type, gm.pools[gm.club]);
    gmPlay(GM.typeShot(GM.slopeShot(GM.adjustShot(pick.play || pick.shot, power, gmLie()), gmLieSlope(), gmHand()), type, gmHand(), gmLie(), Math.abs(e)), { kind: 'meter', e, power, pick, rnd, lie: gmLie(), type });
  }
  function gmLiveShot() {
    const carry = numOrNull('gmCarry'), total = numOrNull('gmTotal'), off = numOrNull('gmOff');
    if (!(carry > 0)) { toast('Type the carry from the range screen'); const f = $('#gmCarry'); if (f) f.focus(); return; }
    if (off && !ui.game.dir) { toast('Tap Left or Right for the offline number'); return; }
    if (total != null && !(total > 0)) { toast('The total should be a number of yards'); return; }
    // The same limits the data check uses: anything longer is a typo.
    if (carry > 400 || (total != null && total > 450) || (off != null && Math.abs(off) > 700)) { toast('That looks too long. Check the number on the screen.'); return; }
    const shot = { club: gm.club, carry_yds: carry, total_yds: total, offline_ft: off ? (ui.game.dir === 'L' ? -Math.abs(off) : Math.abs(off)) : 0, curve_ft: null,
      ball_speed_mph: null, launch_deg: null, apex_ft: null, landing_deg: null, hang_time_s: null };
    ui.game.dir = null;
    gmPlay(GM.slopeShot(GM.adjustShot(shot, 1, gmLie()), gmLieSlope(), gmHand()), { kind: 'live', rnd: gmRnd(), lie: gmLie() });
  }

  // ----- Reading the launch monitor's screen -----
  // On a Mac, the iPad running Rapsodo is mirrored to it (QuickTime over the cable, or AirPlay)
  // and the page shares that window. The reader (js/live.js) reads the numbers in the boxes
  // marked on it, and each new shot plays on the hole, the way a typed-in one does. The boxes
  // belong to this computer, not to a player, so they're saved once for everyone.
  const LIVE = window.GolfLive;
  const LV_KEY = LS + '.live';
  let lv = null;
  function lvCan() { return !!(LIVE && LIVE.canShare()); }
  function lvOn() { return !!(lv && lv.reader && lv.state === 'on'); }
  // The saved boxes and units, keeping only what makes sense.
  function lvSettings() {
    const s = loadJSON(LV_KEY), out = { boxes: {}, units: {}, aspect: 0 };
    LIVE.FIELDS.forEach((f) => {
      const b = s && s.boxes && s.boxes[f.id], u = s && s.units && s.units[f.id];
      if (LIVE.okBox(b)) out.boxes[f.id] = { x: +b.x, y: +b.y, w: +b.w, h: +b.h };
      out.units[f.id] = f.units.indexOf(u) >= 0 ? u : f.units[0];
    });
    if (s && C.isNum(s.aspect) && s.aspect > 0) out.aspect = s.aspect;
    return out;
  }
  // A value read in one box, in the screen's units: "152.3 yds", "4.2 yds R".
  function lvValText(id, v, unit) {
    if (!C.isNum(v)) return '';
    const f = LIVE.FIELD[id], u = LIVE.unitOf(id, unit), n = Math.round(Math.abs(v) / LIVE.factor(id, u) * 10) / 10;
    return `${n}${u === '°' ? '°' : ' ' + u}${f.dir && n ? (v < 0 ? ' L' : ' R') : ''}`;
  }
  function lvHowHtml() {
    return `<details class="more gm-lv-how"><summary>How to set it up</summary><ol>
      <li>Plug the iPad into this Mac with its cable. Open QuickTime Player, choose File, then New Movie Recording, click the arrow next to the red button and pick the iPad as the camera. There's no need to record. (Or mirror it with AirPlay: on the iPad, Control Center, Screen Mirroring, then this Mac.)</li>
      <li>On the iPad, open Rapsodo on the screen that shows each shot's numbers.</li>
      <li>Here, choose <strong>Share the launch monitor's window</strong> and pick the QuickTime window. The first time, the Mac asks to let Safari record the screen: allow it in System Settings, Privacy &amp; Security, Screen Recording, then reload this page.</li>
      <li>Drag a box round each number: carry first, then total and side.</li>
      <li>Hit away. Each new shot plays on the hole a moment after its numbers show. Keep the QuickTime window open (it can sit behind Safari, but not in the Dock).</li>
    </ol></details>`;
  }
  // The reader's card, at the top of the From-the-range controls.
  function lvHtml() {
    if (!lvCan()) return '';
    const st = lv ? lv.state : 'off', note = lv && lv.note ? `<p class="gm-lv-note">${esc(lv.note)}</p>` : '';
    if (st === 'starting') return `<div class="gm-lv" id="gmLv" aria-live="polite"><p class="gm-lv-t">Starting the reader…</p><p class="hint">The first time, it fetches the reader (about 6 MB).</p></div>`;
    if (st !== 'on') {
      return `<div class="gm-lv" id="gmLv"><p class="gm-lv-t">Read the shots off the screen</p>
        <p class="hint">On a Mac: mirror the iPad running Rapsodo to it, share that window here, and every shot plays by itself.</p>${note}
        <button type="button" class="btn block" data-action="lv-share">Share the launch monitor's window</button>${lvHowHtml()}</div>`;
    }
    const set = lvSettings(), paused = lv.reader.paused(), marked = !!set.boxes.carry;
    const last = lv.last ? `<span class="s">Last: ${esc(LIVE.readingText(lv.last, set.units))}</span>` : '';
    const say = !marked ? 'Mark the numbers to start reading.' : paused ? 'Paused: shots on the screen aren’t played.'
      : gm && !gmPutting() && gm.phase !== 'holed' ? `Hit your ${C.clubName(gm.club, gmD().clubs).toLowerCase()}. It plays as soon as its numbers show.` : 'Watching the screen.';
    return `<div class="gm-lv on" id="gmLv">
      <canvas class="gm-lv-thumb" id="gmLvThumb" width="176" height="132" aria-hidden="true"></canvas>
      <div class="gm-lv-txt" aria-live="polite"><span class="gm-lv-t">${paused ? 'Paused' : marked ? '<span class="dot" aria-hidden="true"></span>Reading the screen' : 'Window shared'}</span><span class="s">${esc(say)}</span>${last}</div>
      ${note}
      <div class="gm-lv-btns">
        ${marked ? `<button type="button" class="btn small ghost" data-action="lv-pause" aria-pressed="${paused}">${paused ? 'Resume' : 'Pause'}</button>` : ''}
        <button type="button" class="btn small ghost" data-action="lv-mark">${marked ? 'Mark again' : 'Mark the numbers'}</button>
        <button type="button" class="btn small ghost" data-action="lv-stop">Stop</button>
      </div></div>`;
  }
  // Redraws the card in place (the rest of the controls stay as they are).
  function lvRender() {
    const el = $('#gmLv');
    if (!el) return;
    const had = el.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.action : null;
    const tmp = document.createElement('div');
    tmp.innerHTML = lvHtml();
    const card = tmp.firstElementChild;
    if (!card) return;
    el.replaceWith(card);
    // the button he pressed keeps the focus
    const again = had && $(`[data-action="${had}"]`, card);
    if (again) again.focus();
    lvThumb();
  }
  function lvThumb() { const c = $('#gmLvThumb'); if (c && lvOn()) lv.reader.thumb(c); }
  function lvOff(msg) {
    lvMarkClose();
    if (lv && lv.reader) lv.reader.stop();
    if (lv && lv.timer) clearInterval(lv.timer);
    lv = msg ? { state: 'off', note: msg } : null;
    lvRender();
  }
  // Shares the window: the person picks it in the browser's own picker. getDisplayMedia has
  // to be the first thing the tap does.
  async function lvShare() {
    if (!lvCan() || (lv && lv.state === 'starting')) return;
    if (lvOn()) { lvMarkOpen(); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 10, max: 15 } }, audio: false });
    } catch (e) {
      lv = { state: 'off', note: e && e.name === 'NotAllowedError'
        ? 'No window was shared. If you picked one and it still didn’t share, the Mac has to let Safari record the screen: System Settings, Privacy & Security, Screen Recording. Then reload this page.'
        : 'The window couldn’t be shared. Try again.' };
      lvRender();
      return;
    }
    const r = LIVE.reader({ settle: 800, onShot: lvShot, onRead: lvRead, onEnd: () => lvOff('Sharing stopped.'), onError: lvError });
    lv = { state: 'starting', reader: r, last: null, note: '', queued: null, held: false };
    lvRender();
    try {
      await r.start(stream);
      await LIVE.ocr();
      for (let i = 0; i < 50 && !r.ready(); i++) await new Promise((ok) => setTimeout(ok, 100));
      if (!r.ready()) throw new Error('The shared window isn’t showing');
    } catch (e) {
      r.stop();
      lv = { state: 'off', note: `${e && e.message ? e.message : 'The reader didn’t start'}. Try again.` };
      lvRender();
      return;
    }
    if (!lv || lv.reader !== r) return;
    lv.state = 'on';
    lv.timer = setInterval(lvThumb, 400);
    const set = lvSettings(), sz = r.size(), aspect = sz.w / sz.h;
    if (!set.boxes.carry || !set.aspect || Math.abs(aspect / set.aspect - 1) > 0.03) {
      lvRender();
      lvMarkOpen(set.boxes.carry ? 'The window’s shape has changed, so mark the numbers again.' : '');
      return;
    }
    r.setBoxes(set.boxes, set.units);
    lvSync();
    lvRender();
  }
  function lvError() { if (!lv) return; lv.note = 'Something went wrong reading the screen. Stop and share it again.'; lvRender(); }
  // Every reading: the last shot on the screen, and why nothing played when it can't read one.
  function lvRead(rd, info) {
    if (!lv) return;
    if (rd) lv.last = rd;
    if (info.first) lv.note = rd ? '' : 'It can’t read the carry on the screen yet. If the numbers are showing, mark them again.';
    else if (!rd) lv.note = 'The screen changed, but there’s no carry to read.';
    else if (rd.left && rd.left.length && !info.same) lv.note = `Couldn’t read the ${rd.left.map((id) => LIVE.FIELD[id].name.toLowerCase()).join(' or ')} on that one.`;
    else if (!info.same) lv.note = '';
    lvRender();
  }
  // A new shot on the screen: it plays now if he's ready to hit, or once the ball in the air
  // stops. On the green, or with the hole over, it doesn't play.
  function lvShot(rd) {
    if (!lv) return;
    if (!gm || gm.round.mode !== 'live' || ui.tab !== 'game') return;
    if (gm.phase === 'holed') { lvSay('That shot didn’t play: the hole is over. Go on to the next one first.'); return; }
    if (gm.phase === 'putt' || gmPutting()) { lvSay('That shot didn’t play: you’re on the green, so putt with the meter.'); return; }
    if (gm.busy || gm.phase !== 'aim' || gmSwinging()) { lv.queued = rd; lv.note = `Next shot read: ${LIVE.readingText(rd, lvSettings().units)}. It plays when this one stops.`; lvRender(); return; }
    lvPlay(rd);
  }
  function lvSay(msg) { lv.note = msg; if ($('#gmLv')) lvRender(); else toast(msg); }
  function lvPlay(rd) {
    lv.queued = null;
    lv.note = '';
    ui.game.dir = null;
    const shot = LIVE.toShot(rd, gm.club);
    gmPlay(GM.slopeShot(GM.adjustShot(shot, 1, gmLie()), gmLieSlope(), gmHand()), { kind: 'live', screen: true, rnd: gmRnd(), lie: gmLie() });
  }
  // After the controls are drawn: a shot read while the last one flew plays now, unless that
  // one finished on the green or holed out (then the next stroke is a putt, or a new hole).
  function lvAfterControls() {
    lvSync();
    if (!lv || !lv.queued || !gm || gm.busy) return;
    if (gm.round.mode !== 'live') { lv.queued = null; return; }
    if (gm.phase !== 'aim' || gmPutting()) { lv.queued = null; lvSay(gm.phase === 'holed' ? 'The shot hit while the ball was in the air didn’t play: the hole is over.' : 'The shot hit while the ball was in the air didn’t play: you’re on the green, so putt with the meter.'); return; }
    const q = lv.queued;
    lv.queued = null;
    setTimeout(() => { if (gm && !gm.busy && gm.phase === 'aim' && !gmPutting() && gm.round.mode === 'live') lvPlay(q); }, 500);
  }
  // Reads only while a round is on From the range on the Game tab. Coming back to it, the shot
  // on the screen is taken as already played.
  function lvSync() {
    if (!lvOn()) return;
    const want = ui.tab === 'game' && !!gm && gm.round.mode === 'live' && !lv.mark;
    if (want && lv.held) { lv.held = false; lv.reader.hold(false); lv.reader.rebase(); }
    else if (!want && !lv.held) { lv.held = true; lv.reader.hold(true); if (!lv.mark) lv.queued = null; }
  }

  // ----- Marking the numbers on the screen -----
  // A still of the shared window, full size: pick a number, then drag a box round it. Each box
  // is read straight away, so he sees what it reads before he's done.
  function lvMarkOpen(note) {
    if (!lvOn()) return;
    const still = lv.reader.still();
    if (!still) { toast('The shared window isn’t showing yet'); return; }
    const set = lvSettings();
    lv.mark = { still, boxes: Object.assign({}, set.boxes), units: Object.assign({}, set.units), pick: set.boxes.carry ? (set.boxes.total ? (set.boxes.side ? 'carry' : 'side') : 'total') : 'carry', reads: {}, note: note || '', back: document.activeElement };
    lv.reader.hold(true);
    let el = $('#lvMark');
    if (!el) {
      el = document.createElement('div');
      el.id = 'lvMark';
      el.className = 'lv-mark';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'lvMarkT');
      document.body.appendChild(el);
    }
    document.body.classList.add('lv-open');
    lvMarkRender();
    Object.keys(lv.mark.boxes).forEach(lvMarkRead);
    const t = $('#lvMarkT');
    if (t) t.focus();
  }
  function lvMarkClose() {
    const el = $('#lvMark');
    if (el) el.remove();
    document.body.classList.remove('lv-open');
    if (!lv || !lv.mark) return;
    const back = lv.mark.back;
    lv.mark = null;
    // reading picks up again where it should, taking what's on the screen as already played
    lv.held = true;
    lvSync();
    if (back && back.isConnected) back.focus();
  }
  function lvMarkChips() {
    const m = lv && lv.mark, el = $('#lvFields');
    if (!m || !el) return;
    el.innerHTML = LIVE.FIELDS.map((f) => {
      const r = m.reads[f.id], has = !!m.boxes[f.id];
      const v = !has ? (f.need ? 'needed' : '') : !r || r.busy ? 'reading…' : C.isNum(r.v) ? lvValText(f.id, r.v, m.units[f.id]) + (r.unsure ? '?' : '') : 'can’t read it';
      return `<button type="button" class="chip lv-f${has ? ' has' : ''}${has && r && !r.busy && !C.isNum(r.v) ? ' bad' : ''}" data-action="lv-pick" data-id="${f.id}" aria-pressed="${m.pick === f.id}">${esc(f.name)}${v ? `<span class="v">${esc(v)}</span>` : ''}</button>`;
    }).join('');
    const f = LIVE.FIELD[m.pick], u = $('#lvUnits');
    if (u) u.innerHTML = f.units.length > 1 ? `<span class="label">${esc(f.name)} on the screen is in</span><div class="seg" role="group" aria-label="${esc(f.name)} units">${f.units.map((x) => `<button type="button" data-action="lv-unit" data-u="${esc(x)}" aria-pressed="${m.units[f.id] === x}">${esc(x)}</button>`).join('')}</div>` : '';
    const clr = $('[data-action="lv-mark-clear"]');
    if (clr) { clr.disabled = !m.boxes[m.pick]; clr.textContent = `Clear ${f.name.toLowerCase()}`; }
  }
  function lvMarkRender() {
    const m = lv.mark, el = $('#lvMark');
    if (!m || !el) return;
    el.innerHTML = `<div class="lv-panel">
      <div class="lv-top"><h2 id="lvMarkT" tabindex="-1">Mark the numbers</h2>
        <div class="lv-btns"><button type="button" class="btn small ghost" data-action="lv-mark-cancel">Cancel</button><button type="button" class="btn small" data-action="lv-mark-done">Done</button></div></div>
      ${m.note ? `<p class="gm-lv-note">${esc(m.note)}</p>` : ''}
      <p class="hint">Pick a number, then drag a box round it on the screen: just the number (and its L or R), not its name or its unit. Carry is the one it needs; the total and the side make the shot finish where yours did, and the rest shape its flight.</p>
      <div class="chips lv-fields" id="lvFields" role="group" aria-label="Numbers to read"></div>
      <div class="lv-units" id="lvUnits"></div>
      <div class="lv-stage"><canvas id="lvCanvas" aria-label="The shared screen: drag a box round the number"></canvas></div>
      <div class="lv-foot"><button type="button" class="btn small ghost" data-action="lv-mark-still">Take a new picture</button><button type="button" class="btn small ghost" data-action="lv-mark-clear">Clear</button></div>
    </div>`;
    lvMarkChips();
    const cv = $('#lvCanvas');
    cv.addEventListener('pointerdown', lvDragStart);
    cv.addEventListener('pointermove', lvDragMove);
    cv.addEventListener('pointerup', lvDragEnd);
    cv.addEventListener('pointercancel', lvDragEnd);
    lvMarkDraw();
  }
  // The still, as big as fits, with every box on it (the one picked, bold).
  function lvMarkDraw() {
    const m = lv && lv.mark, cv = $('#lvCanvas');
    if (!m || !cv) return;
    const st = m.still, wrap = cv.parentElement, W = Math.max(200, wrap.clientWidth), maxH = Math.max(220, window.innerHeight - 330);
    const k = Math.min(W / st.width, maxH / st.height), w = Math.round(st.width * k), h = Math.round(st.height * k), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const x = cv.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.drawImage(st, 0, 0, w, h);
    const draw = (id, b, sel) => {
      x.lineWidth = sel ? 3 : 2;
      x.strokeStyle = sel ? '#f2c94c' : '#9be3b9';
      x.strokeRect(b.x * w, b.y * h, b.w * w, b.h * h);
      x.font = '600 13px system-ui, sans-serif';
      const label = LIVE.FIELD[id] ? LIVE.FIELD[id].name : '', tw = x.measureText(label).width + 10, ly = b.y * h > 20 ? b.y * h - 20 : b.y * h + b.h * h + 2;
      x.fillStyle = sel ? '#f2c94c' : '#9be3b9';
      x.fillRect(b.x * w, ly, tw, 18);
      x.fillStyle = '#0e1a13';
      x.fillText(label, b.x * w + 5, ly + 13);
    };
    Object.keys(m.boxes).forEach((id) => { if (id !== m.pick) draw(id, m.boxes[id], false); });
    if (m.drag) draw(m.pick, m.drag, true);
    else if (m.boxes[m.pick]) draw(m.pick, m.boxes[m.pick], true);
    m.view = { w, h };
  }
  function lvPt(e) { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function lvDragStart(e) {
    const m = lv && lv.mark;
    if (!m || !m.view) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* not every browser */ }
    m.from = lvPt(e);
    m.drag = LIVE.boxFrom(m.from, m.from, m.view.w, m.view.h);
  }
  function lvDragMove(e) {
    const m = lv && lv.mark;
    if (!m || !m.from) return;
    m.drag = LIVE.boxFrom(m.from, lvPt(e), m.view.w, m.view.h);
    lvMarkDraw();
  }
  function lvDragEnd(e) {
    const m = lv && lv.mark;
    if (!m || !m.from) return;
    const b = LIVE.boxFrom(m.from, lvPt(e), m.view.w, m.view.h);
    m.from = null;
    m.drag = null;
    // a tap, not a drag: nothing changes
    if (b.w * m.view.w < 8 || b.h * m.view.h < 6) { lvMarkDraw(); return; }
    m.boxes[m.pick] = b;
    lvMarkRead(m.pick);
    // on to the next of the three that matter
    const nextId = ['carry', 'total', 'side'].find((id) => !m.boxes[id]);
    if (nextId) m.pick = nextId;
    lvMarkChips();
    lvMarkDraw();
  }
  function lvMarkRead(id) {
    const m = lv && lv.mark;
    if (!m || !m.boxes[id]) return;
    const tok = {};
    m.reads[id] = { busy: true, tok };
    lvMarkChips();
    lv.reader.readStill(id, m.still, m.boxes[id], m.units[id]).then((o) => {
      if (!lv || lv.mark !== m || m.reads[id].tok !== tok) return;
      m.reads[id] = { v: o.v, unsure: !!o.unsure, text: o.text };
      lvMarkChips();
    }, () => {
      if (!lv || lv.mark !== m || m.reads[id].tok !== tok) return;
      m.reads[id] = { v: null, err: true };
      lvMarkChips();
    });
  }
  function lvMarkDone() {
    const m = lv && lv.mark;
    if (!m) return;
    if (!m.boxes.carry) { toast('Mark the carry first'); m.pick = 'carry'; lvMarkChips(); lvMarkDraw(); return; }
    const rc = m.reads.carry;
    if (rc && !rc.busy && !C.isNum(rc.v)) { toast('It can’t read the carry: box just the number, a little tighter'); return; }
    saveJSON(LV_KEY, { boxes: m.boxes, units: m.units, aspect: m.still.width / m.still.height });
    lv.reader.setBoxes(m.boxes, m.units);
    lv.last = null;
    lv.note = '';
    lvMarkClose();
    lvRender();
  }

  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  // What a real swing did, kept with the stroke: tempo (r) and its goal (g), the swipe's
  // angle (a), the backswing (d), the face (f) and path (p) for his hand, the shape (s),
  // the mis-hit (m) and the strike (q).
  function gmSwingRecord(rep) {
    const out = { r: r2(rep.ratio), g: r1(rep.target), a: r1(rep.angle), d: r2(rep.depth) };
    if (rep.motion) out.mo = 1;
    if (C.isNum(rep.face)) Object.assign(out, { f: r1(rep.face), p: r1(rep.path), s: rep.shape, m: rep.mis || null, q: r2(rep.q) });
    if (C.isNum(rep.len)) Object.assign(out, { l: r1(rep.len), st: r1(rep.start) });
    return out;
  }
  // Every stroke is saved before it's shown, with the hole's result if it finished it.
  function gmCommit(stroke, next, holed) {
    const r = gm.round, card = gm.card;
    card.shots.push(stroke);
    card.strokes += 1 + (stroke.penalty || 0);
    card.penalties += stroke.penalty || 0;
    if (holed) Object.assign(card, { done: true, score: card.strokes });
    else if (card.strokes >= GM.MAX_OVER * card.par) Object.assign(card, { done: true, picked: true, score: GM.MAX_OVER * card.par });
    r.ball = card.done ? null : next;
    if (card.done && r.cards.every((c) => c.done)) gmFinish(r);
    gmStore(gm.st);
  }
  function gmPlay(shot, info) {
    const from = gm.ball, aim = gmAimPoint();
    const res = GM.playShot(gm.H, from, aim, shot, { pin: gm.pin, equip: gmD().equipment, rnd: info.rnd });
    if (!res) { toast('That shot needs a carry'); gmMeterReset(); return; }
    const pick = info.pick, rep = info.rep, real = pick ? pick.shot : rep ? rep.real : null;
    const stroke = {
      kind: info.kind, club: shot.club, from: [r1(from.x), r1(from.z)], to: [r1(res.rest.x), r1(res.rest.z)], lie0: from.lie, lie: res.lie, result: res.result,
      penalty: res.penalty, carry: r1(res.carry), total: r1(res.total), e: C.isNum(info.e) ? r1(info.e * 100) / 100 : null, power: C.isNum(info.power) ? r1(info.power * 100) / 100 : null,
      grade: pick ? pick.grade : rep ? (rep.mis ? 'mishit' : null) : null, real: real && real.id && !real.made && !(pick && pick.made) ? real.id : null, track: res.track
    };
    if (rep) stroke.sw = gmSwingRecord(rep);
    if (gm.who && gm.card.par === 3 && !gm.card.shots.length) stroke.pinFt = r1(GM.dist(res.rest, gm.pin) * 3);
    const type = info.type || (rep && rep.type);
    if (type && !GM.plainShot(type)) stroke.type = type;
    gmCommit(stroke, res.next, res.result === 'holed');
    gm.busy = true;
    gmMeterText();
    gmPadText();
    if (gm.g3 && !s3.flown) s3Mark('shot');   // (the most a phone has to hold at once: the clip, then the flight)
    gmFly(res, () => {
      s3.flown = true;
      s3Mark(null);
      if (!gm) return;
      gm.busy = false;
      gmAfterShot(res, info, shot);
    }, { shot, info, from });
  }
  // The swing, then the shot from behind the ball as it flies, then back to the map.
  function gmFly(res, after, sw) {
    if (REDUCED) { after(); return; }
    if (sw && gmClipOK()) { gmSwingClip(res, sw, () => { if (gm) gmFlyNow(res, after); }); return; }
    gmFlyNow(res, after);
  }
  // The swing, close up and in slow motion, as television replays a strike: the club he hit
  // coming through the ball from the turf's level, the ball off at its real launch and line,
  // the divot, the sand or the tee flying (GolfClub, drawn with WebGL over the course behind,
  // out of focus). Skip or a tap goes straight to the flight; a phone too slow to draw it
  // smoothly, or without WebGL 2, goes straight there every time.
  let gmClipOff = false;
  function gmClipOK() { return !!GC && !gmClipOff && GC.supported(); }
  const GM_CLIP_LIE = { tee: 'tee', fairway: 'fairway', fringe: 'fringe', green: 'green', rough: 'rough', trees: 'trees', bunker: 'bunker' };
  function gmLoft(club) { const b = gmD().equipment && gmD().equipment.bag, e = b && b[club]; return e && C.isNum(e.loft_deg) ? e.loft_deg : null; }
  function gmHexRGB(h) { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || ''); return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) : null; }
  // What the clip needs from the shot: its speed, launch and start line (from the flight
  // when the screen didn't give them), how full the swing was, and any mis-hit.
  function gmClipShot(res, sw) {
    const shot = sw.shot || {}, info = sw.info || {}, tr = res.traj, carry = res.carry || shot.carry_yds || 100;
    const s0 = tr.samples[0], s1 = tr.samples[Math.min(3, tr.samples.length - 1)], h = res.heading;
    const dx = s1.x - s0.x, dz = s1.z - s0.z, dy = s1.y - s0.y;
    const along = dx * Math.sin(h) + dz * Math.cos(h), side = dx * Math.cos(h) - dz * Math.sin(h);
    const launch = C.isNum(shot.launch_deg) ? shot.launch_deg : Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI;
    const rep = info.rep, pick = info.pick, type = info.type;
    let mis = rep && rep.mis ? rep.mis : null;
    if (!mis && pick && pick.grade === 'mishit') mis = launch < 8 ? 'thin' : 'fat';
    const easy = { chip: 0.35, flop: 0.7, splash: 0.6, punch: 0.55 };
    return {
      speedMph: C.isNum(shot.ball_speed_mph) ? shot.ball_speed_mph : Math.min(0.5 * carry + 35, 1.1 * carry + 12), launchDeg: launch, startDeg: Math.atan2(side, along) * 180 / Math.PI,
      spinRpm: C.isNum(shot.spin_rpm) ? shot.spin_rpm : null, power: type && easy[type] ? easy[type] : C.isNum(info.power) ? info.power : 1, mis,
      faceDeg: rep && C.isNum(rep.face) ? rep.face : 0, pathDeg: rep && C.isNum(rep.path) ? rep.path : 0, seed: (gm.card.n * 97 + gm.card.strokes * 13) | 0
    };
  }
  // The course behind the ball from the clip's camera, out of focus (shrunk and stretched,
  // which works everywhere), and the turf's colour at the ball for the clip's own grass.
  function gmClipBg(cam, at) {
    const W = gm.canvas.width, H = gm.canvas.height, raw = document.createElement('canvas');
    raw.width = W; raw.height = H;
    const b = raw.getContext('2d');
    b.setTransform(gm.dpr, 0, 0, gm.dpr, 0, 0);
    const img = gm.g3 && s3Draw(gm.g3, cam, { pin: gm.pin, fine: 0.6, skip: SC.inTheWay(cam, at, 2.5) });
    if (img) b.drawImage(img, 0, 0, gm.w, gm.h); else FL.drawHole(b, cam, gm.H, gm.pin, { near: 1.5 });
    // the turf's colour where the clip's own fades into the course: the middle of the range over a
    // patch a yard and a half to three and a half past the ball, darker or lighter if only one is in a tree's shade
    let ground = null, shade = 0;
    const far = (d) => gmAt(cam, at.x + cam.sy * d, at.z + cam.cy * d), q0 = far(3.5), q1 = far(1.4);
    if (q0 && q1 && q1.y > 0 && q0.y < gm.h) {
      const y0 = Math.max(0, q0.y), y1 = Math.min(gm.h, Math.max(y0 + 4, q1.y)), half = Math.min(gm.w * 0.3, q0.s), x0 = Math.max(0, Math.min(gm.w - 8, q0.x - half)), few = document.createElement('canvas');
      few.width = 24; few.height = 10;
      const fx = few.getContext('2d', { willReadFrequently: true });
      fx.drawImage(raw, x0 * gm.dpr, y0 * gm.dpr, Math.min(gm.w - x0, 2 * half) * gm.dpr, (y1 - y0) * gm.dpr, 0, 0, 24, 10);
      try {
        const d = fx.getImageData(0, 0, 24, 10).data, px = [];
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2]]);
        px.sort((a, c) => a[1] - c[1]);
        const mid = px.slice(Math.floor(px.length * 0.25), Math.ceil(px.length * 0.75));
        if (mid.length) ground = [0, 1, 2].map((i) => mid.reduce((s, c) => s + c[i], 0) / mid.length);
      } catch (e) { ground = null; }
    }
    if (gm.g3) {
      shade = SC.shadeAt(gm.g3.W, gm.g3.hv.sun, at.x, at.z);
      const there = SC.shadeAt(gm.g3.W, gm.g3.hv.sun, at.x + cam.sy * 2.3, at.z + cam.cy * 2.3), k = (1 - 0.55 * shade) / (1 - 0.55 * there);
      if (ground) ground = ground.map((v) => v * k);
    }
    const k = 7, sm = document.createElement('canvas');
    sm.width = Math.max(2, Math.round(W / k)); sm.height = Math.max(2, Math.round(H / k));
    const sx = sm.getContext('2d');
    sx.imageSmoothingQuality = 'high';
    sx.drawImage(raw, 0, 0, sm.width, sm.height);
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const o = out.getContext('2d');
    o.imageSmoothingQuality = 'high';
    o.drawImage(sm, 0, 0, W, H);
    return { canvas: out, ground, shade };
  }
  // Which way the sun is from a golfer facing a heading: [right of the line, up, down the line].
  function gmSunAt(hd) {
    if (!gm.g3) return null;
    const s = gm.g3.hv.sun, c = Math.cos(hd), k = Math.sin(hd);
    return [s[0] * c - s[2] * k, s[1], s[0] * k + s[2] * c];
  }
  function gmSwingClip(res, sw, done) {
    const from = sw.from || gm.ball, shot = sw.shot || {}, club = shot.club || gm.club, hand = gmHand() === 'L' ? -1 : 1;
    const lie = GM_CLIP_LIE[from.lie] || 'fairway', teed = from.lie === 'tee', loft = gmLoft(club), hd = res.heading;
    let clip = null, bg = null;
    try {
      const lc = GC.camFor(GC.spec(club, loft, { hand }), lie, teed, hand, gm.h / gm.w), q = FL.offsetPoint(from.x, from.z, hd, lc.pos[2], lc.pos[0]);
      const yAt = gm.g3 && gm.g3.yAt, cam = FL.camera(q.x, yAt ? Math.max(yAt(from.x, from.z) + lc.pos[1], yAt(q.x, q.z) + 0.15) : lc.pos[1], q.z, lc.pitch, lc.vfov, gm.w, gm.h, hd + lc.yaw);
      if (yAt) cam.gy = yAt;
      bg = gmClipBg(cam, from);
      clip = GC.clip({ club, loft, hand, lie, teed, w: gm.w, h: gm.h, dpr: gm.dpr, bg: bg.canvas, ground: bg.ground, sun: gmSunAt(hd), shade: bg.shade, skyTop: gmHexRGB(FL.COL.skyTop), skyHor: gmHexRGB(FL.COL.skyLow), shot: gmClipShot(res, sw) });
    } catch (e) { clip = null; }
    if (!clip) { gmClipOff = true; done(); return; }
    const me = gm, skip = $('.gm-skip', gm.box);
    gm.phase = 'clip';
    gmMini();
    if (skip) skip.hidden = false;
    gm.canvas.setAttribute('aria-label', `Your swing with the ${C.clubName(club, gmD().clubs).toLowerCase()}, close up and in slow motion`);
    gm.canvas.classList.remove('aim');
    let t = 0, last = 0, slow = 0, n = 0;
    const end = () => {
      if (gm !== me || !gm.clip) return;
      if (gm.raf) cancelAnimationFrame(gm.raf);
      gm.raf = 0;
      gm.clip = null;
      if (skip) skip.hidden = true;
      done();
    };
    gm.clip = { end };
    const tick = (ts) => {
      if (gm !== me || !gm.clip) return;
      const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
      last = ts;
      t += dt;
      const t0 = performance.now();
      try { clip.frame(Math.min(t, clip.duration), gm.ctx); } catch (e) { gmClipOff = true; end(); return; }
      if (++n > 3 && performance.now() - t0 > 90 && ++slow >= 3) { gmClipOff = true; end(); return; }
      if (t >= clip.duration) { end(); return; }
      gm.raf = requestAnimationFrame(tick);
    };
    gm.raf = requestAnimationFrame(tick);
  }
  // The shot in the air. In 3D the camera follows it as television does: behind him as it leaves, up and
  // after the ball, then waiting where it comes down (SC.shotCams). On a phone that shows stills, or
  // with the flat drawing, two pictures do: from behind him, then (once it's on its way down) where
  // it's landing, so he sees it come down, bounce and roll out, and the flag when it's near the pin.
  function gmFlyNow(res, after) {
    const g = gm.g3, live = !!g && !s3.still, tr = g ? SC.onGround(res.traj, g.yAt, g.hv.sun) : res.traj, o = tr.origin, aim = gmAimPoint(), made = [];
    const p = live ? s3Pace().begin() : null;
    let cut = Infinity, frame;   // when it cuts to the landing, and each moment's camera and picture
    if (live) {
      const cams = SC.shotCams(tr, gm.w, gm.h, { pin: gm.pin, aim, low: gmLow() }), clear = SC.inTheWay(cams.at(0), o, 3);
      cut = cams.cut;
      frame = (t, ts) => {
        const cam = cams.at(t), bg = s3Draw(g, cam, { k: p.k, fine: p.fine, pin: gm.pin, hole: GM.dist(cam, gm.pin) < 60, skip: t < cut ? clear : null, t: ts / 1000 });
        return bg ? { cam, bg } : null;
      };
    } else {
      const y0 = g ? o.y : 0, low = (s) => ({ x: s.x, y: s.y - y0, z: s.z }), o3 = (c, near, at) => ({ near, o3: g ? { hole: true, skip: SC.inTheWay(c, at, 4) } : null });
      const pts = [o, tr.apexPoint, tr.land, tr.rest, { x: aim.x, y: g ? g.yAt(aim.x, aim.z) : 0, z: aim.z }].concat(tr.samples.filter((s, i) => i % 6 === 4)).map(low);
      const cam = s3Lift(FL.fitBehind(pts, gm.w, gm.h, o.x, o.z, res.heading), g, y0), bg = gmBg(cam, o3(cam, 12, o));
      made.push(cam);
      let camL = null, bgL = null;
      if (tr.duration - FL.landCut(res.traj) > 0.8) {
        cut = FL.landCut(res.traj);
        camL = s3Lift(FL.fitLanding(res.traj, gm.w, gm.h, res.heading, GM.dist(tr.rest, gm.pin) < 30 ? [{ x: gm.pin.x, y: 0, z: gm.pin.z }] : []), g, tr.land.y);
        bgL = gmBg(camL, o3(camL, 25, null));
        made.push(camL);
      }
      frame = (t) => t >= cut ? { cam: camL, bg: bgL } : { cam, bg };
    }
    const skip = $('.gm-skip', gm.box);
    if (skip) skip.hidden = false;
    gm.phase = 'flight';
    gmMini();
    gm.canvas.setAttribute('aria-label', 'The shot from behind the ball');
    gm.canvas.classList.remove('aim', 'eye');
    const fl = gm.fl = { cut, tr, t: 0, last: 0, after, done: false };
    const end = () => {
      if (!gm || fl.done) return;
      fl.done = true;
      if (gm.raf) cancelAnimationFrame(gm.raf);
      gm.raf = 0;
      if (skip) skip.hidden = true;
      made.forEach((c) => gm.bgs.delete(c));
      gm.fl = null;
      after();
    };
    fl.end = end;
    const tick = (ts) => {
      if (!gm || gm.fl !== fl) return;
      const gap = fl.last ? ts - fl.last : 0;
      fl.last = ts;
      fl.t += Math.min(0.05, gap / 1000);
      if (p && gap) { p.took(gap); if (p.poor) s3.still = true; }   // (the next shot gets stills)
      if (fl.t >= cut && !fl.landed) { fl.landed = true; gm.canvas.setAttribute('aria-label', 'Where the ball lands, and how it rolls'); }
      const t = Math.min(fl.t, tr.duration), f = frame(t, ts);
      if (!f) { gmFlat(); end(); return; }
      gm.ctx.clearRect(0, 0, gm.w, gm.h);
      FL.drawFrame(gm.ctx, { cam: f.cam, view: 'game', bg: f.bg, past: [], cur: tr, t, hud: true, shot: g ? SC.drawShot : null });
      if (fl.t >= tr.duration + GM_HOLD) { end(); return; }
      gm.raf = requestAnimationFrame(tick);
    };
    gm.raf = requestAnimationFrame(tick);
  }
  const GM_MADE = { thin: ['A thin mis-hit', 'it came off low and ran'], fat: ['A fat mis-hit', 'it came up well short'], toe: ['Off the toe', 'a weak mis-hit'], shank: ['A shank', 'it shot off to the side'] };
  function gmSessionOf(shot) { return gmD().sessions.find((s) => C.sessionShots(s).indexOf(shot) >= 0) || null; }
  function gmAfterShot(res, info, shot) {
    const card = gm.card, name = C.clubName(shot.club, gmD().clubs);
    const flown = `${Math.round(res.carry)} carry${Math.abs(res.total - res.carry) >= 1 ? `, ${Math.round(res.total)} total` : ''}`;
    const title = (info.kind === 'meter' ? GM.timingWord(info.e) + ' · ' : info.kind === 'real' ? info.rep.shape + ' · ' : info.screen ? 'Off the screen · ' : 'From the range · ') + `${name} · ${flown}`;
    const nb = res.next, d = nb ? GM.dist(nb, gm.pin) : 0;
    const where = nb ? `${GM_WHERE[nb.lie] || GM.LIE_WORDS[nb.lie]}, ${nb.lie === 'green' ? gmFtText(d * 3) + ' from the hole' : gmYds(d) + ' to the pin'}.` : '';
    let line = where, kind = '';
    if (res.result === 'holed') { line = card.strokes === 1 ? 'Hole in one!' : 'In the hole!'; kind = 'great'; }
    else if (res.result === 'water' || res.result === 'penalty') {
      const into = res.result === 'water' ? 'In the water' : 'In the penalty area';
      line = res.rehit ? `${into}. One penalty stroke: the bank where it went in is too steep to drop on, so hit again from the same spot.` : `${into}. One penalty stroke: drop where it went in. ${where}`;
      kind = 'bad';
    }
    else if (res.result === 'ob') { line = 'Out of bounds. One penalty stroke: hit again from the same spot.'; kind = 'bad'; }
    else if (res.result === 'tree') line = `Hit a tree! ${where}`;
    else if ((info.pick && info.pick.grade === 'mishit') || (info.rep && info.rep.mis)) kind = 'bad';
    if (info.kind === 'real') {
      if (card.done && card.picked) line = `${line ? line + ' ' : ''}That’s double par, so you pick up.`;
      gmMsgHtml(title, line, gmSwingReportHtml(info.rep), kind);
      if (card.done) { gm.phase = 'holed'; gm.ballHidden = res.result === 'holed'; if (res.next) gm.ball = res.next; gmView(); gmControls(); gmDraw(); return; }
      gm.ball = res.next;
      gmNewSpot();
      return;
    }
    let sub = '';
    const real = info.pick && info.pick.shot, sess = real ? gmSessionOf(real) : null;
    if (real) {
      const side = C.isNum(real.offline_ft) && Math.round(Math.abs(real.offline_ft)) ? `, ${Math.round(Math.abs(real.offline_ft))} ft ${real.offline_ft < 0 ? 'left' : 'right'}` : '';
      const how = [Math.round(info.power * 100) < 100 ? `at ${Math.round(info.power * 100)}% power` : '', GM_FROM[info.lie] || ''].filter(Boolean).join(', ');
      const wasMis = (gm.pools[shot.club] || { mis: [] }).mis.indexOf(real) >= 0;
      // A club with too few shots to pick from: the timing turned it, or made a mis-hit from it.
      const turned = !info.pick.made && Math.abs(info.pick.turned || 0) >= 4 ? ` Your timing ${info.pick.turned * (gmHand() === 'L' ? -1 : 1) < 0 ? 'pulled' : 'pushed'} it ${info.pick.turned < 0 ? 'left' : 'right'}.` : '';
      sub = info.pick.made ? `${GM_MADE[info.pick.made][0]} with your ${name.toLowerCase()}${how ? ` (${how})` : ''}: ${GM_MADE[info.pick.made][1]}.`
        : real.chart ? `It flew like your ${name.toLowerCase()} on your yardage chart: ${C.fmtRaw(Math.round(real.carry_yds))} yds carry${how ? `. This one was ${how}` : ''}.${turned}`
        : `${wasMis ? 'A mis-hit, like' : 'It flew like'} your ${name.toLowerCase()}${sess ? ` on ${C.fmtDate(sess.date, { short: true })}` : ''}${real.time ? ` at ${real.time}` : ''}: ${C.fmtRaw(real.carry_yds)} yds carry${side}${how ? `. This one was ${how}` : ''}.${turned}`;
    } else if (GM_FROM[info.lie]) sub = `Played ${GM_FROM[info.lie]}.`;
    if (card.done && card.picked) line = `${line ? line + ' ' : ''}That’s double par, so you pick up.`;
    // The shot he planned, and whether it came off.
    const v = info.type ? GM.shotVerdict({ type: info.type, curve: (shot.curve_ft || 0) / 3, carry: shot.carry_yds, hand: gmHand(), spun: !!shot.spun, checked: !!shot.checked, lie: info.lie, mis: info.pick && info.pick.grade === 'mishit' ? 'mis' : null }) : null;
    if (v) gmMsgHtml(title, line, `<p class="gm-plan${v.ok ? ' ok' : ''}"><b>${esc(GM.SHOTS[info.type].name)}:</b> ${esc(v.text)}</p>${sub ? `<span class="s">${esc(sub)}</span>` : ''}`, kind);
    else gmMsg(title, line, sub, kind);
    if (card.done) { gm.phase = 'holed'; gm.ballHidden = res.result === 'holed'; if (res.next) gm.ball = res.next; gmView(); gmControls(); gmDraw(); return; }
    gm.ball = res.next;
    gmNewSpot();
  }

  // ----- Putting -----
  function gmPuttDone(pos) {
    gmMeterStop();
    const ft = GM.dist(gm.ball, gm.pin) * 3, m = gm.meter, e = (pos - m.target) / m.win;
    gmMeterText(Math.abs(e) < 0.25 ? 'Nice pace' : e < 0 ? (e < -1 ? 'Way short' : 'A little short') : (e > 1 ? 'Way long' : 'A little long'));
    gmPutt(ft, GM.putt(ft, e, gmRnd(), gmLie()));
  }
  function gmPutt(ft, res, rep) {
    const b = gm.ball, hd = GM.headingTo(b, gm.pin), H = gm.H;
    let end = res.holed ? { x: gm.pin.x, z: gm.pin.z } : FL.offsetPoint(b.x, b.z, hd, res.along / 3, res.side / 3);
    // A putt stays on the green or the fringe: one that runs off stops at the edge.
    for (let k = 0; k < 30 && !res.holed && !/^(green|fringe)$/.test(GM.lieAt(H, end.x, end.z)); k++) end = { x: end.x + (b.x - end.x) * 0.08, z: end.z + (b.z - end.z) * 0.08 };
    const lie = res.holed ? 'holed' : GM.lieAt(H, end.x, end.z), left = res.holed ? 0 : GM.dist(end, gm.pin) * 3;
    const stroke = { kind: 'putt', club: 'Putter', from: [r1(b.x), r1(b.z)], to: [r1(end.x), r1(end.z)], lie0: b.lie, lie, result: res.holed ? 'holed' : 'ok', penalty: 0, ft: r1(ft) };
    if (rep) stroke.sw = gmSwingRecord(rep);
    gmCommit(stroke, res.holed ? null : { x: end.x, z: end.z, lie: /^(green|fringe)$/.test(lie) ? lie : 'fringe' }, res.holed);
    const card = gm.card, report = rep ? gmPuttReportHtml(rep, ft) : '';
    const msg = () => {
      if (res.holed) gmMsgHtml(ft >= 20 ? 'What a putt!' : 'In the hole!', ft <= GM.TAP_IN ? 'Tapped in.' : `${gmFtText(ft)} putt.`, report, 'great');
      else gmMsgHtml(`${gmFtText(ft)} putt`, `${res.along < ft ? 'Short' : 'Past the hole'}: ${gmFtText(left)} left.${card.done ? ' That’s double par, so you pick up.' : ''}`, report);
      gm.ball = res.holed ? { x: gm.pin.x, z: gm.pin.z, lie: 'green' } : { x: end.x, z: end.z, lie: /^(green|fringe)$/.test(lie) ? lie : 'fringe' };
      if (card.done) { gm.phase = 'holed'; gm.ballHidden = res.holed; gmView(); gmControls(); gmDraw(); return; }
      gmNewSpot();
    };
    gmRoll(b, end, res.holed, msg);
  }
  // The putt rolling, slowing to a stop (or dropping in): on the map, or in 3D from behind it, the camera
  // following it up to the hole.
  function gmRoll(from, to, holed, after) {
    gm.busy = true;
    gmMeterText();
    gmPadText();
    if (REDUCED) { gm.busy = false; after(); return; }
    const len = GM.dist(from, to) * 3, T = gmClamp(0.6 + len / 22, 0.7, 2.6);
    gm.phase = 'roll';
    let t0 = 0, last = 0;
    const p = gm.g3 && !s3.still ? s3Pace().begin() : null;
    const tick = (ts) => {
      if (!gm) return;
      if (!t0) t0 = ts;
      if (p && last) { p.took(ts - last); if (p.poor) s3.still = true; }
      last = ts;
      const u = Math.min(1, (ts - t0) / 1000 / T), f = 1 - (1 - u) * (1 - u);
      gm.rollPos = { x: from.x + (to.x - from.x) * f, z: from.z + (to.z - from.z) * f };
      gm.ballHidden = holed && u >= 1;
      gm.rolled = p && !s3.still ? f : 0;
      gmDraw();
      if (u < 1) { gm.raf = requestAnimationFrame(tick); return; }
      gm.raf = 0;
      setTimeout(() => { if (!gm) return; gm.busy = false; gm.rollPos = null; after(); if (gm) gm.rolled = 0; }, holed ? 700 : 250);
    };
    gm.raf = requestAnimationFrame(tick);
  }

  // ----- The round -----
  // The ways a round's shots were played, in the order first used: ['swing', 'meter', 'live'].
  function gmModesOf(r) {
    const out = [];
    (r.cards || []).forEach((c) => (c.shots || []).forEach((x) => {
      const m = x.kind === 'real' ? 'swing' : x.kind === 'meter' || x.kind === 'live' ? x.kind : null;
      if (m && out.indexOf(m) < 0) out.push(m);
    }));
    return out.length ? out : [r.mode];
  }
  function gmFinish(r) {
    if (r.finished) return;
    r.finished = true;
    if (gm && gm.who) {
      const m = tgMatch(gm.st);
      if (m && m.players.every((p) => p.round.cards.every((c) => c.done))) tgSave(gm.st, m);
      return;
    }
    const t = GM.totals(r);
    gm.st.history = [{ date: todayISO(), course: r.course, tee: r.tee, holes: t.holes, label: r.label || '', strokes: t.strokes, par: t.par, toPar: t.toPar, mode: r.mode, modes: gmModesOf(r), scores: r.cards.map((c) => c.score) }]
      .concat(gm.st.history || []).slice(0, 20);
  }
  function gmCanvasTap(e) {
    if (!gm) return;
    if (gm.phase === 'flight' && gm.fl) { gm.fl.end(); return; }
    if (gm.phase === 'intro' && gm.intro) { gm.intro.end(); return; }
    if (gm.phase === 'clip' && gm.clip) { gm.clip.end(); return; }
    if (gm.phase !== 'aim' || gm.busy || gmSwinging()) return;
    if (gm.dragged) { gm.dragged = false; return; }   // the end of a turn, not a tap
    const r = gm.canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    if (gmEye()) { gmTurnTo(sx, sy); return; }
    const p = FL.unproject(gm.mapCam, sx, sy);
    if (!p) return;
    gm.aim = { x: p.x, z: p.z };
    gmAimText();
    gmDraw();
  }
  function gmStartRound() {
    const st = gmState(), pools = gmPools(), set = gmSettings(st, pools), course = gmCourse(set.course);
    const old = gmRound(st);
    if (old && !old.finished && old.cards.some((c) => !c.done)) {
      if (!window.confirm('Start a new round? The one you’re playing ends.')) return;
      if (old.cards.some((c) => c.done)) {
        const t = GM.totals(old);
        st.history = [{ date: todayISO(), course: old.course, tee: old.tee, holes: t.played, label: `${t.played} of ${old.label || plural(t.holes, 'hole')}`, strokes: t.strokes, par: t.par, toPar: t.toPar, mode: old.mode, modes: gmModesOf(old), scores: old.cards.filter((c) => c.done).map((c) => c.score) }]
          .concat(st.history || []).slice(0, 20);
      }
    }
    const holes = gmHolesOf(set, course);
    const mode = Object.keys(pools).length ? set.mode : 'live';
    st.round = GM.newRound(course, { tee: set.tee, holes, mode, easy: set.easy, date: todayISO() });
    st.round.v2 = 2;
    st.round.label = set.holes === 'one' ? `Hole ${+set.one}` : GM_HOLES[set.holes] || '';
    gmStore(st);
    Object.assign(ui.game, { setup: false, card: false, dir: null, tg: false });
    gmScrollOnLoad = !COURSES.loaded(course.id) || s3Waiting(course.id);   // a course still loading brings the hole into view once it's in
    renderGame();
    gmScrollTop();
  }
  // Bring the hole's title and map into view (they sit below the header and goals).
  // In 3D with no room for its title as well, the picture comes first.
  function gmScrollTop() {
    const top = $('.gm-top') || $('#view-game'), pic = gm && gm.g3 ? gm.canvas : null;
    if (!top) return;
    const first = pic && pic.getBoundingClientRect().bottom - top.getBoundingClientRect().top + gmUnder() > gmRoom() ? pic : top;
    first.scrollIntoView({ block: 'start' });
  }
  function gmEndRound() {
    const st = gm ? gm.st : gmState(), r = gmRound(st);
    if (!r) return;
    const t = GM.totals(r);
    if (!window.confirm(t.played ? `End this round? Your ${plural(t.played, 'hole')} so far go in Your rounds.` : 'End this round?')) return;
    if (t.played && !r.finished) {
      st.history = [{ date: todayISO(), course: r.course, tee: r.tee, holes: t.played, label: `${t.played} of ${r.label || plural(t.holes, 'hole')}`, strokes: t.strokes, par: t.par, toPar: t.toPar, mode: r.mode, modes: gmModesOf(r), scores: r.cards.filter((c) => c.done).map((c) => c.score) }]
        .concat(st.history || []).slice(0, 20);
    }
    st.round = null;
    gmStore(st);
    gmStop();
    Object.assign(ui.game, { setup: false, card: false });
    renderGame();
    window.scrollTo(0, 0);
  }
  function gmResize() {
    if (!gm) return;
    // The phone turned in the middle of a swing or a film: that carries on, whole and in its own shape,
    // and the next view is laid out for the new one (gmControls).
    if (gm.busy || gm.phase === 'flight' || gmSwinging()) {
      gm.turned = true;
      gm.box.classList.toggle('side', !!gm.side && gm.box.clientWidth >= 540);
      if (gm.g3 && gm.busy) { gm.canvas.style.height = Math.min(gm.h, Math.max(240, gmRoom())) + 'px'; gmScrollTop(); }
      return;
    }
    const over = gm.over, tall = gm.tall, side = gm.side, r = gm.canvas.getBoundingClientRect();
    gmLayout();
    gmSize();
    if (gm.over !== over || gm.tall !== tall || gm.side !== side) gmControls(); else if (gm.pad) gmPadSetup(gm.pad.kind);
    gmDraw();
    if (gm.side !== side && r.bottom > 0 && r.top < window.innerHeight) gmScrollTop();   // (turned while he's looking at it)
  }

  // ----- Playing together: pass the phone, a hole at a time -----
  // Two to four players play the course, tees and holes picked above on one phone, each with his
  // own clubs (his range shots, his bag, the way he swings): one plays the whole hole, then hands
  // the phone on. Each has a round of his own (the cards a round alone has) on the same pins, and
  // GolfGame.matchOf sums them up: stroke play or skins, the strokes each player gets (by the
  // card's handicap row), closest to the pin on the par 3s and the longest drive on the others.
  // The game is this phone's, not one player's: LS.together = { tg: 1, last (the setup), match,
  // history }. match: { v: 1, course, tee, label, game, players: [{ id, name, hand, strokes,
  // round }], order (who plays the hole, in turn: the honour first), hole (its card's index),
  // ready (the player who took the phone for it), over, saved }. Another player's clubs come from
  // his data file as this phone last had it, with his changes made here: read, never written.
  const TG_KEY = LS + '.together', TG_MAX = 4;
  const TG_GAMES = [['stroke', 'Stroke play'], ['skins', 'Skins']];
  const tgTried = new Set(), tgMemo = new Map();
  let tgShowing = false;
  function tgState() { const t = loadJSON(TG_KEY); return Object.assign(t && typeof t === 'object' && !Array.isArray(t) ? t : {}, { tg: 1 }); }
  function tgStore(t) { gmStore(t); }
  function tgName(id) { const p = players.find((x) => x.id === id); return p ? p.name : cap(id); }
  function tgGameName(g) { return g === 'skins' ? 'Skins' : 'Stroke play'; }
  // The game in progress (or just over), if this page can carry on with it: a known course, and
  // every player's round in shape on the same holes. Anything else is set aside.
  function tgMatch(t) {
    const m = t && t.match;
    if (!m || typeof m !== 'object' || m.v !== 1 || !COURSES || !COURSES.get(m.course) || !Array.isArray(m.players) || m.players.length < 2) return null;
    if (!m.players.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && gmRound({ round: p.round }))) return null;
    const holes = m.players[0].round.cards.map((c) => c.n).join();
    if (!m.players.every((p) => p.round.cards.map((c) => c.n).join() === holes && p.round.tee === m.players[0].round.tee)) return null;
    const n = m.players[0].round.cards.length;
    if (!(Number.isInteger(m.hole) && m.hole >= 0 && m.hole < n)) m.hole = 0;
    if (!Array.isArray(m.order) || m.order.length !== m.players.length || !m.players.every((p, i) => m.order.indexOf(i) >= 0)) m.order = m.players.map((p, i) => i);
    m.players.forEach((p) => { if (!Number.isInteger(p.strokes) || p.strokes < 0) p.strokes = 0; });
    return m;
  }
  function tgSum(m) { return GM.matchOf(m.players, gmCourse(m.course)); }
  // Who's up on the hole: the first in turn who hasn't finished it (none once all have).
  function tgCurrent(m) { const i = m.order.find((k) => !m.players[k].round.cards[m.hole].done); return i === undefined ? null : m.players[i]; }
  // A player's data from this phone: his data file as last loaded here (on his page, or for a
  // game together) with his changes made here on top, merged the way his own page merges them.
  function tgData(id) {
    if (id === playerId) return data;
    let b = null, l = null;
    try { b = localStorage.getItem(LS + '.' + id + '.bundle'); l = localStorage.getItem(LS + '.' + id + '.local'); } catch (e) { return null; }
    if (!b) return null;
    const k = b.length + ':' + (l || '').length, hit = tgMemo.get(id);
    if (hit && hit.k === k && hit.b === b && hit.l === l) return hit.d;
    let file = null;
    try { file = JSON.parse(b); } catch (e) { file = null; }
    if (!file || !Array.isArray(file.sessions)) return null;
    const lo = C.reconcileLocal(file.sessions, loadLocal(LS + '.' + id + '.local')).local;
    const d = {
      clubs: Object.assign({}, file.clubs || {}, lo.clubs || {}), equipment: file.equipment || null, yardageChart: C.yardageChart(file.yardage_chart),
      sessions: C.mergeLocalSessions(file.sessions, lo).map((x) => Object.assign({}, x.s, { _source: x.source })), file
    };
    tgMemo.set(id, { k, b, l, d });
    return d;
  }
  function tgHand(id) { const g = loadJSON(LS + '.' + id + '.game'); return g && g.last && g.last.hand === 'L' ? 'L' : 'R'; }
  // A player in the game: his clubs as the game plays them (GolfGame.playPools: his recent shots).
  function tgWho(p) {
    const d = tgData(p.id);
    if (!d) return null;
    const pools = p.id === playerId ? gmPools() : GM.playPools(d.sessions, d.equipment, d.yardageChart, (list) => C.recentSessions(list));
    return { id: p.id, name: p.name, hand: p.hand === 'L' ? 'L' : 'R', data: d, pools };
  }
  // The other players' data files, fetched once each time the page opens, so the game plays their
  // newest shots and a player whose file isn't on this phone yet can join. With a GitHub key it
  // reads the repo, as each player's own page does (the site can be a minute behind a round or
  // goal this phone just saved there), and the site's copy then only fills in for a file this
  // phone doesn't have. So does a copy from the service worker (no signal).
  function tgFetch(id, done) {
    const p = players.find((x) => x.id === id);
    if (!p || id === playerId || tgTried.has(id)) return;
    tgTried.add(id);
    const site = (fill) => fetch(p.file, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) return null;
      const copy = fill || !!r.headers.get('X-Offline-Copy');
      return r.json().then((d) => ({ d, copy }));
    });
    const load = ghReady() ? ghGetFile(p.file).then((f) => ({ d: JSON.parse(f.text), copy: false }), () => site(true)) : site(false);
    load.then((got) => {
      if (!got || !got.d || !Array.isArray(got.d.sessions)) return;
      const k = LS + '.' + id + '.bundle', old = loadJSON(k);
      if ((got.copy && old) || JSON.stringify(old) === JSON.stringify(got.d)) return;
      saveJSON(k, got.d);
      if (done) done();
    }).catch(() => { /* no signal: this phone's copy, if it has one */ });
  }
  // Once a file comes in: the setup's players again, or the turn of a player whose shots weren't here.
  function tgFetchAll() {
    players.forEach((p) => tgFetch(p.id, () => {
      if (ui.tab !== 'game') return;
      if ($('#tgBox')) tgRefresh(); else if ($('#tgMissing') && !gm) renderGame();
    }));
  }
  // His unofficial handicap index from his real rounds (the Rounds tab), or null.
  function tgIndex(id) {
    if (!BK) return null;
    try { return BK.handicap(bkDone(bkState(id))).index; } catch (e) { return null; }
  }
  // The players picked (in the players' order), those whose clubs this phone has.
  function tgPicked(t) {
    const want = t.last && Array.isArray(t.last.players) ? t.last.players : players.map((p) => p.id);
    return players.filter((p) => want.indexOf(p.id) >= 0 && tgData(p.id)).map((p) => p.id).slice(0, TG_MAX);
  }
  // The strokes each player gets: what was set here, or, once every player has a handicap index,
  // the difference from the lowest course handicap (BK.playedHcp: from the tees' rating and slope
  // where the course list has the USGA's, Harding Park's; without them, the index as it is). Both
  // are for 18 holes, and in proportion for fewer: one set here is kept per 18 holes
  // (t.last.strokes18), so 12 is 6 over nine holes and 1 on one hole.
  const TG_MAX_STROKES = 54;
  function tgSet18(t) { return t.last && t.last.strokes18 && typeof t.last.strokes18 === 'object' ? t.last.strokes18 : {}; }
  function tgByHand(t, id) { const v = tgSet18(t)[id]; return Number.isInteger(v) && v >= 0; }
  function tgAllIndexed(ids) { return ids.length > 0 && ids.every((id) => tgIndex(id) !== null); }
  // A player's course handicap on the holes and tees picked (null without an index).
  function tgHcp(idx, set, course) {
    return idx === null ? null : BK.playedHcp(idx, bkTeeRate(course.id, set.tee), course.holes, gmHolesOf(set, course));
  }
  function tgStrokes(t, ids, set, course) {
    const holes = gmHolesOf(set, course).length, by = tgSet18(t), idx = ids.map(tgIndex), all = ids.length > 0 && idx.every((v) => v !== null), ch = idx.map((v) => tgHcp(v, set, course) || 0);
    const low = all ? Math.min.apply(null, ch) : 0;
    return ids.map((id, k) => (tgByHand(t, id) ? Math.round(by[id] * holes / 18) : all ? ch[k] - low : 0));
  }
  function tgSetupHtml(t, set, course) {
    const ids = tgPicked(t), game = t.last && t.last.game === 'skins' ? 'skins' : 'stroke', holes = gmHolesOf(set, course).length, strokes = tgStrokes(t, ids, set, course), rated = bkTeeRate(course.id, set.tee);
    const most = Math.round(TG_MAX_STROKES * holes / 18), byHand = ids.some((id) => tgByHand(t, id));
    const missing = players.filter((p) => !tgData(p.id)).map((p) => p.name);
    const chips = players.map((p) => `<button type="button" class="chip" data-action="tg-who" data-v="${esc(p.id)}" aria-pressed="${ids.indexOf(p.id) >= 0}"${tgData(p.id) ? '' : ' disabled'}>${esc(p.name)}</button>`).join('');
    const rows = ids.map((id, k) => {
      const who = tgWho({ id, name: tgName(id), hand: tgHand(id) }), n = who ? Object.keys(who.pools).length : 0, idx = tgIndex(id), nm = tgName(id);
      const chart = who && n && Object.keys(who.pools).every((c) => who.pools[c].chart);
      const sub = [n ? (chart ? 'Yardage chart' : plural(n, 'club')) : 'No range shots yet: types in shots at the range', idx !== null ? `Index ${bkIdx(idx)}` : '', idx !== null && rated ? `Course handicap ${tgHcp(idx, set, course)}${holes === 18 ? '' : ` for ${plural(holes, 'hole')}`}` : '', who && who.hand === 'L' ? 'Left-handed' : ''].filter(Boolean).join(' · ');
      return `<li><span class="tg-nm">${esc(nm)}<span class="sub">${esc(sub)}</span></span>
        <span class="bk-step"><button type="button" class="bk-sb" data-action="tg-str" data-v="${esc(id)}" data-d="-1" aria-label="${esc(nm)}’s strokes: one fewer"${strokes[k] > 0 ? '' : ' disabled'}>−</button>
        <output aria-label="${esc(nm)}’s strokes">${strokes[k]}</output><button type="button" class="bk-sb" data-action="tg-str" data-v="${esc(id)}" data-d="1" aria-label="${esc(nm)}’s strokes: one more"${strokes[k] < most ? '' : ' disabled'}>+</button></span></li>`;
    }).join('');
    return `<h2>Play together</h2>
      <div class="card tg-setup">
        <p class="note">Pass the phone: each player plays a hole with their own clubs, then hands it on. Everyone plays the course, tees and holes above, with the same pins.</p>
        <div class="field"><span class="label" id="tgWhoL">Who’s playing</span>
          <div class="chips" role="group" aria-labelledby="tgWhoL">${chips}</div>
          ${missing.length ? `<p class="hint">${esc(andList(missing))}: not on this phone yet. Open the page with a signal to load their shots.</p>` : ''}</div>
        <div class="field"><span class="label" id="tgGameL">Game</span>
          <div class="chips" role="group" aria-labelledby="tgGameL">${TG_GAMES.map(([v, l]) => `<button type="button" class="chip" data-action="tg-game" data-v="${v}" aria-pressed="${v === game}">${l}</button>`).join('')}</div>
          <p class="hint">${game === 'skins' ? 'Each hole is worth a skin, won by the one lowest score. A tie carries it on to the next hole.' : 'The fewest strokes wins, after taking off the strokes each player gets.'}</p></div>
        ${ids.length ? `<div class="field"><span class="label">Strokes each player gets</span><ul class="plain tg-list">${rows}</ul>
          <p class="hint">They come off the hardest holes first, by the scorecard’s handicap row, and go up and down with the number of holes (half over nine). Once everyone has a handicap index (Rounds tab), they start at the difference${rated ? ` in course handicaps from the ${esc(rated.name)} tees (the USGA’s rating ${rated.rating} and slope ${rated.slope})` : ''}.</p>
          ${byHand ? `<div class="row-actions"><button type="button" class="btn small ghost" data-action="tg-str-reset">${tgAllIndexed(ids) ? 'Back to the handicap indexes' : 'Back to no strokes'}</button></div>` : ''}</div>` : ''}
        <p class="hint">On every hole: closest to the pin on the par 3s (tee shots on the green) and the longest drive on the par 4s and 5s (in the fairway).</p>
        <div class="row-actions"><button type="button" class="btn block primary" data-action="tg-start"${ids.length >= 2 ? '' : ' disabled'}>${icon('flag')}<span>Tee off together</span></button></div>
        ${ids.length >= 2 ? '' : '<p class="hint">Pick two or more players.</p>'}
        ${tgPastHtml(t)}
      </div>`;
  }
  // The last few games together: who won, and everyone's score.
  function tgPastHtml(t) {
    const h = (Array.isArray(t.history) ? t.history : []).filter((g) => g && Array.isArray(g.players) && g.players.length).slice(0, 3);
    if (!h.length) return '';
    const won = (g) => { const w = Array.isArray(g.won) ? g.won : []; return w.length === 1 ? `${w[0]} won` : w.length ? `${andList(w)} tied` : ''; };
    return `<h4 class="tg-h">Games together</h4><ul class="plain gm-rounds">${h.map((g) => `<li><span>${esc(C.fmtDate(g.date, { short: true }))} · ${esc(COURSES.get(g.course) ? COURSES.get(g.course).name : 'Another course')} · ${esc(g.label || plural(g.holes, 'hole'))} · ${esc(tgGameName(g.game).toLowerCase())}</span>
      <span class="sc">${esc(won(g))}</span>
      <span class="tg-ps">${esc(g.players.map((p) => `${p.name} ${p.strokes}${g.game === 'skins' ? ` (${plural(p.skins || 0, 'skin')})` : ''}`).join(' · '))}</span></li>`).join('')}</ul>`;
  }
  function tgGoingHtml(m) {
    const course = gmCourse(m.course), card = m.players[0].round.cards[m.hole], cur = tgCurrent(m);
    return `<div class="card">
        <div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">Game together in progress</h3></div>
        <p class="note">${esc(andList(m.players.map((p) => p.name)))} at ${esc(course.name)}, ${esc(gmTeeName(course, m.tee))} tees: ${esc(tgGameName(m.game).toLowerCase())}, ${cur ? `${esc(cur.name)} is up on hole ${card.n}` : `hole ${card.n} is done`}.</p>
        <div class="row-actions"><button class="btn" data-action="tg-continue">Carry on</button></div></div>`;
  }
  // The setup's card again (a player, the game or the strokes changed), keeping the page where it is.
  function tgRefresh() {
    const box = $('#tgBox');
    if (!box) return;
    const spot = focusSpot(document.activeElement), st = gmState(), set = gmSettings(st, gmPools());
    box.innerHTML = tgSetupHtml(tgState(), set, gmCourse(set.course));
    keepFocus(spot);
  }
  function tgStart() {
    const st = gmState(), set = gmSettings(st, gmPools()), course = gmCourse(set.course), t = tgState(), ids = tgPicked(t);
    if (ids.length < 2) { toast('Pick two or more players'); return; }
    const old = tgMatch(t);
    if (old && !old.over) {
      if (!window.confirm('Start a new game together? The one being played ends.')) return;
      tgSave(t, old);
    }
    const holes = gmHolesOf(set, course), seed = Math.floor(Math.random() * 1e9), strokes = tgStrokes(t, ids, set, course);
    const label = set.holes === 'one' ? `Hole ${+set.one}` : GM_HOLES[set.holes] || '';
    const ps = ids.map((id, k) => {
      const p = { id, name: tgName(id), hand: tgHand(id), strokes: strokes[k] }, who = tgWho(p);
      const mode = who && Object.keys(who.pools).length ? set.mode : 'live';
      p.round = Object.assign(GM.newRound(course, { tee: set.tee, holes, mode, easy: set.easy, date: todayISO(), seed }), { v2: 2, label });
      return p;
    });
    t.match = { v: 1, started: todayISO(), course: course.id, tee: set.tee, label, game: t.last && t.last.game === 'skins' ? 'skins' : 'stroke', players: ps, order: ps.map((p, i) => i), hole: 0, ready: null, over: false };
    tgStore(t);
    Object.assign(ui.game, { setup: false, card: false, dir: null, tg: true });
    gmScrollOnLoad = !COURSES.loaded(course.id) || s3Waiting(course.id);
    renderGame();
    gmScrollTop();
  }
  // The game's holes that everyone has finished go in each player's rounds (on this phone), with
  // who he played with, and the game in the games together. Once only.
  function tgSave(t, m) {
    if (m.saved) return;
    const sum = tgSum(m), k = sum.holes.length;
    if (!k) return;
    m.saved = true;
    const all = m.players[0].round.cards.length, name = m.label || plural(all, 'hole'), label = k === all ? name : `${k} of ${name}`, day = todayISO();
    m.players.forEach((p, i) => {
      const tt = sum.totals[i];
      const entry = { date: day, course: m.course, tee: m.tee, holes: k, label, strokes: tt.gross, par: tt.par, toPar: tt.toPar, mode: p.round.mode, modes: gmModesOf(p.round),
        scores: p.round.cards.slice(0, k).map((c) => c.score), with: m.players.filter((q) => q !== p).map((q) => q.name) };
      const gk = LS + '.' + p.id + '.game', g = loadJSON(gk), g2 = g && typeof g === 'object' && !Array.isArray(g) ? g : {};
      g2.history = [entry].concat(Array.isArray(g2.history) ? g2.history : []).slice(0, 20);
      saveJSON(gk, g2);
    });
    const won = GM.matchLeaders(sum, m.game).map((i) => m.players[i].name);
    t.history = [{ date: day, course: m.course, tee: m.tee, label, holes: k, game: m.game, won,
      players: m.players.map((p, i) => ({ id: p.id, name: p.name, strokes: sum.totals[i].gross, toPar: sum.totals[i].toPar, net: sum.totals[i].net, given: p.strokes, skins: sum.totals[i].skins })) }]
      .concat(Array.isArray(t.history) ? t.history : []).slice(0, 10);
  }
  function tgEnd() {
    const t = gm && gm.who ? gm.st : tgState(), m = tgMatch(t);
    if (!m) return;
    const k = tgSum(m).holes.length;
    if (!window.confirm(k ? `End the game? The ${plural(k, 'hole')} everyone has finished go in each player’s rounds.` : 'End the game?')) return;
    gmStop();
    if (k) { tgSave(t, m); Object.assign(m, { over: true, ended: true }); } else t.match = null;
    tgStore(t);
    Object.assign(ui.game, { setup: !k, card: false, tg: k ? true : null });
    renderGame();
    window.scrollTo(0, 0);
  }
  function renderTogether(el, t, m) {
    gmStop();
    tgFetchAll();   // the other players' newest shots, when the page opens straight into the game
    if (m.over) { el.innerHTML = tgOverHtml(m, tgSum(m)); return; }
    if (!COURSES.loaded(m.course) || s3Waiting(m.course)) { gmLoadCourse(el, m.course, 'tg-continue'); return; }
    const cur = tgCurrent(m), sum = tgSum(m);
    m.players.forEach((p) => { p.round.idx = m.hole; });
    if (!cur) { el.innerHTML = tgHoleHtml(m, sum); return; }
    if (m.ready !== cur.id) { el.innerHTML = tgPassHtml(m, cur, sum); return; }
    const who = tgWho(cur);
    if (!who) {
      el.innerHTML = `<div class="card" id="tgMissing"><p class="note">${esc(cur.name)}’s shots aren’t on this phone. Connect to the internet, then try again.</p>
        <div class="row-actions"><button class="btn" data-action="tg-retry">Try again</button><button class="btn ghost" data-action="tg-quit">End game</button></div></div>`;
      return;
    }
    who.seen = m.players.some((p) => p !== cur && p.round.cards[m.hole].intro);
    el.innerHTML = gmPlayHtml(cur.round, who, m);
    gmMount(t, cur.round, who.pools, who);
  }
  function tgTopHtml(m, card, sum) {
    const course = gmCourse(m.course), def = course.holes.find((h) => h.n === card.n), worth = sum.carry + 1;
    return `<div class="gm-top">
        <div class="gm-title"><h2>Hole ${card.n} <span class="gm-par">· par ${card.par} · ${card.yds} yds</span></h2>
          <span class="gm-total">${m.game === 'skins' ? (worth > 1 ? `Worth ${worth} skins` : 'Skins') : 'Stroke play'}</span></div>
        <p class="gm-note">${esc(def ? def.note : '')}</p>
      </div>`;
  }
  // Hand the phone over: whose turn it is, before that player sees the hole.
  function tgPassHtml(m, cur, sum) {
    const card = cur.round.cards[m.hole], k = m.players.indexOf(cur), gets = sum.gets[k][card.n] || 0;
    const first = !m.players.some((p) => p.round.cards[m.hole].done);
    const lead = first ? (m.hole === 0 ? `${cur.name} tees off first.` : `${cur.name} has the honour.`) : `Hand the phone to ${cur.name}.`;
    const who = tgWho(cur), pools = who ? who.pools : {}, cl = Object.keys(pools), chart = cl.filter((c) => pools[c].chart).length;
    const flies = cur.round.mode === 'live' || !cl.length ? `${cur.name} types in each shot from the range screen`
      : chart === cl.length ? `Every club plays ${cur.name}’s yardage chart` : chart ? `Every shot flies like ${cur.name}’s range shots, or the yardage chart’s numbers` : `Every shot flies like ${cur.name}’s own range shots`;
    return `${tgTopHtml(m, card, sum)}
      <div class="card tg-pass">
        <p class="tg-turn">${esc(cur.name)}<span>’s turn</span></p>
        <p class="note">${esc(lead)} ${esc(flies)}${gets ? `, and ${esc(cur.name)} gets ${plural(gets, 'stroke')} on this hole` : ''}.</p>
        <div class="row-actions"><button type="button" class="btn block primary" data-action="tg-go">${icon('flag')}<span>${esc(cur.name)}: play hole ${card.n}</span></button></div>
        ${tgStandHtml(m, sum)}
        ${tgFootHtml(m, sum)}
      </div>`;
  }
  function tgStandRows(m, sum) {
    const skins = m.game === 'skins';
    return m.players.map((p, i) => ({ p, i, t: sum.totals[i] })).sort((a, b) => (skins ? b.t.skins - a.t.skins : 0) || a.t.net - b.t.net || a.t.gross - b.t.gross || a.i - b.i);
  }
  // Where everyone stands after the holes all have finished.
  function tgStandHtml(m, sum) {
    if (!sum.holes.length) return '';
    const net = m.players.some((p) => p.strokes > 0), skins = m.game === 'skins';
    return `<h4 class="tg-h">After ${plural(sum.holes.length, 'hole')}</h4>
      <table class="gp-cmp tg-tab"><thead><tr><th scope="col">Player</th>${skins ? '<th scope="col">Skins</th>' : ''}<th scope="col">Strokes</th>${net ? '<th scope="col">Net</th>' : ''}</tr></thead>
      <tbody>${tgStandRows(m, sum).map(({ p, t }) => `<tr><th scope="row">${esc(p.name)}</th>${skins ? `<td>${t.skins}</td>` : ''}<td>${t.gross} <span class="tp">${GM.toParText(t.toPar)}</span></td>${net ? `<td>${t.net} <span class="tp">${GM.toParText(t.netToPar)}</span></td>` : ''}</tr>`).join('')}</tbody></table>
      ${skins && sum.carry ? `<p class="hint">${plural(sum.carry, 'skin')} carried over from a tie.</p>` : ''}`;
  }
  function tgFootHtml(m, sum) {
    return `<div class="row-actions gm-actions"><button type="button" class="btn small ghost" data-action="tg-card" aria-expanded="${!!ui.game.card}">Scorecard</button>
        <button type="button" class="btn small ghost" data-action="tg-quit">End game</button></div>
      <div class="tg-sc"${ui.game.card ? '' : ' hidden'}>${ui.game.card ? tgCardHtml(m, sum) : ''}</div>`;
  }
  // The game's card: a row for each hole, a column for each player; a dot for each stroke a
  // player gets on a hole, and the skin's winner marked.
  function tgCardHtml(m, sum) {
    const cards = m.players.map((p) => p.round.cards), skins = m.game === 'skins', given = m.players.some((p) => p.strokes > 0);
    const rows = cards[0].map((c0, i) => {
      const h = sum.holes[i];
      return `<tr${i === m.hole && !m.over ? ' class="cur"' : ''}><th scope="row">${c0.n}</th><td>${c0.par}</td>${cards.map((cs, k) => {
        const c = cs[i], got = sum.gets[k][c0.n] || 0, won = !!h && skins && h.skin.to === k;
        const v = c.done ? String(c.score) : c.strokes ? `${c.strokes}…` : '–';
        return `<td${won ? ' class="won"' : ''}>${v}${got ? `<span class="dot" aria-hidden="true">${'•'.repeat(Math.min(got, 3))}</span><span class="sr"> (${plural(got, 'stroke')} given)</span>` : ''}${won ? '<span class="sr"> (won the skin)</span>' : ''}</td>`;
      }).join('')}</tr>`;
    }).join('');
    const par = sum.holes.reduce((a, h) => a + h.par, 0);
    return `<table class="tg-card"><thead><tr><th scope="col">Hole</th><th scope="col">Par</th>${m.players.map((p) => `<th scope="col">${esc(p.name)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
      ${sum.holes.length ? `<tfoot><tr><th scope="row">${sum.holes.length < cards[0].length ? `${sum.holes.length} holes` : 'Total'}</th><td>${par}</td>${sum.totals.map((t) => `<td>${t.gross}</td>`).join('')}</tr></tfoot>` : ''}</table>
      ${given || skins ? `<p class="hint">${[given ? 'A dot is a stroke given on that hole.' : '', skins ? 'The green score won the skin.' : ''].filter(Boolean).join(' ')}</p>` : ''}`;
  }
  // A hole everyone has finished: the scores, the skin, closest to the pin or the longest drive.
  function tgHoleHtml(m, sum) {
    const h = sum.holes[m.hole], cards0 = m.players[0].round.cards, last = m.hole >= cards0.length - 1;
    if (!h) return `<div class="card"><p class="note">This hole’s scores aren’t all in.</p>${tgFootHtml(m, sum)}</div>`;
    const net = h.strokes.some((x) => x > 0), skins = m.game === 'skins', nm = (i) => `<strong>${esc(m.players[i].name)}</strong>`;
    const order = m.players.map((p, i) => i).sort((a, b) => h.net[a] - h.net[b] || h.gross[a] - h.gross[b] || m.order.indexOf(a) - m.order.indexOf(b));
    const rows = order.map((i) => {
      const c = m.players[i].round.cards[m.hole];
      return `<tr${skins && h.skin.to === i ? ' class="cur"' : ''}><th scope="row">${esc(m.players[i].name)}</th><td>${h.gross[i]} <span class="tp">${esc(c.picked ? 'Picked up' : GM.scoreName(h.gross[i], h.par))}</span></td>${net ? `<td>${h.net[i]}${h.strokes[i] ? ` <span class="tp">(${plural(h.strokes[i], 'stroke')})</span>` : ''}</td>` : ''}</tr>`;
    }).join('');
    const lines = [];
    if (skins) {
      lines.push(h.skin.to >= 0 ? `${nm(h.skin.to)} wins ${h.skin.worth > 1 ? `${h.skin.worth} skins, with ${h.skin.worth - 1} carried over` : 'the skin'}.`
        : last ? `A tie on the last hole, so ${h.skin.worth > 1 ? `its ${h.skin.worth} skins go` : 'its skin goes'} to nobody.` : `A tie, so the skin carries over: hole ${cards0[m.hole + 1].n} is worth ${h.skin.worth + 1}.`);
    }
    if (h.par === 3) lines.push(h.pin ? `Closest to the pin: ${nm(h.pin.i)}, ${h.pin.v === 0 ? 'a hole in one!' : gmFtText(h.pin.v)}.` : 'Closest to the pin: nobody’s tee shot found the green.');
    else lines.push(h.drive ? `Longest drive: ${nm(h.drive.i)}, ${gmYds(h.drive.v)}.` : 'Longest drive: nobody’s drive found the fairway.');
    const up = last ? null : GM.honourOf(m.order, h.gross)[0];
    return `<div class="gm-top"><div class="gm-title"><h2>Hole ${h.n} <span class="gm-par">· par ${h.par}</span></h2><span class="gm-total">${tgGameName(m.game)}</span></div></div>
      <div class="card tg-hole">
        <table class="gp-cmp tg-tab"><thead><tr><th scope="col">Player</th><th scope="col">Score</th>${net ? '<th scope="col">Net</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
        <ul class="plain tg-won">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>
        <div class="row-actions"><button type="button" class="btn block primary" data-action="tg-next">${last ? 'See the results' : `Next: hole ${cards0[m.hole + 1].n} · ${esc(m.players[up].name)} has the honour`}</button></div>
        ${tgStandHtml(m, sum)}
        ${tgFootHtml(m, sum)}
      </div>`;
  }
  // The game over: who won, everyone's totals and contests, and the card.
  function tgOverHtml(m, sum) {
    const course = gmCourse(m.course), skins = m.game === 'skins', net = m.players.some((p) => p.strokes > 0);
    const lead = sum.holes.length ? GM.matchLeaders(sum, m.game).map((i) => m.players[i].name) : [];
    const big = lead.length === 1 ? `${lead[0]} wins` : lead.length ? `${andList(lead)} tie` : 'Game over';
    const all = m.players[0].round.cards.length, name = m.label || plural(all, 'hole'), label = sum.holes.length === all ? name : `${sum.holes.length} of ${name}`;
    const rows = tgStandRows(m, sum).map(({ p, t }) => `<tr><th scope="row">${esc(p.name)}</th>${skins ? `<td>${t.skins}</td>` : ''}<td>${t.gross} <span class="tp">${GM.toParText(t.toPar)}</span></td>${net ? `<td>${t.net}</td>` : ''}</tr>`).join('');
    // each contest: who won it on how many holes, and the best of the game
    const won = (k) => tgStandRows(m, sum).map(({ p, t }) => ({ p, v: t[k] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)
      .map((x, j) => `<strong>${esc(x.p.name)}</strong> on ${j ? x.v : plural(x.v, 'hole')}`);
    const best = [];
    if (sum.bestDrive) best.push(`Longest drive: ${andList(won('drives'))}. The longest: <strong>${esc(m.players[sum.bestDrive.i].name)}</strong>, ${gmYds(sum.bestDrive.v)} on hole ${sum.bestDrive.n}.`);
    if (sum.bestPin) best.push(`Closest to the pin: ${andList(won('pins'))}. The closest: <strong>${esc(m.players[sum.bestPin.i].name)}</strong>, ${sum.bestPin.v === 0 ? 'a hole in one' : gmFtText(sum.bestPin.v)} on hole ${sum.bestPin.n}.`);
    if (skins && sum.carry) best.push(`${plural(sum.carry, 'skin')} tied at the end went to nobody.`);
    return `<h2>${m.ended ? 'Game ended' : 'Game over'}</h2>
      <div class="card tg-over"><div class="gm-done"><span class="big">${esc(big)}</span>
        <span class="s">${esc(tgGameName(m.game))} · ${esc(label)} at ${esc(course.name)}, ${esc(gmTeeName(course, m.tee))} tees</span></div>
        ${sum.holes.length ? `<table class="gp-cmp tg-tab"><thead><tr><th scope="col">Player</th>${skins ? '<th scope="col">Skins</th>' : ''}<th scope="col">Strokes</th>${net ? '<th scope="col">Net</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>` : ''}
        ${best.length ? `<ul class="plain tg-won">${best.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}
        <h4 class="tg-h">Scorecard</h4>${tgCardHtml(m, sum)}
        <div class="row-actions"><button class="btn block" data-action="tg-again">${icon('flag')}<span>Play again</span></button></div></div>`;
  }

  // ----- Sessions -----
  function renderSessions() {
    const el = $('#view-sessions');
    if (ui.sessionsView === 'data') { renderData(el); return; }
    leaveData();
    if (ui.sessionsView === 'photos') { renderPhotos(el); return; }
    if (ui.sessionId) {
      const s = getSession(ui.sessionId);
      if (s) { renderSessionDetail(el, s); return; }
      ui.sessionId = null;
    }
    el.innerHTML = `
      <div class="row-between"><h2>Sessions</h2>${ui.newSession ? '' : '<button class="btn small ghost" data-action="new-session">+ New session</button>'}</div>
      ${PHOTO ? `<button class="setting-row pic-start" data-action="${pic ? 'pic-back' : 'pic-pick'}"><span class="head-ico">${icon('camera')}</span><span class="set-text"><span class="set-title">${pic ? 'Back to your photos' : 'Add shots from photos'}</span><span class="set-desc">${pic ? (pic.busy ? 'Still reading them' : 'Their shots aren’t saved yet') : 'Of Toptracer’s All shots list, read on this device'}</span></span>${icon('chevron', 'chev')}</button>` : ''}
      <button class="setting-row data-link" data-action="open-data"><span class="head-ico">${icon('data')}</span><span class="set-text"><span class="set-title">Data &amp; backup</span><span class="set-desc">Player, baseline, GitHub key and backups</span></span>${icon('chevron', 'chev')}</button>
      ${ui.newSession ? newSessionForm() : ''}
      ${data.sessions.length ? `<div class="session-list">${data.sessions.slice().reverse().map(sessionCard).join('')}</div>` : emptyState(true)}
    `;
  }
  function sessionCard(s) {
    const n = shotCount(s);
    const clubs = C.sortClubs(Object.keys(C.clubData([s])));
    const badges = [];
    if (local.outbox[s.id] && s._source !== 'file') badges.push('Not on other phones yet');
    else if (s._source === 'edited') badges.push('Edited on this device');
    else if (s._source === 'local') badges.push('Added on this device');
    if (C.isSummaryOnly(s)) badges.push('Ranges only');
    if (s.id === data.baseline_session_id) badges.push('Baseline');
    const twin = /#\d+$/.exec(sessTag(s)); // two sessions alike in date, device and clubs
    return `<button class="session-card" data-action="open-session" data-id="${esc(s.id)}">
      ${calTile(s.date)}
      <span class="sc-body">
        <span class="sc-title">${esc(sessionDate(s))}</span>
        <span class="sc-meta">${esc(deviceLine(s))} · ${n ? plural(n, 'shot') : 'no individual shots'}${twin ? ' · ' + esc(twin[0]) : ''}</span>
        ${clubs.length ? `<span class="sc-clubs">${clubs.map((c) => `<span class="sc-club">${esc(c)}</span>`).join('')}</span>` : ''}
        ${badges.length ? `<span class="badges">${badges.map((b) => `<span class="badge${b === 'Baseline' ? ' base' : ''}">${esc(b)}</span>`).join('')}</span>` : ''}
      </span>${icon('chevron', 'chev')}
    </button>`;
  }
  function newSessionForm() {
    return `<div class="card">
      <h3 class="card-title">New session</h3>
      <div class="field"><label for="nsDate">Date</label><input id="nsDate" type="date" value="${todayISO()}"></div>
      <div class="field"><label for="nsDevice">Device</label><select id="nsDevice" data-change="ns-device">
        <option>Toptracer Range</option><option>Rapsodo</option><option>TrackMan</option><option value="other">Other…</option></select></div>
      <div class="field" id="nsOtherWrap" hidden><label for="nsOther">Device name</label><input id="nsOther" type="text"></div>
      <div class="field"><label for="nsLoc">Location or bay</label><input id="nsLoc" type="text" placeholder="e.g. Bay 7"></div>
      <div class="field" style="max-width:14em"><label for="nsTemp">Temperature (°F)</label><input id="nsTemp" type="number" inputmode="numeric" min="-20" max="120" step="1" placeholder="optional"></div>
      <div class="field"><label for="nsNotes">Coaching notes (one per line)</label><textarea id="nsNotes" rows="3"></textarea></div>
      <div class="row-actions"><button class="btn" data-action="create-session">Create session</button><button class="btn ghost" data-action="cancel-new-session">Cancel</button></div>
    </div>`;
  }
  // "the coaching notes, 2 shots added and 1 deleted": what this device changed in a file session.
  function editWords(id) {
    const e = local.edits[id];
    if (C.emptyEdit(e)) return '';
    const parts = [Array.isArray(e.notes) ? 'the coaching notes' : '', e.added && e.added.length ? plural(e.added.length, 'shot') + ' added' : '',
      e.gone && e.gone.length ? (e.added && e.added.length ? e.gone.length : plural(e.gone.length, 'shot')) + ' deleted' : ''].filter(Boolean);
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  }
  // A session's notes on its data, in plain words: its notes (data caveats), what its summary leaves
  // out (summary_note), the numbers worked out rather than measured (estimated), and what's known
  // only about groups of its shots (group_details), like M2's August sessions.
  function numText(k, v) {
    const m = C.METRIC[k], u = m ? (m.unit === '°' ? '°' : m.unit ? ' ' + m.unit : '') : '';
    const t = C.isNum(v) ? C.fmtRaw(v) : typeof v === 'string' ? v.trim().replace(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/, '$1–$2') : '';
    return t ? t + u : '';
  }
  function rangeText(k, r) {
    if (!r || typeof r !== 'object') return numText(k, r);
    if (C.isNum(r.min) && C.isNum(r.max)) return numText(k, r.min === r.max ? r.min : `${r.min}-${r.max}`);
    return C.isNum(r.avg) ? numText(k, r.avg) + ' average' : '';
  }
  function joinAnd(a) { return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || ''; }
  function dataNotes(s) {
    const out = C.asList(s.notes);
    if (typeof s.summary_note === 'string' && s.summary_note.trim()) out.push(s.summary_note.trim());
    const est = s.estimated && typeof s.estimated === 'object' ? Object.keys(s.estimated).map((k) => { const t = numText(k, s.estimated[k]); return t ? `${keyName(k).toLowerCase()} ${t}` : ''; }).filter(Boolean) : [];
    if (est.length) out.push(`Worked out from other numbers, not measured: ${joinAnd(est)}.`);
    (Array.isArray(s.group_details) ? s.group_details : []).forEach((g) => {
      if (!g || typeof g !== 'object' || !Array.isArray(g.shots) || !g.shots.length) return;
      const nums = Object.keys(g).filter((k) => !/^(shots|label|note|carry_note)$/.test(k)).map((k) => { const t = rangeText(k, g[k]); return t ? `${keyName(k).toLowerCase()} ${t}` : ''; }).filter(Boolean);
      const extra = [g.note, g.carry_note].filter((x) => typeof x === 'string' && x.trim());
      out.push(`Shot${g.shots.length > 1 ? 's' : ''} ${joinAnd(g.shots.map(String))}${g.label ? ` (${g.label})` : ''}${nums.length ? ': ' + nums.join(', ') : ''}${extra.length ? `; ${extra.join('; ')}` : ''}.`);
    });
    return out;
  }
  // The player's notes on all of his data (M2's data_quality), under a session's own.
  function dataQualityHtml() {
    const q = data.dataQuality || [];
    return q.length ? `<h4 class="dq-h">About all of ${esc(playerName())}’s data</h4>${listHtml(q)}` : '';
  }
  function listHtml(items) { return items.length ? `<ul class="plain">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''; }
  function renderSessionDetail(el, s) {
    const n = shotCount(s);
    const dnotes = dataNotes(s);
    const notMeasured = Array.isArray(s.metrics_not_available) ? s.metrics_not_available.map((k) => keyName(k).toLowerCase()) : [];
    const coaching = C.asList(s.coaching_notes), newBests = newBestsHtml(s);
    if (!ui.addMode) ui.addMode = n ? 'enter' : 'paste';
    el.innerHTML = `
      <button class="back" data-action="close-session">${icon('chevron')}All sessions</button>
      <div class="detail-head">${calTile(s.date)}<div>
        <h2>${esc(sessionDate(s))}</h2>
        <p class="meta">${esc(deviceLine(s))}${s.equipment ? ' · ' + esc(s.equipment) : ''} · ${n ? plural(n, 'shot') : 'no individual shots'}</p></div></div>
      <div class="detail-extra">
        ${s.date_note ? `<p class="hint" style="margin-top:0">${esc(s.date_note)}</p>` : ''}
        ${s._source === 'edited' ? `<div class="edited"><span class="badge">Edited on this device</span><button class="btn small ghost" data-action="revert-session">Revert to file version</button></div>${editWords(s.id) ? `<p class="hint" style="margin-top:6px">Changed here: ${esc(editWords(s.id))}. Anything fixed in the data file still shows.</p>` : ''}` : ''}
        ${s._source === 'local' ? '<div class="edited"><span class="badge">Added on this device</span></div>' : ''}
        ${s._source === 'file' ? '' : `<p class="se-sync" id="seSync" role="status">${sessionSyncHtml(s)}</p>`}
      </div>
      ${newBests ? `<div class="card pb-card">${newBests}</div>` : ''}
      <div class="card">
        <div class="row-between"><h3>Coaching notes</h3>${ui.editNotes ? '' : '<button class="btn small ghost" data-action="edit-notes">Edit</button>'}</div>
        ${ui.editNotes
          ? `<div class="field" style="margin-top:10px"><label for="notesText">One note per line</label><textarea id="notesText" rows="6">${esc(coaching.join('\n'))}</textarea></div>
             <div class="row-actions"><button class="btn small" data-action="save-notes">Save notes</button><button class="btn small ghost" data-action="cancel-notes">Cancel</button></div>`
          : (listHtml(coaching) || '<p class="empty">No coaching notes yet.</p>')}
      </div>
      ${dnotes.length || notMeasured.length || (data.dataQuality || []).length ? `<div class="card"><h3>Data notes</h3>${listHtml(dnotes)}${notMeasured.length ? `<p class="hint">Not measured: ${esc(notMeasured.join(', '))}.</p>` : ''}${dataQualityHtml()}</div>` : ''}
      ${s.screen_averages ? screenAvgCard(s) : ''}
      ${C.hasSummary(s) ? summaryCard(s) : ''}
      <div class="card">
        <h3>Add shots</h3>
        <div class="seg" role="group" aria-label="How to add shots" style="margin:12px 0 16px">
          <button data-action="add-mode" data-mode="enter" aria-pressed="${ui.addMode === 'enter'}">Enter a shot</button>
          <button data-action="add-mode" data-mode="paste" aria-pressed="${ui.addMode === 'paste'}">Paste rows</button>
        </div>
        ${ui.addMode === 'paste' ? pasteForm() : entryForm()}
      </div>
      <div class="card" id="shotCard" data-films="${esc(fvShotsKey(s))}"><h3>Shots</h3>${shotList(s)}</div>
      <button class="btn danger" data-action="delete-session">Delete session</button>
    `;
    if (ui.addMode === 'paste') {
      if (ui.imp.text && !ui.imp.parsed) setImportParsed(C.parsePaste(ui.imp.text));
      else renderImportPreview();
    }
    if (SWING && n) fvLoad(); // (the shots he's kept a swing video of get their buttons when they've been read)
  }
  function screenAvgCard(s) {
    const sa = s.screen_averages || {};
    const clubs = C.sortClubs(Object.keys(sa));
    if (!clubs.length) return '';
    const keys = [];
    clubs.forEach((c) => Object.keys(sa[c] || {}).forEach((k) => { if (keys.indexOf(k) < 0) keys.push(k); }));
    const order = C.METRICS.map((m) => m.key);
    keys.sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)));
    const label = (k) => C.METRIC[k] ? C.METRIC[k].label + (C.METRIC[k].unit ? ` (${unitLabel(C.METRIC[k])})` : '') : keyName(k) + (/_pct$/.test(k) ? ' (%)' : '');
    const fmt = (k, v) => !C.isNum(v) ? '—' : C.METRIC[k] && C.METRIC[k].dir ? C.fmtRawDir(v) : C.fmtRaw(v);
    return `<div class="card"><h3>Screen averages</h3><p class="hint" style="margin:4px 0 8px">As shown on the ${esc(C.shortDevice(s.device))} screen (all shots), for checking.</p>
      <div class="table-wrap"><table class="matrix"><thead><tr><th>Metric</th>${clubs.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
      ${keys.map((k) => `<tr><th scope="row">${esc(label(k))}</th>${clubs.map((c) => `<td>${esc(fmt(k, (sa[c] || {})[k]))}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>`;
  }
  // What a session kept only as a summary: each club's recorded ranges and averages (M2's Aug 5
  // Rapsodo session has some numbers only that way). Its summary_note, when it has one, says what the summary
  // leaves out; otherwise recorded numbers include any mis-hits.
  function summaryNote(s) { return typeof s.summary_note === 'string' && s.summary_note.trim() ? s.summary_note.trim() : ''; }
  function summaryCard(s) {
    const sum = s.summary || {};
    const clubs = C.sortClubs(Object.keys(sum));
    const all = [];
    clubs.forEach((c) => Object.keys(sum[c] || {}).forEach((k) => { if (all.indexOf(k) < 0) all.push(k); }));
    const order = C.METRICS.map((m) => m.key), rank = (k) => (order.indexOf(k) < 0 ? 99 : order.indexOf(k));
    const keys = all.filter((k) => clubs.some((c) => sum[c] && sum[c][k] && typeof sum[c][k] === 'object')).sort((x, y) => rank(x) - rank(y));
    const vals = [].concat(...clubs.map((c) => keys.map((k) => (sum[c] || {})[k]).filter(Boolean)));
    const hasRange = vals.some((r) => C.isNum(r.min) || C.isNum(r.max)), hasAvg = vals.some((r) => C.isNum(r.avg));
    const title = hasRange && hasAvg ? 'Recorded numbers' : hasAvg ? 'Recorded averages' : 'Recorded ranges';
    const what = hasAvg && !hasRange ? 'averages' : hasAvg ? 'numbers' : 'ranges';
    const note = summaryNote(s);
    const head = (k) => { const m = C.METRIC[k]; return `${esc(keyName(k))}${m && m.unit ? `<span class="u">${esc(unitLabel(m))}</span>` : /_deg$/.test(k) ? '<span class="u">°</span>' : ''}`; };
    const cell = (k, r) => {
      if (!r) return '<td>—</td>';
      const m = C.METRIC[k], avg = C.isNum(r.avg) ? (m ? C.fmtAvg(m, r.avg) : C.fmtRaw(r.avg)) : '', rng = C.isNum(r.min) && C.isNum(r.max) && m && m.dec > 1 ? `${C.fmtNum(r.min, m.dec)}–${C.fmtNum(r.max, m.dec)}` : C.isNum(r.min) || C.isNum(r.max) ? C.fmtRange(r.min, r.max, m && m.dir) : '';
      return `<td>${avg ? `<span class="v">${esc(avg)}</span>` : ''}${rng ? `<span class="r">${esc(rng)}</span>` : ''}${!avg && !rng ? '—' : ''}</td>`;
    };
    return `<div class="card"><h3>${title}</h3><p class="hint" style="margin:4px 0 8px">${C.sessionShots(s).length ? `Some numbers from this session were kept only as ${what}` : `Only ${what} were kept from this session`}${note ? `. ${esc(note)}` : ', so they include any mis-hits.'}</p>
      <div class="table-wrap"><table class="matrix"><thead><tr><th>Metric</th>${clubs.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
      ${keys.map((k) => `<tr><th scope="row">${head(k)}</th>${clubs.map((c) => cell(k, (sum[c] || {})[k])).join('')}</tr>`).join('')}
      </tbody></table></div></div>`;
  }

  function shotList(s) {
    const shots = s.shots || [];
    if (!C.sessionShots(s).length) return `<p class="empty">${C.isSummaryOnly(s) ? 'Ranges only. Individual shots weren’t recorded.' : 'No shots yet.'}</p>`;
    const mis = C.sessionMishits([s]), odd = C.sessionOutliers([s]), easy = C.sessionPractice([s]);
    const clubs = C.sortClubs(Array.from(new Set(C.sessionShots(s).map((x) => x.club)))), films = fvFilms(s);
    return clubs.map((c) => {
      const items = [];
      shots.forEach((x, idx) => { if (x && x.club === c) items.push(shotRow(x, idx, easy.has(x) ? easy.get(x) : mis.has(x) ? 'mis' : odd.has(x) ? 'out' : '', films.get(x.id))); });
      return `<details class="club-group" open><summary>${esc(c)} · ${plural(items.length, 'shot')}</summary>${items.join('')}</details>`;
    }).join('');
  }
  const SHOT_TAGS = {
    mis: 'Likely mis-hit, left out of the numbers',
    out: 'Outlier: far off the usual carry, left out of the numbers but still solid contact',
    'warm-up': 'Warm-up swing, left out of the numbers (not a mis-hit)',
    partial: 'Half swing or drill ball, left out of the numbers'
  };
  function shotRow(x, idx, kind, film) {
    const span = (v) => `<span>${esc(v)}</span>`;
    const main = [x.time, C.isNum(x.carry_yds) ? C.fmtRaw(x.carry_yds) + ' carry' : null, C.isNum(x.total_yds) ? C.fmtRaw(x.total_yds) + ' total' : null,
      C.isNum(x.offline_ft) ? 'offline ' + dirU(x.offline_ft, 'ft') : null].filter(Boolean).map(span).join('');
    const sub = [
      C.isNum(x.ball_speed_mph) ? C.fmtRaw(x.ball_speed_mph) + ' mph' : null,
      C.isNum(x.launch_deg) ? C.fmtRaw(x.launch_deg) + '° launch' : null,
      C.isNum(x.apex_ft) ? C.fmtRaw(x.apex_ft) + ' ft apex' : null,
      C.isNum(x.landing_deg) ? C.fmtRaw(x.landing_deg) + '° landing' : null,
      C.isNum(x.curve_ft) ? 'curve ' + dirU(x.curve_ft, 'ft') : null,
      C.isNum(x.hang_time_s) ? C.fmtRaw(x.hang_time_s) + ' s hang' : null,
      C.isNum(x.club_speed_mph) ? C.fmtRaw(x.club_speed_mph) + ' mph club' : null,
      C.isNum(x.smash_factor) ? C.fmtRaw(x.smash_factor) + ' smash' : null,
      C.isNum(x.spin_rpm) ? C.fmtRaw(x.spin_rpm) + ' rpm' : null,
      C.isNum(x.target_yds) ? `combine: ${x.club === 'Driver' ? `drive to ${x.target_yds}` : `${x.target_yds}-yd target`}, ${C.combinePoints(x, x.target_yds, x.club === 'Driver')} points` : null
    ].filter(Boolean).map(span).join('');
    const tag = kind === 'partial' && x.swing ? `${x.swing} wedge swing, left out of the full-swing numbers (it’s in Practice’s wedge matrix)` : SHOT_TAGS[kind];
    return `<div class="shot${tag ? ' ' + kind : ''}"><div class="main">${main}</div>${sub ? `<div class="meta">${sub}</div>` : ''}${tag ? `<p class="shot-tag">${esc(tag)}</p>` : ''}${x.note ? `<p class="shot-note">${esc(x.note)}</p>` : ''}${film ? `<button type="button" class="link-btn shot-film" data-action="fv-kept" data-id="${esc(film)}">${icon('play')}Watch this swing</button>` : ''}
      <button class="icon-btn" data-action="delete-shot" data-idx="${idx}" aria-label="Delete shot ${esc(x.club)} ${esc(x.time || '')}">×</button></div>`;
  }

  // ----- Enter a shot -----
  // In the Toptracer screen's order (time, club, carry, total, ball speed, launch, apex, landing,
  // curve, offline); the numbers most screens don't show (hang time, club speed, spin) under More.
  const ENTRY_FIELDS = [
    { key: 'carry_yds', label: 'Carry (yds)', req: true }, { key: 'total_yds', label: 'Total (yds)' },
    { key: 'ball_speed_mph', label: 'Ball speed (mph)' }, { key: 'launch_deg', label: 'Launch (°)' },
    { key: 'apex_ft', label: 'Apex (ft)' }, { key: 'landing_deg', label: 'Landing (°)' },
    { key: 'hang_time_s', label: 'Hang time (s)', more: true }, { key: 'club_speed_mph', label: 'Club speed (mph)', more: true },
    { key: 'spin_rpm', label: 'Spin (rpm)', more: true }
  ];
  // The swing: a full one (the default), a wedge swing to 7:30, 9:00 or 10:30, or another half swing.
  const ENTRY_SWINGS = [['', 'Full'], ['7:30', '7:30'], ['9:00', '9:00'], ['10:30', '10:30'], ['half', 'Other half swing']];
  // The combine's targets on the shot form: tapping one picks its club too.
  function entryCombineHtml() {
    const plan = combinePlanFor(), t = ui.entry.target;
    const chips = plan.targets.map((x) => ({ v: String(x.yds), l: `${x.yds}${x.club ? ' · ' + x.club : ''}`, club: x.club || '' }))
      .concat(plan.driver ? [{ v: 'D' + plan.driver.yds, l: `Driver ${plan.driver.yds}`, club: 'Driver' }] : []);
    if (!chips.length) return '';
    return `<details class="more"${t ? ' open' : ''}><summary>Combine: which target</summary>
      <div class="chips" role="group" aria-label="Combine target"><button type="button" class="chip" data-action="entry-target" data-target="" aria-pressed="${!t}">Not the combine</button>${chips.map((x) => `<button type="button" class="chip" data-action="entry-target" data-target="${x.v}" data-club="${esc(x.club)}" aria-pressed="${t === x.v}">${esc(x.l)}</button>`).join('')}</div>
      <p class="hint" style="margin-top:6px">${C.COMBINE.balls} balls at each target; Practice scores the combine.</p></details>`;
  }
  function knownClubs() {
    const set = new Set(Object.keys(C.clubData(data.sessions)).concat(Object.keys(data.clubs || {})));
    if (ui.entry.club) set.add(ui.entry.club);
    return C.sortClubs(Array.from(set));
  }
  function entryForm() {
    const clubs = knownClubs();
    const dirField = (key, label) => `<div class="field"><label for="e_${key}">${label}</label><div class="lr">
      <button type="button" class="chip" data-action="entry-dir" data-key="${key}" data-dir="L" aria-pressed="${ui.entry.dir[key] === 'L'}" aria-label="${label} left">L</button>
      <input id="e_${key}" type="number" inputmode="decimal" min="0" step="any" placeholder="0">
      <button type="button" class="chip" data-action="entry-dir" data-key="${key}" data-dir="R" aria-pressed="${ui.entry.dir[key] === 'R'}" aria-label="${label} right">R</button></div></div>`;
    // the time starts at the session's last shot's (shots from one screen are minutes apart), not now
    const times = C.sessionShots(getSession(ui.sessionId)).map((x) => C.normTime(x.time)).filter(Boolean);
    const field = (f) => `<div class="field"><label for="e_${f.key}">${f.label}${f.req ? ' <span class="req">*</span>' : ''}</label><input id="e_${f.key}" type="number" inputmode="decimal" step="any"></div>`;
    return `
      <div class="field" style="max-width:14em"><label for="e_time">Time</label><input id="e_time" type="time" value="${esc(times.length ? times[times.length - 1].slice(0, 5) : '')}"></div>
      <div class="field"><span class="label">Club <span class="req">*</span></span>
        <div class="chips" id="entryClubs">${clubs.map((c) => `<button type="button" class="chip" data-action="entry-club" data-club="${esc(c)}" aria-pressed="${c === ui.entry.club}">${esc(c)}</button>`).join('')}
          <button type="button" class="chip" data-action="entry-other" aria-pressed="${ui.entry.other}">Other…</button></div>
        <select id="entryOther" data-change="entry-other-club" style="margin-top:10px"${ui.entry.other ? '' : ' hidden'} aria-label="Another club"><option value="">Pick another club</option>
          ${C.STANDARD_CLUBS.filter((c) => clubs.indexOf(c) < 0).map((c) => `<option value="${c}">${esc(C.clubName(c))} (${c})</option>`).join('')}</select>
      </div>
      <div class="field"><span class="label" id="entrySwingL">Swing</span>
        <div class="chips" role="group" aria-labelledby="entrySwingL">${ENTRY_SWINGS.map(([v, l]) => `<button type="button" class="chip" data-action="entry-swing" data-swing="${v}" aria-pressed="${(ui.entry.swing || '') === v}">${l}</button>`).join('')}</div>
        <p class="hint" style="margin-top:6px">A wedge swing to 7:30, 9:00 or 10:30 (where the lead arm stops, on a clock face) goes in Practice’s wedge matrix. Any swing but a full one is left out of the full-swing numbers.</p></div>
      <div class="grid2">${ENTRY_FIELDS.filter((f) => !f.more).map(field).join('')}</div>
      ${dirField('curve_ft', 'Curve (ft)')}${dirField('offline_ft', 'Offline (ft)')}
      <details class="more"><summary>More: hang time, club speed, spin</summary><div class="grid2">${ENTRY_FIELDS.filter((f) => f.more).map(field).join('')}</div></details>
      ${entryCombineHtml()}
      <div class="field"><label for="e_note">Note</label><input id="e_note" type="text" placeholder="optional"></div>
      <button class="btn block" data-action="save-shot">Save shot</button>
      <p class="hint">Only the club and carry are needed. Leave anything you don’t have blank.</p>`;
  }
  // Another session's shots start as full swings, not the combine: the swing and target picked
  // for the last session's balls don't carry over (the club does).
  function freshEntry() { Object.assign(ui.entry, { swing: '', target: null }); }
  function finalizeShot(session, src) {
    const shot = { id: C.nextShotId(session), time: src.time || null, club: src.club };
    C.CORE_KEYS.forEach((k) => { shot[k] = C.isNum(src[k]) ? src[k] : null; });
    OPTIONAL_KEYS.forEach((k) => { if (C.isNum(src[k])) shot[k] = src[k]; });
    if (src.partial === true) shot.partial = true;
    if (C.SWING_LENGTHS.indexOf(src.swing) >= 0) { shot.partial = true; shot.swing = src.swing; }
    if (C.isNum(src.target_yds) && src.target_yds > 0) shot.target_yds = src.target_yds;
    if (src.note) shot.note = src.note;
    return shot;
  }
  function saveShot() {
    const s = getSession(ui.sessionId);
    if (!s) return;
    const club = ui.entry.club;
    if (!club) { toast('Pick a club first'); return; }
    const src = { club, time: C.normTime($('#e_time').value) };
    for (const f of ENTRY_FIELDS) {
      const raw = $('#e_' + f.key).value.trim();
      src[f.key] = raw === '' ? null : parseFloat(raw);
      if (src[f.key] != null && !isFinite(src[f.key])) src[f.key] = null;
    }
    for (const k of ['curve_ft', 'offline_ft']) {
      const raw = $('#e_' + k).value.trim();
      let v = raw === '' ? null : parseFloat(raw);
      if (v != null && !isFinite(v)) v = null;
      const d = ui.entry.dir[k];
      if (v != null && v !== 0 && !d) { toast(`Tap L or R for ${k === 'curve_ft' ? 'curve' : 'offline'}`); return; }
      src[k] = v == null ? null : Math.abs(v) * (d === 'L' ? -1 : 1) || 0;
    }
    if (!C.isNum(src.carry_yds) || src.carry_yds <= 0) { toast('Enter the carry distance'); $('#e_carry_yds').focus(); return; }
    // The limits Paste rows uses (C.SANE), so a typo (a 1,200-yd 7 iron) isn't saved as a shot.
    const bad = Object.keys(C.SANE).find((k) => C.isNum(src[k]) && (src[k] < C.SANE[k][0] || src[k] > C.SANE[k][1]));
    if (bad) {
      const m = C.METRIC[bad];
      toast(`That ${m.label.toLowerCase()} (${C.fmtRaw(Math.abs(src[bad]))}${m.unit === '°' ? '°' : ' ' + (m.dir ? 'ft' : m.unit)}) looks wrong. Check the number on the screen.`);
      const f = $('#e_' + bad); if (f) f.focus();
      return;
    }
    const note = $('#e_note').value.trim();
    if (note) src.note = note;
    // a half swing is kept out of the full-swing numbers; a wedge swing says how far back it went
    if (ui.entry.swing) { src.partial = true; if (C.SWING_LENGTHS.indexOf(ui.entry.swing) >= 0) src.swing = ui.entry.swing; }
    // a combine ball: the target it was hit at
    if (ui.entry.target) src.target_yds = +String(ui.entry.target).replace(/^D/, '');
    addShots(s.id, [src]);
    ui.entry.dir = { curve_ft: null, offline_ft: null };
    toast(`${club}${src.swing ? ' ' + src.swing : ''} · ${C.fmtRaw(src.carry_yds)} yds saved${C.isNum(src.target_yds) ? ` · combine, ${C.combinePoints(src, src.target_yds, club === 'Driver')} points` : ''}`);
    const c = $('#e_carry_yds');
    if (c) c.focus();
  }

  // ----- Paste rows. The preview only looks at ui.imp.parsed (rows of cells),
  // so another importer (a photo/OCR reader, say) can feed it the same way. -----
  function pasteForm() {
    const imp = ui.imp;
    const kc = knownClubs();
    const clubs = kc.concat(C.STANDARD_CLUBS.filter((c) => kc.indexOf(c) < 0));
    const seg = (k, v, label) => `<button data-action="imp-unit" data-k="${k}" data-v="${v}" aria-pressed="${imp[k] === v}">${label}</button>`;
    return `
      <div class="field"><label for="pasteText">Rows from a Toptracer screen or a Rapsodo CSV export</label>
        <textarea id="pasteText" rows="6" data-input="paste-text" spellcheck="false" autocapitalize="off" placeholder="12:52 PM 5w 136 150 106 11 41 30 47 ▶ 76 ▶&#10;or paste a Rapsodo CSV with its header row">${esc(imp.text)}</textarea>
        <p class="hint">One shot per line. Without a header row, numbers are read in Toptracer order: carry, total, ball speed, launch, apex, landing, (hang time), curve, offline. ◀ before a number means left; ▶ after it means right. A line with only a club (like “7 iron”) sets the club for the rows under it. Newest-first lists are put back in order.</p>
      </div>
      <div class="field"><label for="impClub">Club for rows without one</label><select id="impClub" data-change="imp-club"><option value="">None</option>
        ${clubs.map((c) => `<option value="${esc(c)}"${c === imp.defaultClub ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      <div class="grid2">
        <div class="field"><span class="label">Curve and offline in</span><div class="seg">${seg('lateralUnit', 'ft', 'ft')}${seg('lateralUnit', 'yd', 'yds')}</div></div>
        <div class="field"><span class="label">Apex in</span><div class="seg">${seg('apexUnit', 'ft', 'ft')}${seg('apexUnit', 'yd', 'yds')}</div></div>
      </div>
      <div id="impPreview" aria-live="polite"></div>`;
  }
  function fieldOptions(sel) {
    const opts = [['ignore', 'Ignore'], ['club', 'Club'], ['time', 'Time']].concat(C.METRICS.map((m) => [m.key, m.label + (m.unit ? ` (${m.dir ? 'ft' : m.unit})` : '')]));
    return opts.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');
  }
  function setImportParsed(parsed) {
    const imp = ui.imp;
    imp.parsed = parsed;
    const sig = parsed ? (parsed.hasHeader ? 'h' : 'n') + parsed.nCols + '|' + parsed.columns.join(',') : '';
    if (sig !== imp.sig || !imp.columns) { imp.columns = parsed ? parsed.columns.slice() : null; imp.sig = sig; }
    renderImportPreview();
  }
  function importRows() {
    const imp = ui.imp, p = imp.parsed;
    if (!p || !p.rows.length) return [];
    const built = C.buildShots(p, imp.columns, { lateralUnit: imp.lateralUnit, apexUnit: imp.apexUnit, defaultClub: imp.defaultClub || null });
    // A row the session already has (the same time, club and every number: overlapping screenshots)
    // is marked "already here" and starts unticked.
    const have = C.sessionShots(getSession(ui.sessionId));
    built.forEach((b, i) => {
      ['curve_ft', 'offline_ft'].forEach((f) => { if (imp.flips[i + ':' + f] && C.isNum(b.shot[f]) && b.shot[f] !== 0) b.shot[f] = -b.shot[f]; });
      b.dup = have.some((x) => C.sameShot(x, b.shot));
      if (b.dup) { b.warn.unshift('Already here'); b.include = false; }
      if (imp.include[i] !== undefined) b.include = imp.include[i] && !!b.shot.club;
    });
    return built;
  }
  function previewCell(b, f, cell, i) {
    if (f === 'ignore') return `<td class="muted">${esc(cell || '')}</td>`;
    if (f === 'club') return `<td>${esc(b.shot.club || '—')}</td>`;
    if (f === 'time') return `<td>${esc(b.shot.time || '—')}</td>`;
    const v = b.shot[f], m = C.METRIC[f];
    const shown = C.isNum(v) ? (m.dir ? C.fmtRawDir(v) : C.fmtRaw(v)) : '—';
    if (m.dir && C.isNum(v) && v !== 0) {
      return `<td class="flipc${b.bad[f] ? ' bad' : ''}"><button type="button" class="flip" data-action="imp-flip" data-i="${i}" data-f="${f}" aria-label="${esc(m.label)} ${esc(shown)}, tap to flip left or right"><span class="flip-v">${esc(shown)}</span></button></td>`;
    }
    return `<td class="${b.bad[f] ? 'bad' : ''}">${esc(shown)}</td>`;
  }
  function renderImportPreview() {
    const box = $('#impPreview');
    if (!box) return;
    const imp = ui.imp, p = imp.parsed;
    if (!p || !imp.text.trim()) { box.innerHTML = ''; return; }
    if (!p.rows.length) { box.innerHTML = '<p class="empty">No shot rows found yet.</p>'; return; }
    if (!imp.columns || imp.columns.length !== p.nCols) imp.columns = p.columns.slice();
    const built = importRows();
    const included = built.filter((b) => b.include);
    const cols = imp.columns;
    const dups = built.filter((b) => b.dup).length;
    const facts = [plural(built.length, 'row'), p.hasHeader ? 'header row found' : 'no header: Toptracer order', p.reversed ? 'newest-first list put back in order' : '',
      dups ? `${dups === built.length ? 'all' : dups} already in this session, so unticked` : ''].filter(Boolean).join(' · ');
    box.innerHTML = `
      <p class="hint">${esc(facts)}. Check the columns, untick rows you don’t want, and tap a curve or offline value to flip L/R.</p>
      <div class="table-wrap"><table class="preview">
        <thead><tr><th>Add</th><th>Club</th>${cols.map((f, j) => `<th><select data-change="imp-col" data-j="${j}" aria-label="Column ${j + 1}">${fieldOptions(f)}</select>${p.headerLabels && p.headerLabels[j] ? `<span class="raw-h">${esc(p.headerLabels[j])}</span>` : ''}</th>`).join('')}<th>Check</th></tr></thead>
        <tbody>${built.map((b, i) => `<tr class="${b.include ? '' : 'off'}"><td class="pick"><label class="pick-l"><input type="checkbox" data-change="imp-inc" data-i="${i}"${b.include ? ' checked' : ''} aria-label="Add row ${i + 1}"></label></td><td>${esc(b.shot.club || '—')}</td>${cols.map((f, j) => previewCell(b, f, p.rows[i].cells[j], i)).join('')}<td class="warn">${esc(b.warn.join('; '))}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="row-actions"><button class="btn" data-action="imp-add"${included.length ? '' : ' disabled'}>Add ${plural(included.length, 'shot')}</button><button class="btn ghost" data-action="imp-clear">Clear</button></div>`;
  }
  function resetImport() {
    Object.assign(ui.imp, { text: '', parsed: null, include: {}, flips: {}, sig: '', columns: null });
  }
  function addImported() {
    const rows = importRows().filter((b) => b.include);
    if (!rows.length) return;
    addShots(ui.sessionId, rows.map((b) => b.shot));
    resetImport();
    renderSessions();
    toast(`Added ${plural(rows.length, 'shot')}`);
  }

  // ----- Shots from photos: js/photo.js reads Toptracer's All shots list from photos of the
  // range's screen, here on the phone. The photos aren't uploaded or kept, only their numbers. -----
  // pic: the photos being read, until their shots are saved. pages: [{ n (its number), state
  // ('wait', 'ok', 'none': no list in it, 'bad': wouldn't open), rows (as read), flat (the list
  // flattened, for the crops), k0 (the flat picture's first row), thumb, taken }]; date, bay, temp:
  // the session's; open: the shot being fixed; all: every shot listed, not just the first few; fix: the shot whose numbers looked odd, being put right; other: the question whose number he's typing; club:
  // the club being changed; plan, fit, clubOk: the range plan's part (picPlan). A row's key is "page:row".
  const PHOTO = window.GolfPhoto || null;
  const PIC_Z = 1.75;   // the flattened list's pixels for each of the reader's
  const PIC_MAX = 40;   // photos at once
  const PIC_FEW = 5;    // shots listed until he asks for the rest
  let pic = null, picRun = 0;
  function picPick(date) {
    if (!PHOTO) { toast('The photo reader didn’t load. Reload the page and try again.'); return; }
    if (pic && date) pic.hint = date;
    picPick.date = date || '';
    $('#picFile').click();
  }
  function picAdd(files) {
    const ok = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name || '')).slice(0, PIC_MAX);
    if (!ok.length) { toast('Pick photos of the range’s screen'); return; }
    if (!pic) pic = { pages: [], busy: false, list: null, date: '', byHand: false, hint: picPick.date || '', bay: '', temp: '', open: null, all: false, fix: null, other: null, club: null, plan: null, fit: null, clubOk: {} };
    ok.forEach((f) => pic.pages.push({ n: pic.pages.length + 1, file: f, state: 'wait', rows: [] }));
    Object.assign(pic, { open: null, fix: null, other: null, club: null });
    Object.assign(ui, { tab: 'sessions', sessionsView: 'photos', sessionId: null, newSession: false });
    if (!pic.busy) picRead();
    render();
    window.scrollTo(0, 0);
  }
  // The photo's pixels, at the size the reader was taught on (turned the right way up).
  async function picPixels(file) {
    const url = URL.createObjectURL(file), im = new Image();
    try {
      im.src = url;
      await im.decode();
      const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h);
      const t = document.createElement('canvas');
      t.width = 240; t.height = Math.round(240 * h / w);
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      const thumb = t.toDataURL('image/jpeg', 0.7);
      c.width = c.height = t.width = t.height = 0; // phones are short of canvas memory
      return { w, h, data: d.data, thumb };
    } finally { URL.revokeObjectURL(url); }
  }
  // The list's rows laid flat, for the crops beside each number.
  function picFlat(img, table, rows) {
    const k0 = Math.min(...rows.map((r) => r.k)), n = Math.max(...rows.map((r) => r.k)) - k0 + 1;
    const w = Math.round(PHOTO.PX * PIC_Z), h = Math.round(PHOTO.PY * PIC_Z * n), px = PHOTO.patch(img, table.H, 0.5, k0 + n / 2, w, h, PIC_Z);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d'), d = x.createImageData(w, h);
    for (let i = 0, o = 0; i < px.length; i += 3, o += 4) { d.data[o] = px[i]; d.data[o + 1] = px[i + 1]; d.data[o + 2] = px[i + 2]; d.data[o + 3] = 255; }
    x.putImageData(d, 0, 0);
    return { k0, flat: c };
  }
  // Reads the waiting photos one by one, a row at a time with a breath between, so the page
  // stays live and shows how far it's got.
  async function picRead() {
    const run = ++picRun, breath = () => new Promise((r) => setTimeout(r, 0));
    pic.busy = true;
    for (let i = 0; pic && i < pic.pages.length; i++) {
      const pg = pic.pages[i];
      if (pg.state !== 'wait') continue;
      pic.at = { i, part: 0 }; picProgress();
      await breath();
      try {
        pg.taken = PHOTO.takenAt(new Uint8Array(await pg.file.arrayBuffer()));
        const img = await picPixels(pg.file);
        pg.thumb = img.thumb;
        await breath();
        const table = PHOTO.findTable(img), tries = PHOTO.rowsToTry(table);
        for (let j = 0; j < tries.length; j++) {
          await breath();
          if (run !== picRun) return;
          const r = PHOTO.readRow(img, table, tries[j]);
          if (r) { r.page = i; pg.rows.push(r); }
          pic.at.part = (j + 1) / tries.length; picProgress();
        }
        pg.state = table && table.off ? table.off : !pg.rows.length ? 'none' : PHOTO.tenColumns(pg.rows) ? 'ok' : 'other';
        if (pg.state === 'ok') Object.assign(pg, picFlat(img, table, pg.rows)); else pg.rows = [];
      } catch (e) { pg.state = 'bad'; pg.rows = []; }
      pg.file = null;
      if (run !== picRun) return;
    }
    if (!pic) return;
    pic.busy = false;
    if (ui.tab === 'sessions' && ui.sessionsView === 'photos') { renderSessions(); window.scrollTo(0, 0); }
  }
  function picStop() { picRun++; pic = null; }
  function picProgress() {
    const bar = $('#picBar'), t = $('#picNow');
    if (!bar || !pic || !pic.at) return;
    const n = pic.pages.length, shots = pic.pages.reduce((a, p) => a + p.rows.length, 0);
    bar.style.width = `${Math.round(100 * (pic.at.i + pic.at.part) / n)}%`;
    t.textContent = `Reading photo ${pic.at.i + 1} of ${n}${shots ? ` · ${plural(shots, 'shot')} so far` : ''}`;
  }

  // The day the photos were taken, when they all say the same one and it fits the times on the
  // screen (a photo of the screen comes after its last shot).
  function picDays() {
    const by = new Map();
    pic.pages.forEach((p) => { if (p.state === 'ok' && p.taken) by.set(p.taken.date, (by.get(p.taken.date) || []).concat(p.n)); });
    return by;
  }
  function picDay() {
    const days = picDays();
    if (days.size !== 1) return '';
    const fits = pic.pages.every((p) => !p.taken || !p.rows.length || p.rows.every((r) => r.cells[0].p < PHOTO.SURE || r.cells[0].v <= C.normTime(p.taken.time) || C.normTime(p.taken.time) < '04:00'));
    return fits ? days.keys().next().value : '';
  }
  // Everything on the screen now: the rows joined and settled, what's being asked, and the
  // session they'd go to.
  function picLook() {
    const known = {};
    Object.keys(data.clubs || {}).concat(Object.keys((data.equipment && data.equipment.bag) || {})).forEach((c) => { known[c] = true; });
    const list = pic.list = PHOTO.readList(pic.pages, known);
    list.rows.forEach((r) => { const f = r.from[0]; r.key = f.page + ':' + f.k; r.out = PHOTO.leftOut(r); });
    const keep = list.rows.filter((r) => !r.out), asks = [];
    keep.forEach((r) => {
      const odd = r.cells.some((c) => c.why === 'odd' || c.why === 'short');
      if (odd || r.wasOdd || pic.fix === r.key) asks.push({ r, col: -1, done: !odd && pic.fix !== r.key });
      r.cells.forEach((c, i) => { if (c.asked || (!c.ok && c.why !== 'odd' && c.why !== 'short')) asks.push({ r, col: i, done: !!c.ok }); });
    });
    if (!pic.byHand) pic.date = picDay() || pic.hint;
    const shots = PHOTO.toShots(keep);
    keep.forEach((r, i) => { r.shot = shots[keep.length - 1 - i]; r.tag = r.from.map((x) => x.tag).find(Boolean) || ''; });
    const target = pic.date ? data.sessions.find((s) => s.date === pic.date && C.shortDevice(s.device) === 'Toptracer' && s.shots) || null : null;
    const fresh = target ? C.newRows(C.sessionShots(target), shots) : shots;
    const v = { list, keep, asks, open: asks.filter((a) => !a.done).length, shots, target, fresh };
    v.plan = picPlan(v);
    return v;
  }
  // Which step of his range plan that day each ball was hit in (PLAN.marks, from its minute and
  // club), for the new shots' marks. null when he had no plan that day. pic.plan: true or false once
  // he's ticked it or unticked it (null: it's used when it fits); pic.fit: the last match, kept
  // while the shots and the steps are the same; pic.clubOk: the clubs he's said are right.
  function picPlan(v) {
    if (!PLAN || !pic.date || !v.fresh.length) return null;
    const now = plState().now, steps = PLAN.onDay(data.plans.concat(now && now.date === pic.date ? [plSoFar(now)] : []), pic.date);
    if (!steps.length) return null;
    const all = C.inTimeOrder((v.target ? C.sessionShots(v.target) : []).concat(v.fresh)), sig = JSON.stringify([steps, all.map((x) => [x.time, x.club])]);
    if (!pic.fit || pic.fit.sig !== sig) pic.fit = { sig, m: PLAN.marks(steps, all) };
    const step = new Map();
    all.forEach((x, i) => step.set(x, pic.fit.m.at[i]));
    return { steps, m: pic.fit.m, on: pic.plan == null ? pic.fit.m.fits : pic.plan, step };
  }
  // What a ball is marked with: what he said it was (r.tag), or else its step in the plan.
  function picBall(v, r) {
    const x = r.shot, t = r.tag;
    if (!PLAN || !x) return {};
    if (t) return t === 'full' ? {} : PLAN.label(t === 'half' ? { partial: true } : t[0] === 't' ? { target_yds: +t.slice(1) } : { partial: true, swing: t }, x.club);
    return v.plan && v.plan.on ? PLAN.label(v.plan.steps[v.plan.step.get(x)], x.club) : {};
  }
  // That in words; '' for a full swing.
  function picBallWords(v, r) { return PLAN && r.shot ? PLAN.ballWords(picBall(v, r), r.shot.club, v.plan && !r.tag ? v.plan.steps[v.plan.step.get(r.shot)] : null) : ''; }
  // Steps where the range's screen has another club for two balls or more: easily left on the last
  // one he hit, so he's asked. A warm-up can be any wedge and a target any club, so not those.
  function picClubAsks(v) {
    const out = [];
    if (!v.plan || !v.plan.on) return out;
    v.plan.steps.forEach((s, j) => {
      if (!s.club || s.kind === 'target' || s.kind === 'warm') return;
      const by = {};
      v.keep.forEach((r) => { if (v.plan.step.get(r.shot) === j && r.shot.club !== s.club && v.fresh.indexOf(r.shot) >= 0) (by[r.shot.club] = by[r.shot.club] || []).push(r.key); });
      Object.keys(by).forEach((c) => { const id = s.from + ' ' + c; if (by[c].length >= 2 && !pic.clubOk[id]) out.push({ id, s, club: c, keys: by[c] }); });
    });
    return out;
  }
  // The plan's card in the review: what its marks come to, whether to use it, and how it was
  // matched, step by step.
  function picPlanCard(v) {
    const p = v.plan;
    if (!p) return '';
    const n = { half: 0, swing: 0, target: 0, full: 0 }, asks = picClubAsks(v), got = p.steps.map(() => 0);
    v.keep.forEach((r) => {
      if (v.fresh.indexOf(r.shot) < 0) return;
      const o = picBall(v, r), j = p.step.get(r.shot);
      n[o.swing ? 'swing' : C.isNum(o.target_yds) ? 'target' : o.partial ? 'half' : 'full']++;
      if (j >= 0) got[j]++;
    });
    const rows = [[n.full, 'full swings'], [n.half, 'warm-up and half swings, kept out of the full-swing numbers'], [n.swing, 'wedge swings, for the wedge matrix'], [n.target, 'combine balls']].filter((x) => x[0]);
    const extra = v.fresh.length - got.reduce((a, b) => a + b, 0), clock = Math.round(p.m.clock);
    return `<div class="card" id="picPlan"><h3>From the range plan</h3>
      <p class="note">${esc(playerName())}’s plan that day says when each step was hit, so the times and clubs tell which balls were which.</p>
      ${p.m.fits ? '' : '<ul class="plain pic-warn"><li>These shots don’t fit the plan’s steps well, so look through them below before you use it.</li></ul>'}
      <label class="gm-check pic-use"><input type="checkbox" id="picUse" data-change="pl-use"${p.on ? ' checked' : ''}>Mark the balls from the plan</label>
      ${p.on ? `<ul class="plain pic-counts">${rows.map((x) => `<li><strong>${x[0]}</strong><span>${x[1]}</span></li>`).join('')}</ul>` : ''}
      ${asks.map((a) => `<div class="pic-ask"><p class="note">The screen has ${plural(a.keys.length, 'ball')} as ${esc(plClub(a.club))} during “${esc(plName(a.s))}”. Were they hit with the ${esc(plClub(a.s.club))}?</p>
        <div class="row-actions"><button type="button" class="btn small" data-action="pic-plclub" data-id="${esc(a.id)}" data-yes="1">Yes, ${esc(plClub(a.s.club))}</button><button type="button" class="btn small ghost" data-action="pic-plclub" data-id="${esc(a.id)}">No, ${esc(plClub(a.club))}</button></div></div>`).join('')}
      <details class="more"${p.m.fits ? '' : ' open'}><summary>Step by step</summary>
        <ol class="pl-list">${p.steps.map((s, i) => `<li class="${got[i] ? 'done' : ''}"><span class="pl-n" aria-hidden="true">${i + 1}</span><span class="pl-lt">${esc(plName(s))}<span>${plural(got[i], 'ball')}${got[i] === s.balls ? '' : ` (the plan had ${s.balls})`} · ${plWhen(s)}</span></span></li>`).join('')}</ol>
        ${extra ? `<p class="hint">${plural(extra, 'ball')} ${extra === 1 ? 'wasn’t' : 'weren’t'} in any step, so ${extra === 1 ? 'it counts as a full swing' : 'they count as full swings'}.</p>` : ''}
        ${clock ? `<p class="hint">The range’s clock looks ${plural(Math.abs(clock), 'minute')} ${clock > 0 ? 'ahead of' : 'behind'} the phone’s, and that’s allowed for.</p>` : ''}
        <p class="hint">Is one of them wrong? Tap it in Every shot and pick what it was.</p></details></div>`;
  }
  // The choice in Every shot for what a ball was.
  function picBallField(v, r) {
    if (!PLAN) return '';
    const plan = v.plan && v.plan.on, said = r.tag, was = plan ? picBallWords(v, Object.assign({}, r, { tag: '' })) || 'full swing' : '';
    const cp = combinePlanFor(), drive = r.shot.club === 'Driver', targets = drive ? (cp.driver ? [cp.driver] : []) : cp.targets;
    const opt = [['', plan ? `${cap(was)}, from the plan` : 'A full swing']].concat(plan ? [['full', 'A full swing']] : [], [['half', 'A half swing or a warm-up']],
      C.WEDGES.test(r.shot.club) ? C.SWING_LENGTHS.map((l) => [l, `A wedge swing to ${l}`]) : [], targets.map((x) => ['t' + x.yds, drive ? 'A combine drive' : `Combine, ${x.yds} yds`]));
    if (said && !opt.some((o) => o[0] === said)) opt.push([said, said[0] === 't' ? `Combine, ${said.slice(1)} yds` : `A swing to ${said}`]);
    const id = 'pb_' + r.key.replace(':', '_');
    return `<div class="field pic-ball"><label for="${id}">This ball was</label><select id="${id}" data-change="pic-ball" data-key="${r.key}">${opt.map((o) => `<option value="${esc(o[0])}"${o[0] === said ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></div>`;
  }
  // The same shots already saved, under another day or for someone else.
  function picTwins(v) {
    const out = [];
    players.forEach((p) => {
      const b = p.id === playerId ? data : loadJSON(LS + '.' + p.id + '.bundle');
      const list = (b && Array.isArray(b.sessions) ? b.sessions : []).filter((s) => s && !(p.id === playerId && v.target && s.id === v.target.id));
      C.twinSessions(list, v.shots).slice(0, 1).forEach((t) => out.push(`${p.id === playerId ? (t.s.date === pic.date ? 'Another session' : `The ${C.fmtDate(t.s.date, { short: true })} session`) : `${p.name}’s ${C.fmtDate(t.s.date, { short: true })} session`} already has ${t.same} of these ${v.shots.length} shots, so check ${p.id === playerId ? 'the day' : 'whose they are'}.`));
    });
    return out;
  }

  // A value in words: "11:57 AM", "3w", "161", "35 ft left".
  function picSay(col, v) {
    const c = PHOTO.COLS[col];
    if (v == null) return 'blank';
    if (c.kind === 'time') return C.clockTime(v);
    if (c.kind === 'side') return v === 0 ? '0' : `${Math.abs(v)} ft ${v < 0 ? 'left' : 'right'}`;
    return String(v);
  }
  const PIC_UNITS = { carry_yds: 'yds', total_yds: 'yds', ball_speed_mph: 'mph', launch_deg: '°', apex_ft: 'ft', landing_deg: '°', curve_ft: 'ft', offline_ft: 'ft' };
  function picLabel(col) { const c = PHOTO.COLS[col], u = PIC_UNITS[c.key]; return c.label + (u ? ` (${u})` : ''); }
  function picShot(r) { const v = (i) => r.cells[i].v; return `${C.clockTime(v(0)) || 'No time'} · ${v(1)}`; }
  // A shot's numbers in words, each kept whole where the line wraps.
  function picNums(r) {
    const s = {}, lr = (v) => (v ? `${Math.abs(v)} ${v < 0 ? 'L' : 'R'}` : '0');
    PHOTO.COLS.forEach((c, i) => { s[c.key] = r.cells[i].v; });
    return [C.isNum(s.carry_yds) ? `${s.carry_yds} carry` : '', C.isNum(s.total_yds) ? `${s.total_yds} total` : '', C.isNum(s.ball_speed_mph) ? `${s.ball_speed_mph} mph` : '',
      C.isNum(s.launch_deg) ? `${s.launch_deg}° launch` : '', C.isNum(s.apex_ft) ? `${s.apex_ft} ft apex` : '', C.isNum(s.landing_deg) ? `${s.landing_deg}° land` : '',
      C.isNum(s.curve_ft) ? `curve ${lr(s.curve_ft)}` : '', C.isNum(s.offline_ft) ? `offline ${lr(s.offline_ft)}` : ''].filter(Boolean);
  }
  // The bit of the photo a number was read from (drawn by picCrops). wide: with some of the cells
  // either side of it.
  function picCrop(r, col, wide) {
    return `<canvas class="pic-crop${wide ? ' wide' : ''}" data-crop="${r.key}" data-col="${col}"${wide ? ' data-wide="1"' : ''} role="img" aria-label="${esc(PHOTO.COLS[col].label)} in the photo"></canvas>`;
  }
  function picCrops(root) {
    $$('canvas[data-crop]', root).forEach((c) => {
      const [p, k] = c.dataset.crop.split(':').map(Number), pg = pic.pages[p], col = PHOTO.COLS[+c.dataset.col];
      if (!pg || !pg.flat) return;
      const w = (c.dataset.wide ? 200 : PHOTO.CW) * PIC_Z, h = PHOTO.PY * PIC_Z, x = Math.max(0, Math.min(pg.flat.width - w, col.x * PHOTO.PX * PIC_Z - w / 2));
      c.width = Math.round(w); c.height = Math.round(h);
      const g = c.getContext('2d');
      g.drawImage(pg.flat, x, (k - pg.k0) * h, w, h, 0, 0, c.width, c.height);
      if (c.dataset.wide) { // the number asked about, its neighbours dimmed
        const cx = col.x * PHOTO.PX * PIC_Z - x, half = PHOTO.CW * PIC_Z / 2;
        const a = Math.max(3, cx - half), b = Math.min(c.width - 3, cx + half);
        g.fillStyle = 'rgba(255,255,255,.68)';
        g.fillRect(0, 0, a, c.height); g.fillRect(b, 0, c.width, c.height);
        g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--g600').trim() || '#0b7a4b';
        g.lineWidth = 5;
        g.strokeRect(a, 3, b - a, c.height - 6);
      }
    });
  }
  // A number to put right: its box, with left and right for curve and offline. empty: start with
  // nothing in it.
  function picField(r, col, pre, empty) {
    const c = PHOTO.COLS[col], v = empty && c.kind !== 'club' ? null : r.cells[col].v, id = `${pre}_${r.key.replace(':', '_')}_${col}`, at0 = `data-change="pic-cell" data-key="${r.key}" data-col="${col}"`;
    if (c.kind === 'time') return `<input id="${id}" type="time" value="${esc(v || '')}" ${at0}>`;
    if (c.kind === 'club') {
      const clubs = C.sortClubs(Array.from(new Set(Object.keys(data.clubs || {}).concat(C.STANDARD_CLUBS, [v]))));
      return `<select id="${id}" ${at0}>${clubs.map((x) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    }
    const num = `<input id="${id}" type="number" inputmode="numeric" min="0" max="${c.hi}" step="1" value="${v == null ? '' : Math.abs(v)}" ${at0}>`;
    if (c.kind !== 'side') return num;
    const side = (d, t) => `<button type="button" class="chip" data-action="pic-side" data-key="${r.key}" data-col="${col}" data-side="${d}" aria-pressed="${v != null && v !== 0 && (v < 0 ? 'L' : 'R') === d}" aria-label="${esc(c.label)} ${t}">${d}</button>`;
    return `<div class="lr">${side('L', 'left')}${num}${side('R', 'right')}</div>`;
  }
  // Every number on a row, each under its bit of the photo.
  function picTiles(r, edit, pre) {
    return `<div class="pic-tiles${edit ? ' edit' : ''}">${PHOTO.COLS.map((c, i) => (edit || (i > 1 && i < 8) ? `<div class="pic-tile${c.kind === 'side' ? ' side' : ''}${r.cells[i].ok || edit ? '' : ' odd'}">
      <${edit ? `label for="${pre}_${r.key.replace(':', '_')}_${i}"` : 'span class="label"'}>${esc(picLabel(i))}</${edit ? 'label' : 'span'}>${picCrop(r, i)}${edit ? picField(r, i, pre) : `<span class="pic-v">${esc(picSay(i, r.cells[i].v))}</span>`}</div>` : '')).join('')}</div>`;
  }
  // One thing to check: a number the reader wasn't sure of, with its best guesses to tap, or a
  // shot whose numbers don't usually go together.
  function picAsk(a) {
    const r = a.r, key = `${r.key}:${a.col}`;
    if (a.done) {
      return `<div class="pic-ask done">${icon('check')}<span>${esc(picShot(r))}: ${a.col < 0 ? 'the numbers match the photo' : `${esc(PHOTO.COLS[a.col].label.toLowerCase())} ${esc(picSay(a.col, r.cells[a.col].v))}`}</span><button type="button" class="link-btn" data-action="pic-again" data-key="${r.key}" data-col="${a.col}">Change</button></div>`;
    }
    if (a.col < 0) {
      const fix = pic.fix === r.key;
      return `<div class="pic-ask"><h4>${esc(picShot(r))}</h4><p class="note">${fix ? 'Put right any number that doesn’t match the photo.' : 'These numbers don’t usually go together (a topped or skied ball can do it). Do they match the photo?'}</p>${picTiles(r, fix, 'pa')}
        <div class="row-actions"><button type="button" class="btn small" data-action="pic-match" data-key="${r.key}">${fix ? 'Done' : 'They match'}</button>${fix ? '' : `<button type="button" class="btn small ghost" data-action="pic-fix" data-key="${r.key}">Fix a number</button>`}</div></div>`;
    }
    // its best guesses to tap, unless it could hardly see the number (a wrong guess is easy to tap):
    // then the box to type in is open from the start
    const c = r.cells[a.col], col = PHOTO.COLS[a.col], seen = [], blind = c.why === 'digit' || c.p < 0.05;
    if (!blind) [c].concat((c.alts || []).filter((o) => o.p > 0.01)).forEach((o) => { if (seen.length < 4 && !seen.some((s) => s === o.v)) seen.push(o.v); });
    const other = blind || pic.other === key;
    return `<div class="pic-ask"><h4>${esc(picShot(r))}</h4><p class="note">${c.why === 'order' ? 'This time doesn’t fit with the shots around it. What does the photo say?' : c.why === 'arrow' ? `The arrow isn’t clear. Which way does <strong>${esc(col.label)}</strong> go?` : `${c.why === 'digit' ? 'Glare may be hiding part of this one. ' : ''}What does <strong>${esc(col.label)}</strong> say?`}</p>${picCrop(r, a.col, true)}
      ${blind ? '' : `<div class="chips" role="group" aria-label="${esc(col.label)}">${seen.map((v) => `<button type="button" class="chip" data-action="pic-say" data-key="${r.key}" data-col="${a.col}" data-v="${esc(v)}">${esc(picSay(a.col, v))}</button>`).join('')}
        <button type="button" class="chip" data-action="pic-other" data-key="${r.key}" data-col="${a.col}" aria-expanded="${other}">Something else</button></div>`}
      ${other ? `<div class="pic-other"><label for="pq_${r.key.replace(':', '_')}_${a.col}">${esc(picLabel(a.col))}</label>${picField(r, a.col, 'pq', blind)}
        <div class="row-actions"><button type="button" class="btn small" data-action="pic-typed" data-key="${r.key}" data-col="${a.col}">That’s it</button>${col.kind === 'num' && a.col > 2 || col.kind === 'side' ? `<button type="button" class="btn small ghost" data-action="pic-blank" data-key="${r.key}" data-col="${a.col}">Can’t tell, leave it blank</button>` : ''}
          <button type="button" class="btn small ghost" data-action="pic-out" data-key="${r.key}">Leave this shot out</button></div></div>` : ''}</div>`;
  }
  // What to know about the photos: rows two of them share, ones cut off, joins where a shot could
  // be missing, photos that didn't read, and ones that look like someone else's.
  function picNotes(v) {
    const L = v.list, warn = [], info = [], num = (ns) => `photo${ns.length > 1 ? 's' : ''} ${joinAnd(ns.map(String))}`;
    const [none, left, right, other, bad] = ['none', 'left', 'right', 'other', 'bad'].map((s) => pic.pages.filter((p) => p.state === s).map((p) => p.n)), cap = (t) => t[0].toUpperCase() + t.slice(1);
    [[left, 'left'], [right, 'right']].forEach(([ns, side]) => { if (ns.length) warn.push(`${cap(num(ns))} cut${ns.length > 1 ? '' : 's'} off the ${side} side of the list. The reader needs every column in the picture, from Time to Offline.`); });
    if (other.length) warn.push(`Most of ${num(other)} can’t be read. The columns may not be the ten the reader knows (${joinAnd(PHOTO.COLS.map((c) => c.label))}), or there’s too much glare.`);
    if (none.length) warn.push(`No shot list found in ${num(none)}. The reader knows Toptracer’s All shots list, with all ten columns in the photo.`);
    if (bad.length) warn.push(`${cap(num(bad))} wouldn’t open here${/heic|heif/i.test(navigator.userAgent) ? '' : ' (this browser may not read iPhone HEIC photos; Safari does)'}.`);
    L.mixed.forEach((m) => warn.push(`Photos ${m.map((i) => pic.pages[i].n).sort((a, b) => a - b).join(' and ')} cover the same minutes with different shots, so they may be two people’s. Take out the ones that aren’t ${playerName()}’s.`));
    const days = picDays();
    if (days.size > 1) warn.push(`These photos are from ${days.size} days: ${joinAnd(Array.from(days, ([d, ns]) => `${num(ns)} from ${C.fmtDate(d, { short: true })}`))}. Add one day at a time.`);
    if (L.repeats) info.push(`${plural(L.repeats, 'shot')} in two photos ${L.repeats === 1 ? 'was' : 'were'} counted once.`);
    const cut = L.rows.filter((r) => r.cut && r.out);
    if (cut.length) info.push(`${cut.length === 1 ? `A shot cut off at the edge of a photo is left out (${picShot(cut[0])}).` : `${cut.length} shots cut off at the edge of a photo are left out (${joinAnd(cut.map((r) => picShot(r)))}).`} You can put ${cut.length === 1 ? 'it' : 'them'} back in Every shot.`);
    if (L.gaps.length) info.push(`${L.gaps.length === 1 ? 'One join between photos has' : `${L.gaps.length} joins between photos have`} no shot in common (${joinAnd(L.gaps.map(PHOTO.gapText))}), so one could be missing there.`);
    return { warn, info };
  }

  function renderPhotos(el) {
    if (!pic) { ui.sessionsView = 'list'; renderSessions(); return; }
    const back = `<button class="back" data-action="pic-close">${icon('chevron')}All sessions</button><h2>Shots from photos</h2>`;
    if (pic.busy) {
      el.innerHTML = `${back}<div class="card"><h3 id="picNow" role="status">Reading the photos</h3><div class="pic-bar"><i id="picBar"></i></div>
        <p class="note">It’s all done on this device: the photos aren’t uploaded or kept, only their numbers.</p>
        <div class="row-actions"><button class="btn small ghost" data-action="pic-close">Cancel</button></div></div>`;
      picProgress();
      return;
    }
    const v = picLook(), notes = picNotes(v), n = v.keep.length, name = esc(playerName());
    const thumbs = `<div class="pic-photos">${pic.pages.map((p) => `<div class="pic-photo">${p.thumb ? `<img src="${p.thumb}" alt="Photo ${p.n}">` : `<span class="pic-nothumb">${icon('alert')}</span>`}<span class="pic-n">${p.n}</span>
      <span class="pic-got${p.state === 'ok' ? '' : ' warn'}">${p.state === 'ok' ? plural(p.rows.length, 'shot') : p.state === 'none' ? 'No list' : p.state === 'bad' ? 'Didn’t open' : p.state === 'other' ? 'Can’t read it' : 'Cut off'}</span><button type="button" class="link-btn" data-action="pic-drop" data-n="${p.n}" aria-label="Take out photo ${p.n}">Take out</button></div>`).join('')}</div>`;
    const more = '<button class="btn small ghost" data-action="pic-pick">Add more photos</button>';
    const warn = notes.warn.length ? `<ul class="plain pic-warn">${notes.warn.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    if (!v.list.rows.length) {
      el.innerHTML = `${back}<div class="card"><h3>No shots found</h3>${warn}${thumbs}
        <p class="note" style="margin-top:14px">Take the photo straight on, close enough that the list fills it, with every column from Time to Offline showing. Or ${sendTo('photos')}, or type the shots in with “+ New session”.</p>
        <div class="row-actions">${more}</div></div>`;
      return;
    }
    const times = v.shots.map((x) => x.time).filter(Boolean), by = {};
    v.keep.forEach((r) => { const c = r.cells[1].v; by[c] = (by[c] || 0) + 1; });
    const clubs = C.sortClubs(Object.keys(by)), had = v.shots.length - v.fresh.length;
    const twins = picTwins(v);
    const where = !pic.date ? '' : v.target ? `<p class="note">${name} has a session that day already (${plural(shotCount(v.target), 'shot')}), so these go into it.${had ? ` ${had === v.shots.length ? 'All' : had} of them ${had === 1 ? 'is' : 'are'} there already.` : ''}</p>` : '';
    const todo = v.asks.filter((a) => !a.done), done = v.asks.filter((a) => a.done);
    const save = !v.fresh.length ? '' : todo.length ? `Check ${plural(todo.length, 'thing')} first` : !pic.date ? 'Pick the day first' : `Add ${plural(v.fresh.length, 'shot')} to ${name}’s`;
    el.innerHTML = `${back}
      <div class="card"><h3>${plural(n, 'shot')} read</h3>
        <p class="note">From ${plural(pic.pages.filter((p) => p.state === 'ok').length, 'photo')}${times.length ? `, ${C.clockTime(times[0])} to ${C.clockTime(times[times.length - 1])}` : ''}. Tap a club to change it for all its shots.</p>
        <div class="chips pic-clubs">${clubs.map((c) => `<button type="button" class="chip" data-action="pic-club" data-club="${esc(c)}" aria-expanded="${pic.club === c}">${esc(c)} <span class="pic-ct">${by[c]}</span></button>`).join('')}</div>
        ${pic.club && by[pic.club] ? `<div class="field pic-reclub"><label for="picReclub">The ${plural(by[pic.club], 'shot')} read as ${esc(pic.club)} ${by[pic.club] === 1 ? 'was' : 'were'} hit with</label><select id="picReclub" data-change="pic-reclub">${C.sortClubs(Array.from(new Set(C.STANDARD_CLUBS.concat(Object.keys(data.clubs || {}), [pic.club])))).map((x) => `<option value="${esc(x)}"${x === pic.club ? ' selected' : ''}>${esc(C.clubName(x))} (${esc(x)})</option>`).join('')}</select></div>` : ''}
        ${warn}${notes.info.length ? listHtml(notes.info) : ''}
        <details class="more pic-more"${notes.warn.length ? ' open' : ''}><summary>The photos</summary>${thumbs}<div class="row-actions">${more}</div></details>
      </div>
      <div class="card"><h3>Whose and when</h3>
        <div class="chips" role="group" aria-label="Whose shots" style="margin:12px 0 16px">${players.map((p) => `<button type="button" class="chip" data-action="pic-who" data-id="${esc(p.id)}" aria-pressed="${p.id === playerId}">${esc(p.name)}</button>`).join('')}</div>
        <div class="field"><label for="picDate">Day at the range</label><input id="picDate" type="date" max="${todayISO()}" value="${esc(pic.date)}" data-change="pic-date"></div>
        <p class="hint" style="margin:-6px 0 14px">${pic.byHand || (pic.date && pic.date === pic.hint && !picDay()) ? 'The screen shows times but no date, so make sure it’s right.' : pic.date ? 'From the photos.' : 'The screen shows no date and these photos don’t say either, so pick the day.'}</p>
        ${where}${twins.length ? `<ul class="plain pic-warn">${twins.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${v.target ? '' : `<div class="grid2"><div class="field"><label for="picBay">Location or bay</label><input id="picBay" type="text" placeholder="optional" value="${esc(pic.bay)}" data-change="pic-bay"></div>
        <div class="field"><label for="picTemp">Temp (°F)</label><input id="picTemp" type="number" inputmode="numeric" min="-20" max="120" step="1" placeholder="optional" value="${esc(pic.temp)}" data-change="pic-temp"></div></div>`}
      </div>
      ${v.asks.length ? `<div class="card" id="picAsks"><h3>${todo.length ? `Check ${plural(todo.length, 'thing')}` : 'All checked'}</h3>${todo.length ? '<p class="note">The reader wasn’t sure of these. The rest it’s confident about.</p>' : ''}${todo.map(picAsk).join('')}${done.map(picAsk).join('')}</div>` : ''}
      ${picPlanCard(v)}
      <div class="card pic-save">${v.fresh.length ? `<button class="btn primary block" data-action="pic-save"${todo.length || !pic.date ? ' disabled' : ''}>${save}</button>
        <p class="hint">${ghReady() ? 'They’ll show on every phone.' : 'They’ll be saved on this phone only. To save them for every phone, add the GitHub key in Data &amp; backup.'}</p>` : `<p class="note">${name}’s ${esc(C.fmtDate(pic.date))} session already has every one of these shots, so there’s nothing to add.</p>`}</div>
      <div class="card"><h3>Every shot</h3><p class="note">Newest first, like the screen. Tap one to check it against the photo or fix it.</p>${picRows(v)}</div>`;
    picCrops(el);
  }
  // The first few shots, and the rest when he asks (a day at the range can be 95 of them).
  function picRows(v) {
    const rows = v.list.rows, all = pic.all || rows.length <= PIC_FEW + 3;
    return `${(all ? rows : rows.slice(0, PIC_FEW)).map((r) => picRowHtml(v, r)).join('')}${all ? '' : `<button type="button" class="btn small ghost block pic-rest" data-action="pic-all">Show all ${rows.length} shots</button>`}`;
  }
  function picRowHtml(v, r) {
    const open = pic.open === r.key, nums = picNums(r), ball = r.out ? '' : picBallWords(v, r);
    return `<div class="pic-row${r.out ? ' out' : ''}" id="pr_${r.key.replace(':', '_')}"><button type="button" class="pic-rowbtn" data-action="pic-open" data-key="${r.key}" aria-expanded="${open}"><span class="pic-main">${esc(picShot(r))}<span>${esc(nums.slice(0, 2).join(' · '))}</span>${ball ? `<span class="pic-mark">${esc(ball)}</span>` : ''}</span><span class="pic-sub">${r.out ? `<span class="pic-tag">${r.cut && r.off !== true ? 'Cut off in the photo, left out' : 'Left out'}</span>` : nums.slice(2).map((t, i, a) => `<span class="nowrap">${esc(t)}${i < a.length - 1 ? ' ·' : ''}</span>`).join(' ')}</span>${icon('chevron', 'chev')}</button>
      ${open ? `${r.out ? '' : picBallField(v, r)}${picTiles(r, true, 'pf')}<div class="row-actions"><button type="button" class="btn small" data-action="pic-done">Done</button><button type="button" class="btn small ghost" data-action="${r.out ? 'pic-in' : 'pic-out'}" data-key="${r.key}">${r.out ? 'Put this shot back' : 'Leave this shot out'}</button></div>` : ''}</div>`;
  }
  // His answer for a number, kept with the photos' own rows so it survives adding more photos.
  function picSet(key, col, v, asked) {
    const r = pic.list && pic.list.rows.find((x) => x.key === key);
    if (!r) return;
    r.from.concat([r]).forEach((x) => Object.assign(x.cells[col], { v, t: '', p: 1, mine: true, ok: true, why: '' }, asked ? { asked: true } : {}));
  }
  // An answer taken back: the number is asked again, with his answer among the choices.
  function picMark2(key, col) {
    const r = pic.list && pic.list.rows.find((x) => x.key === key);
    if (r) r.from.forEach((x) => Object.assign(x.cells[col], { p: 0.5, mine: false, ok: false, why: 'unclear', alts: (x.cells[col].alts || []).concat([{ v: x.cells[col].v, t: '', p: 0.5 }]) }));
  }
  function picMark(key, o) {
    const r = pic.list && pic.list.rows.find((x) => x.key === key);
    if (r) r.from.concat([r]).forEach((x) => Object.assign(x, o));
  }
  // The number in a box: undefined when it isn't one the column could show.
  function picTyped(el) {
    const col = PHOTO.COLS[+el.dataset.col], raw = String(el.value).trim();
    if (col.kind === 'time') return C.normTime(raw) || undefined;
    if (col.kind === 'club') return raw || undefined;
    if (raw === '') return col.key === 'carry_yds' ? undefined : null;
    const n = Math.round(parseFloat(raw));
    if (!isFinite(n) || n < 0 || n > col.hi) return undefined;
    if (col.kind !== 'side' || !n) return n;
    const box = el.closest('.lr'), left = box && box.querySelector('[data-side="L"][aria-pressed="true"]'), right = box && box.querySelector('[data-side="R"][aria-pressed="true"]');
    return left ? -n : right ? n : undefined;
  }
  function picSave() {
    const v = picLook();
    if (!v.fresh.length || v.open || !pic.date) { renderSessions(); return; }
    v.keep.forEach((r) => { if (v.fresh.indexOf(r.shot) >= 0) Object.assign(r.shot, picBall(v, r)); });
    let id;
    if (v.target) { id = v.target.id; addShots(id, v.fresh); } else {
      const base = `${pic.date}-toptracer`;
      let k = 2;
      id = base;
      while (getSession(id) || local.hidden.indexOf(id) >= 0 || fileSession(id)) id = `${base}-${k++}`;
      const s = { id, date: pic.date, date_note: `${pic.byHand ? 'Date picked on the phone' : 'Date from the photos'}; times are the range screen’s local times.`, device: 'Toptracer Range' };
      sessionPlace(s, pic.bay, pic.temp);
      Object.assign(s, { shot_level_data: true, metrics_not_available: ['club_speed_mph', 'smash_factor', 'spin_rpm'], notes: PHOTO.sessionNotes(v.list, pic.pages.filter((p) => p.state === 'ok').length).concat(v.plan && v.plan.on ? ['Which balls were the warm-up, half swings, wedge swings and combine balls comes from the range plan hit that day.'] : []), coaching_notes: [], shots: [] });
      v.fresh.forEach((x) => s.shots.push(finalizeShot(s, x)));
      local.sessions.push(s);
    }
    const n = v.fresh.length;
    picStop();
    if (!plRunning()) Object.assign(ui.trip, { open: false, done: null });
    Object.assign(ui, { sessionsView: 'list', sessionId: id, editNotes: false, addMode: 'enter' });
    freshEntry();
    resetImport();
    if (ghReady()) local.outbox[id] = true;
    saveLocal();
    refresh();
    pushSession(id);
    window.scrollTo(0, 0);
    toast(ghReady() ? `${plural(n, 'shot')} added. Saving for every phone…` : `${plural(n, 'shot')} added on this phone`);
    syncSessions(true);
  }

  // ----- Data & backup (inside Sessions) -----
  function localCounts() {
    const added = local.sessions.filter((s) => !fileSession(s.id)).length;
    const edited = local.sessions.length - added + Object.keys(local.edits).filter((id) => !C.emptyEdit(local.edits[id]) && !ownSession(id)).length;
    const other = (local.player ? 1 : 0) + (local.baselineSessionId != null ? 1 : 0);
    const lg = local.goals || emptyGoals();
    const goals = lg.added.length + Object.keys(lg.edits).length + lg.removed.length;
    const plans = local.plans.length, tests = local.tests.length + local.testsGone.length;
    return { added, edited, hidden: local.hidden.length, other, goals, plans, tests, total: added + edited + local.hidden.length + other + goals + plans + tests };
  }
  // Data & backup's GitHub card: whether this phone has the key; with it, a setup code for
  // another phone or computer (sharing); without it, or when a setup link brought one in
  // (setupKey), the key box, filled in from the link.
  function ghCardHtml() {
    const name = esc(github.repo.split('/')[1]);
    const cut = setupKey === '' ? '<p class="gh-setup warn" role="status">That setup link was cut short, so there’s no key in it. Make a new code on the other phone and scan it again.</p>' : '';
    if (ghReady() && !setupKey) {
      return `${cut}<p class="note"><strong>✓ This phone saves goals, rounds and range sessions to GitHub</strong> (${esc(github.repo)}). Goals added, finished or removed here, rounds finished here and shots added from photos show on every phone. For a session you typed in, tap “Save for every phone” on it.</p>
        ${ui.ghCopyHint ? `<div class="gh-setup"><p><strong>Use the tracker from your home screen?</strong> It keeps its own storage, apart from Safari, so it needs the key too. Copy it, then open the tracker from your home screen and paste it in Data &amp; backup there.</p>
          <div class="row-actions"><button class="btn small" data-action="gh-copy-key">Copy the key</button></div></div>` : ''}
        ${sharing() ? shareHtml() : `<div class="row-actions"><button class="btn small" data-action="gh-share">Set up another phone or computer</button>
          <button class="btn small danger" data-action="gh-disconnect">Remove the key from this phone</button></div>`}`;
    }
    const steps = `<p class="note">Right now, goals, rounds and shots added on this phone stay on this phone. Add a GitHub key once and they save straight to the repo, so they show on every phone.</p>
      <p class="note">Another phone or computer that has the key can set this one up: in its Data &amp; backup, tap <strong>Set up another phone or computer</strong> and scan the code with this phone’s camera. Or make a key:</p>
      <ol class="gh-steps">
        <li>On GitHub, open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Settings → Fine-grained tokens → Generate new token</a>.</li>
        <li>Name it “Shot tracker”, set an expiration, and under <strong>Repository access</strong> pick <strong>Only select repositories → ${name}</strong>.</li>
        <li>Under <strong>Permissions</strong>, tap <strong>+ Add permissions</strong>, tick <strong>Contents</strong>, then change it from Read-only to <strong>Read and write</strong>. GitHub adds Metadata (read-only) by itself; leave it.</li>
        <li>Tap <strong>Generate token</strong> and copy it right away (GitHub shows it only once). Paste it here on each phone.</li>
      </ol>`;
    return `${cut}${setupKey ? `<p class="gh-setup ok" role="status"><strong>The key from the setup code is filled in below.</strong> ${ghReady() ? 'This phone has a key already; saving this one replaces it.' : 'Tap Save to keep it on this phone.'}</p>` : steps}
      <div class="field"><label for="ghTokenInput">GitHub key</label><input id="ghTokenInput" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></div>
      <button class="btn block" data-action="gh-connect">Save key on this phone</button>
      <p class="gh-msg" id="ghKeyMsg" role="alert" hidden></p>
      ${setupKey ? '<div class="row-actions"><button class="btn small ghost" data-action="gh-setup-skip">Don’t save it</button></div>' : ''}
      <p class="hint">The key stays in this phone’s browser and is never added to the site or the repo. It can only change files in ${name}, and you can delete it on GitHub any time.</p>`;
  }
  // The setup code: a QR code of the setup link (C.setupLink), drawn here from the QR library in
  // vendor/qrcode, which loads the first time it's needed. It hides itself after 3 minutes, when
  // the page goes to the background, and when he leaves Data & backup.
  const SHARE_MS = 3 * 60 * 1000;
  let shareUntil = 0, shareTimer = 0, qrLoad = null;
  function sharing() { return shareUntil > Date.now() && ghReady(); }
  function shareLink() { return C.setupLink(window.location.origin + window.location.pathname, ghToken()); }
  function hideShare() {
    if (!shareUntil) return;
    shareUntil = 0; clearTimeout(shareTimer);
    if (ui.tab === 'sessions' && ui.sessionsView === 'data') renderGhCard();
  }
  function loadQr() {
    if (typeof window.qrcode === 'function') return Promise.resolve();
    if (!qrLoad) {
      qrLoad = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = 'vendor/qrcode/qrcode.js';
        s.onload = () => (typeof window.qrcode === 'function' ? ok() : fail(new Error('qr')));
        s.onerror = () => { qrLoad = null; s.remove(); fail(new Error('qr')); };
        document.head.appendChild(s);
      });
    }
    return qrLoad;
  }
  function qrSvg(text) {
    const q = window.qrcode(0, 'M'); // error correction M: it still reads with a little glare on the screen
    q.addData(text, 'Byte');
    q.make();
    const n = q.getModuleCount(), size = n + 8; // with the quiet margin of 4 modules a QR code needs
    return `<svg class="qr-code" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><rect class="qr-bg" width="${size}" height="${size}"/><path class="qr-ink" d="${C.qrPath(q.isDark, n, 4)}"/></svg>`;
  }
  function shareHtml() {
    const code = typeof window.qrcode === 'function' ? qrSvg(shareLink()) : '<p class="note">Making the code…</p>';
    return `<div class="gh-share" id="ghShare">
        <h4 class="gh-share-title">Set up another phone or computer</h4>
        <div class="qr-box" role="img" aria-label="Setup code with this phone’s GitHub key">${code}</div>
        <ol class="gh-steps">
          <li>On the other phone, open the camera and point it at this code.</li>
          <li>Tap the link it shows. The tracker opens there with the key filled in.</li>
          <li>Tap <strong>Save key on this phone</strong>.</li>
        </ol>
        <p class="gh-setup warn">Anyone who scans or photographs this code can save to the repo, so show it only to your family’s phones. It hides by itself after 3 minutes.</p>
        <div class="row-actions"><button class="btn small" data-action="gh-share-hide">Hide the code</button>
          <button class="btn small ghost" data-action="gh-share-copy">Copy the link for a computer</button></div>
        <p class="hint">For a computer, copy the link and open it there: a Mac signed in to the same Apple ID can paste what an iPhone copied. Don’t text or email it.</p>
      </div>`;
  }
  function renderData(el) {
    if (setupKey && setupKey === ghToken()) { setupKey = null; toast('This phone already has this key.'); }
    const c = localCounts();
    const file = playerInfo().file;
    const status = fileStatusWords();
    const parts = [];
    if (c.added) parts.push(`${c.added} added`);
    if (c.edited) parts.push(`${c.edited} edited`);
    if (c.hidden) parts.push(`${c.hidden} deleted`);
    el.innerHTML = `
      <button class="back" data-action="close-data">${icon('chevron')}Sessions</button>
      <h2 style="margin-top:6px">Data &amp; backup</h2>
      <p class="lead">For ${esc(playerName())}. Each person’s data and backups are separate.</p>
      <div class="card"><h3 class="card-title">Player</h3><div class="grid2">
        <div class="field"><label for="pName">Name</label><input id="pName" type="text" data-change="player" data-k="name" value="${esc(data.player.name || '')}"></div>
        <div class="field"><label for="pLevel">Level</label><input id="pLevel" type="text" data-change="player" data-k="level" value="${esc(data.player.level || '')}"></div>
      </div></div>
      <div class="card"><h3 class="card-title">Progress baseline</h3>
        ${data.sessions.length ? `<div class="field"><label for="baseSel">Baseline session</label>
          <select id="baseSel" data-change="baseline"><option value="">First session for each club</option>${data.sessions.slice().reverse().map((s) => `<option value="${esc(s.id)}"${s.id === data.baseline_session_id ? ' selected' : ''}>${esc(sessName(s))}</option>`).join('')}</select></div>` : '<p class="empty">No sessions yet.</p>'}
        <p class="hint">Progress compares each club with this session. A club it doesn’t include uses its own first session.</p></div>
      <div class="card" id="ghCard"><h3 class="card-title">Save to GitHub</h3>
        ${ghCardHtml()}
      </div>
      <div class="card"><h3 class="card-title">Backup</h3>
        <p class="note">${esc(status)} <code>${esc(file)}</code>${bundle && bundleStatus !== 'missing' ? ` (${plural(fileSessions().length, 'session')})` : ''}.</p>
        <p class="note" style="margin-top:8px">On this device: ${parts.length ? esc(parts.join(', ')) + (c.added + c.edited + c.hidden === 1 ? ' session' : ' sessions') : 'no session changes'}${c.other ? `, plus ${c.other === 1 ? 'one setting' : c.other + ' settings'}` : ''}${c.goals ? `, plus ${c.goals === 1 ? 'one goal change' : c.goals + ' goal changes'}` : ''}${c.plans ? `, plus ${c.plans === 1 ? 'one range plan' : c.plans + ' range plans'}` : ''}${c.tests ? `, plus ${c.tests === 1 ? 'one short-game test' : c.tests + ' short-game tests'}` : ''}.</p>
        <div class="row-actions">
          <button class="btn small" data-action="export-json">Export JSON</button>
          <button class="btn small" data-action="export-csv">Export CSV</button>
          <button class="btn small ghost" data-action="import-json">Import JSON</button>
          <button class="btn small danger" data-action="reset-local"${c.total ? '' : ' disabled'}>Reset local changes</button>
        </div>
        <p class="hint">Sessions added or edited here are saved in this browser only. To share them, export the JSON and replace <code>${esc(file)}</code> in the repo; every device then picks them up. Import merges sessions by id.</p>
      </div>`;
    ghCardFill();
  }
  // The GitHub card alone, drawn again (the rest of Data & backup, like a name being typed, stays).
  function renderGhCard() {
    const card = $('#ghCard');
    if (!card) return;
    card.innerHTML = '<h3 class="card-title">Save to GitHub</h3>' + ghCardHtml();
    ghCardFill();
  }
  // The key from a setup link goes into the box as its value (never into the page's markup), and
  // the QR library loads the first time the code is shown.
  function ghCardFill() {
    const box = $('#ghTokenInput');
    if (box && setupKey) box.value = setupKey;
    if (sharing() && typeof window.qrcode !== 'function') {
      // once it's loaded, only the code is drawn in (the focus stays on Hide the code)
      loadQr().then(() => { const qr = $('#ghShare .qr-box'); if (qr && sharing()) qr.innerHTML = qrSvg(shareLink()); },
        () => { toast('The code didn’t load. Check the signal and try again.'); hideShare(); });
    }
  }
  // Leaving Data & backup: the setup code hides, and a note about a cut-short link goes.
  function leaveData() { shareUntil = 0; clearTimeout(shareTimer); ui.ghCopyHint = false; if (setupKey === '') setupKey = null; }
  // The data file as it should be now: everything the file has, in its order (a yardage chart,
  // swing notes and reviews, a rounds reset, anything added later), with what the page keeps
  // (the player, clubs, baseline, goals and sessions) brought up to date. So the copy can
  // replace the file without losing anything.
  function exportObject() {
    const b = bundle || {};
    const clubs = Object.assign({}, data.clubs);
    data.sessions.forEach((s) => C.sessionShots(s).forEach((x) => { if (x.club && !clubs[x.club]) clubs[x.club] = C.clubName(x.club); }));
    const out = {};
    Object.keys(b).forEach((k) => { out[k] = b[k]; });
    out.player = data.player;
    out.clubs = clubs;
    out.baseline_session_id = data.baseline_session_id;
    out.personal_goals = (data.goals || []).map((g) => ({ id: g.id, text: g.text, source: g.source, added: g.added, done: g.done }));
    out.sessions = data.sessions.map(stripUI);
    const plans = (PLAN && PLAN.put(out, local.plans)) || out;
    return bkExport((SG && SG.put(plans, local.tests, local.testsGone)) || plans);
  }
  function exportName(ext) { return (playerInfo().file.split('/').pop() || playerId + '_golf_data.json').replace(/\.json$/, '') + ext; }
  function exportCSV() {
    const cols = ['session_id', 'date', 'device', 'shot_id', 'time', 'club'].concat(C.METRICS.map((m) => m.key), ['likely_mishit', 'outlier', 'practice_swing', 'swing', 'target_yds', 'note']);
    const q = (v) => v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    const lines = [cols.join(',')];
    data.sessions.forEach((s) => {
      const mis = C.sessionMishits([s]), odd = C.sessionOutliers([s]), easy = C.sessionPractice([s]);
      C.sessionShots(s).forEach((x) => {
        lines.push([s.id, s.date, s.device, x.id, x.time, x.club].concat(C.METRICS.map((m) => C.metricValue(x, m.key)), [mis.has(x) ? 'yes' : '', odd.has(x) ? 'yes' : '', easy.get(x) || '', x.swing || '', C.isNum(x.target_yds) ? x.target_yds : '', x.note]).map(q).join(','));
      });
    });
    download(exportName('.csv'), lines.join('\n'), 'text/csv');
  }
  function importData(d) {
    const sessions = Array.isArray(d) ? d : d && d.sessions, rk = bkImport(d);
    if (!Array.isArray(sessions) && rk) {
      if (!confirm(`Import ${rk.words} into ${playerName()}’s stat book?`)) return false;
      rk.apply();
      refresh();
      return true;
    }
    if (!Array.isArray(sessions)) throw new Error('No sessions in that file');
    const clean = sessions.filter((s) => s && typeof s === 'object').map((s, i) => {
      const o = clone(s);
      delete o._source;
      if (!o.id) o.id = (o.date || todayISO()) + '-import-' + (i + 1);
      if (!Array.isArray(o.shots)) o.shots = [];
      return o;
    });
    const existing = new Set(data.sessions.map((s) => s.id));
    const nNew = clean.filter((s) => !existing.has(s.id)).length;
    if (!confirm(`Import ${plural(clean.length, 'session')} into ${playerName()}’s data? ${nNew} new, ${clean.length - nNew} replacing a session with the same id.${rk ? ` And ${rk.words}.` : ''}`)) return false;
    if (rk) rk.apply();
    clean.forEach((s) => {
      local.sessions = local.sessions.filter((x) => x.id !== s.id);
      local.hidden = local.hidden.filter((id) => id !== s.id);
      // A session the data file has keeps only what the import changes in it (C.sessionDiff).
      const f = fileSession(s.id), d2 = f ? C.sessionDiff(f, s) : null;
      if (!f) local.sessions.push(s);
      else if (d2) local.edits[s.id] = d2;
      else delete local.edits[s.id];
    });
    if (!Array.isArray(d)) {
      const b = bundle || {};
      if (d.player && JSON.stringify(d.player) !== JSON.stringify(b.player)) local.player = d.player;
      if (d.baseline_session_id && d.baseline_session_id !== b.baseline_session_id) local.baselineSessionId = d.baseline_session_id;
      if (d.clubs && typeof d.clubs === 'object') {
        const extra = {};
        Object.keys(d.clubs).forEach((k) => { if (!b.clubs || b.clubs[k] !== d.clubs[k]) extra[k] = d.clubs[k]; });
        if (Object.keys(extra).length) local.clubs = Object.assign({}, local.clubs, extra);
      }
      // Goals merge by id: new ones are added; a known goal takes the file's done state.
      if (Array.isArray(d.personal_goals)) {
        const have = new Map((data.goals || []).map((g) => [g.id, g]));
        C.mergeGoals(d.personal_goals).forEach((g) => {
          if (!have.has(g.id)) local.goals.added.push(g);
          else if (have.get(g.id).done !== g.done) local.goals.edits[g.id] = Object.assign({}, local.goals.edits[g.id], { done: g.done });
        });
      }
      if (PLAN) local.plans = PLAN.merge(local.plans, d.range_plans).filter((p) => !PLAN.merge(b.range_plans, []).some((q) => q.id === p.id));
      if (SG) local.tests = SG.merge(local.tests, d.short_game_tests, SG.merge(b.short_game_tests, []).map((t) => t.id));
    }
    saveLocal();
    refresh();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Rounds: a stat book for real rounds on the course
  // ---------------------------------------------------------------------------
  // Each hole is a page, the way golfers keep a stat book: the drive marked where it finished
  // on a drawing of the fairway (how far up it is gives the yardage), the approach's yardage
  // and club, where it finished on a drawing of the green (on it, or the side it missed), the
  // chips, bunker shots, putts and penalties. The score adds itself up. GolfBook does the
  // sums: fairways, greens, putts, scrambling, and where the strokes over par went. Rounds
  // are kept on this phone, not in the data files.
  const BK = window.GolfBook;
  const BK_FOCUS = { tee: ['straight', 'strike', 'games'], approach: ['contact', 'fit', 'speed', 'strike'], short: ['short'], putting: ['short'], contact: ['contact', 'strike'] };
  const BK_SEARCH = { tee: 'golf driving accuracy drills', approach: 'golf approach shot distance control drills', short: 'golf chipping up and down drills', putting: 'golf putting drills' };
  const BK_FIRST = [[3, '3 ft or less'], [5, '5'], [8, '8'], [12, '12'], [20, '20'], [30, '30'], [45, '40+']];
  // The fairway drawing (200 × 244): the tee at y 230, 320 yds up at y 10. The green
  // drawing (240 × 210): the green's middle at (120, 105), 58 across and 46 deep.
  const BK_FW = { w: 200, h: 244, tee: 230, top: 10, yds: 320 }, BK_GR = { w: 240, h: 210, cx: 120, cy: 105, rx: 58, ry: 46 };
  const BK_ARROW = { short: '↓', long: '↑', left: '←', right: '→', 'short-left': '↙', 'short-right': '↘', 'long-left': '↖', 'long-right': '↗' };
  // The buttons round the green, laid out as the drawing is (long at the top).
  const BK_SIDES = [['long-left', 'Long left'], ['long', 'Long'], ['long-right', 'Long right'], ['left', 'Left'], ['green', ''], ['right', 'Right'], ['short-left', 'Short left'], ['short', 'Short'], ['short-right', 'Short right']];
  const BK_PEN = { water: 'in the water', ob: 'out of bounds, played again', lost: 'lost, played again', both: 'two penalties' };
  // This phone's rounds: { v: 2, rounds, cur, last, pending: { id: 1 }, gone: [id], goneAt: { id: time } },
  // with the rounds saved in the player's data file merged in (BK.mergeRounds). pending are
  // rounds changed here and not in the file yet; gone, rounds deleted here and still in the
  // file, with when (goneAt), so a later change on another phone wins over the delete. back is the
  // round being played, set aside while a finished one is open to change a hole.
  // id: whose (without one, the page's player's). One phone can keep everyone's cards for a round:
  // each is that player's own round, in his own book here, and they share a group.
  function bkKey(id) { return LS + '.' + (id || playerId) + '.book'; }
  function bkState(id) {
    const other = !!id && id !== playerId, d = other ? tgData(id) : null, file = other ? d && d.file : bundle;
    let s = loadJSON(bkKey(id));
    if (!s || typeof s !== 'object' || !Array.isArray(s.rounds)) s = { v: 2, rounds: [], pending: {}, gone: [] };
    s.rounds = s.rounds.filter((r) => r && Array.isArray(r.cards));
    if (s.v !== 2) {
      // Rounds kept before they were saved to the data file: all of them still to go up.
      s.pending = {};
      s.gone = [];
      s.rounds.forEach((r) => { if (r && r.id) s.pending[r.id] = 1; });
      s.v = 2;
      saveJSON(bkKey(id), s);
    }
    if (!s.pending || typeof s.pending !== 'object') s.pending = {};
    if (!Array.isArray(s.gone)) s.gone = [];
    if (!s.goneAt || typeof s.goneAt !== 'object') s.goneAt = {};
    if (file && BK) Object.assign(s, BK.mergeRounds(s, file.stat_book_rounds, file.stat_book_deleted));
    return s;
  }
  function bkStore(s, id) {
    if (!saveJSON(bkKey(id), s)) toast('Couldn’t save the round on this phone');
    clearTimeout(bkSyncTimer);
    bkSyncTimer = setTimeout(() => syncRounds(false), 0);
  }
  let bkSyncTimer = 0;
  // A round changed on this phone: stamped, and waiting to go up to the data file.
  function bkMark(s, r) { r.updated = new Date().toISOString(); s.pending[r.id] = 1; }
  // The round open on the hole pages (being played, or a finished one open to change a hole), and
  // the one being played, set aside or not.
  function bkCur(s) { return s.rounds.find((r) => r.id === s.cur && !r.done) || null; }
  function bkGoing(s) { const r = bkCur(s); return r && !r.reopened ? r : s.rounds.find((x) => x.id === s.back && !x.done) || null; }
  // The one a player's page shows: another player's is always the one being played.
  function bkShown(id, s) { return id === playerId ? bkCur(s) : bkGoing(s); }
  function bkRound(s, id) { return s.rounds.find((r) => r.id === id) || null; }
  function bkClamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function bkPlayed(r) { return r.cards.filter((c) => BK.holeParts(c).done).length; }
  // The players whose cards this phone is keeping together, in the players' order: [{ id, name, s
  // (his rounds), r (the one being played) }]. Empty when the page's player isn't playing, or is
  // changing a finished round; just him when he's playing alone.
  function bkTeam() {
    const s = bkState(), mine = bkCur(s);
    if (!mine || mine.reopened) return [];
    if (!mine.group) return [{ id: playerId, name: tgName(playerId), s, r: mine }];
    return bkPlaying().filter((x) => x.r.group === mine.group);
  }
  // Every round being played on this phone, whoever's.
  function bkPlaying() {
    return players.map((p) => { const s = bkState(p.id), r = bkGoing(s); return r ? { id: p.id, name: p.name, s, r } : null; }).filter(Boolean);
  }
  // Whose page of the hole is up: with everyone's cards here, the player picked at its top (none:
  // everyone's page); otherwise the page's player's.
  function bkPid() { return ui.book.as || playerId; }
  function bkMine() { return bkPid() === playerId; }
  // His data, for his clubs and carries: another player's from this phone's copy (none of it until
  // it's been here with a signal once).
  const BK_NONE = { clubs: {}, equipment: null, yardageChart: null, sessions: [] };
  function bkData() { return bkMine() ? data : tgData(bkPid()) || BK_NONE; }
  function bkYour() { return bkMine() ? 'your' : `${esc(tgName(bkPid()))}’s`; }
  function bkYou() { return bkMine() ? 'you' : esc(tgName(bkPid())); }
  // The other players' files, once each time the page opens: their clubs, and the rounds played together.
  function bkFetchAll() { players.forEach((p) => tgFetch(p.id, () => { if (ui.tab === 'rounds' && !userBusy()) renderRounds(); })); }
  // His clubs, longest first: the ones in his bag and the ones he's hit at the range.
  function bkClubs() {
    const d = bkData(), have = new Set(Object.keys(d.clubs || {}).concat(Object.keys((d.equipment && d.equipment.bag) || {})));
    return C.sortClubs([...have]).reverse();
  }
  // Each club's carry: the number Practice's "Your yardages" tells him to play (practiceClubs' play:
  // the middle of his solid shots over the club's last sessions, or his yardage chart's while it
  // stands in for the club, as in the game), and for a club with no range shots, the chart's.
  let bkCarryMemo = null;
  function bkCarries() {
    const d = bkData();
    if (bkCarryMemo && bkCarryMemo.data === d) return bkCarryMemo.v;
    const v = {}, src = {};
    try {
      const pc = practiceClubs(null, d);
      Object.keys(pc).forEach((c) => { const carry = pc[c].play; if (C.isNum(carry) && carry > 0) { v[c] = carry; src[c] = pc[c].chart ? 'chart' : 'range'; } });
    } catch (e) { /* no range numbers yet */ }
    const ch = d.yardageChart;
    if (ch && ch.clubs) Object.keys(ch.clubs).forEach((c) => { const m = C.chartMid(ch.clubs[c].carry_yds); if (!v[c] && C.isNum(m) && m > 0) { v[c] = m; src[c] = 'chart'; } });
    bkCarryMemo = { data: d, v, src };
    return v;
  }
  // How much farther a ball carries on a round's course: about 7% at Edgewood's 6,250 ft, as
  // the game works it out (AIR_K); his range shots were all hit by the sea.
  function bkAir(r) {
    const course = r && r.course && COURSES ? COURSES.get(r.course) : null;
    return 1 + (GM && C.isNum(GM.AIR_K) ? GM.AIR_K : 0) * ((course && course.altitudeFt) || 0);
  }
  // The wedge matrix's half swings (C.wedgeMatrix), as Practice shows them.
  let bkWedgeMemo = null;
  function bkWedges() {
    const d = bkData();
    if (!bkWedgeMemo || bkWedgeMemo.data !== d) bkWedgeMemo = { data: d, v: C.wedgeMatrix(d.sessions, PRACTICE_POOL) };
    return bkWedgeMemo.v;
  }
  // The club for a yardage: the one whose typical carry (with the course's thin air) is nearest,
  // within 20 yds: { c, carry } with the carry it plays there. Between full wedges, a wedge swing
  // to 7:30, 9:00 or 10:30 whose carry is nearer (within 4 yds) is suggested instead: { swing }.
  function bkSuggest(yds, r) {
    if (!C.isNum(yds) || yds <= 0) return null;
    const carries = bkCarries(), air = bkAir(r);
    let best = null;
    Object.keys(carries).forEach((c) => {
      if (c === 'Driver' && yds < 200) return;
      const v = carries[c] * air, d = Math.abs(v - yds);
      if (!best || d < best.d) best = { c, d, carry: Math.round(v), base: carries[c], chart: !!(bkCarryMemo && bkCarryMemo.src && bkCarryMemo.src[c] === 'chart') };
    });
    const half = C.swingFor(yds / air, bkWedges(), 4 / air);
    if (half && (!best || Math.abs(half.carry * air - yds) < best.d)) best = { c: half.club, swing: half.swing, d: Math.abs(half.carry * air - yds), carry: Math.round(half.carry * air), base: half.carry, chart: false };
    return best && best.d <= 20 ? best : null;
  }
  // The approach's yardage: what he set, or what the card works out (BK.appYds).
  function bkAppYds(c) { return BK.appYds(c); }
  function bkScoreWord(score, par) { return GM && GM.scoreName ? GM.scoreName(score, par) : (score - par > 0 ? '+' : '') + (score - par); }
  function bkToPar(v) { return v === 0 ? 'Even' : (v > 0 ? '+' : '') + v; }
  // “Off the tee and approach shots”: the first as written, the rest in lower case.
  function bkAnd(names) { const xs = names.map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x)); return xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs[0] || ''; }
  function bkDate(iso) { const p = dateParts(iso); return p ? `${p.weekday}, ${p.mon} ${p.day}` : iso; }
  function bkChip(k, v, label, cur) {
    return `<button type="button" class="chip" data-action="bk-set" data-k="${k}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${label}</button>`;
  }
  function bkPick(act, v, label, on, extra) {
    return `<button type="button" class="chip" data-action="${act}" data-v="${esc(v)}" aria-pressed="${!!on}"${extra || ''}>${label}</button>`;
  }
  function bkStep(f, v, label, min) {
    return `<div class="bk-step"><button type="button" class="bk-sb" data-action="bk-step" data-f="${f}" data-d="-1" aria-label="${esc(label)}: one less"${v > (min || 0) || f === 'score' ? '' : ' disabled'}>−</button>
      <output aria-label="${esc(label)}">${C.isNum(v) ? v : '–'}</output><button type="button" class="bk-sb" data-action="bk-step" data-f="${f}" data-d="1" aria-label="${esc(label)}: one more">+</button></div>`;
  }

  function renderRounds() {
    const el = $('#view-rounds');
    if (!BK) { el.innerHTML = '<div class="card"><p class="empty">The stat book didn’t load. Reload the page to try again.</p></div>'; return; }
    const s = bkState(), cur = bkCur(s);
    if (ui.book.setup) { bkGpsStop(); el.innerHTML = bkSetupHtml(s); return; }
    if (ui.book.open) {
      const r = bkRound(s, ui.book.open);
      if (r) { ui.book.as = null; bkGpsStop(); el.innerHTML = bkSummaryHtml(r); return; }
      ui.book.open = null;
    }
    if (ui.book.fam) {
      const F = BK.together(ui.book.fam, bkBooks());
      if (F) { bkGpsStop(); el.innerHTML = bkFamHtml(F, ui.book.fam); return; }
      ui.book.fam = null;
    }
    if (ui.book.yards) { bkGpsStop(); el.innerHTML = wyHtml(cur); return; }
    if (cur && !ui.book.home) {
      const pg = bkPage();
      el.innerHTML = pg.html;
      if (pg.r) bkThumb(pg.r);
      bkClubsInView();
      if (ui.book.gps) { bkGpsStart(); bkGpsPaint(); } else bkGpsStop();
      return;
    }
    ui.book.as = null;
    bkGpsStop();
    el.innerHTML = bkMainHtml(s);
  }
  // The hole's page: everyone's, or one player's (r: his round).
  function bkPage() {
    const team = bkTeam();
    if (!team.some((x) => x.id === ui.book.as)) ui.book.as = null;
    if (team.length > 1) bkFetchAll();
    if (team.length > 1 && !ui.book.as) return { html: bkAllHtml(team), r: null };
    const r = bkShown(bkPid(), bkState(bkPid()));
    return { html: bkHoleHtml(r, team), r };
  }
  // Everyone's rounds as this phone has them, for the cards of a round played together.
  function bkBooks() { return players.map((p) => ({ id: p.id, name: p.name, rounds: bkState(p.id).rounds })); }
  // The day a round was last changed (on this phone's clock), YYYY-MM-DD.
  function bkDay(iso) { const d = new Date(iso || ''); return isNaN(d) ? '' : d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  // At the top of a round's hole page: Finish and save once every hole is marked, and a round
  // left unfinished on an earlier day asks whether to finish it (until he says keep going). With
  // everyone's cards here, when all of theirs are marked.
  function bkAskHtml(r, team) {
    if (r.reopened) return '';
    const rs = team && team.length > 1 ? team.map((x) => x.r) : [r];
    const n = Math.min(...rs.map(bkPlayed)), any = rs.some(bkPlayed), last = rs.map((x) => bkDay(x.updated)).sort().pop();
    if (any && last && last < todayISO() && ui.book.kept !== (r.group || r.id)) {
      const p = dateParts(last);
      return `<div class="bk-banner bk-ask" role="status"><span>This round isn’t finished: you last marked a hole on ${p ? `${p.weekday}, ${p.mon} ${p.day}` : esc(last)}. Finish and save it?</span>
        <span class="bk-ask-b"><button class="btn small primary" data-action="bk-finish">${icon('check')}<span>Finish and save</span></button><button class="btn small ghost" data-action="bk-kept">Keep going</button></span></div>`;
    }
    if (n === r.cards.length) return `<div class="bk-banner" role="status"><span>All ${plural(n, 'hole')} marked.</span><button class="btn small primary" data-action="bk-finish">${icon('check')}<span>Finish and save</span></button></div>`;
    return '';
  }
  // The round in progress (or a finished one being changed), on top of the tab's page.
  function bkCurHtml(r) {
    const n = bkPlayed(r), p = dateParts(r.date), team = r.reopened ? [] : bkTeam();
    return `<div class="card bk-cur">
        <p class="bk-kick">${r.reopened ? `Changing your ${p ? `${p.mon} ${p.day} ` : ''}round` : 'Round in progress'}</p>
        <h3>${esc(r.name)}</h3>
        <p>${team.length > 1 ? `Cards for ${esc(andList(team.map((x) => x.name)))}` : n ? bkThru(r) : 'No holes marked yet'} · ${esc(bkDate(r.date))}</p>
        <button class="btn block primary" data-action="bk-resume">${icon('flag')}<span>Back to hole ${r.cards[bkClamp(r.idx | 0, 0, r.cards.length - 1)].n}</span></button>
      </div>`;
  }

  // How a round stands: “+5 after 4 holes”.
  function bkThru(r) {
    const done = r.cards.filter((x) => BK.holeParts(x).done);
    return `${bkToPar(done.reduce((t, x) => t + BK.scoreOf(x) - x.par, 0))} after ${plural(done.length, 'hole')}`;
  }
  // A round the others are playing on this phone, without the page's player: the way back to it.
  function bkTheirsHtml() {
    const live = bkPlaying().filter((x) => x.id !== playerId);
    if (!live.length) return '';
    const x = live[0], team = x.r.group ? live.filter((q) => q.r.group === x.r.group) : [x];
    return `<div class="card bk-cur">
        <p class="bk-kick">Also on this phone</p>
        <h3>${esc(andList(team.map((q) => q.name)))} at ${esc(x.r.name)}</h3>
        <button class="btn block" data-action="bk-theirs" data-id="${esc(x.id)}">${icon('flag')}<span>Go to hole ${x.r.cards[bkClamp(x.r.idx | 0, 0, x.r.cards.length - 1)].n}</span></button>
      </div>`;
  }

  // ----- The tab: start a round, where the strokes go, the rounds so far -----
  function bkDone(s) {
    return s.rounds.filter((r) => bkPlayed(r) > 0 && (r.done || (r.id !== s.cur && r.id !== s.back)))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
  }
  // Rounds of 9 holes or more make the averages (a round given up after a hole or two would
  // pull them down); the latest round stands in when there's no such round yet.
  const BK_MIN_HOLES = 9;
  function bkMainHtml(s) {
    const cur = bkCur(s), done = bkDone(s), full = done.filter((r) => bkPlayed(r) >= BK_MIN_HOLES), recent = (full.length ? full : done).slice(0, full.length ? 5 : 1), S = BK.stats(recent);
    const hero = `<div class="card bk-hero">
        <p class="bk-kick">${done.length ? 'Your stat book' : 'Stat book'}</p>
        <h3>${done.length ? 'Playing today?' : 'Keep a stat book on the course'}</h3>
        <p>${done.length ? 'Mark each hole as you go, and see where the strokes went.' : 'Mark each hole as you play: where the drive finished, the approach’s yardage and whether it found the green, then the chips and the putts. After the round it shows where the strokes went.'}</p>
        <button class="btn block primary" data-action="bk-new">${icon('flag')}<span>Start a round</span></button>
      </div>`;
    if (!done.length) return wyTabsHtml() + (cur ? bkCurHtml(cur) : bkTheirsHtml()) + hero + `<p class="hint bk-keep" id="bkSync">${bkSyncHtml(s, null)}</p>`;
    const books = done.some((r) => r.group) ? bkBooks() : [];
    if (books.length) bkFetchAll();
    return `${wyTabsHtml()}${cur ? bkCurHtml(cur) : bkTheirsHtml()}${hero}
      <h2>Where your strokes go</h2>
      ${bkStrokesHtml(S, recent.length > 1 ? `Your last ${recent.length} rounds` : 'Your round')}
      ${bkKpisHtml(S)}
      ${full.length && full.length < done.length ? `<p class="hint">Rounds of fewer than ${BK_MIN_HOLES} holes aren’t in these numbers.</p>` : ''}
      <h2>Handicap index</h2>
      ${bkHcpHtml(done)}
      ${bkClubYdsHtml(s.rounds.filter((r) => bkPlayed(r) > 0))}
      <h2>Your rounds</h2>
      <div class="bk-list">${done.map((r) => bkRowHtml(r, full.length > 0, bkMates(r, books))).join('')}</div>
      <p class="hint bk-keep" id="bkSync">${bkSyncHtml(s, null)} <button type="button" class="link-btn" data-action="bk-export">Save a copy</button></p>`;
  }
  // Who else's card there is for a round played together: their names.
  function bkMates(r, books) {
    return r.group ? books.filter((b) => b.id !== playerId && b.rounds.some((x) => x.group === r.group && bkPlayed(x) > 0)).map((b) => b.name) : [];
  }
  // A past round's row; short: say when it's too short for the averages (when they have others)
  function bkRowHtml(r, short, mates) {
    const S = BK.stats([r]), p = dateParts(r.date), played = S.holes;
    return `<button type="button" class="session-card bk-row" data-action="bk-open" data-id="${esc(r.id)}">
      <span class="sc-cal" aria-hidden="true"><span class="sc-mon">${p ? p.mon : ''}</span><span class="sc-day">${p ? p.day : ''}</span></span>
      <span class="sc-body"><span class="sc-title">${esc(r.name)}</span>
        <span class="sc-meta">${esc([r.teeName ? r.teeName + ' tees' : '', played < r.cards.length ? `${played} of ${r.cards.length} holes` : plural(played, 'hole'), mates && mates.length ? 'with ' + andList(mates) : '', short && played < BK_MIN_HOLES ? 'not in the averages' : ''].filter(Boolean).join(' · '))}</span>
        <span class="sc-meta">${S.fairways.of ? `Fairways ${S.fairways.hit}/${S.fairways.of} · ` : ''}Greens ${S.greens.hit}/${S.greens.of} · ${plural(S.putts, 'putt')}</span></span>
      <span class="bk-row-score"><span class="bk-row-v">${S.score}</span><span class="bk-row-p">${bkToPar(S.over)}</span></span>
    </button>`;
  }
  // Where the strokes over par went, the part that cost most, what stands out, and the drills.
  function bkStrokesHtml(S, title) {
    if (!S.holes) return '';
    const w = BK.weakness(S), n = S.rounds || 1, per = (v) => (n > 1 ? Math.round(10 * v * 18 / S.holes) / 10 : v);
    // Strokes to the green that nobody marked (holes with only a score and putts): one bar of
    // their own; with no hole marked any further, just that and the putting.
    const un = S.unsaid || 0, bare = un !== 0 && S.bare === S.holes, val = (k) => (k === 'unsaid' ? un : S.parts[k]);
    const parts = bare ? [['unsaid', 'Getting to the green'], ['putting', 'Putting']]
      : [['tee', 'Off the tee'], ['approach', 'Approach shots'], ['short', 'Around the green'], ['putting', 'Putting']].concat(un ? [['unsaid', 'Not marked']] : []);
    const max = Math.max(1, ...parts.map(([k]) => Math.abs(per(val(k)))));
    const bars = parts.map(([k, label]) => {
      const v = per(val(k)), wd = Math.round(100 * Math.abs(v) / max), cls = v > 0 ? 'lost' : v < 0 ? 'won' : 'even';
      return `<li class="bk-bar ${cls}"><span class="bk-bar-l">${label}</span><span class="bk-bar-t" aria-hidden="true"><span style="width:${wd}%"></span></span>
        <span class="bk-bar-v">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}</span></li>`;
    }).join('');
    const far = S.parts.tee + S.parts.approach + S.parts.short + un, say = (v) => `${per(v)} ${per(v) === 1 ? 'stroke' : 'strokes'}`;
    const lead = un > 0 && S.over > 0 && !(w && w.clear) ? `Getting to the green cost ${say(far)}${n > 1 ? ' per 18 holes' : ''}${S.parts.putting > 0 ? ` and putting ${per(S.parts.putting)}` : ''}. ${bare ? 'With only the scores and putts marked, it can’t say which shots' : `Not every stroke is marked (${per(un)} aren’t), so it can’t say which shots cost the most`}: mark where the drives and approaches go, and it will.`
      : !w || !w.clear ? (S.over <= 0 ? 'No strokes over par: a clean card.' : w ? 'Nothing stands out yet: no part cost clearly more than the others. A few more holes will show the pattern.' : 'Nothing stands out yet. A few more holes will show the pattern.')
      : w.tied.length > 1 ? `<strong>${esc(bkAnd(w.names))}</strong> cost the most: ${per(w.strokes)} ${per(w.strokes) === 1 ? 'stroke' : 'strokes'} each${n > 1 ? ' per 18 holes' : ''}${S.over > 0 ? `, of the ${per(S.over)} over par` : ''}.`
      : `<strong>${esc(w.name)}</strong> cost the most: ${per(w.strokes)} ${per(w.strokes) === 1 ? 'stroke' : 'strokes'}${n > 1 ? ' per 18 holes' : ''}${S.over > 0 ? ` of the ${per(S.over)} over par` : ''}.`;
    const calls = BK.callouts(S, { carry: (club, course) => { const v = bkCarries()[club]; return C.isNum(v) ? v * bkAir({ course }) : null; } });
    const tips = TIPS[playerId], drills = (want) => (tips && Array.isArray(tips.focus) ? (BK_FOCUS[want] || [want]).map((id) => tips.focus.find((x) => x.id === id)).find(Boolean) : null);
    return `<div class="card bk-strokes">
      <div class="card-head"><span class="head-ico">${icon('target')}</span><h3 class="card-title">${esc(title)}</h3></div>
      <p class="bk-lead">${lead}</p>
      <ul class="bk-bars" aria-label="Strokes over par by part of the game${n > 1 ? ', per 18 holes' : ''}">${bars}</ul>
      <p class="hint">Strokes over par${n > 1 ? ', per 18 holes played' : ''}. ${bare ? 'Getting to the green: every shot before the putts. Putting: putts over two.' : `Off the tee: penalties from the tee, and extra shots after a missed drive. Approach shots: a missed green counts one, with other penalties and extra shots. Around the green: chips and bunker shots beyond the one a missed green needs. Putting: putts over two.${un && !bare ? ' Not marked: strokes to the green that nothing on the card explains.' : ''}`}</p>
      ${calls.length ? `<ul class="bk-calls">${calls.map((c) => { const f = c.focus ? drills(c.focus) : null; return `<li>${esc(c.text)}${f ? ` <button type="button" class="link-btn" data-action="goto-tip" data-goto="${esc(f.id)}">See the drills</button>` : ''}</li>`; }).join('')}</ul>` : ''}
      ${w && w.clear ? bkWorkHtml(w) : ''}
    </div>`;
  }
  function bkWorkHtml(w) {
    const kind = SG ? { putting: 'putt', short: 'chip' }[w.key] : '', test = kind ? `<button type="button" class="btn small ghost" data-action="sg-open" data-test="${kind}">${SG.testOf(kind).name} ${icon('chevron')}</button>` : '';
    const t = TIPS[playerId], focus = t && Array.isArray(t.focus) ? (BK_FOCUS[w.key] || []).map((id) => t.focus.find((x) => x.id === id)).find(Boolean) : null;
    if (focus) {
      return `<div class="bk-work"><p><strong>Work on it:</strong> ${esc(fillText(focus.title || focus.name || ''))}.</p>
        <button class="btn small ghost" data-action="goto-tip" data-goto="${esc(focus.id)}">See the drills ${icon('chevron')}</button>${test}</div>`;
    }
    return `<div class="bk-work"><p><strong>Work on it:</strong> ${esc(w.name.toLowerCase())}.</p>
      <a class="btn small ghost" href="${esc(C.youtubeSearchUrl(BK_SEARCH[w.key]))}" target="_blank" rel="noopener">Drills on YouTube ${icon('chevron')}</a>${test}</div>`;
  }
  function bkKpisHtml(S) {
    if (!S.holes) return '';
    const n = S.rounds || 1, avg = (v) => (n > 1 ? String(Math.round(10 * v * 18 / S.holes) / 10) : String(v));
    const f = S.fairways, g = S.greens, sc = S.scramble, sd = S.sand;
    const tiles = [
      kpi({ label: n > 1 ? 'Score, per 18 holes' : 'Score', value: avg(S.score), sub: bkToPar(n > 1 ? Math.round(10 * S.over * 18 / S.holes) / 10 : S.over) + (n > 1 ? ' on average' : ' to par') }),
      f.of ? kpi({ label: 'Fairways', value: BK.pct(f.hit, f.of) + '%', sub: `${f.hit} of ${f.of}${f.left + f.right ? ` · missed ${f.left} left, ${f.right} right` : ''}`, meter: BK.pct(f.hit, f.of) }) : '',
      kpi({ label: 'Greens in regulation', value: BK.pct(g.hit, g.of) + '%', sub: `${g.hit} of ${g.of}`, meter: BK.pct(g.hit, g.of) }),
      kpi({ label: n > 1 ? 'Putts, per 18 holes' : 'Putts', value: avg(S.putts), sub: [C.isNum(S.puttsPerGir) ? `${(Math.round(S.puttsPerGir * 10) / 10).toFixed(1)} a green hit` : '', S.threePutts ? plural(S.threePutts, 'three-putt') : ''].filter(Boolean).join(' · ') }),
      sc.of ? kpi({ label: 'Saved par without a green in regulation', value: BK.pct(sc.made, sc.of) + '%', sub: `${sc.made} of ${sc.of}${sd.of ? ` · sand saves ${sd.saved} of ${sd.of}` : ''}` }) : '',
      kpi({ label: n > 1 ? 'Penalties, per 18 holes' : 'Penalty strokes', value: avg(S.pens.all), sub: S.pens.tee ? `${S.pens.tee} off the tee` : S.pens.all ? '' : 'None' })
    ].filter(Boolean);
    const bands = S.approaches.filter((b) => b.n), putts = S.firstPutts.filter((b) => b.n);
    return `<div class="kpis">${tiles.join('')}</div>
      ${bands.length || putts.length ? `<div class="card bk-bands">
        ${bands.length ? `<h3 class="card-title">Greens hit, by the approach’s yardage</h3><ul class="bk-band">${bands.map((b) => `<li><span>${esc(b.label)}</span><span>${b.on} of ${b.n}</span><span class="bk-band-p">${BK.pct(b.on, b.n)}%</span></li>`).join('')}</ul>` : ''}
        ${putts.length ? `<h3 class="card-title">First putts holed, by length</h3><ul class="bk-band">${putts.map((b) => `<li><span>${esc(b.label)}</span><span>${b.made} of ${b.n}</span><span class="bk-band-p">${BK.pct(b.made, b.n)}%</span></li>`).join('')}</ul>` : ''}
      </div>` : ''}`;
  }

  // ----- Yardages: how far everyone hits each club, and what a wind does to it -----
  // Each player's number to play for every club (Practice's "Your yardages") and how far it rolls,
  // then the same in the wind he picks. The range has no wind gauge, so GolfWind (js/wind.js) works
  // the wind out: the club's own shot flown again by the ball's physics with the wind blowing.
  const WIND = window.GolfWind;
  const WY_DIRS = [['calm', 'Calm', 'Calm: no wind'], ['into', 'Into', 'Into you'], ['behind', 'Behind', 'Behind you'], ['across', 'Across', 'Across you']];
  const WY_MPH = [5, 10, 15, 20, 25];
  const WY_KEEP_MS = 6 * 3600 * 1000;
  // What was picked, kept on this phone for every player's page: the wind for 6 hours (a round's
  // worth, so an old wind isn't still blowing next time), and whose clubs to show.
  let wyMem = null;
  function wyState() {
    const w = wyMem || loadJSON(LS + '.wind') || {}, now = WIND && Date.now() - (Number(w.at) || 0) < WY_KEEP_MS;
    return { dir: now && WY_DIRS.some((d) => d[0] === w.dir) ? w.dir : 'calm', mph: WY_MPH.indexOf(w.mph) >= 0 ? w.mph : 10, who: players.some((p) => p.id === w.who) ? w.who : 'all' };
  }
  function wySet(change) { wyMem = Object.assign(wyState(), change, { at: Date.now() }); saveJSON(LS + '.wind', wyMem); }
  // A player's clubs, from his data (tgData's): { club: { carry, roll, flight, chart, n, last } }.
  // carry is the number to play, roll how far it usually runs on (from the same shots), flight what
  // GolfWind needs to blow it about, n the solid shots it's from, last its newest session's date.
  const wyMemo = new WeakMap();
  function wyClubs(d) {
    if (!d) return null;
    const hit = wyMemo.get(d);
    if (hit) return hit;
    const out = {}, pc = practiceClubs(null, d), stand = chartStandIns(null, d), ch = (d.yardageChart && d.yardageChart.clubs) || {};
    const put = (c, x, n) => { out[c] = Object.assign(x, { flight: WIND ? WIND.match(Object.assign({ club: c, carry: x.carry }, n)) : null }); };
    Object.keys(pc).forEach((c) => {
      const sel = pc[c];
      if (sel.chart || !(sel.typical > 0)) return;
      const mid = (f) => { const xs = sel.pooled.solid.map(f).filter(C.isNum); return xs.length ? C.median(xs) : null; };
      put(c, { carry: sel.typical, roll: mid((x) => (C.isNum(x.total_yds) && C.isNum(x.carry_yds) ? x.total_yds - x.carry_yds : null)), chart: false, n: sel.carries, last: sel.sessions.reduce((m, x) => (String(x.date || '') > m ? String(x.date || '') : m), '') },
        { ball: mid((x) => x.ball_speed_mph), launch: mid((x) => x.launch_deg), apex: mid((x) => x.apex_ft) });
    });
    Object.keys(ch).forEach((c) => {
      const carry = C.chartMid(ch[c].carry_yds), total = C.chartMid(ch[c].total_yds);
      if ((out[c] && !stand[c]) || !(carry > 0)) return;
      put(c, { carry, roll: C.isNum(total) ? Math.max(0, total - carry) : null, chart: true, n: 0, last: d.yardageChart.date }, { ball: C.chartMid(ch[c].ball_speed_mph) });
    });
    wyMemo.set(d, out);
    return out;
  }
  function wyOpen() {
    Object.assign(ui.book, { yards: true, open: null, fam: null, setup: false });
    if (ui.tab !== 'rounds') { ui.tab = 'rounds'; ui.openTip = null; hideTip(); render(); } else renderRounds();
    const t = $('#view-rounds');
    if (t && (t.getBoundingClientRect().top < 0 || bkCur(bkState()))) bkScroll();
    // the others' files, when this phone hasn't loaded them since the page opened
    bkFetchAll();
  }
  // The tab's two pages: the stat book, and everyone's yardages.
  function wyTabsHtml() {
    return `<div class="pv two wy-tabs" role="group" aria-label="Rounds pages">
        <button type="button" data-action="wy-close" aria-pressed="${!ui.book.yards}">Stat book</button>
        <button type="button" data-action="wy-open" aria-pressed="${!!ui.book.yards}">Yardages &amp; wind</button></div>`;
  }
  function wyHtml(cur) {
    const w = wyState(), hole = cur && !ui.book.home ? cur.cards[bkClamp(cur.idx | 0, 0, cur.cards.length - 1)].n : null;
    const course = cur && cur.course && COURSES ? COURSES.get(cur.course) : null, more = bkAir(cur), wind = WIND ? WIND.windOf(w.dir, w.mph, WIND.thinAt(course ? course.altitudeFt : 0)) : null;
    const all = players.map((p) => {
      const d = tgData(p.id), clubs = wyClubs(d), now = {};
      if (clubs) Object.keys(clubs).forEach((c) => { const x = clubs[c]; now[c] = WIND ? WIND.play(x, wind, more) : { carry: Math.round(x.carry), roll: C.isNum(x.roll) ? Math.round(x.roll) : null, total: C.isNum(x.roll) ? Math.round(x.carry) + Math.round(x.roll) : null }; });
      return { id: p.id, name: p.name, d, clubs, now };
    });
    const one = w.who === 'all' ? null : all.find((p) => p.id === w.who), shown = one ? [one] : all;
    const windy = w.dir !== 'calm';
    return `${hole ? `<button class="back" data-action="wy-close">${icon('chevron')}Hole ${hole}</button>` : wyTabsHtml()}
      <div class="wy">
        ${WIND ? `<div class="card wy-wind">
          <div class="card-head"><span class="head-ico">${icon('wind')}</span><h3 class="card-title">The wind</h3></div>
          <div class="pv four wy-dir" role="group" aria-label="Which way the wind is blowing">${WY_DIRS.map(([v, l, full]) => `<button type="button" data-action="wy-dir" data-v="${v}" aria-pressed="${w.dir === v}" aria-label="${full}">${icon(v)}<span>${l}</span></button>`).join('')}</div>
          ${windy ? `<div class="wy-sp" role="group" aria-labelledby="wySpL"><span class="label" id="wySpL">How strong (mph)</span><div class="chips wy-mph">${WY_MPH.map((v) => `<button type="button" class="chip" data-action="wy-mph" data-v="${v}" aria-pressed="${w.mph === v}">${v}</button>`).join('')}</div></div>` : ''}
          <p class="wy-say" aria-live="polite">${wySay(w, one || all.find((p) => p.id === playerId))}</p>
        </div>` : ''}
        <div class="card wy-yards">
          <div class="card-head"><span class="head-ico">${icon('flag')}</span><h3 class="card-title">${w.dir === 'into' ? `Into ${w.mph} mph` : windy ? `${w.mph} mph ${w.dir}` : 'How far each club goes'}</h3></div>
          <div class="pv wy-who" style="--n:${players.length + 1}" role="group" aria-label="Whose clubs">${[{ id: 'all', name: 'All' }].concat(players).map((p) => `<button type="button" data-action="wy-who" data-v="${esc(p.id)}" aria-pressed="${w.who === p.id}"${p.id === 'all' ? ' aria-label="All players"' : ''}>${esc(p.name)}</button>`).join('')}</div>
          ${more > 1.005 ? `<p class="note">For ${esc(course.name)}: up in its thin air the ball carries about ${Math.round((more - 1) * 100)}% farther than at the range, so that’s in every number here.</p>` : ''}
          <p class="wy-key">${wyKey(w, !one)}</p>
          ${wyTableHtml(w, shown, !one)}
          ${wyNotesHtml(shown, !one)}
        </div>
      </div>`;
  }
  // Over the table: what its numbers are.
  function wyKey(w, every) {
    const under = w.dir === 'calm' ? '' : ', and under it what the wind costs or adds';
    if (every) return `${w.dir === 'across' ? 'Carry in yards, and how far the wind pushes it sideways (↔)' : `Carry in yards${under}`}. Tap a name for the roll and the total.`;
    return w.dir === 'across' ? 'Yards. Push is how far the wind moves the ball sideways; it hardly changes the carry.' : w.dir === 'calm' ? 'Yards in the air, the roll after it lands, and both together.' : 'Yards, and under each what the wind costs or adds.';
  }
  // The number, and under it what the wind changed: “140” over “−13”.
  function wyNum(v, d) {
    if (v === null || v === undefined) return '<span class="wy-none">–</span>';
    return `<span class="v">${v}</span>${d === null || d === undefined ? '' : `<span class="wy-d">${d ? (d > 0 ? '+' : '−') + Math.abs(d) : '0'}</span>`}`;
  }
  // Everyone: a column each with the carry. One player: his carry, roll and total (in a crosswind,
  // the carry, the total and how far it's pushed). Longest club first, as in the stat book.
  function wyTableHtml(w, shown, every) {
    const have = C.sortClubs([...new Set([].concat(...shown.map((p) => Object.keys(p.clubs || {}))))]).reverse(), windy = w.dir !== 'calm', across = w.dir === 'across';
    if (!have.length) return `<p class="empty">${shown.some((p) => !p.d) ? 'These numbers load the first time this phone has a signal.' : 'No range sessions yet: the yardages come from them.'}</p>`;
    const cols = every ? shown.map((p) => p.name) : across ? ['Carry', 'Total', 'Push'] : ['Carry', 'Roll', 'Total'];
    const cell = (html, cls) => `<td${cls ? ` class="${cls}"` : ''}>${html}</td>`, me = (p) => (every && p.id === playerId ? 'me' : ''); // his own column, tinted
    const rows = have.map((c) => {
      const tds = every ? shown.map((p) => {
        const x = p.now[c], own = p.clubs && p.clubs[c];
        if (!x) return cell(wyNum(null), me(p));
        return cell(across ? `${wyNum(x.carry)}<span class="wy-d"><span aria-hidden="true">↔ </span>${x.side}<span class="sr"> yds sideways</span></span>` : wyNum(x.carry, windy ? x.dCarry : null), [me(p), wyOld(own) ? 'wy-old' : ''].filter(Boolean).join(' '));
      }) : (() => {
        const x = shown[0].now[c], old = wyOld(shown[0].clubs[c]) ? 'wy-old' : '';
        const f = (v, d) => cell(wyNum(v, windy && !across ? d : null), old);
        return across ? [f(x.carry), f(x.total), f(x.side)] : [f(x.carry, x.dCarry), f(x.roll, x.dRoll), f(x.total, x.dTotal)];
      })();
      return `<tr><th scope="row">${esc(c)}</th>${tds.join('')}</tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="matrix wy-t"><caption class="sr">${every ? 'Carry in yards, by club and player' : `${esc(shown[0].name)}’s clubs, in yards`}</caption><thead><tr><th scope="col">Club</th>${cols.map((h, i) => `<th scope="col"${me(shown[i] || shown[0]) ? ' class="me"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function wyOld(x) { return !!x && !x.chart && daysSince(x.last) > OLD_DAYS; }
  // Under the table: where the numbers come from, and any to be careful with.
  function wyNotesHtml(shown, every) {
    const out = [], whose = (p) => (p.id === playerId ? 'Your' : `${esc(p.name)}’s`);
    if (shown.some((p) => p.clubs && Object.keys(p.clubs).some((c) => !p.clubs[c].chart))) out.push(`From the range: the middle of the solid shots with each club over its last ${PRACTICE_POOL} sessions, the same numbers as in Practice${every ? '' : ', and how far those ran on along the range’s flat ground'}.`);
    shown.filter((p) => p.clubs).forEach((p) => {
      const cs = Object.keys(p.clubs), charted = cs.filter((c) => p.clubs[c].chart), few = C.sortClubs(cs.filter((c) => !p.clubs[c].chart && p.clubs[c].n < FEW_CARRIES)).reverse();
      if (charted.length) out.push(`${whose(p)} ${charted.length === cs.length ? 'numbers are' : `${esc(C.sortClubs(charted).reverse().join(', '))} ${charted.length === 1 ? 'number is' : 'numbers are'}`} from ${p.id === playerId ? 'your' : 'a'} yardage chart (${esc(C.fmtDate(p.d.yardageChart.date, { short: true }))}), until a range session has the club.`);
      if (few.length) out.push(`${whose(p)} ${few.map((c) => `${esc(c)} is from ${p.clubs[c].n === 1 ? 'just 1 shot' : `only ${p.clubs[c].n} shots`}`).join(', and ')} so far.`);
    });
    if (every && shown.some((p) => !p.d)) out.push(`${esc(andList(shown.filter((p) => !p.d).map((p) => p.name)))}’s numbers load the first time this phone has a signal.`);
    if (shown.some((p) => p.clubs && Object.keys(p.clubs).some((c) => wyOld(p.clubs[c])))) out.push('Numbers in grey are more than 6 weeks old.');
    return `${out.map((t) => `<p class="hint">${t}</p>`).join('')}
      ${WIND ? `<details class="more"><summary>How the wind is worked out</summary>
        <p class="hint">The range screens don’t measure wind, so this part is worked out, not measured. Each club’s usual shot (its ball speed, launch, height and carry) is flown again by the ball’s physics, with the wind blowing. Into the wind the ball climbs, drops steeply and stops sooner. With it behind, the ball comes in flatter and runs on. The wind in your face costs more carry than the same wind behind gives back, and more of a tailwind’s help is roll.</p>
        <p class="hint">It’s checked against TrackMan’s tour averages and published wind tests: a tour player’s 7 iron loses about 17 yds of carry into 10 mph and gains about 13 with it. The roll is learned from the family’s own Toptracer shots.</p>
        <p class="hint">Use it as a guide. A forecast’s wind is for open ground, so it blows less among trees and more up high, and it gusts. Firm ground gives more roll than this, and soft ground hardly any.</p></details>` : ''}`;
  }
  // The wind in words, on one club he knows: “Into 10 mph, your 7 iron carries 140, not 153…”, and
  // the club that now goes as far as that one usually does.
  function wySay(w, p) {
    if (w.dir === 'calm') return 'Pick which way it’s blowing to see what it does to every club.';
    const clubs = (p && p.clubs) || {}, c = ['7i', '8i', '6i', '9i', 'PW', '5hy', '4hy', '5i', '4i'].find((k) => clubs[k]) || Object.keys(clubs)[0];
    if (!c) return 'It changes the numbers below.';
    const x = p.now[c], was = x.carry - x.dCarry, mine = p.id === playerId, name = (k) => { const n = C.clubName(k, p.d.clubs); return esc(n.charAt(0).toLowerCase() + n.slice(1)); };
    const whose = mine ? 'your' : `${esc(p.name)}’s`;
    if (w.dir === 'across') return `${w.mph} mph across pushes ${whose} ${name(c)} about <strong>${plural(x.side, 'yd')} sideways</strong>, so aim that far into the wind. It carries ${x.dCarry ? `${x.carry}, not ${was}` : `its usual ${x.carry}`}.`;
    const lead = w.dir === 'into' ? `Into ${w.mph} mph` : `With ${w.mph} mph behind${mine ? ' you' : ''}`;
    if (!x.dCarry && !x.dRoll) return `${lead}, ${whose} ${name(c)} goes about as far as ever.`;
    const roll = x.roll === null ? '' : x.dRoll ? `, and rolls ${x.roll}, not ${x.roll - x.dRoll}` : `, and rolls the same ${x.roll}`;
    const d = x.dTotal === null ? x.dCarry : x.dTotal, out = x.dCarry ? `carries ${x.carry}, not ${was}` : `still carries ${x.carry}`;
    const swap = wySwap(p, c, was);
    return `${lead}, ${whose} ${name(c)} ${out}${roll}: <strong>${plural(Math.abs(d), 'yd')} ${d < 0 ? 'shorter' : 'longer'}</strong>${x.dTotal === null ? '' : ' in all'}.${swap ? ` To carry the usual ${was}, it’s now ${mine ? 'your' : 'the'} ${name(swap)}.` : ''}`;
  }
  // The club whose carry in this wind is nearest a yardage, when it isn't the usual club for it.
  function wySwap(p, c, yds) {
    let best = c;
    const off = (k) => Math.abs(p.now[k].carry - yds);
    Object.keys(p.now).forEach((k) => { if (off(k) < off(best)) best = k; });
    return best !== c && off(best) <= 8 ? best : null;
  }

  // ----- Copies: the rounds in a saved copy of the data file, and back in from one -----
  // The data file's rounds with this phone's written in: every finished round here (the file's
  // copy where it was changed later) and the deletes not sent yet, so a copy has them all.
  function bkExport(out) {
    if (!BK) return out;
    const s = bkState();
    return BK.applyRounds(out, s.rounds.filter((r) => r.done && bkPlayed(r) > 0), bkOutbox(s).dels) || out;
  }
  // The rounds in a file being imported (a saved copy: "stat_book_rounds", or "rounds" in a copy
  // saved before), merged by id: a round this phone hasn't got is added, finished, and one it has
  // is replaced when the copy's was changed later. They go up to the data file like any change.
  // null when the file has none.
  function bkImport(d) {
    const list = BK && d && !Array.isArray(d) ? (Array.isArray(d.stat_book_rounds) ? d.stat_book_rounds : Array.isArray(d.rounds) ? d.rounds : null) : null;
    const ok = (list || []).filter((r) => BK.okRound(r) && r.cards.some((c) => BK.holeParts(c).done));
    if (!ok.length) return null;
    const have = new Map(bkState().rounds.map((r) => [r.id, r])), fresh = ok.filter((r) => !have.has(r.id)).length;
    return {
      words: `${plural(ok.length, 'round')} (${fresh} new)`,
      apply() {
        const st = bkState();
        ok.forEach((f) => {
          const mine = st.rounds.find((r) => r.id === f.id);
          if (mine && (String(f.updated || '') <= String(mine.updated || '') || (st.cur === f.id && !mine.done))) return;
          const r = Object.assign(BK.cleanRound(f), { done: true, idx: 0 });
          st.rounds = st.rounds.filter((x) => x.id !== f.id).concat([r]);
          st.pending[r.id] = 1;
          st.gone = st.gone.filter((id) => id !== r.id);
          delete st.goneAt[r.id];
        });
        bkStore(st);
      }
    };
  }

  // ----- The handicap: the tees' rating and slope, and an index from his rounds (BK.handicap) -----
  function bkIdx(v) { return v < 0 ? '+' + (-v).toFixed(1) : v.toFixed(1); }
  function bkMonDay(iso) { const p = dateParts(iso); return p ? `${p.mon} ${p.day}` : iso; }
  // A course on the list: one on the game's map, or one with only its scorecard (COURSES.card).
  function bkCourse(id) { return id && COURSES ? COURSES.card(id) : null; }
  // A listed course's tees with their rating and slope (the USGA's men's numbers, in
  // js/courses.js), or null when they have none.
  function bkTeeRate(courseId, tee) {
    const c = bkCourse(courseId), t = c ? c.tees.find((x) => x.id === tee) : null;
    return t && BK.okRating(t.rating) && BK.okSlope(t.slope) ? t : null;
  }
  // Those tees' numbers when a rating and slope are the same (with each nine's own): BK.teeRate.
  function bkCardRate(courseId, tee, rating, slope) { return BK.teeRate(bkTeeRate(courseId, tee), rating, slope); }
  // The tees picked in the setup, or when the course hasn't those, its White ones, or its second
  // longest.
  function bkTeeOf(course, tee) { return ([tee, 'white'].map((x) => course.tees.find((t) => t.id === x)).find(Boolean) || course.tees[1] || course.tees[0]).id; }
  // The rating and slope to start a round with: his last round on the same course and tees (a
  // course typed in: the same name), else the scorecard's in js/courses.js when it has them.
  function bkRateFrom(s, courseId, tee, name) {
    const nm = String(name || '').trim().toLowerCase();
    const same = s.rounds.filter((r) => BK.okRating(r.rating) && BK.okSlope(r.slope) && (courseId ? r.course === courseId && r.tee === tee : !r.course && !!nm && String(r.name || '').trim().toLowerCase() === nm))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1))[0];
    if (same) return { rating: same.rating, slope: same.slope };
    const t = bkTeeRate(courseId, tee);
    return t ? { rating: t.rating, slope: t.slope } : { rating: null, slope: null };
  }
  // The same with each nine's own numbers when they're the course list's, for a card nobody types them
  // on: { rating, slope, nines }.
  function bkRates(s, course, tee, name) {
    const v = bkRateFrom(s, course ? course.id : null, tee, name), card = course && v.rating !== null ? bkCardRate(course.id, tee, v.rating, v.slope) : null;
    return Object.assign(v, { nines: card ? card.nines : null });
  }
  // A rating and slope as typed: { rating, slope } (both null when both are blank), or null when
  // they don't make sense (one without the other, or out of range).
  function bkRateRead(rv, sv) {
    const a = String(rv == null ? '' : rv).trim(), b = String(sv == null ? '' : sv).trim();
    if (!a && !b) return { rating: null, slope: null };
    const rating = Math.round(parseFloat(a) * 10) / 10, slope = parseInt(b, 10);
    return /^\d+(\.\d+)?$/.test(a) && /^\d+$/.test(b) && BK.okRating(rating) && BK.okSlope(slope) ? { rating, slope } : null;
  }
  // The strokes a course handicap gives, in words: “a stroke on the 12 hardest holes”.
  function bkStrokesText(ch, n) {
    if (ch <= 0) return ch === 0 ? 'no strokes' : `you give ${plural(-ch, 'stroke')} back`;
    const all = Math.floor(ch / n), rest = ch - all * n, w = (k) => (k === 1 ? 'a stroke' : k === 2 ? 'two strokes' : k === 3 ? 'three strokes' : k + ' strokes');
    const hardest = rest === 1 ? 'the hardest hole' : `the ${rest} hardest holes`;
    if (!all) return `${w(1)} on ${hardest}`;
    const k = all + 1, num = k === 2 ? 'two' : k === 3 ? 'three' : String(k);
    return `${w(all)} on every hole${rest ? ` and ${num} on ${hardest}` : ''}`;
  }
  // The setup's rating and slope: what he's typed, else his last round's on these tees.
  function bkRateVals(s, set, course, tee) {
    if (set.rated) return { rating: String(set.rating || ''), slope: String(set.slope || '') };
    const pre = bkRateFrom(s, course ? course.id : null, tee, set.name);
    return { rating: pre.rating == null ? '' : String(pre.rating), slope: pre.slope == null ? '' : String(pre.slope) };
  }
  // Under the rating and slope: where they're from (the USGA's, when they're the course list's),
  // or where to find them; and, with an index, his course handicap there (over a nine, from the
  // nine's own rating and slope when the course list has them).
  function bkChText(s, set, course, rv, sv) {
    const v = bkRateRead(rv, sv), H = BK.handicap(bkDone(s));
    const nine = set.holes === 'front' || set.holes === 'back', want = (n) => (set.holes === 'front' ? n <= 9 : set.holes === 'back' ? n >= 10 : true);
    const tee = course ? bkTeeOf(course, set.tee) : null, card = course && v && v.rating !== null ? bkCardRate(course.id, tee, v.rating, v.slope) : null;
    const own = nine && card && card.nines ? card.nines[set.holes] || null : null;
    const from = card ? `The USGA’s numbers for the men’s ${course.tees.find((t) => t.id === tee).name} tees${own ? ` (the ${set.holes} nine’s own: ${own.rating} and ${own.slope})` : ''}.` : '';
    const base = from || 'Optional. The 18 holes’ numbers for your tees, on the scorecard (or at ncrdb.usga.org). They can go in after the round too.';
    if (!v || v.rating === null || H.index === null) return base;
    const before = course ? null : bkTyped(s).find((x) => x.name.trim().toLowerCase() === String(set.name || '').trim().toLowerCase());
    const pars = course ? course.holes.filter((h) => want(h.n)).map((h) => h.par) : before ? before.cards.filter((c) => want(c.n)).map((c) => c.par) : [];
    if (pars.length !== (nine ? 9 : 18)) return base;
    const ch = BK.courseHandicap(H.index, own ? own.slope : v.slope, own ? own.rating : nine ? v.rating / 2 : v.rating, pars.reduce((a, b) => a + b, 0), nine ? 9 : 18);
    return `${from ? from + ' ' : ''}With your index of ${bkIdx(H.index)}, your course handicap from these tees is ${ch}${nine ? ' for 9 holes' : ''}: ${bkStrokesText(ch, nine ? 9 : 18)}.`;
  }
  function bkRateFieldsHtml(s, set, course, tee) {
    const v = bkRateVals(s, set, course, tee);
    return `<div class="field bk-rate"><span class="label" id="bkRateL">For your handicap</span>
        <div class="grid2" role="group" aria-labelledby="bkRateL">
          <div class="field"><label for="bkRating">Course rating</label><input id="bkRating" type="number" inputmode="decimal" step="0.1" min="40" max="85" data-input="bk-rate" value="${esc(v.rating)}" placeholder="e.g. 71.5" aria-describedby="bkRateH"></div>
          <div class="field"><label for="bkSlope">Slope</label><input id="bkSlope" type="number" inputmode="numeric" step="1" min="55" max="155" data-input="bk-rate" value="${esc(v.slope)}" placeholder="e.g. 125" aria-describedby="bkRateH"></div>
        </div>
        <p class="hint" id="bkRateH">${esc(bkChText(s, set, course, v.rating, v.slope))}</p></div>`;
  }
  // The rating and slope on a round's card, as two fields and Save (fill: numbers to start with
  // when it has none, the course list's for its tees).
  function bkRateFormHtml(r, cancel, fill) {
    const has = BK.okRating(r.rating) && BK.okSlope(r.slope), f = !has && fill ? fill : null;
    return `<div class="bk-rate-f">
        <div class="grid2">
          <div class="field"><label for="bkRateR">Course rating</label><input id="bkRateR" type="number" inputmode="decimal" step="0.1" min="40" max="85" value="${has ? r.rating : f ? f.rating : ''}" placeholder="e.g. 71.5"></div>
          <div class="field"><label for="bkRateS">Slope</label><input id="bkRateS" type="number" inputmode="numeric" step="1" min="55" max="155" value="${has ? r.slope : f ? f.slope : ''}" placeholder="e.g. 125"></div>
        </div>
        <div class="row-actions"><button class="btn small primary" data-action="bk-rate-save" data-id="${esc(r.id)}">${icon('check')}<span>Save</span></button>${cancel ? '<button class="btn small ghost" data-action="bk-rate-cancel">Cancel</button>' : ''}</div>
      </div>`;
  }
  // A round's part in the handicap, on its card: its differential (or why it doesn't count yet),
  // the holes the caps cut, the pair of a 9-hole score, and the rating and slope (or a form).
  function bkHcpRoundHtml(r) {
    const why = BK.hcpWhy(r);
    if (why === 'holes') return r.cards.length >= 9 ? '<p class="hint bk-hcp-r">A round counts toward your handicap once all 18 holes, or a whole nine, are marked.</p>' : '';
    const s = bkState(), title = '<h4 class="bk-hcp-t">For your handicap</h4>';
    if (why === 'rating') {
      const fill = r.course ? bkTeeRate(r.course, r.tee) : null;
      return `<section class="bk-hcp-r" aria-label="For your handicap">${title}
        <p>Add the course rating and slope for your tees (the 18 holes’ numbers, on the scorecard) and this round counts toward your handicap index.${fill ? ` The USGA’s numbers for the men’s ${esc(fill.name)} tees are filled in: tap Save.` : ''}</p>
        ${bkRateFormHtml(r, false, fill)}</section>`;
    }
    const H = BK.handicap(bkDone(s)), sc = H.scores.find((x) => x.ids.indexOf(r.id) >= 0), part = sc ? sc.parts.find((p) => p.id === r.id) : null;
    const hh = BK.hcpHoles(r), own = hh && hh.holes === 9 ? BK.nineRate(r, hh.nine) : null;
    const rateLine = ui.book.rate === r.id ? bkRateFormHtml(r, true)
      : `<p class="bk-hcp-rate">Course rating ${r.rating} · slope ${r.slope}${own ? ` (the ${hh.nine} nine’s own: ${own.rating} · ${own.slope})` : ''} <button type="button" class="link-btn" data-action="bk-rate-edit" data-id="${esc(r.id)}">Change</button></p>`;
    let body;
    if (!r.done && r.id === s.cur) body = '<p>It counts toward your handicap index when the round is finished.</p>';
    else if (!sc) body = `<p>A 9-hole score: it pairs with your next 9-hole round to make an 18-hole score for your handicap index.</p>`;
    else {
      const other = sc.parts.find((p) => p.id !== r.id), otherR = other ? bkRound(s, other.id) : null;
      const caps = sc.capped.filter((q) => q.id === r.id), rule = sc.before === null ? 'par + 5, the most a hole counts until you have an index' : 'a net double bogey, the most a hole counts (par + 2, and your strokes there)';
      const capText = caps.length ? `${caps.length === 1 ? `Hole ${caps[0].n} counts as ${caps[0].max}` : `Holes ${bkAnd(caps.map((q) => String(q.n)))} count as ${bkAnd(caps.map((q) => String(q.max)))}`} for the handicap: ${rule}.` : '';
      body = `<p class="bk-hcp-line"><span>Score differential</span><strong>${sc.diff.toFixed(1)}</strong></p>
        <p class="hint">(113 ÷ slope ${sc.slope}) × (${other ? 'the two nines’ adjusted score' : 'adjusted score'} ${sc.adjusted} − course rating ${Math.round(sc.rating * 10) / 10})${sc.esr ? `, less ${sc.esr} for ${sc.exceptional ? 'this exceptional score' : 'an exceptional score since'}` : ''}. ${capText}</p>
        ${other ? `<p class="hint">A 9-hole score, paired with your ${esc(bkMonDay(other.date))} ${other.nine === 'back' ? 'back' : 'front'} nine${otherR && otherR.name !== r.name ? ` at ${esc(otherR.name)}` : ''} to make an 18-hole score.</p>` : ''}
        ${part && C.isNum(part.ch) ? `<p class="hint">Your course handicap was ${part.ch} (index ${bkIdx(sc.before)}), so that’s a net ${part.gross - part.ch}.</p>` : ''}`;
    }
    return `<section class="bk-hcp-r" aria-label="For your handicap">${title}${body}${rateLine}</section>`;
  }
  // The index on the tab's page, from his finished rounds: the number (or how many holes to go),
  // the rounds still without a rating, and his scores, newest first, the ones it's from marked.
  function bkHcpHtml(done) {
    const H = BK.handicap(done), noRate = done.filter((r) => BK.hcpWhy(r) === 'rating').length, last = H.scores[H.scores.length - 1], used = new Set(H.used);
    let top;
    if (H.index !== null) {
      const d = last.before === null ? null : Math.round((H.index - last.before) * 10) / 10;
      top = `<div class="bk-hcp-top"><span class="bk-hcp-v">${bkIdx(H.index)}</span>
        <span class="bk-hcp-s">${H.n === 1 ? 'Your best score' : `The average of your best ${H.n} scores`} ${H.of < BK.HCP.last ? `of ${H.of}` : `of your last ${H.of}`}${H.adj ? `, less ${(-H.adj).toFixed(1)}` : ''}${H.cap ? ` is ${bkIdx(H.cap.raw)}, held to ${bkIdx(H.index)} by the ${H.cap.kind} cap: ${H.cap.kind === 'hard' ? 'an index can’t climb more than 5 above' : 'it climbs half as fast past 3 above'} your lowest of the year before, ${bkIdx(H.cap.low)}` : ''}.${d === null ? '' : ` ${d < 0 ? `Down ${(-d).toFixed(1)}` : d > 0 ? `Up ${d.toFixed(1)}` : 'The same'} after your ${esc(bkMonDay(last.date))} round.`}</span></div>`;
    } else {
      top = `<p class="bk-lead">${H.holes ? `${H.need} more holes and you’ll have one: an index takes 54 (three rounds of 18, or nines in pairs).` : 'An index takes 54 holes (three rounds of 18, or nines in pairs), each with the course rating and slope for your tees, from the scorecard.'}</p>`;
    }
    const rows = H.scores.slice(-BK.HCP.last).reverse().map((x) => {
      const rs = x.parts.map((p) => done.find((r) => r.id === p.id)).filter(Boolean), names = [...new Set(rs.map((r) => r.name))];
      const what = x.parts.length > 1 ? `${names.join(' and ')}, 9 + 9 holes` : names[0] || 'A round';
      return `<li><button type="button" class="bk-hcp-row${used.has(x) ? ' used' : ''}" data-action="bk-open" data-id="${esc(x.parts[x.parts.length - 1].id)}">
          <span class="bk-hcp-d">${(x.diff - x.esr).toFixed(1)}</span>
          <span class="bk-hcp-w"><span class="bk-hcp-n">${esc(what)}</span><span class="bk-hcp-m">${esc(bkMonDay(x.date))} · shot ${x.gross}${x.adjusted < x.gross ? `, ${x.adjusted} for the handicap` : ''}${x.esr ? ` · less ${x.esr} for an exceptional score` : ''}</span></span>
          ${used.has(x) ? `<span class="bk-hcp-u">${icon('check')}<span>Counts</span></span>` : ''}</button></li>`;
    }).join('');
    return `<div class="card bk-hcp">
        <p class="bk-tag">Unofficial</p>
        ${top}
        ${H.waiting ? `<p class="hint">Your ${esc(bkMonDay(H.waiting.date))} 9-hole score is waiting for another nine to pair with.</p>` : ''}
        ${noRate ? `<p class="note">${noRate === 1 ? 'One of your rounds has' : `${noRate} of your rounds have`} no course rating and slope yet, so ${noRate === 1 ? 'it doesn’t' : 'they don’t'} count: open ${noRate === 1 ? 'it' : 'one'} below to add them (they’re on the scorecard).</p>` : ''}
        ${rows ? `<h4 class="bk-hcp-h">Your scores <span>(differentials, newest first)</span></h4><ul class="bk-hcp-list">${rows}</ul>` : ''}
        <p class="hint">Worked out the World Handicap System’s way: each score’s differential is (113 ÷ slope) × (adjusted score − course rating), each hole counted at most a net double bogey (par + 5 until there’s an index). The index is the average of the lowest differentials of the last 20 scores (from 3 scores, fewer of them). Unofficial: only the rounds here count, the day’s playing conditions aren’t in it, and a 9-hole score pairs with your next one (since 2024 the official system fills in the other nine with an expected score the USGA doesn’t publish).</p>
      </div>`;
  }

  // ----- Starting a round -----
  // The setup's choices: the last round's course, tees and holes, then any picked just now. A
  // course picked just now starts with the tees he last played there.
  function bkSet(s) {
    const last = s.last || {}, now = ui.book.set || {}, out = { course: COURSES && COURSES.list.length ? COURSES.list[0].id : '', tee: 'white', holes: 'all', name: '', date: todayISO() };
    ['course', 'tee', 'holes', 'name'].forEach((k) => { if (typeof last[k] === 'string') out[k] = last[k]; });
    Object.assign(out, now);
    if (now.course && !now.tee) out.tee = bkLastTee(s, out.course) || out.tee;
    return out;
  }
  // The tees he last played on a course, or null.
  function bkLastTee(s, courseId) {
    const there = s.rounds.filter((r) => r.course === courseId && r.tee).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1))[0];
    return there ? there.tee : null;
  }
  // Who's playing: the players picked in the setup, in the players' order, the page's player always
  // one of them. With two or more, this phone keeps all their cards.
  function bkWho(set) { return players.filter((p) => p.id === playerId || (Array.isArray(set.who) && set.who.indexOf(p.id) >= 0)).map((p) => p.id); }
  // A player's tees in the setup: picked just now, or the ones he last played there (else the
  // course's White, or its second longest: bkTeeOf).
  function bkTeeFor(id, set, course) {
    const t = set.tees && set.tees[id];
    return bkTeeOf(course, t || (id === playerId ? set.tee : bkLastTee(bkState(id), course.id)));
  }
  // Each player's tees, a line each (in the setup, and in a round's Who's playing).
  function bkTeesHtml(course, ids, teeOf) {
    return `<div class="bk-tees" role="group" aria-labelledby="bkTeeL">${ids.map((id) => {
      const tee = teeOf(id);
      return `<label class="bk-tee"><span>${esc(tgName(id))}</span><select data-change="bk-ptee" data-id="${esc(id)}">${course.tees.map((t) => `<option value="${esc(t.id)}"${t.id === tee ? ' selected' : ''}>${esc(t.name)} · ${t.yds.toLocaleString('en-US')} yds</option>`).join('')}</select></label>`;
    }).join('')}</div>`;
  }
  // The rounds a new one ends: the ones these players are playing on this phone, each with
  // everyone's cards in it.
  function bkEnds(ids) {
    const live = bkPlaying(), groups = live.filter((x) => ids.indexOf(x.id) >= 0 && x.r.group).map((x) => x.r.group);
    return live.filter((x) => ids.indexOf(x.id) >= 0 || groups.indexOf(x.r.group) >= 0);
  }
  // Ends a player's round in his rounds s: kept as finished, or taken away with no hole marked.
  function bkEnd(s, r) {
    if (bkPlayed(r)) { r.done = true; delete r.reopened; } else { s.rounds = s.rounds.filter((x) => x !== r); delete s.pending[r.id]; }
    bkOff(s, r);
  }
  // Round r comes off the hole pages; the one set aside for it (s.back) is back on them.
  function bkOff(s, r) {
    if (s.back === r.id) delete s.back;
    if (s.cur === r.id) { s.cur = s.back || null; delete s.back; }
  }
  // A round deleted from a player's rounds here, and from his data file at the next save.
  function bkDrop(id, s, r) {
    const file = id === playerId ? bundle : (tgData(id) || {}).file, inFile = file && Array.isArray(file.stat_book_rounds) && file.stat_book_rounds.some((x) => x && x.id === r.id);
    s.rounds = s.rounds.filter((x) => x !== r);
    if (inFile || !s.pending[r.id]) { if (s.gone.indexOf(r.id) < 0) s.gone.push(r.id); s.goneAt[r.id] = new Date().toISOString(); }
    delete s.pending[r.id];
    bkOff(s, r);
  }
  // Courses he's typed in (not on the list), each with his latest round there, newest first.
  function bkTyped(s) {
    const seen = {}, out = [];
    s.rounds.filter((r) => !r.course && r.name && bkPlayed(r) > 0).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1))
      .forEach((r) => { const k = r.name.trim().toLowerCase(); if (!seen[k]) { seen[k] = 1; out.push(r); } });
    return out;
  }
  function bkSetupHtml(s) {
    const set = bkSet(s), list = COURSES ? COURSES.list.concat(COURSES.cards) : [], course = bkCourse(set.course), tee = course ? bkTeeOf(course, set.tee) : null;
    const ids = bkWho(set), many = ids.length > 1, ends = bkEnds(ids), at = [...new Set(ends.map((x) => x.r.name))];
    return `<button class="back" data-action="bk-cancel">${icon('chevron')}Rounds</button>
      <h2 style="margin-top:6px">Start a round</h2>
      ${ends.length ? `<p class="note">Starting a new round ends the one at ${esc(andList(at))}${ends.length > 1 || ends[0].id !== playerId ? ` for ${esc(andList(ends.map((x) => x.name)))}` : ''} (holes played so far are kept).</p>` : ''}
      <div class="card bk-setup">
        ${players.length > 1 ? `<div class="field"><span class="label" id="bkWhoL">Who’s playing</span><div class="chips bk-who" role="group" aria-labelledby="bkWhoL">${players.map((p) => bkPick('bk-pick', p.id, esc(p.name), ids.indexOf(p.id) >= 0)).join('')}</div>
          <p class="hint">${many ? 'This phone keeps a card for each of you, and each card goes in that player’s own stat book.' : 'Tap anyone else whose card you’re keeping.'}</p></div>` : ''}
        <div class="field"><span class="label" id="bkCourseL">Course</span><div class="chips" role="group" aria-labelledby="bkCourseL">
          ${list.map((c) => bkChip('course', c.id, esc(c.name), set.course)).join('')}${bkChip('course', '', 'Another course', course ? 'x' : '')}</div></div>
        ${course ? `<div class="field"><span class="label" id="bkTeeL">Tees</span>${many ? bkTeesHtml(course, ids, (id) => bkTeeFor(id, set, course)) : `<div class="chips" role="group" aria-labelledby="bkTeeL">${course.tees.map((x) => bkChip('tee', x.id, `${esc(x.name)} · ${x.yds.toLocaleString('en-US')} yds`, tee)).join('')}</div>`}
          <p class="hint">${course.by ? `${esc(course.place)}, par ${COURSES.par(course)}. Pars and yardages from <a href="${esc(course.sources[0].url)}" target="_blank" rel="noopener">${esc(course.by)}’s scorecard</a>: if the card you’re handed says something else, change it on the hole’s page.` : 'Pars and yardages from the course’s scorecard.'}</p></div>`
        : `${bkTyped(s).length ? `<div class="field"><span class="label" id="bkMineL">Courses you’ve played</span><div class="chips" role="group" aria-labelledby="bkMineL">${bkTyped(s).slice(0, 6).map((r) => `<button type="button" class="chip" data-action="bk-set" data-k="name" data-v="${esc(r.name)}" aria-pressed="${r.name.trim().toLowerCase() === String(set.name || '').trim().toLowerCase()}">${esc(r.name)}</button>`).join('')}</div></div>` : ''}
          <div class="field"><label for="bkName">Course name</label><input id="bkName" type="text" autocomplete="off" data-input="bk-name" value="${esc(set.name || '')}" placeholder="Where you’re playing"></div>
          <p class="hint">${bkTyped(s).length ? 'A course you’ve played before keeps its pars and yardages from your last round there. A new one starts' : 'Every hole starts'} as a par 4: set each one’s par, and its yardage and handicap (Hcp) if you like, on its page.</p>`}
        <div class="field"><span class="label" id="bkHolesL">Holes</span><div class="chips" role="group" aria-labelledby="bkHolesL">${[['all', 'All 18'], ['front', 'Front 9'], ['back', 'Back 9']].map(([v, l]) => bkChip('holes', v, l, set.holes)).join('')}</div></div>
        ${many ? '<p class="hint bk-hcp-many">For the handicaps, each card starts with the course rating and slope of its tees where the site has them. Otherwise add them on the card after the round.</p>' : bkRateFieldsHtml(s, set, course, tee)}
        <div class="field"><label for="bkDate">Date</label><input id="bkDate" type="date" data-change="bk-date" value="${esc(set.date)}" max="${todayISO()}"></div>
        <div class="row-actions"><button class="btn block primary" data-action="bk-start">${icon('flag')}<span>Start at hole ${set.holes === 'back' ? 10 : 1}</span></button></div>
      </div>`;
  }
  function bkStart() {
    const s0 = bkState(), set = bkSet(s0), course = bkCourse(set.course), ids = bkWho(set), many = ids.length > 1;
    const want = (n) => (set.holes === 'front' ? n <= 9 : set.holes === 'back' ? n >= 10 : true);
    // everyone playing starts from the same pars: what any of them last changed on the course
    const past = [].concat(...ids.map((id) => bkState(id).rounds));
    let name, typed = null;
    if (course) name = course.name;
    else {
      name = String(set.name || '').trim();
      if (!name) { toast('Type the course’s name'); const i = $('#bkName'); if (i) i.focus(); return; }
      const before = bkTyped({ rounds: past }).find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
      if (before) name = before.name;
      typed = Array.from({ length: 18 }, (x, i) => i + 1).filter(want).map((n) => {
        const c = before && before.cards.find((q) => q.n === n);
        return { n, par: c && C.isNum(c.par) ? c.par : 4, yds: c && C.isNum(c.yds) ? c.yds : null, hcp: c && BK.okHcp(c.hcp) ? c.hcp : null };
      });
    }
    // the rating and slope as the setup shows them (his last round's on these tees, or typed in)
    const rate = many ? null : bkRateRead(($('#bkRating') || {}).value, ($('#bkSlope') || {}).value);
    if (!many && !rate) { toast('Check the course rating (40 to 85) and the slope (55 to 155), or leave both blank'); const i = $('#bkRating'); if (i) i.focus(); return; }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(set.date || '') ? set.date : todayISO();
    bkEnds(ids).forEach((x) => { bkEnd(x.s, x.r); bkStore(x.s, x.id); });
    const group = many ? BK.newGroup(date) : null;
    ids.forEach((id) => {
      const s = bkState(id), tee = course ? bkTeeFor(id, set, course) : null;
      // each nine's own numbers too, when the rating and slope are the course list's for these tees
      const card = rate && course && rate.rating !== null ? bkCardRate(course.id, tee, rate.rating, rate.slope) : null;
      bkDeal(id, s, { course, name, tee, date, group, holes: course ? BK.courseHoles(course, tee, past, want) : typed, rate: rate ? Object.assign({ nines: card ? card.nines : null }, rate) : bkRates(s, course, tee, name) });
      s.last = { course: course ? course.id : '', tee: tee || set.tee, holes: set.holes, name: course ? '' : name };
      bkStore(s, id);
    });
    Object.assign(ui.book, { setup: false, set: null, home: false, fix: false, as: null, who: false });
    renderRounds();
    bkScroll();
  }
  // A new card for a player, the one he's playing now (o: the course, or null for one typed in, and
  // its name, his tees, the date, the group it's in, the holes and the rate: rating, slope, nines).
  function bkDeal(id, s, o) {
    const t = o.course ? o.course.tees.find((x) => x.id === o.tee) : null;
    const r = BK.newRound({ course: o.course ? o.course.id : null, name: o.name, tee: t ? t.id : null, teeName: t ? t.name : '', date: o.date, group: o.group, holes: o.holes,
      rating: o.rate.rating, slope: o.rate.slope, nines: o.rate.nines, seq: s.rounds.filter((x) => x.date === o.date).length + 1 });
    while (s.rounds.some((x) => x.id === r.id)) r.id += 'b';
    // a finished round of his that's open to change a hole is finished again
    [bkCur(s), bkGoing(s)].forEach((x) => { if (x) bkEnd(s, x); });
    bkMark(s, r);
    s.rounds.push(r);
    s.cur = r.id;
    return r;
  }

  // ----- Who's playing, once the round's going: a card added, stopped, or moved to other tees -----
  function bkWhoHtml(r, team) {
    const course = bkCourse(r.course), ids = team.map((x) => x.id);
    return `<div class="card bk-whos"><div class="field"><span class="label" id="bkWhoL">Who’s playing</span><div class="chips bk-who" role="group" aria-labelledby="bkWhoL">${players.map((p) => bkPick('bk-join', p.id, esc(p.name), ids.indexOf(p.id) >= 0)).join('')}</div>
        <p class="hint">Tap a name to keep that player’s card on this phone too, or to stop keeping it. Each card goes in its player’s own stat book.</p></div>
      ${course ? `<div class="field"><span class="label" id="bkTeeL">Tees</span>${bkTeesHtml(course, ids, (id) => team.find((x) => x.id === id).r.tee)}</div>` : ''}</div>`;
  }
  function bkTouched(c) { return [c.score, c.putts].some(C.isNum) || !!(c.tee || c.sec || c.app || c.chips || c.sand || c.pen || c.extra || c.note); }
  function bkJoin(id) {
    const team = bkTeam(), x = team.find((q) => q.id === id), cur = team.length ? team.find((q) => q.id === playerId) : null;
    if (!cur) return;
    if (x) {
      if (team.length < 2) { toast('To stop, tap “End the round here”'); return; }
      const n = bkPlayed(x.r), who = x.name;
      if (x.r.cards.some(bkTouched) && !window.confirm(n ? `Stop keeping ${who}’s card? The ${plural(n, 'hole')} marked ${n === 1 ? 'is' : 'are'} kept in ${who}’s stat book.` : `Stop keeping ${who}’s card? No hole on it is finished, so it’s deleted.`)) return;
      bkEnd(x.s, x.r);
      bkStore(x.s, id);
      if (id === playerId) ui.book.who = false;
      toast(`${who}’s card is ${n ? 'in ' + (id === playerId ? 'your' : who + '’s') + ' stat book' : 'off this phone'}`);
    } else {
      const s = bkState(id), going = bkEnds([id]), course = bkCourse(cur.r.course);
      if (going.length && !window.confirm(`${tgName(id)} has a round going at ${going[0].r.name} on this phone. End it, and start a card here? The holes marked are kept.`)) return;
      going.forEach((q) => { const st = q.id === id ? s : q.s; bkEnd(st, bkRound(st, q.r.id)); bkStore(st, q.id); });
      if (!cur.r.group) { cur.r.group = BK.newGroup(cur.r.date); bkMark(cur.s, cur.r); bkStore(cur.s); }
      // a card he stopped earlier in this round goes on; otherwise a new one, from this hole's
      const old = s.rounds.find((r) => r.group === cur.r.group), nums = cur.r.cards.map((c) => c.n);
      let r = old;
      if (old) { old.done = false; s.cur = old.id; bkMark(s, old); }
      else {
        const tee = course ? bkTeeFor(id, {}, course) : null;
        r = bkDeal(id, s, { course, name: cur.r.name, tee, date: cur.r.date, group: cur.r.group, rate: bkRates(s, course, tee, cur.r.name),
          holes: course ? BK.courseHoles(course, tee, [cur.r].concat(s.rounds), (n) => nums.indexOf(n) >= 0) : cur.r.cards.map((c) => ({ n: c.n, par: c.par, yds: c.yds, hcp: c.hcp })) });
      }
      r.idx = cur.r.idx;
      bkStore(s, id);
      bkFetchAll();
      toast(`${tgName(id)}’s card is on this phone too${r.teeName ? `, from the ${r.teeName} tees` : ''}`);
    }
    ui.book.as = null;
    renderRounds();
    const list = $('.bk-whos');
    if (list) list.scrollIntoView({ block: 'nearest' });
  }
  // His card moved to other tees: their yardages, and their rating and slope.
  function bkRetee(id, tee) {
    const s = bkState(id), r = bkShown(id, s), course = r ? bkCourse(r.course) : null;
    if (!course || r.tee === tee) return;
    BK.setTees(r, course, tee);
    // the old tees' numbers first: his last round from the new tees would be this one
    delete r.rating; delete r.slope; delete r.nines;
    const v = bkRates(s, course, tee, r.name);
    if (v.rating !== null) { r.rating = v.rating; r.slope = v.slope; if (v.nines) r.nines = v.nines; }
    bkMark(s, r);
    bkStore(s, id);
    renderRounds();
  }
  function bkScroll() { const t = $('#view-rounds'); if (t) t.scrollIntoView({ block: 'start' }); }

  // ----- A hole's page -----
  // The pages of a round with everyone's cards here: everyone's, or one player's.
  function bkTabsHtml(team) {
    if (team.length < 2) return '';
    return `<div class="pv wy-who bk-tabs" style="--n:${team.length + 1}" role="group" aria-label="Whose card">${[{ id: '', name: 'All' }].concat(team).map((x) => `<button type="button" data-action="bk-as" data-v="${esc(x.id)}" aria-pressed="${(ui.book.as || '') === x.id}"${x.id ? '' : ' aria-label="Everyone’s card"'}>${esc(x.name)}</button>`).join('')}</div>`;
  }
  function bkNavHtml(r, i) {
    const prev = r.cards[i - 1], next = r.cards[i + 1];
    return `<div class="bk-nav">
          ${prev ? `<button class="btn ghost" data-action="bk-go" data-i="${i - 1}">${icon('chevron', 'flip')}<span>Hole ${prev.n}</span></button>` : '<span></span>'}
          ${next ? `<button class="btn primary" data-action="bk-go" data-i="${i + 1}"><span>Hole ${next.n}</span>${icon('chevron')}</button>` : `<button class="btn primary" data-action="bk-finish">${icon('check')}<span>Finish the round</span></button>`}
        </div>`;
  }
  // Under the hole: who's playing (to add or stop a card, or change the tees), and ending the round.
  function bkEndHtml(r, team) {
    if (r.reopened) return `<div class="row-actions bk-end"><button class="btn small primary" data-action="bk-quit">${icon('check')}<span>Done changing holes</span></button></div>`;
    return `<div class="row-actions bk-end">${players.length > 1 ? `<button class="btn small ghost" data-action="bk-who" aria-expanded="${!!ui.book.who}">${team.length > 1 ? 'Who’s playing' : 'Add a player'}</button>` : ''}<button class="btn small ghost" data-action="bk-quit">End the round here</button></div>
      ${ui.book.who ? bkWhoHtml(r, team) : ''}`;
  }
  // team: who's playing (bkTeam; empty while a finished round is being changed).
  function bkHoleHtml(r, team) {
    const i = bkClamp(r.idx | 0, 0, r.cards.length - 1), c = r.cards[i], course = r.course && COURSES ? COURSES.get(r.course) : null, def = course ? course.holes[c.n - 1] : null;
    const doneCards = r.cards.filter((x) => BK.holeParts(x).done), day = dateParts(r.date);
    return `<div class="bk-top"><button class="back" data-action="bk-home">${icon('chevron')}Rounds</button>
        <button class="back bk-yards" data-action="wy-open">${icon('wind')}Yardages</button></div>
      ${bkAskHtml(r, team)}
      ${r.reopened ? `<div class="bk-banner" role="status"><span>Changing your ${day ? `${day.mon} ${day.day} ` : ''}round</span><button class="btn small primary" data-action="bk-done">${icon('check')}<span>Done</span></button></div>` : ''}
      <div class="bk-rh">
        <div class="bk-rh-txt"><p class="bk-rh-k">${esc(r.name)}${r.teeName ? ` · ${esc(r.teeName)} tees` : ''}</p>
          <p class="bk-rh-t">${doneCards.length ? bkThru(r) : `${plural(r.cards.length, 'hole')} to play`}</p></div>
        <button class="btn small ghost" data-action="bk-card">Scorecard</button>
      </div>
      ${bkTabsHtml(team)}
      <div class="bk-strip" role="group" aria-label="Holes">${r.cards.map((x, j) => {
        const p = BK.holeParts(x), d = p.done ? p.score - x.par : null;
        return `<button type="button" data-action="bk-hole" data-i="${j}" aria-current="${j === i}" aria-label="Hole ${x.n}${p.done ? `, ${p.score}` : ''}"><span class="bk-sn">${x.n}</span><span class="bk-ss${d === null ? '' : d < 0 ? ' under' : d > 0 ? ' over' : ''}">${p.done ? p.score : '·'}</span></button>`;
      }).join('')}</div>
      <article class="card bk-page" aria-label="Hole ${c.n}">
        <header class="bk-ph">
          <div class="bk-ph-n"><span class="bk-hk">Hole</span><span class="bk-hn">${c.n}</span></div>
          <div class="bk-ph-m" data-live="ph">
            <p class="bk-par">Par ${c.par}</p>${C.isNum(c.yds) || BK.okHcp(c.hcp) ? `<p class="bk-yd">${[C.isNum(c.yds) ? `<span>${c.yds} yds${r.teeName ? ` · ${esc(r.teeName)}` : ''}</span>` : '', BK.okHcp(c.hcp) ? `<span>Hcp ${c.hcp}</span>` : ''].filter(Boolean).join(' · ')}</p>` : ''}
          </div>
          ${course ? '<canvas class="bk-thumb" aria-hidden="true"></canvas>' : ''}
        </header>
        ${def && def.note ? `<p class="bk-hnote">${esc(def.note)}</p>` : ''}
        ${bkGpsHtml(r, c)}
        ${course ? '' : bkSetParHtml(c, bkCourse(r.course))}
        ${c.par >= 4 ? bkTeeHtml(r, c) : ''}
        ${c.par === 5 ? bkSecHtml(c) : ''}
        ${bkAppHtml(c, r)}
        <section class="bk-sec bk-two">
          <div><h4>Chips and pitches</h4>${bkStep('chips', c.chips || 0, 'Chips and pitches')}</div>
          <div><h4>Bunker shots</h4>${bkStep('sand', c.sand || 0, 'Bunker shots')}</div>
        </section>
        ${bkPuttsHtml(c)}
        ${bkScoreHtml(c)}
        ${bkNavHtml(r, i)}
        ${course ? GM_MAP_CREDIT : ''}
      </article>
      ${bkEndHtml(r, team)}`;
  }

  // ----- Everyone's page of a hole: a score and the putts for each player -----
  // Two taps each: the score he says, then his putts. A row of scores runs from two under par to
  // three over, and its last button is four over or more (each tap on it adds one); the putts' last
  // is four or more. His name opens his own page of the hole, for the drive, the approach and the
  // rest: the score stays what he said while they're marked (BK.setScore).
  function bkSaidHtml(x, i) {
    const c = x.r.cards[i], sc = BK.scoreOf(c), said = C.isNum(sc), lo = Math.max(1, c.par - 2), top = lo + 6, name = esc(x.name);
    const room = said ? sc - BK.leastScore(c) : -1, wait = said && !C.isNum(c.putts), any = bkPlayed(x.r) > 0;
    const cell = (n, on) => `<button type="button" data-action="bk-said" data-id="${esc(x.id)}" data-v="${n}" aria-pressed="${on}"${n === c.par ? ' class="par"' : ''} aria-label="${name}: ${n}, ${esc(bkScoreWord(n, c.par).toLowerCase())}">${n}</button>`;
    const big = said && sc >= top, many = C.isNum(c.putts) && c.putts >= 4;
    return `<section class="bk-said" aria-label="${name}">
        <div class="bk-said-h"><button type="button" class="bk-said-n" data-action="bk-as" data-v="${esc(x.id)}" aria-label="${name}’s own page of the hole">${name}${icon('chevron')}</button>
          <span class="bk-said-t${wait ? ' ask' : ''}" aria-live="polite">${wait ? 'How many putts?' : big ? `Tap ${sc} again for ${sc + 1}` : any ? bkThru(x.r) : ''}</span></div>
        <div class="bk-cells" role="group" aria-label="${name}’s score">${Array.from({ length: 6 }, (q, k) => cell(lo + k, sc === lo + k)).join('')}<button type="button" data-action="bk-said" data-id="${esc(x.id)}" data-v="more" aria-pressed="${big}" aria-label="${name}: ${big ? `${sc}, tap for one more` : `${top} or more`}">${big ? sc : top + '+'}</button></div>
        <div class="bk-cells putts${wait ? ' ask' : ''}" role="group" aria-label="${name}’s putts"><span class="bk-cells-l">Putts</span>${[0, 1, 2, 3].map((n) => `<button type="button" data-action="bk-sput" data-id="${esc(x.id)}" data-v="${n}" aria-pressed="${said && c.putts === n}" aria-label="${name}: ${plural(n, 'putt')}"${n <= room ? '' : ' disabled'}>${n}</button>`).join('')}<button type="button" data-action="bk-sput" data-id="${esc(x.id)}" data-v="more" aria-pressed="${many}" aria-label="${name}: ${many ? `${c.putts} putts, tap for one more` : '4 putts or more'}"${room >= 4 ? '' : ' disabled'}>${many ? c.putts : '4+'}</button></div>
      </section>`;
  }
  function bkAllHtml(team) {
    const r = team.find((x) => x.id === playerId).r, i = bkClamp(r.idx | 0, 0, r.cards.length - 1), c = r.cards[i], mapped = !!(r.course && COURSES && COURSES.get(r.course)), listed = bkCourse(r.course);
    const done = (x, j) => !!x.r.cards[j] && BK.holeParts(x.r.cards[j]).done;
    // the hole's yardage from each set of tees in play, and its handicap: “White 386 · Red 342 yds · Hcp 6”
    const tees = [...new Set(team.filter((x) => x.r.cards[i] && C.isNum(x.r.cards[i].yds)).map((x) => `${x.r.teeName ? esc(x.r.teeName) + ' ' : ''}${x.r.cards[i].yds}`))];
    const facts = tees.map((t, k) => (k === tees.length - 1 ? t + ' yds' : t)).concat(BK.okHcp(c.hcp) ? [`Hcp ${c.hcp}`] : []);
    const full = r.cards.filter((x, j) => team.every((q) => done(q, j))).length;
    return `<div class="bk-top"><button class="back" data-action="bk-home">${icon('chevron')}Rounds</button>
        <button class="back bk-yards" data-action="wy-open">${icon('wind')}Yardages</button></div>
      ${bkAskHtml(r, team)}
      <div class="bk-rh">
        <div class="bk-rh-txt"><p class="bk-rh-k">${esc(r.name)}</p>
          <p class="bk-rh-t">${full ? `${full} of ${plural(r.cards.length, 'hole')} marked` : 'Tap scores, then putts'}</p></div>
        <button class="btn small ghost" data-action="bk-card">Scorecard</button>
      </div>
      ${bkTabsHtml(team)}
      <div class="bk-strip" role="group" aria-label="Holes">${r.cards.map((x, j) => {
        const n = team.filter((q) => done(q, j)).length;
        return `<button type="button" data-action="bk-hole" data-i="${j}" aria-current="${j === i}" aria-label="Hole ${x.n}, ${n === team.length ? 'everyone marked' : n ? `${n} of ${team.length} marked` : 'nobody marked'}"><span class="bk-sn">${x.n}</span><span class="bk-ss${n === team.length ? ' under' : ''}">${n === team.length ? '✓' : n ? `${n}/${team.length}` : '·'}</span></button>`;
      }).join('')}</div>
      <article class="card bk-page bk-all" aria-label="Hole ${c.n}">
        <header class="bk-ph">
          <div class="bk-ph-n"><span class="bk-hk">Hole</span><span class="bk-hn">${c.n}</span></div>
          <div class="bk-ph-m" data-live="ph">
            <p class="bk-par">Par ${c.par}</p>${facts.length ? `<p class="bk-yd">${facts.map((t, k) => `<span>${t}${k < facts.length - 1 ? ' ·' : ''}</span>`).join(' ')}</p>` : ''}
          </div>
        </header>
        ${bkGpsHtml(r, c, true)}
        ${mapped ? '' : bkSetParHtml(c, listed, true)}
        ${team.map((x) => bkSaidHtml(x, i)).join('')}
        ${bkNavHtml(r, i)}
      </article>
      ${bkEndHtml(r, team)}`;
  }
  // The hole's par, yardage and handicap to set: there from the start on a course he typed in, and
  // behind a button on a listed one without a map, for a hole that's different on the card in his
  // hand (his next round there starts with it: BK.fixHole). all: on everyone's page, where a listed
  // course's yardages (each player's own tees') are left to their own pages.
  function bkSetParHtml(c, listed, all) {
    const fields = `<div class="bk-setpar"><div class="chips bk-pars" role="group" aria-label="Par">${[3, 4, 5].map((p) => bkPick('bk-par', p, 'Par ' + p, c.par === p)).join('')}</div>
          ${all && listed ? '' : `<label class="bk-hyds"><input type="number" inputmode="numeric" min="50" max="700" value="${C.isNum(c.yds) ? c.yds : ''}" placeholder="Yardage" data-input="bk-hyds" aria-label="The hole’s yardage"><span>yds</span></label>`}
          <label class="bk-hyds bk-hhcp"><span>Hcp</span><input type="number" inputmode="numeric" min="1" max="18" value="${BK.okHcp(c.hcp) ? c.hcp : ''}" placeholder="–" data-input="bk-hhcp" aria-label="The hole’s handicap on the scorecard (1 is the hardest)"></label></div>`;
    if (!listed) return fields;
    const open = !!ui.book.fix;
    return `<div class="bk-fix"><button type="button" class="btn small ghost" data-action="bk-fix" aria-expanded="${open}">${open ? `${icon('check')}<span>Done with the numbers</span>` : c.fix ? 'Your numbers for this hole' : 'Different on your card?'}</button>
          ${open ? `<p class="bk-hint">From ${esc(listed.by)}’s scorecard. Change what your card says differently: your next round here starts with it.${all ? ' The yardages are on each player’s own page.' : ''}</p>${fields}` : ''}</div>`;
  }
  // The listed hole a card's numbers come from, for the round's tees (none on a typed-in course).
  function bkListedHole(r, n) {
    const course = bkCourse(r.course), h = course ? course.holes.find((x) => x.n === n) : null;
    return h ? { par: h.par, yds: C.isNum(h.yds[r.tee]) ? h.yds[r.tee] : null, hcp: h.hcp } : null;
  }
  function bkFixed(c, r) { const def = bkListedHole(r, c.n); if (def) BK.fixHole(c, def); }
  function bkTeeHtml(r, c) {
    const t = c.tee || {}, clubs = bkClubs(), club = t.club || '', pen = BK.teePen(c) ? t.pen : null, sug = club ? null : bkTeeClub(r, c);
    const res = bkShotRes(t);
    return `<section class="bk-sec" aria-labelledby="bkTeeH">
      <h4 id="bkTeeH">Off the tee</h4>
      ${sug ? `<p class="bk-hint">Tap the club ${bkYou()} hit${C.isNum(sug.n) ? ` (${esc(sug.c)} on hole ${sug.n})` : ` (${esc(sug.c)}?)`}.</p>` : ''}
      <div class="chips bk-clubs" role="group" aria-label="Club off the tee">${clubs.map((k) => bkPick('bk-tclub', k, esc(k), club === k, sug && sug.c === k ? ' data-sug="1"' : '')).join('')}</div>
      ${bkDriveSvg(c)}
      <p class="bk-res" aria-live="polite">${res || pen ? `${esc(res || 'Off the tee')}${club ? ` · ${esc(club)}` : ''}${pen ? ` · ${BK_PEN[pen] || 'a penalty'}` : ''}` : 'Tap where the drive finished.'}</p>
      ${t.gps ? '<button type="button" class="btn small ghost bk-gps-clear" data-action="bk-gps-clear" data-v="tee">Clear the GPS yards</button>' : ''}
      <div class="chips bk-zones" role="group" aria-label="Where the drive finished">
        ${bkPick('bk-tzone', 'left', 'Left', t.to === 'left')}${bkPick('bk-tzone', 'fairway', 'Fairway', t.to === 'fairway')}${bkPick('bk-tzone', 'right', 'Right', t.to === 'right')}${bkPick('bk-tzone', 'short', 'Topped', t.to === 'short')}
      </div>
      <div class="chips bk-pens" role="group" aria-label="A penalty off the tee">
        ${[['water', 'Water'], ['ob', 'Out of bounds'], ['lost', 'Lost ball']].map(([v, l]) => bkPick('bk-tpen', v, `${l} · +${v !== 'water' && !(pen === v && !t.re) ? 2 : 1}`, pen === v)).join('')}
      </div>
    </section>`;
  }
  // Where a drive or a lay-up finished and how far it went (by GPS, when he measured it).
  function bkShotRes(t) {
    const yds = C.isNum(t.yds) ? `${t.yds} yds${t.gps ? ' by GPS' : ''}` : '';
    if (t.to === 'short') return 'Topped or short';
    if (t.to) return `${t.to === 'fairway' ? 'In the fairway' : t.to === 'left' ? 'Missed left' : 'Missed right'}${yds ? ' · ' + yds : ''}`;
    return t.gps && yds ? `${yds}: tap where it finished` : '';
  }
  // A par 5's second shot: a lay-up (its club, and where it finished and how far it went, from a
  // tap on the drawing), or Went for the green, when the approach below was the second shot.
  function bkSecHtml(c) {
    const t = c.sec || {}, clubs = bkClubs(), club = t.club || '';
    const res = bkShotRes(t);
    return `<section class="bk-sec" aria-labelledby="bkSecH">
      <h4 id="bkSecH">Second shot</h4>
      <div class="chips bk-go">${bkPick('bk-sgo', 1, 'Went for the green', t.go)}</div>
      ${t.go ? '<p class="bk-res">The approach below was the second shot.</p>' : `
      <div class="chips bk-clubs" role="group" aria-label="Club for the second shot">${clubs.map((k) => bkPick('bk-sclub', k, esc(k), club === k)).join('')}</div>
      ${bkDriveSvg(c, true)}
      <p class="bk-res" aria-live="polite">${res ? `${esc(res)}${club ? ` · ${esc(club)}` : ''}` : 'A lay-up: tap where it finished.'}</p>
      ${t.gps ? '<button type="button" class="btn small ghost bk-gps-clear" data-action="bk-gps-clear" data-v="sec">Clear the GPS yards</button>' : ''}
      <div class="chips bk-zones" role="group" aria-label="Where the second shot finished">
        ${bkPick('bk-szone', 'left', 'Left', t.to === 'left')}${bkPick('bk-szone', 'fairway', 'Fairway', t.to === 'fairway')}${bkPick('bk-szone', 'right', 'Right', t.to === 'right')}${bkPick('bk-szone', 'short', 'Topped', t.to === 'short')}
      </div>`}
    </section>`;
  }
  // The fairway drawing, for the drive (or, sec, a par 5's second shot from where it lay).
  function bkDriveSvg(c, sec) {
    const F = BK_FW, t = (sec ? c.sec : c.tee) || {}, k = (F.tee - F.top) / F.yds, xL = F.w / 2 * (1 - BK.FAIRWAY), xR = F.w / 2 * (1 + BK.FAIRWAY);
    const ticks = [100, 150, 200, 250, 300].map((y) => { const yy = F.tee - y * k; return `<line x1="8" x2="${F.w - 8}" y1="${yy}" y2="${yy}" class="bk-tick"/><text x="10" y="${yy - 4}" class="bk-tt">${y}</text>`; }).join('');
    let ball = '';
    if (t.to && t.to !== 'short' && C.isNum(t.x)) {
      const bx = F.w / 2 + t.x * F.w / 2, by = F.tee - Math.min(C.isNum(t.yds) ? t.yds : 230, F.yds) * k;
      ball = `<line x1="${F.w / 2}" y1="${F.tee}" x2="${bx}" y2="${by}" class="bk-path"/><circle cx="${bx}" cy="${by}" r="7.5" class="bk-ball"/>`;
    }
    return `<svg class="bk-draw bk-fw" viewBox="0 0 ${F.w} ${F.h}" data-action="${sec ? 'bk-sdrive' : 'bk-drive'}" role="img" aria-label="${sec ? 'The fairway, the ball at the bottom: tap where the second shot finished' : 'The fairway, the tee at the bottom: tap where the drive finished'}">
      <rect width="${F.w}" height="${F.h}" rx="18" class="bk-rough"/>
      <path d="M${xL} ${F.tee + 8} C ${xL - 6} 170, ${xL + 4} 100, ${xL - 2} 5 L ${xR + 2} 5 C ${xR - 4} 100, ${xR + 6} 170, ${xR} ${F.tee + 8} Z" class="bk-fwy"/>
      ${sec ? '' : `<rect x="${F.w / 2 - 18}" y="${F.tee - 4}" width="36" height="12" rx="3" class="bk-teebox"/>`}
      ${ticks}
      <text x="${F.w / 2}" y="${F.top + 18}" class="bk-zl">Fairway</text>
      ${ball}
    </svg>`;
  }
  function bkAppHtml(c, r) {
    const a = c.app || {}, yds = bkAppYds(c), club = a.club || '', clubs = bkClubs(), sug = club ? null : bkSuggest(yds, r), air = bkAir(r);
    const miss = !!a.to && a.to !== 'green', fringe = miss && !(c.chips || 0) && !(c.sand || 0) && c.putts > 0, inn = miss && bkHoledOut(c);
    const res = a.holed ? (c.par === 3 ? 'A hole in one!' : 'Holed it!') : a.to === 'green' ? 'On the green' : a.to === 'miss' ? `Missed the green${a.sand ? ', in a bunker' : ''}${inn ? ' · holed it from there!' : ' · tap the side it missed'}`
      : a.to ? `Missed ${a.to.replace('-', ' and ')}${a.sand ? ', in a bunker' : ''}${inn ? (a.sand ? ' · holed from the bunker!' : ' · chipped in!') : fringe ? ' · putted from the fringe, so it counts as on' : ''}` : '';
    return `<section class="bk-sec" aria-labelledby="bkAppH">
      <h4 id="bkAppH">${c.par === 3 ? 'Tee shot' : c.par === 5 && c.sec && c.sec.go ? 'Approach · the second shot' : 'Approach'}</h4>
      <div class="bk-yds">
        <button type="button" class="bk-sb" data-action="bk-ayds" data-d="-5" aria-label="5 yds less">−</button>
        <label class="bk-ydsv"><input type="number" inputmode="numeric" min="0" max="700" value="${C.isNum(yds) ? yds : ''}" placeholder="–" data-input="bk-ayds" data-live="ayds" aria-label="The ${c.par === 3 ? 'tee shot’s' : 'approach’s'} yardage"><span>yds</span></label>
        <button type="button" class="bk-sb" data-action="bk-ayds" data-d="5" aria-label="5 yds more">+</button>
      </div>
      <p class="bk-hint" data-live="sug">${sug ? `Suggested: ${esc(sug.c)}${sug.swing ? ` with a ${sug.swing} swing, which carries` : sug.chart ? `, ${bkYour()} yardage chart says` : `, ${bkYour()} typical carry`} ${sug.base} yds${air > 1.005 ? ` (about ${sug.carry} here, in the thin air)` : ''}. Tap the club ${bkYou()} hit.` : `Tap the club ${bkYou()} hit.`}</p>
      <div class="chips bk-clubs" role="group" aria-label="Club">${clubs.map((k) => bkPick('bk-aclub', k, esc(k), club === k, sug && sug.c === k ? ' data-sug="1"' : '')).join('')}</div>
      ${bkGreenSvg(c)}
      <p class="bk-res" aria-live="polite">${res ? esc(res) + (club && !a.holed ? ` · ${esc(club)}` : '') : 'Tap where it finished: on the green, or off it.'}</p>
      <div class="bk-gpad" role="group" aria-label="Where it finished: on the green, or the side it missed">
        ${BK_SIDES.map(([v, l]) => (v === 'green' ? `<button type="button" class="bk-gon" data-action="bk-gzone" data-v="green" aria-pressed="${a.to === 'green' && !a.holed}">On the green</button>`
          : `<button type="button" data-action="bk-gside" data-v="${v}" aria-pressed="${a.to === v}">${l}</button>`)).join('')}
      </div>
      <div class="chips bk-zones" role="group" aria-label="In a bunker, or holed">
        ${bkPick('bk-asand', 1, 'In a bunker', a.sand)}${bkPick('bk-holed', 1, miss ? (a.sand ? 'Holed from the bunker' : 'Chipped in') : c.par === 3 ? 'Hole in one' : 'Approach holed', bkHoledOut(c))}
      </div>
    </section>`;
  }
  function bkGreenSvg(c) {
    const G = BK_GR, a = c.app || {};
    const spokes = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((deg) => {
      // along the line between two sides as BK.greenZone reads it (its angle in green radii, so
      // stretched by the green's width and depth), out past the drawing's edge
      const r = deg * Math.PI / 180, x0 = G.cx + Math.cos(r) * G.rx * 1.32, y0 = G.cy - Math.sin(r) * G.ry * 1.32, x1 = G.cx + Math.cos(r) * G.rx * 6, y1 = G.cy - Math.sin(r) * G.ry * 6;
      return `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" class="bk-spoke"/>`;
    }).join('');
    let ball = '';
    if (a.to && C.isNum(a.x) && C.isNum(a.y)) ball = `<circle cx="${(G.cx + a.x * G.rx).toFixed(1)}" cy="${(G.cy - a.y * G.ry).toFixed(1)}" r="7.5" class="bk-ball"/>`;
    return `<svg class="bk-draw bk-gr" viewBox="0 0 ${G.w} ${G.h}" data-action="bk-green" role="img" aria-label="The green from the fairway, long at the top: tap where the ball finished">
      <rect width="${G.w}" height="${G.h}" rx="18" class="bk-rough"/>
      ${spokes}
      <ellipse cx="${G.cx}" cy="${G.cy}" rx="${G.rx * 1.24}" ry="${G.ry * 1.24}" class="bk-fringe"/>
      <ellipse cx="${G.cx}" cy="${G.cy}" rx="${G.rx}" ry="${G.ry}" class="bk-green"/>
      <line x1="${G.cx}" y1="${G.cy + 4}" x2="${G.cx}" y2="${G.cy - 30}" class="bk-pole"/><path d="M${G.cx} ${G.cy - 30} l16 5 l-16 5 z" class="bk-flag"/>
      <text x="${G.cx}" y="20" class="bk-zl">Long</text><text x="${G.cx}" y="${G.h - 9}" class="bk-zl">Short</text>
      <text x="12" y="${G.cy + 5}" class="bk-zl s">Left</text><text x="${G.w - 12}" y="${G.cy + 5}" class="bk-zl e">Right</text>
      ${ball}
    </svg>`;
  }
  function bkPuttsHtml(c) {
    return `<section class="bk-sec" aria-labelledby="bkPuttH">
      <h4 id="bkPuttH">Putts</h4>
      <div class="bk-putts" role="group" aria-label="Putts">${[0, 1, 2, 3, 4].map((n) => `<button type="button" data-action="bk-putts" data-v="${n}" aria-pressed="${n === 4 ? c.putts >= 4 : c.putts === n}">${n === 4 ? (c.putts > 4 ? c.putts : '4+') : n}</button>`).join('')}</div>
      ${c.putts ? `<p class="bk-sub" id="bkFirstL">The first putt, in feet</p>
      <div class="chips bk-first" role="group" aria-labelledby="bkFirstL">${BK_FIRST.map(([v, l]) => bkPick('bk-first', v, l, c.first === v)).join('')}</div>` : ''}
    </section>`;
  }
  // The score: + and − add or take away full shots (a punch-out; a par 5 reached in two), only
  // once the putts are marked, and what's in it is spelled out under it. A score he said outright
  // (everyone's page) stays till the marks add up to more: the strokes nothing explains are counted.
  function bkScoreHtml(c) {
    const sc = BK.scoreOf(c), ex = c.extra || 0, marked = C.isNum(c.putts);
    const again = BK.againShot(c), two = c.par === 5 && c.sec && c.sec.go, own = BK.ownExtra(c), un = BK.unsaid(c);
    const how = [again ? 'the tee shot played again' : '', two ? 'went for the green in two' : '', own > 0 ? plural(own, 'extra full shot') : own < 0 ? `${plural(-own, 'full shot')} fewer` : '', un ? `${plural(un, 'shot')} not marked yet` : ''].filter(Boolean).join(', ') || 'added up';
    const off = marked ? '' : ' disabled';
    return `<section class="bk-sec bk-two">
        <div><h4>Penalty strokes</h4>${bkStep('pen', c.pen || 0, 'Penalty strokes', BK.teePen(c))}${BK.teePen(c) ? `<p class="bk-sub">${BK.teePen(c)} off the tee</p>` : ''}</div>
        <div><h4>Score</h4><div class="bk-step"><button type="button" class="bk-sb" data-action="bk-step" data-f="score" data-d="-1" aria-label="Score: one full shot fewer"${marked && (un || ex > 3 - c.par) ? '' : ' disabled'}>−</button>
          <output aria-label="Score">${C.isNum(sc) ? sc : '–'}</output><button type="button" class="bk-sb" data-action="bk-step" data-f="score" data-d="1" aria-label="Score: one extra full shot"${off || (ex >= 9 ? ' disabled' : '')}>+</button></div>
          <p class="bk-sub">${marked ? `${esc(bkScoreWord(sc, c.par))} · ${esc(how)}` : C.isNum(sc) ? 'Mark the putts to finish the hole' : 'Mark the putts first'}</p></div>
      </section>
      <section class="bk-sec"><label class="bk-sub" for="bkNote">Notes</label>
        <textarea id="bkNote" rows="2" data-input="bk-note" aria-describedby="bkNoteH" placeholder="The wind, the pin, what you’d do again">${esc(c.note || '')}</textarea>
        <p class="bk-hint bk-note-h" id="bkNoteH">${ghReady() ? 'Notes go up with the round to the public GitHub repo, where anyone can read them.' : 'Saved on this phone. With a GitHub key, notes go up with the round to the public repo.'}</p></section>`;
  }
  // Each row of clubs scrolled so the one picked (or suggested) shows, and the strip of holes
  // so the hole he's on does (hole 18 is off the right of a phone).
  function bkClubsInView() {
    $$('.bk-clubs, .bk-strip').forEach((row) => {
      const on = row.querySelector('[aria-pressed="true"], [aria-current="true"]') || row.querySelector('[data-sug]');
      if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
    });
  }
  // The hole from above, from its tee to its green, as in a yardage book (courses on the map).
  // ----- GPS on the hole page: yards from the phone's position, which is never kept -----
  // Turned on from the hole page (ui.book.gps; the phone asks to share its location the first
  // time), it watches the position while that page is up and stops off it. On a mapped course
  // it shows the yards to the front, the middle and the back of this hole's green (and puts
  // the middle into the approach when he taps it); anywhere, Mark my ball and then walking to
  // where it stopped measures the shot, saved as the drive or a par 5's second shot (tee.yds,
  // sec.yds, with gps: 1). Only those yards are saved: bkG keeps the last fix and the mark in
  // memory, and they go when the page closes.
  // denied: location is off for the page (it waits for Try again); failed: the course whose map
  // didn't load (tried again when the phone is back online).
  const bkG = { watch: null, fix: null, err: null, mark: null, hole: null, loading: null, denied: false, failed: null, tick: 0 };
  // A fix counts for the yards, a mark and a measured shot when it's within 15 yds and under 10 s
  // old (the phone may stop sending them while it's locked in a pocket).
  const BK_GPS_GOOD = 15, BK_GPS_STALE = 10000, BK_GPS_MAX = 450, BK_GPS_NEAR = 700;
  function bkGpsOk() { return !!(navigator.geolocation && navigator.geolocation.watchPosition); }
  function bkGpsFresh() { const f = bkG.fix; return f && Date.now() - f.at <= BK_GPS_STALE ? f : null; }
  function bkGpsStart() {
    if (bkG.watch != null || !bkGpsOk() || bkG.denied) return;
    try {
      bkG.watch = navigator.geolocation.watchPosition((p) => {
        bkG.fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy / 0.9144, at: Date.now() };
        bkG.err = null;
        bkGpsPaint();
      }, (e) => {
        if (e && e.code === 1) { bkG.denied = true; bkGpsStop(); if (ui.tab === 'rounds') renderRounds(); return; }
        bkG.err = 'No GPS fix yet. Out in the open it usually takes a few seconds.';
        bkGpsPaint();
      }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
      // repaint as the last fix gets old, when no new one comes
      clearInterval(bkG.tick); bkG.tick = setInterval(bkGpsPaint, 2000);
    } catch (e) { bkG.watch = null; }
  }
  function bkGpsStop() {
    if (bkG.watch != null && bkGpsOk()) navigator.geolocation.clearWatch(bkG.watch);
    clearInterval(bkG.tick); bkG.tick = 0;
    bkG.watch = null;
    bkG.fix = null;
  }
  window.addEventListener('online', () => { if (bkG.failed) { bkG.failed = null; bkGpsPaint(); } });
  // This hole's green on a mapped course: its outline and middle in the map's yards, and the
  // map's origin (null on a course he typed in, or until the map is here: it's fetched then).
  function bkGpsHole(r, c) {
    if (!r || !c || !r.course || !COURSES || !GM || !COURSES.get(r.course)) return null;
    const key = r.course + '|' + c.n + '|' + (r.tee || '');
    if (bkG.hole && bkG.hole.key === key) return bkG.hole;
    if (!COURSES.loaded(r.course)) {
      if (bkG.failed === r.course) return null;
      if (bkG.loading !== r.course) { bkG.loading = r.course; COURSES.load(r.course).then(() => { bkG.loading = null; bkGpsPaint(); }, () => { bkG.loading = null; bkG.failed = r.course; bkGpsPaint(); }); }
      return null;
    }
    const course = COURSES.get(r.course), H = GM.buildHole(course, c.n, r.tee || course.tees[0].id);
    if (!H || !course.map.origin) return null;
    bkG.hole = { key, poly: H.green.poly, mid: { x: H.green.x, z: H.green.z }, origin: course.map.origin };
    return bkG.hole;
  }
  // The yards to this hole's green from the last fix: { front, middle, back, ok } (ok: near
  // enough, and a fix good enough, to use), { on: true } on the green, { far } miles off, or null.
  function bkGpsGreen() {
    const r = bkShown(bkPid(), bkState(bkPid())), c = r && r.cards[r.idx], f = bkGpsFresh(), g = bkGpsHole(r, c);
    if (!f || !g) return null;
    const y = BK.greenYds(g.poly, g.mid, BK.gpsLocal(g.origin, f));
    if (!y) return { on: true };
    if (y.middle > BK_GPS_NEAR) return { far: y.middle };
    return Object.assign(y, { ok: f.acc <= BK_GPS_GOOD });
  }
  // all: everyone's page, with just the yards to the green (a shot measured is one player's, so
  // that's on his own page).
  function bkGpsHtml(r, c, all) {
    if (!bkGpsOk()) return '';
    const mapped = !!(r.course && COURSES && COURSES.get(r.course));
    if (all && !mapped) return '';
    if (!ui.book.gps) {
      return `<section class="bk-sec bk-gps-off"><button type="button" class="btn small" data-action="bk-gps">${icon('target')}<span>${mapped ? 'GPS yardages' : 'Measure with GPS'}</span></button>
        <p class="bk-hint">${mapped ? `The yards to the front, middle and back of the green${all ? '' : `, and how far ${bkMine() ? 'your' : 'the'} drives go`},` : `How far ${bkMine() ? 'your' : 'the'} drives go,`} from your phone’s location. ${all ? 'Where you were is never kept.' : 'Only the yards are kept, never where you were.'}</p></section>`;
    }
    const top = `<div class="bk-gps-top"><h4 id="bkGpsH">GPS</h4><button type="button" class="btn small ghost" data-action="bk-gps-off">Turn off</button></div>`;
    if (bkG.denied) {
      return `<section class="bk-sec bk-gps" aria-labelledby="bkGpsH">${top}
        <p class="bk-gps-s">Location is off for this page. Allow it for your browser in your phone’s settings, then try again.</p>
        <div class="row-actions"><button type="button" class="btn small" data-action="bk-gps-retry">Try again</button></div></section>`;
    }
    const marked = bkG.mark && bkG.mark.rid === r.id && bkG.mark.n === c.n;
    // the drive is saved with its club: the one he tapped, or the one suggested (named on the button)
    const tc = c.par >= 4 && !(c.tee && c.tee.club) ? bkTeeClub(r, c) : null;
    const saves = c.par >= 4 ? [['tee', `Save as the drive${tc ? ` (${tc.c})` : ''}`]].concat(c.par === 5 && !(c.sec && c.sec.go) ? [['sec', 'Save as the second shot']] : []) : [];
    return `<section class="bk-sec bk-gps" aria-labelledby="bkGpsH">
      ${top}
      ${mapped ? `<div class="bk-fmb">
        <div><span class="k">Front</span><span class="v" data-gps="front">–</span></div>
        <div class="mid"><span class="k">Middle</span><span class="v" data-gps="middle">–</span></div>
        <div><span class="k">Back</span><span class="v" data-gps="back">–</span></div></div>
      ${all ? '' : `<button type="button" class="btn small bk-gps-use" data-action="bk-gps-use" hidden><span>Use <span data-gps="use">–</span> yds for the ${c.par === 3 ? 'tee shot' : 'approach'}</span></button>`}` : ''}
      <p class="bk-gps-s" data-gps="status">Finding you…</p>
      ${all ? '' : `<div class="bk-gps-m">${marked ? `<p class="bk-gps-d"><span data-gps="walk">–</span> from your mark</p>
        <div class="row-actions">${saves.map(([k, l]) => `<button type="button" class="btn small primary" data-action="bk-gps-save" data-v="${k}">${l}</button>`).join('')}<button type="button" class="btn small ghost" data-action="bk-gps-mark">Mark again</button></div>`
        : `<button type="button" class="btn small" data-action="bk-gps-mark">Mark my ball</button>
        <p class="bk-hint">Mark it before you hit, then walk to where it stopped to see how far it went.</p>`}</div>`}
    </section>`;
  }
  // The numbers brought up to date with each fix, in place (the buttons stay put under his thumb).
  function bkGpsPaint() {
    const box = $('#view-rounds .bk-gps');
    if (!box) return;
    const set = (k, v) => { const el = box.querySelector(`[data-gps="${k}"]`); if (el && el.textContent !== v) el.textContent = v; };
    const f = bkGpsFresh(), use = $('.bk-gps-use', box), y = bkGpsGreen(), r = bkShown(bkPid(), bkState(bkPid())), m = bkG.mark, fmb = !!box.querySelector('[data-gps="middle"]');
    let status = bkG.err || 'Finding you…';
    if (f) status = f.acc > BK_GPS_GOOD ? `Waiting for a better fix: accurate to about ${Math.round(f.acc)} yds now` : `Accurate to about ${Math.max(1, Math.round(f.acc))} yds`;
    else if (bkG.fix) status = 'Lost the GPS signal: waiting for a fresh fix';
    ['front', 'middle', 'back'].forEach((k) => set(k, y && y.ok ? String(Math.round(y[k])) : '–'));
    if (y && y.on) status = 'On the green';
    else if (y && y.far) status = `You’re ${y.far >= 1760 ? (y.far / 1760).toFixed(1) + ' miles' : Math.round(y.far) + ' yds'} from this green: the yards show once you’re on the hole`;
    else if (f && !y && fmb && r && bkG.failed === r.course) status = 'The course map didn’t load, so there are no green yards; Mark my ball still works.';
    else if (f && !y && fmb && bkG.loading) status = 'Loading the course map…';
    if (use) { use.hidden = !(y && y.ok); if (y && y.ok) set('use', String(Math.round(y.middle))); }
    if (m && r && m.rid === r.id) set('walk', f ? gmYds(BK.gpsYds(m, f)) : '–');
    set('status', status);
  }

  // ----- How far each club goes on the course (the shots he measured with GPS) -----
  function bkClubYdsHtml(rounds) {
    const list = BK.clubYds(rounds);
    if (!list.length) return '';
    const pools = GM ? gmPools() : {}, high = list.some((x) => x.courses.some((id) => { const c = id && COURSES ? COURSES.get(id) : null; return c && c.altitudeFt > 3000; }));
    return `<h2>Your clubs on the course</h2><div class="card bk-cy">
      <p class="note">How far your drives and second shots went, measured with GPS on the hole pages, next to how far each club usually goes at the range.</p>
      <table class="bk-cy-t"><thead><tr><th scope="col">Club</th><th scope="col">On the course</th><th scope="col">Longest</th><th scope="col">Range</th></tr></thead>
      <tbody>${list.map((x) => { const p = pools[x.club]; return `<tr><th scope="row">${esc(x.club)}<span>${plural(x.n, 'shot')}</span></th><td>${Math.round(x.avg)}</td><td>${x.best}</td><td>${p ? `${Math.round(GM.planYds(p))}${p.chart ? '<span class="bk-cy-c">chart</span>' : ''}` : '–'}</td></tr>`; }).join('')}</tbody></table>
      <p class="hint">On the course is the average, to where the ball stopped, roll and all, so Range is the club’s typical total too (carry and roll), from your recent range sessions${list.some((x) => pools[x.club] && pools[x.club].chart) ? ', or your yardage chart’s (marked chart) until a range session has the club' : ''}.${high ? ' At Edgewood the ball goes about 7% farther in the thin air.' : ''}</p></div>`;
  }

  function bkThumb(r) {
    const cv = $('.bk-thumb');
    if (!cv || !r.course || !COURSES || !GM || !FL) return;
    const draw = () => {
      if (!cv.isConnected) return;
      try {
        const course = COURSES.get(r.course), c = r.cards[r.idx], H = GM.buildHole(course, c.n, r.tee || course.tees[0].id);
        const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 92, h = cv.clientHeight || 132;
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const g = { x: H.green.x, z: H.green.z }, hd = GM.headingTo(H.start, g), pts = [H.start, g];
        H.path.forEach((q) => pts.push(FL.offsetPoint(q.x, q.z, q.h, 0, -26), FL.offsetPoint(q.x, q.z, q.h, 0, 26)));
        FL.drawHole(ctx, FL.fitTop(pts, w, h, hd, 0.04), H, g, {});
      } catch (e) { cv.hidden = true; }
    };
    if (COURSES.loaded(r.course)) draw(); else COURSES.load(r.course).then(draw, () => { cv.hidden = true; });
  }

  // ----- A round's card and what it says -----
  // A score as cards mark it: a circle round a birdie, a square round a bogey, two of them past that.
  function bkScoreMark(score, par) {
    if (!C.isNum(score)) return '';
    const d = score - par, cls = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'double' : 'par';
    return `<span class="bk-s ${cls}">${score}</span>`;
  }
  const BK_SC_KEY = `<p class="hint bk-sc-key">${[['eagle', 2, 'eagle or better'], ['birdie', 3, 'birdie'], ['bogey', 5, 'bogey'], ['double', 6, 'double bogey or worse']].map(([k, v, l]) => `<span class="bk-k"><span class="bk-s ${k}">${v}</span>${l}</span>`).join(' ')}</p>`;
  function bkCardHtml(r) {
    const cards = r.cards, halves = cards.length > 9 ? [cards.filter((c) => c.n <= 9), cards.filter((c) => c.n >= 10)] : [cards];
    const sum = (xs, f) => xs.reduce((t, c) => t + (C.isNum(f(c)) ? f(c) : 0), 0);
    const mark = (c) => { const p = BK.holeParts(c); return `<td>${p.done ? bkScoreMark(p.score, c.par) : ''}</td>`; };
    const fw = (c) => { const p = BK.holeParts(c); if (c.par < 4) return '<td class="bk-na"></td>'; if (p.teePen) return '<td class="bk-miss">P</td>'; return p.teeTo === 'fairway' ? '<td class="bk-hit">✓</td>' : p.teeTo === 'short' ? '<td class="bk-miss">T</td>' : p.teeTo ? `<td class="bk-miss">${BK_ARROW[p.teeTo]}</td>` : '<td></td>'; };
    const gr = (c) => { const p = BK.holeParts(c); if (!p.done) return '<td></td>'; if (p.gir) return '<td class="bk-hit">✓</td>'; return `<td class="bk-miss">${p.missedGreen && BK_ARROW[p.appTo] ? BK_ARROW[p.appTo] : '–'}</td>`; };
    const cols = (xs, f, tot) => xs.map(f).join('') + (tot === undefined ? '' : `<th>${tot}</th>`);
    const label = halves.length > 1 ? ['Out', 'In'] : ['Tot'];
    const rows = [
      ['Hole', halves.map((h, k) => cols(h, (c) => `<th>${c.n}</th>`, label[k])).join('')],
      ['Par', halves.map((h) => cols(h, (c) => `<td>${c.par}</td>`, sum(h, (c) => c.par))).join('')],
      ['Score', halves.map((h) => cols(h, mark, sum(h, (c) => (BK.holeParts(c).done ? BK.scoreOf(c) : null)) || '')).join('')],
      ['Putts', halves.map((h) => cols(h, (c) => `<td>${C.isNum(c.putts) ? c.putts : ''}</td>`, sum(h, (c) => c.putts) || '')).join('')],
      ['Fairway', halves.map((h) => cols(h, fw, '')).join('')],
      ['Green', halves.map((h) => cols(h, gr, '')).join('')]
    ];
    const totCol = halves.length > 1;
    return `<div class="table-wrap bk-sc"><table>
      ${rows.map(([l, cells], k) => `<tr${k === 0 ? ' class="bk-sc-h"' : ''}><th scope="row">${l}</th>${cells}${totCol ? (k === 0 ? '<th>Tot</th>' : k === 1 ? `<th>${sum(cards, (c) => c.par)}</th>` : k === 2 ? `<th>${sum(cards, (c) => (BK.holeParts(c).done ? BK.scoreOf(c) : null)) || ''}</th>` : k === 3 ? `<th>${sum(cards, (c) => c.putts) || ''}</th>` : '<th></th>') : ''}</tr>`).join('')}
    </table></div>
    ${BK_SC_KEY}
    <p class="hint bk-sc-key">Fairway: ✓ hit, ← or → missed that way, T topped, P a penalty. Green: ✓ in regulation, an arrow the way it missed, – not in regulation.</p>`;
  }
  function bkSummaryHtml(r) {
    const S = BK.stats([r]), cur = !r.done, mates = r.group ? bkMates(r, bkBooks()) : [];
    if (r.group) bkFetchAll();
    return `<button class="back" data-action="bk-back">${icon('chevron')}${ui.book.fam ? 'Everyone’s card' : cur ? `Hole ${r.cards[bkClamp(r.idx | 0, 0, r.cards.length - 1)].n}` : 'Rounds'}</button>
      <div class="card bk-sum">
        <p class="bk-kick">${esc(bkDate(r.date))}</p>
        <h3 class="bk-sum-t">${esc(r.name)}${r.teeName ? `<span> · ${esc(r.teeName)} tees</span>` : ''}</h3>
        ${S.holes ? `<div class="bk-sum-top"><span class="bk-sum-score">${S.score}</span><span class="bk-sum-par">${bkToPar(S.over)}<span>${S.holes < r.cards.length ? `${S.holes} of ${r.cards.length} holes` : plural(S.holes, 'hole')}</span></span></div>` : '<p class="note">No holes marked yet.</p>'}
        ${mates.length ? `<div class="bk-with"><span>With ${esc(andList(mates))}</span><button type="button" class="btn small ghost" data-action="bk-fam" data-id="${esc(r.group)}">Everyone’s card</button></div>` : ''}
        ${bkCardHtml(r)}
        ${bkHcpRoundHtml(r)}
        <div class="row-actions">
          ${cur ? '' : `<button class="btn small ghost" data-action="bk-edit" data-id="${esc(r.id)}">Change a hole</button>`}
          <button class="btn small danger" data-action="bk-delete" data-id="${esc(r.id)}">Delete the round</button>
        </div>
        <p class="hint bk-keep" id="bkSync">${bkSyncHtml(bkState(), r)}</p>
      </div>
      ${S.holes ? bkStrokesHtml(S, 'Where the strokes went') + bkKpisHtml(S) : ''}`;
  }

  // ----- Everyone's card: a round played together, side by side -----
  // F: BK.together's. While it's being played a name opens that player's page of the hole; after,
  // his own card with where his strokes went (another player's is on that player's pages).
  function bkFamHtml(F, group) {
    const team = bkTeam(), live = team.length > 0 && team[0].r.group === group, all = F.holes.length, cards = live ? F.cards : F.cards.filter((x) => x.holes);
    bkFetchAll();
    return `<button class="back" data-action="bk-fam-back">${icon('chevron')}${live ? `Hole ${team[0].r.cards[bkClamp(team[0].r.idx | 0, 0, team[0].r.cards.length - 1)].n}` : ui.book.from ? 'Your card' : 'Rounds'}</button>
      <div class="card bk-sum bk-fam">
        <p class="bk-kick">${esc(bkDate(F.date))}</p>
        <h3 class="bk-sum-t">${esc(F.name)}</h3>
        <div class="bk-fam-l">${cards.map((x) => `<button type="button" class="bk-fam-r" data-action="bk-card-of" data-id="${esc(x.id)}">
          <span class="bk-fam-b"><span class="bk-fam-n">${esc(x.name)}</span>
            <span class="bk-fam-m">${esc([x.round.teeName ? x.round.teeName + ' tees' : '', x.holes < all ? `${x.holes} of ${all} holes` : plural(all, 'hole')].filter(Boolean).join(' · '))}</span>
            ${x.holes ? `<span class="bk-fam-m">${esc(`${plural(x.putts, 'putt')} · ${plural(x.greens, 'green')} hit`)}</span>` : ''}</span>
          <span class="bk-row-score"><span class="bk-row-v">${x.holes ? x.score : '–'}</span><span class="bk-row-p">${x.holes ? bkToPar(x.over) : ''}</span></span>${icon('chevron')}</button>`).join('')}</div>
        ${bkFamCardHtml(F, cards)}
        ${live ? '' : `<div class="row-actions"><button class="btn small danger" data-action="bk-fam-del" data-id="${esc(group)}">Delete ${cards.length > 1 ? 'everyone’s cards' : 'the card'}</button></div>`}
        <p class="hint bk-keep" id="bkSync">${bkFamSyncHtml(group)}</p>
      </div>`;
  }
  // The scores hole by hole, a row for each player.
  function bkFamCardHtml(F, cards) {
    const hs = F.holes, halves = hs.length > 9 ? [hs.filter((h) => h.n <= 9), hs.filter((h) => h.n >= 10)] : [hs], two = halves.length > 1;
    const sum = (xs, f) => xs.reduce((t, h) => t + (C.isNum(f(h)) ? f(h) : 0), 0) || '';
    const row = (name, cell, val) => `<tr><th scope="row">${name}</th>${halves.map((h) => `${h.map((x) => `<td>${cell(x)}</td>`).join('')}<th>${sum(h, val)}</th>`).join('')}${two ? `<th>${sum(hs, val)}</th>` : ''}</tr>`;
    return `<div class="table-wrap bk-sc"><table>
      <tr class="bk-sc-h"><th scope="row">Hole</th>${halves.map((h, k) => `${h.map((x) => `<th>${x.n}</th>`).join('')}<th>${two ? ['Out', 'In'][k] : 'Tot'}</th>`).join('')}${two ? '<th>Tot</th>' : ''}</tr>
      ${row('Par', (h) => h.par, (h) => h.par)}
      ${cards.map((x) => row(esc(x.name), (h) => bkScoreMark(x.scores[h.n], h.par), (h) => x.scores[h.n])).join('')}
    </table></div>${BK_SC_KEY}`;
  }
  // Where everyone's cards are saved.
  function bkFamSyncHtml(group) {
    if (!ghReady()) return 'These cards are saved on this phone only. <button type="button" class="link-btn" data-action="open-gh">Save them for every phone</button>';
    const F = BK.together(group, bkBooks());
    if (!F) return '';
    if (F.cards.some((x) => !x.round.done)) return 'The cards go up for every phone when you finish the round.';
    return bkCardsSyncHtml(F.cards.map((x) => x.id)) || '<span class="ok">✓ Saved for every phone.</span>';
  }

  // ----- Marking a hole -----
  // Every tap is saved at once, so a round survives a locked phone or a closed page. It's the card
  // of whoever's page is up (bkPid). When the marks come to more than a score he said on everyone's
  // page, the marks are right (BK.settle).
  function bkEdit(fn) {
    const id = bkPid(), s = bkState(id), r = bkShown(id, s);
    if (!r) return;
    const c = r.cards[r.idx];
    fn(c, r, s);
    BK.settle(c);
    bkMark(s, r);
    bkStore(s, id);
    renderRounds();
  }
  // A player's score or putts on everyone's page; fn says whether his card can take it.
  function bkEditFor(id, fn) {
    const s = bkState(id), r = bkShown(id, s);
    if (!r || !fn(r.cards[r.idx])) return false;
    bkMark(s, r);
    bkStore(s, id);
    renderRounds();
    return true;
  }
  // The hole's own numbers (its par, its line on the card's handicap row) are the same for everyone,
  // so with all: on every card here; otherwise on his. His next round there starts with them.
  function bkHoleFact(fn, all, draw) {
    const id = bkPid(), team = bkTeam(), s = bkState(id), r = bkShown(id, s);
    (all && team.length > 1 ? team : r ? [{ id, s, r }] : []).forEach((x) => {
      const c = x.r.cards[x.r.idx];
      fn(c);
      bkFixed(c, x.r);
      bkMark(x.s, x.r);
      bkStore(x.s, x.id);
    });
    if (draw) renderRounds(); else bkLive();
  }
  // A number typed into the page: kept at once, and what follows from it (the yardage shown at
  // the top, the approach's worked-out yardage, the club suggested) brought up to date in place.
  // Redrawing the page would swallow the tap that ends the typing: the input's change event
  // fires as that tap starts, and the button under the finger would be gone by its end.
  function bkKeep(fn) {
    const id = bkPid(), s = bkState(id), r = bkShown(id, s);
    if (!r) return;
    fn(r.cards[r.idx], r, s);
    bkMark(s, r);
    bkStore(s, id);
    bkLive();
  }
  function bkLive() {
    const page = $('#view-rounds .bk-page');
    if (!page) return;
    const t = document.createElement('template');
    t.innerHTML = bkPage().html;
    $$('[data-live]', page).forEach((el) => {
      const nu = t.content.querySelector(`[data-live="${el.dataset.live}"]`);
      if (!nu) return;
      if (el.tagName === 'INPUT') { if (el !== document.activeElement && el.value !== nu.value) el.value = nu.value; }
      else if (el.innerHTML !== nu.innerHTML) el.innerHTML = nu.innerHTML;
    });
    $$('.bk-clubs [data-action]', page).forEach((b) => {
      const nu = t.content.querySelector(`.bk-clubs [data-action="${b.dataset.action}"][data-v="${CSS.escape(b.dataset.v)}"]`);
      if (nu) b.toggleAttribute('data-sug', nu.hasAttribute('data-sug'));
    });
  }
  // A tap on a drawing, in its own units.
  function bkTap(svg, e, W, H) {
    const b = svg.getBoundingClientRect();
    if (!b.width || !b.height) return null;
    return { x: (e.clientX - b.left) / b.width * W, y: (e.clientY - b.top) / b.height * H };
  }
  // The club to suggest off the tee (shown, not saved till he taps it): the one he hit off the
  // last tee before this hole, or the driver.
  function bkTeeClub(r, c) {
    const last = r.cards.slice(0, r.idx).reverse().find((x) => x.par >= 4 && x.tee && x.tee.club);
    return last ? { c: last.tee.club, n: last.n } : bkClubs().indexOf('Driver') >= 0 ? { c: 'Driver' } : null;
  }
  function bkSetDrive(c, r, to, x, yds) {
    const t = Object.assign({}, c.tee);
    t.to = to;
    t.x = C.isNum(x) ? x : null;
    if (yds !== undefined) { t.yds = yds; delete t.gps; }
    c.tee = t;
  }
  // Whether the hole was holed from off the putting surface: the approach, or a chip or bunker
  // shot after a missed green (0 putts).
  function bkHoledOut(c) {
    const a = c.app || {};
    return !!a.holed || (c.putts === 0 && !!a.to && a.to !== 'green' && (c.chips || 0) + (c.sand || 0) > 0);
  }
  // To another hole, on every card here together. A score left without its putts is mentioned: the
  // hole doesn't count until they're marked.
  function bkGo(i) {
    const team = bkTeam(), s = bkState(), r = bkCur(s), on = team.length ? team : r ? [{ id: playerId, name: tgName(playerId), s, r }] : [];
    if (!on.length) return;
    const at = on[0].r.cards[on[0].r.idx], late = on.filter((x) => bkNoPutts(x.r.cards[x.r.idx]));
    on.forEach((x) => { x.r.idx = bkClamp(i, 0, x.r.cards.length - 1); bkStore(x.s, x.id); });
    renderRounds();
    const p = $('.bk-page');
    if (p) p.scrollIntoView({ block: 'start' });
    if (late.length && at) toast(`Hole ${at.n} still needs ${on.length > 1 ? andList(late.map((x) => x.name + '’s')) : 'its'} putts`);
  }
  // A score said without its putts: the hole isn't finished.
  function bkNoPutts(c) { return !!c && C.isNum(BK.scoreOf(c)) && !C.isNum(c.putts); }
  // Everyone's round finished together: each card goes in its own player's stat book (one with
  // nothing marked is dropped), and the card with all of them opens.
  function bkFinishAll(team, quit) {
    const all = team[0].r.cards.length, n = team.map((x) => bkPlayed(x.r)), most = Math.max(...n);
    if (Math.min(...n) < all) {
      const late = [];
      team.forEach((x) => x.r.cards.filter(bkNoPutts).forEach((c) => late.push(`${x.name}’s hole ${c.n}`)));
      const few = n.some((k) => k && k < BK_MIN_HOLES) && all >= BK_MIN_HOLES ? ` A round of fewer than ${BK_MIN_HOLES} holes isn’t counted in the averages.` : '';
      if (!window.confirm(!most ? 'End this round? Nothing’s marked yet, so every card is deleted.' : `${quit ? 'End the round here' : 'Finish the round'} for everyone? Holes marked, of ${all}: ${andList(team.map((x, i) => `${x.name} ${n[i]}`))}.${late.length ? ` ${late.length > 1 ? 'These holes have' : 'This hole has'} a score but no putts, so ${late.length > 1 ? 'they don’t' : 'it doesn’t'} count: ${andList(late)}.` : ''}${few} The holes you’ve marked are kept.`)) return;
    }
    const kept = team.filter((x, i) => n[i]), group = team[0].r.group, mine = kept.find((x) => x.id === playerId);
    team.forEach((x) => { bkEnd(x.s, x.r); bkStore(x.s, x.id); });
    Object.assign(ui.book, { as: null, who: false, from: null, fam: kept.length && !(kept.length === 1 && mine) ? group : null, open: kept.length === 1 && mine ? mine.r.id : null });
    renderRounds();
    window.scrollTo(0, 0);
    bkSend(kept.map((x) => x.id), 'Saved to GitHub. Everyone’s cards will show on every phone.');
  }
  // Those players' cards on their way to their files now, said once when they're all there.
  function bkSend(ids, ok) {
    if (!ids.length || !ghReady()) return;
    rkRetry();
    rkTell = { ids, ok };
    syncRounds(false);
  }
  function bkFinish(quit) {
    const team = bkTeam();
    if (team.length > 1) { bkFinishAll(team, quit); return; }
    const s = bkState(), r = bkCur(s);
    if (!r) return;
    const n = bkPlayed(r), all = r.cards.length;
    if (!r.reopened && n < all) {
      const few = n < BK_MIN_HOLES && all >= BK_MIN_HOLES ? ` A round of fewer than ${BK_MIN_HOLES} holes isn’t counted in your averages.` : '';
      if (!window.confirm(!n ? 'End this round? Nothing’s marked yet, so it’s deleted.' : `${quit ? 'End the round here' : 'Finish the round'}? Only ${n} of ${all} holes are marked.${few} The holes you’ve marked are kept.`)) return;
    }
    if (bkPlayed(r)) ui.book.open = r.id;
    ui.book.who = false;
    if (r.reopened) ui.book.home = true;   // back from its card to the list, not to a round being played
    bkEnd(s, r);
    bkStore(s);
    renderRounds();
    window.scrollTo(0, 0);
    syncRounds(true);
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  const actions = {
    tab(b) {
      ui.tab = b.dataset.tab; ui.openTip = null; hideTip(); render();
      // Back to a round in progress: straight to the hole, as when it started (once its course is in).
      if (ui.tab === 'game' && gm) { gmScrollTop(); return; }
      window.scrollTo(0, 0);
      gmScrollOnLoad = ui.tab === 'game' && !ui.game.setup && (!!gmState().round || !!tgState().match);
    },
    player(b) { if (b.dataset.id !== playerId) switchPlayer(b.dataset.id); },
    'bk-kept'() { const r = bkCur(bkState()); ui.book.kept = r ? r.group || r.id : null; renderRounds(); },
    'bk-home'() { Object.assign(ui.book, { home: true, as: null, fam: null, from: null }); renderRounds(); window.scrollTo(0, 0); },
    'bk-resume'() { Object.assign(ui.book, { home: false, open: null, as: null, fam: null, from: null }); renderRounds(); bkScroll(); },
    // a round the others are playing on this phone: on one of their pages
    'bk-theirs'(b) { switchPlayer(b.dataset.id); ui.book.home = false; render(); bkScroll(); },
    // whose page of the hole: everyone's, or one player's (his name on everyone's page goes there too)
    'bk-as'(b) {
      const name = b.classList.contains('bk-said-n');
      ui.book.as = b.dataset.v || null;
      renderRounds();
      const t = name && $('.bk-tabs');
      if (t) t.scrollIntoView({ block: 'start' });
    },
    // everyone's page: his score, and then his putts. The number marked, tapped again, comes off;
    // the last button counts up.
    'bk-said'(b) {
      const id = b.dataset.id, v = b.dataset.v;
      let least = 0;
      if (bkEditFor(id, (c) => {
        const sc = BK.scoreOf(c), top = Math.max(1, c.par - 2) + 6, to = v !== 'more' ? +v : C.isNum(sc) && sc >= top ? Math.min(20, sc + 1) : top;
        if (v !== 'more' && sc === to) { BK.clearScore(c); return true; }
        least = BK.leastScore(c);
        return BK.setScore(c, to);
      })) return;
      if (least) toast(`${tgName(id)}’s own page has ${least} strokes marked on this hole already. Change them there first.`);
    },
    'bk-sput'(b) {
      const v = b.dataset.v;
      bkEditFor(b.dataset.id, (c) => {
        const room = Math.min(9, BK.scoreOf(c) - BK.leastScore(c));
        return BK.setPutts(c, v !== 'more' ? +v : c.putts >= 4 ? (c.putts < room ? c.putts + 1 : c.putts) : 4);
      });
    },
    // who's playing: picked in the setup, or once the round's going
    'bk-pick'(b) {
      const id = b.dataset.v, set = ui.book.set || (ui.book.set = { date: todayISO() }), who = new Set(bkWho(set));
      if (id === playerId) { toast(`These are ${playerName()}’s pages. For a round without ${playerName()}, start it from another player’s.`); return; }
      if (who.has(id)) who.delete(id); else who.add(id);
      set.who = [...who];
      bkFetchAll();
      renderRounds();
    },
    'bk-who'() {
      ui.book.who = !ui.book.who;
      renderRounds();
      const list = $('.bk-whos');
      if (list) list.scrollIntoView({ block: 'nearest' });
    },
    'bk-join'(b) { bkJoin(b.dataset.v); },
    // everyone's card, and one player's from it
    'bk-fam'(b) { Object.assign(ui.book, { fam: b.dataset.id, from: ui.book.open, open: null }); renderRounds(); window.scrollTo(0, 0); },
    'bk-fam-back'() {
      Object.assign(ui.book, { fam: null, open: ui.book.from || null, from: null });
      renderRounds();
      if (!ui.book.open && bkCur(bkState()) && !ui.book.home) bkScroll(); else window.scrollTo(0, 0);
    },
    'bk-card-of'(b) {
      const id = b.dataset.id, group = ui.book.fam, F = BK.together(group, bkBooks()), x = F && F.cards.find((q) => q.id === id);
      if (!x) return;
      if (bkTeam().some((q) => q.r.group === group)) { Object.assign(ui.book, { as: id, fam: null, from: null, home: false }); renderRounds(); bkScroll(); return; }
      if (id !== playerId) switchPlayer(id);
      Object.assign(ui.book, { fam: group, from: null, open: x.round.id, yards: false });
      renderRounds();
      window.scrollTo(0, 0);
    },
    'bk-fam-del'(b) {
      const F = BK.together(b.dataset.id, bkBooks());
      if (!F || !window.confirm(`Delete the round at ${F.name} on ${bkDate(F.date)} for ${andList(F.cards.map((x) => x.name))}?${ghReady() ? ' It’s deleted on every phone.' : ''} This can’t be undone.`)) return;
      F.cards.forEach((x) => { const s = bkState(x.id), r = bkRound(s, x.round.id); if (r) { bkDrop(x.id, s, r); bkStore(s, x.id); } });
      Object.assign(ui.book, { fam: null, from: null, open: null });
      renderRounds();
      window.scrollTo(0, 0);
      toast(F.cards.length > 1 ? 'The cards are deleted' : 'The card is deleted');
      bkSend(F.cards.map((x) => x.id), 'Deleted on every phone.');
    },
    'wy-open'() { wyOpen(); },
    'wy-close'() { ui.book.yards = false; renderRounds(); if (bkCur(bkState()) && !ui.book.home) bkScroll(); },
    'wy-dir'(b) { wySet({ dir: b.dataset.v }); renderRounds(); },
    'wy-mph'(b) { wySet({ mph: +b.dataset.v }); renderRounds(); },
    'wy-who'(b) { wySet({ who: b.dataset.v }); renderRounds(); },
    'bk-new'() { Object.assign(ui.book, { setup: true, set: { date: todayISO() }, open: null, fam: null, from: null }); renderRounds(); window.scrollTo(0, 0); },
    'bk-cancel'() { ui.book.setup = false; ui.book.set = null; renderRounds(); window.scrollTo(0, 0); },
    'bk-set'(b) {
      const set = Object.assign(ui.book.set || {}, { [b.dataset.k]: b.dataset.v });
      // another course or tees: their own rating and slope (his last round's there)
      if (b.dataset.k !== 'holes') { delete set.rating; delete set.slope; delete set.rated; }
      if (b.dataset.k === 'course') { delete set.tee; delete set.tees; }   // back to the tees each last played there
      if (b.dataset.k === 'tee' && set.tees) delete set.tees[playerId];
      ui.book.set = set;
      renderRounds();
    },
    'bk-start'() { bkStart(); },
    'bk-drive'(b, e) {
      const p = bkTap(b, e, BK_FW.w, BK_FW.h);
      if (!p) return;
      const x = bkClamp((p.x - BK_FW.w / 2) / (BK_FW.w / 2), -1, 1), yds = Math.round(bkClamp((BK_FW.tee - p.y) / ((BK_FW.tee - BK_FW.top) / BK_FW.yds), 0, BK_FW.yds) / 5) * 5;
      bkEdit((c, r) => bkSetDrive(c, r, BK.driveZone(x), x, c.tee && c.tee.gps ? undefined : yds));
    },
    'bk-tzone'(b) {
      const v = b.dataset.v;
      bkEdit((c, r) => {
        const t = c.tee || {};
        if (t.to === v) { c.tee = Object.assign({}, t, { to: null, x: null }); return; }
        bkSetDrive(c, r, v, v === 'left' ? -0.62 : v === 'right' ? 0.62 : v === 'fairway' ? 0 : null, v === 'short' ? null : undefined);
      });
    },
    'bk-sdrive'(b, e) {
      const p = bkTap(b, e, BK_FW.w, BK_FW.h);
      if (!p) return;
      const x = bkClamp((p.x - BK_FW.w / 2) / (BK_FW.w / 2), -1, 1), yds = Math.round(bkClamp((BK_FW.tee - p.y) / ((BK_FW.tee - BK_FW.top) / BK_FW.yds), 0, BK_FW.yds) / 5) * 5;
      bkEdit((c) => BK.setSec(c, Object.assign({ to: BK.driveZone(x), x }, c.sec && c.sec.gps ? {} : { yds })));
    },
    'bk-szone'(b) {
      const v = b.dataset.v;
      bkEdit((c) => {
        const t = c.sec || {};
        if (t.to === v) BK.setSec(c, { to: null, x: null });
        else BK.setSec(c, Object.assign({ to: v, x: v === 'left' ? -0.62 : v === 'right' ? 0.62 : v === 'fairway' ? 0 : null }, v === 'short' ? { yds: null, gps: null } : {}));
      });
    },
    'bk-sclub'(b) { bkEdit((c) => BK.setSec(c, { club: (c.sec || {}).club === b.dataset.v ? null : b.dataset.v })); },
    'bk-sgo'() { bkEdit((c) => BK.setSec(c, { go: !(c.sec && c.sec.go) })); },
    'bk-tclub'(b) { bkEdit((c) => { c.tee = Object.assign({}, c.tee, { club: (c.tee || {}).club === b.dataset.v ? null : b.dataset.v }); }); },
    'bk-tpen'(b) { bkEdit((c) => BK.setTeePen(c, b.dataset.v)); },
    'bk-gps'() { ui.book.gps = true; bkG.err = null; renderRounds(); },
    'bk-gps-off'() { ui.book.gps = false; bkG.mark = null; bkG.denied = false; bkGpsStop(); renderRounds(); },
    'bk-gps-retry'() { bkG.denied = false; bkG.err = null; renderRounds(); },
    'bk-gps-mark'() {
      const r = bkShown(bkPid(), bkState(bkPid())), f = bkGpsFresh();
      if (!r) return;
      if (!f || f.acc > BK_GPS_GOOD) { toast('Waiting for a good GPS fix'); return; }
      bkG.mark = { lat: f.lat, lon: f.lon, rid: r.id, n: r.cards[r.idx].n };
      renderRounds();
    },
    'bk-gps-save'(b) {
      const r = bkShown(bkPid(), bkState(bkPid())), f = bkGpsFresh(), m = bkG.mark, k = b.dataset.v;
      if (!r || !m) return;
      if (!f || f.acc > BK_GPS_GOOD) { toast('Waiting for a good GPS fix: hold the phone still a moment'); return; }
      const d = Math.round(BK.gpsYds(m, f));
      if (d < 5) { toast('You’re still at your mark: walk to the ball first'); return; }
      if (d > BK_GPS_MAX) { toast(`That’s ${d} yds: mark your ball again before the shot`); return; }
      bkG.mark = null;
      const c0 = r.cards[r.idx], tc = k === 'tee' && !(c0.tee && c0.tee.club) ? bkTeeClub(r, c0) : null, noClub = k === 'sec' && !(c0.sec && c0.sec.club);
      bkEdit((c) => { if (k === 'sec') BK.setSec(c, { yds: d, gps: 1 }); else c.tee = Object.assign({}, c.tee, { yds: d, gps: 1 }, tc ? { club: tc.c } : {}); });
      toast(`${k === 'sec' ? 'Second shot' : 'Drive'}: ${d} yds${tc ? ` with the ${tc.c}` : noClub ? ` · tap the club ${bkMine() ? 'you' : tgName(bkPid())} hit` : ''}`);
    },
    // a measured shot that's wrong: its yards go, so a tap on the drawing sets them again
    'bk-gps-clear'(b) {
      const k = b.dataset.v;
      bkEdit((c) => { if (k === 'sec') BK.setSec(c, { yds: null, gps: null }); else { const t = Object.assign({}, c.tee); t.yds = null; delete t.gps; c.tee = t; } });
    },
    'bk-gps-use'() {
      const y = bkGpsGreen();
      if (!y || !y.ok) return;
      bkEdit((c) => { c.app = Object.assign({}, c.app, { yds: Math.round(y.middle) }); });
    },
    'bk-ayds'(b) {
      const d = +b.dataset.d;
      bkEdit((c) => { const y = bkAppYds(c); c.app = Object.assign({}, c.app, { yds: Math.max(0, (C.isNum(y) ? y : c.par === 3 ? 150 : 140) + d) }); });
    },
    'bk-aclub'(b) { bkEdit((c) => { c.app = Object.assign({}, c.app, { club: (c.app || {}).club === b.dataset.v ? null : b.dataset.v }); }); },
    'bk-green'(b, e) {
      const p = bkTap(b, e, BK_GR.w, BK_GR.h);
      if (!p) return;
      const x = (p.x - BK_GR.cx) / BK_GR.rx, y = (BK_GR.cy - p.y) / BK_GR.ry;
      bkEdit((c) => BK.setGreen(c, BK.greenZone(x, y), x, y));
    },
    'bk-gside'(b) {
      const v = b.dataset.v, at = BK.SIDE_AT[v];
      if (!at) return;
      bkEdit((c) => {
        const a = c.app || {};
        if (a.to === v) { c.app = Object.assign({}, a, { to: null, x: null, y: null }); return; }
        BK.setGreen(c, v, at[0], at[1]);
      });
    },
    'bk-gzone'() {
      bkEdit((c) => {
        const a = c.app || {};
        if (a.to === 'green' && !a.holed) { c.app = Object.assign({}, a, { to: null, x: null, y: null }); return; }
        BK.setGreen(c, 'green', 0.25, -0.2);
      });
    },
    'bk-asand'() {
      bkEdit((c) => {
        const a = Object.assign({}, c.app);
        a.sand = !a.sand;
        a.holed = false;
        if (a.sand && (!a.to || a.to === 'green')) { a.to = 'miss'; a.x = null; a.y = null; }
        c.app = a;
        BK.setGreen(c, a.to, a.x, a.y);
        c.app.sand = a.sand;
        const mine = c.set || {};
        if (!mine.sand) c.sand = a.sand ? 1 : 0;
        if (!mine.chips) c.chips = a.sand ? 0 : a.to && a.to !== 'green' ? 1 : 0;
      });
    },
    // Holed: with a miss marked, the chip (or the bunker shot) after it went in; otherwise the
    // approach itself (a par 3's tee shot) did.
    'bk-holed'() {
      bkEdit((c) => {
        const a = c.app || {};
        if (bkHoledOut(c)) { c.app = Object.assign({}, a, { holed: false }); c.putts = null; return; }
        c.first = null;
        if (a.to && a.to !== 'green') {
          if (a.sand) c.sand = Math.max(1, c.sand || 0); else c.chips = Math.max(1, c.chips || 0);
          c.putts = 0;
          return;
        }
        BK.setGreen(c, 'green', 0, 0);
        c.app.holed = true;
        c.chips = 0;
        c.sand = 0;
        c.putts = 0;
      });
    },
    // tapping the putts marked again takes them off (the hole isn't marked then)
    'bk-putts'(b) {
      const v = +b.dataset.v;
      bkEdit((c) => {
        c.putts = c.putts === v ? null : v;
        if (!c.putts) c.first = null;
        if (c.app && c.app.holed && c.putts !== 0) c.app = Object.assign({}, c.app, { holed: false });
      });
    },
    'bk-first'(b) { const v = +b.dataset.v; bkEdit((c) => { c.first = c.first === v ? null : v; }); },
    'bk-step'(b) {
      const f = b.dataset.f, d = +b.dataset.d;
      bkEdit((c) => {
        if (f === 'score') { BK.stepScore(c, d); return; }
        c[f] = bkClamp((c[f] || 0) + d, f === 'pen' ? BK.teePen(c) : 0, 9);
        if (f === 'chips' || f === 'sand') c.set = Object.assign({}, c.set, { [f]: 1 });
      });
    },
    'bk-par'(b) { bkHoleFact((c) => BK.setPar(c, +b.dataset.v), true, true); },
    'bk-fix'() { ui.book.fix = !ui.book.fix; renderRounds(); },
    'bk-hole'(b) { bkGo(+b.dataset.i); },
    'bk-go'(b) { bkGo(+b.dataset.i); },
    'bk-finish'() { bkFinish(false); },
    'bk-quit'() { bkFinish(true); },
    'bk-done'() { bkFinish(true); },
    'bk-card'() {
      const r = bkCur(bkState()), team = bkTeam();
      if (!r) return;
      if (team.length > 1) Object.assign(ui.book, { fam: r.group, from: null }); else ui.book.open = r.id;
      renderRounds();
      window.scrollTo(0, 0);
    },
    'bk-open'(b) { Object.assign(ui.book, { open: b.dataset.id, fam: null, from: null }); renderRounds(); window.scrollTo(0, 0); },
    // the practice log's calendar: a range day opens that session in Stats, a round its card in Rounds
    'prog-day'(b) { ui.scope = b.dataset.id; ui.tab = 'stats'; ui.openTip = null; hideTip(); render(); window.scrollTo(0, 0); },
    'prog-round'(b) { Object.assign(ui.book, { open: b.dataset.id, fam: null, from: null, home: false, yards: false }); ui.tab = 'rounds'; ui.openTip = null; hideTip(); render(); window.scrollTo(0, 0); },
    'bk-back'() { ui.book.open = null; renderRounds(); if (bkCur(bkState()) && !ui.book.fam) bkScroll(); else window.scrollTo(0, 0); },
    'bk-edit'(b) {
      const s = bkState(), r = bkRound(s, b.dataset.id);
      if (!r) return;
      const cur = bkCur(s);
      // the round being played waits (s.back) and comes back when he's done; another finished one
      // open to change is finished again
      if (cur && cur !== r) { if (cur.reopened) { cur.done = true; delete cur.reopened; } else s.back = cur.id; }
      r.done = false;
      r.reopened = true;
      s.cur = r.id;
      bkStore(s);
      Object.assign(ui.book, { open: null, fam: null, from: null, as: null, home: false });
      renderRounds();
      bkScroll();
    },
    'bk-delete'(b) {
      const s = bkState(), r = bkRound(s, b.dataset.id);
      const mates = r && r.group ? bkMates(r, bkBooks()) : [];
      if (!r || !window.confirm(`Delete the round at ${r.name} on ${bkDate(r.date)}?${mates.length ? ` Only ${playerName()}’s card goes: ${andList(mates.map((x) => x + '’s'))} ${mates.length > 1 ? 'stay' : 'stays'}.` : ''}${ghReady() ? ' It’s deleted on every phone.' : ''} This can’t be undone.`)) return;
      bkDrop(playerId, s, r);
      bkStore(s);
      ui.book.open = null;
      renderRounds();
      window.scrollTo(0, 0);
      toast('Round deleted');
      syncRounds(true);
    },
    // whoever's cards are waiting, now: his own says how it went; the others' say so once they're all up
    'bk-sync'() {
      const ids = players.map((p) => p.id).filter(bkWaiting);
      if (ids.length === 1 && ids[0] === playerId) { rkRetry(); syncRounds(true); return; }
      bkSend(ids, `Saved to GitHub. ${ids.length > 1 ? 'The cards' : 'The card'} will show on every phone.`);
    },
    // a round's rating and slope, added or changed on its card (it goes up to the data file)
    'bk-rate-save'(b) {
      const s = bkState(), r = bkRound(s, b.dataset.id);
      if (!r) return;
      const v = bkRateRead(($('#bkRateR') || {}).value, ($('#bkRateS') || {}).value);
      if (!v) { toast('Check the course rating (40 to 85) and the slope (55 to 155)'); const i = $('#bkRateR'); if (i) i.focus(); return; }
      if (v.rating === null) { delete r.rating; delete r.slope; delete r.nines; }
      else {
        // each nine's own numbers when they're the course list's for its tees; numbers saved
        // again as they were keep the nines they had (a course re-rated since keeps old rounds')
        const same = r.rating === v.rating && r.slope === v.slope, card = r.course ? bkCardRate(r.course, r.tee, v.rating, v.slope) : null;
        r.rating = v.rating; r.slope = v.slope;
        if (card && card.nines) r.nines = card.nines; else if (!same) delete r.nines;
      }
      bkMark(s, r);
      bkStore(s);
      ui.book.rate = null;
      renderRounds();
      toast(v.rating === null ? 'Rating and slope taken off' : 'Saved');
    },
    'bk-rate-edit'(b) { ui.book.rate = b.dataset.id; renderRounds(); const i = $('#bkRateR'); if (i) i.focus(); },
    'bk-rate-cancel'() { ui.book.rate = null; renderRounds(); },
    // a copy in the data file's format (rounds and all), which Import JSON takes back
    'bk-export'() { download(exportName('.json'), JSON.stringify(exportObject(), null, 2), 'application/json'); },
    'disp-club'(b) { ui.dispClub = b.dataset.club; renderDispCard(); },
    'shape-club'(b) { ui.shapeClub = b.dataset.club; renderShapeCard(); },
    // his recent sessions pooled, with the card he was looking at brought back into view
    'shape-recent'() { ui.scope = 'all'; renderStats(); const c = $('#shapeCard'); if (c) c.scrollIntoView({ block: 'start' }); },
    'stat-club'(b) { ui.statClub = b.dataset.club; renderClubCard(); },
    // The replay updates in place, so a shot that's playing keeps playing.
    'rp-play'() { rpToggle(); },
    'rp-step'(b) {
      if (!rp) return;
      const go = rp.playing || rp.all;
      rp.past = [];
      rpShow(rp.idx + Number(b.dataset.d), go);
    },
    'rp-club'(b) {
      if (!rp) return;
      ui.rp.club = b.dataset.club;
      Object.assign(rp, { all: false, past: [] });
      $$('[data-action="rp-club"]', rp.card).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.club === ui.rp.club)));
      rpFilter();
      if (!rp.list.length && ui.rp.best) { ui.rp.best = false; rpFilter(); toast('No solid shots with that club to pick the best from'); }
      rpShow(0, false);
    },
    // Best 10 on or off: each club's best shots flying together, or every shot again.
    'rp-best'() {
      if (!rp) return;
      ui.rp.best = !ui.rp.best;
      Object.assign(rp, { all: false, past: [] });
      rp.bgs.clear();
      rpFilter();
      if (!rp.list.length) { ui.rp.best = false; rpFilter(); toast('No solid shots with that club to pick the best from'); }
      rpShow(0, false);
    },
    'rp-all'() {
      if (!rp) return;
      rp.all = !rp.all;
      rp.past = [];
      if (!rp.all) { rpControls(); return; }
      if (REDUCED) { rpAllAtOnce(); return; }
      rpShow(rp.idx >= rp.list.length - 1 ? 0 : rp.idx, true);
    },
    'rp-speed'() { ui.rp.speed = RP_SPEEDS[(RP_SPEEDS.indexOf(ui.rp.speed) + 1) % RP_SPEEDS.length]; rpControls(); },
    // A new camera picks up where the shot is, so it can change mid-flight.
    'rp-view'(b) {
      if (!rp) return;
      ui.rp.view = b.dataset.view;
      $$('[data-action="rp-view"]', rp.card).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.view === ui.rp.view)));
      rpDraw();
      rpLabel();
    },
    // ----- Game -----
    'gm-set'(b) {
      const st = gmState(), k = b.dataset.k, v = k === 'one' ? Number(b.dataset.v) : b.dataset.v;
      st.last = Object.assign(gmSettings(st, gmPools()), { [k]: v });
      gmStore(st);
      if (k === 'course') COURSES.prefetch(v);
      renderGame();
    },
    'gm-start'() { gmStartRound(); },
    'gp-open'() { ui.plan.open = true; gpRefresh(); },
    'gp-hole'(b) { Object.assign(ui.plan, { hole: +b.dataset.v, club: null, off: 0 }); gpRefresh(); },
    'gp-club'(b) { ui.plan.club = b.dataset.v; gpRefresh(); },
    'gp-aim'(b) {
      const d = +b.dataset.d;
      ui.plan.off = d ? gmClamp(Math.round(ui.plan.off + d), -GP_MAX_OFF, GP_MAX_OFF) : 0;
      const box = $('#gpBox .gp');
      if (!box || !gp) return;
      const set = gmSettings(gmState(), gmPools());
      gpDraw(box, set, gmCourse(set.course));
    },
    'gp-retry'() { gpMount(); },
    'gm-continue'() { Object.assign(ui.game, { setup: false, tg: false }); renderGame(); gmScrollTop(); },
    'tg-continue'() { Object.assign(ui.game, { setup: false, tg: true, card: false }); renderGame(); gmScrollTop(); },
    'tg-who'(b) {
      const t = tgState(), cur = tgPicked(t), id = b.dataset.v;
      if (!tgData(id)) return;
      const next = cur.indexOf(id) >= 0 ? cur.filter((x) => x !== id) : cur.concat(id);
      if (next.length > TG_MAX) { toast(`Up to ${TG_MAX} players`); return; }
      t.last = Object.assign({}, t.last, { players: next });
      tgStore(t);
      tgRefresh();
    },
    'tg-game'(b) { const t = tgState(); t.last = Object.assign({}, t.last, { game: b.dataset.v === 'skins' ? 'skins' : 'stroke' }); tgStore(t); tgRefresh(); },
    'tg-str'(b) {
      const t = tgState(), ids = tgPicked(t), id = b.dataset.v, k = ids.indexOf(id);
      if (k < 0) return;
      const set = gmSettings(gmState(), gmPools()), course = gmCourse(set.course), holes = gmHolesOf(set, course).length, now = tgStrokes(t, ids, set, course)[k];
      const next = gmClamp(now + Number(b.dataset.d), 0, Math.round(TG_MAX_STROKES * holes / 18));
      const strokes18 = Object.assign({}, tgSet18(t), { [id]: Math.min(TG_MAX_STROKES, Math.round(next * 18 / holes)) });
      t.last = Object.assign({}, t.last, { strokes18 });
      delete t.last.strokes;   // the old numbers, set before they counted for 18 holes
      tgStore(t);
      tgRefresh();
    },
    'tg-str-reset'() {
      const t = tgState();
      if (t.last) { t.last = Object.assign({}, t.last); delete t.last.strokes18; delete t.last.strokes; }
      tgStore(t);
      tgRefresh();
    },
    'tg-start'() { tgStart(); },
    'tg-go'() {
      const t = tgState(), m = tgMatch(t), cur = m && tgCurrent(m);
      if (!cur) return;
      m.ready = cur.id;
      tgStore(t);
      Object.assign(ui.game, { card: false, tg: true });
      renderGame();
      gmScrollTop();
    },
    'tg-next'() {
      const t = tgState(), m = tgMatch(t);
      if (!m || m.over || tgCurrent(m)) return;
      const h = tgSum(m).holes[m.hole];
      if (m.hole >= m.players[0].round.cards.length - 1) { tgSave(t, m); m.over = true; }
      else {
        if (h) m.order = GM.honourOf(m.order, h.gross);
        m.hole++;
        m.ready = null;
      }
      tgStore(t);
      Object.assign(ui.game, { card: false, tg: true });   // the results show even after a reload
      renderGame();
      if (m.over) window.scrollTo(0, 0); else gmScrollTop();
    },
    'tg-card'(b) {
      ui.game.card = !ui.game.card;
      const box = $('.tg-sc'), m = tgMatch(tgState());
      if (box && m) { box.innerHTML = ui.game.card ? tgCardHtml(m, tgSum(m)) : ''; box.hidden = !ui.game.card; }
      b.setAttribute('aria-expanded', String(ui.game.card));
    },
    'tg-quit'() { tgEnd(); },
    'tg-retry'() { tgTried.clear(); tgFetchAll(); setTimeout(() => { if (ui.tab === 'game' && !gm) renderGame(); }, 1500); renderGame(); },
    'tg-again'() {
      const t = tgState();
      t.match = null;
      tgStore(t);
      Object.assign(ui.game, { setup: true, card: false, tg: null });
      renderGame();
      window.scrollTo(0, 0);
    },
    'gm-new'() { Object.assign(ui.game, { setup: true, tg: null }); gmStop(); renderGame(); window.scrollTo(0, 0); },
    'gm-erase'() {
      if (!window.confirm(`Erase all of ${playerName()}’s rounds on this phone? The round in progress and every past round are deleted.`)) return;
      const st = gmState();
      delete st.round; st.history = [];
      gmStop(); gmStore(st);
      Object.assign(ui.game, { setup: false, card: false });
      renderGame(); window.scrollTo(0, 0);
      toast('Rounds erased');
    },
    'gm-quit'() { gmEndRound(); },
    'gm-card'(b) {
      ui.game.card = !ui.game.card;
      const box = $('.gm-scorecard');
      let html = '';
      if (gm && gm.who) { const m = tgMatch(gm.st); html = m ? tgCardHtml(m, tgSum(m)) : ''; }
      else { const r = gmRound(gm ? gm.st : gmState()); html = r ? gmScorecardHtml(r) : ''; }
      if (box) { box.innerHTML = ui.game.card ? html : ''; box.hidden = !ui.game.card; }
      b.setAttribute('aria-expanded', String(ui.game.card));
    },
    'gm-club'(b) {
      if (!gm || gm.busy || gmSwinging()) return;
      // A spot he picked stays picked: he chooses the target, then the club for it.
      const wasPutter = gm.club === 'Putter';
      gm.club = b.dataset.club;
      if (gm.shot && !GM.shotFits(gm.shot, gm.club)) gm.shot = null;
      if (wasPutter || gm.club === 'Putter') gm.aim = null;
      gm.phase = gm.club === 'Putter' ? 'putt' : 'aim';
      gmView();
      gmControls();
      gmClipWarm();
      gmDraw();
    },
    'gm-mode'(b) {
      if (!gm || gm.busy || b.dataset.v === gm.round.mode || !GM_MODE_OK[b.dataset.v] || gmSwinging()) return;
      gm.round.mode = b.dataset.v;
      gmStore(gm.st);
      if (gm.club !== 'Putter' && gmClubs().indexOf(gm.club) < 0) { gm.club = gmSuggest(); gm.aim = null; }
      gmControls();
      gmDraw();
    },
    'gm-nudge'(b) {
      if (!gm || gm.phase !== 'aim' || gm.busy || gmSwinging()) return;
      const a = gmAimPoint(), hd = GM.headingTo(gm.ball, a);
      gm.aim = FL.offsetPoint(a.x, a.z, hd, 0, GM_NUDGE * Number(b.dataset.d));
      gmAimText();
      gmDraw();
    },
    // From behind the ball, or from above: whichever he picks stays for the round, and the next.
    'gm-look'() {
      if (!gm || !gm.g3 || gm.phase !== 'aim' || gm.busy || gmSwinging()) return;
      gm.st.look = gm.st.look === 'map' ? 'ball' : 'map';
      gmStore(gm.st);
      gmFade();
      gm.face = null;
      gmControls();
      gmDraw();
    },
    'gm-dir'(b) {
      ui.game.dir = ui.game.dir === b.dataset.dir ? null : b.dataset.dir;
      $$('[data-action="gm-dir"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.dir === ui.game.dir)));
    },
    'gm-live'() { if (gm && !gm.busy && gm.phase === 'aim') gmLiveShot(); },
    'lv-share'() { lvShare(); },
    'lv-stop'() { lvOff(); },
    'lv-pause'() { if (!lvOn()) return; lv.reader.pause(!lv.reader.paused()); lv.queued = null; lvRender(); },
    'lv-mark'() { lvMarkOpen(); },
    'lv-mark-cancel'() { lvMarkClose(); lvRender(); },
    'lv-mark-done'() { lvMarkDone(); },
    'lv-mark-still'() {
      const m = lv && lv.mark, st = m && lv.reader.still();
      if (!st) return;
      m.still = st;
      Object.keys(m.boxes).forEach(lvMarkRead);
      lvMarkDraw();
    },
    'lv-mark-clear'() {
      const m = lv && lv.mark;
      if (!m) return;
      delete m.boxes[m.pick];
      delete m.reads[m.pick];
      lvMarkChips();
      lvMarkDraw();
    },
    'lv-pick'(b) {
      const m = lv && lv.mark;
      if (!m || !LIVE.FIELD[b.dataset.id]) return;
      m.pick = b.dataset.id;
      lvMarkChips();
      lvMarkDraw();
    },
    'lv-unit'(b) {
      const m = lv && lv.mark;
      if (!m || LIVE.FIELD[m.pick].units.indexOf(b.dataset.u) < 0) return;
      m.units[m.pick] = b.dataset.u;
      lvMarkRead(m.pick);
      lvMarkChips();
    },
    'gm-tapin'() { if (gm && !gm.busy && gm.phase === 'putt') gmPutt(GM.dist(gm.ball, gm.pin) * 3, { holed: true, along: 0, side: 0 }); },
    'gm-skip'() { if (gm && gm.intro) gm.intro.end(); else if (gm && gm.clip) gm.clip.end(); else if (gm && gm.fl) gm.fl.end(); },
    'gm-shot'(b) {
      if (!gm || gm.busy || gmSwinging()) return;
      gmShotOptions();
      const type = b.dataset.type, want = GM.clubForShot(type, gm.pools, gm.club, gm.shotCtx);
      gm.shot = type;   // the aim he picked stays: the shape and the aim are both his to choose
      if (want !== gm.club && gm.pools[want]) { gm.club = want; gmView(); }
      gmControls();
      gmDraw();
    },
    'gm-motion'() {
      if (!gm || gm.busy || gmSwinging()) return;
      if (gmMo && gmMo.on) { gmMotionStop(); return; }
      if (ui.game.motionOk) { gmMotionStart(); return; }
      gmMo = { ask: true };
      gmControls();
    },
    'gm-motion-arm'() {
      if (!gm || gm.busy || !gmMo || !gmMo.on) return;
      if (gmMotionArmed()) { gmMo.word = ''; gmMotionIdle(''); return; }  // Cancel
      gmMotionArm();
    },
    'gm-motion-go'() {
      if (!gm || gm.busy || gmSwinging()) return;
      gmBeepInit();  // sound has to be switched on in the tap itself
      ui.game.motionOk = true;
      gmMotionStart(true);
    },
    'gm-motion-no'() {
      gmMo = null;
      if (gm) gmControls();
    },
    'gm-practice'(b) {
      if (!gm || gm.busy || gmSwinging()) return;
      ui.game.practice = !ui.game.practice;
      b.setAttribute('aria-pressed', String(ui.game.practice));
      if (gm.pad) { gm.pad.word = ''; gmPadText(); }
    },
    'gm-next'() {
      if (!gm) return;
      // A game together: the phone goes to the next player, or everyone's scores for the hole.
      if (gm.who) {
        const t = gm.st, m = tgMatch(t);
        if (m) m.ready = null;
        gmStore(t);
        gmStop();
        Object.assign(ui.game, { card: false, tg: true });
        renderGame();
        gmScrollTop();
        return;
      }
      const r = gm.round;
      if (r.idx < r.cards.length - 1) r.idx++;
      gmStore(gm.st);
      Object.assign(ui.game, { card: false, tg: false });   // a finished round alone shows its summary, not a game together
      renderGame();
      gmScrollTop();
    },
    'gm-pickup'() {
      if (!gm || gm.busy || gm.card.done) return;
      if (!window.confirm(`Pick up on this hole? It counts as double par (${GM.MAX_OVER * gm.card.par}).`)) return;
      if (gm.meter && gm.meter.raf) cancelAnimationFrame(gm.meter.raf);
      const r = gm.round, card = gm.card;
      Object.assign(card, { done: true, picked: true, score: GM.MAX_OVER * card.par });
      r.ball = null;
      if (r.cards.every((c) => c.done)) gmFinish(r);
      gmStore(gm.st);
      gm.phase = 'holed';
      gmMsg('Picked up', `Double par: ${card.score} on hole ${card.n}.`, '', '');
      gmView();
      gmControls();
      gmDraw();
    },
    'focus-club'(b) {
      ui.statClub = b.dataset.club; renderClubCard();
      const sec = $('#clubSection'); if (sec) sec.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    },
    'goals-edit'() { ui.goalsEdit = true; renderGoals(); const t = $('#goalText'); if (t) t.focus(); },
    'goals-close'() { ui.goalsEdit = false; renderGoals(); },
    'goals-all'() { ui.goalsAll = !ui.goalsAll; renderGoals(); },
    'goal-src'(b) {
      // Update in place so a half-typed goal isn't lost.
      ui.goalSrc = b.dataset.src;
      $$('[data-action="goal-src"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.src === ui.goalSrc)));
    },
    'goal-add'() { addGoal(); },
    'art-step'(b) {
      const st = artBox(b);
      if (!st) return;
      if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
      st.playing = false;
      artShow(st, +b.dataset.i);
      artPlayButton(st);
    },
    'art-play'(b) {
      const st = artBox(b);
      if (!st) return;
      st.playing = !st.playing;
      st.next = performance.now() + 400;
      artPlayButton(st);
    },
    'play-video'(b) {
      const id = b.dataset.id;
      if (!/^[\w-]{11}$/.test(id || '')) return;
      const f = document.createElement('iframe');
      f.className = 'vid-frame';
      f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
      f.title = (b.getAttribute('aria-label') || 'Coach’s video').replace(/^Play the coach’s video: /, '');
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      b.replaceWith(f);
    },
    'practice-club'(b) {
      ui.practiceClub = b.dataset.club; ui.check = {}; savePractice(true); renderTips();
      const card = $('#practiceCard'); if (card) card.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    },
    'check-dir'(b) {
      // Update in place so typed numbers stay put.
      ui.check = Object.assign({}, ui.check, { dir: ui.check && ui.check.dir === b.dataset.dir ? null : b.dataset.dir, checked: false });
      $$('[data-action="check-dir"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.dir === ui.check.dir)));
      savePractice(true);
    },
    'check-unit'(b) {
      // in place, like Left and Right: Toptracer's range screen shows feet; Rapsodo and Toptracer's games, yards
      ui.check = Object.assign({}, ui.check, { unit: b.dataset.v === 'yds' ? 'yds' : 'ft', checked: false });
      $$('[data-action="check-unit"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === ui.check.unit)));
      const l = $('label[for="ckOff"]'); if (l) l.textContent = `Offline (${ui.check.unit})`;
      savePractice(true);
    },
    'check-shot'() { runCheck(); },
    'check-clear'() { ui.check = {}; savePractice(true); renderTips(); const f = $('#ckCarry'); if (f) f.focus(); },
    'gh-retry'() { ghError = ''; syncGoals(); },
    'reload-data'(b) { b.disabled = true; b.textContent = 'Trying again…'; fetchBundle(); },
    'open-gh'() {
      ui.tab = 'sessions'; ui.sessionsView = 'data'; ui.sessionId = null; ui.goalsEdit = false; render();
      const c = $('#ghCard'); if (c) c.scrollIntoView({ block: 'start' });
    },
    async 'gh-connect'(b) {
      const input = $('#ghTokenInput');
      const token = input ? input.value.trim() : '';
      if (!token) { toast('Paste the GitHub key first'); if (input) input.focus(); return; }
      const say = (t) => { const m = $('#ghKeyMsg'); if (m) { m.textContent = t; m.hidden = !t; } };
      say('');
      b.disabled = true; b.textContent = 'Checking the key…';
      try {
        await ghGetFile(playerInfo().file, token); // it can read the file,
        await ghCanWrite(token);                   // and save to the repo (without making a commit)
        try { localStorage.setItem(GH_TOKEN, token); } catch (e) { throw new Error('storage'); }
        keepStorage();
        ghError = '';
        // From a setup link in iPhone Safari: the app on the home screen keeps its own storage,
        // so the card says how to give it the key too.
        ui.ghCopyHint = !!setupKey && navigator.standalone === false && navigator.maxTouchPoints > 0;
        setupKey = null;
        toast('Key saved. Goals and rounds on this phone now save to GitHub.');
        renderSessions(); renderGoals();
        syncGoals();
        syncRounds(true);
      } catch (e) {
        const t = e.message === 'storage' ? 'This browser won’t save the key (private mode?).' : ghKeyText(e);
        say(t.replace(/&amp;/g, '&'));
        toast(e && e.readOnly ? 'This key can’t save to the repo yet' : t.replace(/&amp;/g, '&'));
        b.disabled = false; b.textContent = 'Save key on this phone';
      }
    },
    'gh-disconnect'() {
      if (!confirm('Remove the GitHub key from this phone? Goals and rounds added here will stay on this phone until a key is added again.')) return;
      try { localStorage.removeItem(GH_TOKEN); } catch (e) { /* ignore */ }
      leaveData();
      toast('Key removed from this phone');
      renderSessions(); renderGoals();
    },
    'gh-share'() {
      shareUntil = Date.now() + SHARE_MS;
      clearTimeout(shareTimer); shareTimer = setTimeout(hideShare, SHARE_MS);
      renderGhCard();
      const hide = $('#ghShare [data-action="gh-share-hide"]'); if (hide) hide.focus({ preventScroll: true });
      const p = $('#ghShare'); if (p) p.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
    },
    'gh-share-hide'() { hideShare(); const b = $('#ghCard [data-action="gh-share"]'); if (b) b.focus({ preventScroll: true }); },
    async 'gh-share-copy'() {
      if (!sharing()) return;
      try { await navigator.clipboard.writeText(shareLink()); toast('Link copied. Open it on the computer; don’t text or email it.'); } catch (e) { toast('This browser won’t copy it. Scan the code instead.'); }
    },
    async 'gh-copy-key'() {
      try { await navigator.clipboard.writeText(ghToken()); toast('Key copied. Open the tracker from your home screen and paste it in Data & backup.'); } catch (e) { toast('This browser won’t copy it.'); }
    },
    'gh-setup-skip'() { setupKey = null; renderGhCard(); toast('The key from the setup code wasn’t saved.'); },
    'goal-done'(b) { setGoalDone(b.dataset.id); },
    'goal-open'(b) { openGoal(b.dataset.id); },
    // an idea fills in the box, so he can change its number before adding it
    'goal-idea'(b) { const t = $('#goalText'); if (t) { t.value = b.dataset.text; $('#goalHint').innerHTML = goalHint(t.value); } },
    'goal-remove'(b) { removeGoal(b.dataset.id); },
    'practice-view'(b) {
      ui.practiceView = b.dataset.view; ui.openTip = null; hideTip(); savePractice(); renderTips();
      const hero = $('#view-tips .hero');
      if (hero && hero.getBoundingClientRect().top < 0) hero.scrollIntoView({ block: 'start' });
    },
    // ----- The live swing tracker -----
    'lt-open'() { ltOpen(); },
    'lt-go'() { ltGo(); },
    // one of the three on the first page; the next one along from the button on the camera's
    'lt-sound'(b) {
      const all = LT_SOUNDS.map((x) => x[0]);
      lt.sound = b.dataset.v || all[(all.indexOf(lt.sound) + 1) % all.length];
      ltSave({ sound: lt.sound });
      ltAudio();
      if (b.dataset.v) {
        $$('#ltSetup [data-action="lt-sound"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === lt.sound)));
        $('#ltSoundH').textContent = ltSoundSay();
      } else ltSndPaint();
      if (lt.sound === 'voice') ltVoice('Like this.'); else ltBeep(1);
    },
    'lt-flip'() { lt.cam = lt.cam === 'user' ? 'environment' : 'user'; ltSave({ cam: lt.cam }); return ltCamera(); },
    'lt-again'(b) { return b.dataset.v === 'cam' ? ltCamera() : ltEngine(); },
    'lt-live'() { ltShow(null); },
    'lt-swing'(b) { const s = lt.swings.find((x) => x.n === +b.dataset.n); if (s) ltShow(s); },
    'lt-more'() { const s = lt.show; if (!s) return; fvSheet('ltswing'); return ltStills(s); },
    'lt-pic'() {
      const s = lt.show, title = `${playerName()}: swing`, sub = `${C.fmtDate(todayISO())} · ${ltVerdict(s)}`, slow = s.m.slow, box = ltBox(s, 0.6);
      const still = (k) => ltStill(s, s.sw[k]).then((o) => { const c = document.createElement('canvas'); c.width = 540; c.height = Math.round(540 * box.h / box.w); ltDraw(c.getContext('2d'), c.width, Object.assign(o, { box, u: 2, bare: true })); return c; });
      return fvMakePic([{ p: { w: box.w, h: box.h }, sw: s.sw, tempo: slow ? 'Slow swing' : TRACK.ratio(s.m), times: TRACK.tempoTimes(s.m), still, title, sub }], `swing-${playerId}-${todayISO()}-${s.n}.jpg`, `${title}, ${sub}: the start, the top, impact and the finish, with lines on the body`, () => {});
    },
    // one that shouldn't count: someone else's, or a swish of the club
    'lt-drop'() {
      const s = lt.show;
      fvSheet('');
      if (!s) return;
      lt.swings = lt.swings.filter((x) => x !== s);
      ltNumbers();
      ltShow(null);
      toast(`Swing ${s.n} left out`);
    },
    'lt-done'() { lt.gone = true; fvLeave(); },
    'lt-drill'(b) { lt.gone = true; lt.next = { goto: b.dataset.goto, drill: b.dataset.drill }; fvLeave(); },
    // ----- Swing videos: the one that's open, and two side by side -----
    'fv-pick'() { $('#fvFile').click(); },
    'fv-kept'(b) { fvOpenKept(b.dataset.id); },
    'fv-all'() { fvAllShown = true; fvCardPaint(); },
    'fv-close'() { fvLeave(); },
    'fv-drop'() { fv.gone = true; fvLeave(); },
    'fv-sheet'(b) { fvSheet(b.dataset.v); },
    'fv-mode'(b) {
      if (!fv.ready || fv.mode === b.dataset.v) return;
      Object.assign(fv, { mode: b.dataset.v, tool: null, mom: null, cap: b.dataset.v === 'lines' && !fvCur().lines.length ? 'Pick what to draw, then drag on the picture. Or tap Checks for the lines coaches use.' : '' });
      fv.p.sel = -1;
      fvPaint();
    },
    'fv-cap'() { fv.cap = ''; fvPaint(); },
    'fv-fit'() { fv.p.z = { k: 1, x: 0, y: 0 }; vpPlace(fv.p); },
    'fv-speed'() {
      fvSpeed = FV_SPEEDS[(FV_SPEEDS.findIndex((x) => x[0] === fvSpeed) + 1) % FV_SPEEDS.length][0];
      if (fv.playing) fv.p.v.playbackRate = fvSpeed;
      fvPaint();
    },
    // (held down, it's been stepping already: letting go isn't another)
    'fv-step'(b) { if (b.dataset.held) { delete b.dataset.held; return; } (fv ? fvStep : duoStep)(+b.dataset.v); },
    'fv-play'() { if (!fv.ready) return; if (fv.playing) fvPause(); else fvPlay(); },
    // just this swing, round and round, or the whole video
    'fv-range'() {
      fv.only = !fv.only;
      const [a, b] = fvSpan(), t = fv.p.times[fv.i];
      if (t < a || t > b) fvGo(fvAtFrame(fvCur().marks.start));
      fvPaint();
    },
    // a moment not marked yet is marked here; one that is, gone to
    'fv-mom'(b) {
      const k = b.dataset.v, s = fvCur();
      fvPause();
      if (!SWING.has(s.marks, k)) { fvMark(k); return; }
      fvGo(fvAtFrame(s.marks[k]));
      fv.mom = k;
      fvPaint();
    },
    'fv-move'() { if (fv.mom) fvMark(fv.mom); },
    'fv-strike'(b) { fvStrike(+b.dataset.v); },
    'fv-kind'(b) {
      const s = fvCur(), i = fv.p.sel;
      fv.kind = b.dataset.v;
      if (!s.lines[i]) { fvPaint(); return; }
      fvStack();
      fvLines(s.lines.map((m, j) => (j === i ? Object.assign({}, m, { kind: fv.kind }) : m)), i);
    },
    'fv-undo'() { const s = fvCur(); if (s.undo.length) fvLines(JSON.parse(s.undo.pop()), -1); },
    'fv-del'() { const s = fvCur(), i = fv.p.sel; if (!s.lines.length) return; fvStack(); fvLines(s.lines[i] ? s.lines.filter((m, j) => j !== i) : [], -1); },
    'fv-tool'(b) {
      fvPause();
      fv.tool = fv.tool === b.dataset.v ? null : b.dataset.v;
      fv.cap = fv.tool ? FV_DRAW[fv.tool] : '';
      fv.p.sel = -1;
      fvPaint();
    },
    // a check's lines, put on at the start of the swing for him to move into place
    'fv-check'(b) {
      const c = SWING.check(b.dataset.v), s = fvCur(), had = s.lines.findIndex((m) => m.check === c.id);
      fvSheet('');
      Object.assign(fv, { mode: 'lines', tool: null, cap: c.put + ' ' + c.look });
      if (SWING.has(s.marks, 'start')) fvGo(fvAtFrame(s.marks.start));
      if (had >= 0) { fv.p.sel = had; fvPaint(); return; }
      fvStack();
      fvLines(s.lines.concat(SWING.checkMarks(c.id, fv.p.w, fv.p.h, tgHand(playerId) === 'L')), s.lines.length);
    },
    'fv-slow'(b) { const s = fvCur(); s.slow = +b.dataset.v; s.slowSet = true; fvChanged(); fvPaint(); fvSheet('tempo'); },
    'fv-pic'() {
      const s = fvCur(), k = s.kept, at = k || fvFilmed(), was = fv.i, title = `${playerName()}: ${k && k.club ? C.clubName(k.club, data.clubs) : 'swing'}`;
      return fvMakePic([{ p: fv.p, marks: s.marks, slow: s.slow, lines: s.lines, fps: fv.p.fps, title, sub: fvSub(at) }], `swing-${playerId}-${at.date}.jpg`, `${title}, ${fvSub(at)}: the start, the top, impact and the finish, with a tempo of ${SWING.tempoTitle(SWING.tempo(s.marks, s.slow, fv.p.fps))}`, () => fvGo(was));
    },
    'fv-duo'() { const id = fvCur().kept.id; fvShut(); duoOpen(id); },
    // another swing in the same video: at the next strike it heard that he hasn't marked, or from here
    'fv-another'() {
      fvSheet('');
      const free = fv.heard.findIndex((h) => !fv.swings.some((s) => SWING.has(s.marks, 'hit') && Math.abs(s.marks.hit - h.t) < 0.7 * s.slow));
      if (free >= 0) fvStrike(free); else fvSwing(-1, fv.p.times[fv.i]);
    },
    'fv-view'(b) { const f = fvForm(); f.view = f.view === b.dataset.v ? '' : b.dataset.v; $$('.fv-views button', fv.el).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === f.view))); },
    'fv-save'() { return fvSave(); },
    'fv-delete'() { if (window.confirm('Delete this swing from this phone? Its video goes too, unless you’ve kept another swing from it.')) return fvDelete(); },
    'fv-share'() { const pic = fvOn().pic; navigator.share({ files: [pic.file] }).catch(() => { /* he changed his mind */ }); },
    'fv-savepic'() { const pic = fvOn().pic; download(pic.name, pic.blob, 'image/jpeg'); },
    'duo-open'() { duoOpen(); },
    'duo-play'() { if (duo.playing) duoPause(); else duoPlay(); },
    'duo-speed'() {
      fvSpeed = FV_SPEEDS[(FV_SPEEDS.findIndex((x) => x[0] === fvSpeed) + 1) % FV_SPEEDS.length][0];
      const on = duo.playing;
      duoPause(true);
      duoPaint();
      if (on) duoPlay();
    },
    'duo-how'(b) { duoPause(true); duo.how = b.dataset.v; duoPaint(); duoGo(duo.i); },
    'duo-flip'() { const x = duo.s[1]; if (x) { x.p.flip = !x.p.flip; duoPaint(); } },
    'duo-pic'() {
      if (!duo.ready) return;
      const was = duo.i, names = duo.s.map((x) => fvName(x.rec) + ', ' + C.fmtDate(x.rec.date));
      return fvMakePic(duo.s.map((x) => ({ p: x.p, marks: x.rec.marks, slow: x.rec.slow, lines: x.rec.lines || [], fps: x.rec.fps, flip: x.p.flip, title: `${playerName()}: ${fvName(x.rec)}`, sub: fvSub(x.rec) })), `swings-${playerId}.jpg`, `Two swings, one over the other: ${names.join(' and ')}, each at the start, the top, impact and the finish`, () => duoGo(was));
    },
    'rv-frame'(b) {
      const r = reviewById(b.dataset.id), i = +b.dataset.i;
      if (!r || !(i >= 0 && i < r.frames.length)) return;
      ui.rvFrame[r.id] = i;
      const box = $(`.rv-viewer[data-review="${r.id}"]`);
      if (box) box.innerHTML = rvFrameHtml(r, i);
      const t = box && box.querySelector(`.rv-thumb[data-i="${i}"]`);
      if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    'rv-marks'() {
      ui.rvMarks = !ui.rvMarks;
      $$('.rv-media').forEach((m) => m.classList.toggle('clean', !ui.rvMarks));
      $$('[data-action="rv-marks"]').forEach((x) => { x.setAttribute('aria-pressed', String(ui.rvMarks)); x.textContent = ui.rvMarks ? 'Hide the lines' : 'Show the lines'; });
    },
    'goto-tip'(b) {
      ui.tab = 'tips'; ui.practiceView = 'drills'; ui.openTip = b.dataset.goto; hideTip(); savePractice(); render();
      const m = /^([\w-]+):(\d+)$/.exec(b.dataset.drill || '');
      const d = (m && document.getElementById(`drill-${m[1]}-${m[2]}`)) || (/^[\w-]+$/.test(b.dataset.goto || '') && $(`details[data-focus="${b.dataset.goto}"]`));
      if (d) d.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
    },
    'prog-club'(b) { ui.progClub = b.dataset.club; renderProgress(); },
    // a club in Every club: its trend chart, just below, comes into view
    'prog-trend'(b) { ui.progClub = b.dataset.club; renderProgress(); const c = $('#progTrendCard'); if (c) c.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' }); },
    'prog-cmp'(b) { ui.progCmp = b.dataset.cmp; renderProgress(); },
    // the carry gapping card alone is drawn again, so the rest of Stats stays as it is
    'lz-club'(b) {
      ui.lzClub = b.dataset.club;
      const box = $('#gapCard');
      if (!box || !statsCtx) return;
      box.innerHTML = gapCardHtml();
      drawGapChart(measureCharts({ g: '#gapChart' }).g);
    },
    'gap-view'(b) {
      ui.gapView = b.dataset.view;
      const box = $('#gapCard');
      if (!box || !statsCtx) return;
      box.innerHTML = gapCardHtml();
      drawGapChart(measureCharts({ g: '#gapChart' }).g);
    },
    'goto-notes'(b) { Object.assign(ui, { tab: 'sessions', sessionsView: 'list', sessionId: b.dataset.id, editNotes: true, addMode: null }); render(); window.scrollTo(0, 0); },
    // the range plan
    'pl-open'() { Object.assign(ui.trip, { open: true, done: null, ending: false, clubs: false }); plShow(); },
    'pl-close'() {
      Object.assign(ui.trip, { open: false, done: null, ending: false });
      renderTips();
      window.scrollTo(0, 0);
      const row = $('#view-tips .pl-row'); if (row) row.focus({ preventScroll: true });
    },
    'pl-size'(b) { plPick((st) => { st.size = +b.dataset.n; }); },
    'pl-start'() {
      const st = plState(), steps = PLAN.stepsOf(plBuild(st, practiceClubs())), t = plClock();
      if (!steps.length) return;
      steps[0].from = t;
      Object.assign(st, { club: '', wedge: '', now: { id: `plan-${todayISO()}-${t.replace(/:/g, '')}`, date: todayISO(), steps, at: 0, tapped: Date.now() } });
      plTapped = Date.now();
      plStore(st);
      plShow();
    },
    'pl-next'() { plStep('next'); },
    'pl-back'() { plStep('back'); },
    'pl-skip'() { plStep('skip'); },
    'pl-end'() { ui.trip.ending = true; renderTips(); const c = $('#plEnd'); if (c) { c.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' }); c.focus({ preventScroll: true }); } },
    'pl-keep'() { ui.trip.ending = false; plShow(); },
    'pl-finish'() {
      const st = plState();
      if (!st.now) { plShow(); return; }
      const s = st.now.steps[st.now.at];
      if (plSpent(s) >= PL_QUICK) s.to = plClock(); else delete s.from;
      plOver(st);
    },
    'pl-drop'() {
      const st = plState();
      st.now = null;
      plStore(st);
      Object.assign(ui.trip, { ending: false, done: null });
      plShow();
      toast('The plan wasn’t kept');
    },
    'pl-photos'() { const p = ui.trip.open && ui.trip.done ? data.plans.find((x) => x.id === ui.trip.done) : plWaiting(); picPick(p ? p.date : ''); },
    async 'pl-copy'() {
      const p = data.plans.find((x) => x.id === ui.trip.done);
      if (!p) return;
      try { await navigator.clipboard.writeText(plText(p)); toast('Times copied. Paste them into your message.'); } catch (e) { toast('This browser won’t copy them.'); }
    },
    'pl-sync'() { seError = ''; syncSessions(true); },
    'yr-year'(b) { ui.year = +b.dataset.v; yrPaint(); },
    'yr-make'(b) { b.disabled = true; b.textContent = 'Making the picture…'; return yrMake(); },
    'yr-share'() { navigator.share({ files: [yrPic.file] }).catch(() => { /* he changed his mind */ }); },
    'yr-save'() { download(yrPic.name, yrPic.blob, 'image/png'); },
    'sg-open'(b) {
      ui.tab = 'tips'; ui.practiceView = 'short'; hideTip(); savePractice(); render();
      const box = $('#sg-' + b.dataset.test);
      if (box) box.scrollIntoView({ block: 'start' });
    },
    // (the browser opens or closes it just after this tap)
    'sg-fold'(b) { ui.sgFold[b.dataset.test + ':' + b.dataset.v] = !b.parentElement.open; },
    'sg-start'(b) { const k = b.dataset.test, st = sgState(); st[k] = { where: st.last[k], got: {}, tapped: Date.now() }; sgStore(st); sgPaint(k, true); },
    'sg-where'(b) { sgRunning(b.dataset.test, (r) => { r.where = b.dataset.v; }); },
    'sg-got'(b) {
      // tapping the marked number takes it off
      sgRunning(b.dataset.test, (r) => { const s = +b.dataset.spot, v = +b.dataset.v; if (r.got[s] === v) delete r.got[s]; else r.got[s] = v; r.tapped = Date.now(); });
    },
    'sg-save'(b) { sgSave(b.dataset.test); },
    'sg-drop'(b) {
      const k = b.dataset.test, st = sgState();
      if (st[k] && Object.keys(st[k].got).length && !confirm('Throw this test away? What you’ve marked isn’t kept.')) return;
      st[k] = null; sgStore(st); sgPaint(k, true);
    },
    'sg-del'(b) { sgDelete(b.dataset.id); },
    'sg-sync'() { seError = ''; syncSessions(true); },
    'pic-plclub'(b) {
      const a = picClubAsks(picLook()).find((x) => x.id === b.dataset.id);
      if (a && b.dataset.yes) a.keys.forEach((k) => picSet(k, 1, a.s.club));
      else if (a) pic.clubOk[a.id] = true;
      renderSessions();
      if (a && b.dataset.yes) toast(`${plural(a.keys.length, 'ball')} changed to ${plClub(a.s.club)}`);
    },
    'pic-pick'(b) { picPick(b && b.dataset ? b.dataset.date : ''); },
    'pic-back'() { ui.sessionsView = 'photos'; ui.sessionId = null; renderSessions(); window.scrollTo(0, 0); },
    'pic-close'() {
      if (pic && !pic.busy && pic.list && pic.list.rows.length && !confirm('Leave without adding these shots?')) return;
      picStop();
      ui.sessionsView = 'list'; renderSessions(); window.scrollTo(0, 0);
    },
    'pic-drop'(b) {
      const gone = +b.dataset.n - 1;
      pic.pages.splice(gone, 1);
      pic.pages.forEach((p, i) => { p.n = i + 1; p.rows.forEach((r) => { r.page = i; }); });
      Object.assign(pic, { open: null, fix: null, other: null });
      if (!pic.pages.length) { picStop(); ui.sessionsView = 'list'; }
      renderSessions();
    },
    'pic-who'(b) { if (b.dataset.id !== playerId) switchPlayer(b.dataset.id); },
    'pic-club'(b) { pic.club = pic.club === b.dataset.club ? null : b.dataset.club; renderSessions(); },
    'pic-all'() { pic.all = true; renderSessions(); },
    'pic-open'(b) { pic.open = pic.open === b.dataset.key ? null : b.dataset.key; renderSessions(); },
    'pic-fix'(b) { pic.fix = b.dataset.key; renderSessions(); },
    'pic-done'() { pic.open = null; renderSessions(); },
    'pic-out'(b) { picMark(b.dataset.key, { off: true }); Object.assign(pic, { open: null, fix: null, other: null }); renderSessions(); toast('Left out. It’s still in Every shot.'); },
    'pic-in'(b) { picMark(b.dataset.key, { off: false }); renderSessions(); },
    'pic-match'(b) { picMark(b.dataset.key, { sure: true, wasOdd: true }); pic.fix = null; renderSessions(); },
    'pic-say'(b) {
      const col = +b.dataset.col, kind = PHOTO.COLS[col].kind;
      picSet(b.dataset.key, col, kind === 'time' || kind === 'club' ? b.dataset.v : +b.dataset.v, true);
      pic.other = null;
      renderSessions();
    },
    'pic-other'(b) {
      const k = `${b.dataset.key}:${b.dataset.col}`;
      pic.other = pic.other === k ? null : k;
      renderSessions();
      const f = pic.other && $(`#pq_${b.dataset.key.replace(':', '_')}_${b.dataset.col}`);
      if (f) f.focus();
    },
    'pic-typed'(b) {
      const f = $(`#pq_${b.dataset.key.replace(':', '_')}_${b.dataset.col}`), v = f ? picTyped(f) : undefined;
      if (v === undefined) { toast(PHOTO.COLS[+b.dataset.col].kind === 'side' && f && f.value ? 'Tap L or R too' : 'Type what the photo says'); return; }
      picSet(b.dataset.key, +b.dataset.col, v, true);
      pic.other = null;
      renderSessions();
    },
    'pic-blank'(b) { picSet(b.dataset.key, +b.dataset.col, null, true); pic.other = null; renderSessions(); },
    'pic-again'(b) {
      if (+b.dataset.col < 0) picMark(b.dataset.key, { sure: false, wasOdd: false });
      else picMark2(b.dataset.key, +b.dataset.col);
      renderSessions();
    },
    // left or right, on a number being put right: it counts at once in Every shot's boxes
    'pic-side'(b) {
      $$('[data-side]', b.closest('.lr')).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const f = $('input', b.closest('.lr'));
      if (b.closest('.pic-other')) return;
      const v = picTyped(f);
      if (v !== undefined) picSet(b.dataset.key, +b.dataset.col, v);
    },
    'pic-save'() { picSave(); },
    'open-data'() { ui.sessionsView = 'data'; ui.sessionId = null; renderSessions(); window.scrollTo(0, 0); },
    'close-data'() { ui.sessionsView = 'list'; renderSessions(); window.scrollTo(0, 0); },
    'new-session'() { ui.newSession = true; renderSessions(); const d = $('#nsDate'); if (d) d.focus(); },
    'cancel-new-session'() { ui.newSession = false; renderSessions(); },
    'create-session'() { createSession(); },
    'open-session'(b) { Object.assign(ui, { sessionsView: 'list', sessionId: b.dataset.id, editNotes: false, addMode: null }); freshEntry(); resetImport(); renderSessions(); pushSession(b.dataset.id); window.scrollTo(0, 0); },
    'close-session'() { if (pushedSession() === ui.sessionId) { history.back(); return; } ui.sessionId = null; ui.editNotes = false; renderSessions(); window.scrollTo(0, 0); },
    // A session typed in, pasted or changed here, put in the data file for every phone. Shots
    // deleted here go from the file too, so that's said first.
    'session-share'() {
      const s = getSession(ui.sessionId), e = s && local.edits[s.id];
      if (!s) return;
      const why = C.fileTrouble(s);
      if (why) { toast(`It can’t be saved for every phone: ${why}`); return; }
      if (e && e.gone && e.gone.length && !ownSession(s.id) && !confirm(`Save this for every phone? ${plural(e.gone.length, 'shot')} deleted here will be deleted for everyone.`)) return;
      local.outbox[s.id] = true;
      saveLocal();
      seError = '';
      sessionSyncNote();
      syncSessions(true);
    },
    'session-sync'() { seError = ''; syncSessions(true); },
    'revert-session'() {
      if (confirm('Discard this device’s changes to this session and go back to the version in the data file?')) { revertSession(ui.sessionId); toast('Reverted to the file version'); }
    },
    'delete-session'() {
      const s = getSession(ui.sessionId);
      if (!s) return;
      const inFile = !!fileSession(s.id);
      if (!confirm(`Delete the ${C.fmtDate(s.date)} session${shotCount(s) ? ` and its ${plural(shotCount(s), 'shot')}` : ''}?${inFile ? ' It stays in the data file; this hides it on this device (Reset local changes brings it back).' : ''}`)) return;
      ui.sessionId = null;
      deleteSession(s.id);
      toast('Session deleted');
    },
    'edit-notes'() { ui.editNotes = true; renderSessions(); const t = $('#notesText'); if (t) t.focus(); },
    'cancel-notes'() { ui.editNotes = false; renderSessions(); },
    'save-notes'() {
      const lines = $('#notesText').value.split('\n').map((x) => x.trim()).filter(Boolean);
      ui.editNotes = false;
      setNotes(ui.sessionId, lines);
      toast('Notes saved');
    },
    'add-mode'(b) { ui.addMode = b.dataset.mode; renderSessions(); },
    'entry-club'(b) {
      ui.entry.club = b.dataset.club; ui.entry.other = false;
      // a wedge swing to 7:30, 9:00 or 10:30 stays picked from wedge to wedge, not onto a longer club
      if (C.SWING_LENGTHS.indexOf(ui.entry.swing) >= 0 && !C.WEDGES.test(ui.entry.club)) {
        ui.entry.swing = '';
        $$('[data-action="entry-swing"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.swing === '')));
      }
      $$('[data-action="entry-club"]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('[data-action="entry-other"]').setAttribute('aria-pressed', 'false');
      const sel = $('#entryOther'); if (sel) { sel.hidden = true; sel.value = ''; }
    },
    'entry-other'(b) {
      ui.entry.other = !ui.entry.other;
      b.setAttribute('aria-pressed', String(ui.entry.other));
      const sel = $('#entryOther'); if (sel) { sel.hidden = !ui.entry.other; if (ui.entry.other) sel.focus(); }
    },
    'entry-dir'(b) {
      const k = b.dataset.key, d = b.dataset.dir;
      ui.entry.dir[k] = ui.entry.dir[k] === d ? null : d;
      $$(`[data-action="entry-dir"][data-key="${k}"]`).forEach((x) => x.setAttribute('aria-pressed', String(ui.entry.dir[k] === x.dataset.dir)));
    },
    'entry-target'(b) {
      ui.entry.target = b.dataset.target || null;
      $$('[data-action="entry-target"]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      // the target's club, picked for him
      const c = b.dataset.club, chip = c ? $(`[data-action="entry-club"][data-club="${c}"]`) : null;
      if (chip) actions['entry-club'](chip);
    },
    'entry-swing'(b) {
      ui.entry.swing = b.dataset.swing;
      $$('[data-action="entry-swing"]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    },
    'save-shot'() { saveShot(); },
    'delete-shot'(b) {
      const s = getSession(ui.sessionId), idx = +b.dataset.idx;
      const x = s && s.shots && s.shots[idx];
      if (!x || !confirm(`Delete this ${x.club} shot${C.isNum(x.carry_yds) ? ` (${C.fmtRaw(x.carry_yds)} yds)` : ''}?`)) return;
      removeShot(s.id, x);
      toast('Shot deleted');
    },
    'imp-unit'(b) {
      ui.imp[b.dataset.k] = b.dataset.v;
      $$(`[data-action="imp-unit"][data-k="${b.dataset.k}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === b.dataset.v)));
      renderImportPreview();
    },
    'imp-flip'(b) { const k = b.dataset.i + ':' + b.dataset.f; ui.imp.flips[k] = !ui.imp.flips[k]; renderImportPreview(); },
    'imp-add'() { addImported(); },
    'imp-clear'() { resetImport(); renderSessions(); },
    'export-json'() { download(exportName('.json'), JSON.stringify(exportObject(), null, 2), 'application/json'); },
    'export-csv'() { exportCSV(); },
    'import-json'() { $('#importFile').click(); },
    'reset-local'() {
      // Says what goes, goal changes not saved to the data file yet among them.
      const c = localCounts(), what = [c.added ? `${plural(c.added, 'session')} added` : '', c.edited ? `${plural(c.edited, 'session')} edited` : '',
        c.hidden ? `${plural(c.hidden, 'session')} deleted` : '', c.other ? plural(c.other, 'setting') : '',
        c.goals ? `${plural(c.goals, 'goal change')} not saved to the data file yet (${c.goals === 1 ? 'it' : 'they'}’ll be lost)` : '',
        c.plans ? plural(c.plans, 'range plan') : '', c.tests ? plural(c.tests, 'short-game test') : ''].filter(Boolean);
      if (!confirm(`Discard every change made on this device to ${playerName()}’s data and go back to the data file? That’s ${what.length > 1 ? what.slice(0, -1).join(', ') + ' and ' + what[what.length - 1] : what[0] || 'nothing'}.`)) return;
      local = emptyLocal(); saveLocal(); ui.sessionId = null; refresh(); toast('Local changes reset');
    }
  };
  const changes = {
    'lt-tall'(el) { lt.tall = +el.value || null; ltSave({ tall: lt.tall, of: ltFileTall() }); },
    'goal-check'(el) { setGoalCheck(el.dataset.id, el.checked); },
    // keeping a swing: another day or club changes which shots it could have been
    'fv-form'(el) {
      const f = fvForm(), k = el.dataset.k;
      f[k] = el.value;
      if (k === 'date') f.shot = '';
      if (k === 'shot' && f.shot && !f.club) { const x = fvShot({ shot: fvShotOf(f) }); if (x) $('#fvClub').value = f.club = x.club; }
      if (k !== 'shot') $('#fvShots').innerHTML = fvShotsHtml();
    },
    'duo-pick'(el) {
      // the one that's already on the other side: they change places
      const n = +el.dataset.n, was = duo.s[n] && duo.s[n].rec.id, other = duo.s[1 - n] && duo.s[1 - n].rec.id;
      if (el.value === other && was) duoPick(1 - n, was);
      duoPick(n, el.value);
    },
    // a player's tees: in the setup, or his card moved to them once the round's going
    'bk-ptee'(el) {
      const id = el.dataset.id;
      if (!ui.book.setup) { bkRetee(id, el.value); return; }
      const set = ui.book.set || (ui.book.set = { date: todayISO() });
      set.tees = Object.assign({}, set.tees, { [id]: el.value });
      if (id === playerId) set.tee = el.value;
      renderRounds();
    },
    'bk-date'(el) { ui.book.set = Object.assign(ui.book.set || {}, { date: el.value }); },
    scope(el) { ui.scope = el.value; renderStats(); },
    'lz-cmp'(el) {
      ui.lzCmp = el.value;
      const box = $('#gapCard');
      if (!box || !statsCtx) return;
      statsCtx.lzCmp = lzThenFor(statsCtx.sc, statsCtx.lzList);
      box.innerHTML = gapCardHtml();
      drawGapChart(measureCharts({ g: '#gapChart' }).g);
      const sel = $('#lzCmp');
      if (sel) sel.focus({ preventScroll: true });
    },
    'gm-club'(el) { actions['gm-club']({ dataset: { club: el.value } }); },   // (the list on the picture)
    'gm-simple'(el) { if (el.checked) saveJSON(GFX_KEY, 'simple'); else { try { localStorage.removeItem(GFX_KEY); } catch (e) { /* no storage */ } } renderGame(); },
    'gm-easy'(el) { const st = gmState(); st.last = Object.assign(gmSettings(st, gmPools()), { easy: el.checked }); gmStore(st); },
    'gm-hand'(el) { const st = gmState(); st.last = Object.assign(gmSettings(st, gmPools()), { hand: el.checked ? 'L' : 'R' }); gmStore(st); renderGame(); },
    'prog-metric'(el) { ui.progMetric = el.value; renderProgress(); },
    'pl-block'(el) { plPick((st) => { st.off = Object.assign({}, st.off, { [el.dataset.id]: !el.checked }); }); },
    'pl-club'(el) { plPick((st) => { st.club = el.value; }); },
    'pl-wedge'(el) { plPick((st) => { st.wedge = el.value; }); },
    'pl-use'(el) { pic.plan = el.checked; renderSessions(); },
    'pic-ball'(el) { picMark(el.dataset.key, { tag: el.value }); },
    'pic-date'(el) { pic.byHand = !!el.value; pic.date = el.value; pic.hint = ''; pic.plan = null; renderSessions(); },
    'pic-bay'(el) { pic.bay = el.value.trim(); },
    'pic-temp'(el) { pic.temp = el.value.trim(); },
    'pic-reclub'(el) {
      const was = pic.club, now = el.value;
      if (now !== was) pic.list.rows.filter((r) => r.cells[1].v === was).forEach((r) => picSet(r.key, 1, now));
      pic.club = null;
      renderSessions();
      toast(`${was} changed to ${now}`);
    },
    // a box in Every shot: kept as he leaves it (the page draws again when he's done with the shot)
    'pic-cell'(el) {
      if (el.closest('.pic-other')) return;
      const v = picTyped(el);
      if (v === undefined) { toast(PHOTO.COLS[+el.dataset.col].kind === 'side' && el.value ? 'Tap L or R too' : 'That number can’t be right'); return; }
      picSet(el.dataset.key, +el.dataset.col, v);
    },
    'ns-device'(el) { $('#nsOtherWrap').hidden = el.value !== 'other'; },
    'entry-other-club'(el) {
      ui.entry.club = el.value || null;
      $$('[data-action="entry-club"]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      // as for a club chip: a wedge swing doesn't carry on to a longer club
      if (C.SWING_LENGTHS.indexOf(ui.entry.swing) >= 0 && ui.entry.club && !C.WEDGES.test(ui.entry.club)) {
        ui.entry.swing = '';
        $$('[data-action="entry-swing"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.swing === '')));
      }
    },
    'imp-club'(el) { ui.imp.defaultClub = el.value; renderImportPreview(); },
    'imp-col'(el) { ui.imp.columns[+el.dataset.j] = el.value; renderImportPreview(); },
    'imp-inc'(el) { ui.imp.include[+el.dataset.i] = el.checked; renderImportPreview(); },
    player(el) {
      const p = Object.assign({}, data.player);
      p[el.dataset.k] = el.value.trim();
      local.player = bundle && JSON.stringify(bundle.player) === JSON.stringify(p) ? null : p;
      saveLocal(); data = merge(); renderHeader(); toast('Saved');
    },
    baseline(el) {
      const fileBase = bundle ? bundle.baseline_session_id || '' : '';
      local.baselineSessionId = el.value === fileBase ? null : el.value;
      saveLocal(); refresh(); toast('Baseline updated');
    }
  };
  let pasteTimer;
  const inputs = {
    'fv-note'(el) { fvForm().note = el.value; },
    'goal-text'(el) { const h = $('#goalHint'), t = goalHint(el.value); if (h && h.innerHTML !== t) h.innerHTML = t; },
    // the numbers typed into Check a shot are kept as he types (no redraw), so a reload keeps them
    check() { readCheckInputs(); ui.check.checked = false; savePractice(true); },
    'bk-name'(el) { ui.book.set = Object.assign(ui.book.set || {}, { name: el.value }); },
    'bk-note'(el) { const id = bkPid(), s2 = bkState(id), r = bkShown(id, s2); if (!r) return; r.cards[r.idx].note = el.value.slice(0, 500); bkMark(s2, r); bkStore(s2, id); },
    // typed yardages are kept as he types, with no redraw (see bkKeep)
    'bk-ayds'(el) { const v = parseInt(el.value, 10); bkKeep((c) => { c.app = Object.assign({}, c.app, { yds: C.isNum(v) && v >= 0 && v <= 700 ? v : null }); }); },
    'bk-hyds'(el) { const v = parseInt(el.value, 10); bkHoleFact((c) => { c.yds = C.isNum(v) && v >= 50 && v <= 700 ? v : null; }, !ui.book.as, false); },
    'bk-hhcp'(el) { const v = parseInt(el.value, 10); bkHoleFact((c) => { if (BK.okHcp(v)) c.hcp = v; else delete c.hcp; }, true, false); },
    // the setup's rating and slope: kept as typed, and the course handicap under them brought up to date
    'bk-rate'() {
      const set = ui.book.set = Object.assign(ui.book.set || {}, { rating: ($('#bkRating') || {}).value || '', slope: ($('#bkSlope') || {}).value || '', rated: true });
      const s2 = bkState(), st = bkSet(s2), course = bkCourse(st.course), h = $('#bkRateH');
      if (h) h.textContent = bkChText(s2, st, course, set.rating, set.slope);
    },
    'paste-text'(el) {
      ui.imp.text = el.value;
      ui.imp.include = {}; ui.imp.flips = {};
      clearTimeout(pasteTimer);
      pasteTimer = setTimeout(() => setImportParsed(ui.imp.text.trim() ? C.parsePaste(ui.imp.text) : null), 150);
    }
  };
  // Where a session was hit ("Bay 7" is the bay) and the weather: cold air costs carry (C.tempText).
  function sessionPlace(s, place, temp) {
    const loc = String(place || '').trim(), bay = /^(?:bay\s*#?\s*)?(\d{1,3})$/i.exec(loc), t = parseFloat(temp);
    if (bay) s.bay = +bay[1]; else if (loc) s.location = loc;
    if (isFinite(t) && t >= -20 && t <= 120) s.temp_f = Math.round(t);
  }
  function createSession() {
    const date = $('#nsDate').value || todayISO();
    let dev = $('#nsDevice').value;
    if (dev === 'other') dev = ($('#nsOther').value || '').trim() || 'Other';
    const loc = $('#nsLoc').value.trim();
    const notes = $('#nsNotes').value.split('\n').map((x) => x.trim()).filter(Boolean);
    const temp = parseFloat(($('#nsTemp') || {}).value || '');
    const base = date + '-' + slug(C.shortDevice(dev));
    let id = base, n = 2;
    while (getSession(id) || local.hidden.indexOf(id) >= 0 || fileSession(id)) id = base + '-' + n++;
    const s = { id, date, device: dev };
    sessionPlace(s, loc, temp);
    s.shot_level_data = true;
    s.notes = [];
    s.coaching_notes = notes;
    s.shots = [];
    local.sessions.push(s);
    saveLocal();
    Object.assign(ui, { newSession: false, sessionId: id, editNotes: false, addMode: /toptracer|rapsodo/i.test(dev) ? 'paste' : 'enter' });
    freshEntry();
    resetImport();
    refresh();
    window.scrollTo(0, 0);
    toast('Session created');
  }

  // Tooltip: hover with a mouse, tap on touch, focus with the keyboard.
  const tip = $('#tip');
  let tipFor = null;
  function showTip(target, given) {
    const lines = given || (target.getAttribute('data-tip') || '').split('\n').filter(Boolean);
    if (!lines.length) return;
    tip.textContent = '';
    lines.forEach((l, i) => { const d = document.createElement('div'); d.className = i ? 'tl' : 'tv'; d.textContent = l; tip.appendChild(d); });
    tip.hidden = false;
    const r = target.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
    let top = r.top - th - 10;
    if (top < 8) top = r.bottom + 10;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    tipFor = target;
  }
  function hideTip() { tip.hidden = true; tipFor = null; }
  const closestTip = (el) => (el && el.closest ? el.closest('[data-tip]') : null);
  const inChart = (el) => (el && el.closest ? el.closest('.chart svg') : null);
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !inChart(e.target)) { const t = closestTip(e.target); if (t) showTip(t); } });
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const c = inChart(e.target);
    if (c) { if (!(e.relatedTarget && c.contains(e.relatedTarget))) { chartSelect(null); hideTip(); } return; }
    const t = closestTip(e.target);
    if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) hideTip();
  });
  // A mouse over a chart shows the nearest dot's numbers (once a frame).
  let chartHover = 0;
  document.addEventListener('pointermove', (e) => {
    const c = e.pointerType === 'mouse' ? inChart(e.target) : null;
    if (!c || chartHover) return;
    chartHover = requestAnimationFrame(() => {
      chartHover = 0;
      if (!c.isConnected) return;
      const pt = chartPoint(c, e), g = chartPick(c, pt.x, pt.y);
      if (g && g !== tipFor) { chartSelect(g); showTip(g, chartTip(g)); } else if (!g && tipFor && c.contains(tipFor)) { chartSelect(null); hideTip(); }
    });
  });
  document.addEventListener('focusin', (e) => { const t = closestTip(e.target); if (t) { if (inChart(t)) chartSelect(t); showTip(t, inChart(t) ? chartTip(t) : null); } });
  document.addEventListener('focusout', (e) => { if (tipFor && e.target === tipFor) hideTip(); });
  window.addEventListener('scroll', hideTip, { passive: true });

  // Focus survives a redraw: most actions draw their part of the page again, which takes away the
  // control that had the focus (Enter on M3, or on a club), and the focus would fall back to the
  // page. So when the focused control is gone afterwards, the focus goes to its new copy (the same
  // id, or the same data-action and data-* attributes), or else to the nearest part of the page
  // around it that's still there. Actions that move the focus themselves (to a field) keep theirs.
  function focusSpot(el) {
    if (!el || el !== document.activeElement || el === document.body) return null;
    let sel = el.id ? '#' + CSS.escape(el.id) : '';
    if (!sel) {
      const at = Array.prototype.filter.call(el.attributes, (x) => /^data-/.test(x.name) && x.name !== 'data-tip');
      if (at.length) sel = el.tagName.toLowerCase() + at.map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
    }
    const ids = [];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (p.id) ids.push(p.id);
    return { sel, ids };
  }
  function keepFocus(spot) {
    const a = document.activeElement;
    if (!spot || (a && a !== document.body && a.isConnected)) return;
    const shown = (x) => !!x && x.isConnected && x.getClientRects().length > 0 && !x.closest('[hidden]');
    let to = spot.sel ? $$(spot.sel).find((x) => shown(x) && !x.disabled) : null;
    if (!to) {
      to = spot.ids.map((id) => document.getElementById(id)).find(shown);
      if (to && !to.matches('a[href],button,input,select,textarea,summary,[tabindex]')) to.setAttribute('tabindex', '-1');
    }
    if (to) to.focus({ preventScroll: true });
  }
  function act(fn, el, e) {
    const spot = focusSpot(el);
    const r = fn(el, e);
    keepFocus(spot);
    if (r && typeof r.then === 'function') r.then(() => keepFocus(spot), () => keepFocus(spot));
  }
  document.addEventListener('click', (e) => {
    const c = inChart(e.target);
    if (c) {
      // a tap on a chart: the nearest dot or bar, or nothing when it's in an empty part
      const pt = chartPoint(c, e), g = chartPick(c, pt.x, pt.y);
      chartSelect(g);
      if (g) showTip(g, chartTip(g)); else hideTip();
      return;
    }
    const t = closestTip(e.target);
    if (t) showTip(t); else if (!e.target.closest('#tip')) hideTip();
    const a = e.target.closest ? e.target.closest('[data-action]') : null;
    if (a && actions[a.dataset.action] && !a.disabled) act(actions[a.dataset.action], a, e);
  });
  document.addEventListener('keydown', (e) => {
    // On a chart (the one tab stop), the arrow keys move from dot to dot; Escape goes back to the chart.
    const pt = e.target && e.target.closest ? e.target.closest('g.pt') : null;
    const chartEl = pt ? pt.ownerSVGElement : e.target && e.target.matches && e.target.matches('.chart svg') ? e.target : null;
    if (chartEl && /^(ArrowRight|ArrowDown|ArrowLeft|ArrowUp|Home|End)$/.test(e.key)) {
      const all = Array.from(chartEl.querySelectorAll('g.pt'));
      if (!all.length) return;
      const sel = all.find((x) => x.classList.contains('sel')), i = pt ? all.indexOf(pt) : -1;
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : i < 0 ? Math.max(0, all.indexOf(sel))
        : /Right|Down/.test(e.key) ? Math.min(all.length - 1, i + 1) : Math.max(0, i - 1);
      e.preventDefault();
      if (all[j] && j !== i) all[j].focus();
      return;
    }
    if (chartEl && pt && e.key === 'Escape') { e.preventDefault(); chartSelect(null); hideTip(); chartEl.focus(); return; }
    if (e.key === 'Escape' && lv && lv.mark) { e.preventDefault(); lvMarkClose(); lvRender(); return; }
    if (e.key === 'Enter' && e.target && e.target.id === 'goalText') { e.preventDefault(); addGoal(); }
    if (e.key === 'Enter' && e.target && /^ck(Carry|Ball|Launch|Off)$/.test(e.target.id)) { e.preventDefault(); runCheck(); }
    if (e.key === 'Enter' && e.target && /^gm(Carry|Total|Off)$/.test(e.target.id)) { e.preventDefault(); actions['gm-live'](); }
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest ? e.target.closest('[data-change]') : null;
    if (el && changes[el.dataset.change]) act(changes[el.dataset.change], el, e);
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest ? e.target.closest('[data-input]') : null;
    if (el && inputs[el.dataset.input]) inputs[el.dataset.input](el, e);
  });
  $('#picFile').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) picAdd(files);
  });
  $('#fvFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) fvPicked(file);
  });
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (importData(JSON.parse(await file.text()))) toast('Imported');
    } catch (err) {
      toast('That file isn’t a tracker JSON file');
    }
  });

  let swipe = null;
  document.addEventListener('touchstart', (e) => {
    const m = e.target.closest ? e.target.closest('[data-swipe]') : null;
    swipe = m && e.touches.length === 1 ? { id: m.dataset.swipe, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!swipe || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y, id = swipe.id;
    swipe = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const r = reviewById(id);
    if (!r) return;
    const i = (ui.rvFrame[id] || 0) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < r.frames.length) actions['rv-frame']({ dataset: { id, i: String(i) } });
  }, { passive: true });

  // Back and Forward (and a typed #tab): the address says whose page and which tab, and the
  // entry's state which session's details are open.
  window.addEventListener('popstate', () => {
    if (C.setupKeyFrom(window.location.hash)) return; // a setup link: the hashchange below takes it
    if (fvOn()) { fvBack(); return; } // a swing video or the live tracker's open: Back closes it
    const want = urlPlayer();
    if (want && want !== playerId && players.some((p) => p.id === want)) { switchPlayer(want); return; }
    const tab = hashTab() || ui.tab, sid = pushedSession();
    const open = sid && getSession(sid) ? sid : null;
    if (tab === ui.tab && (tab !== 'sessions' || open === ui.sessionId)) return;
    const spot = focusSpot(document.activeElement);
    ui.tab = tab; ui.openTip = null; hideTip();
    if (tab === 'sessions') Object.assign(ui, { sessionsView: 'list', sessionId: open, editNotes: false, addMode: null });
    render();
    keepFocus(spot);
    window.scrollTo(0, 0);
  });

  // Back in signal (after a round out of range): goals, rounds and shots saved meanwhile go up, and
  // anything changed on another phone meanwhile comes down.
  window.addEventListener('online', () => { ghError = ''; rkRetry(); seError = ''; if (bundleStatus === 'offline' || bundleStatus === 'missing') fetchBundle(); else recheck(0); syncGoals(); syncRounds(false); });

  // A replay pauses while the page is in the background, and picks up when it's back;
  // a swing on the game's meter starts over.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && fv) { fvPause(); fvSaveNow(); }
    if (document.hidden && duo) duoPause();
    if (lt) ltSeen();
    if (document.hidden && gm) gmMeterReset();
    if (document.hidden && gmMo) gmMotionStop();  // no reading the phone's motion in a pocket
    if (!document.hidden && ui.tab === 'tips' && plRunning() && !tripGoing()) renderTips(); // a range plan left for hours is over (plTidy)
    if (!rp) return;
    if (document.hidden && rp.playing) rpPause(true);
    else if (!document.hidden && rp.autoPaused) rpResume();
  });

  // Charts are drawn at the real pixel width, so redraw when the width changes.
  let lastW = window.innerWidth, resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (lv && lv.mark) lvMarkDraw();
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      hideTip();
      fitTabs();
      if (ui.tab === 'stats') renderStats(); else if (ui.tab === 'progress') renderProgress(); else if (ui.tab === 'game') { gmResize(); gpResize(); }
    }, 150);
  });

  // ---------------------------------------------------------------------------
  // Start: draw from cached copies right away, then refresh from the files.
  // ---------------------------------------------------------------------------
  let lastFetch = 0, fetching = null;
  // quiet: a re-check (below); if it doesn't get through, the page stays as it was.
  function fetchBundle(quiet) {
    const id = playerId, file = playerInfo().file;
    lastFetch = Date.now();
    // With a GitHub key, read the newest file straight from the repo, so a goal saved on
    // another phone shows up without waiting for the site to rebuild.
    const failed = (kind, status) => Object.assign(new Error(kind), { kind, status });
    const fromPages = () => fetch(file, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw failed('http', r.status);
      const copy = !!r.headers.get('X-Offline-Copy'); // the service worker's copy: no signal
      return r.text().then((t) => { let d; try { d = JSON.parse(t); } catch (e) { throw failed('bad'); } return copy ? { offlineCopy: d } : d; });
    }, () => { throw failed('offline'); });
    let sha = null;
    const load = ghReady() ? ghGetFile(file).then((f) => { const d = JSON.parse(f.text); sha = f.sha; return d; }).catch(fromPages) : fromPages();
    const p = load
      .then((d) => {
        if (id !== playerId) return;
        if (d && d.offlineCopy) {
          if (!bundle && d.offlineCopy && Array.isArray(d.offlineCopy.sessions)) bundle = d.offlineCopy;
          throw failed('offline');
        }
        if (!d || !Array.isArray(d.sessions)) throw failed('bad');
        const changed = JSON.stringify(d) !== JSON.stringify(bundle), goalsOnly = changed && onlyGoalsDiffer(d, bundle);
        bundle = d;
        bundleSha = sha;
        bundleStatus = 'fresh';
        bundleError = null;
        saveJSON(key('bundle'), d);
        if (gmApplyReset() && ui.tab === 'game') refreshWhenFree();
        // Only the goals changed (say, on another phone): only the goals bar is drawn again.
        if (changed || !data.sessions.length) refreshWhenFree(goalsOnly && data.sessions.length > 0); else renderBanner();
        syncGoals(); // upload goal changes made earlier on this phone, if it has a key
        syncRounds(false); // and rounds finished or deleted here, then sessions waiting (they take turns)
      })
      .catch((e) => {
        if (id !== playerId || (quiet && bundleStatus !== 'missing')) return;
        bundleError = { kind: e && e.kind ? e.kind : 'bad', status: e && e.status };
        if (navigator.onLine === false) bundleError = { kind: 'offline' };
        bundleStatus = bundle ? 'offline' : 'missing';
        refreshWhenFree();
      })
      .then(() => { if (fetching === p) fetching = null; });
    fetching = p;
    return p;
  }
  // A page left open (a tab on a computer, the app on a phone's home screen) looks at the file
  // again when it comes back on screen, and every couple of minutes while it's showing, so a goal
  // changed on another phone or computer shows up here without closing and opening the page.
  // With a key, a look at the folder's list first (each file's sha, a few KB): the whole file is
  // read only when it's changed. Without one, the site answers "not modified" when it hasn't.
  const RECHECK_SOON = 30000, RECHECK_EVERY = 120000;
  function recheck(age) {
    // (a look still going after a minute is taken as stuck, say by the phone sleeping mid-look)
    if (document.hidden || navigator.onLine === false || Date.now() - lastFetch < Math.max(age, fetching ? 60000 : 0)) return;
    const file = playerInfo().file;
    if (!ghReady() || !bundleSha || bundleStatus !== 'fresh') { fetchBundle(true); return; }
    const id = playerId, sha = bundleSha, dir = file.indexOf('/') > 0 ? file.slice(0, file.lastIndexOf('/')) : '';
    lastFetch = Date.now();
    const p = ghRequest('GET', `contents/${dir}?ref=${encodeURIComponent(github.branch)}&t=${Date.now()}`)
      .then((list) => {
        if (fetching === p) fetching = null;
        if (id !== playerId) return;
        const f = Array.isArray(list) ? list.find((x) => x && x.path === file) : null;
        if (f && f.sha === sha && bundleSha === sha) { syncGoals(); syncRounds(false); return; }
        fetchBundle(true);
      }, () => { if (fetching === p) fetching = null; if (id === playerId) fetchBundle(true); });
    fetching = p;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(RECHECK_SOON); else hideShare(); });
  // A setup link opened in a tab that already shows the tracker changes only the # part.
  window.addEventListener('hashchange', () => {
    const k = takeSetupKey();
    if (k === null) return;
    setupKey = k;
    Object.assign(ui, { tab: 'sessions', sessionsView: 'data', sessionId: null, goalsEdit: false });
    render();
    const c = $('#ghCard'); if (c) c.scrollIntoView({ block: 'start' });
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) recheck(RECHECK_SOON); });
  window.addEventListener('focus', () => recheck(RECHECK_SOON));
  setInterval(() => { if (!userBusy()) recheck(RECHECK_EVERY); }, RECHECK_SOON);
  function fetchPlayers() {
    fetch(REGISTRY_URL, { cache: 'no-cache' })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d) => {
        const list = validPlayers(d && d.players);
        if (!list) return;
        players = list;
        saveJSON(LS + '.players', list);
        const gh = validGithub(d.github);
        if (gh) { github = gh; saveJSON(LS + '.github', gh); }
        const want = C.resolvePlayer(players, askedFor || urlPlayer(), lastPlayer());
        askedFor = null;
        if (want !== playerId) switchPlayer(want); else renderHeader();
      })
      .catch(() => { /* keep the cached or built-in list */ });
  }

  // The web font, switched on now that the page has drawn (index.html loads it as a print sheet).
  const fontCss = document.getElementById('fontCss');
  if (fontCss) fontCss.media = 'all';
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTabs).catch(() => {});
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => fitTabs());
  // A video's thumbnail that doesn't load is taken away (the play button stays).
  document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.closest && t.closest('.vid-btn')) t.remove(); }, true);
  loadPlayerState();
  setURL();
  try { if (history.state && history.state.swing) history.replaceState(null, ''); } catch (e) { /* sandboxed */ } // reloaded with a swing video open
  try { localStorage.setItem(LS + '.lastPlayer', playerId); } catch (e) { /* ignore */ }
  if (unsavedHere()) keepStorage();
  // The service worker (sw.js) keeps the page, its scripts and the last data files, so the page
  // opens with no signal; when online it always gets the newest page from the site.
  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* private mode, or blocked */ }); });
  }
  render();
  if (setupKey !== null) { const c = $('#ghCard'); if (c) c.scrollIntoView({ block: 'start' }); }
  fetchBundle();
  setTimeout(gmPrefetch, 1500);
  fetchPlayers();
})();
