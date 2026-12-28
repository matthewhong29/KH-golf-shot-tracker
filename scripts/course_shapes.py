"""What scripts/build-course-map.py and scripts/build-surveyed-course.py share: shapes and lines on
the ground, in yards ([x, z]: east and north), and how a course's files are written."""
import math
import numpy as np

def dist(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])
def plen(pts): return sum(dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
def centroid(poly):
    a = cx = cy = 0
    for i in range(len(poly)):
        x0, y0 = poly[i]; x1, y1 = poly[(i + 1) % len(poly)]
        c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    a /= 2
    return (cx / (6 * a), cy / (6 * a))
def inpoly(p, poly):
    x, y = p; inside = False; j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: inside = not inside
        j = i
    return inside
def segd(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dy * dy
    u = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) if L2 else 0
    return dist(p, (a[0] + dx * u, a[1] + dy * u))
def polyd(p, poly):  # 0 inside, else distance to the edge
    if inpoly(p, poly): return 0
    return min(segd(p, poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly)))
def lined(p, pts): return min(segd(p, pts[i], pts[i + 1]) for i in range(len(pts) - 1))
def bbox(poly): return (min(p[0] for p in poly), min(p[1] for p in poly), max(p[0] for p in poly), max(p[1] for p in poly))
def crossings(poly):
    """How many times an outline crosses itself."""
    def o(p, q, r): return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    n, c = len(poly), 0
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1: continue
            p, q = poly[j], poly[(j + 1) % n]
            if o(a, b, p) * o(a, b, q) < 0 and o(p, q, a) * o(p, q, b) < 0: c += 1
    return c
def angle_at(a, b, c):  # the corner at b, in degrees, and how long its two sides are
    v1, v2 = (a[0] - b[0], a[1] - b[1]), (c[0] - b[0], c[1] - b[1])
    n1, n2 = math.hypot(*v1), math.hypot(*v2)
    if not n1 or not n2: return 0, n1, n2
    return math.degrees(math.acos(max(-1, min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2))))), n1, n2
def notched(p, i, deep):  # does the outline turn in on itself at point i by more than `deep` degrees?
    a, b, c = p[i - 1], p[i], p[(i + 1) % len(p)]
    area = sum(p[k][0] * p[(k + 1) % len(p)][1] - p[(k + 1) % len(p)][0] * p[k][1] for k in range(len(p)))
    turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    return turn * area < 0 and 360 - angle_at(a, b, c)[0] > deep
def despike(poly, any_len=False, sharp=35, short=8, deep=None):
    """An outline without its spikes, and how many it had: a point where the outline doubles back
    on itself, sharper than 35°, with a side under 8 yds long beside it (a slip of the mapper's
    mouse, or a node shared with the next feature). Drawn, each is a sliver of fairway poking out
    into the rough. On a green (any_len) any point that sharp goes, however long its sides, and
    first (deep) any point where the edge turns in on itself by more than that many degrees:
    Harding Park's 6th green ran in to a node of its fairway and back out, cutting a deep notch
    into it, where the rest of its greens bend in by 220° at most."""
    p, gone = list(poly), 0
    while deep and len(p) > 4:
        worst = max(range(len(p)), key=lambda i: (notched(p, i, deep), -angle_at(p[i - 1], p[i], p[(i + 1) % len(p)])[0]))
        if not notched(p, worst, deep): break
        del p[worst]; gone += 1
    while len(p) > 4:
        worst = None
        for i in range(len(p)):
            ang, n1, n2 = angle_at(p[i - 1], p[i], p[(i + 1) % len(p)])
            if ang < sharp and (any_len or min(n1, n2) < short) and (worst is None or ang < worst[0]): worst = (ang, i)
        if worst is None: break
        del p[worst[1]]; gone += 1
    return p, gone

def line_at(pts, s):
    """The point s yds along the line, and the heading there (taken over 16 yds)."""
    def pt(s):
        s = max(0, min(plen(pts), s)); acc = 0
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]; L = dist(a, b)
            if acc + L >= s or i == len(pts) - 2:
                u = (s - acc) / L if L else 0
                return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
            acc += L
    p0, p1 = pt(s - 8), pt(s + 8)
    return pt(s), math.atan2(p1[0] - p0[0], p1[1] - p0[1])
def on_line(p, pts):
    """(s, lat): how far along the line p is, and how far right (+) or left of it."""
    best = None; acc = 0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]; L = dist(a, b)
        dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        t = max(0, min(L, (p[0] - a[0]) * dx + (p[1] - a[1]) * dz))
        q = (a[0] + dx * t, a[1] + dz * t); dd = dist(p, q)
        lat = (p[0] - a[0]) * dz - (p[1] - a[1]) * dx
        if best is None or dd < best[0]: best = (dd, acc + t, lat)
        acc += L
    return best[1], best[2]
def smooth_line(pts, sigma=20, step=2):
    """The line with its corners rounded: a point every `step` yds, each the Gaussian-weighted
    mean of the points round it (sigma yds), over a window that shrinks towards the ends so
    they stay put. A dogleg's turn becomes a curve about 2.5 sigma long."""
    L = plen(pts); n = max(2, int(round(L / step)))
    P = np.array([line_at(pts, L * k / n)[0] for k in range(n + 1)])
    k = int(3 * sigma / (L / n)); w = np.exp(-0.5 * (np.arange(-k, k + 1) * (L / n) / sigma) ** 2)
    out = []
    for i in range(len(P)):
        m = min(i, len(P) - 1 - i, k)
        ww = w[k - m:k + m + 1]
        out.append(tuple((P[i - m:i + m + 1] * ww[:, None]).sum(0) / ww.sum()))
    return out
def simplify(pts, tol, closed=False):
    """Douglas-Peucker: drops the points that lie within tol yds of the line through their neighbours."""
    if closed:
        k = max(range(len(pts)), key=lambda i: dist(pts[i], pts[0]))
        a, b = simplify(pts[:k + 1], tol), simplify(pts[k:] + [pts[0]], tol)
        return a[:-1] + b[:-1]
    if len(pts) < 3: return list(pts)
    d, i = max((segd(pts[i], pts[0], pts[-1]), i) for i in range(1, len(pts) - 1))
    if d <= tol: return [pts[0], pts[-1]]
    return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)

def spine_pts(cl, a, b, step=6):
    L = plen(cl); k = max(2, int(math.ceil((b - a) / step))); out = []
    for j in range(k + 1):
        s = a + (b - a) * j / k
        if 0 <= s <= L: out.append(line_at(cl, s)[0]); continue
        (x, z), hd = line_at(cl, 0 if s < 0 else L); d = s if s < 0 else s - L
        out.append((x + math.sin(hd) * d, z + math.cos(hd) * d))
    return out
def fairway_spines(fairways, lines, own={}):
    """Each fairway's spine, the line its mowing stripes run square to, and what it came from: `own` has
    the ones built down a line of their own ({fairway: (line, from, to)}); one that a line of play (lines:
    [(name, points)]) runs down follows that, its corners rounded, so a dogleg's stripes turn with
    it; any other runs along the long axis of its shape."""
    smoothed, spines, spine_by = {}, [], []
    for i, f in enumerate(fairways):
        if i in own:
            cl, a, b = own[i]; spines.append(spine_pts(cl, a, b)); spine_by.append('own'); continue
        fb = bbox(f); best = None
        for key, ln in lines:
            lb = bbox(ln)
            if lb[0] > fb[2] or lb[2] < fb[0] or lb[1] > fb[3] or lb[3] < fb[1]: continue
            inside = 2 * sum(1 for k in range(0, int(plen(ln)), 2) if inpoly(line_at(ln, k)[0], f))
            if inside >= 15 and (best is None or inside > best[0]): best = (inside, key, ln)
        if best:
            cl = smoothed.setdefault(best[1], smooth_line(best[2])); L = plen(cl)
            (x0, z0), h0 = line_at(cl, 0); (x1, z1), h1 = line_at(cl, L); lo, hi = 1e9, -1e9
            for v in f:
                s, _ = on_line(v, cl)
                if s <= 0: s = (v[0] - x0) * math.sin(h0) + (v[1] - z0) * math.cos(h0)
                elif s >= L: s = L + (v[0] - x1) * math.sin(h1) + (v[1] - z1) * math.cos(h1)
                lo, hi = min(lo, s), max(hi, s)
            spines.append(spine_pts(cl, lo - 10, hi + 10)); spine_by.append(best[1])
        else:
            P = np.array(f); m = P.mean(axis=0); v = np.linalg.svd(P - m)[2][0]; pr = (P - m) @ v
            spines.append([tuple(m + v * (pr.min() - 10)), tuple(m + v * (pr.max() + 10))]); spine_by.append('axis')
    return spines, spine_by

# ----- The files -----
def r1(poly): return [[round(x, 1), round(z, 1)] for x, z in poly]
def wrap(cid, name, part, body, notes, by):
    """A course's file as the page loads it: `part` (map, elev) of the course `cid`, written by scripts/`by`."""
    return (f"// GolfCourseData['{cid}'].{part}: {name} for the Game tab, loaded when a round on it\n"
            "// starts (js/courses.js). No dependencies; the node tests load it too. Built by\n"
            f"// scripts/{by}: don't edit it by hand.\n//\n" + notes +
            "(function (root, id, part, data) {\n"
            "  if (typeof module === 'object' && module.exports) module.exports = data;\n"
            "  else { var all = root.GolfCourseData = root.GolfCourseData || {}; (all[id] = all[id] || {})[part] = data; }\n"
            f"}})(typeof self !== 'undefined' ? self : this, '{cid}', '{part}', " + body + ");\n")
B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
def two(v): return B64[v >> 6] + B64[v & 63]
def pack_heights(ground, base, unit):
    """Heights in feet, row by row, as COURSE-elev.js packs them (HEIGHTS_NOTE says how)."""
    rows = []
    for line in ground:
        out = []; prev = None
        for ft in line:
            q = int(round((ft - base) / unit))
            assert 0 <= q <= 4095, f'{round(ft)} ft is outside what the file can hold ({base} to {base + 4095 * unit:g} ft): change elev_base'
            if prev is None: out.append(two(q))
            else:
                dq = q - prev
                out.append(B64[dq + 31] if -31 <= dq <= 31 else B64[63] + two(q))
            prev = q
        rows.append(''.join(out))
    return rows
# (where they're from, what's said about water, and the biggest change in one character, twice, and a step's size)
HEIGHTS_NOTE = """// The ground's height every 6 yds over the course, in feet above sea level, %s. In the course map's yards (x east, z north of its middle): heights start at
// (x0, z0) and run east along each row, rows going north. %s
//
// Each row is a string: its first height in two characters, then each next one as the
// change from the one before (one character, -%s to +%s ft in %s ft steps), or, for a
// bigger change, '/' and the height in two characters. A height in two characters is
// (feet - base) / q in base 64 (A-Z a-z 0-9 + /).
"""
