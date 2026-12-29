// GolfCourses: real courses for the Game tab and the Rounds tab's stat book; the node tests
// load it too.
//
// Each course on the map (list, get): its scorecard (par, each set of tees' yardage and the handicap row for every
// hole, with a short note from course guides; and, where the USGA's Course Rating and Slope
// Database has them, each set of tees' course rating and slope: the men's, for the 18 holes and
// each nine, `nines`), and two files of its own in js/courses/, loaded when a
// round on it starts (load), so the page doesn't fetch every course on every visit: its map
// (COURSE.js: the ground as mapped in OpenStreetMap, © OpenStreetMap contributors, ODbL)
// and the height of its ground (COURSE-elev.js: from the USGS 3D Elevation Program). In
// node every course's files are loaded at once. `surveyed`: its heights and every one of its
// trees come from the USGS's laser survey of that year.
//
// `area`: the part of the country it's in, by the name people there use (the list of courses to pick from
// is in these, and its search finds them).
//
// And courses with a scorecard and no map (cards), for the stat book only. card(id) finds a
// course of either kind. `by`: whose scorecard it is, when nobody has checked it against the
// one at the course yet, so the page says so.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require);
  else root.GolfCourses = factory(null);
})(typeof self !== 'undefined' ? self : this, function (req) {
  'use strict';

  var HARDING = {
    id: 'harding-park',
    name: 'TPC Harding Park',
    place: 'San Francisco, California',
    area: 'San Francisco',
    blurb: 'A public course on Lake Merced, lined with tall cypress trees. It has hosted the PGA Championship.',
    water: 'Lake Merced',
    tees: [
      { id: 'blue', name: 'Blue', yds: 6845, rating: 73.5, slope: 131, nines: { front: { rating: 36.6, slope: 131 }, back: { rating: 36.9, slope: 131 } } },
      { id: 'white', name: 'White', yds: 6405, rating: 71.2, slope: 127, nines: { front: { rating: 35.6, slope: 126 }, back: { rating: 35.6, slope: 128 } } },
      { id: 'red', name: 'Red', yds: 5875, rating: 67.7, slope: 122, nines: { front: { rating: 34.2, slope: 123 }, back: { rating: 33.5, slope: 121 } } },
      { id: 'gold', name: 'Gold', yds: 5375, rating: 65.5, slope: 116, nines: { front: { rating: 32.8, slope: 116 }, back: { rating: 32.7, slope: 116 } } }
    ],
    holes: [
      { n: 1, par: 4, hcp: 13, yds: { blue: 395, white: 375, red: 345, gold: 305 }, note: 'A straight opener with no fairway bunkers. Cypress trees line the right.' },
      { n: 2, par: 4, hcp: 3, yds: { blue: 430, white: 400, red: 360, gold: 320 }, note: 'Fairway bunkers down the left side; cypress trees on the right.' },
      { n: 3, par: 3, hcp: 9, yds: { blue: 165, white: 155, red: 135, gold: 125 }, note: 'A short par 3 framed by cypress, with bunkers short left and right of the green.' },
      { n: 4, par: 5, hcp: 1, yds: { blue: 580, white: 540, red: 500, gold: 460 }, note: 'A long par 5 that bends to the left, with no bunkers in the fairway.' },
      { n: 5, par: 4, hcp: 15, yds: { blue: 395, white: 365, red: 335, gold: 305 }, note: 'Bends a little left. The green is long and narrow and falls away on the right.' },
      { n: 6, par: 4, hcp: 5, yds: { blue: 440, white: 390, red: 350, gold: 310 }, note: 'Tee off down a chute of trees; the hole bends right to left.' },
      { n: 7, par: 4, hcp: 11, yds: { blue: 335, white: 325, red: 305, gold: 275 }, note: 'A short par 4 that bends right, with a bunker on the left as you near the green.' },
      { n: 8, par: 3, hcp: 7, yds: { blue: 200, white: 190, red: 170, gold: 150 }, note: 'A long par 3 with a deep bunker short right of the green.' },
      { n: 9, par: 5, hcp: 17, yds: { blue: 495, white: 475, red: 455, gold: 425 }, note: 'A par 5 with a cluster of fairway bunkers down the right, and bunkers by the green.' },
      { n: 10, par: 5, hcp: 4, yds: { blue: 550, white: 530, red: 500, gold: 470 }, note: 'Fairway bunkers down the right, and three bunkers around the green.' },
      { n: 11, par: 3, hcp: 12, yds: { blue: 185, white: 155, red: 125, gold: 105 }, note: 'A par 3 with out of bounds just past the green.' },
      { n: 12, par: 5, hcp: 16, yds: { blue: 480, white: 450, red: 410, gold: 380 }, note: 'Bends right to left, with out of bounds all down the left. Bunkers and cypress guard the green.' },
      { n: 13, par: 4, hcp: 14, yds: { blue: 405, white: 375, red: 365, gold: 335 }, note: 'A fairway bunker on the right of the landing area, and out of bounds beyond the trees down the left.' },
      { n: 14, par: 4, hcp: 6, yds: { blue: 440, white: 410, red: 370, gold: 350 }, note: 'Straight: down to the landing area, then uphill to the green, with Lake Merced off to the left.' },
      { n: 15, par: 4, hcp: 10, yds: { blue: 405, white: 375, red: 345, gold: 325 }, note: 'A dogleg left past a bunker to aim at on the right, with the lake to the left.' },
      { n: 16, par: 4, hcp: 8, yds: { blue: 330, white: 310, red: 280, gold: 250 }, note: 'A short par 4 that bends right along Lake Merced, with bunkers short left of the green.' },
      { n: 17, par: 3, hcp: 18, yds: { blue: 175, white: 165, red: 125, gold: 105 }, note: 'A par 3 along the lake, which runs down the left, with bunkers on both sides of the green.' },
      { n: 18, par: 4, hcp: 2, yds: { blue: 440, white: 420, red: 400, gold: 380 }, note: 'A long, gentle dogleg left around Lake Merced. The drive carries the water, bunkers wait on the right, and the green sits above the fairway.' }
    ],
    // Blue yardages from Offcourse's scorecard, White from GolfPass's, Red and Gold from
    // Greenskeeper.org's (GolfPass has the same Red), and every one of those Red and Gold
    // yardages has a tee box on the map that fits it; the handicap row (hcp, the men's) from
    // GolfPass's and Greenskeeper.org's cards, which agree; the course rating and slope (the
    // men's row for each set of tees, as Matthew sent them from the USGA's Course Rating and
    // Slope Database on 2026-12-05); the notes from the course guides and hole-by-hole
    // write-ups; the map from OpenStreetMap.
    sources: [
      { title: 'Scorecard, Blue tees (Offcourse)', url: 'https://offcourse.co/courses/scorecard/tpc-harding-park/' },
      { title: 'Scorecard, White tees (GolfPass)', url: 'https://www.golfpass.com/travel-advisor/courses/231-tpc-harding-park-harding-course' },
      { title: 'Scorecard, Red and Gold tees and the handicap row (Greenskeeper.org)', url: 'https://greenskeeper.org/northern_california/san_francisco_and_north_bay_area/Harding_Park_Golf_Course/scorecard.cfm' },
      { title: 'Course rating and slope: Harding Park (TPC) GC (USGA Course Rating and Slope Database)', url: 'https://ncrdb.usga.org/' },
      { title: '2020 PGA Championship course guide (PGA.com)', url: 'https://www.pga.com/story/2020-pga-championship-tpc-harding-park-course-guide' },
      { title: 'Hole-by-hole guide (Irish Examiner)', url: 'https://www.irishexaminer.com/sport/golf/arid-40027592.html' },
      { title: 'A hole-by-hole look (CBS San Francisco)', url: 'https://www.cbsnews.com/sanfrancisco/news/pga-championship-a-hole-by-hole-look-at-tpc-harding-park/' },
      { title: 'Hole-by-hole lowdown, 2009 Presidents Cup (NBC Bay Area)', url: 'https://www.nbcbayarea.com/news/sports/hole-by-hole-lowdown-of-harding-park/1859473/' },
      { title: 'Course map: OpenStreetMap (© OpenStreetMap contributors, ODbL)', url: 'https://www.openstreetmap.org/way/16753068' },
      { title: 'Elevation: USGS 3D Elevation Program, via AWS Terrain Tiles', url: 'https://registry.opendata.aws/terrain-tiles/' }
    ],
  };

  var EDGEWOOD = {
    id: 'edgewood-tahoe',
    name: 'Edgewood Tahoe',
    place: 'Stateline, Nevada',
    area: 'Lake Tahoe',
    blurb: 'On the shore of Lake Tahoe, among tall pines, with water on many holes. It hosts the American Century Championship. At 6,250 ft the ball carries about 7% farther than at sea level.',
    water: 'Lake Tahoe, the ponds and Edgewood Creek',
    altitudeFt: 6250,
    tees: [
      { id: 'blue', name: 'Blue', yds: 6904 },
      { id: 'white', name: 'White', yds: 6339 },
      { id: 'red', name: 'Red', yds: 5343 }
    ],
    holes: [
      { n: 1, par: 4, hcp: 11, yds: { blue: 402, white: 370, red: 343 }, note: 'A gentle opener that bends right: drive over Edgewood Creek, with a pond down the left and a bunker right of the green.' },
      { n: 2, par: 4, hcp: 15, yds: { blue: 393, white: 362, red: 322 }, note: 'Straightaway, with water down the left all the way to the green.' },
      { n: 3, par: 5, hcp: 1, yds: { blue: 575, white: 532, red: 413 }, note: 'A long dogleg right, with the big pond down the left the whole way, fairway bunkers where the drives and lay-ups land, and two short of the green.' },
      { n: 4, par: 5, hcp: 9, yds: { blue: 520, white: 488, red: 378 }, note: 'A straight par 5 with out of bounds down the left and Edgewood Creek on the right as you near the green.' },
      { n: 5, par: 3, hcp: 13, yds: { blue: 188, white: 152, red: 107 }, note: 'A par 3 over Edgewood Creek, with bunkers short left and right of the green.' },
      { n: 6, par: 4, hcp: 3, yds: { blue: 398, white: 368, red: 309 }, note: 'Bends right, then the approach carries a pond to a green ringed by bunkers. Water and an uphill approach make it a common bogey.' },
      { n: 7, par: 3, hcp: 17, yds: { blue: 161, white: 149, red: 112 }, note: 'A short par 3 to a green guarded by bunkers on the left and short right.' },
      { n: 8, par: 4, hcp: 5, yds: { blue: 430, white: 382, red: 325 }, note: 'A long par 4 that bends gently right through the pines, with a bunker short right of the green.' },
      { n: 9, par: 4, hcp: 7, yds: { blue: 417, white: 380, red: 342 }, note: 'Doglegs right, with out of bounds down the left, fairway bunkers on the right, and bunkers short right and left of the green.' },
      { n: 10, par: 4, hcp: 6, yds: { blue: 413, white: 383, red: 353 }, note: 'Drive over Edgewood Creek, then water down the left all the way to the green.' },
      { n: 11, par: 4, hcp: 10, yds: { blue: 372, white: 328, red: 259 }, note: 'The drive carries a pond; the green is tucked into the trees, with a bunker short right.' },
      { n: 12, par: 3, hcp: 12, yds: { blue: 187, white: 167, red: 127 }, note: 'A par 3 over Edgewood Creek, with bunkers short of the green and over it.' },
      { n: 13, par: 4, hcp: 4, yds: { blue: 425, white: 387, red: 315 }, note: 'Doglegs right along Edgewood Creek, with two fairway bunkers on the right, and bunkers short and long left of the green.' },
      { n: 14, par: 4, hcp: 2, yds: { blue: 406, white: 388, red: 334 }, note: 'Doglegs right with the big pond down the left the whole way, a fairway bunker on the right and one short right of the green.' },
      { n: 15, par: 4, hcp: 16, yds: { blue: 394, white: 341, red: 309 }, note: 'Bends gently right through the pines to a green with bunkers short and long right.' },
      { n: 16, par: 5, hcp: 8, yds: { blue: 547, white: 533, red: 451 }, note: 'Heads straight for Lake Tahoe, with bunkers both sides of the fairway and sand round the green.' },
      { n: 17, par: 3, hcp: 18, yds: { blue: 175, white: 140, red: 107 }, note: 'A par 3 along the lake, with the beach all down the right and bunkers round the green.' },
      { n: 18, par: 5, hcp: 14, yds: { blue: 501, white: 489, red: 437 }, note: 'Home along Lake Tahoe, which lies right of the green, while a pond intrudes from the left: going for it in two means a carry over water.' }
    ],
    // Pars, yardages and the handicap row (hcp, the men's) from GolfPass's scorecard (the same
    // card as Greenskeeper.org's), each
    // hole checked against the map: where OSM has the tee box, it's within a few yds of the
    // card. OSM has the 17th as a par 4; the card, and every guide, a par 3.
    sources: [
      { title: 'Scorecard (GolfPass)', url: 'https://www.golfpass.com/travel-advisor/courses/15955-edgewood-tahoe-golf-course' },
      { title: 'Scorecard (Greenskeeper.org)', url: 'https://www.greenskeeper.org/northern_california/Lake_Tahoe_Reno/edgewood_tahoe_golf_course/scorecard.cfm' },
      { title: 'Hole-by-hole guide (GolfPass)', url: 'https://www.golfpass.com/travel-advisor/articles/edgewood-tahoe-golf-course-hole-by-hole' },
      { title: 'Course map: OpenStreetMap (© OpenStreetMap contributors, ODbL)', url: 'https://www.openstreetmap.org/way/63521167' },
      { title: 'Elevation: USGS 3D Elevation Program, via AWS Terrain Tiles', url: 'https://registry.opendata.aws/terrain-tiles/' },
      { title: 'Altitude: "The effect of altitude on golf ball performance" (Titleist)', url: 'https://www.titleist.com/teamtitleist/gb/b/weblog/posts/the-effect-of-altitude-on-golf-ball-performance' }
    ],
    map: null,
    elev: null
  };

  // ----- The courses near home -----
  // Four public ones, cheaper than the two above, that the family could really play. Their cards are
  // GolfPass's (`by`), each backed up by another site's: where two sites' cards differ, the one a third
  // site agrees with. Nobody has checked them against the card at the course yet, so the page says whose
  // they are and lets a player change a hole that's different on the card in his hand. No course rating or
  // slope: those come only from the USGA's database (CLAUDE.md). The holes were matched to the map by
  // their yardages (scripts/build-surveyed-course.py says how); the notes say what the map and the survey
  // show, and what golfers' guides add.
  function scorecard(o) {
    var sum = function (xs) { return xs.reduce(function (t, v) { return t + v; }, 0); };
    var c = {
      id: o.id, name: o.name, place: o.place, area: o.area, by: o.by,
      tees: o.tees.map(function (t) { return { id: t[0].toLowerCase(), name: t[0], yds: sum(t[1]) }; }),
      holes: o.par.map(function (p, i) {
        var yds = {}, h = { n: i + 1, par: p, hcp: o.hcp[i], yds: yds };
        o.tees.forEach(function (t) { yds[t[0].toLowerCase()] = t[1][i]; });
        if (o.notes) h.note = o.notes[i];
        return h;
      }),
      sources: o.sources.map(function (x) { return { title: x[0], url: x[1] }; })
    };
    ['blurb', 'water', 'surveyed'].forEach(function (k) { if (o[k]) c[k] = o[k]; });
    return c;
  }
  // Where a surveyed course's map comes from, for its sources: `what` is its shape in OpenStreetMap.
  function mapped(what) {
    return [
      ['Course map: OpenStreetMap (© OpenStreetMap contributors, ODbL)', 'https://www.openstreetmap.org/' + what],
      ['The map by way of the Overture Maps Foundation', 'https://docs.overturemaps.org/attribution/'],
      ['Elevation and trees: USGS 3D Elevation Program, its 2023 laser survey', 'https://registry.opendata.aws/usgs-lidar/']
    ];
  }
  // Offcourse has the same handicap row, and the same Blue and White but for the 16th (360 and
  // 368); its Red is longer (5,699), so Red and Gold are the least sure.
  var SHARP = scorecard({
    id: 'sharp-park', name: 'Sharp Park', place: 'Pacifica, California', area: 'Peninsula', by: 'GolfPass', surveyed: 2023,
    blurb: 'A public course by Alister MacKenzie from 1932, beside the Pacific: cypress trees, the Laguna Salada marsh, and four holes up in the hills across the highway.',
    water: 'the Laguna Salada marsh',
    par: [4, 4, 4, 5, 3, 4, 4, 3, 5, 4, 4, 3, 5, 4, 3, 4, 4, 5],
    hcp: [6, 16, 8, 12, 10, 2, 4, 18, 14, 1, 3, 7, 11, 5, 17, 9, 15, 13],
    tees: [
      ['Blue', [362, 332, 360, 453, 193, 408, 405, 99, 471, 414, 413, 205, 551, 383, 142, 368, 340, 491]],
      ['White', [353, 319, 348, 443, 175, 393, 376, 93, 455, 407, 401, 185, 519, 362, 134, 360, 319, 483]],
      ['Red', [334, 289, 315, 433, 146, 335, 360, 87, 444, 363, 361, 161, 461, 355, 119, 360, 262, 458]],
      ['Gold', [282, 235, 321, 390, 125, 325, 330, 91, 385, 335, 326, 130, 430, 310, 116, 268, 271, 417]]
    ],
    notes: [
      'Nearly flat, bending a little left at the end, with a bunker short left of the green.',
      'A short par 4 out through a gap in the trees, then gently downhill, with a bunker right of the green.',
      'Trees and out of bounds line the left. The ground climbs to a green with bunkers short on both sides.',
      'A par 5 that climbs all the way and bends right, to a green with a bunker short right.',
      'Uphill all the way to a green tucked into a corner of the forest, with a bunker on its left.',
      'From a high tee the hole tumbles downhill, then bends left at the end, with a bunker short on each side of the green.',
      'A long par 4, straight and downhill, with out of bounds close down the right and a bunker short on each side of the green.',
      'Only a wedge, but trees crowd in on it, and there’s a bunker behind the green.',
      'A short par 5: out through a gap in the trees, then a gentle bend left to a green with a bunker short right.',
      'The hardest hole on the card: it bends left round a line of trees, to a green with a bunker short left.',
      'Bends right near the end, with trees on both sides and a bunker short right of the green.',
      'A long par 3 with the marsh close on the left and a bunker short right. The green looks out to cliffs along the Pacific.',
      'The longest hole, bending left along the edge of the marsh, with bunkers short right and long left of the green.',
      'Bends left round the marsh. One bunker sits in the middle of the fairway, and an old MacKenzie bunker guards the green’s left.',
      'A short par 3 over the edge of the marsh, with a big bunker in front of the green.',
      'Runs along the sea wall, which hides the Pacific on the right, and bends a little left. No bunkers by the green.',
      'The drive carries the edge of the marsh, which stays with you down the right. Bunkers wait short of the green on both sides.',
      'A par 5 home that bends right, with out of bounds down the left and no bunkers by the green.'
    ],
    sources: [
      ['Scorecard (GolfPass)', 'https://www.golfpass.com/travel-advisor/courses/3891-sharp-park-golf-course'],
      ['Scorecard, the handicap row and the Blue and White tees (Offcourse)', 'https://offcourse.co/courses/scorecard/sharp-park-golf-course'],
      ['All 18 holes in pictures (GolfPass)', 'https://www.golfpass.com/travel-advisor/galleries/sharp-park-golf-course-a-historic-walk-near-san-francisco-california']
    ].concat(mapped('way/309007558'))
  });
  // Greenskeeper.org has the same card, every number.
  var LINCOLN = scorecard({
    id: 'lincoln-park', name: 'Lincoln Park', place: 'San Francisco, California', area: 'San Francisco', by: 'GolfPass', surveyed: 2023,
    blurb: 'A short, hilly public course by the Legion of Honor, with small steep greens and the Golden Gate Bridge in view from the 17th.',
    par: [4, 4, 3, 4, 4, 4, 4, 3, 4, 4, 4, 3, 5, 4, 4, 3, 3, 4],
    hcp: [3, 11, 15, 7, 1, 17, 9, 13, 5, 18, 14, 6, 8, 12, 16, 4, 10, 2],
    tees: [
      ['Blue', [316, 257, 156, 321, 359, 285, 334, 170, 309, 268, 265, 203, 500, 259, 282, 239, 240, 383]],
      ['White', [299, 245, 140, 313, 344, 267, 325, 163, 294, 256, 260, 193, 486, 251, 277, 229, 230, 376]],
      ['Red', [281, 231, 133, 304, 336, 251, 314, 150, 279, 246, 247, 177, 464, 242, 272, 219, 218, 368]]
    ],
    notes: [
      'Climbs at the end to a steep green, with out of bounds down the left.',
      'A short par 4: keep left of the trees, then up to a steep green with a bunker on its left.',
      'A short par 3 with out of bounds down the right and trees tight to the front left of the green. No bunkers.',
      'Downhill, with trees down the left and a bunker short right of the green.',
      'The hardest hole on the card: level until the end, then up to a green with a bunker short left.',
      'Off a tee by the Legion of Honor, over a blind crest and bending right, with out of bounds all down the right.',
      'Up over a rise, then down to a green you can’t see from the tee. Out of bounds runs down the right.',
      'Downhill to a green with a bunker short on each side and one behind.',
      'Climbs nearly 80 ft from tee to green, so take more club than the yards say.',
      'A short par 4 through a gap in the trees, down into a dip and back up. No bunkers.',
      'A short par 4 that turns left and drops more than 40 ft to the green. No bunkers.',
      'A long par 3, uphill all the way to a steep green, so take an extra club.',
      'The only par 5, and downhill all the way: more than 110 ft, to a green with a bunker short right.',
      'Turns left round the trees and climbs about 50 ft, so it plays longer than its yards.',
      'Uphill to a green with a bunker short right, and out of bounds on both sides as you get near it.',
      'A long par 3, well downhill, with out of bounds down the left and a bunker short left of the green.',
      'The signature hole: a long par 3 downhill with the Golden Gate Bridge in view, and out of bounds on both sides.',
      'Straight home, with out of bounds down the left and a bunker left of the green.'
    ],
    sources: [
      ['Scorecard (GolfPass)', 'https://www.golfpass.com/travel-advisor/courses/4012-lincoln-park-golf-course'],
      ['Scorecard (Greenskeeper.org)', 'https://www.greenskeeper.org/northern_california/san_francisco_and_north_bay_area/lincoln_park_golf_course/scorecard.cfm']
    ].concat(mapped('relation/2142043'))
  });
  // BlueGolf has the same handicap row, and 18Birdies the Black tees at the same 6,069 yds.
  var POPLAR = scorecard({
    id: 'poplar-creek', name: 'Poplar Creek', place: 'San Mateo, California', area: 'Peninsula', by: 'GolfPass', surveyed: 2023,
    blurb: 'A flat public course by the Bay, with big greens, and creeks and ponds on about half its holes.',
    water: 'the creeks and ponds',
    par: [5, 4, 3, 4, 3, 4, 3, 4, 5, 4, 4, 3, 4, 5, 3, 5, 3, 4],
    hcp: [11, 1, 3, 5, 9, 17, 7, 13, 15, 2, 12, 8, 6, 10, 14, 16, 18, 4],
    tees: [
      ['Black', [519, 421, 205, 403, 173, 286, 202, 308, 471, 455, 321, 209, 407, 537, 158, 475, 137, 382]],
      ['Gold', [493, 397, 175, 374, 159, 259, 171, 266, 455, 421, 287, 175, 374, 503, 126, 460, 127, 352]],
      ['Silver', [465, 370, 142, 365, 135, 237, 160, 255, 448, 391, 259, 153, 326, 494, 111, 425, 104, 316]],
      ['Yellow', [446, 341, 115, 340, 96, 229, 142, 234, 405, 368, 227, 130, 316, 469, 84, 386, 79, 286]]
    ],
    notes: [
      'A flat, nearly straight par 5 to a big green with a bunker short on each side and one long right.',
      'The hardest hole on the card: it turns right, with water down the left all the way to the green.',
      'A long par 3 with water close by the left of the green. No bunkers.',
      'Dead straight and flat, to a big green with a bunker short right and one behind.',
      'A flat par 3 to a big green with a bunker short left.',
      'A short, straight par 4 with a bunker in front of the green.',
      'A long par 3 in the open, with a bunker short on each side of the green.',
      'A short par 4 that turns hard left at the end, round the trees, with a big bunker in front of the green.',
      'A par 5 that bends a little left, with a bunker short left of the green and one long right.',
      'A long par 4 that keeps bending right, with bunkers short right and long right of the green.',
      'Water crosses twice: a creek about 100 yds out, then a pond before the hole turns right to a green with a bunker short on each side.',
      'A long par 3 over a creek, often into the wind, with a bunker short right.',
      'Bends left round big trees, to a green with bunkers short right.',
      'The longest hole: it bends right twice, and a creek crosses about 80 yds short of the green.',
      'A par 3 over a creek, with bunkers in front of the green and one to its left.',
      'A par 5 over a creek off the tee, bending left past bunkers in the middle about 165 yds short of the green.',
      'The shortest par 3 here, with a bunker in front of the green and one behind.',
      'Turns right round the trees, then back left to the biggest green here, with a pond on its right.'
    ],
    sources: [
      ['Scorecard (GolfPass)', 'https://www.golfpass.com/travel-advisor/courses/240-poplar-creek-golf-course'],
      ['Scorecard, the handicap row (BlueGolf)', 'https://course.bluegolf.com/bluegolf/course/course/poplarcreekgc1/detailedscorecard.htm'],
      ['The Black tees’ length (18Birdies)', 'https://18birdies.com/golf-courses/club/8a16e290-86ac-11e4-8c28-020000005b00/poplar-creek-golf-course']
    ].concat(mapped('way/23653270'))
  });
  // BlueGolf has the same Blue tees, hole by hole.
  var CRYSTAL = scorecard({
    id: 'crystal-springs', name: 'Crystal Springs', place: 'Burlingame, California', area: 'Peninsula', by: 'GolfPass', surveyed: 2023,
    blurb: 'A public course on the hillside above Crystal Springs Reservoir, laid out by Herbert Fowler in 1924, with fairways that slope sideways and a big drop on the 6th.',
    water: 'the pond on the 15th',
    par: [4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 3, 4, 3, 4, 4, 5, 4, 5],
    hcp: [7, 1, 13, 15, 5, 11, 17, 9, 3, 16, 12, 4, 10, 2, 14, 18, 6, 8],
    tees: [
      ['Blue', [382, 408, 202, 494, 386, 420, 480, 203, 421, 358, 148, 392, 150, 417, 319, 461, 382, 527]],
      ['White', [373, 391, 153, 477, 374, 405, 466, 175, 389, 332, 136, 357, 145, 397, 304, 444, 353, 512]],
      ['Gold', [328, 357, 139, 423, 337, 391, 441, 171, 361, 283, 125, 323, 140, 335, 273, 426, 337, 476]],
      ['Red', [312, 352, 132, 423, 330, 379, 363, 158, 353, 248, 101, 302, 136, 330, 243, 411, 316, 407]]
    ],
    notes: [
      'Downhill over a dip, bending left at the end, with out of bounds down the left and a bunker short right of the green.',
      'The hardest hole on the card: it bends right, down and then up, with out of bounds left and a bunker short right.',
      'A long par 3 to a big green with no bunkers.',
      'A par 5 that runs gently downhill, to a big green with a bunker short on each side.',
      'Bends right, then climbs nearly 60 ft to a green with a bunker short left.',
      'Falls about 130 ft from tee to green, bending left as it goes, with a bunker short left.',
      'A par 5 that climbs gently and bends a little left, to a wide green with a bunker short left.',
      'A long par 3 across a shallow dip, with a bunker left of the green and one short right.',
      'Downhill, bending right, with out of bounds down the left and a bunker on each side of the green.',
      'Drops more than 60 ft and turns left near the end, with a bunker short left of the green.',
      'A short par 3 that climbs nearly 40 ft, so take more club. A bunker waits short left.',
      'Downhill, then a turn left and a climb to the green, with bunkers short right and long left.',
      'A par 3 that drops 30 ft, to a green with a bunker short on each side.',
      'A long par 4, downhill and turning left twice, with out of bounds left and a bunker short on each side of the green.',
      'A short par 4: drive over the pond, then on between the trees to a green with a bunker short on each side.',
      'A short par 5 that bends right, with out of bounds all down the left and a bunker short on each side of the green.',
      'Gently uphill and bending right, to a green with a bunker short on each side.',
      'The longest hole: it bends right and climbs at the end, with two bunkers short right of the green.'
    ],
    sources: [
      ['Scorecard (GolfPass)', 'https://www.golfpass.com/travel-advisor/courses/15523-crystal-springs-golf-course'],
      ['Scorecard, the Blue tees (BlueGolf)', 'https://course.bluegolf.com/bluegolf/course/course/crystalspringsgc/detailedscorecard.htm']
    ].concat(mapped('way/24267244'))
  });

  var LIST = [HARDING, EDGEWOOD, SHARP, LINCOLN, POPLAR, CRYSTAL];
  // Courses with a scorecard and no map yet (scorecard({ … }) without notes): none now. A new course can
  // start here, for the stat book, while its map is made.
  var CARDS = [];
  function card(id) { return get(id) || CARDS.filter(function (c) { return c.id === id; })[0] || null; }

  // Each course's two files, stamped with a hash of their contents by scripts/stamp.js (so a
  // phone fetches them fresh when they change).
  var FILES = {
    'harding-park': ['js/courses/harding-park.js?v=f512d589', 'js/courses/harding-park-elev.js?v=1194ffe8'],
    'edgewood-tahoe': ['js/courses/edgewood-tahoe.js?v=896754d0', 'js/courses/edgewood-tahoe-elev.js?v=c9a68b54'],
    'sharp-park': ['js/courses/sharp-park.js?v=29b853e7', 'js/courses/sharp-park-elev.js?v=93bd747b'],
    'lincoln-park': ['js/courses/lincoln-park.js?v=e2b6b92d', 'js/courses/lincoln-park-elev.js?v=7f8f59d9'],
    'poplar-creek': ['js/courses/poplar-creek.js?v=e097927a', 'js/courses/poplar-creek-elev.js?v=55851735'],
    'crystal-springs': ['js/courses/crystal-springs.js?v=65c9ea88', 'js/courses/crystal-springs-elev.js?v=7a421c07']
  };
  // And the hills and land round each, as seen from it (scripts/build-skyline.py): only the 3D
  // drawing (js/scene.js) uses it, and a round plays without it.
  var SKIES = {
    'harding-park': 'js/courses/harding-park-sky.js?v=dfe44d39', 'edgewood-tahoe': 'js/courses/edgewood-tahoe-sky.js?v=1069a4e2',
    'sharp-park': 'js/courses/sharp-park-sky.js?v=969c16d2', 'lincoln-park': 'js/courses/lincoln-park-sky.js?v=fb3b0e72',
    'poplar-creek': 'js/courses/poplar-creek-sky.js?v=ac6767c3', 'crystal-springs': 'js/courses/crystal-springs-sky.js?v=cb762dd3'
  };
  function get(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  function par(course, holes) {
    return course.holes.filter(function (h) { return !holes || holes.indexOf(h.n) >= 0; }).reduce(function (t, h) { return t + h.par; }, 0);
  }
  // The tees on a course like the ones he plays on another: the same place in the list, which runs from the
  // longest. (Gold is the second longest at Poplar Creek, and the shortest at Harding Park.) Null when the
  // first course hasn't those tees.
  function teeLike(from, to, tee) {
    var i = from.tees.map(function (t) { return t.id; }).indexOf(tee);
    return i < 0 ? null : to.tees[Math.min(i, to.tees.length - 1)].id;
  }
  function attach(course, d) { if (d && d.map) { course.map = d.map; course.elev = d.elev || null; } return course; }
  if (req) LIST.forEach(function (c) { attach(c, { map: req('./courses/' + c.id + '.js'), elev: req('./courses/' + c.id + '-elev.js') }); });
  else LIST.forEach(function (c) { attach(c, (self.GolfCourseData || {})[c.id]); });   // any a page already has
  // Whether a course's map and heights are here yet, and load(id): a promise of the course,
  // its files fetched (once) as scripts. A file that hasn't come in within TIMEOUT counts as
  // failed, so does one that came in cut short (it ran, but left no map or no heights), and
  // a try after a failure fetches the files afresh. prefetch(id) loads one quietly ahead of
  // time, so a round can start with no signal later (at the range, say).
  var TIMEOUT = 20000, pending = {}, tries = {}, skies = {};
  function script(src, name, wait) {
    return new Promise(function (ok, fail) {
      var el = document.createElement('script'), done = false, timer = 0;
      function end(err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (el.parentNode) el.parentNode.removeChild(el);
        if (err) fail(err); else ok();
      }
      timer = setTimeout(function () { end(new Error('Loading ' + name + ' took too long')); }, wait);
      el.onload = function () { end(); };
      el.onerror = function () { end(new Error('Couldn’t load ' + name)); };
      el.src = src;
      document.head.appendChild(el);
    });
  }
  function loaded(id) { var c = get(id); return !!(c && c.map && c.elev); }
  function load(id) {
    var c = get(id);
    if (!c) return Promise.reject(new Error('No such course: ' + id));
    if (loaded(id)) return Promise.resolve(c);
    if (!FILES[id]) return Promise.reject(new Error('The files of ' + c.name + ' aren’t listed'));
    if (pending[id]) return pending[id];
    var n = tries[id] = (tries[id] || 0) + 1;
    pending[id] = FILES[id].reduce(function (p, src) {
      return p.then(function () { return script(src + (n > 1 ? '&try=' + n : ''), c.name, TIMEOUT); });
    }, Promise.resolve()).then(function () {
      var all = self.GolfCourseData || {}, d = all[id] || {};
      if (!d.map || !d.elev) { delete all[id]; throw new Error('Part of ' + c.name + ' didn’t load'); }
      attach(c, d);
      return c;
    });
    pending[id].catch(function () { delete pending[id]; });
    return pending[id];
  }
  function prefetch(id) { if (get(id) && !loaded(id)) load(id).catch(function () {}); }
  // sky(id) → a promise of the course with its `sky` (the land round it) on it, or without when
  // that can't be had soon: it's only for looks, so it never holds a round up for long.
  function sky(id) {
    var c = get(id);
    if (!c || c.sky || !SKIES[id]) return Promise.resolve(c);
    if (req) { c.sky = req('./courses/' + id + '-sky.js'); return Promise.resolve(c); }
    if (!skies[id]) skies[id] = script(SKIES[id], 'the hills round ' + c.name, 8000).then(function () {}, function () { delete skies[id]; }).then(function () {
      var d = (self.GolfCourseData || {})[id];
      if (d && d.sky) c.sky = d.sky;
      return c;
    });
    return skies[id];
  }
  return { list: LIST, get: get, cards: CARDS, card: card, par: par, teeLike: teeLike, load: load, loaded: loaded, prefetch: prefetch, sky: sky, FILES: FILES, SKIES: SKIES, HARDING: HARDING, EDGEWOOD: EDGEWOOD };
});
