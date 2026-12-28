#!/usr/bin/env python3
"""Builds a course from what scripts/fetch-course.py fetched: its shapes from OpenStreetMap (©
OpenStreetMap contributors, ODbL), and its ground and every tree on it from the USGS's laser survey.
Writes js/courses/COURSE.js and js/courses/COURSE-elev.js, in yards east (x) and north (z) of the
middle of the course, in the form scripts/build-course-map.py writes.

Usage:
  python3 scripts/build-surveyed-course.py COURSE DIR

COURSE: one of COURSES below, with its scorecard already in js/courses.js (a new course starts among
the cards there). DIR: the folder fetch-course.py filled. Needs numpy, scipy, shapely and node.

What it does, besides converting:
- lays each hole's line of play from its settings, and stands each set of tees on the spot of the
  hole's own tee boxes that plays the card's yardage: straight to the bend ahead, then along the
  line. A set no box comes within 12 yds of stands on the line at its yardage; one longer than
  every box, at the back of the longest;
- joins a course in several parts (a road through it) into one boundary, by lines of no width, listed
  in `joins` so no stakes stand on them;
- finds each pond's level and each creek's channel in the survey, and draws the creeks as wide as they
  are; a marsh is a penalty area too (`marsh`), less any fairway or tee mapped over its edge;
- puts every real tree on the course in `trees`, and those up to 100 yds past the fence, only for
  looks, in `belt`.
"""
import argparse, json, math, os, subprocess
import numpy as np
from course_shapes import B64, HEIGHTS_NOTE, bbox, centroid, crossings, despike, dist, fairway_spines, line_at, pack_heights, plen, r1, simplify, two, wrap

# Each course: its shape in OpenStreetMap; its holes, each with its green's and its tee boxes' ids there
# and the bends of its line of play (none on a straight one), which were matched to the card by every
# yardage on it, run down the middle of the fairway clear of the trees standing beside it, and were
# checked on the survey's pictures; `boxes`, tee boxes OpenStreetMap lacks; `creeks`,
# the ones the survey shows as open water; `kinds`, how its trees are drawn (kind_of);
# `sea`, how high the sea or the lake seen from it stands (feet); and how its heights are kept
# (steps of `unit` feet up from `base`).
COURSES = {
    # Its numbers: GolfPass's gallery of all 18 holes. The 18th's tee is a level pad in the survey, 491 yds
    # from the green. Highway 1 cuts it in two (fetched with --cut-roads); the golfers go under it.
    # The beach and the Pacific lie past the sea wall on its west side.
    'sharp-park': {
        'name': 'Sharp Park', 'way': 'way 309007558', 'kinds': 'cypress pine', 'sea': 2.5, 'base': -10, 'unit': 0.2, 'beach': True,
        'boxes': {'pad18': [(-122.49189, 37.629555), (-122.491745, 37.62953), (-122.491719, 37.62965), (-122.491786, 37.629683), (-122.49188, 37.629675)]},
        'creeks': 'w917550579 w917550580',
        'holes': {
            1: ('w895287881', 'w895287877 w895287876', (-122.488757, 37.622689)),
            2: ('w895289776', 'w895287883 w895287882', (-122.487490, 37.622642)),
            3: ('w895289783', 'w895287885 w895287886', (-122.486578, 37.623052)),
            4: ('w895294547', 'w895287887 w895287888', (-122.480921, 37.622352)),
            5: ('w895294548', 'w895297989'),
            6: ('w895294552', 'w895287889 w895287890', (-122.479849, 37.623145)),
            7: ('w895294544', 'w895287891 w895287892'),
            8: ('w895289779', 'w895287894 w895287893'),
            9: ('w895289770', 'w895287884', (-122.488562, 37.621862), (-122.489798, 37.622171)),
            10: ('w895289775', 'w895287898 w895287899', (-122.490825, 37.622909), (-122.489937, 37.623569)),
            11: ('w895287931', 'w895287902', (-122.491077, 37.623422)),
            12: ('w895289772', 'w895287897 w895287896 w895287895'),
            13: ('w895287926', 'w895287900 w895287901', (-122.491619, 37.623798)),
            14: ('w895287922', 'w895287903 w895287904', (-122.490469, 37.627227)),
            15: ('w895287921', 'w895287906 w895287905'),
            16: ('w895287911', 'w895287907', (-122.493924, 37.628070)),
            17: ('w895287918', 'w895287908 w895287909 w895287910'),
            18: ('w895287925', 'pad18', (-122.489894, 37.627344))}},
    # Its numbers are OpenStreetMap's own, and so are its lines of play, but for where trees stand on them.
    # Streets cut it in four.
    'lincoln-park': {
        'name': 'Lincoln Park', 'way': 'relation 2142043', 'kinds': 'cypress pine', 'sea': 2.5, 'base': 0, 'unit': 0.1,
        'holes': {
            1: ('w688947738', 'w688946776', (-122.496969, 37.783637)),
            2: ('w688951433', 'w688949303', (-122.498759, 37.784468)),
            3: ('w688952983', 'w688952545 w688952663'),
            4: ('w688956954', 'w688954649', (-122.502785, 37.785649), (-122.503894, 37.785153)),
            5: ('w688958970', 'w688957455 w688957342', (-122.502920, 37.784779)),
            6: ('w688960551', 'w688959750', (-122.500910, 37.783501)),
            7: ('w688962120', 'w688960679'),
            8: ('w688977392', 'w688962791'),
            9: ('w688979195', 'w688978884', (-122.497801, 37.78249)),
            10: ('w688982409', 'w688980140', (-122.499800, 37.782873)),
            11: ('w688983460', 'w688983049', (-122.498825, 37.783096), (-122.498406, 37.782943)),
            12: ('w688984077', 'w688983948'),
            13: ('w1565244789', 'w688984391', (-122.495904, 37.783722)),
            14: ('w688986062', 'w688985342', (-122.495498, 37.784474), (-122.495990, 37.784621)),
            15: ('w688986760', 'w688986306', (-122.498158, 37.78573)),
            16: ('w688987564', 'w688987449'),
            17: ('w1527096365', 'w688989407 w688989472'),
            18: ('w1527096364', 'w688990593', (-122.49415, 37.783865))}},
    # Its numbers: each hole's yardages, golfers' write-ups of the holes and the clubhouse.
    'poplar-creek': {
        'name': 'Poplar Creek', 'way': 'way 23653270', 'kinds': 'oak pine cypress', 'sea': 0.2, 'base': -10, 'unit': 0.1,
        'creeks': 'w755341435 w755341437 w30679345',
        'holes': {
            1: ('w742710266', 'w698426304 w745011205 w744715358 w744715359', (-122.323191, 37.584475)),
            2: ('w701978047', 'w744763044 w701978074 w701978045 w701978044', (-122.324323, 37.58178)),
            3: ('w702932153', 'w702932209 w704234782 w745011207'),
            4: ('w744763034', 'w744715364 w744715365'),
            5: ('w744763036', 'w755341434 w755341433 w744763045'),
            6: ('w744763024', 'w744763030 w744763029 w744763028 w744763027'),
            7: ('w744763047', 'w744763052 w744763053 w744763054'),
            8: ('w742353658', 'w744763037 w744763039 w744763040', (-122.322962, 37.582306)),
            9: ('w744715360', 'w755350842 w744763055', (-122.322244, 37.584529)),
            10: ('w727005994', 'w755346581 w744804766 w755346582 w755346583', (-122.322048, 37.585163), (-122.32096, 37.583881)),
            11: ('w744768234', 'w742353663 w742353664 w742353665', (-122.31893, 37.58459)),
            12: ('w744768237', 'w744804770 w744804771 w744804772'),
            13: ('w698353324', 'w755346575 w744804775 w744804774 w755346576', (-122.320461, 37.584426), (-122.321573, 37.585546)),
            14: ('w744768231', 'w744805960 w755346584 w755346585', (-122.321132, 37.586457), (-122.319173, 37.585713)),
            15: ('w744768228', 'w745011198 w745011199'),
            16: ('w744768239', 'w745011199 w745011200 w745011201 w755350850', (-122.320653, 37.586886), (-122.321306, 37.58696)),
            17: ('w744768246', 'w745011202 w745011203'),
            18: ('w744768240', 'w745041854 w755346580 w755346579', (-122.322681, 37.587376), (-122.323303, 37.587294))}},
    # Its numbers: each hole's yardages, golfers' write-ups of the holes and the clubhouse. The land by the
    # freeway falls below the reservoir's level in a canyon the dam keeps dry (`dry`).
    'crystal-springs': {
        'name': 'Crystal Springs', 'way': 'way 24267244', 'kinds': 'oak pine cypress', 'sea': 287, 'base': 200, 'unit': 0.2, 'dry': True,
        'holes': {
            1: ('w701655671', 'w701655669 w701963334 w701963335', (-122.38072, 37.555924), (-122.380564, 37.555097)),
            2: ('w698378837', 'w704207174 w704207175 w705884313', (-122.379357, 37.553662), (-122.378424, 37.552587)),
            3: ('w704375207', 'w705654774 w820248185 w1372826923 w704375205'),
            4: ('w705654780', 'w704375208 w704375209', (-122.378986, 37.551441), (-122.378333, 37.550175)),
            5: ('w704207857', 'w704652667 w704652665 w704652666', (-122.37688, 37.548269)),
            6: ('w704321611', 'w704207858 w704207859 w704207860 w820248188 w706508815', (-122.376475, 37.547174), (-122.378237, 37.547671)),
            7: ('w702966652', 'w705654782 w705654783', (-122.379242, 37.549659)),
            8: ('w705654788', 'w820248192 w1372899855 w705884310 w705884311'),
            9: ('w705884319', 'w705884313 w705884314 w1372899857 w706508813 w706508814', (-122.382442, 37.555585)),
            10: ('w706075777', 'w1372899858 w706075772 w1372899859 w706075771 w706097825', (-122.384224, 37.558237), (-122.384845, 37.558361)),
            11: ('w706075784', 'w706075778 w706075779 w706075785'),
            12: ('w706075794', 'w1372901834 w1372901835 w1372901836 w706075789', (-122.386313, 37.560401), (-122.386986, 37.560401)),
            13: ('w706075802', 'w706075796 w706075797'),
            14: ('w706075807', 'w820248199 w706075798 w1372903730', (-122.388298, 37.562767), (-122.38923, 37.563719)),
            15: ('w704207861', 'w1372903731 w704221855 w1372903732', (-122.391137, 37.565643)),
            16: ('w706075811', 'w704321608 w705884322', (-122.389470, 37.565232)),
            17: ('w706075817', 'w1191688376 w706075812 w706075813', (-122.387778, 37.563111), (-122.387034, 37.562720)),
            18: ('w706097824', 'w706097818 w1372952093 w1372919319', (-122.384874, 37.560529), (-122.383009, 37.558593))}},
}
# (said in the course's file about its sea)
SEA = """ `sea` and `beach` lie past the fence: out of bounds, to look at."""
STEP = 6           # yds between heights
BELT = 100         # yds past the fence that the real trees go
ROADS = 60         # and the roads

# ----- Tees -----
def ahead(pts, q):
    """Which point of the line a drive from a spot by the tee heads for: the first bend, or, from a forward tee
    with that bend beside it or behind it, the next."""
    k = 1
    while k < len(pts) - 1:
        (ax, az), (bx, bz) = pts[k - 1], pts[k]; d = dist(pts[k - 1], pts[k])
        if ((bx - q[0]) * (bx - ax) + (bz - q[1]) * (bz - az)) / d >= 20: break
        k += 1
    return k
def played(pts, q):
    """How far it is from a spot by the tee to the green: straight to the bend ahead, then along the line."""
    k = ahead(pts, q); return dist(q, pts[k]) + plen(pts[k:])
def spots(box, pts):
    """The spots a pair of tee markers could stand on in a tee box: [(spot, yds of box to its narrower side)]."""
    from shapely.geometry import Point
    from shapely.prepared import prep
    out = []; b = None
    for inset in (1.5, 1, 0.5, 0):
        b = box.buffer(-inset)
        if not b.is_empty: break
    inner, whole = prep(b), prep(box); x0, z0, x1, z1 = b.bounds
    for x in np.arange(x0, x1 + 0.4, 0.75):
        for z in np.arange(z0, z1 + 0.4, 0.75):
            if not inner.covers(Point(x, z)): continue
            d = dist((x, z), pts[1]); rx, rz = (pts[1][1] - z) / d, -(pts[1][0] - x) / d; side = []
            for s in (-1, 1):
                k = 0
                while k < 5 and whole.covers(Point(x + rx * s * (k + 0.5), z + rz * s * (k + 0.5))): k += 0.5
                side.append(k)
            out.append(((x, z), min(side)))
    return out
def way_out(q, to, trees):
    """How far the nearest crown is from a drive's first 30 yds, from a spot on the way to a point (yds; 9 at most)."""
    if not len(trees): return 9
    d = dist(q, to); ux, uz = (to[0] - q[0]) / d, (to[1] - q[1]) / d; x, z = trees[:, 0] - q[0], trees[:, 1] - q[1]
    s = np.clip(x * ux + z * uz, 0, 30); return min(9, float((np.hypot(x - ux * s, z - uz * s) - trees[:, 2]).min()))

# ----- Water -----
def channel(line, ground_at):
    """A creek's channel in the survey, looked for up to 7 yds either side of OpenStreetMap's line: a
    polygon as wide as the water in it, dry where something crosses it, and the water's height (feet)."""
    from scipy.ndimage import gaussian_filter1d, median_filter
    from shapely.geometry import LineString, Point
    from shapely.ops import unary_union
    L = line.length; n = max(2, int(L / 3)); s = np.linspace(0, L, n + 1)
    P = np.array([line.interpolate(v).coords[0] for v in s])
    d = np.array([line.interpolate(min(L, v + 4)).coords[0] for v in s]) - np.array([line.interpolate(max(0, v - 4)).coords[0] for v in s])
    d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]; R = np.stack([d[:, 1], -d[:, 0]], -1)
    u = np.arange(-14, 14.01, 0.5); H = ground_at(P[:, None] + R[:, None] * u[None, :, None]); k = np.array([np.argmin(np.where(np.abs(u) <= 7, h, 1e9) + np.abs(u) * 0.03) for h in H])
    low = H[np.arange(len(H)), k]; level = float(np.median(low)); wide = []
    for i, h in enumerate(H):
        bank = min(h[max(0, k[i] - 12):k[i] + 1].max(), h[k[i]:k[i] + 13].max()); t = low[i] + max(0.6, 0.35 * (bank - low[i])); a = b = k[i]
        while a > 0 and h[a - 1] <= t: a -= 1
        while b < len(u) - 1 and h[b + 1] <= t: b += 1
        wide.append((b - a) / 2)
    wet = low < level + 0.8
    off = gaussian_filter1d(median_filter(np.where(wet, u[k], 0), 5, mode='nearest'), 1.5, mode='nearest'); half = np.clip(gaussian_filter1d(median_filter(np.array(wide), 9, mode='nearest'), 2, mode='nearest') / 2, 1.5, 3.2)
    C = P + R * off[:, None]
    parts = [LineString([C[i], C[i + 1]]).buffer((half[i] + half[i + 1]) / 2, quad_segs=3) for i in range(n) if wet[i] and wet[i + 1]]
    return unary_union(parts), level + 0.3

# ----- Trees -----
def kind_of(h, r, kinds):
    """How a tree of this height and spread is drawn: a tall narrow one as a pine; where oaks grow, a tall
    broad one (a eucalyptus or a cypress) as a cypress; any other as the course's most common tree."""
    if 'pine' in kinds and h >= 10 and h >= 4.8 * r: return kinds.index('pine')
    if 'cypress' in kinds and h >= 17: return kinds.index('cypress')
    return 0
def pack_belt(trees, corner):
    """Trees in six characters each: x and z (yds from the corner, two characters each), its height (yds), and
    its spread (1.5 yds and up in steps of 0.65) and kind together."""
    return ''.join(two(int(round(x - corner[0]))) + two(int(round(z - corner[1]))) + B64[min(63, int(round(h)))] + B64[min(15, max(0, int(round((r - 1.5) / 0.65)))) * 4 + k] for x, z, h, r, k in trees)

def joined(rings):
    """The parts of a course as one outline, each joined to the rest by a line of no width there and back
    where they come closest, and which of the outline's sides those are."""
    from shapely.geometry import LinearRing, Point
    from shapely.ops import nearest_points
    out = rings[0]; rest = rings[1:]; seams = []
    while rest:
        gaps = [(LinearRing(out).distance(LinearRing(r)), i) for i, r in enumerate(rest)]; r = rest.pop(min(gaps)[1])
        ends = nearest_points(LinearRing(out), LinearRing(r)); new = []
        for ring, p in zip((out, r), ends):       # each ring starting (and ending) where it's joined
            q = (round(p.x, 1), round(p.y, 1)); k = next((i for i, v in enumerate(ring) if dist(v, q) < 1), None)
            if k is None:
                k = min(range(len(ring)), key=lambda i: LinearRing([ring[i], ring[(i + 1) % len(ring)], ring[i]]).distance(Point(q))) + 1; ring = ring[:k] + [q] + ring[k:]
            new.append(ring[k % len(ring):] + ring[:k % len(ring)] + [ring[k % len(ring)]])
        seams.append((new[0][0], new[1][0])); out = new[0] + new[1]
    n = len(out)
    return out, [i for i in range(n) if any({out[i], out[(i + 1) % n]} == set(s) for s in seams)]

def main():
    from scipy import ndimage as nd
    from shapely.geometry import LineString, Point, Polygon, box as rect
    from shapely.ops import unary_union
    from shapely.prepared import prep
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0]); ap.add_argument('course', choices=sorted(COURSES)); ap.add_argument('dir'); args = ap.parse_args()
    cid = args.course; cfg = COURSES[cid]; kinds = cfg['kinds'].split(); report = []; load = lambda f: json.load(open(os.path.join(args.dir, f)))
    card = json.loads(subprocess.run(['node', '-e', f"console.log(JSON.stringify(require('./js/courses.js').card('{cid}')))"], capture_output=True, text=True, check=True).stdout)
    Z = np.load(os.path.join(args.dir, 'ground.npz')); lat0, lon0, KX, KY, gx, gy = (float(Z[k]) for k in ('lat0', 'lon0', 'KX', 'KY', 'x0', 'y0')); raw = Z['g'].astype(float)
    yd = lambda p: ((p[0] - lon0) * KX, (p[1] - lat0) * KY); near1 = lambda p: (round(float(p[0]), 1), round(float(p[1]), 1))
    look = lambda g: (lambda P: nd.map_coordinates(g, [np.asarray(P)[..., 1] - gy - 0.5, np.asarray(P)[..., 0] - gx - 0.5], order=1, mode='nearest'))
    ground_at = look(raw)

    # the shapes, as outlines; a hole in one (the green in its fairway) is drawn over anyway
    S, L = {}, {}
    for f in load('features.geojson')['features']:
        g, p = f['geometry'], f['properties']
        if g['type'] == 'Polygon': S.setdefault(p['k'], []).append((p['id'], [near1(yd(q)) for q in g['coordinates'][0][:-1]]))
        else: L.setdefault(p['k'], []).append((p['id'], LineString([yd(q) for q in g['coordinates']]), p))
    for id, pts in cfg.get('boxes', {}).items(): S['tee'].append((id, [near1(yd(q)) for q in pts]))
    for k in ('fairway', 'tee', 'green'):
        for i, (id, pts) in enumerate(S[k]):
            S[k][i] = (id, despike(pts, k == 'green', deep=240 if k == 'green' else None)[0])
            if len(S[k][i][1]) < len(pts): report.append(f'{k} {id}: {len(pts) - len(S[k][i][1])} spikes taken out')
    greens, tees, fairways, bunkers, ranges = ([p for _, p in S.get(k, [])] for k in ('green', 'tee', 'fairway', 'bunker', 'range'))
    for k in ('green', 'tee', 'fairway', 'bunker', 'range'):
        for id, p in S.get(k, []): assert crossings(p) == 0, f'{k} {id} crosses itself'
    index = {id: i for k in ('green', 'tee') for i, (id, _) in enumerate(S[k])}
    rings = []; mine = [Polygon([yd(q) for q in r]) for r in load('boundary.json')['rings']]
    for k in ('green', 'tee'):       # one drawn on the fence, or just over it, takes the fence round it
        for id, p in S[k]:
            p = Polygon(p); i = min(range(len(mine)), key=lambda j: mine[j].distance(p))
            if not mine[i].contains(p): mine[i] = mine[i].union(p.buffer(4)).simplify(0.3); report.append(f'the fence goes round {k} {id}'); assert mine[i].geom_type == 'Polygon'
    for r in mine:
        r = [near1(q) for q in r.exterior.coords[:-1]]; rings.append(r if sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) > 0 else r[::-1])
    boundary, joins = joined(rings); course = unary_union([Polygon(r) for r in rings]); fence = prep(course); bb = bbox(boundary)

    # the holes: the line of play, and where each set of tees stands: at the card's yardage, 3.6 yds of
    # the box either side of the markers, and no crown within 2.5 yds of the way out, as near as can be
    holes = {}; sets = card['tees']; standing = np.array([yd(t[:2]) + (t[3],) for t in load('trees.json')['trees'] if t[2] > 3])
    for h in card['holes']:
        n = h['n']; gid, boxes, *bends = cfg['holes'][n]; g = index[gid]; end = near1(centroid(greens[g])); boxes = [index[b] for b in boxes.split()]
        pts = [near1(centroid(tees[boxes[0]]))] + [near1(yd(b)) for b in bends] + [end]; at = {}
        can = [(b, q, side, played(pts, q)) for b in boxes for q, side in spots(Polygon(tees[b]), pts)]; back = max(c[3] for c in can)
        by_tee = standing[np.hypot(*(standing[:, :2] - np.array(can[0][1])).T) < 220]; can = [c + (way_out(c[1], pts[ahead(pts, c[1])], by_tee),) for c in can]
        for t in sets:
            want = h['yds'][t['id']]; b, q, side, far, clear = min(can, key=lambda c: max(0, abs(c[3] - want) - 1) + 0.4 * max(0, 3.6 - c[2]) + 0.6 * max(0, 2.5 - c[4]))
            if abs(far - want) <= 12 or back < want <= back + 15: at[t['id']] = {'box': b, 'at': list(near1(q)), 'g': round(far, 1)}
            else: at[t['id']] = {'box': None, 'g': want}
            report.append(f"{n} {t['id']}: card {want}, " + (f'box {b} at {far:.0f}' if at[t['id']]['box'] is not None else f'on the line (the nearest box plays {far:.0f})'))
        first = max((t for t in at.values() if t['box'] is not None), key=lambda t: t['g'], default=None)
        holes[n] = {'line': r1([first['at'] if first else pts[0]] + pts[1:]), 'green': g, 'tees': at}

    # the water: the ponds, the creeks and the marsh, each with its level (feet)
    ponds, levels, marsh = [], [], []; dry = unary_union([Polygon(p).buffer(1.5) for p in greens + tees + fairways + bunkers])
    paths = [l for _, l, _ in L.get('path', [])]; crossing = unary_union([l.buffer(1.8) for l in paths]) if paths else Polygon()
    parts = lambda g, least: [p for p in (g.geoms if hasattr(g, 'geoms') else [g]) if p.geom_type == 'Polygon' and p.area >= least]
    def add(poly, level, tol): ponds.append([near1(q) for q in poly.simplify(tol).exterior.coords[:-1]]); levels.append(round(level, 1))
    for id, p in S.get('marsh', []):
        for q in parts(Polygon(p).buffer(0).difference(dry), 300): add(q, 0, 0.6); marsh.append(len(ponds) - 1)
    for i in marsh:
        assert not Polygon(ponds[i]).intersects(dry.buffer(-1)), 'the marsh has a fairway inside it: give it a hole'
    for id, p in S.get('water', []):
        q = Polygon(p); xs, zs, xe, ze = (int(v) for v in q.bounds); inside = [(x + 0.5, z + 0.5) for x in range(xs, xe + 1) for z in range(zs, ze + 1) if q.buffer(-1.5).contains(Point(x + 0.5, z + 0.5))]
        add(q, float(np.percentile(ground_at(inside), 20)), 0.15); report.append(f'pond {id}: {levels[-1]} ft, {round(q.area)} sq yds')
    for id, l, _ in L.get('creek', []):
        if id not in cfg.get('creeks', '').split(): continue
        q, level = channel(l, ground_at); got = parts(q.difference(crossing).intersection(course.buffer(8)), 12)
        for p in got: add(p, level, 0.25)
        report.append(f'creek {id}: {level:.1f} ft, {round(l.length)} yds in {len(got)} pieces')
    for i, p in enumerate(ponds): assert crossings(p) == 0, f'water {i} crosses itself'

    # the trees: those on the course, and those past the fence that are only for looks
    trees, belt = [], []; off = prep(unary_union([Polygon(p) for p in greens + tees + bunkers])); beyond = prep(course.buffer(BELT)); gone = 0
    for lon, lat, h, r in load('trees.json')['trees']:
        x, z = yd((lon, lat)); p = Point(x, z)
        if not beyond.contains(p): continue
        if off.contains(p): gone += 1; continue
        k = kind_of(h, r, kinds)
        if fence.contains(p): trees.append([round(x, 1), round(z, 1), h, r, (int(x * 7) + int(z * 13)) % 3] + ([k] if k else []))
        else: belt.append((x, z, h, r, k))
    corner = [math.floor(bb[0]) - BELT - 1, math.floor(bb[1]) - BELT - 1]
    report.append(f'trees: {len(trees)} on the course, {len(belt)} past the fence, {gone} left out over a green, a tee or a bunker')
    box = rect(bb[0] - ROADS, bb[1] - ROADS, bb[2] + ROADS, bb[3] + ROADS); roads = []
    for _, l, p in L.get('road', []):
        q = l.intersection(box)
        for m in (q.geoms if hasattr(q, 'geoms') else [q]):
            if m.geom_type == 'LineString' and m.length > 3: roads.append([p['half'], r1(m.simplify(0.4).coords)])

    # the sea, past the back of its beach, and off to the horizon
    sea = beach = None
    if cfg.get('beach'):
        sand = unary_union([Polygon(p).buffer(0) for _, p in S['beach']]).difference(course.buffer(1)); shore, surf = [], []
        for z in np.arange(bb[1] - 150, bb[3] + 151, 15):      # the back of the sand, and its water's edge: where the survey's
            c = sand.intersection(LineString([(-9999, z), (9999, z)]))     # ground comes down to the sea, or as far out as it's mapped
            if c.is_empty: continue
            xs = np.arange(c.bounds[2], c.bounds[0], -1.0); low = np.flatnonzero(ground_at(np.stack([xs, np.full(len(xs), z)], -1)) <= cfg['sea'])
            shore.append((c.bounds[2], z)); surf.append((float(xs[low[0]]) if len(low) else c.bounds[0], z))
        shore, surf = simplify(shore, 2.5), simplify(surf, 2.5); out = 2500
        sea = [near1(q) for q in [(shore[0][0], shore[0][1] - out)] + shore + [(shore[-1][0], shore[-1][1] + out), (shore[-1][0] - out, shore[-1][1] + out), (shore[0][0] - out, shore[0][1] - out)]]
        beach = [near1(q) for q in surf + shore[::-1]]

    spines, by = fairway_spines(fairways, [(str(n), holes[n]['line']) for n in range(1, 19)])
    report.append('stripes: ' + ', '.join(f'f{i}>{k}' for i, k in enumerate(by)))
    data = {
        'source': f"OpenStreetMap (© OpenStreetMap contributors, ODbL), by way of the Overture Maps Foundation: course boundary {cfg['way']} and its golf features; trees from the USGS 3D Elevation Program's survey",
        'origin': {'lat': lat0, 'lon': lon0}, 'boundary': r1(boundary), **({'joins': joins} if joins else {}), **({'sea': r1(sea), 'beach': r1(beach)} if sea else {}),
        'holes': {str(n): holes[n] for n in range(1, 19)},
        'greens': [r1(g) for g in greens], 'fairways': [r1(f) for f in fairways], 'fairwaySpine': [r1(s) for s in spines], 'fairwaysBuilt': [], 'greensBuilt': [], 'bunkers': [r1(b) for b in bunkers],
        'tees': [r1(t) for t in tees], **({'teesBuilt': [index[k] for k in cfg['boxes']]} if 'boxes' in cfg else {}), 'ranges': [r1(r) for r in ranges], 'woods': [],
        **({'ponds': [r1(p) for p in ponds], 'pondY': levels} if ponds else {}), **({'marsh': marsh} if marsh else {}), 'paths': [r1(l.simplify(0.3).coords) for l in paths], 'roads': roads,
        'treeKinds': kinds, 'trees': trees, 'belt': {'x': corner[0], 'z': corner[1], 't': pack_belt(belt, corner)}, **({'treeKind': kinds[0]} if kinds[0] != 'cypress' else {}),
    }
    out = os.path.join('js', 'courses', cid); by = 'build-surveyed-course.py'
    notes = f"""// The course boundary (OpenStreetMap {cfg['way']}) and the golf features inside it (greens,
// fairways, tee boxes, bunkers, water, cart paths and roads), in yards east (x) and north (z) of the
// middle of the course. Map data © OpenStreetMap contributors, available under the Open Database
// License: https://www.openstreetmap.org/copyright (by way of the Overture Maps Foundation).
// The trees, every one of them real, and the water's levels: the USGS 3D Elevation Program's laser survey of
// 2023 (public domain). `trees` ([x, z, height, spread, tint, kind in treeKinds]) are on the course;
// `belt` has those just past the fence, only for looks (six characters each: x and z, two each, in yds
// from its corner; height; then spread and kind).{SEA if sea else ''}
// Worked out, not mapped: each hole's line of play, and where each set of tees stands (`box` null: no
// box fits the card's yardage, so it stands on the line).
"""
    js = wrap(cid, cfg['name'], 'map', json.dumps(data, separators=(',', ':'), ensure_ascii=False), notes, by); open(out + '.js', 'w').write(js)

    # the heights: the survey's ground, smoothed a little, out over the beach to the sea (where the survey
    # sees wave tops, not ground)
    west = min([bb[0]] + [x for x, z in beach or []]); smooth = look(nd.gaussian_filter(raw, 3))
    ex, ez = math.floor(west - 30), math.floor(bb[1] - 30); nx, nz = int(math.ceil((bb[2] + 30 - ex) / STEP)) + 1, int(math.ceil((bb[3] + 30 - ez) / STEP)) + 1
    X, Y = np.meshgrid(ex + np.arange(nx) * STEP, ez + np.arange(nz) * STEP); G = smooth(np.stack([X, Y], -1))
    if sea:
        deep = prep(Polygon(sea).difference(Polygon(beach).buffer(0.1))); G = np.where([[deep.contains(Point(x, z)) for x, z in zip(a, b)] for a, b in zip(X, Y)], np.minimum(G, cfg['sea'] - 3), G)
    if cfg.get('dry'): G = np.where((G < cfg['sea'] + 1) & ~np.array([[fence.contains(Point(x, z)) for x, z in zip(a, b)] for a, b in zip(X, Y)]), cfg['sea'] + 1, G)
    elev = {'source': "USGS 3D Elevation Program (3DEP), its 2023 laser survey", 'unit': 'ft above sea level (NAVD88)', 'x0': ex, 'z0': ez, 'step': STEP, 'nx': nx, 'nz': nz, 'q': cfg['unit'], 'base': cfg['base'], 'lake': cfg['sea'],
            'rows': pack_heights([[float(v) for v in row] for row in G], cfg['base'], cfg['unit'])}
    big = f"{31 * cfg['unit']:.1f}"; ejs = wrap(cid, cfg['name'], 'elev', json.dumps(elev, separators=(',', ':')), HEIGHTS_NOTE % ('from the USGS\n// 3D Elevation Program (3DEP, public domain), its laser survey of 2023', 'lake: how high\n// the sea or the lake seen from the course stands.', big, big, cfg['unit']), by)
    open(out + '-elev.js', 'w').write(ejs)
    print('\n'.join(report)); print(f"{cid}: {len(js)} and {len(ejs)} bytes; {nx} x {nz} heights, {G.min():.0f} to {G.max():.0f} ft; {len(boundary)} boundary points, joins {joins}; {len(roads)} roads, {len(paths)} paths")

if __name__ == '__main__': main()
