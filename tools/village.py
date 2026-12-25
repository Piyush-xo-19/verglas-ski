"""Houses of the village, all cut from the trim sheet. usage: python village.py out_file [preview_dir model lod ...]
Every model has three levels of detail. Units are metres, y is up, the front looks along +z, y = 0 is the snow in front of the door; the stone foot goes on below it for sloping ground."""
import sys, json, gzip, math, random
import numpy as np
import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
ROWS = [('log', 384), ('board', 384), ('stone', 384), ('win', 256), ('rail1', 144), ('rail2', 144), ('shingle', 128), ('beam', 64), ('misc', 160)]
Y = {}; _y = 16.
for _n, _h in ROWS: _y -= _h / 128; Y[_n] = (_y, _h / 128)
V3 = lambda *a: np.array(a, 'f8'); UP = V3(0, 1, 0); unit = lambda a: a / (np.linalg.norm(a) + 1e-12); N3 = lambda p, k, s=0.: noise.noise(Vector((p[0] * k + s, p[1] * k, p[2] * k - s)))
MISC = dict(snow=0, end=1, iron=2, red=3, cream=4, green=5, lamp=6, ice=7, brass=8, black=9, straw=10, glass=11, mortar=12)
# windows on the sheet: the whole field, the frame with its glass, both shutters (metres from the lower left corner of the row)
CELL = {k: ((c - 1, c + 1, .33, 1.75), (c - .53, c + .53, .33, 1.75), [(c - .995, c - .54, .35, 1.73), (c + .54, c + .995, .35, 1.73)]) for k, c in (('red', 1), ('redlit', 3), ('cream', 5))}
CELL['green'] = ((14.02, 15.98, .47, 1.63), (14.54, 15.46, .49, 1.61), [(14.005, 14.52, .51, 1.59), (15.48, 15.995, .51, 1.59)])
CELL.update(biglit=((6.07, 7.93, .23, 1.87), (6.07, 7.93, .23, 1.87), []), big=((8.07, 9.93, .23, 1.87), (8.07, 9.93, .23, 1.87), []), balc=((10.09, 11.95, .02, 2.), (10.09, 11.95, .02, 2.), []), door=((12.36, 13.64, .02, 1.98), (12.36, 13.64, .02, 1.98), []), lamp=((12.06, 12.30, 1.05, 1.42), (12.06, 12.30, 1.05, 1.42), []))

class B:
    """collects one model at one level of detail (0 near .. 2 far)"""
    def __init__(s, lod, seed=1): s.lod = lod; s.P, s.N, s.U, s.C, s.I = [], [], [], [], []; s.R = random.Random(seed); s.lamps = []; s.smoke = []
    # ---- basic pieces
    def verts(s, P, N, U, c): b = len(s.P); s.P += [tuple(p) for p in P]; s.N += [tuple(n) for n in N]; s.U += U; s.C += [c] * len(P); return b
    def quad(s, a, b, c, d, uv, tint=1., kind=0, sub=(1, 1)):
        """a-b is the lower edge, d-c the upper; uv = (u0, u1, strip, y0, y1)"""
        a, b, c, d = (np.asarray(q, 'f8') for q in (a, b, c, d)); n = unit(np.cross(b - a, d - a) if np.linalg.norm(b - a) > 1e-6 else np.cross(c - a, d - a)); u0, u1, st, y0, y1 = uv; sy, sh = Y[st]; nu, nv = sub if s.lod == 0 else (1, 1); P, U = [], []
        for j in range(nv + 1):
            v = j / nv
            for i in range(nu + 1): u = i / nu; P.append((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v); U.append(((u0 + (u1 - u0) * u) / 16, 1 - (sy + min(max(y0 + (y1 - y0) * v, .012), sh - .012)) / 16))
        o = s.verts(P, [n] * len(P), U, (tint, kind)); w = nu + 1
        for j in range(nv):
            for i in range(nu): k = o + j * w + i; s.I += [(k, k + 1, k + w + 1), (k, k + w + 1, k + w)]
    def cell(s, a, b, c, d, name, tint=1., kind=0, box=(.1, .9, .1, .9)): k = MISC[name] * 1.25; w = .95 if name == 'mortar' else 1.25; s.quad(a, b, c, d, (k + box[0] * w, k + box[1] * w, 'misc', box[2] * 1.25, box[3] * 1.25), tint, kind)
    def beam(s, p0, p1, w, h, up=UP, strip='beam', row=None, tint=1., ends=True, u0=None, faces='tbsn', col=None):
        """a squared timber from p0 to p1. faces: top, bottom and the two sides"""
        p0, p1 = np.asarray(p0, 'f8'), np.asarray(p1, 'f8'); f = unit(p1 - p0); L = np.linalg.norm(p1 - p0); r = unit(np.cross(f, up)); q = np.cross(r, f); u0 = s.R.random() * 14 if u0 is None else u0; row = s.R.randrange(2) if row is None else row
        k = [p0 + r * sx * w / 2 + q * sy * h / 2 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; e = [x + f * L for x in k]; ys = (row * .25, row * .25 + .25) if strip == 'beam' else (0, Y[strip][1]); uv = (u0, u0 + L, strip, *ys)
        for ch, i, j in (('b', 0, 1), ('s', 1, 2), ('t', 2, 3), ('n', 3, 0)):
            if ch not in faces: continue
            if col: s.cell(k[i], e[i], e[j], k[j], col, tint)                                       # wound so that the normal looks outwards
            else: s.quad(k[i], e[i], e[j], k[j], uv, tint)
        if ends and s.lod < 2: nm = col or 'end'; s.cell(k[1], k[0], k[3], k[2], nm, tint, box=(.2, .8, .2, .8)); s.cell(e[0], e[1], e[2], e[3], nm, tint, box=(.2, .8, .2, .8))
    def box(s, x0, x1, y0, y1, z0, z1, **k):
        d = (x1 - x0, y1 - y0, z1 - z0); m = d.index(max(d[0], d[2])) if k.pop('flat', True) else d.index(max(d)); c = V3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
        if m == 0: s.beam((x0, c[1], c[2]), (x1, c[1], c[2]), d[2], d[1], **k)
        elif m == 2: s.beam((c[0], c[1], z0), (c[0], c[1], z1), d[0], d[1], **k)
        else: s.beam((c[0], y0, c[2]), (c[0], y1, c[2]), d[0], d[2], up=V3(0, 0, 1), **k)
    def post(s, x, z, y0, y1, w, **k): s.beam((x, y0, z), (x, y1, z), w, w, up=V3(0, 0, 1), **k)
    def lump(s, c, r, seed=0., n=None, flat=.6):
        """a cushion of snow"""
        if s.lod == 2: return
        nu, nv = (10, 4) if s.lod == 0 else (6, 2); P, U = [], []; c = np.asarray(c, 'f8'); r = np.broadcast_to(np.asarray(r, 'f8'), 3)
        for j in range(nv + 1):
            e = j / nv * math.pi / 2
            for i in range(nu): a = 2 * math.pi * i / nu; d = V3(math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e)); P.append(c + d * r * (1 + .22 * N3(d, 1.7, seed)))
        P = np.array(P); T = []
        for j in range(nv):
            for i in range(nu): a, b = j * nu + i, j * nu + (i + 1) % nu; T += [(a, b + nu, b), (a, a + nu, b + nu)]
        s.smooth(P, T, 1.)
    def smooth(s, P, T, tint=1., kind=1, name='snow', n0=None):
        N = np.zeros_like(P); T = np.array(T); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
        for k in range(3): np.add.at(N, T[:, k], f)
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; k = MISC[name] * 1.25; u = (k + .15 + (P[:, 0] * .13 % 1) * .95) / 16; v = 1 - (.15 + (P[:, 2] * .13 % 1) * .95) / 16; b = s.verts(P, N, list(zip(u, v)), (tint, kind)); s.I += [tuple(int(b + i) for i in t) for t in T]
    # ---- walls
    def wall(s, o, d, w, y0, y1, strip='log', tint=1., g=1.35, u0=None):
        """o: lower left corner seen from outside (its y is ignored), d: unit vector to the right"""
        o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); h = Y[strip][1]; u0 = s.R.random() * 9 if u0 is None else u0; ys = sorted({y0, y1} | {k * h for k in range(math.floor(y0 / h), math.ceil(y1 / h) + 1) if y0 < k * h < y1})
        for a, b in zip(ys, ys[1:]):
            f = math.floor((a + b) / 2 / h) * h; p = lambda x, y: V3(o[0] + d[0] * x, y, o[2] + d[2] * x); m = max(1, round(w / 14)) if s.lod else 1
            s.quad(p(0, a), p(w, a), p(w, b), p(0, b), (u0, u0 + w, strip, a - f, b - f), tint, sub=(max(1, round(w / g)), max(1, round((b - a) / g))))
    def gable(s, o, d, w, y, gh, strip='board', tint=1., cut=None):
        """the triangle above the eaves. cut: height at which it is hipped off"""
        o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); n = 2 * max(1, round(w / 2 / 1.2)) if s.lod == 0 else 2; u0 = s.R.random() * 9; top = lambda x: gh * (1 - abs(x / w * 2 - 1)); k = min(1., 2.95 / gh); p = lambda x, q: V3(o[0] + d[0] * x, y + q, o[2] + d[2] * x)
        for i in range(n):
            a, b = w * i / n, w * (i + 1) / n; P = [p(a, 0), p(b, 0), p(b, top(b)), p(a, top(a))]; sy, _ = Y[strip]; U = [((u0 + x) / 16, 1 - (sy + .02 + q * k) / 16) for x, q in ((a, 0), (b, 0), (b, top(b)), (a, top(a)))]; nn = np.cross(d, UP); q = s.verts(P, [nn] * 4, U, (tint, 0)); s.I += [t for t in ((q, q + 1, q + 2), (q, q + 2, q + 3)) if abs(np.linalg.norm(np.cross(np.subtract(s.P[t[1]], s.P[t[0]]), np.subtract(s.P[t[2]], s.P[t[0]])))) > 1e-6]
    def sheet(s, o, d, x, y, r, off, ang=0., hinge=None, thick=.035, tint=1.):
        """a field of the window row, standing off the wall as a thin board. ang: how far it is swung open about its hinge"""
        o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); n = np.cross(d, UP); x0, x1, y0, y1 = r; w, h = x1 - x0, y1 - y0; a = V3(o[0] + d[0] * x, y, o[2] + d[2] * x); e = d
        if hinge is not None: c, sn = math.cos(ang), math.sin(ang); e = d * c + n * sn if hinge == 0 else d * c - n * sn; a = a if hinge == 0 else a + d * w - e * w
        m = np.cross(e, UP); a = a + n * off; s.quad(a, a + e * w, a + e * w + UP * h, a + UP * h, (x0, x1, 'win', y0, y1), tint)
        if s.lod == 0 and thick:
            b = a - m * thick
            for p, q, r_ in ((a, b, UP * h), (b + e * w, a + e * w, UP * h)): s.quad(p, p + (q - p), q + r_, p + r_, (1, 1.04, 'beam', 0, .2), .9) if 0 else s.quad(b, a, a + UP * h, b + UP * h, (x0 + .01, x0 + .03, 'win', y0, y1), .7) if p is a else s.quad(a + e * w, b + e * w, b + e * w + UP * h, a + e * w + UP * h, (x1 - .03, x1 - .01, 'win', y0, y1), .7)
            s.quad(a + UP * h, a + e * w + UP * h, b + e * w + UP * h, b + UP * h, (x0, x1, 'win', y1 - .03, y1 - .01), .8); s.quad(b, b + e * w, a + e * w, a, (x0, x1, 'win', y0 + .01, y0 + .03), .5)
            if hinge is not None: s.quad(b + e * w, b, b + UP * h, b + e * w + UP * h, (x1, x0, 'win', y0, y1), .7)
    def window(s, o, d, x, y, kind, k=1., sill=True):
        """x: middle of the window along the wall, y: its lower edge"""
        full, fr, sh = CELL[kind]; o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); n = np.cross(d, UP); cx = (full[0] + full[1]) / 2; dy = y - fr[2]
        if s.lod: return s.sheet(o, d, x + full[0] - cx, y + full[2] - fr[2], full, .05, thick=0)
        s.sheet(o, d, x + fr[0] - cx, y, fr, .055, thick=.06)
        for i, q in enumerate(sh): s.sheet(o, d, x + q[0] - cx, y + q[2] - fr[2], q, .045, ang=s.R.uniform(.04, .30), hinge=1 - i)
        if sill and kind not in ('door', 'balc', 'lamp'):
            w = fr[1] - fr[0]; a = V3(o[0] + d[0] * (x - w / 2 - .06), y - .035, o[2] + d[2] * (x - w / 2 - .06)) + n * .07; s.beam(a, a + d * (w + .12), .16, .06, faces='tsnb'); a = a + UP * .068; s.beam(a + d * .03, a + d * (w + .06), .12, .07, col='snow', tint=1.)
    def floor(s, o, d, w, y, kinds, n, m=.0, skip=()):
        """a row of windows"""
        for i in range(n):
            if i in skip: continue
            x = w * (i + .5) / n if not m else m + (w - 2 * m) * (i / max(1, n - 1)); s.window(o, d, x, y, s.R.choice(kinds) if isinstance(kinds, (list, tuple)) else kinds)
    # ---- balconies
    def rail(s, a, b, y, strip='rail1', cap=True):
        a, b = V3(a[0], y, a[1]), V3(b[0], y, b[1]); d = unit(b - a); L = np.linalg.norm(b - a); n = np.cross(d, UP); u = s.R.random() * 12; h = 1.1; uv = (u, u + L, strip, 0, h); t = .05
        s.quad(a, b, b + UP * h, a + UP * h, uv, sub=(max(1, round(L / 1.5)), 1)); 
        if s.lod < 2: s.quad(b - n * t, a - n * t, a - n * t + UP * h, b - n * t + UP * h, uv, .8); s.beam(a + UP * (h + .03) - n * .03, b + UP * (h + .03) - n * .03, .15, .07)
        if cap and s.lod < 2: s.ridge(a + UP * (h + .065) - n * .03, b + UP * (h + .065) - n * .03, .17, .13)
    def ridge(s, a, b, w, h, gaps=True):
        """a long low roll of snow on a rail or a beam, broken in places"""
        a, b = np.asarray(a, 'f8'), np.asarray(b, 'f8'); L = np.linalg.norm(b - a); f = (b - a) / L; r = unit(np.cross(f, UP)); st = .32 if s.lod == 0 else 1.6; n = max(2, round(L / st)); pr = [(-.5, 0), (-.55, .45), (-.25, .95), (.25, .95), (.55, .45), (.5, 0)] if s.lod == 0 else [(-.5, 0), (-.2, .95), (.2, .95), (.5, 0)]; P, T, m = [], [], len(pr); sd = s.R.random() * 50
        for i in range(n + 1):
            p = a + f * L * i / n; q = N3(p, .9, sd); hh = h * max(.04, 1 + .55 * q + .35 * N3(p, 2.7, sd) - (1.1 * max(0, -q - .28) * 3 if gaps else 0)); e = .35 if i in (0, n) else 1.
            for x, y in pr: P.append(p + r * x * w * (.7 + .3 * min(1, hh / h)) * (.85 if i in (0, n) else 1) + UP * y * hh * e)
        for i in range(n):
            for k in range(m - 1): c = i * m + k; T += [(c, c + 1, c + m + 1), (c, c + m + 1, c + m)]
        s.smooth(np.array(P), T)
    def balcony(s, o, d, x0, x1, y, dep=1.35, strip='rail1', posts=None, joists=True, ends=(1, 1)):
        o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); n = np.cross(d, UP); p = lambda x, z, q=0.: V3(o[0] + d[0] * x + n[0] * z, y + q, o[2] + d[2] * x + n[2] * z); u = s.R.random() * 9; w = x1 - x0
        s.quad(p(x0, dep), p(x1, dep), p(x1, 0), p(x0, 0), (u, u + w, 'board', 0, dep), .8, sub=(max(1, round(w / 1.5)), 1)); s.quad(p(x0, 0, -.12), p(x1, 0, -.12), p(x1, dep, -.12), p(x0, dep, -.12), (u, u + w, 'board', 0, dep), .7, sub=(max(1, round(w / 1.5)), 1)); s.beam(p(x0 - .04, dep - .04, -.09), p(x1 + .04, dep - .04, -.09), .12, .24)
        a, b, c, e = p(x0, dep), p(x1, dep), p(x0, 0), p(x1, 0); s.rail((a[0], a[2]), (b[0], b[2]), y, strip)
        if ends[0]: s.rail((c[0], c[2]), (a[0], a[2]), y, strip, cap=s.lod == 0)
        if ends[1]: s.rail((b[0], b[2]), (e[0], e[2]), y, strip, cap=s.lod == 0)
        if joists and s.lod == 0:
            k = max(2, round(w / 1.5))
            for i in range(k + 1): x = x0 + .1 + (w - .2) * i / k; s.beam(p(x, -.05, -.26), p(x, dep + .16, -.26), .14, .22)
        if posts and s.lod < 2:
            k = max(1, round(w / 3.4))
            for i in range(k + 1): q = p(x0 + .06 + (w - .12) * i / k, dep - .07); s.post(q[0], q[2], y, y + posts, .15)
    # ---- roofs
    def plane(s, E0, E1, R0, R1, T=.62, th=.24, g0=True, g1=True, ice=True, over=.16, soffit='board', bare=0.):
        """one slope of a roof: E0-E1 the eaves from left to right seen from outside, R0-R1 the ridge. g0, g1: open gable ends, otherwise a hip where the next slope joins. bare: metres above the eaves where the snow has slid off"""
        E0, E1, R0, R1 = (np.asarray(q, 'f8') for q in (E0, E1, R0, R1)); n = unit(np.cross(E1 - E0, R0 - E0)); ax = unit(E1 - E0); dn = unit(np.cross(n, ax)) * -1; La = np.linalg.norm(E1 - E0); Lb = np.linalg.norm((R0 + R1 - E0 - E1) / 2); q = n * th; u = s.R.random() * 6
        s.quad(E1 - q, E0 - q, R0 - q, R1 - q, (u, u + La, soffit, 0, min(2.9, Lb)), .85, sub=(max(1, round(La / 1.6)), max(1, round(Lb / 1.4)))); s.quad(E0 - q * 1.15, E1 - q * 1.15, E1 + q * .1, E0 + q * .1, (u, u + La, 'beam', 0, .25), 1.)
        if g0: s.quad(R0 - q * 1.5, E0 - q * 1.5, E0 + q * .1, R0 + q * .1, (u, u + Lb, 'beam', .25, .5), 1.)
        if g1: s.quad(E1 - q * 1.5, R1 - q * 1.5, R1 + q * .1, E1 + q * .1, (u, u + Lb, 'beam', .25, .5), 1.)
        if bare: s.quad(E0 + n * .015, E1 + n * .015, E1 + (R1 - E1) * min(1, (bare * 1.6 + .5) / Lb) + n * .015, E0 + (R0 - E0) * min(1, (bare * 1.6 + .5) / Lb) + n * .015, (u, u + La, 'shingle', .02, .98))
        # snow: a thick quilt with a rounded, uneven lip
        r = .52 if s.lod == 0 else .6; fine = [0, .035, .13, .30, r] if s.lod == 0 else [0, .16, r] if s.lod == 1 else [0, r]; st = (1.15, 2.6, 6.)[s.lod]
        def cutsL(L, e0, e1):
            a = (fine if e0 else [0]); b = [L - x for x in reversed(fine)] if e1 else [L]; m = max(1, round((b[0] - a[-1]) / st)); return a + [a[-1] + (b[0] - a[-1]) * i / m for i in range(1, m)] + b
        A = cutsL(La, g0, g1); Bb = cutsL(Lb, True, False); f = lambda e: math.sqrt(max(0., 1 - (1 - min(e / r, 1)) ** 2)); sd = s.R.random() * 40 if g0 and g1 else 5.; P = []; c = max(.2, n[1])
        for b in Bb:
            for a in A:
                w = b / Lb; k = a / La; w += (1 - w) * bare / Lb * max(0, .75 + 1.6 * N3(E0 * (1 - k) + E1 * k, .42, sd)) if bare else 0; p = (E0 * (1 - k) + E1 * k) * (1 - w) + (R0 * (1 - k) + R1 * k) * w; lp = 1 - min(1, b / .9); ga = min(a if g0 else 9, La - a if g1 else 9); out = over + .26 * max(0, N3(p * V3(1, 0, 1), .55, sd)) + .10 * N3(p * V3(1, 0, 1), 1.9, sd); p = p + dn * out * lp + ax * (over * .7) * ((1 - min(1, (La - a) / .5)) * g1 - (1 - min(1, a / .5)) * g0)
                t = T * (1 + .30 * N3(p, .33, 7.) + .13 * N3(p, 1.15, 3.) * (s.lod == 0)); t = t * f(b) * f(ga if ga < 9 else r) + .02; m = min(1, (1 - w) * Lb / 1.1, 9 if g0 else a * (1 - w) / .9 + .0, 9 if g1 else (La - a) * (1 - w) / .9); m = max(0, m); m = m * m * (3 - 2 * m); up = unit(n * m + UP * (1 - m)); P.append(p + up * t * (m + (1 - m) / c))
        na = len(A); T_ = []
        for j in range(len(Bb) - 1):
            for i in range(na - 1): k = j * na + i; T_ += [(k, k + 1, k + na + 1), (k, k + na + 1, k + na)]
        P = np.array(P); 
        if s.lod < 2:                                                                                             # under the lip it runs back to the boards
            m = len(P); low = [P[i] - dn * .30 - n * .10 for i in range(na)]; P = np.vstack([P, low]); T_ += [t for i in range(na - 1) for t in ((m + i, m + i + 1, i + 1), (m + i, i + 1, i))]
        s.smooth(P, T_)
        if ice and s.lod == 0:
            for _ in range(int(La * 1.5)):
                k = s.R.random(); w = N3(E0 * (1 - k) + E1 * k, .8, 5.)
                if w < -.05: continue
                p = E0 * (1 - k) + E1 * k - q * 1.1 + dn * .02; L = s.R.uniform(.12, .75) * (.4 + 1.6 * max(0, w)); e = .016 + L * .035; Q = [p + V3(e * math.cos(a), 0, e * math.sin(a)) for a in (0, 2.1, 4.2)] + [p - UP * L]; s.smooth(np.array(Q), [(0, 3, 1), (1, 3, 2), (2, 3, 0)], 1., 2, 'ice')
    def gabled(s, x0, x1, z0, z1, y, pitch, eave=1.1, gab=1.3, T=.62, ice=True, purlins=True, along='z', g=(True, True), boards=True, bare=(0., 0.)):
        """gable roof over the rectangle; the ridge runs along z (or x). y: top of the walls. Returns the height of the ridge"""
        if along == 'x':                                                                                        # build it turned by a quarter and turn it back
            q = B(s.lod, s.R.randrange(1 << 30)); q.R = s.R; h = q.gabled(-z1, -z0, x0, x1, y, pitch, eave, gab, T, ice, purlins, g=g, boards=boards, bare=bare); b = len(s.P); s.P += [(p[2], p[1], -p[0]) for p in q.P]; s.N += [(p[2], p[1], -p[0]) for p in q.N]; s.U += q.U; s.C += q.C; s.I += [tuple(b + i for i in t) for t in q.I]; return h
        t = math.tan(math.radians(pitch)); w = (x1 - x0) / 2; cx = (x0 + x1) / 2; H = y + w * t; ye = y - eave * t; za, zb = z0 - gab * g[0], z1 + gab * g[1]; k = .24
        s.plane((x1 + eave, ye + k, zb), (x1 + eave, ye + k, za), (cx, H + k, zb), (cx, H + k, za), T, g0=g[1], g1=g[0], ice=ice, bare=bare[0]); s.plane((x0 - eave, ye + k, za), (x0 - eave, ye + k, zb), (cx, H + k, za), (cx, H + k, zb), T, g0=g[0], g1=g[1], ice=ice, bare=bare[1])
        if boards:
            if g[1]: s.gable((x0, 0, z1), (1, 0, 0), x1 - x0, y, H - y)
            if g[0]: s.gable((x1, 0, z0), (-1, 0, 0), x1 - x0, y, H - y)
        if purlins and s.lod == 0:
            for u in (-1, -.5, 0, .5, 1):
                x = cx + u * w; yy = H - abs(u) * w * t - .17
                for on, a, b in ((g[1], z1 - .1, zb - .12), (g[0], z0 + .1, za + .12)):
                    if on: s.beam((x, yy, a), (x, yy, b), .24, .30); s.beam((x, yy - .85, a), (x, yy - .12, a + (b - a) * .72), .15, .17, up=V3(1, 0, 0)) if abs(u) in (0, .5, 1) else None
        return H
    def chimney(s, x, z, y0, y1, w=.95, d=.75, smoke=True):
        s.wall((x - w / 2, 0, z + d / 2), (1, 0, 0), w, y0, y1, 'stone', g=1.); s.wall((x + w / 2, 0, z + d / 2), (0, 0, -1), d, y0, y1, 'stone', g=1.); s.wall((x + w / 2, 0, z - d / 2), (-1, 0, 0), w, y0, y1, 'stone', g=1.); s.wall((x - w / 2, 0, z - d / 2), (0, 0, 1), d, y0, y1, 'stone', g=1.)
        s.box(x - w / 2 - .1, x + w / 2 + .1, y1, y1 + .10, z - d / 2 - .1, z + d / 2 + .1, col='mortar')
        if s.lod < 2:
            for sx in (-1, 1): s.box(x + sx * (w / 2 - .09) - .06, x + sx * (w / 2 - .09) + .06, y1 + .10, y1 + .42, z - d / 2 + .05, z + d / 2 - .05, col='mortar', tint=.8)
            s.box(x - w / 2 - .12, x + w / 2 + .12, y1 + .42, y1 + .50, z - d / 2 - .12, z + d / 2 + .12, col='mortar'); s.lump((x, y1 + .48, z), (w / 2 + .10, .34, d / 2 + .10), x * 3.3 + z)
        if smoke: s.smoke.append([round(float(q), 2) for q in (x, y1 + .5, z)])
    def lantern(s, o, d, x, y):
        """a lamp on a bracket beside a door"""
        o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); n = np.cross(d, UP); p = V3(o[0] + d[0] * x, y, o[2] + d[2] * x)
        if s.lod == 0: s.beam(p + UP * .42, p + UP * .42 + n * .42, .05, .05, col='iron'); q = p + n * .36; s.beam(q + UP * .02, q + UP * .30, .17, .17, up=V3(1, 0, 0), col='lamp', tint=1.); s.beam(q + UP * .30, q + UP * .38, .24, .24, up=V3(1, 0, 0), col='iron'); s.beam(q - UP * .02, q + UP * .02, .21, .21, up=V3(1, 0, 0), col='iron')
        s.lamps.append([round(float(v), 2) for v in p + n * .36 + UP * .16])
    def block(s, x0, x1, z0, z1, y0, y1, strip='log', tint=1., sides='frbl', g=1.35):
        w, d = x1 - x0, z1 - z0; S = {'f': ((x0, 0, z1), (1, 0, 0), w), 'r': ((x1, 0, z1), (0, 0, -1), d), 'b': ((x1, 0, z0), (-1, 0, 0), w), 'l': ((x0, 0, z0), (0, 0, 1), d)}
        for k in sides: s.wall(*S[k], y0, y1, strip, tint, g)
        return S
    def corners(s, x0, x1, z0, z1, y0, y1, w=.24, k='0123'):
        """timbers that stand proud at the corners"""
        if s.lod == 2: return
        for i, (x, z) in enumerate(((x0, z0), (x1, z0), (x1, z1), (x0, z1))):
            if str(i) in k: s.post(x, z, y0, y1, w)

LIT = ['red', 'redlit', 'red', 'redlit', 'cream', 'red']; CR = ['cream', 'cream', 'redlit', 'cream']; GR = ['green', 'red', 'redlit']

def lodge(b):
    """the big house: stone hall below, four floors of dark larch with balconies all round, a lower wing with its own gable"""
    X, Z, y1, f = 8.6, 6.8, 3.6, 2.85; y2 = y1 + 4 * f; S = b.block(-X, X, -Z, Z, -9, y1, 'stone'); o, d, w = S['f']
    if b.lod < 2:
        for x in (-7.2, -3.9, 3.9, 7.2): b.window((o[0], 0, o[2]), d, x + X, .75, 'biglit')
        b.window(o, d, X - .72, .06, 'door'); b.window(o, d, X + .72, .06, 'door'); b.lantern(o, d, X - 1.75, 1.7); b.lantern(o, d, X + 1.75, 1.7)
    b.floor(*S['r'], .9, ['biglit', 'big'], 4); b.floor(*S['l'], .9, ['big', 'biglit'], 4); b.floor(*S['b'], .9, ['big', 'red'], 5)
    e = .35; X2, Z2 = X + e, Z + e; b.box(-X2, X2, y1 - .02, y1 + .30, Z2 - .3, Z2, faces='tbsn'); b.box(-X2, X2, y1 - .02, y1 + .30, -Z2, -Z2 + .3); b.box(X2 - .3, X2, y1 - .02, y1 + .30, -Z2, Z2); b.box(-X2, -X2 + .3, y1 - .02, y1 + .30, -Z2, Z2)
    if b.lod == 0:
        for i in range(12): x = -X2 + .3 + (2 * X2 - .6) * i / 11; b.beam((x, y1 - .12, Z - .1), (x, y1 - .12, Z2 + .12), .2, .22); b.beam((x, y1 - .12, -Z + .1), (x, y1 - .12, -Z2 - .12), .2, .22)
    S = b.block(-X2, X2, -Z2, Z2, y1 + .3, y2, 'log'); b.corners(-X2, X2, -Z2, Z2, y1 + .3, y2, .30)
    for k in range(4):
        y = y1 + .3 + k * f; o, d, w = S['f']
        if k: b.balcony(o, d, .25, w - .25, y - .05, 1.45, 'rail1', posts=f if k < 3 else None)
        for i in range(6): x = w * (i + .5) / 6; b.window(o, d, x, y + (.02 if k and i in (1, 4) else .62), 'balc' if k and i in (1, 4) else b.R.choice(LIT))
        for sd in 'rl':
            o, d, w = S[sd]; b.balcony(o, d, 1.2, w - 1.2, y - .05, 1.15, 'rail2', posts=f if k < 3 else None) if k in (1, 2, 3) else None; b.floor(o, d, w, y + .62, LIT, 5)
        b.floor(*S['b'], y + .62, CR, 6)
        if k == 2: o, d, w = S['b']; b.balcony(o, d, 3, w - 3, y - .05, 1.1, 'rail2')
    H = b.gabled(-X2, X2, -Z2, Z2, y2, 25, 1.5, 1.9, .78); o, d, w = S['f']; b.floor(o, d, w, y2 + .75, 'redlit', 5, m=4.4); o, d, w = S['b']; b.floor(o, d, w, y2 + .75, 'cream', 3, m=5.6)
    b.chimney(-4.2, -2.4, y2 + .8, H + 1.5, 1.2, .9); b.chimney(4.6, 2.2, y2 + .6, H + .9, 1., .8)
    # the wing
    x0, x1, z0, z1, h = -X2 - 7.6, -X2 + .3, -Z2 + .4, Z2 - 3.4, y1 + 2 * f; S = b.block(x0, x1, z0, z1, -9, y1 - .6, 'stone', sides='fbl'); b.floor(*S['f'], .7, 'biglit', 3); b.floor(*S['l'], .7, ['big', 'biglit'], 3); b.floor(*S['b'], .7, 'big', 3)
    S = b.block(x0 - .2, x1, z0 - .2, z1 + .2, y1 - .6, h, 'board', sides='fbl'); b.corners(x0 - .2, x1, z0 - .2, z1 + .2, y1 - .6, h, .26, '03')
    for k in range(2):
        y = y1 - .4 + k * f; 
        for sd, n in (('f', 3), ('l', 4), ('b', 3)): b.floor(*S[sd], y + .7, GR, n)
        if k: o, d, w = S['l']; b.balcony(o, d, .4, w - .4, y, 1.2, 'rail1'); o, d, w = S['f']; b.balcony(o, d, .1, w - .9, y, 1.2, 'rail1')
    b.gabled(x0 - .2, x1 + 1.5, z0 - .2, z1 + .2, h, 24, 1.2, 1.5, .58, along='x', g=(True, False)); b.chimney(x0 + 3.0, z0 + 2.4, h, h + 3.6, .9, .7)

def tower(b):
    """tall house on a small foot: two floors of stone, four of timber jutting out, a steep hipped roof"""
    X, f, y1 = 4.6, 2.8, 6.2; S = b.block(-X, X, -X, X, -9, y1, 'stone'); o, d, w = S['f']; b.window(o, d, w / 2, .06, 'door'); b.lantern(o, d, w / 2 + 1.15, 1.7)
    for sd in 'frbl': b.floor(*S[sd], y1 - 2.4, 'cream', 2); b.floor(*S[sd], .85, 'biglit', 2, m=1.7) if sd != 'f' else None
    e = .55; Q = X + e; y2 = y1 + 4 * f
    for z in (-1, 1): b.box(-Q, Q, y1, y1 + .32, z * Q - .16, z * Q + .16); b.box(z * Q - .16, z * Q + .16, y1, y1 + .32, -Q, Q)
    if b.lod == 0:
        for i in range(7):
            t = -Q + .2 + (2 * Q - .4) * i / 6
            for z in (-1, 1): b.beam((t, y1 - .15, z * (X - .1)), (t, y1 - .15, z * (Q + .1)), .2, .24); b.beam((z * (X - .1), y1 - .15, t), (z * (Q + .1), y1 - .15, t), .2, .24); b.beam((t * .82, y1 - 1.1, z * X), (t * .82, y1 - .2, z * (Q - .05)), .14, .16, up=V3(1, 0, 0)) if i % 2 == 0 else None; b.beam((z * X, y1 - 1.1, t * .82), (z * (Q - .05), y1 - .2, t * .82), .14, .16, up=V3(0, 0, 1)) if i % 2 == 0 else None
    S = b.block(-Q, Q, -Q, Q, y1 + .3, y2, 'board'); b.corners(-Q, Q, -Q, Q, y1 + .3, y2, .30)
    for k in range(4):
        y = y1 + .35 + k * f
        for j, sd in enumerate('frbl'):
            o, d, w = S[sd]
            if k in (1, 3) and sd in 'fb' or k == 2 and sd in 'rl': b.balcony(o, d, .4, w - .4, y, 1.25, 'rail1' if sd in 'fb' else 'rail2'); b.window(o, d, w / 2, y + .04, 'balc'); b.window(o, d, 1.7, y + .65, 'redlit'); b.window(o, d, w - 1.7, y + .65, 'red')
            else: b.floor(o, d, w, y + .65, LIT if k % 2 else CR, 4 if k == 0 else 3)
        if k and b.lod < 2:
            for z in (-1, 1): b.box(-Q - .03, Q + .03, y - .22, y - .02, z * Q - .06, z * Q + .06); b.box(z * Q - .06, z * Q + .06, y - .22, y - .02, -Q - .03, Q + .03)
    # roof: a flared foot and a steep pyramid
    o1, h1, r1, top = Q + 1.15, y2 - .30, Q * .62, y2 + 7.2; yk = y2 + 2.1
    for a in range(4):
        c, s_ = [(1, 0), (0, -1), (-1, 0), (0, 1)][a]; rot = lambda x, y, z: V3(x * c + z * s_, y, -x * s_ + z * c)
        b.plane(rot(-o1, h1, o1), rot(o1, h1, o1), rot(-r1, yk, r1), rot(r1, yk, r1), .46, g0=False, g1=False); b.plane(rot(-r1, yk, r1), rot(r1, yk, r1), rot(-.05, top, .05), rot(.05, top, .05), .30, g0=False, g1=False, ice=False, over=.05)
    b.post(0, 0, top - .3, top + 1.5, .10, col='iron'); b.lump((0, top - .1, 0), (.34, .5, .34), 3.); b.chimney(2.4, -1.6, y2 + 1.5, y2 + 6.0, .9, .8)

def chalet(b):
    """three floors, gable to the street"""
    X, Z, y1, f = 5.3, 5.8, 2.7, 2.7; S = b.block(-X, X, -Z, Z, -8, y1, 'stone'); o, d, w = S['f']; b.window(o, d, 2.4, .06, 'door'); b.lantern(o, d, 3.6, 1.7); b.window(o, d, 5.6, .85, 'red'); b.window(o, d, 8.5, .85, 'redlit')
    for sd, n in (('r', 3), ('l', 3), ('b', 3)): b.floor(*S[sd], .85, ['red', 'cream'], n)
    y2 = y1 + 2 * f; Q, R_ = X + .25, Z + .25; S = b.block(-Q, Q, -R_, R_, y1, y2, 'log'); b.corners(-Q, Q, -R_, R_, y1, y2, .28)
    if b.lod == 0:
        for sx in (-1, 1):                                                                                    # the logs cross at the corners
            for sz in (-1, 1):
                for i in range(int((y2 - y1) / .5)): y = y1 + .25 + i * .5; b.beam((sx * Q, y, sz * R_), (sx * Q, y, sz * (R_ + .32)), .2, .22); b.beam((sx * Q, y + .25, sz * R_), (sx * (Q + .32), y + .25, sz * R_), .2, .22)
    for k in range(2):
        y = y1 + .1 + k * f; o, d, w = S['f']; b.balcony(o, d, .2, w - .2, y, 1.5, 'rail1', posts=f if k == 0 else 2.2)
        for x, t in ((1.7, 'red'), (4.2, 'redlit'), (w - 1.8, 'red')): b.window(o, d, x, y + .62, t)
        b.window(o, d, w - 4.2, y + .04, 'balc')
        for sd in 'rl': b.floor(*S[sd], y + .62, LIT, 4)
        b.floor(*S['b'], y + .62, CR, 4)
        if k: o, d, w = S['r']; b.balcony(o, d, 1.5, w - 1.5, y, 1.1, 'rail2')
    H = b.gabled(-Q, Q, -R_, R_, y2, 27, 1.35, 2.1, .72, bare=(0, 1.5)); o, d, w = S['f']; b.floor(o, d, w, y2 + .55, 'redlit', 2, m=4.3); o, d, w = S['b']; b.window(o, d, w / 2, y2 + .6, 'red'); b.chimney(2.3, -1.5, y2 + .6, H + 1.0, 1., .8)

def stadel(b):
    """old granary: a log box on stone mushrooms that keep the mice out"""
    X, Z = 3.1, 3.4; S = b.block(-X + .5, X - .5, -Z + .5, Z - .5, -7, .25, 'stone')
    for sx in (-1, 0, 1):
        for sz in (-1, 0, 1):
            if (sx or sz) and b.lod < 2: x, z = sx * (X - .5), sz * (Z - .5); b.post(x, z, .2, 1.0, .26, strip='beam'); b.box(x - .42, x + .42, 1.0, 1.16, z - .42, z + .42, col='mortar')
    y0, y1 = 1.16, 5.0; S = b.block(-X, X, -Z, Z, y0, y1, 'log', .8); b.quad((-X, y0, -Z), (X, y0, -Z), (X, y0, Z), (-X, y0, Z), (0, 6, 'board', 0, 2.9), .5)
    if b.lod == 0:
        for sx in (-1, 1):
            for sz in (-1, 1):
                for i in range(int((y1 - y0) / .5)): y = y0 + .15 + i * .5; b.beam((sx * X, y, sz * Z), (sx * X, y, sz * (Z + .35)), .2, .22); b.beam((sx * X, y + .25, sz * Z), (sx * (X + .35), y + .25, sz * Z), .2, .22)
    o, d, w = S['f']; b.window(o, d, w / 2, y0 + .1, 'door'); b.balcony(o, d, .3, w - .3, y0 + 2.35, 1.0, 'rail2'); o, d, w = S['r']; b.window(o, d, w / 2, y0 + 1.6, 'green'); o, d, w = S['b']; b.window(o, d, w / 2, y0 + 1.6, 'green'); o, d, w = S['l']; b.window(o, d, w / 2, y0 + 1.6, 'green')
    if b.lod < 2:
        for i in range(5): b.box(-.7, .7, i * .23 - .02, i * .23 + .05, Z + 1.5 - i * .3, Z + 1.85 - i * .3)
    b.gabled(-X, X, -Z, Z, y1, 28, 1.0, 1.4, .74)

def row(b):
    """shops with rooms above, long side to the street"""
    X, Z, y1, f = 10.5, 4.6, 3.5, 2.75; S = b.block(-X, X, -Z, Z, -8, y1, 'stone'); o, d, w = S['f']
    for i in range(6):
        x = 1.75 + i * 3.5
        if i in (1, 4): b.window(o, d, x, .06, 'door'); b.lantern(o, d, x + 1.1, 1.75)
        else: b.window(o, d, x, .62, 'biglit')
    b.floor(*S['b'], 1.0, ['red', 'cream', 'big'], 6); b.floor(*S['r'], .9, 'biglit', 3); b.floor(*S['l'], .9, 'biglit', 3)
    # a lean-to roof over the pavement, on posts
    b.plane((-X - .3, 2.75, Z + 2.3), (X + .3, 2.75, Z + 2.3), (-X - .3, 3.55, Z), (X + .3, 3.55, Z), .40, th=.16, over=.10)
    if b.lod < 2:
        for i in range(8): x = -X + .1 + (2 * X - .2) * i / 7; b.post(x, Z + 2.0, -1.5, 2.65, .17); b.beam((x, 1.95, Z + 2.0), (x + .62, 2.55, Z + 2.0), .10, .12) if i < 7 else None; b.beam((x, 1.95, Z + 2.0), (x - .62, 2.55, Z + 2.0), .10, .12) if i else None
        b.box(-X, X, 2.52, 2.72, Z + 1.9, Z + 2.1)
    y2 = y1 + 2 * f; S = b.block(-X, X, -Z, Z, y1, y2, 'board'); b.corners(-X, X, -Z, Z, y1, y2, .28)
    for k in range(2):
        y = y1 + .2 + k * f; b.floor(*S['f'], y + .62, LIT if k else CR, 8); b.floor(*S['b'], y + .62, LIT, 7); b.floor(*S['r'], y + .62, GR, 3); b.floor(*S['l'], y + .62, GR, 3)
        if k: o, d, w = S['f']; b.balcony(o, d, .3, w - .3, y, 1.2, 'rail1', posts=2.2)
    b.gabled(-X, X, -Z, Z, y2, 30, 1.2, 1.4, .72, along='x', bare=(0, 1.2)); H = y2 + Z * math.tan(math.radians(30))
    for x in (-6.4, 0, 6.4):                                                                                   # dormers
        z0, z1, h = .4, Z - .3, y2 + 1.9; S = b.block(x - 1.25, x + 1.25, z0, z1, y2 - .2, h, 'board', sides='frl', g=2.); o, d, w = S['f']; b.window(o, d, w / 2, y2 + .55, 'redlit'); b.gabled(x - 1.25, x + 1.25, z0 - 1.4, z1, h, 32, .5, .7, .42, g=(False, True), purlins=False)
    b.chimney(-3.2, -1.6, y2 + .8, H + 1.2); b.chimney(4.0, -1.4, y2 + .8, H + 1.0)

def church(b):
    """bell tower with a slender spire, a small nave behind it"""
    X = 2.7; h = 16.5; S = b.block(-X, X, -X, X, -9, h, 'stone', 1.12); o, d, w = S['f']; b.window(o, d, w / 2, .06, 'door'); b.lantern(o, d, w / 2 + 1.05, 1.8)
    for k, y in enumerate((5.2, 10.6, h - .15)):
        for z in (-1, 1): b.box(-X - .12, X + .12, y, y + .26, z * X - .14, z * X + .14, col='mortar', tint=1.3); b.box(z * X - .14, z * X + .14, y, y + .26, -X - .12, X + .12, col='mortar', tint=1.3)
    for sd in 'frbl':
        o, d, w = S[sd]; o, d = np.asarray(o, 'f8'), np.asarray(d, 'f8'); n = np.cross(d, UP); c = o + d * w / 2 + n * .05
        for q in (-.85, .85): p = c + d * q; b.quad(p - d * .5 + UP * 11.6, p + d * .5 + UP * 11.6, p + d * .5 + UP * 14.6, p - d * .5 + UP * 14.6, (11.25 + .2, 11.25 + 1., 'misc', .1, 1.1), 1.); [b.beam(p - d * .5 + UP * (11.7 + i * .42) + n * .02, p + d * .5 + UP * (11.7 + i * .42) + n * .02, .16, .12) for i in range(7)] if b.lod < 2 else None        # louvres of the bell chamber
        m = 28 if b.lod == 0 else 14; R_ = 1.28; cc = c + UP * 8.0 + n * .03; P = [cc] + [cc + d * R_ * math.cos(a) + UP * R_ * math.sin(a) for a in (2 * math.pi * i / m for i in range(m))]; q = b.verts(P, [n] * len(P), [((MISC['cream'] * 1.25 + .3 + .05 * (i % 2)) / 16, 1 - .3 / 16) for i in range(len(P))], (1.25, 0)); b.I += [(q, q + 1 + i, q + 1 + (i + 1) % m) for i in range(m)]
        for i in range(12): a = i * math.pi / 6; u = d * math.sin(a) + UP * math.cos(a); L = .30 if i % 3 == 0 else .18; b.beam(cc + u * (R_ - .10 - L) + n * .02, cc + u * (R_ - .10) + n * .02, .09, .03, up=n, col='iron') if b.lod < 2 else None
        for a, L, t in ((2 * math.pi * 10.15 / 12, .72, .11), (2 * math.pi * 9 / 60, 1.02, .08)): u = d * math.sin(a) + UP * math.cos(a); b.beam(cc - u * .16 + n * .05, cc + u * L + n * .05, t, .03, up=n, col='red')
        for i in range(m if b.lod == 0 else 0): a0, a1 = 2 * math.pi * i / m, 2 * math.pi * (i + 1) / m; b.beam(cc + (d * math.cos(a0) + UP * math.sin(a0)) * R_, cc + (d * math.cos(a1) + UP * math.sin(a1)) * R_, .13, .14, up=n, col='brass', ends=False)
    t0, t1, tp = X + .75, X * .74, h + 12.5
    for a in range(4):
        c, s_ = [(1, 0), (0, -1), (-1, 0), (0, 1)][a]; rot = lambda x, y, z: V3(x * c + z * s_, y, -x * s_ + z * c); sn = a in (0, 3)
        b.plane(rot(-t0, h - .1, t0), rot(t0, h - .1, t0), rot(-t1, h + 2.2, t1), rot(t1, h + 2.2, t1), .34, g0=False, g1=False, over=.06, ice=a == 0); A, B_, C_, D_ = rot(-t1, h + 2.2, t1), rot(t1, h + 2.2, t1), rot(.05, tp, .05), rot(-.05, tp, .05)
        for i in range(10 if b.lod == 0 else 4 if b.lod == 1 else 1):                                             # shingles up the spire
            m = 10 if b.lod == 0 else 4 if b.lod == 1 else 1; p, q = i / m, (i + 1) / m; b.quad(A * (1 - p) + D_ * p, B_ * (1 - p) + C_ * p, B_ * (1 - q) + C_ * q, A * (1 - q) + D_ * q, (a * 2 + i, a * 2 + i + 3.4 * (1 - p), 'shingle', .02, .98), .9)
        if sn: q = .72 if a else .30; b.plane(A * .985 + D_ * .015, B_ * .985 + C_ * .015, A * (1 - q) + D_ * q, B_ * (1 - q) + C_ * q, .15, th=.02, ice=False, over=.0, bare=.4)
    b.post(0, 0, tp - .3, tp + 1.7, .09, col='iron'); b.beam((-.42, tp + 1.05, 0), (.42, tp + 1.05, 0), .08, .08, col='iron'); b.lump((0, tp - .05, 0), (.17, .26, .17), 1.)
    z0, z1, W, hy = -X - 12, -X + .2, 4.0, 5.0; S = b.block(-W, W, z0, z1, -9, hy, 'stone', 1.12)
    for sd in 'rl': o, d, w = S[sd]; [b.window(o, d, 1.9 + i * 2.7, 1.6, 'big') for i in range(4)]
    b.gabled(-W, W, z0, z1, hy, 42, .8, .5, .50, purlins=False)

def bridge(b):
    """covered timber bridge over the street: 27 m between its stone piers, the way through is 6.6 m high"""
    L, W, y, h = 13.6, 1.9, 6.9, 2.7
    for sx in (-1, 1):
        S = b.block(sx * (L + 1.7) - 1.9, sx * (L + 1.7) + 1.9, -W - .7, W + .7, -10, y - .2, 'stone'); b.box(sx * (L + 1.7) - 2.1, sx * (L + 1.7) + 2.1, y - .2, y + .12, -W - .9, W + .9, col='mortar')
        for sz in (-1, 1): b.window(*(S['f'] if sz > 0 else S['b'])[:2], 1.9, 2.8, 'green')
    T = L + 3.4
    for sz in (-1, 1): b.box(-T, T, y - .25, y + .35, sz * W - .22, sz * W + .22, row=0); b.box(-T, T, y + h - .15, y + h + .20, sz * W - .16, sz * W + .16, row=0)
    b.quad((-T, y, -W), (T, y, -W), (T, y, W), (-T, y, W), (0, 2 * T, 'board', 0, 2.9), .55, sub=(18, 2))
    if b.lod == 0:
        for i in range(25): x = -T + .3 + (2 * T - .6) * i / 24; b.beam((x, y - .32, -W - .55), (x, y - .32, W + .55), .20, .24)
    for sz in (-1, 1):
        o, d = ((-T, 0, W), (1, 0, 0)) if sz > 0 else ((T, 0, -W), (-1, 0, 0)); u = b.R.random() * 9; p = lambda x, q, off=0.: V3(o[0] + d[0] * x, q, o[2] + sz * off)
        b.quad(p(0, y + .3), p(2 * T, y + .3), p(2 * T, y + 1.45), p(0, y + 1.45), (u, u + 2 * T, 'board', .3, 1.45), 1., sub=(20, 1)); b.quad(p(2 * T, y + .3, -.06), p(0, y + .3, -.06), p(0, y + 1.45, -.06), p(2 * T, y + 1.45, -.06), (u, u + 2 * T, 'board', .3, 1.45), .7); b.quad(p(0, y + 2.35), p(2 * T, y + 2.35), p(2 * T, y + h), p(0, y + h), (u, u + 2 * T, 'board', .3, .65), 1.); b.quad(p(2 * T, y + 2.35, -.06), p(0, y + 2.35, -.06), p(0, y + h, -.06), p(2 * T, y + h, -.06), (u, u + 2 * T, 'board', .3, .65), .7)
        n = 17
        for i in range(n + 1): b.beam(p(2 * T * i / n, y + .3, .02), p(2 * T * i / n, y + h, .02), .20, .18, up=V3(1, 0, 0)) if b.lod < 2 else None
        if b.lod < 2: b.ridge(p(.2, y + 1.46), p(2 * T - .2, y + 1.46), .20, .16)
        for sx in (-1, 1): b.beam((sx * (L + .1), y - 3.6, sz * (W - .1)), (sx * (L - 5.2), y - .3, sz * (W - .1)), .30, .34, up=V3(0, 0, 1)); b.beam((sx * (L + .1), y - 1.9, sz * (W - .1)), (sx * (L - 2.6), y - .3, sz * (W - .1)), .24, .28, up=V3(0, 0, 1))
    b.gabled(-T, T, -W, W, y + h, 33, .85, .8, .50, along='x', purlins=False)
    for x in (-L * .55, 0, L * .55): b.lamps.append([round(x, 2), y + 2.2, 0.])

# ---------- small things along the street
def fence(b):
    """one bay of 2.5 m along x: a split post and two half logs; the game tilts it with the ground"""
    b.post(0, 0, -.9, 1.18, .15, row=0)
    for y, z in ((.48, .11), (.95, .11)): b.beam((-.12, y, z), (2.64, y + b.R.uniform(-.05, .05), z), .09, .15, row=1, tint=1.1)
    b.ridge((-.12, 1.025, .10), (2.64, 1.025, .10), .15, .13) if b.lod < 2 else None; b.lump((0, 1.16, 0), (.13, .17, .13), 2.)
def lamp(b):
    """street lamp: a timber post with a brace and a hanging lantern"""
    b.post(0, 0, -1., 3.7, .20, row=0); b.beam((0, 3.42, -.35), (0, 3.42, .95), .13, .15, row=0); b.beam((0, 2.7, .02), (0, 3.36, .66), .09, .10, up=V3(1, 0, 0)); b.lump((0, 3.68, 0), (.17, .24, .17), 4.); b.ridge((0, 3.49, -.33), (0, 3.49, .92), .16, .12) if b.lod < 2 else None
    q = V3(0, 2.72, .80); b.beam(q, q + UP * .38, .24, .24, up=V3(1, 0, 0), col='lamp'); b.beam(q + UP * .38, q + UP * .46, .34, .34, up=V3(1, 0, 0), col='iron'); b.beam(q - UP * .04, q, .28, .28, up=V3(1, 0, 0), col='iron'); b.beam(q + UP * .46, q + UP * .66, .03, .03, up=V3(1, 0, 0), col='iron'); b.lamps.append([0., 2.9, .8])
    if b.lod == 0:
        for sx in (-1, 1):
            for sz in (-1, 1): b.beam(q + V3(sx * .125, 0, sz * .125), q + V3(sx * .125, .38, sz * .125), .025, .025, up=V3(1, 0, 0), col='iron')
def gate(b):
    """the way into the village: two log towers and a bridge of timber between them, 21 m of street go through"""
    X, h = 12.6, 7.4
    for sx in (-1, 1):
        S = b.block(sx * X - 1.15, sx * X + 1.15, -1.15, 1.15, -6, 1.5, 'stone'); b.box(sx * X - 1.25, sx * X + 1.25, 1.5, 1.66, -1.25, 1.25, col='mortar')
        S = b.block(sx * X - .95, sx * X + .95, -.95, .95, 1.6, h - .1, 'log'); b.corners(sx * X - .95, sx * X + .95, -.95, .95, 1.6, h - .1, .24)
        for sd in 'fb': b.window(*S[sd][:2], .95, 3.6, 'green')
        b.beam((sx * (X - .8), h - 2.6, 0), (sx * (X - 4.4), h - .1, 0), .26, .30, up=V3(0, 0, 1)); b.beam((sx * (X - .8), h - 1.3, 0), (sx * (X - 2.4), h - .1, 0), .22, .26, up=V3(0, 0, 1))
        S = b.block(sx * X - 1.25, sx * X + 1.25, -1.25, 1.25, h - .1, h + 2.1, 'board'); b.corners(sx * X - 1.25, sx * X + 1.25, -1.25, 1.25, h - .1, h + 2.1, .22)
        for sd in 'fb': b.window(*S[sd][:2], 1.25, h + .45, 'green')
        o1, top, y2 = 1.95, h + 4.9, h + 2.0
        for a in range(4): c, s_ = [(1, 0), (0, -1), (-1, 0), (0, 1)][a]; rot = lambda x, y, z: V3(sx * X + x * c + z * s_, y, -x * s_ + z * c); b.plane(rot(-o1, y2, o1), rot(o1, y2, o1), rot(-.06, top, .06), rot(.06, top, .06), .40, th=.16, g0=False, g1=False)
        b.post(sx * X, 0, top - .2, top + .9, .07, col='iron')
    L = X - 1.2
    for z in (-.72, .72): b.box(-L, L, h - .05, h + .37, z - .16, z + .16, row=0); b.box(-L, L, h + 1.62, h + 1.86, z - .13, z + .13, row=0)
    b.quad((-L, h + .32, -.72), (L, h + .32, -.72), (L, h + .32, .72), (-L, h + .32, .72), (0, 2 * L, 'board', 0, 1.4), .7, sub=(12, 1)); b.quad((-L, h, .72), (L, h, .72), (L, h, -.72), (-L, h, -.72), (0, 2 * L, 'board', 0, 1.4), .5, sub=(12, 1))
    for sz in (-1, 1):
        n = 10
        for i in range(n + 1): x = -L + 2 * L * i / n; b.post(x, sz * .72, h + .3, h + 1.7, .15)
        for i in range(n):
            if abs(i - 4.5) < 3: continue                                                                           # room for the name
            x = -L + 2 * L * i / n; w = 2 * L / n; b.beam((x, h + .42, sz * .72), (x + w, h + 1.58, sz * .72), .09, .12, up=V3(0, 0, 1)); b.beam((x + w, h + .42, sz * .72), (x, h + 1.58, sz * .72), .09, .12, up=V3(0, 0, 1))
    b.gabled(-L, L, -.8, .8, h + 1.85, 36, .7, .0, .48, along='x', purlins=False, g=(False, False))
    for x in (-6.6, 6.6): b.lamps.append([x, h - .55, 0.]); q = V3(x, h - .72, 0); b.beam(q, q + UP * .34, .24, .24, up=V3(1, 0, 0), col='lamp'); b.beam(q + UP * .34, q + UP * .42, .33, .33, up=V3(1, 0, 0), col='iron'); b.beam(q + UP * .42, q + UP * .75, .03, .03, up=V3(1, 0, 0), col='iron')

from things import THINGS, SLIM as THIN
MODELS = dict(lodge=lodge, tower=tower, chalet=chalet, stadel=stadel, row=row, church=church, bridge=bridge, gate=gate, fence=fence, lamp=lamp, **THINGS)

# ---------- light that reaches every corner: rays towards the sky, stopped by the house itself and the snow around it
def openness(b, near, n=28, far=5.):
    rg = np.random.default_rng(4); k = (np.arange(n) + .5) / n; ph = k * n * 2.399963; r = np.sqrt(k); D = np.stack([r * np.cos(ph), r * np.sin(ph), np.sqrt(1 - k)], 1); P, N = np.array(b.P), np.array(b.N); key = np.round(np.c_[P, N], 2); _, one, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); o = np.ones(len(one)); T = BVHTree.FromPolygons([Vector(p) for p in near.P], near.I)
    for q, i in enumerate(one):
        z = N[i]; t = unit(np.cross(z, (0, 1, 0) if abs(z[1]) < .9 else (1, 0, 0))); W = D[:, :1] * t + D[:, 1:2] * np.cross(z, t) + D[:, 2:] * z; p = P[i] + z * .03; s = 0
        for d in W:
            h = T.ray_cast(Vector(p), Vector(d), far); s += 1. if h[0] is None else min(1., h[3] / far) * .35
        o[q] = s / n
    return o[inv]

SLIM = ('fence', 'lamp', *THIN)      # no snow packed against these
def bake(name):
    """one model at all its levels of detail, as bytes"""
    fn = MODELS[name]; near = B(0, 11); fn(near); L, data, at = [], [], 0
    for lod in range(3):
        b = near if lod == 0 else B(lod, 11); fn(b) if lod else None; P, N, U = np.array(b.P), np.array(b.N), np.array(b.U); I = np.array(b.I); A = openness(b, near, 28 if lod == 0 else 16); C = np.array(b.C, 'f8')
        Q = np.c_[np.round(P * 256), np.zeros(len(P))].astype('<i2'); M = np.c_[np.round(np.clip(N, -1, 1) * 127), np.zeros(len(P))].astype('i1'); W = np.round((U - np.floor(U.min(0)[None] * [1, 0])) * 16384).astype('<u2'); K = np.round(np.clip(np.c_[A, C[:, 0] / 2, C[:, 1] / 4, np.full(len(P), name not in SLIM)], 0, 1) * 255).astype('u1')
        raw = np.concatenate([Q.view('u1').reshape(len(P), -1), M.view('u1').reshape(len(P), -1), W.view('u1').reshape(len(P), -1), K], 1); un, inv = np.unique(raw, axis=0, return_inverse=True); I = inv.ravel()[I].astype('<u2'); assert len(un) < 65536      # equal corners become one
        I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]; L.append([at, len(un), len(I) * 3]); q = np.concatenate([un[:, :8].ravel(), un[:, 8:12].ravel(), un[:, 12:16].ravel(), un[:, 16:].ravel(), I.view('u1').ravel()]); q = np.concatenate([q, np.zeros(-len(q) % 4, 'u1')]); data.append(q); at += len(q)
    print(name, 'triangles', [q[2] // 3 for q in L], flush=True); return name, dict(lod=L, lamps=near.lamps, smoke=near.smoke, min=np.min(near.P, 0).round(2).tolist(), max=np.max(near.P, 0).round(2).tolist()), np.concatenate(data).tobytes()

def pack(f):
    import multiprocessing as mp
    head, data, at = {}, [], 0
    with mp.get_context('fork').Pool(4) as pool: R_ = {r[0]: r for r in pool.imap_unordered(bake, list(MODELS))}
    for name in MODELS:
        _, h, d = R_[name]; h['lod'] = [[at + a, n, i] for a, n, i in h['lod']]; head[name] = h; data.append(d); at += len(d)
    j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); raw = np.array([len(j)], '<u4').tobytes() + j + b''.join(data); open(f, 'wb').write(gzip.compress(raw, 9, mtime=0)); print(f, len(raw) // 1024, 'KB raw')

def preview(out, name, lod, tex, view=(1., .55, 1.35), size=(1100, 900), dist=None, sun=(35, 40)):
    """a quick picture in Blender"""
    b = B(lod, 11); MODELS[name](b); A = openness(b, b, 10); bpy.ops.wm.read_factory_settings(use_empty=True); C = bpy.context; sc = C.scene; P = np.array(b.P); me = bpy.data.meshes.new(name); me.from_pydata([(p[0], -p[2], p[1]) for p in P], [], b.I); ob = bpy.data.objects.new(name, me); C.collection.objects.link(ob); print(name, lod, len(b.P), len(b.I))
    uv = me.uv_layers.new(); ca = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.c_[A, [c[0] for c in b.C], [c[1] for c in b.C], np.ones(len(P))].astype('f4').ravel()); U = np.array(b.U); vi = np.zeros(len(me.loops), 'i4'); me.loops.foreach_get('vertex_index', vi); uv.data.foreach_set('uv', np.c_[U[vi, 0], 1 - U[vi, 1]].astype('f4').ravel()); me.normals_split_custom_set_from_vertices([(n[0], -n[2], n[1]) for n in b.N])
    m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; pb = t.nodes['Principled BSDF']; im = t.nodes.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(tex + '/trim_c.webp'); nm = t.nodes.new('ShaderNodeTexImage'); nm.image = bpy.data.images.load(tex + '/trim_n.webp'); nm.image.colorspace_settings.name = 'Non-Color'; at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'c'; sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(at.outputs[0], sp.inputs[0]); mu = t.nodes.new('ShaderNodeVectorMath'); mu.operation = 'SCALE'; t.links.new(im.outputs[0], mu.inputs[0]); t.links.new(sp.outputs[1], mu.inputs['Scale']); t.links.new(mu.outputs[0], pb.inputs['Base Color']); pb.inputs['Roughness'].default_value = .85
    s2 = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(nm.outputs[0], s2.inputs[0]); cb = t.nodes.new('ShaderNodeCombineColor'); t.links.new(s2.outputs[0], cb.inputs[0]); t.links.new(s2.outputs[1], cb.inputs[1]); cb.inputs[2].default_value = 1.; nn = t.nodes.new('ShaderNodeNormalMap'); t.links.new(cb.outputs[0], nn.inputs[1]); t.links.new(nn.outputs[0], pb.inputs['Normal']); t.links.new(im.outputs[0], pb.inputs['Emission Color']); t.links.new(s2.outputs[2], pb.inputs['Emission Strength']); me.materials.append(m)
    gr = bpy.data.meshes.new('g'); gr.from_pydata([(-90, -90, -.0), (90, -90, -.0), (90, 90, .0), (-90, 90, .0)], [], [(0, 1, 2, 3)]); go = bpy.data.objects.new('g', gr); C.collection.objects.link(go); gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.85, .88, .92, 1); gr.materials.append(gm)
    lo, hi = P.min(0), P.max(0); lo[1] = 0; c = (lo + hi) / 2; r = np.linalg.norm(hi - lo) / 2; cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); C.collection.objects.link(cam); sc.camera = cam; v = unit(V3(*view)); d = dist or r * 2.7; e = c + v * d; e[1] = max(e[1], 1.7); cam.data.lens = 50; cam.location = (e[0], -e[2], e[1]); cam.rotation_euler = (Vector((c[0], -c[2], c[1])) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    su = bpy.data.objects.new('S', bpy.data.lights.new('S', 'SUN')); su.data.energy = 4.2; su.data.angle = .01; su.data.color = (1, .93, .82); su.rotation_euler = (math.radians(90 - sun[1]), 0, math.radians(sun[0])); C.collection.objects.link(su); w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.36, .52, .85, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .75
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3; sc.render.resolution_x, sc.render.resolution_y = size; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = -.35; sc.render.filepath = f'{out}/{name}_{lod}.png'; bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    if sys.argv[1] == 'preview': preview(sys.argv[2], sys.argv[4], int(sys.argv[5]), sys.argv[3], tuple(float(x) for x in sys.argv[6].split(',')) if len(sys.argv) > 6 else (1., .55, 1.35))
    else: pack(sys.argv[1])
