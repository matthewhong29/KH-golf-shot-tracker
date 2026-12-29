// Ten made-up shots, and the same ones written the way each launch monitor's app lays its file out, for the tests of
// js/files.js and scripts/file-check.js. The layouts are from what people say about those files (README, "Shots from a
// file", has the links); every shot in them is invented. And an Excel file of any rows (excel).
'use strict';
const zlib = require('zlib');
const r = (v, d) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
const SHOTS = [
  // club, carry, total, side (yds, - left), ball mph, club mph, launch, dir, apex ft, land, hang, spin, time
  ['PW', 101.2, 104.8, -3.1, 82.4, 68.9, 30.2, -1.4, 79.3, 49.1, 5.1, 7420, '10:02:11'],
  ['PW', 98.7, 101.9, 6.4, 80.9, 68.1, 29.1, 2.2, 74.6, 48.0, 4.9, 7105, '10:02:48'],
  ['PW', 41.3, 63.5, 1.2, 61.7, 66.0, 11.8, 0.6, 10.4, 17.2, 1.9, 3980, '10:03:30'],
  ['7i', 137.6, 146.9, -9.8, 104.3, 78.8, 20.6, -2.9, 77.5, 41.7, 5.4, 5610, '10:09:05'],
  ['7i', 141.0, 151.2, 4.5, 106.1, 79.6, 19.4, 1.1, 74.9, 39.8, 5.4, 5344, '10:09:52'],
  ['7i', 129.9, 138.0, 12.3, 100.8, 78.1, 22.3, 4.0, 79.2, 43.2, 5.3, 5907, '10:10:40'],
  ['5hy', 168.4, 183.7, -15.6, 121.5, 87.0, 15.9, -4.2, 71.2, 35.0, 5.6, 4210, '10:21:16'],
  ['5hy', 172.2, 186.1, 8.0, 123.0, 87.9, 16.4, 1.7, 76.8, 36.3, 5.8, 4355, '10:22:02'],
  ['Driver', 211.8, 236.4, 21.9, 141.2, 98.3, 12.7, 4.8, 74.1, 32.1, 6.0, 2890, '10:33:19'],
  ['Driver', 218.5, 243.0, -17.7, 144.0, 99.1, 13.3, -3.7, 82.0, 34.0, 6.2, 2744, '10:34:08']
].map((x) => ({ club: x[0], carry: x[1], total: x[2], side: x[3], ball: x[4], head: x[5], up: x[6], dir: x[7], apex: x[8], land: x[9], hang: x[10], spin: x[11], t: x[12] }));
const NAME = { PW: 'Pitching Wedge', '7i': '7 Iron', '5hy': '5 Hybrid', Driver: 'Driver' };
const lr = (v, d) => (v === 0 ? r(0, d) : `${r(Math.abs(v), d)} ${v < 0 ? 'L' : 'R'}`);
const smash = (x) => x.ball / x.head;
const by = (list) => { const out = []; list.forEach((x) => { let g = out.find((o) => o.club === x.club); if (!g) out.push(g = { club: x.club, list: [] }); g.list.push(x); }); return out; };
const avg = (l, k) => l.reduce((a, x) => a + x[k], 0) / l.length;
const ap = (t) => { const [h, m, s] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

const LAY = {
  // two rows of names, one of them units; minus is left; newest first
  garmin: () => ({ name: 'DrivingRange-2026-11-15 10_35_00 +0000.csv', text: '\ufeff' + ['Date,Player,Club Name,Club Type,Club Speed,Attack Angle,Club Path,Club Face,Face to Path,Ball Speed,Smash Factor,Launch Angle,Launch Direction,Backspin,Sidespin,Spin Rate,Spin Rate Type,Spin Axis,Apex Height,Carry Distance,Carry Deviation Angle,Carry Deviation Distance,Total Distance,Total Deviation Angle,Total Deviation Distance,Note,Tag,Air Density,Temperature,Air Pressure,Relative Humidity',
    ',,,,[mph],[deg],[deg],[deg],[deg],[mph],,[deg],[deg],[rpm],[rpm],[rpm],,[deg],[ft],[yd],[deg],[yd],[yd],[deg],[yd],,,[g/L],[deg F],[kPa],[%]'].concat(
    SHOTS.slice().reverse().map((x) => ['11/15/2026 ' + ap(x.t), 'Someone', '', NAME[x.club], r(x.head, 6), '-2.100000', '1.400000', '0.900000', '-0.500000', r(x.ball, 6), r(smash(x), 6), r(x.up, 6), r(x.dir, 6), String(x.spin - 40), '312', String(x.spin), 'Estimated', '3.100000', r(x.apex, 6), r(x.carry, 6), '1.000000', r(x.side * 0.9, 6), r(x.total, 6), '1.200000', r(x.side, 6), '', '', '1.194000', '61.000000', '101.100000', '55.000000'].join(','))).join('\r\n') }),
  // a title, then the clubs one after another in a column, each with its averages under it; numbers in quotes
  rapsodo: () => ({ name: 'mlm2pro_shotexport_111526.csv', text: ['"Rapsodo MLM2PRO: Someone - 11/15/2026 10:35 AM"', '', '"Club Type","Club Brand","Club Model","Carry Distance","Total Distance","Ball Speed","Launch Angle","Launch Direction","Apex","Side Carry","Club Speed","Smash Factor","Descent Angle","Attack Angle","Club Path","Club Data Est Type","Spin Rate","Spin Axis"'].concat(
    ...by(SHOTS).map((g) => g.list.map((x) => `"${x.club === '5hy' ? '5h' : x.club === 'Driver' ? 'd' : x.club.toLowerCase()}","Callaway","Edge","${r(x.carry, 1)}","${r(x.total, 1)}","${r(x.ball, 1)}","${r(x.up, 1)}","${r(x.dir, 1)}","${r(x.apex, 1)}","${r(x.side, 1)}","${r(x.head, 1)}","${r(smash(x), 2)}","${r(x.land, 1)}","-2.1","1.4","2","${x.spin}","3.1"`)
      .concat([`"Average","","","${r(avg(g.list, 'carry'), 1)}","${r(avg(g.list, 'total'), 1)}","${r(avg(g.list, 'ball'), 1)}","","","","","","","","","","","",""`, '"Std. Dev.","","","3.1","4.0","1.9","","","","","","","","","","","",""', '']))).join('\n') }),
  // a line for the club over its shots, the names again for each, L and R after the number, averages in the shot's column
  skytrak: () => ({ name: 'ShotsHistory.csv', text: ['SkyTrak Shot History', 'DATE: 11/15/2026', 'PLAYER: Someone', ''].concat(...by(SHOTS).map((g) => [NAME[g.club].toUpperCase(), 'SHOT,HAND,BALL SPEED (MPH),LAUNCH ANGLE (DEG),SIDE ANGLE (DEG),BACK SPIN (RPM),SIDE SPIN (RPM),CLUB SPEED (MPH),SMASH FACTOR,CARRY (YDS),TOTAL (YDS),ROLL (YDS),OFFLINE (YDS),FLIGHT TIME (SEC),PEAK HEIGHT (YDS),DESCENT ANGLE (DEG),SHOT SCORE']
    .concat(g.list.map((x, i) => [i + 1, 'R', r(x.ball, 1), r(x.up, 1), lr(x.dir, 1), x.spin, '120 R', r(x.head, 1), r(smash(x), 2), r(x.carry, 1), r(x.total, 1), r(x.total - x.carry, 1), lr(x.side, 1), r(x.hang, 1), r(x.apex / 3, 1), r(x.land, 1), 71].join(',')), [['AVG', '', r(avg(g.list, 'ball'), 1), '', '', '', '', '', '', r(avg(g.list, 'carry'), 1), r(avg(g.list, 'total'), 1), '', '', '', '', '', ''].join(','), '']))).join('\r\n') }),
  // no date in it at all, and the file is always called stats.csv
  flightscope: () => ({ name: 'stats.csv', text: ['Shot,Club,Carry (yds),Total (yds),Roll (yds),Ball (mph),Club (mph),Smash,Spin (rpm),Height (ft),Time (s),Launch V (°),Launch H (°),Lateral (yds),AOA (°),Spin Loft (°)'].concat(
    SHOTS.map((x, i) => [i + 1, x.club === 'Driver' ? 'Driver' : x.club === '5hy' ? '5 Hybrid' : x.club === '7i' ? '7 Iron' : 'Pitching Wedge', r(x.carry, 1), r(x.total, 1), r(x.total - x.carry, 1), r(x.ball, 1), r(x.head, 1), r(smash(x), 2), x.spin, r(x.apex, 0), r(x.hang, 1), r(x.up, 1), lr(x.dir, 1), lr(x.side, 1), '-2.1', '30.0'].join(','))).join('\n') }),
  // a block a club with an average, L and R in front, the height in yards
  foresight: () => ({ name: 'GCQuad session.csv', text: ['Foresight Sports - Shot Analysis', 'Session,Nov 15 2026 10:35 AM'].concat(...by(SHOTS).map((g) => ['Club: ' + NAME[g.club], ' ,Ball Speed,Launch Angle,Azimuth,Total Spin,Side Spin,Tilt Angle,Carry,Total,Peak Height,Descent Angle,Offline,Club Head Speed,Efficiency', ',mph,deg,deg,rpm,rpm,deg,yds,yds,yds,deg,yds,mph,'].concat(
    g.list.map((x, i) => [i + 1, r(x.ball, 1), r(x.up, 1), `${x.dir < 0 ? 'L' : 'R'} ${r(Math.abs(x.dir), 1)}`, x.spin, 'R 120', 'R 1.2', r(x.carry, 1), r(x.total, 1), r(x.apex / 3, 1), r(x.land, 1), `${x.side < 0 ? 'L' : 'R'} ${r(Math.abs(x.side), 1)}`, r(x.head, 1), r(smash(x), 2)].join(',')), [['Average', r(avg(g.list, 'ball'), 1), '', '', '', '', '', r(avg(g.list, 'carry'), 1), '', '', '', '', '', ''].join(','), '']))).join('\r\n') }),
  // Excel's line first, and a table with every number twice
  trackman: () => ({ name: 'TrackMan Shot Analysis.csv', text: ['sep=,', 'Date,Club,Club Speed,Attack Angle,Ball Speed,Smash Factor,Launch Angle,Launch Direction,Spin Rate,Max Height - Height,Carry Flat - Length,Carry Flat - Side,Carry Flat - Land. Angle,Est. Total Flat - Length,Est. Total Flat - Side,Curve,Hang Time',
    ',,[mph],[deg],[mph],[],[deg],[deg],[rpm],[ft],[yds],[yds],[deg],[yds],[yds],[ft],[s]'].concat(SHOTS.map((x) => ['2026-11-15 ' + x.t, NAME[x.club].replace(' ', ''), r(x.head, 1), '-2.1', r(x.ball, 1), r(smash(x), 2), r(x.up, 1), r(x.dir, 1), x.spin, r(x.apex, 1), r(x.carry, 1), r(x.side * 0.9, 1), r(x.land, 1), r(x.total, 1), r(x.side, 1), '4.2', r(x.hang, 1)].join(','))).join('\r\n'), utf16: true }),
  // names run together, no units, nobody's said which way is which but there are minuses
  gspro: () => ({ name: 'GSPro_range.csv', text: ['ShotNo,Club,BallSpeed,ClubSpeed,VLA,HLA,BackSpin,SideSpin,Carry,TotalDistance,PeakHeight,Descent,Offline,AoA,Path,FaceToTarget,FaceToPath,SmashFactor,DateTime'].concat(
    SHOTS.map((x, i) => [i + 1, { PW: 'PW', '7i': 'I7', '5hy': 'H5', Driver: 'DR' }[x.club], r(x.ball, 1), r(x.head, 1), r(x.up, 1), r(x.dir, 1), x.spin, 110, r(x.carry, 1), r(x.total, 1), r(x.apex, 1), r(x.land, 1), r(x.side, 1), '-2', '1', '0.5', '-0.5', r(smash(x), 2), '2026-11-15T' + x.t].join(','))).join('\n') }),
  // Europe: semicolons, decimal commas, metres, km/h and the day first
  europe: () => ({ name: 'range.csv', text: ['Date;Time;Club;Carry (m);Total (m);Ball Speed (km/h);Club Speed (km/h);Launch Angle (°);Height (m);Side Total (m);Spin Rate (rpm)'].concat(
    SHOTS.map((x) => ['15.11.2026', x.t, NAME[x.club], r(x.carry * 0.9144, 1), r(x.total * 0.9144, 1), r(x.ball * 1.609344, 1), r(x.head * 1.609344, 1), r(x.up, 1), r(x.apex * 0.3048, 1), r(x.side * 0.9144, 1), x.spin].map((c) => String(c).replace(/(\d)\.(\d+)$/, (m, a, b, i, all) => (/\d\.\d+\.\d/.test(all) || /^\d\d\.\d\d\.\d{4}$/.test(all) ? m : `${a},${b}`))).join(';'))).join('\r\n') })
};

// An Excel file (.xlsx): a zip with a little XML for each sheet. sheets: [{ name, rows, hidden }]; a cell that's a
// number is one, anything else is words. how: 'inline' keeps the words in their cells, as some programs do, 'prefix'
// puts one on every tag, and 'stored' packs nothing.
function excel(sheets, how) {
  const x = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), strings = [], col = (i) => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
  const cell = (v, i, n) => {
    if (v === '' || v == null) return '';
    if (typeof v === 'number') return `<c r="${col(i)}${n}" s="2"><v>${v}</v></c>`;
    if (how === 'inline') return `<c r="${col(i)}${n}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    if (strings.indexOf(v) < 0) strings.push(v);
    return `<c r="${col(i)}${n}" t="s"><v>${strings.indexOf(v)}</v></c>`;
  };
  const files = { '[Content_Types].xml': '<Types/>' };
  sheets.forEach((s, k) => { files[`xl/worksheets/sheet${k + 1}.xml`] = `<?xml version="1.0"?><worksheet><dimension ref="A1"/><sheetData>${s.rows.map((r, n) => `<row r="${n + 1}">${r.map((v, i) => cell(v, i, n + 1)).join('')}</row>`).join('')}</sheetData></worksheet>`; });
  files['xl/workbook.xml'] = `<?xml version="1.0"?><workbook xmlns:r="x"><sheets>${sheets.map((s, k) => `<sheet name="${x(s.name)}" sheetId="${k + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${k + 1}"/>`).join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<Relationships>${sheets.map((s, k) => `<Relationship Id="rId${k + 1}" Type="t" Target="${k % 2 ? '/xl/' : ''}worksheets/sheet${k + 1}.xml"/>`).join('')}</Relationships>`;
  // (words can be in several pieces, each with its own look)
  if (strings.length) files['xl/sharedStrings.xml'] = `<sst>${strings.map((t, i) => (i % 2 && t.length > 2 ? `<si><r><rPr><b/></rPr><t>${x(t.slice(0, 2))}</t></r><r><t xml:space="preserve">${x(t.slice(2))}</t></r></si>` : `<si><t>${x(t)}</t></si>`)).join('')}</sst>`;
  if (how === 'prefix') Object.keys(files).forEach((f) => { files[f] = files[f].replace(/<(\/?)(\w)/g, '<$1x:$2'); });
  return zip(files, how === 'stored');
}
function zip(files, stored) {
  const parts = [], list = [];
  let at = 0;
  Object.keys(files).forEach((name) => {
    const raw = Buffer.from(files[name]), body = stored ? raw : zlib.deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), d = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(stored ? 0 : 8, 8); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(stored ? 0 : 8, 10); d.writeUInt32LE(body.length, 20); d.writeUInt32LE(raw.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(at, 42);
    parts.push(h, n, body); list.push(d, n);
    at += 30 + n.length + body.length;
  });
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, dir, end]));
}
module.exports = { SHOTS, LAY, NAME, excel, zip };
