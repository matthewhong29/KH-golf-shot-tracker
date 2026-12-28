#!/usr/bin/env python3
"""Fetches what scripts/build-course-map.py needs to build a US course for the Game tab from
scratch: the shapes OpenStreetMap has for it, and every tree and the bare ground from the USGS's
laser survey of the country.

Usage:
  python3 scripts/fetch-course.py ID LAT,LON SURVEY DIR [--release 2026-12-16.0] [--cut-roads]

ID: the course's own shape in OpenStreetMap: w309007558 is way 309007558, r2142043 a relation.
LAT,LON: about the middle of the course. SURVEY: the name of a USGS survey that covers it, in the
public usgs-lidar-public bucket (the map at https://usgs.entwine.io names them;
CA_CaliforniaGaps_3_B23 has the Peninsula, CA_SanFrancisco_1_B23 San Francisco, both flown in 2023).
DIR: a folder outside the repo, for the files below. --cut-roads: leave the public roads that run
through the course out of its boundary.

OpenStreetMap's own servers can't be reached from everywhere, so its shapes come from the Overture
Maps Foundation's monthly copy (overturemaps.org), in the overturemaps-us-west-2 bucket; only what
Overture took from OpenStreetMap is used (© OpenStreetMap contributors, ODbL), each shape with its
OpenStreetMap id. Overture keeps only its last few releases, so name a recent one with --release.

Writes to DIR:
  features.geojson  the greens, fairways, tee boxes, bunkers, practice ground, ponds, creeks, marsh,
                    beach, cart paths and roads, each with properties.k (what it is) and id
  boundary.json     {"rings": [...]}: the course's boundary, in as many parts as it has
  ground.npz        the bare ground every yard, in feet above sea level (NAVD88)
  trees.json        every tree 3 yds tall or more, out to PAD yds past the course: [lon, lat, height, spread], in yds
  survey.npz        what was read from the survey, so a second run needn't fetch it again

Needs numpy, scipy, scikit-image, shapely, pyarrow, fsspec, aiohttp, Pillow and laspy[lazrs]. Reads
a few hundred MB, and takes a few minutes. All of it is data from outside: keep DIR out of the repo.
"""
import argparse, io, json, math, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np

OVERTURE = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
SURVEYS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
PAD = 160      # yds past the course's box that the survey is read to
TALL = 3.0     # yds: anything lower is a bush, a bench or a cart
R0 = 6378137.0
# Roads: how wide each kind is (yds, half its width), and which ones --cut-roads cuts out.
ROADS = {'motorway': 8, 'trunk': 8, 'primary': 7, 'secondary': 6, 'tertiary': 5, 'residential': 4.5, 'unclassified': 3, 'motorway_link': 4}
CUT = ('motorway', 'trunk', 'primary', 'secondary', 'tertiary')
PATHS = ('path', 'service', 'track', 'cycleway')

ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('id'); ap.add_argument('middle'); ap.add_argument('survey'); ap.add_argument('dir')
ap.add_argument('--release', default='2026-12-16.0')
ap.add_argument('--cut-roads', action='store_true')
args = ap.parse_args()

def fetch(url, tries=4):
    for k in range(tries):
        try: return urllib.request.urlopen(url, timeout=60).read()
        except Exception:
            if k == tries - 1: raise
            time.sleep(1 + 2 * k)

# ----- OpenStreetMap's shapes, from Overture's copy -----
def overture(theme, kind, box, cols):
    """Overture's records of one kind whose box meets `box` (west, south, east, north)."""
    import fsspec, pyarrow.parquet as pq, shapely
    pre, files, more = f'release/{args.release}/theme={theme}/type={kind}/', [], ''
    while True:
        x = fetch(OVERTURE + '?list-type=2&prefix=' + pre + more).decode()
        files += re.findall(r'<Key>([^<]+)</Key>', x); m = re.search(r'<NextContinuationToken>([^<]+)<', x)
        if not m: break
        more = '&continuation-token=' + urllib.parse.quote(m.group(1), safe='')
    if not files: raise SystemExit(f'nothing at {pre}: is there a newer release?')
    def look(k):
        out = []
        with fsspec.filesystem('https').open(OVERTURE + k, block_size=2 ** 20) as f:
            P = pq.ParquetFile(f)
            for g in range(P.metadata.num_row_groups):
                rg = P.metadata.row_group(g); s = {}
                for c in range(rg.num_columns):
                    col = rg.column(c)
                    if col.path_in_schema.startswith('bbox.') and col.statistics: s[col.path_in_schema[5:]] = (col.statistics.min, col.statistics.max)
                if s['xmin'][0] > box[2] or s['xmax'][1] < box[0] or s['ymin'][0] > box[3] or s['ymax'][1] < box[1]: continue
                for r in P.read_row_group(g, columns=[c for c in cols + ['geometry', 'bbox', 'sources'] if c in P.schema_arrow.names]).to_pylist():
                    b = r['bbox']
                    if b['xmin'] > box[2] or b['xmax'] < box[0] or b['ymin'] > box[3] or b['ymax'] < box[1]: continue
                    r['g'] = shapely.from_wkb(r.pop('geometry')); r['tags'] = dict(r.get('source_tags') or [])
                    r['id'] = ((r.get('sources') or [{}])[0].get('record_id') or '').split('@')[0]
                    out.append(r)
        return out
    with ThreadPoolExecutor(8) as ex: return [r for part in ex.map(look, files) for r in part]
def polys(g): return [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
def lines(g): return [g] if g.geom_type == 'LineString' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'LineString']

# ----- the survey -----
def survey(name, box, yards):
    """The survey as grids a yard across: the highest thing in each cell, the ground's mean height, how many
    points, and how many of them were one of several a pulse sent back (leaves let some of it through)."""
    import laspy
    root = SURVEYS + name + '/'
    E = json.loads(fetch(root + 'ept.json')); b = E['bounds']; side = b[3] - b[0]
    mx = lambda lon: math.radians(lon) * R0
    my = lambda lat: R0 * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    m = (mx(box[0]), my(box[1]), mx(box[2]), my(box[3])); depth = 0
    while side / 128 / 2 ** depth > 0.8 / math.cos(math.radians(yards['lat0'])): depth += 1
    def hits(k):
        s = side / 2 ** k[0]
        return b[0] + k[1] * s <= m[2] and b[0] + (k[1] + 1) * s >= m[0] and b[1] + k[2] * s <= m[3] and b[1] + (k[2] + 1) * s >= m[1]
    nodes, todo = [], [(0, 0, 0, 0)]
    while todo:
        k = todo.pop()
        for s, n in json.loads(fetch(root + 'ept-hierarchy/%d-%d-%d-%d.json' % k)).items():
            q = tuple(int(v) for v in s.split('-'))
            if q[0] > depth or not hits(q): continue
            if n == -1 and q != k: todo.append(q)
            elif n > 0: nodes.append(q)
    gx, gy = math.floor((box[0] - yards['lon0']) * yards['KX']), math.floor((box[1] - yards['lat0']) * yards['KY'])
    nx, ny = int((box[2] - yards['lon0']) * yards['KX'] - gx) + 1, int((box[3] - yards['lat0']) * yards['KY'] - gy) + 1
    top = np.full((ny, nx), -1e9); gs = np.zeros((ny, nx)); gn = np.zeros((ny, nx), int); multi = np.zeros((ny, nx), int); cnt = np.zeros((ny, nx), int)
    print(name + ':', len(nodes), 'pieces to read', flush=True)
    with ThreadPoolExecutor(8) as ex:
        for l in ex.map(lambda k: laspy.read(io.BytesIO(fetch(root + 'ept-data/%d-%d-%d-%d.laz' % k))), nodes):
            X, Y, Z, C, N = (np.asarray(v) for v in (l.x, l.y, l.z, l.classification, l.number_of_returns))
            ix = np.floor((np.degrees(X / R0) - yards['lon0']) * yards['KX'] - gx).astype(int)
            iy = np.floor((np.degrees(2 * np.arctan(np.exp(Y / R0)) - math.pi / 2) - yards['lat0']) * yards['KY'] - gy).astype(int)
            ok = (ix >= 0) & (iy >= 0) & (ix < nx) & (iy < ny) & (C != 7) & (C != 18)      # (7 and 18: noise)
            ix, iy, Z, C, N = ix[ok], iy[ok], Z[ok], C[ok], N[ok]
            np.maximum.at(top, (iy, ix), Z); np.add.at(cnt, (iy, ix), 1); g = C == 2       # (2: the ground)
            np.add.at(gs, (iy[g], ix[g]), Z[g]); np.add.at(gn, (iy[g], ix[g]), 1)
            np.add.at(multi, (iy[N > 1], ix[N > 1]), 1)
    return dict(top=top.astype('f4'), ground=np.where(gn > 0, gs / np.maximum(gn, 1), np.nan).astype('f4'), multi=multi.astype('i4'), cnt=cnt.astype('i4'), x0=gx, y0=gy, **yards)

def trees(S, g, built):
    """Every tree in the survey: [(x, y, height, spread)] in yds, from how far each spot's top stands over the
    ground. A crown is what's at least half as tall as its own top, so there are three goes at it: shorter trees
    beside a tall one are left for the next instead of being taken for its skirts."""
    from scipy import ndimage as nd
    from scipy.spatial import cKDTree
    from skimage.feature import peak_local_max
    from skimage.morphology import disk
    from skimage.segmentation import watershed
    h = np.clip(np.where(S['cnt'] > 0, S['top'], g) - g, 0, 70) / 0.9144
    leafy = nd.uniform_filter(S['multi'].astype(float), 5) / np.maximum(nd.uniform_filter(S['cnt'].astype(float), 5), 1e-6)
    m = nd.binary_closing(nd.binary_opening((h > TALL) & ~built, disk(1)), disk(1))      # (wires and posts go)
    out, left = [], m.copy()
    for go in range(3):
        s = nd.gaussian_filter(np.where(left, h, 0), 1.3)
        pk = peak_local_max(s, min_distance=2, threshold_abs=TALL * 0.7, labels=nd.label(left)[0], exclude_border=False)
        if not len(pk): break
        P = pk[np.argsort([-s[a, b] for a, b in pk])]
        H = np.array([h[max(0, a - 1):a + 2, max(0, b - 1):b + 2].max() for a, b in P]); alive = np.ones(len(P), bool); T = cKDTree(P)
        for i in range(len(P)):            # one top to a crown: the taller the tree, the farther apart they stand
            if alive[i]:
                for j in T.query_ball_point(P[i], 2.4 + 0.115 * H[i]):
                    if j > i: alive[j] = False
        P = P[alive]; n = len(P); mk = np.zeros(h.shape, int)
        for i, (a, b) in enumerate(P): mk[a, b] = i + 1
        lab = watershed(-s, mk, mask=left); tops = np.concatenate([[0], nd.maximum(h, lab, range(1, n + 1))])
        lab = np.where((lab > 0) & (h >= 0.5 * tops[lab]), lab, 0)
        yy, xx = np.indices(h.shape); py, px = np.concatenate([[0], P[:, 0]]), np.concatenate([[0], P[:, 1]])
        lab = np.where((yy - py[lab]) ** 2 + (xx - px[lab]) ** 2 <= (3.2 + 0.34 * tops[lab]) ** 2, lab, 0)   # (no wider than a tree that tall grows)
        area = nd.sum(lab > 0, lab, range(1, n + 1)); mid = nd.center_of_mass(lab > 0, lab, range(1, n + 1)); lf = nd.mean(leafy, lab, range(1, n + 1))
        for i in range(n):
            r = (area[i] / math.pi) ** 0.5
            if area[i] < (6 if go == 0 else 9) or (lf[i] < 0.12 and r > 2.5): continue      # too small, or solid: a roof, a tank
            a, b = 0.6 * mid[i][0] + 0.4 * P[i][0], 0.6 * mid[i][1] + 0.4 * P[i][1]
            out.append((b + S['x0'] + 0.5, a + S['y0'] + 0.5, float(tops[i + 1]), float(r)))
        left = nd.binary_opening(left & ~nd.binary_dilation(lab > 0, iterations=1), disk(1))
    return out

def main():
    from PIL import Image, ImageDraw
    from scipy import ndimage as nd
    from shapely.geometry import LineString, Polygon, box as rect, mapping
    from shapely.ops import unary_union
    lat, lon = (float(v) for v in args.middle.split(','))
    os.makedirs(args.dir, exist_ok=True)
    wide = (lon - 0.02, lat - 0.016, lon + 0.02, lat + 0.016)
    use = overture('base', 'land_use', wide, ['class', 'subtype', 'source_tags'])
    course = [r for r in use if r['id'] == args.id and polys(r['g'])]
    if not course: raise SystemExit(f'{args.id} isn’t among the shapes there: ' + ', '.join(sorted({r["id"] for r in use if r['class'] == 'golf_course'})))
    G = course[0]['g']; w, s, e, n = G.bounds
    # yards east and north of the middle of the course's box
    yards = {'lat0': round((s + n) / 2, 6), 'lon0': round((w + e) / 2, 6)}
    yards['KX'] = 111320 * math.cos(math.radians(yards['lat0'])) / 0.9144; yards['KY'] = 110540 / 0.9144
    yd = lambda p: ((p[0] - yards['lon0']) * yards['KX'], (p[1] - yards['lat0']) * yards['KY'])
    ll = lambda p: (round(p[0] / yards['KX'] + yards['lon0'], 7), round(p[1] / yards['KY'] + yards['lat0'], 7))
    yp = lambda p: Polygon([yd(q) for q in p.exterior.coords], [[yd(q) for q in h.coords] for h in p.interiors])
    box = (w - PAD / yards['KX'], s - PAD / yards['KY'], e + PAD / yards['KX'], n + PAD / yards['KY'])
    near = rect(*box); mine = unary_union([yp(p) for p in polys(G)]); close = mine.buffer(40)
    feats = []
    def add(k, id, g, **more):
        """A shape in yds, back to degrees."""
        for p in polys(g): feats.append({'type': 'Feature', 'properties': {'k': k, 'id': id, **more}, 'geometry': {'type': 'Polygon', 'coordinates': [[ll(q) for q in r.coords] for r in [p.exterior, *p.interiors]]}})
        for l in lines(g): feats.append({'type': 'Feature', 'properties': {'k': k, 'id': id, **more}, 'geometry': {'type': 'LineString', 'coordinates': [ll(q) for q in l.coords]}})
    for r in use:
        k = {'green': 'green', 'fairway': 'fairway', 'tee': 'tee', 'bunker': 'bunker', 'driving_range': 'range'}.get(r['class']) if r['subtype'] == 'golf' else None
        for p in polys(r['g']) if k else []:
            q = yp(p)
            if q.distance(mine) < 5: add(k, r['id'], q)       # (a tee box can be drawn just over the fence)
    for r in overture('base', 'water', box, ['class', 'subtype', 'source_tags']):
        if r['subtype'] == 'ocean' or r['class'] == 'ocean': continue
        for p in polys(r['g']):
            if yp(p).intersects(mine): add('water', r['id'], yp(p))
        if r['tags'].get('tunnel'): continue                      # (a creek in a pipe)
        for l in lines(r['g']):
            q = LineString([yd(c) for c in l.coords]).intersection(close)
            if not q.is_empty: add('creek', r['id'], q)
    for r in overture('base', 'land', box, ['class', 'subtype', 'source_tags']):
        k = {'wetland': 'marsh', 'beach': 'beach', 'sand': 'beach'}.get(r['class'])
        for p in polys(r['g']) if k else []:
            q = yp(p).intersection(yp(near))
            if q.intersects(mine if k == 'marsh' else mine.buffer(PAD)): add(k, r['id'], q)
    posts = [yd(r['g'].coords[0]) for r in overture('base', 'infrastructure', box, ['class', 'subtype']) if r['subtype'] == 'power' and r['g'].geom_type == 'Point' and r['class'] in ('power_tower', 'power_pole')]
    cut = []
    for r in overture('transportation', 'segment', box, ['class', 'subtype', 'road_flags']):
        if r.get('subtype') != 'road': continue
        half = ROADS.get(r['class'])
        for l in lines(r['g']):
            q = LineString([yd(c) for c in l.coords])
            if half: add('road', r['id'], q.intersection(yp(near)), half=half)
            elif r['class'] in PATHS: add('path', r['id'], q.intersection(mine.buffer(4)))
            if r['class'] in CUT and q.intersects(mine): cut.append(q.buffer(half + 4))
    if args.cut_roads and cut:       # the strip between two carriageways goes too
        mine = mine.difference(unary_union(cut).buffer(9).buffer(-9))
        shapes = unary_union([yp(Polygon(f['geometry']['coordinates'][0])) for f in feats if f['properties']['k'] in ('green', 'tee')])
        mine = unary_union([p.simplify(0.4) for p in polys(mine) if p.intersects(shapes)])
    rings = [[ll(q) for q in p.exterior.coords] for p in sorted(polys(mine), key=lambda p: -p.area)]
    json.dump({'id': args.id, 'rings': rings}, open(os.path.join(args.dir, 'boundary.json'), 'w'))
    json.dump({'type': 'FeatureCollection', 'release': args.release, 'features': feats}, open(os.path.join(args.dir, 'features.geojson'), 'w'))
    count = {}
    for f in feats: count[f['properties']['k']] = count.get(f['properties']['k'], 0) + 1
    print(args.id, 'in', len(rings), 'part' + ('s' if len(rings) > 1 else '') + ',', round(mine.area / 4840), 'acres;', ', '.join(f'{v} {k}' for k, v in sorted(count.items())), flush=True)

    path = os.path.join(args.dir, 'survey.npz')
    if not os.path.exists(path): np.savez_compressed(path, **survey(args.survey, box, yards))
    S = dict(np.load(path)); g = S['ground'].astype(float); hole = np.isnan(g)
    assert abs(float(S['lat0']) - yards['lat0']) < 1e-9 and abs(float(S['lon0']) - yards['lon0']) < 1e-9, 'survey.npz is another course’s'
    g = g[tuple(nd.distance_transform_edt(hole, return_distances=False, return_indices=True))]      # no ground seen: the nearest that was
    im = Image.new('L', (g.shape[1], g.shape[0]), 0); d = ImageDraw.Draw(im)
    for r in overture('buildings', 'building', box, ['class']):
        for p in polys(r['g']): d.polygon([(x - S['x0'], y - S['y0']) for x, y in yp(p).buffer(1.5).exterior.coords], fill=1)
    T = trees(S, nd.gaussian_filter(g, 1.0), np.array(im) > 0)
    whole = len(T); T = [t for t in T if not any(math.hypot(t[0] - q[0], t[1] - q[1]) < (9 if t[3] > 2 else 6) for q in posts)]
    json.dump({'trees': [[*ll((x, y)), round(h, 1), round(r, 1)] for x, y, h, r in T]}, open(os.path.join(args.dir, 'trees.json'), 'w'))
    np.savez_compressed(os.path.join(args.dir, 'ground.npz'), g=(g / 0.3048).astype('f4'), x0=S['x0'], y0=S['y0'], **yards)
    print(len(T), 'trees (and', whole - len(T), 'power poles left out); the ground', round(float(g.min()) / 0.3048), 'to', round(float(g.max()) / 0.3048), 'ft')

if __name__ == '__main__': main()
