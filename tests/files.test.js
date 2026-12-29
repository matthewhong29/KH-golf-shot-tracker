// Tests for shots from a file a launch monitor's app saved (js/files.js): what kind of file it is, its rows, when they
// were hit, which club, which launch monitor, units nobody said, eight apps' layouts, files with something wrong or
// missing, several at once, what he puts right, and Excel's own files. Every shot in them is made up (tests/shotfiles.js),
// apart from the family's own, which show that units nobody said are worked out right.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const F = require('../js/files.js');
const { SHOTS, LAY, NAME, excel, zip } = require('./shotfiles.js');
const bytes = (t) => new Uint8Array(Buffer.from(t));
const BAG = { PW: { loft_deg: 44 }, GW: { loft_deg: 52 }, SW: { loft_deg: 56 }, LW: { loft_deg: 60 } };
const read = (text, name = 'shots.csv', fix = null, more = {}) => F.read([{ name, rows: F.rowsOf(text) }], Object.assign({ bag: BAG, today: '2026-12-29', fix }, more));
const only = (x, keys) => keys.map((k) => (x[k] == null ? null : x[k]));

section('shots from a file: the file itself');
eq([bytes(''), bytes('  \n\n'), bytes('Club,Carry\n7i,140'), bytes('{"player":{"name":"X"}}'), bytes('[{"club":"7i"}]'), bytes('%PDF-1.7 x'), bytes('PK\u0003\u0004zip'), new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]), new Uint8Array(600).map((x, i) => (i * 7) % 256), new Uint8Array(8e6 + 1)].map(F.kindOf),
  ['empty', 'empty', 'text', 'json', 'json', 'pdf', 'zip', 'excel', 'other', 'big'], 'what kind it is, from its first bytes');
eq([[0xff, 0xd8, 0xff, 0xe0], [0x89, 0x50, 0x4e, 0x47], [...Buffer.from('GIF89a')], [...Buffer.from('RIFF'), 1, 2, 3, 4, ...Buffer.from('WEBP')], [0, 0, 0, 24, ...Buffer.from('ftypheic')], [0, 0, 0, 24, ...Buffer.from('ftypavif')]].map((b) => F.kindOf(new Uint8Array(b.concat(Array(40).fill(7))))), Array(6).fill('pic'), 'a photo or a screenshot, however it’s saved');
eq(Object.keys(F.CANT).filter((k) => !/^(?:It|There|The)[ ’].*[^.]\.$/.test(F.CANT[k])), [], 'and why each can’t be read, in a sentence for him');
ok(['empty', 'json', 'pdf', 'zip', 'excel', 'numbers', 'pic', 'shut', 'other', 'big', 'nohead', 'noshots'].every((k) => F.CANT[k]) && Object.keys(F.CANT).length === 12, 'with one for every way it can go wrong');
eq([F.decode(bytes('Launch V (°)')), F.decode(new Uint8Array([0x32, 0x30, 0xb0])), F.decode(new Uint8Array(Buffer.from('\ufeffClub,Carry', 'utf16le'))), F.decode(new Uint8Array(Buffer.from('Club,Carry', 'utf16le')))], ['Launch V (°)', '20°', 'Club,Carry', 'Club,Carry'], 'UTF-8, or the two that Windows programs still write');
eq(F.rowsOf('Club,Carry,"Note, if any"\r\n7i,140,"a ""good"" one,\nand high"\r\n\r\n , ,'), [['Club', 'Carry', 'Note, if any'], ['7i', '140', 'a "good" one, and high']], 'cells in quotes can hold a comma, a quote and a new line; empty rows go');
eq(['sep=;\nClub;Carry\n7i;140', 'Club\tCarry\n7i\t140', 'Club|Carry\n7i|140', 'My range, Nov 15, 2026\nWindy, cold, wet\nClub;Carry (m)\n7i;128,5', 'Club,Carry\n7i,140'].map((t) => F.rowsOf(t).pop()), [['7i', '140'], ['7i', '140'], ['7i', '140'], ['7i', '128,5'], ['7i', '140']], 'whatever’s between the cells');

section('shots from a file: when');
eq(['11/15/2026 2:47 PM', '2026-11-15 14:47:09', '2026-11-15T14:47:09.120', '15.11.2026 14:47', 'Nov 15, 2026 2:47:09 PM', '15 November 2026', 'Sunday, November 15th 2026', '15-Nov-26 02:47 pm', '2026/11/15', '20261115', '11-15-26', '2:47:09', 'Session 12', '', null].map((t) => { const w = F.whenIn(t); return `${w.date} ${w.at}`; }),
  ['2026-11-15 144700', '2026-11-15 144709', '2026-11-15 144709', '2026-11-15 144700', '2026-11-15 144709', '2026-11-15 ', '2026-11-15 ', '2026-11-15 144700', '2026-11-15 ', '2026-11-15 ', '2026-11-15 ', ' 024709', ' ', ' ', ' '], 'a day and a time, written any way');
eq([F.whenIn('03/11/2026').date, F.whenIn('03/11/2026', 'dm').date, F.whenIn('15/11/2026').date, F.whenIn('45976.616076'), F.whenIn('0.616076').time, F.whenIn('46000').date, F.whenIn('140').date], ['2026-03-11', '2026-11-03', '2026-11-15', { date: '2025-11-15', time: '14:47', at: '144709' }, '14:47', '2025-12-09', ''], 'the day first when the file does; Excel’s numbers for a day and a time');
{
  const t = new Date('2026-11-15T18:35:09Z'), p2 = (n) => String(n).padStart(2, '0'), here = [`${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}`, `${p2(t.getHours())}${p2(t.getMinutes())}09`];
  eq(['2026-11-15T18:35:09Z', '2026-11-15 18:35:09 UTC', '2026-11-15T10:35:09-08:00', '2026-11-16 00:05:09 +0530', String(t.getTime()), String(t.getTime() / 1000)].map((x) => { const w = F.whenIn(x); return [w.date, w.at]; }), Array(6).fill(here), 'a moment with its time zone is in this phone’s');
}
eq([F.dayFirst(['15/11/2026', '03/11/2026']), F.dayFirst(['11/15/2026']), F.dayFirst(['03/11/2026']), F.dayFirst(['11/12/2026'], '2026-11-20'), F.dayFirst(['11/12/2026'], '2026-12-20'), F.dayFirst([])], ['dm', 'md', 'md', 'md', 'md', 'md'], 'which comes first: the month, unless a number says it can’t be');
eq(F.dayFirst(['05/12/2026', '11/12/2026'], '2026-12-12'), 'md', 'a day that’s been either way says nothing');
eq([F.dayFirst(['07/12/2026'], '2026-07-20'), F.dayFirst(['12/07/2026'], '2026-07-20')], ['md', 'dm'], 'and a day that hasn’t come yet can’t be right');

section('shots from a file: which club, and which launch monitor');
eq(['7 Iron', 'I7', '7i', 'Iron 7', 'iron-7', '7-Iron', 'PitchingWedge', 'PW', 'Pitching Wedge', 'P', 'H5', '5h', 'Hybrid 5', '5 Hybrid', 'Rescue 4', 'W3', '3 Wood', '3W', 'Fairway Wood 5', 'DR', 'D', 'Driver', '1W', 'A Wedge', 'AW', '56°', '56', '52 deg', '60 Wedge', '56.0'].map((t) => F.clubOf(t, BAG)),
  ['7i', '7i', '7i', '7i', '7i', '7i', 'PW', 'PW', 'PW', 'PW', '5hy', '5hy', '5hy', '5hy', '4hy', '3w', '3w', '3w', '5w', 'Driver', 'Driver', 'Driver', 'Driver', 'GW', 'GW', 'SW', 'SW', 'GW', 'LW', 'SW'], 'any app’s names for them');
eq(['Callaway Edge 7-Iron', 'Titleist TSR2 Driver', 'Ping G425 7 iron', 'Vokey SM9 56.10', 'Vokey 52', 'SW56', 'Kirkland Signature Sand Wedge (56°)', 'Edge 5 Hybrid 24'].map((t) => F.clubOf(t, BAG)), ['7i', 'Driver', '7i', 'SW', 'GW', 'SW', 'SW', '5hy'], 'with a make, a model or a loft');
eq([F.clubOf('50°', {}), F.clubOf('50°', { SW: { loft_deg: 50 } }), F.clubOf('46°', { '9i': { loft_deg: 46 } })], ['GW', 'SW', 'PW'], 'a loft is the wedge in his bag that has it');
eq(['Putter', 'PT', 'Odyssey Putter', '', null, 'Unknown', '-', 'My Blade', '7', 'Iron', '1 Iron', '9 Hybrid', 'Iron 7 / Iron 8', 'P790', 'Range 100'].map((t) => F.clubOf(t, BAG)), ['putter', 'putter', 'putter', null, null, null, null, null, null, null, null, null, null, null, null], 'a putter; and what doesn’t say, or isn’t a club the tracker has, is asked');
eq([F.clubOf('range 7i Nov 15', BAG, true), F.clubOf('Range 52 balls', BAG, true), F.clubOf('session d', BAG, true)], ['7i', null, null], 'a file’s name has to name one');
eq([['mlm2pro_shotexport_111526.csv', [], []], ['x.csv', ['SkyTrak Shot History'], []], ['TrackMan Shot Analysis.csv', [], []], ['GSPro_range.csv', [], []], ['DrivingRange-2026-11-15 10_35_00 +0000.csv', [], []], ['x.csv', [], ['Carry Deviation Distance (yd)', 'Apex Height (ft)']], ['x.csv', ['Mevo+ session'], []], ['stats.csv', [], ['Carry', 'Height']], ['my driving range.csv', [], []]].map((a) => F.makerOf(...a)),
  ['Rapsodo MLM2PRO', 'SkyTrak', 'TrackMan', 'GSPro', 'Garmin Approach R10', 'Garmin Approach R10', 'FlightScope Mevo', '', ''], 'the launch monitor, when the file says');
eq(F.MAKERS.map((m) => m[1]).filter((m) => C.DEVICES.indexOf(m) < 0), [], 'by the names the page lists them by');
eq(C.DEVICES.filter((d) => F.makerOf(d, [], []) !== d), [], 'and it knows every one of those by its own name');
eq([new Set(C.DEVICES).size, new Set(C.DEVICES.map(C.shortDevice)).size], [C.DEVICES.length, C.DEVICES.length], 'no two the same, even short');

section('shots from a file: eight apps’ layouts');
Object.keys(LAY).forEach((k) => {
  const L = LAY[k](), text = L.utf16 ? F.decode(new Uint8Array(Buffer.from('\ufeff' + L.text, 'utf16le'))) : L.text, R = read(text, L.name), near = (a, b, d) => a != null && Math.abs(a - b) <= d;
  eq([R.ok, R.bad, R.shots.map((x) => x.club), R.left.carry, R.left.odd], [true, [], SHOTS.map((x) => x.club), 0, 0], `${k}: every shot, in the order they were hit, and its club`);
  ok(R.shots.every((x, i) => { const t = SHOTS[i]; return near(x.carry_yds, t.carry, 0.11) && near(x.total_yds, t.total, 0.11) && near(x.offline_ft, t.side * 3, 0.35) && near(x.ball_speed_mph, t.ball, 0.11) && near(x.club_speed_mph, t.head, 0.11) && near(x.launch_deg, t.up, 0.06) && near(x.apex_ft, t.apex, 0.6); }), `${k}: its numbers, in the tracker’s units`);
  ok(R.shots.every((x, i) => { const t = SHOTS[i]; return (x.launch_dir_deg == null || near(x.launch_dir_deg, t.dir, 0.06)) && (x.spin_rpm == null || near(x.spin_rpm, t.spin, 40)) && (x.hang_time_s == null || near(x.hang_time_s, t.hang, 0.06)) && (x.landing_deg == null || near(x.landing_deg, t.land, 0.06)) && (!x.time || x.time === t.t.slice(0, 5)); }), `${k}: and the ones only some have`);
  eq(F.sessions(R.shots).map((s) => [s.date, s.device, s.shots.length]), [[k === 'flightscope' ? '' : '2026-11-15', { garmin: 'Garmin Approach R10', rapsodo: 'Rapsodo MLM2PRO', skytrak: 'SkyTrak', foresight: 'Foresight', trackman: 'TrackMan', gspro: 'GSPro' }[k] || '', 10]], `${k}: the day and the launch monitor, when it says`);
});
eq(read(LAY.skytrak().text).left.sums, 4, 'the averages under each club aren’t shots');
eq(read(LAY.garmin().text).cols.filter((c) => c.field === 'ignore' && (c.unit || c.said)).length, 0, 'a column it doesn’t use has no unit to say');
ok(LAY.rapsodo().text.includes('Someone') && !JSON.stringify(read(LAY.rapsodo().text)).includes('Someone'), 'whose name’s on the file goes nowhere');

section('shots from a file: units nobody said');
{
  const col = (x, k) => (C.isNum(x[k]) ? x[k] : ''), WAYS = {
    'yards, feet and mph': { carry_yds: ['yd', 1], ball_speed_mph: ['mph', 1], offline_ft: ['ft', 1], apex_ft: ['ft', 1] },
    'yards, with the side and the height in yards too': { carry_yds: ['yd', 1], ball_speed_mph: ['mph', 1], offline_ft: ['yd', 1 / 3], apex_ft: ['yd', 1 / 3] },
    'yards, with the side in yards and the height in feet': { carry_yds: ['yd', 1], ball_speed_mph: ['mph', 1], offline_ft: ['yd', 1 / 3], apex_ft: ['ft', 1] },
    'metres and km/h': { carry_yds: ['m', 0.9144], ball_speed_mph: ['km/h', 1.609344], offline_ft: ['m', 0.3048], apex_ft: ['m', 0.3048] }
  };
  const real = ['dad', 'matthew', 'brother'].flatMap((p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', p + '_golf_data.json'), 'utf8')).sessions.map((s) => C.sessionShots(s).filter((x) => C.isNum(x.carry_yds) && C.isNum(x.ball_speed_mph) && C.isNum(x.offline_ft)))).filter((l) => l.length >= 12);
  ok(real.length >= 8, 'the family’s sessions with enough numbers to go by');
  // the way a ball started, as most launch monitors say it: where it finished without its curve
  const dir = (x) => (C.isNum(x.curve_ft) ? Math.round(Math.atan((x.offline_ft - x.curve_ft) / 3 / x.carry_yds) * 1800 / Math.PI) / 10 : '');
  Object.keys(WAYS).forEach((name) => {
    const W = WAYS[name], keys = Object.keys(W), out = { wrong: 0, asked: 0, all: 0 };
    [true, false].forEach((started) => real.forEach((l) => {
      if (started && !l.every((x) => C.isNum(x.curve_ft))) return;
      const R = read('Club,Carry,Ball Speed,Offline,Height,Launch Angle,Launch Direction\n' + l.map((x) => [x.club].concat(keys.map((k) => (C.isNum(x[k]) ? Math.round(x[k] * W[k][1] * 100) / 100 : '')), col(x, 'launch_deg'), started ? dir(x) : '').join(',')).join('\n'));
      out.all++;
      keys.forEach((k) => { const c = R.cols.find((q) => q.field === k), asked = R.asks.indexOf(k) >= 0; if (c.said || (c.unit !== W[k][0] && !asked)) out.wrong++; if (asked && k !== 'carry_yds' && k !== 'offline_ft') out.wrong++; if (asked && k === 'offline_ft') out.asked++; });
      if ((R.asks.indexOf('carry_yds') >= 0) !== (name === 'metres and km/h')) out.wrong++;
    }));
    eq(out.wrong, 0, `${name}: never wrong, in any of the family’s sessions`);
    ok(out.asked <= out.all * 0.45, `${name}: and he’s asked about the side only when it’s close (${out.asked} of ${out.all})`);
  });
}
eq(['Club,Carry,Ball Speed\n7i,140,104\n7i,138,103', 'Club,Carry (m),Ball Speed\n7i,128,167\n7i,126,166', 'Club,Carry,Ball Speed\n7i,128,46.5\n7i,126,46', 'Club,Carry (m),Total,Club Speed\n7i,128,135,126', 'Club,Carry,Side (m)\n7i,128,-4', 'Club,Carry\n7i,140', 'Club,Carry,Side\n7i,140,-9\n7i,141,12'].map((t) => { const R = read(t); return R.cols.filter((c) => c.unit).map((c) => c.unit + (c.said ? '' : R.asks.indexOf(c.field) >= 0 ? '??' : '?')).join(' '); }),
  ['yd? mph?', 'm km/h?', 'm?? m/s?', 'm m? km/h?', 'm? m', 'yd?', 'yd? yd??'], 'what one says, the rest go by; one that could be either is asked');
eq((() => { const t = 'Club,Carry,Side\n7i,140,-9\n7i,141,12', R = read(t, 'x.csv', { units: { offline_ft: 'ft' } }); return [read(t).asks, R.asks, R.shots.map((x) => x.offline_ft)]; })(), [['offline_ft'], [], [-9, 12]], 'and once he’s said, it isn’t');
// (3.31 × carry^0.7: if a club of his ever strays from it, the thresholds need another look)
ok(['dad', 'matthew', 'brother'].every((p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', p + '_golf_data.json'), 'utf8')).sessions.every((s) => {
  const by = {};
  C.sessionShots(s).forEach((x) => { if (x.carry_yds >= 30 && C.isNum(x.ball_speed_mph)) (by[x.club] = by[x.club] || []).push(x.ball_speed_mph / (3.31 * Math.pow(x.carry_yds, 0.697))); });
  return Object.keys(by).every((c) => { const r = C.quantile(by[c], 0.25); return by[c].length < 5 || (r > 0.8 && r < 1.15); });
})), 'how fast each club’s balls leave goes with how far they carry, for all of the family');
eq(only(read('Club,Carry,Ball Speed\n7i,140 yds,104 mph\n7i,128 m,46.5 m/s').shots[1], ['carry_yds', 'ball_speed_mph']), [140, 104], 'a unit in the cell itself goes for that cell');

section('shots from a file: something wrong or missing');
eq([read(SHOTS.map((x) => `${x.club},${x.carry},${x.ball}`).join('\n')), read('Item,Price\nMilk,3.40'), read('Club,Carry,Ball Speed\n7i,,104\nPW,--,82'), F.read([{ name: 'a.pdf', cant: 'pdf' }], {})].map((R) => [R.ok, R.bad.map((b) => b.why), R.shots.length]),
  [[false, ['nohead'], 0], [false, ['nohead'], 0], [false, ['noshots'], 0], [false, ['pdf'], 0]], 'no names, not shots, no carries, not a list');
eq((() => { const R = read('Club,Carry (yds),Ball Speed (mph),Spin Rate (rpm)\n7 Iron,--,104,0\n7 Iron,140,N/A,"5,600"\n7 Iron,1400,104,5600\n7 Iron,139,0,0\n7 Iron,138,103,99999\nPutter,10,8,300\n,,,'); return [R.shots.map((x) => only(x, ['carry_yds', 'ball_speed_mph', 'spin_rpm'])), R.left]; })(),
  [[[140, null, 5600], [139, null, null], [138, 103, null]], { sums: 0, carry: 2, putts: 1, odd: 1, twice: 0, over: 0, others: 0 }], 'a row with no carry it could be is left out; a speed or a spin of 0 wasn’t measured; a number no ball could do is left blank; putts aren’t shots here');
eq((() => { const R = read('Club,Carry,Side\n7i,140,5\n7i,141,12'); return [R.sides, R.shots.map((x) => x.offline_ft), read('Club,Carry,Side\n7i,140,5\n7i,141,0').shots.map((x) => x.offline_ft)]; })(), ['none', [undefined, undefined], [undefined, 0]], 'a side with no left or right in the whole file is left blank, but not a 0');
eq((() => { const R = read('Club,Carry,Side\n7i,140,5 L\n7i,141,12\n7i,139,R 3'); return [R.sides, R.shots.map((x) => x.offline_ft), R.left.odd]; })(), ['letters', [-15, undefined, 9], 1], 'and one number that says neither, when the others do');
eq(read('Club,Carry,Offline\n7i,140,-5\n7i,141,12', 'x.csv', { flip: true }).shots.map((x) => x.offline_ft), [15, -36], 'left and right the other way round, when he says so');
eq((() => { const R = read('Carry,Ball Speed\n140,104\n141,105'); return [R.clubs, read('Carry,Ball Speed\n140,104', 'My 7 iron.csv').clubs]; })(), [[{ words: '', club: null, n: 2 }], [{ words: '', club: '7i', n: 1 }]], 'no club said, so he’s asked, unless the file’s name does');
eq((() => { const t = 'Club Name,Carry\nMy Blade,150\n7i,140\nMy Blade,152\n8i,130'; return [read(t).clubs, read(t, 'x.csv', { clubs: { 'My Blade': '4i', '8i': 'putter' } }).shots.map((x) => x.club)]; })(), [[{ words: 'My Blade', club: null, n: 2 }, { words: '7i', club: '7i', n: 1 }, { words: '8i', club: '8i', n: 1 }], ['4i', '7i', '4i']], 'a club it doesn’t know, and the one he says it is');
eq((() => { const t = 'Club,Dist,Total\n7i,140,150\n7i,141,152', R = read(t, 'x.csv', { cols: { Dist: 'carry_yds' }, units: { carry_yds: 'm' } }); return [read(t).ok, R.shots.map((x) => x.carry_yds), R.cols.map((c) => c.field)]; })(), [false, [153.1, 154.2], ['club', 'carry_yds', 'total_yds']], 'a column he names, and the unit he says it’s in');
eq(read('Club,Carry,Avg Carry,Total\n7i,140,139,150', 'x.csv', { cols: { 'Avg Carry': 'carry_yds' } }).cols.map((c) => c.field), ['club', 'ignore', 'carry_yds', 'total_yds'], 'one column to a number');
eq([read('Club,Carry,Total\nPW,100,104\n9i,115,120\n8i,128,134\n7i,140,147').averages, read('Club,Carry,Total\nPW,100,104\n9i,115,120\n8i,128,134\n7i,140,147\n7i,141,148').averages, read('Time,Club,Carry\n10:01,PW,100\n10:02,9i,115\n10:03,8i,128\n10:04,7i,140').averages], [true, false, false], 'a row for each club and no times could be averages');
eq((() => { const R = read('Club averages\nClub,Carry,Total\nPW,100,104\n7i,140,147\nShots\nClub,Carry,Total,Time (s)\nPW,99,103,5\nPW,101,105,5.1\n7 Iron (Average),140,147,5.4\n7i,140,147,5.5\nMax,150,150,6'); return [R.shots.map((x) => [x.club, x.carry_yds, x.hang_time_s]), R.left.sums]; })(), [[['PW', 99, 5], ['PW', 101, 5.1], ['7i', 140, 5.5]], 4], 'a table of averages over the shots, and rows of them among them, are left out');
eq(read('Session summary\nClub,Carry\n7i,140\n7i,141').shots.length, 2, 'but not when there’s nothing else in the file');
eq((() => { const R = read('DATE: 11/08/2026\nPLAYER: Someone\n7 IRON\nCarry,Total\n140,150\n141,152\nDATE: 11/15/2026\nPLAYER: Someone\nDRIVER\nCarry,Offline,Total\n220,5 L,240\nExported 12/01/2026\nPW\nTotal,Carry\n104,100'); return [F.sessions(R.shots).map((s) => [s.date, s.shots.length]), R.shots.map((x) => [x.club, x.carry_yds, x.total_yds, x.offline_ft == null ? null : x.offline_ft])]; })(),
  [[['2026-11-08', 2], ['2026-11-15', 2]], [['7i', 140, 150, null], ['7i', 141, 152, null], ['Driver', 220, 240, -15], ['PW', 100, 104, null]]], 'a day over each block, not the day it was saved; and blocks laid out differently');
eq(read('Shot,Club,Carry\n4,Driver,220\n3,7i,140\n2,7i,139\n1,PW,100').shots.map((x) => x.club), ['PW', '7i', '7i', 'Driver'], 'the newest first, put back in order by their numbers');
eq(read('Time,Club,Carry\n2:47 PM,Driver,220\n2:46 PM,7i,140\n2:46 PM,7i,139\n2:44 PM,PW,100').shots.map((x) => x.carry_yds), [100, 139, 140, 220], 'or by their times, with two in the same minute turned round too');
eq(read('Club,Carry\n' + Array(3005).fill('7i,140').join('\n')).left.over, 5, 'three thousand at once, and it says how many more there were');

eq((() => { const t = 'Player,Club,Carry,Side\nAnn,7i,140,-9\nBob,7i,141,12\nBOB,PW,100,3\nBob,Putter,3,0', R = read(t), B = read(t, 'x.csv', { who: 'Bob' }); return [R.who, R.left.others, B.who, B.shots.map((x) => x.club), B.left.others]; })(), [[{ name: 'Bob', n: 2 }, { name: 'Ann', n: 1 }], 0, [{ name: 'Bob', n: 2 }, { name: 'Ann', n: 1 }], ['7i', 'PW'], 1], 'two people’s shots: how many each, and only his once he’s said');
eq((() => { const t = 'PLAYER: Ann\n7 IRON\nCarry,Total\n140,150\nPLAYER: Bob\nDRIVER\nCarry,Total\n240,250\n241,251'; return [read(t).who, read(t, 'x.csv', { who: 'Ann' }).shots.map((x) => x.club), read(t.replace('Bob', 'Ann')).who]; })(), [[{ name: 'Bob', n: 2 }, { name: 'Ann', n: 1 }], ['7i'], []], 'or on a line over them; one person’s isn’t worth asking');
eq((() => { const at = (n) => read('Date,Club,Carry\n' + Array.from({ length: n }, (_, i) => `11/15/2026 10:35 AM,7i,${130 + i}`).join('\n')).shots.map((x) => x.time); return [at(6), at(7), read('Date,Club,Carry\n' + Array.from({ length: 7 }, (_, i) => `11/15/2026 10:35 AM,7i,${130 + i}`).join('\n')).shots[0].date]; })(), [Array(6).fill('10:35'), Array(7).fill(null), '2026-11-15'], 'a moment they all share is when the session began, not when each was hit');
eq([read('Date,Club,Carry\n12/30/2026,7i,130\n12/29/2026,7i,131').shots.map((x) => x.date), read('Date,Club,Carry\n12/30/2026,7i,130', 'x.csv', null, { today: '' }).shots[0].date], [['', '2026-12-29'], '2026-12-30'], 'a day that hasn’t come yet isn’t when they were hit');
eq((() => { const R = read('Club,Carry\nBig Bertha,210\n7i,140\nBig Bertha,211', 'x.csv', { clubs: { 'Big Bertha': 'out' } }); return [R.shots.map((x) => x.club), R.clubs]; })(), [['7i'], [{ words: '7i', club: '7i', n: 1 }, { words: 'Big Bertha', club: 'out', n: 2 }]], 'a club he’s left out goes, and it’s still there to put back');
eq((() => { const t = 'Club,Carry\n7i,140\nChipper,\nChipper,30\nPutter,3\nPW,100', keys = (fix) => F.read([{ id: 4, name: 'x.csv', rows: F.rowsOf(t) }], { bag: BAG, fix }).shots.map((x) => x.key); return [keys(), keys({ clubs: { '7i': 'out' } }), keys({ clubs: { Chipper: 'putter' } })]; })(), [['4:0', '4:1', '4:3'], ['4:1', '4:3'], ['4:0', '4:3']], 'each shot keeps its own key, its file and its row there (one with no numbers isn’t one), whatever he changes');
eq((() => { const R = read('Club,Carry\n' + Array.from({ length: 3005 }, (_, i) => `7i,${100 + (i % 50)}`).join('\n')); return [R.shots.length, R.shots[0].key, R.shots[2999].key]; })(), [3000, '0:5', '0:3004'], 'of too many, the newest are the ones it keeps');

section('shots from a file: what he’s asked');
{
  const said = (t, fix) => { const R = read(t, 'x.csv', fix); return R.asks.map((f) => { const a = F.ask(f, R.eg[f]); return [a.say, a.opts.map((o) => o.name + (o.is ? ` (${o.is})` : '')).join(', ')]; }); };
  eq(said('Time,Club,Carry,Side\n10:09,7i,140,-9\n10:10,7i,141,12\n10:12,PW,100,3'), [['The 10:09 AM 7 iron that carried 140 yds finished 9 to the left. Is that yards or feet?', 'Yards, Feet (3 yds)']], 'about a side, with one of his own shots, and what it would come to');
  eq(said('Club,Carry,Ball Speed\n7i,128,46.5\n7i,126,46'), [['The 7 iron carried 126. Is that yards or meters?', 'Yards, Meters (138 yds)']], 'about a carry');
  eq(said('Club,Carry (yds),Height\n7i,140,25\n7i,141,26'), [['The 7 iron that carried 140 yds went 25 high. Is that feet, yards or meters?', 'Feet, Yards (75 ft), Meters (82 ft)']], 'and about a height');
  eq([F.ask('club_speed_mph', { club: 'Driver', time: null, carry: 220, n: 41 }), F.ask('curve_ft', { club: null, time: '14:07', carry: 220, n: -41 })].map((a) => [a.say, a.opts.map((o) => o.is)]), [['The driver’s club speed was 41. Is that mph, km/h or m/s?', ['', '25.5 mph', '91.7 mph']], ['The 2:07 PM shot that carried 220 yds curved 41 to the left. Is that yards or feet?', ['', '13.7 yds']]], 'the rest of them');
  eq(F.ask('offline_ft', null).say, 'Is that yards or feet?', 'or with no shot to ask it about');
  ok(Object.keys(F.UNITS).every((f) => F.UNITS[f].every((u) => F.NAMES[u] && C.isNum(C.parseCell('10', f, u)))), 'every unit it can ask about is one the numbers can be in');
}

section('shots from a file: several at once');
{
  const one = (n, more) => ({ name: `DrivingRange-2026-11-${n}.csv`, rows: F.rowsOf('Date,Club Type,Carry,Side\n' + more) });
  const a = one(14, '11/14/2026 10:00:01 AM,7 Iron,140,5\n11/14/2026 10:01:01 AM,7 Iron,141,8'), b = one(15, '11/15/2026 10:00:01 AM,7 Iron,142,-5'), all = { name: 'all.csv', rows: F.rowsOf('Date,Club Type,Carry (yds),Side\n11/15/2026 10:00:01 AM,7 Iron,142,-5\n11/15/2026 10:09:01 AM,Driver,220,9') };
  let R = F.read([b, a, { name: 'notes.txt', rows: F.rowsOf('Hi there') }, { name: 'x.pdf', cant: 'pdf' }], { bag: BAG });
  eq([F.sessions(R.shots).map((s) => [s.date, s.device, s.shots.length]), R.shots.map((x) => x.offline_ft), R.bad], [[['2026-11-14', 'Garmin Approach R10', 2], ['2026-11-15', 'Garmin Approach R10', 1]], [15, 24, -15], [{ name: 'notes.txt', why: 'nohead' }, { name: 'x.pdf', why: 'pdf' }]], 'a day each, in order; a minus in one says how the ones like it go; and which couldn’t be read');
  R = F.read([a, b, all], { bag: BAG });
  eq([R.shots.length, R.left.twice, R.cols.map((c) => c.raw)], [4, 1, ['Date', 'Club Type', 'Carry', 'Side', 'Carry (yds)']], 'a shot in two of them counts once');
  eq(F.sessions([{ date: '', device: '' }, { date: '2026-11-15', device: '' }, { date: '', device: 'TrackMan' }], '2026-11-15', 'TrackMan').map((s) => [s.date, s.device, s.shots.length]), [['2026-11-15', 'TrackMan', 3]], 'what he says fills in what the files don’t');
}

section('shots from a file: what the session says about them');
eq([['Club,Carry (yds),Side (yds)\n7i,140,-3\n7i,141,4', 0], ['Club,Carry (yds),Ball Speed,Side\n7i,140,104,3\n7i,141,105,4', 0], ['Club,Carry (yds),Ball Speed,Spin\n7i,140,104,5600\n7i,141,105,5610', 1]].map(([x]) => { const R = read(x); return F.sessionNotes(R, R.shots); }), [[C.FROM_FILE], [C.FROM_FILE, 'The file doesn’t give these units, so they were read as: ball speed in mph.', 'The file doesn’t say which side the sideways numbers are to, so they were left out.'], [C.FROM_FILE, 'The file doesn’t give these units, so they were read as: ball speed in mph.']], 'where they’re from, the units it had to work out, and a side nobody can tell');
eq((() => { const R = read(LAY.gspro().text, LAY.gspro().name); return F.sessionNotes(R, R.shots)[1]; })(), 'The file doesn’t give these units, so they were read as: ball speed in mph, club speed in mph, carry in yards, total in yards, apex in feet and offline in yards.', 'every one of them, when it gives none');
eq([C.notGiven([{ carry_yds: 140, ball_speed_mph: 104 }, { carry_yds: 1, spin_rpm: 5600 }]).join(), C.notGiven([]).length], ['total_yds,club_speed_mph,smash_factor,launch_deg,apex_ft,landing_deg,hang_time_s,curve_ft,offline_ft', 11], 'and the numbers none of them has');

section('shots from a file: rows out of a picture’s list (js/list.js), and a curve’s unit');
{
  const rows = [['Club', 'Carry (yds)', 'Ball speed', 'Side (yds)'], ['7i', '140', '104', '3 L'], ['', '99', '', ''], ['7i', '141.5', '', '0'], ['Average', '140', '104', '1 L']].map((r, i) => Object.assign(r, i ? { from: `1-${i - 1}` } : null)), pic = { id: 2, name: '', rows };
  const R = F.read([pic], { bag: BAG, today: '2026-12-29' });
  eq([R.shots.map((x) => only(x, ['key', 'from', 'club', 'carry_yds', 'ball_speed_mph', 'offline_ft'])), R.left.sums], [[['p:1-0', '1-0', '7i', 140, 104, -9], ['p:1-1', '1-1', null, 99, null, null], ['p:1-2', '1-2', '7i', 141.5, null, 0]], 1], 'each shot says which row it is, and one with only its carry is still a shot, not a line between them');
  eq([1, 2].map((n) => F.sessionNotes(R, R.shots, n)), ['a photo', '2 photos'].map((t) => [`From ${t} of the launch monitor’s screen, read by the tracker.`, 'The screen doesn’t give these units, so they were read as: ball speed in mph.']), 'the session says they’re from a photo, not a file');
  const B = F.read([{ id: 1, name: 'x.csv', rows: F.rowsOf('Club,Carry (yds),Ball Speed\n7i,140,104') }, pic], { bag: BAG, today: '2026-12-29' });
  eq([B.shots.map((x) => x.from || x.key), F.sessionNotes(B, B.shots, 1)], [['1:0', '1-0', '1-1', '1-2'], [C.FROM_FILE, 'From a photo of the launch monitor’s screen, read by the tracker.', 'They don’t give these units, so they were read as: ball speed in mph.']], 'or from both');
}
eq(['Curve\n7i,140,104,12 L\n7i,141,105,8 R', 'Side (yds),Curve\n7i,140,104,12 L,4 L\n7i,141,105,8 R,3 R', 'Curve (ft)\n7i,140,104,12 L\n7i,141,105,8 R'].map((t) => { const R = read(`Club,Carry (yds),Ball Speed (mph),${t}`); return [R.asks, R.shots.map((x) => x.curve_ft)]; }), [[['curve_ft'], [-36, 24]], [[], [-12, 9]], [[], [-12, 8]]],
  'a curve with no unit goes by the offline’s, and with none of those to go by he’s asked');

section('shots from a file: Excel');
global.T.wait.push((async () => {
  const rows = [['Session', 'Nov 15 2026'], [], ['Date', 'Club', 'Carry (yds)', 'Side & more (yds)', 'Ball Speed'], [46341.6160764, '7 Iron', 140.20000000000002, '3.1 L', 104], [46341.6167824, 'Pitching Wedge', 100, '2 R', 82.5]];
  const want = [['7i', '2026-11-15', '14:47', 140.2, 104], ['PW', '2026-11-15', '14:48', 100, 82.5]], got = (R) => R.shots.map((x) => only(x, ['club', 'date', 'time', 'carry_yds', 'ball_speed_mph']));
  for (const how of ['', 'inline', 'prefix', 'stored']) {
    const o = await F.open(excel([{ name: 'Sheet1', rows }], how));
    eq([o.cant || '', o.rows && o.rows[1], got(F.read([{ name: 'x.xlsx', rows: o.rows || [] }], { bag: BAG }))], ['', ['Date', 'Club', 'Carry (yds)', 'Side & more (yds)', 'Ball Speed'], want], `a sheet’s shots, days and times${how ? ` (${how})` : ''}`);
  }
  const clubs = await F.open(excel([{ name: '7 Iron', rows: [['Carry', 'Total'], [140, 150]] }, { name: 'Old', hidden: true, rows: [['Carry', 'Total'], [99, 99]] }, { name: 'PW', rows: [['Carry', 'Total'], [100, 104]] }]));
  eq(F.read([{ name: 'x.xlsx', rows: clubs.rows }], {}).shots.map((x) => [x.club, x.carry_yds]), [['7i', 140], ['PW', 100]], 'a sheet for each club, without the hidden one');
  const broken = excel([{ name: 'S', rows }]);
  eq([(await F.open(zip({ 'shots.csv': 'Club,Carry' }))).cant, (await F.open(broken.slice(0, 200))).cant, (await F.open(bytes('%PDF-1.4'))).cant, (await F.open(bytes('Club,Carry\n7i,140'))).rows.length], ['zip', 'excel', 'pdf', 2], 'a zip that isn’t Excel’s, one cut short, and the others');
  eq([(await F.open(zip({ 'Index/Document.iwa': 'x' }), 'Range.numbers')).cant, (await F.open(zip({ 'Index/Document.iwa': 'x' }), 'Range.zip')).cant], ['numbers', 'zip'], 'and a Numbers file, by its name');
  const Unzip = global.DecompressionStream;
  global.DecompressionStream = undefined;
  try { eq([(await F.open(excel([{ name: 'S', rows }]))).cant, (await F.open(bytes('Club,Carry\n7i,140'))).rows.length], ['excel', 2], 'on a phone too old to open an Excel file, it says so, and a CSV still reads'); } finally { global.DecompressionStream = Unzip; }
})());
