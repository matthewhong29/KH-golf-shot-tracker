#!/usr/bin/env python3
"""Works out the real land seen round a course for the Game tab's 3D holes, the hills and mountains
all the way round, written to js/courses/COURSE-sky.js.

Usage:
  python3 scripts/build-skyline.py COURSE DIR [--look FILE.png] [--dry]

COURSE: a course with its map in js/courses/COURSE.js, whose origin says where it is. DIR: a folder outside the repo for the height tiles it needs, which it
fetches there with curl when they're missing: AWS Terrain Tiles, the public elevation-tiles-prod
bucket (https://elevation-tiles-prod.s3.amazonaws.com/terrarium/Z/X/Y.png), from the USGS's 3D
Elevation Program in the US (public domain). --look also draws what it worked out, to check it.
--dry: a dam holds the course's lake up (Crystal Springs), so land nearby that lies lower than it is dry:
it's stood a metre above the water, because the page draws whatever is lower as water.
Needs numpy and Pillow.

What it does: takes the ground's height every 50 yds round the course, out to 1,500 yds. Beyond that
it stands 30 m above the middle of the course (higher than the page's cameras fly, so little land is
hidden) and looks along every quarter of a degree, from there out to 80 km, allowing for the
Earth's curve and the air bending light. Along each line it finds the skyline (the highest the land
reaches) and, every tenth of a degree from the bottom up to it, the land seen there: how far off it
is and which way it slopes. The page makes real hills of that, right from any height, lit by the
hole's own sun. Buildings and trees aren't in the heights.
"""
import base64, io, json, math, os, re, subprocess, sys
import numpy as np
from PIL import Image

START, END, PERCH = 1100.0, 80000.0, 30.0   # metres: from and to, and how high above the ground it's seen from
WIDE, WIDE_STEP, WIDE_Z = 1500, 50, 13  # yards: the near land's square, half its width and how far apart its heights are
LAP = 230                               # yards: how far inside its edge the hills beyond start (the page sinks the last 220 yds of it under them)
NEAR_Z, FAR_Z, NEAR_TO = 12, 10, 14000  # zoom 12 (about 30 m a pixel) out to 14 km, zoom 10 beyond
N, UNIT = 1440, 0.01                    # directions; degrees for each step of a skyline angle
STEP = 0.1                              # degrees a row of the picture of the land
R_EFF = 6371000 * 7 / 6                 # the Earth's radius, with light bending in the air
URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/%d/%d/%d.png'
B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

def main():
    args = sys.argv[1:]
    look = args[args.index('--look') + 1] if '--look' in args else None
    if look: del args[args.index('--look'):args.index('--look') + 2]
    dry = '--dry' in args
    if dry: args.remove('--dry')
    if len(args) != 2: raise SystemExit(__doc__)
    cid, folder = args
    src = open(os.path.join('js', 'courses', cid + '.js')).read()
    m = re.search(r'"origin":\{"lat":([-\d.]+),"lon":([-\d.]+)\}', src)
    if not m: raise SystemExit(f'js/courses/{cid}.js has no origin')
    lat0, lon0 = float(m.group(1)), float(m.group(2))
    os.makedirs(folder, exist_ok=True)
    tiles = {}
    def tile(z, x, y):
        k = (z, x, y)
        if k not in tiles:
            f = os.path.join(folder, '%d-%d-%d.png' % k)
            if not os.path.exists(f):
                subprocess.run(['curl', '-sSf', '-m', '60', '-o', f + '.part', URL % k], check=True)
                os.rename(f + '.part', f)
            a = np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
            tiles[k] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768   # terrarium: metres
        return tiles[k]
    KY = 111320.0; KX = KY * math.cos(math.radians(lat0))
    def heights(e, n, z):
        """The ground's height e metres east and n metres north of the course, at zoom z."""
        size = 2 ** z * 256
        px = (lon0 + e / KX + 180) / 360 * size - 0.5
        py = (1 - np.arcsinh(np.tan(np.radians(lat0 + n / KY))) / math.pi) / 2 * size - 0.5
        i, j = np.floor(px).astype(int), np.floor(py).astype(int); u, v = px - i, py - j
        def h(a, b):
            out = np.empty(a.shape); tx, ty = a // 256, b // 256
            for x, y in set(zip(tx.ravel().tolist(), ty.ravel().tolist())):
                w = (tx == x) & (ty == y); out[w] = tile(z, x, y)[b[w] % 256, a[w] % 256]
            return out
        return np.maximum(0, h(i, j) * (1 - u) * (1 - v) + h(i + 1, j) * u * (1 - v) + h(i, j + 1) * (1 - u) * v + h(i + 1, j + 1) * u * v)
    az = 2 * np.pi * np.arange(N) / N; sx, sy = np.sin(az), np.cos(az)   # clockwise from north
    eye = float(heights(np.zeros(1), np.zeros(1), NEAR_Z)[0]) + PERCH
    # the near land, row by row from the south-west corner, in tenths of a metre above the lowest
    side = np.arange(-WIDE, WIDE + 1, WIDE_STEP) * 0.9144; we, wn = np.meshgrid(side, side)
    wide = heights(we, wn, WIDE_Z)
    if dry:
        lake = float(re.search(r'"lake":([-\d.]+)', open(os.path.join('js', 'courses', cid + '-elev.js')).read()).group(1)) * 0.3048
        low = wide < lake - 1.5; print(f'{low.sum()} spots under the lake raised to {lake + 1:.1f} m; {(abs(wide - lake) <= 1.5).sum()} spots of the lake itself, {np.median(wide[abs(wide - lake) <= 1.5]):.1f} m')
        wide = np.where(low, lake + 1, np.where(abs(wide - lake) <= 1.5, np.minimum(wide, lake), wide))
    wlo = float(np.floor(wide.min()))
    ds = [START]
    while ds[-1] < END: ds.append(ds[-1] + max(20 if ds[-1] < NEAR_TO else 60, ds[-1] * 0.003))
    ds = np.array(ds)
    def ring(d):   # the heights all the way round at one distance, less any single false spike (a bad spot in the tiles, on the lake say)
        h = heights(d * sx, d * sy, NEAR_Z if d < NEAR_TO else FAR_Z)
        usual = np.median(np.stack([np.roll(h, k) for k in range(-3, 4)]), axis=0)
        return np.where(h - usual > max(45, d * 0.015), usual, h)
    el = np.stack([np.degrees(np.arctan2(ring(d) - eye - d * d / (2 * R_EFF), d)) for d in ds])   # steps out, directions
    # the near land has a grid of its own out to its square's edge, so each line starts there: starting
    # nearer would draw a hill inside the square twice, the second time as a wall
    start = np.maximum(START, (WIDE - LAP) * 0.9144 / np.maximum(abs(sx), abs(sy))); out = ds[:, None] >= start
    first = el[out.argmax(axis=0), np.arange(N)]
    high = np.maximum.accumulate(np.where(out, el, -90), axis=0); top = high[-1]
    LOW = math.floor(first.min() / STEP) * STEP - STEP
    rows = int(math.ceil((top.max() - LOW) / STEP)) + 2
    dist = np.empty((rows, N))
    for r in range(rows):   # the first spot along each line that stands as high as this row (or the skyline's own, above it)
        want = np.minimum(LOW + r * STEP, top - 0.004)
        k = (high >= want).argmax(axis=0); k0 = np.maximum(k - 1, 0); c = np.arange(N)
        a, b = high[k0, c], high[k, c]
        dist[r] = ds[k0] + (ds[k] - ds[k0]) * np.where(b > a, np.clip((want - a) / np.maximum(b - a, 1e-9), 0, 1), 1)
    # which way the land slopes there, measured over a longer stretch the farther off it is
    e, n = dist * sx, dist * sy; near = dist < NEAR_TO
    gap = np.clip(dist * 0.006, 40, 260)
    def slope(ue, un):
        out = np.empty(dist.shape)
        for z, w in ((NEAR_Z, near), (FAR_Z, ~near)):
            if w.any(): out[w] = (heights((e + ue * gap)[w], (n + un * gap)[w], z) - heights((e - ue * gap)[w], (n - un * gap)[w], z)) / (2 * gap[w])
        return out
    ge, gn = slope(1, 0), slope(0, 1); l = np.sqrt(1 + ge * ge + gn * gn)
    far = np.log(dist / START) / math.log(END / START)
    # three grey pictures one above the other, highest row first: how far it faces east, how far north, how far off
    def jpeg(planes, quality):
        img = Image.fromarray(np.round(np.concatenate([np.clip(p, 0, 255)[::-1] for p in planes])).astype(np.uint8)); buf = io.BytesIO()
        img.save(buf, 'JPEG', quality=quality, optimize=True)
        return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    def two(v): return B64[v >> 6] + B64[v & 63]
    data = {'source': 'USGS 3D Elevation Program (3DEP), via AWS Terrain Tiles (zoom 10, 12 and 13)', 'n': N, 'unit': UNIT, 'low': round(LOW, 1), 'step': STEP, 'rows': rows, 'near': START, 'far': END,
            'eye': round(eye, 1), 'top': ''.join(two(int(round((max(LOW, min(40, a)) - LOW) / UNIT))) for a in top),
            'slopes': jpeg((128 - 127 * ge / l, 128 - 127 * gn / l), 70), 'off': jpeg((255 * far,), 88),
            'wide': {'half': WIDE, 'step': WIDE_STEP, 'n': len(side), 'low': wlo, 'h': ''.join(two(min(4095, int(round((a - wlo) * 10)))) for a in wide.ravel())}}
    js = f"""// GolfCourseData['{cid}'].sky: the real land seen round the course, for the Game tab's 3D holes,
// loaded when a round on it starts (js/courses.js). Built by scripts/build-skyline.py: don't edit it by hand.
//
// Worked out from the USGS 3D Elevation Program's heights (3DEP, public domain) by way of the AWS
// Terrain Tiles, seen from `eye` metres above the sea over the middle of the course, in `n` directions
// clockwise from north. `top`: how high the skyline stands in each, two characters each, ((degrees -
// low) / unit) in base 64 (A-Z a-z 0-9 + /). The land below it, in grey pictures `n` wide with `rows` rows
// (the highest first, `step` degrees apart, up from `low`): `slopes`, how far the ground there faces east
// and, below that, north (128 + 127 of its slope's direction), and `off`, how far off it is (255 ln(m / near)
// / ln(far / near)). `wide`: the ground's height round the course, every `step` yds in a square `half` yds
// each way, row by row from the south-west corner, two characters each, in tenths of a metre above `low`.
(function (root, id, part, data) {{
  if (typeof module === 'object' && module.exports) module.exports = data;
  else {{ var all = root.GolfCourseData = root.GolfCourseData || {{}}; (all[id] = all[id] || {{}})[part] = data; }}
}})(typeof self !== 'undefined' ? self : this, '{cid}', 'sky', {json.dumps(data, separators=(',', ':'))});
"""
    path = os.path.join('js', 'courses', cid + '-sky.js')
    open(path, 'w').write(js)
    print(path, len(js), 'bytes;', rows, 'rows from', round(LOW, 1), 'degrees; seen from', round(eye), 'm;', len(tiles), 'tiles; the near land', round(wide.min()), 'to', round(wide.max()), 'm')
    for a in range(0, 360, 30): print(f'  {a:3d} deg from north: {top[a * N // 360]:5.1f} deg high, {dist[-1][a * N // 360] / 1000:5.1f} km off')
    if look:   # lit from the south-west, 36 degrees up, with haze
        L = np.array([math.sin(4.1) * 0.81, 0.588, math.cos(4.1) * 0.81]); s = np.clip((-ge * L[0] + L[1] - gn * L[2]) / l, 0, 1)
        hz = 1 - np.exp(-dist / 60000); v = (40 + 170 * s) * (1 - hz) + 200 * hz
        v = np.where(LOW + STEP * np.arange(rows)[:, None] > top, 235, v)[::-1]
        Image.fromarray(v.astype(np.uint8)).resize((N * 2, rows * 5), Image.BILINEAR).save(look)

main()
