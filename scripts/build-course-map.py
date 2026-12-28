#!/usr/bin/env python3
"""Builds a course for the Game tab from OpenStreetMap's map of it (© OpenStreetMap
contributors, ODbL), in yards east (x) and north (z) of the middle of the course:
js/courses/COURSE.js, and with --tiles the height of its ground, js/courses/COURSE-elev.js.

Usage:
  python3 scripts/build-course-map.py COURSE FEATURES.geojson BOUNDARY.json [--tiles DIR]

COURSE: harding-park or edgewood-tahoe (each one's settings are in COURSES below).
FEATURES.geojson: the course's OSM golf features (from the Overpass API), one GeoJSON
feature each, with properties.k set to hole, green, fairway, tee, bunker, range, wood,
water or path, and for a hole its ref (number) and par. BOUNDARY.json: the course boundary
as a list of [lon, lat] points, or {"rings": [[[lon, lat], ...]]}, or a cache with the
course's key in it. The copies used were cached from the Overpass API by
github.com/ummerr/mackenzie (its public/data/holes/KEY.geojson and data/osm-cache.json);
only OpenStreetMap's data was taken from it.

What it does, besides converting: matches OSM's hole lines to the course's 18 holes,
puts each set of tees on the real tee box closest to its scorecard yardage, draws the lake
beyond the lake side of the boundary, places the trees between the holes (seeded, so the
same every time; none in the way of a forward tee), builds the fairways OSM has none for, and
fills the gaps each course's hooks below describe. Needs numpy.

DIR (optional): the ground's heights, as AWS Terrain Tiles (the public elevation-tiles-prod
bucket: https://elevation-tiles-prod.s3.amazonaws.com/terrarium/15/X/Y.png, zoom 15,
about 4 m a pixel, from the USGS's 3D Elevation Program in the US), saved as 15-X-Y.png
for every tile over the course. With it, the script also writes COURSE-elev.js: the height
of the ground every 6 yds over the course, in feet above sea level. Needs Pillow.
"""
import argparse, json, math, os, random
import numpy as np
from course_shapes import (HEIGHTS_NOTE, bbox, centroid, crossings, despike, dist, fairway_spines, inpoly, line_at, lined, on_line,
                           pack_heights, plen, polyd, r1, segd, simplify, smooth_line, wrap)

# Each course's settings: its key in the OSM cache, which OSM hole line is which hole, the
# scorecard's yardages (to put each set of tees on its tee box), the lake beyond the
# boundary, the trees, and the fairways to build where OSM has none.
COURSES = {
    'harding-park': {
        'name': 'TPC Harding Park', 'key': 'tpc-harding-park-golf-course', 'way': '16753068',
        # Harding's holes among OSM's hole lines (the others are the Fleming nine: 2,133 yds, par 30).
        'lines': {1: 0, 2: 2, 3: 4, 4: 6, 5: 8, 6: 10, 7: 12, 8: 14, 9: 16, 10: 18, 11: 19, 12: 20, 13: 21, 14: 22, 15: 23, 16: 24, 17: 25},
        'yds': {'blue': [395, 430, 165, 580, 395, 440, 335, 200, 495, 550, 185, 480, 405, 440, 405, 330, 175, 440],
                'white': [375, 400, 155, 540, 365, 390, 325, 190, 475, 530, 155, 450, 375, 410, 375, 310, 165, 420],
                'red': [345, 360, 135, 500, 335, 350, 305, 170, 455, 500, 125, 410, 365, 370, 345, 280, 125, 400],
                'gold': [305, 320, 125, 460, 305, 310, 275, 150, 425, 470, 105, 380, 335, 350, 325, 250, 105, 380]},
        # How far to the side of the line of play a tee box may sit: 14 yds, but the 18th's forward
        # tees stand on the peninsula well to the side of the back tee's line (the White tee box is
        # about 32 yds off it).
        'tee_off': {18: 40},
        # The same for the forward tees (Red and Gold): 26 yds, but the 5th's, 9th's and 18th's
        # stand farther to the side.
        'fwd_off': {5: 60, 9: 45, 18: 80},
        # Lake Merced: beyond the boundary from the south tip (vertex 34) clockwise round the
        # west end to the 18th green (vertex 12). Its far side is drawn 450 yds out, from a
        # simplified copy of the shore so the outline never crosses itself. Its surface: the
        # shore's height (the tiles have the lake bed in places).
        'lake': {'from': 34, 'to': 12, 'simple': [34, 35, 36, 38, 39, 40, 41, 3, 11, 12], 'out': 450, 'level': 'shore'},
        # Harding Park's cypress: 13-23 yds tall, 3.8-6.8 yds round.
        'trees': {'seed': 1925, 'kind': 'cypress', 'h': (13, 23), 'r': (3.8, 6.8)},
        'build_fw': {2: 30, 4: 32, 5: 26, 7: 30, 9: 34, 13: 30, 15: 28}, 'par5': {4, 9},
        'follow_fw': {16: 11, 18: 9},
        'elev_base': -50,
    },
    'edgewood-tahoe': {
        'name': 'Edgewood Tahoe', 'key': 'edgewood-tahoe-resort-golf', 'way': '63521167',
        'lines': 'ref',   # OSM's 18 hole lines are the course's, each with its number
        'yds': {'blue': [402, 393, 575, 520, 188, 398, 161, 430, 417, 413, 372, 187, 425, 406, 394, 547, 175, 501],
                'white': [370, 362, 532, 488, 152, 368, 149, 382, 380, 383, 328, 167, 387, 388, 341, 533, 140, 489],
                'red': [343, 322, 413, 378, 107, 309, 112, 325, 342, 353, 259, 127, 315, 334, 309, 451, 107, 437]},
        'tee_off': {},
        'fwd_off': {11: 45},   # the 11th's forward tee stands beside the pond, 39 yds left of the line
        # Lake Tahoe: beyond the boundary from vertex 10 to vertex 20, down the west side by the
        # 16th green, the 17th and the 18th, where the USGS heights 15-30 yds out are the lake's
        # surface (6,225.6 ft) all the way along, past a strip of beach. Its far side is drawn
        # 2,500 yds out, so the lake reaches the horizon. Its surface: the lowest ground in it.
        'lake': {'from': 10, 'to': 20, 'simple': [10, 12, 15, 18, 20], 'out': 2500, 'level': 'min'},
        # The Sierra's Jeffrey and lodgepole pines: tall and narrow, 20-34 yds tall, 3-5 yds round.
        'trees': {'seed': 1968, 'kind': 'pine', 'h': (20, 34), 'r': (3.0, 5.0)},
        'build_fw': {4: 34, 14: 32}, 'par5': {4},
        'follow_fw': {},
        'elev_base': 6200,
    },
}
ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('course', choices=sorted(COURSES))
ap.add_argument('features')
ap.add_argument('boundary')
ap.add_argument('--tiles', default=None)
args = ap.parse_args()
CID = args.course; CFG = COURSES[CID]
OUT = os.path.join('js', 'courses', CID + '.js'); ELEV_OUT = os.path.join('js', 'courses', CID + '-elev.js')
geo = json.load(open(args.features))
bnd = json.load(open(args.boundary))
if isinstance(bnd, dict) and 'rings' in bnd: ring_ll = bnd['rings'][0]
elif isinstance(bnd, dict) and CFG['key'] in bnd: ring_ll = bnd[CFG['key']]['rings'][0]
else: ring_ll = bnd
if ring_ll[0] == ring_ll[-1]: ring_ll = ring_ll[:-1]
lat0 = round(sum(p[1] for p in ring_ll) / len(ring_ll), 6)
lon0 = round(sum(p[0] for p in ring_ll) / len(ring_ll), 6)
KX = 111320 * math.cos(math.radians(lat0)) / 0.9144
KY = 110540 / 0.9144
def yd(p): return (round((p[0] - lon0) * KX, 1), round((p[1] - lat0) * KY, 1))

feats = geo['features']
def polys(kind):
    out = []
    for f in feats:
        if f['properties']['k'] != kind: continue
        r = [yd(p) for p in f['geometry']['coordinates'][0]]
        if r[0] == r[-1]: r = r[:-1]
        out.append(r)
    return out
greens, tees, fairways, bunkers, ranges, woods, ponds = (polys(k) for k in ['green', 'tee', 'fairway', 'bunker', 'range', 'wood', 'water'])
paths = [[yd(p) for p in f['geometry']['coordinates']] for f in feats if f['properties']['k'] == 'path']
boundary = [yd(p) for p in ring_ll]
report = []
# Spikes in OSM's outlines (slips of the mapper's mouse) come out: see despike.
for kind, lst, any_len in [('fairway', fairways, False), ('tee', tees, False), ('green', greens, True)]:
    for i, poly in enumerate(lst):
        lst[i], gone = despike(poly, any_len, deep=240 if kind == 'green' else None)
        if gone: report.append(f"{kind} {i}: {gone} spike{'s' if gone > 1 else ''} taken out")
lines = [f for f in feats if f['properties']['k'] == 'hole']
# Which OSM hole line is which hole: set in COURSES, or by each line's number (ref). The rest
# are another course's (Harding's Fleming nine), kept off by the trees like the course's own.
if CFG['lines'] == 'ref':
    LINES = {}
    for i, f in enumerate(lines):
        r = str(f['properties'].get('ref', ''))
        if r.isdigit() and 1 <= int(r) <= 18 and int(r) not in LINES: LINES[int(r)] = i
else: LINES = CFG['lines']
OTHER = [i for i in range(len(lines)) if i not in LINES.values()]
YDS = CFG['yds']
gcent = [centroid(g) for g in greens]; tcent = [centroid(t) for t in tees]

holes = {}
for n, li in LINES.items():
    pts = [yd(p) for p in lines[li]['geometry']['coordinates']]
    gi = min(range(len(greens)), key=lambda k: dist(gcent[k], pts[-1]))
    if dist(gcent[gi], pts[-1]) > 15: gi = None           # a green OSM doesn't have
    if gi is not None: pts[-1] = tuple(round(v, 1) for v in gcent[gi])
    holes[n] = {'line': pts, 'green': gi}

# ----- TPC Harding Park's gaps -----
def harding_lines():
    """Hole 18: from its back tee box (just past the 17th green), across the inlet of Lake
    Merced to the corner of its fairway (OSM fairway 9), then up the fairway to its green
    (OSM green 1, by the clubhouse): a dogleg left around the lake."""
    fw18 = fairways[9]; g18 = 1
    # The fairway's long axis, and the point a third of the way along it from its far end.
    P = np.array(fw18); m = P.mean(axis=0); u = np.linalg.svd(P - m)[2][0]
    if np.dot(u, np.array(gcent[g18]) - m) < 0: u = -u
    proj = (P - m) @ u
    corner = tuple(np.round(m + u * (proj.min() + 0.33 * (proj.max() - proj.min())), 1))
    t18 = [35, 36, 37, 38, 39]   # the 18th's tee boxes, back to front
    back18 = tuple(round(v, 1) for v in tcent[t18[0]])
    holes[18] = {'line': [back18, corner, tuple(round(v, 1) for v in gcent[g18])], 'green': g18, 'built': True}
HOOKS = {'harding-park': {'lines': harding_lines}}
def hook(step):
    f = HOOKS.get(CID, {}).get(step)
    if f: f()
hook('lines')

def across(poly, cl, s, reach=45):
    """How far a shape reaches left and right of the line at s, square to it (0 if not at all)."""
    (x, z), hd = line_at(cl, s); rx, rz = math.cos(hd), -math.sin(hd)
    l = r = 0
    for k in range(1, reach * 4):
        d = k / 4
        if inpoly((x + rx * d, z + rz * d), poly): r = d
        if inpoly((x - rx * d, z - rz * d), poly): l = d
    return l, r
# Lines of play that stray off their mapped fairway: OSM's line for the 16th runs down the
# right edge of its fairway and out into the rough, and the 18th's (built above) hugs the
# lake once round the corner, where the 2020 PGA Championship guides call the hole "a long,
# gentle dogleg left" whose drive "carries the lake" and "heads up the right side". Each is
# re-routed down the middle of its fairway: from points 20 yds apart along the old line,
# where a cross-section meets the fairway, the point of it farthest from the fairway's
# edges, smoothed; the tee end and the green stay, and so does a carry over water before it.
FOLLOW_FW = CFG['follow_fw']
def widest(p, hd, fw, reach=70):
    rx, rz = math.cos(hd), -math.sin(hd)
    best = None
    for lat in range(-reach, reach + 1):
        q = (p[0] + rx * lat, p[1] + rz * lat)
        if not inpoly(q, fw): continue
        d = min(segd(q, fw[i], fw[(i + 1) % len(fw)]) for i in range(len(fw)))
        if best is None or d > best[0]: best = (d, q)
    return best
for n, fi in FOLLOW_FW.items():
    pts = holes[n]['line']; fw = fairways[fi]; L = plen(pts)
    mids = []
    for s_ in range(0, int(L), 20):
        p, hd = line_at(pts, s_)
        b = widest(p, hd, fw)
        if b and b[0] >= 5: mids.append(b[1])
    sm = [mids[0]] + [tuple(np.mean(mids[max(0, k - 1):k + 2], axis=0)) for k in range(1, len(mids) - 1)] + [mids[-1]]
    route = [pts[0]]
    for q in sm:
        if dist(q, route[-1]) >= 30: route.append(q)
    if dist(route[-1], pts[-1]) < 25: route.pop()
    route.append(pts[-1])
    holes[n]['line'] = [tuple(round(float(v), 1) for v in q) for q in route]
def harding_waypoint13():
    """Hole 13: OSM's line runs straight from the tee over the fairway bunker in the landing area,
    so the fairway built along it would have the bunker in its middle. The 2020 PGA
    Championship guides put that bunker down the right, with the drive turning left to right
    past it, so the line passes 6 yds left of the bunker; the fairway built along it then has
    the bunker on its right edge."""
    pts13 = holes[13]['line']
    for b in bunkers:
        sv = [on_line(v, pts13) for v in b]
        lats = [l for _, l in sv]; s_mid = float(np.mean([x for x, _ in sv]))
        if not (min(lats) < 0 < max(lats) and 100 <= s_mid <= plen(pts13) - 100): continue
        p, hd = line_at(pts13, s_mid)
        rx, rz = math.cos(hd), -math.sin(hd); off = min(lats) - 6
        way = (round(p[0] + rx * off, 1), round(p[1] + rz * off, 1))
        acc = 0
        for i in range(len(pts13) - 1):
            acc += dist(pts13[i], pts13[i + 1])
            if acc >= s_mid: pts13 = pts13[:i + 1] + [way] + pts13[i + 1:]; break
        holes[13]['line'] = pts13
        break

# The 9th green isn't mapped. NBC's 2009 guide to the hole has "front bunkers at the green",
# and OSM has the two: one down the left of where the green's front half would be (bunker 39)
# and one short right (40). Every other line of play here ends within 8 yds of the middle of
# its green, so the 9th's is built round the end of its line: about as big as Harding's
# mapped greens (576-764 sq yds, 675 on average), 37 yds deep and 22 across, its front
# reaching out towards the bunker short right and its left side clear of the one on the
# left, its outline a smooth curve through these points (yds along the line from its end,
# and right of it). Marked in greensBuilt.
G9 = [(-22, 4), (-20, 9), (-10, 12), (3, 12), (11.5, 8), (15, 1), (12, -6), (4, -9), (-8, -9.5), (-17, -5.5), (-21, -1)]
def catmull(ctrl, per=6):
    """A closed curve through the points (Catmull-Rom), `per` points between each two."""
    out = []; n = len(ctrl)
    for i in range(n):
        p0, p1, p2, p3 = (np.array(ctrl[(i + k) % n], dtype=float) for k in (-1, 0, 1, 2))
        for k in range(per):
            t = k / per
            out.append(tuple(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3)))
    return out
built_greens = []
def harding_green9():
    if holes[9]['green'] is None:
        pts9 = holes[9]['line']; e9 = pts9[-1]; d9 = dist(e9, pts9[-2])
        ux, uz = (e9[0] - pts9[-2][0]) / d9, (e9[1] - pts9[-2][1]) / d9
        g9 = [(e9[0] + ux * a + uz * l, e9[1] + uz * a - ux * l) for a, l in catmull(G9)]
        # at least 3.5 yds clear of every bunker (room for the fringe), pulled in where it isn't
        c9 = centroid(g9); near_b = [b for b in bunkers if dist(centroid(b), c9) < 90]
        for i, p in enumerate(g9):
            while min(polyd(p, b) for b in near_b) < 3.5: p = (p[0] + (c9[0] - p[0]) * 0.02, p[1] + (c9[1] - p[1]) * 0.02)
            g9[i] = p
        g9 = simplify(g9, 0.12, closed=True)
        for kind, lst in [('green', greens), ('tee', tees), ('fairway', fairways)]:
            assert not any(inpoly(p, q) for q in lst for p in g9), f'the 9th green overlaps a {kind}'
        holes[9]['green'] = len(greens); built_greens.append(len(greens))
        greens.append(g9); gcent.append(centroid(g9))
        holes[9]['line'] = pts9[:-1] + [tuple(round(v, 1) for v in gcent[-1])]
        a9 = abs(sum(g9[i][0] * g9[(i + 1) % len(g9)][1] - g9[(i + 1) % len(g9)][0] * g9[i][1] for i in range(len(g9))) / 2)
        report.append(f"9: green built round the end of its line, {round(a9)} sq yds, {round(min(polyd(p, b) for b in near_b for p in g9), 1)} yds from the nearest bunker")
HOOKS['harding-park'].update({'waypoints': harding_waypoint13, 'greens': harding_green9})
hook('waypoints')
hook('greens')

# Each set of tees on the real tee box whose distance to the green, along the line of play,
# comes closest to the scorecard's; used only when it's within 12 yds of it.
def along(p, pts):
    """Distance along the line from p's projection onto it to the end, plus how far off it p is."""
    best = None; s = 0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]; L = dist(a, b)
        dx, dy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        t = max(-200 if i == 0 else 0, min(L, (p[0] - a[0]) * dx + (p[1] - a[1]) * dy))
        q = (a[0] + dx * t, a[1] + dy * t); d = dist(p, q)
        if best is None or d < best[0]: best = (d, s + t)
        s += L
    return plen(pts) - best[1], best[0]
# How far to the side of the line of play a tee box may sit: 14 yds, or as the course's
# settings say (tee_off).
TEE_OFF = CFG['tee_off']
# The forward tees (Red and Gold) stand farther up, often well to the side of the line, so
# theirs are measured the way the hole is played from them: straight to where a 200-yd drive
# comes down on the line, then along it. A box may sit 26 yds to the side, or as the course's
# settings say (fwd_off).
FORWARD = ('red', 'gold'); FWD_OFF = CFG['fwd_off']
def played(c, pts, g):
    left = max(0, g - 200)
    return dist(c, line_at(pts, plen(pts) - left)[0]) + left
for n in range(1, 19):
    h = holes[n]; pts = h['line']; h['tees'] = {}
    back, fwd = [], []
    for k, c in enumerate(tcent):
        g, off = along(c, pts)
        if off < TEE_OFF.get(n, 14) and g > plen(pts) - 140: back.append((k, g, off))
        if off < FWD_OFF.get(n, 26) and g > max(40, plen(pts) - 220): fwd.append((k, played(c, pts, g), off))
    for tee in YDS:
        want = YDS[tee][n - 1]; cand = fwd if tee in FORWARD else back
        # Closest to the card; between boxes within 2 yds of each other on that, the one
        # further back for Blue and further forward for the others.
        best = None
        if cand:
            # (a back tee off to the side plays a little longer; a forward one's distance has that in it)
            err = (lambda x: abs(x[1] - want) + x[2] * 0.05) if tee in FORWARD else (lambda x: abs(x[1] + x[2] * 0.3 - want))
            low = min(err(x) for x in cand)
            near_best = [x for x in cand if err(x) <= low + 2]
            best = max(near_best, key=lambda x: x[1]) if tee == 'blue' else min(near_best, key=lambda x: x[1])
        if best and abs(best[1] - want) <= 12:
            h['tees'][tee] = {'box': best[0], 'at': [round(v, 1) for v in tcent[best[0]]], 'g': round(best[1], 1)}
        else:
            h['tees'][tee] = {'box': None, 'g': want}
        report.append(f"{n} {tee}: card {want}, {'tee box ' + str(best[0]) + ' at ' + str(round(best[1])) if best and abs(best[1] - want) <= 12 else 'no tee box close enough: placed on the line'}")

# The lake beyond the boundary (see the course's settings): from vertex `from` round to
# vertex `to`, its far side `out` yds away, drawn from a simplified copy of the shore so the
# outline never crosses itself.
NB = len(boundary); LK = CFG['lake']
lake_idx = list(range(LK['from'], NB)) + list(range(0, LK['to'] + 1)) if LK['from'] > LK['to'] else list(range(LK['from'], LK['to'] + 1))
shore = [boundary[i] for i in lake_idx]
simple = [boundary[i] for i in LK['simple']]
cx, cz = np.mean(np.array(boundary), axis=0)
def outward(i, pts):
    a = pts[max(0, i - 1)]; b = pts[min(len(pts) - 1, i + 1)]
    dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz)
    nx, nz = dz / L, -dx / L       # right of the direction of travel (clockwise ring: outward)
    p = pts[i]
    if (p[0] - cx) * nx + (p[1] - cz) * nz < 0: nx, nz = -nx, -nz
    return nx, nz
far = []
for i, p in enumerate(simple):
    nx, nz = outward(i, simple)
    far.append((round(p[0] + nx * LK['out'], 1), round(p[1] + nz * LK['out'], 1)))
lake = shore + far[::-1]
# Trees fill the ground between the holes (see the course's settings for their kind and
# size). Seeded, so the same every time: a jittered grid, kept off the line of play of every
# hole (the course's and any other's, like Harding's Fleming nine), the fairways, greens,
# tees, bunkers, ponds and practice ground; in rows with gaps along the holes, thinner
# further back, and denser in the woods.
TR = CFG['trees']
rnd = random.Random(TR['seed'])
hlines = [holes[n]['line'] for n in range(1, 19)]
flines = [[yd(p) for p in lines[i]['geometry']['coordinates']] for i in OTHER]
xs = [p[0] for p in boundary]; zs = [p[1] for p in boundary]
def near(p, polys_, pad):
    for poly in polys_:
        b = poly[1]
        if p[0] < b[0] - pad or p[0] > b[2] + pad or p[1] < b[1] - pad or p[1] > b[3] + pad: continue
        if polyd(p, poly[0]) <= pad: return True
    return False
FW = [(f, bbox(f)) for f in fairways]; GR = [(g, bbox(g)) for g in greens]; TE = [(t, bbox(t)) for t in tees]
BU = [(b, bbox(b)) for b in bunkers]; RA = [(r, bbox(r)) for r in ranges]; WO = [(w, bbox(w)) for w in woods]; PO = [(w, bbox(w)) for w in ponds]
trees = []
STEP = 12
for gx in np.arange(min(xs), max(xs), STEP):
    for gz in np.arange(min(zs), max(zs), STEP):
        # Each spot draws all its numbers first, so a change to the map in one place moves
        # only the trees there, not every tree after it.
        jx, jz, roll = rnd.uniform(-4.5, 4.5), rnd.uniform(-4.5, 4.5), rnd.random()
        h, r, tone = round(rnd.uniform(*TR['h']), 1), round(rnd.uniform(*TR['r']), 1), rnd.randrange(3)
        p = (gx + jx, gz + jz)
        if not inpoly(p, boundary) or polyd(p, boundary) == 0 and min(segd(p, boundary[i], boundary[(i + 1) % NB]) for i in range(NB)) < 3: continue
        inwood = near(p, WO, 0)
        dl = min(lined(p, l) for l in hlines)
        # Rows with gaps along the holes, thinning further back: half the spots in the first
        # 15 yds past the rough, a third in the next 25, a quarter beyond; the woods are full.
        keep = 0.9 if inwood else 0.5 if dl < 45 else 0.34 if dl < 70 else 0.25
        if roll > keep: continue
        if dl < 30: continue
        if any(lined(p, l) < 19 for l in flines): continue
        if near(p, FW, 7) or near(p, GR, 13) or near(p, TE, 6) or near(p, BU, 4) or near(p, RA, 6) or near(p, PO, 3): continue
        trees.append([round(p[0], 1), round(p[1], 1), h, r, tone])
def harding_cypress():
    """The 4th's "large cypress at the corner of the dogleg" (PGA; Arccos: "do not get greedy"):
    one big tree inside the turn, 30 yds left of the line of play where it bends (as close as
    any tree stands to a line), 27 yds tall and 18 across; the trees round it make way."""
    global trees
    t4 = holes[4]['line']; c4 = t4[1]
    d1 = np.array(c4) - np.array(t4[0]); d1 /= np.linalg.norm(d1)
    d2 = np.array(t4[2]) - np.array(c4); d2 /= np.linalg.norm(d2)
    inward = d2 - d1; inward /= np.linalg.norm(inward)
    big = tuple(np.array(c4) + inward * 30 / math.cos(math.acos(float(np.dot(d1, d2))) / 2))
    assert min(lined(big, l) for l in hlines) >= 29.9 and not near(big, FW + GR + TE + BU, 4), "the 4th's cypress isn't in the rough"
    trees = [t for t in trees if dist(t, big) > 9 + t[3] + 1] + [[round(big[0], 1), round(big[1], 1), 27, 9, 0]]
    report.append(f"4: the cypress at the corner stands at {round(big[0], 1)}, {round(big[1], 1)}")
HOOKS['harding-park']['trees'] = harding_cypress
hook('trees')
# The trees' places are made up, so none stands in the way of a forward tee beside the line:
# the ones between it and where its drives come down (110 to 200 yds out, on the line) make
# way, 8 yds either side.
for n in range(1, 19):
    pts = holes[n]['line']
    for tee in FORWARD:
        t = holes[n]['tees'].get(tee)
        if not t or t['box'] is None: continue
        c = tcent[t['box']]; g, off = along(c, pts)
        if off <= 14: continue
        ways = [line_at(pts, plen(pts) - g + d)[0] for d in (110, 140, 170, 200) if d < g] or [pts[-1]]
        keep = [x for x in trees if all(segd((x[0], x[1]), c, w) > x[3] + 8 for w in ways)]
        if len(keep) < len(trees): report.append(f'{n} {tee}: {len(trees) - len(keep)} trees make way for the tee shot'); trees = keep
# Fairways OSM doesn't have. Seven of Harding's holes have no fairway mapped (2, 4, 5, 7,
# 9, 13 and 15), so the whole hole would play as rough. Each gets one shaped like the
# course's mapped ones, which run from 120-170 yds off the back tee to the green, 23-40 yds
# wide, wider where the drives land and narrower in between:
# - down the middle of its line of play, its corners rounded, so a dogleg's fairway curves;
# - from 130 yds off the back tee, with a rounded end, to under the front of the green,
#   narrowing over its last 40 yds to the green's width;
# - BUILD_FW yds wide where the drives land (215-295 yds out), a little narrower short of
#   that and on the way in; on a par 5, a neck past the landing area and a second wide part
#   where the second shot is laid up (hole 5, "among the tightest fairways", is narrower;
#   the long par 5s a little wider);
# - its edges wavering a little, as a mower's do;
# - curving in round each fairway bunker beside it, so the bunker sits on its edge (one
#   across the middle sits in the fairway).
# Never more than 19 yds either side of the middle, so no tree (all at least 30 yds from
# every line) stands in one. Marked in fairwaysBuilt.
BUILD_FW = CFG['build_fw']
PAR5 = CFG['par5']
def smooth01(x):
    x = max(0.0, min(1.0, x)); return x * x * (3 - 2 * x)
def knotted(knots, s):
    if s <= knots[0][0]: return knots[0][1]
    for (a, va), (b, vb) in zip(knots, knots[1:]):
        if s <= b: return va + (vb - va) * smooth01((s - a) / (b - a))
    return knots[-1][1]
def outline_pts(poly, step=1.0):
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]; k = max(1, int(dist(a, b) / step))
        out += [(a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k) for j in range(k)]
    return out
built_fw = []; spine_of = {}
for n, W in BUILD_FW.items():
    g = greens[holes[n]['green']]
    cl = smooth_line(holes[n]['line']); L = plen(cl)
    s_front = L
    while s_front > 0 and inpoly(line_at(cl, s_front - 1)[0], g): s_front -= 1
    s0, s_end, s_in = 130, s_front + 6, s_front - 40
    gl, grr = across(g, cl, s_end)
    end_w = (max(5, 0.8 * gl), max(5, 0.8 * grr))
    knots = [(s0, 0.8), (s0 + 50, 0.92), (215, 1), (295, 1)]
    knots += [(365, 0.84), (s_front - 150, 0.96), (s_front - 75, 0.96)] if n in PAR5 else [(s_front - 70, 0.88)]
    kk = []
    for k in knots:
        if k[0] < s_in and (not kk or k[0] > kk[-1][0]): kk.append(k)
    ph = [n * 1.7, n * 2.9 + 1, n * 0.6 + 2, n * 3.7 + 3]
    def half(s, side):
        hw = W / 2 * knotted(kk, s) * (1 + 0.06 * math.sin(2 * math.pi * s / 115 + ph[side]) + 0.035 * math.sin(2 * math.pi * s / 53 + ph[side + 2]))
        if s > s_in: hw += (end_w[side] - hw) * smooth01((s - s_in) / (s_end - s_in))
        if s < s0 + 12: hw *= math.sqrt(max(0, 1 - ((s0 + 12 - s) / 12) ** 2))
        return hw
    ss = list(np.arange(s0, s_end, 2.0)) + [s_end]
    hw = [[half(s, 0) for s in ss], [half(s, 1) for s in ss]]
    # Round each fairway bunker beside it: the edge comes in to 0.8 yds short of the sand and
    # curves back out (2 yds out 10 yds along, 11 yds out 20 yds along).
    for b in bunkers:
        if lined(centroid(b), cl) > 40: continue
        sv = [on_line(v, cl) for v in outline_pts(b)]
        if min(l for _, l in sv) < 0 < max(l for _, l in sv): continue
        side = 1 if sv[0][1] > 0 else 0
        for k, s in enumerate(ss):
            lim = min(abs(l) - 0.8 + max(0, abs(sb - s) - 2) ** 2 / 30 for sb, l in sv)
            hw[side][k] = min(hw[side][k], max(6, lim))
    left, right = [], []
    for k, s in enumerate(ss):
        (x, z), hd = line_at(cl, s); rx, rz = math.cos(hd), -math.sin(hd)
        wl, wr = min(19, hw[0][k]), min(19, hw[1][k])
        left.append((x - rx * wl, z - rz * wl)); right.append((x + rx * wr, z + rz * wr))
    fw = simplify(left + right[::-1][1:], 0.2, closed=True)
    assert crossings(fw) == 0, f'the {n} fairway crosses itself'
    assert all(inpoly(p, boundary) for p in fw), f'the {n} fairway runs out of the course'
    assert not any(inpoly((t[0], t[1]), fw) for t in trees), f'a tree stands in the {n} fairway'
    built_fw.append(len(fairways)); fairways.append(fw); spine_of[len(fairways) - 1] = (cl, s0 - 10, s_end + 10)
    report.append(f"{n}: fairway built from {s0} to {round(s_end)} yds along the line (the green's front at {round(s_front)}), {W} yds wide")
# Each fairway's spine: the line its mowing stripes run square to. A fairway built above
# follows its own middle; the others the line of play (Harding's or the Fleming nine's) that
# runs down them.
cand = [(str(n), holes[n]['line']) for n in range(1, 19)] + [('F' + str(i), l) for i, l in enumerate(flines)]
spines, spine_by = fairway_spines(fairways, cand, spine_of)
report.append('stripes: ' + ', '.join(f'f{i}>{k}' for i, k in enumerate(spine_by)))
for kind, lst in [('fairway', fairways), ('green', greens), ('tee', tees), ('bunker', bunkers)]:
    for i, poly in enumerate(lst):
        assert crossings(poly) == 0, f'{kind} {i} crosses itself'
data = {
    'source': f"OpenStreetMap (© OpenStreetMap contributors, ODbL): course boundary way {CFG['way']} and its golf=* features",
    'origin': {'lat': lat0, 'lon': lon0},
    'boundary': r1(boundary),
    'lakeFrom': LK['from'], 'lakeTo': LK['to'],
    'lake': r1(lake),
    'holes': {str(n): {'line': r1(holes[n]['line']), 'green': holes[n]['green'], 'tees': holes[n]['tees'],
                       **({'built': True} if holes[n].get('built') else {})} for n in range(1, 19)},
    'greens': [r1(g) for g in greens], 'fairways': [r1(f) for f in fairways], 'fairwaySpine': [r1(sp) for sp in spines], 'fairwaysBuilt': built_fw, 'greensBuilt': built_greens,
    'bunkers': [r1(b) for b in bunkers], 'tees': [r1(t) for t in tees], 'ranges': [r1(r) for r in ranges], 'woods': [r1(w) for w in woods],
    **({'ponds': [r1(w) for w in ponds]} if ponds else {}),
    'paths': [r1(p) for p in paths], 'trees': trees, **({'treeKind': TR['kind']} if TR['kind'] != 'cypress' else {}),
}
# What each course's file says it holds, and what was built by hand where OSM has a gap.
NOTES = {
    'harding-park': """// TPC Harding Park: the course boundary (OpenStreetMap way 16753068) and the golf
// features inside it (the line of play of each hole, greens, fairways, tee boxes,
// bunkers, practice ground, woods and cart paths), in yards east (x) and north (z) of
// the middle of the course. Map data © OpenStreetMap contributors, available under the
// Open Database License: https://www.openstreetmap.org/copyright
//
// Built by hand from OSM where it has a gap (each one is marked in the data):
// - Hole 18 has no line of play in OSM: it runs from its back tee box (the championship
//   tee, 466 yds), across the inlet of Lake Merced, then up the middle of its fairway to
//   its green: a long, gentle dogleg left. The other tees stand on the boxes beside it: Red and
//   Gold well up the peninsula, across from the inlet.
// - OSM's line of play for the 16th runs down the right edge of its fairway, so it follows
//   the middle of the fairway instead.
// - The 9th green isn't mapped: one is built round the end of its line, between its front
//   bunkers, as big as the course's mapped greens (greensBuilt lists it).
// - Lake Merced lies beyond the boundary from the south tip round the west end to the
//   18th green (lakeFrom → lakeTo, boundary vertices); its far side is drawn 450 yds out.
//   The rest of the boundary is the property line: out of bounds.
// - The trees are placed in the ground between the holes (OSM doesn't map them one by one),
//   none of them in the way of a tee shot.
// - Holes 2, 4, 5, 7, 9, 13 and 15 have no fairway in OSM: each has one built down its
//   line of play, shaped like the course's mapped ones (fairwaysBuilt lists them).
// - Hole 13: OSM's straight line runs over the fairway bunker in the landing area; the
//   2020 PGA Championship guides put that bunker down the right, so the line passes 6 yds
//   left of it and the fairway built along it has the bunker on its right edge.
// - Each set of tees stands on the real tee box closest to its scorecard yardage.
// - A few spikes in OSM's outlines (slips of the mapper's mouse) are taken out, among them
//   a notch cut deep into the 6th green.
// - fairwaySpine: for each fairway, the line its mowing stripes run square to: its hole's
//   line of play, corners rounded, so a dogleg's stripes turn with it.

""",
    'edgewood-tahoe': """// Edgewood Tahoe: the course boundary (OpenStreetMap way 63521167) and the golf
// features inside it (the line of play of each hole, greens, fairways, tee boxes,
// bunkers, ponds, woods and cart paths), in yards east (x) and north (z) of the middle of
// the course. Map data © OpenStreetMap contributors, available under the Open Database
// License: https://www.openstreetmap.org/copyright
//
// Built by hand from OSM where it has a gap (each one is marked in the data):
// - Lake Tahoe lies beyond the boundary down the west side, by the 16th green, the 17th
//   and the 18th (lakeFrom → lakeTo, boundary vertices), where the USGS heights are the
//   lake's surface; its far side is drawn 2,500 yds out. The rest of the boundary is the
//   property line: out of bounds.
// - The ponds and Edgewood Creek are OSM's water: penalty areas.
// - The trees are placed in the ground between the holes (OSM doesn't map them one by one):
//   tall pines (treeKind), none of them in the way of a tee shot.
// - Holes 4 and 14 have no fairway in OSM: each has one built down its line of play, shaped
//   like the course's mapped ones (fairwaysBuilt lists them).
// - Each set of tees stands on the real tee box closest to its scorecard yardage.
// - A few spikes in OSM's outlines (slips of the mapper's mouse) are taken out.
// - fairwaySpine: for each fairway, the line its mowing stripes run square to: its hole's
//   line of play, corners rounded, so a dogleg's stripes turn with it.
""",
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
js = wrap(CID, CFG['name'], 'map', json.dumps(data, separators=(',', ':')), NOTES[CID], 'build-course-map.py')
open(OUT, 'w').write(js)
if args.tiles:
    from PIL import Image
    import glob
    Z = 15; NT = 2 ** Z
    def tile_xy(lat, lon):
        fx = (lon + 180) / 360 * NT
        fy = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * NT
        return fx, fy
    tiles = {}
    for f in glob.glob(os.path.join(args.tiles, '15-*-*.png')):
        _, tx, ty = os.path.basename(f)[:-4].split('-')
        a = np.asarray(Image.open(f).convert('RGB')).astype(float)
        tiles[(int(tx), int(ty))] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768   # terrarium: metres
    def metres(x, z):
        lat = lat0 + z / KY; lon = lon0 + x / KX
        fx, fy = tile_xy(lat, lon); px_, py_ = fx * 256, fy * 256
        i0, j0 = int(math.floor(px_)), int(math.floor(py_)); u, v = px_ - i0, py_ - j0
        def h(i, j):
            t = tiles.get((i // 256, j // 256))
            if t is None: raise SystemExit(f'missing tile 15-{i // 256}-{j // 256}.png')
            return t[j % 256, i % 256]
        return (h(i0, j0) * (1 - u) * (1 - v) + h(i0 + 1, j0) * u * (1 - v) + h(i0, j0 + 1) * (1 - u) * v + h(i0 + 1, j0 + 1) * u * v)
    STEPE, UNIT, BASE = 6, 0.1, CFG['elev_base']              # yds between heights; 0.1 ft steps up from the base
    ex0, ez0 = math.floor(min(xs) - 30), math.floor(min(zs) - 30)
    nx = int(math.ceil((max(xs) + 30 - ex0) / STEPE)) + 1; nz = int(math.ceil((max(zs) + 30 - ez0) / STEPE)) + 1
    # The lake's surface: the shore's height (Harding: the tiles have Lake Merced's bed in
    # places), or the lowest ground in it (Edgewood: past a beach, the water is level).
    if LK['level'] == 'shore': lake_level = round(min(metres(*boundary[i]) for i in lake_idx) * 3.28084, 1)
    else:
        inlake = [(ex0 + i * STEPE, ez0 + j * STEPE) for j in range(nz) for i in range(nx)]
        lake_level = round(min(metres(x, z) for x, z in inlake if inpoly((x, z), lake) and not inpoly((x, z), boundary)) * 3.28084, 1)
    ground = []
    for j in range(nz):
        out = []
        for i in range(nx):
            x, z = ex0 + i * STEPE, ez0 + j * STEPE
            ft = metres(x, z) * 3.28084
            if inpoly((x, z), lake) and not inpoly((x, z), boundary): ft = lake_level
            out.append(max(ft, lake_level))
        ground.append(out)
    rows = pack_heights(ground, BASE, UNIT); ft_min, ft_max = min(map(min, ground)), max(map(max, ground))
    elev = {'source': "USGS 3D Elevation Program (3DEP), via AWS Terrain Tiles (zoom 15)", 'unit': 'ft above sea level (NAVD88)',
            'x0': ex0, 'z0': ez0, 'step': STEPE, 'nx': nx, 'nz': nz, 'q': UNIT, 'base': BASE, 'lake': lake_level, 'rows': rows}
    enotes = HEIGHTS_NOTE % ('from the USGS\n// 3D Elevation Program (3DEP, public domain) by way of the AWS Terrain Tiles (zoom 15, about\n// 4 m a pixel)', 'The lake is held at its surface.', '3.1', '3.1', '0.1')
    ejs = wrap(CID, CFG['name'], 'elev', json.dumps(elev, separators=(',', ':')), enotes, 'build-course-map.py')
    open(ELEV_OUT, 'w').write(ejs)
    print('elevation', nx, 'x', nz, 'every', STEPE, 'yds;', round(ft_min, 1), 'to', round(ft_max, 1), 'ft; lake', lake_level, 'ft;', len(ejs), 'bytes')
print('\n'.join(report))
print('trees', len(trees), 'file', len(js), 'bytes', 'lake pts', len(lake))
