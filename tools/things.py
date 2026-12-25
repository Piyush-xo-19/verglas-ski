"""What lies and stands on the runs: straw, timber, ice, a roof to jump from, an arch of rock. Built with the builder of village.py and cut from the same sheet; village.py packs them.
Things that lie along a line (trunk, beam) run along +x from 0; the others stand on y = 0 and face down the hill (+z)."""
import math, random
import numpy as np
from mathutils import Vector, noise
V3 = lambda *a: np.array(a, 'f8'); UP = V3(0, 1, 0); unit = lambda a: a / (np.linalg.norm(a) + 1e-12); N3 = lambda p, k, s=0.: noise.noise(Vector((p[0] * k + s, p[1] * k - s, p[2] * k + s * .37)))
SH = 16.; BEAM = 1.25; CELL = dict(snow=0, end=1, iron=2, red=3, cream=4, green=5, lamp=6, ice=7, brass=8, black=9, straw=10, glass=11, mortar=12)
tri = lambda t: 1 - abs((t % 2) - 1)

def skin(b, P, T, U, tint=1., kind=0, seam=None, N=None):
    """smooth surface. seam: pairs of corners that are one point in space"""
    P = np.asarray(P, 'f8'); T = np.asarray(T)
    if N is None:
        N = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
        for k in range(3): np.add.at(N, T[:, k], f)
        if seam is not None: i, j = seam; q = N[i] + N[j]; N[i] = q; N[j] = q
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    o = b.verts(P, N, [tuple(u) for u in U], (tint, kind)); b.I += [tuple(int(o + i) for i in t) for t in T]

def tube(b, P, R, n, tex='beam', row=0, tint=1., kind=0, rough=0., seed=0., caps='', flute=0., u0=0.):
    """a round limb through the points P with radii R. tex: 'beam' follows the grain, otherwise a small field of the sheet"""
    P = np.asarray(P, 'f8'); m = len(P); R = np.broadcast_to(np.asarray(R, 'f8'), (m,)); D = np.gradient(P, axis=0); D /= np.linalg.norm(D, axis=1, keepdims=True); a = unit(np.cross(D[0], UP if abs(D[0][1]) < .9 else V3(1, 0, 0))); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; Q, U = [], []
    for i in range(m):
        a = unit(a - D[i] * np.dot(a, D[i])); c = np.cross(D[i], a)
        for j in range(n + 1):
            t = 2 * math.pi * (j % n) / n; d = a * math.cos(t) + c * math.sin(t); q = P[i] + d * R[i]; r = R[i] * (1 + rough * N3(q, 1.1 / max(.12, R[i]) * .45, seed) + flute * math.sin(t * 5 + seed + 1.5 * N3(P[i], .8, seed))); Q.append(P[i] + d * r); w = j / n * 2 * math.pi * max(R[i], .05)
            if tex == 'beam': U.append(((u0 + L[i]) / SH, 1 - (BEAM + row * .25 + .02 + .21 * tri(j / n * max(2, round(2 * math.pi * R.max() / .21 / 2) * 2))) / SH))
            else: U.append(((CELL[tex] * 1.25 + .1 + 1.05 * tri(w / 1.05)) / SH, 1 - (.1 + 1.05 * tri(L[i] / 1.05 + seed)) / SH))
    T = [];
    for i in range(m - 1):
        for j in range(n): k = i * (n + 1) + j; T += [(k, k + n + 1, k + 1), (k + 1, k + n + 1, k + n + 2)]
    s = (np.arange(m) * (n + 1), np.arange(m) * (n + 1) + n); Q = np.array(Q)
    if np.dot(np.cross(Q[T[0][1]] - Q[T[0][0]], Q[T[0][2]] - Q[T[0][0]]), Q[T[0][0]] - P[0]) < 0: T = [(x, z, y) for x, y, z in T]
    skin(b, Q, T, U, tint, kind, s)
    for e, i in (('a', 0), ('z', m - 1)):
        if e in caps:
            o = i * (n + 1); nn = -D[i] if e == 'a' else D[i]; k = CELL['end' if tex == 'beam' else tex] * 1.25; ring = Q[o:o + n]; PP = np.r_[[P[i] + nn * .01], ring]; UU = [((k + .625) / SH, 1 - (.625) / SH)] + [((k + .625 + .58 * math.cos(2 * math.pi * j / n)) / SH, 1 - (.625 + .58 * math.sin(2 * math.pi * j / n)) / SH) for j in range(n)]
            TT = [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)]; TT = TT if np.dot(np.cross(PP[TT[0][1]] - PP[0], PP[TT[0][2]] - PP[0]), nn) > 0 else [(x, z, y) for x, y, z in TT]; skin(b, PP, TT, UU, tint, kind, N=np.tile(nn, (n + 1, 1)))

def soft(b, c, h, r, tex='straw', tint=1., div=(5, 3, 3), rough=0., seed=0., kind=0, M=None):
    """a box with rounded, uneven edges. c: middle, h: half its size, r: radius of the edges, M: turn"""
    h = np.asarray(h, 'f8'); c = np.asarray(c, 'f8')
    if b.lod: div = (1, 1, 1) if b.lod == 2 else (2, 1, 1)
    for ax in range(3):
        for sg in (-1, 1):
            i, j = [(2, 1), (0, 2), (0, 1)][ax]; nu, nv = div[i] + (2 if b.lod == 0 else 0), div[j] + (2 if b.lod == 0 else 0); cu = lambda n, q: np.r_[-q, -q + r * .8, np.linspace(-q + r * .8, q - r * .8, n - 1)[1:-1], q - r * .8, q] if b.lod == 0 else np.linspace(-q, q, n + 1); A, B_ = cu(nu, h[i]), cu(nv, h[j]); P, N, U = [], [], []
            for v in B_:
                for u in A: p = np.zeros(3); p[ax] = sg * h[ax]; p[i] = u; p[j] = v; q = np.clip(p, -h + r, h - r); d = unit(p - q); w = q + d * r * (1 if b.lod == 0 else 1.25); w = w + d * rough * N3(w + c, 6., seed) if b.lod == 0 else w; P.append(w); N.append(d); U.append(((CELL[tex] * 1.25 + .06 + min(1.13, u + h[i])) / SH, 1 - (.06 + min(1.13, v + h[j])) / SH))
            w = len(A); T = [t for y in range(len(B_) - 1) for x in range(w - 1) for k in [y * w + x] for t in ((k, k + 1, k + w + 1), (k, k + w + 1, k + w))]; P = np.array(P); N = np.array(N)
            if np.dot(np.cross(P[T[len(T) // 2][1]] - P[T[len(T) // 2][0]], P[T[len(T) // 2][2]] - P[T[len(T) // 2][0]]), N[T[len(T) // 2][0]]) < 0: T = [(x, z, y) for x, y, z in T]
            if M is not None: P, N = P @ M.T, N @ M.T
            skin(b, P + c, T, U, tint, kind, N=N)
turn = lambda a: np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])

# ---------- straw
BW, BH, BD = 1.30, .62, .70
def one(b, c, a=0., seed=0., cap=True):
    """a bale, tied twice"""
    M = turn(a); c = np.asarray(c, 'f8'); soft(b, c, (BW / 2, BH / 2, BD / 2), .07, rough=.035, seed=seed, tint=1. + .1 * math.sin(seed * 5), M=M)
    if b.lod == 0:
        for x in (-.33, .33):
            q = [M @ V3(x, s * (BH / 2 + .012), t * (BD / 2 + .012)) + c for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
            for p0, p1 in zip(q, q[1:]): b.beam(p0, p1, .022, .022, up=M @ V3(1, 0, 0), col='iron', tint=.8, ends=False)
        # stalks that stick out
        for i in range(14): p = V3(b.R.uniform(-.6, .6), b.R.choice((-1, 1)) * BH / 2 * b.R.uniform(.7, 1), b.R.choice((-1, 1)) * BD / 2); e = V3(b.R.uniform(-.2, .2), b.R.uniform(-.1, .2), np.sign(p[2]) * b.R.uniform(.05, .16)); b.beam(M @ p + c, M @ (p + e) + c, .012, .012, col='straw', ends=False, tint=1.3)
    if cap and b.lod < 2: b.ridge(M @ V3(-BW / 2 + .04, BH / 2 - .02, 0) + c, M @ V3(BW / 2 - .04, BH / 2 - .02, 0) + c, BD * .92, .16, gaps=False)
def bale(b): one(b, (0, BH / 2, 0), 0., 1.)
def stack(b):
    """five bales: three below, two on top"""
    for i, (x, y, z, a) in enumerate(((-1.34, 0, .02, .05), (0, 0, -.04, -.04), (1.36, 0, .05, .08), (-.70, 1, .03, -.07), (.68, 1, -.03, .06))): one(b, (x, BH * (y + .5) * .985, z), a, i * 1.7, cap=y == 1 or abs(x) > 1)

# ---------- timber
def splint(b, q, d, l, w, tint=1.5):
    """a splinter of torn wood: thick at its root, a point at its end"""
    d = unit(d); s = unit(np.cross(d, UP if abs(d[1]) < .8 else V3(1, 0, 0))); tube(b, [q - d * .12, q + d * l * .45 + s * w * .25, q + d * l], [w, w * .62, .004], 4 if b.lod == 0 else 3, row=1, tint=tint, u0=float(q[0] * 3 + q[2] * 5) % 9)
def trunk(b):
    """a spruce snapped by the wind, 13 m, its thick broken end at x = 0"""
    m, n = ((27, 11), (10, 7), (4, 5))[b.lod]; x = np.linspace(0, 13, m); P = np.c_[x, .10 * np.sin(x * .5) - .02 * x * 0, .13 * np.sin(x * .37 + 1)]; R = .31 - .0165 * x; tube(b, P, R, n, row=1, rough=.10, seed=3., caps='z', tint=.86)
    r = random.Random(5); at = lambda t: V3(np.interp(t, x, P[:, 0]), np.interp(t, x, P[:, 1]), np.interp(t, x, P[:, 2])); rad = lambda t: .31 - .0165 * t
    # splinters where it broke
    if b.lod < 2:
        for i in range(26 if b.lod == 0 else 8): t = i * 2.399; k = math.sqrt((i + .5) / 26) if b.lod == 0 else .7; d = V3(0, math.cos(t), math.sin(t)); splint(b, at(0) + d * .25 * k + V3(.05, 0, 0), V3(-1, r.uniform(-.10, .10), r.uniform(-.10, .10)) + d * .10, r.uniform(.12, .5) + (.35 if i % 7 == 0 else 0), r.uniform(.045, .085), r.uniform(1.2, 1.9))
    # dead branches, broken off short below, longer towards the top
    for i in range((34, 13, 0)[b.lod]):
        t = 1.4 + 11.2 * (i + r.random()) / (34 if b.lod == 0 else 13); a = r.uniform(-.4, math.pi + .4); l = r.uniform(.25, .7) + .09 * t * r.random(); d = unit(V3(.55 + r.uniform(-.2, .3), math.sin(a), math.cos(a) * 1.1)); q = at(t) + d * rad(t) * .7; s = q + d * l * .55 + V3(0, .04, 0); e = q + d * l + V3(.10, r.uniform(-.12, .05), 0) * l; tube(b, [q, s, e], [.05, .032, .010], 5 if b.lod == 0 else 3, row=1, tint=.75)
        if b.lod == 0 and l > .5: k = q + d * l * .5; g = unit(d + V3(r.uniform(-.6, .8), r.uniform(-.5, .3), r.uniform(-.6, .6))); tube(b, [k, k + g * l * .45], [.022, .006], 3, row=1, tint=.7)
    if b.lod < 2: b.ridge(at(.35) + UP * rad(0) * .86, at(6.4) + UP * rad(6.4) * .84, .40, .20); b.ridge(at(6.6) + UP * rad(6.6) * .84, at(12.7) + UP * rad(12.7) * .8, .27, .14)
def snag(b):
    """the stump it broke from: 2.7 m, splintered, with roots under the snow"""
    n = (12, 8, 5)[b.lod]; y = np.array([-1.2, -.2, .25, 1., 1.8, 2.35]); tube(b, np.c_[y * 0 + .03 * np.sin(y * 2), y, .04 * np.sin(y * 1.3)], [.62, .55, .43, .37, .345, .33], n, row=1, rough=.12, seed=8., tint=.80, caps='z'); r = random.Random(9)
    for i in range((38, 12, 5)[b.lod]): a = i * 2.399; k = math.sqrt((i + .5) / (38, 12, 5)[b.lod]); q = V3(math.cos(a) * .29 * k, 2.28, math.sin(a) * .29 * k); splint(b, q, V3(math.cos(a) * .10 + r.uniform(-.08, .08), 1, math.sin(a) * .10 + r.uniform(-.08, .08)), r.uniform(.10, .42) + (.45 if i % 6 == 1 else 0) + .25 * max(0, math.cos(a)), r.uniform(.045, .09) * (1, 1.6, 2.4)[b.lod], r.uniform(1.2, 1.9))
    for i in range((7, 3, 0)[b.lod]): a = r.uniform(0, 6.28); h = r.uniform(.8, 2.1); d = V3(math.cos(a), .15, math.sin(a)); l = r.uniform(.2, .6); tube(b, [d * .3 + UP * h, d * (.3 + l) + UP * (h + .02)], [.05, .02], 5 if b.lod == 0 else 3, row=1, tint=.75)
    if b.lod < 2: b.lump((.02, .02, .05), (.95, .34, .9), 2.); b.lump((-.05, 2.3, 0), (.30, .20, .28), 5.)
def pile(b):
    """felled logs, stacked across the slope between stakes, 5 m wide"""
    r = random.Random(4); n = (9, 7, 5)[b.lod]
    for row, k in enumerate((4, 3, 2)):
        for i in range(k): z = (i - (k - 1) / 2) * .58; y = .27 + row * .49; o = r.uniform(-.25, .25); R = r.uniform(.25, .29); tube(b, [(-2.6 + o, y, z), (-.8, y + .01, z), (1., y, z), (2.6 + o, y, z)] if b.lod == 0 else [(-2.6 + o, y, z), (2.6 + o, y, z)], R, n, row=1 if r.random() < .7 else 0, rough=.07 if b.lod == 0 else 0, seed=row * 3 + i, caps='az', tint=r.uniform(.8, 1.15), u0=r.uniform(0, 9))
    for x in (-1.9, 1.9):
        for s in (-1, 1): b.beam((x, -.8, s * 1.30), (x, 1.28, s * 1.12), .12, .12, up=V3(1, 0, 0), row=0)
    if b.lod < 2: b.ridge((-2.5, 1.48, -.26), (2.5, 1.48, -.26), .52, .20, gaps=False); b.ridge((-2.4, 1.48, .28), (2.55, 1.48, .28), .50, .17, gaps=False); b.ridge((-2.5, .98, .74), (2.5, .98, .74), .34, .15); b.ridge((-2.5, .98, -.74), (2.5, .98, -.74), .34, .15)
def duck(b):
    """two posts and a painted beam at the height of a chest: 8 m wide, underside at 1.42 m"""
    for s in (-1, 1): b.post(s * 4.15, 0, -1.3, 2.55, .30, row=0); b.beam((s * 4.15, 1.95, 0), (s * 5.1, -.4, 0), .16, .16, up=V3(0, 0, 1), row=0); b.lump((s * 4.15, 2.53, 0), (.26, .28, .26), s * 3.); b.lump((s * 4.2, -.05, 0), (.8, .32, .7), s * 5.)
    b.beam((-4.3, 1.62, .0), (4.3, 1.62, .0), .24, .30, row=1)
    for i in range(10): x = -4. + i * .8; b.quad((x, 1.40, .135), (x + .8, 1.40, .135), (x + .8, 1.86, .135), (x, 1.86, .135), (0, 1, 'beam', 0, .1)) if 0 else [b.beam((x + .02, 1.64, z), (x + .78, 1.64, z), .045, .46, col='red' if i % 2 else 'cream', ends=b.lod == 0) for z in (.145, -.145)]
    if b.lod < 2: b.ridge((-3.98, 1.86, 0), (3.98, 1.86, 0), .32, .20)
    for x in (-3.2, -2.2, 2.2, 3.2): b.beam((x, 2.02, 0), (x, 1.9, 0), .03, .03, up=V3(1, 0, 0), col='iron') if 0 else None
def rail(b):
    """a bay of pole fence that gives way: 2.5 m"""
    r = random.Random(3); tube(b, [(0, -.8, 0), (0, 1.22, .02)], [.075, .065], (8, 5, 3)[b.lod], row=1, caps='z'); 
    for y, s in ((.46, 1), (.92, -1)): tube(b, [(-.15, y + .02, .10 * s), (1.2, y - .01, .10 * s), (2.65, y + .02 * s, .10 * s)], [.055, .06, .048], (7, 5, 3)[b.lod], row=0, caps='az' if b.lod == 0 else '', tint=1.1)
    b.ridge((-.1, .965, -.10), (2.6, .965, -.10), .11, .10) if b.lod < 2 else None; b.lump((0, 1.2, .02), (.12, .15, .12), 2.)
def gallery(b):
    """one bay, 4 m along z, of a timber gallery that lets avalanches pass over: 9.6 m wide inside, a stone wall at x = -5, posts at x = +5"""
    r = b.R; W = 5.0; yh, yv = 5.5, 4.5; f = lambda x: yh + (yv - yh) * (x + W) / (2 * W)
    b.wall((-W, 0, 4), (0, 0, -1), 4, -3.2, yh - .1, 'stone', tint=.95) if 0 else b.wall((-W, 0, 0), (0, 0, 1), 4, -3.2, yh - .1, 'stone', tint=.95) if 0 else None
    b.quad((-W, -3.2, 4), (-W, -3.2, 0), (-W, yh - .1, 0), (-W, yh - .1, 4), (r.random() * 9, 0, 'stone', 0, 3)) if 0 else None
    for y0, y1 in ((-3., 0.), (0., 3.), (3., yh)): b.quad((-W, y0, 4), (-W, y0, 0), (-W, y1, 0), (-W, y1, 4), (2.3 + y0, 6.3 + y0, 'stone', 0, y1 - y0), sub=(3, 2))
    b.post(-W + .18, 0, -.5, f(-W + .18), .30, row=0); b.post(W, 0, -3., f(W) - .1, .34, row=0); b.beam((-W, f(-W) - .28, 0), (W + 1.2, f(W + 1.2) - .28, 0), .30, .42, row=0); b.beam((W, f(W) - .62, 0), (W, f(W) - .62, 4), .24, .30, row=1)
    b.beam((W, 2.7, 0), (2.9, f(2.9) - .5, 0), .20, .22, row=0); b.beam((-W + .2, 3.2, 0), (-2.9, f(-2.9) - .5, 0), .20, .22, row=0); b.beam((W, 2.9, 0), (W, f(W) - .6, 1.5), .16, .16, up=V3(1, 0, 0), row=0); b.beam((W, 2.9, 4), (W, f(W) - .6, 2.5), .16, .16, up=V3(1, 0, 0), row=0)
    if b.lod < 2:
        for z in (1.33, 2.66): b.beam((-W, f(-W) - .18, z), (W + 1.2, f(W + 1.2) - .18, z), .16, .22, row=1)
        for y in (.62, 1.12): b.beam((W + .02, y, 0), (W + .02, y, 4), .10, .18, row=1, tint=1.1)
        b.ridge((W + .02, 1.2, .1), (W + .02, 1.2, 3.9), .13, .12)
    a, c = V3(-W - .3, f(-W - .3), 0), V3(W + 1.5, f(W + 1.5), 0); z = V3(0, 0, 4); w = np.linalg.norm(c - a)
    for k in range(4): p, q = a + (c - a) * k / 4, a + (c - a) * (k + 1) / 4; b.quad(p + z, p, q, q + z, (3 * k % 11, 3 * k % 11 + 4, 'board', .02, 2.98), .72, sub=(2, 2))
    b.quad(c - UP * .06, c + z - UP * .06, c + z + UP * .10, c + UP * .10, (0, 4, 'beam', 0, .25))
    # deep snow on the roof; on the hill side it runs down to the ground
    nz = (9, 4, 1)[b.lod]; X = (-13.5, -11.5, -9.5, -7.5, -5.6, -3, 0, 3, 5.2, 6.2, 6.62, 6.74, 6.55) if b.lod == 0 else (-13.5, -9.5, -5.6, 0, 5.2, 6.6, 6.55); Hh = (-1.3, .1, 1.9, 3.95, 5.9, 6.28, 6.02, 5.72, 5.46, 5.25, 4.98, 4.70, 4.42) if b.lod == 0 else (-1.3, 1.9, 5.9, 6.02, 5.46, 5.1, 4.42); P = []
    for i in range(nz + 1):
        for x, h in zip(X, Hh): zz = 4 * i / nz; e = 1 if x > -13 else 0; q = .14 * N3((x * .5, 0, math.sin(zz / 4 * 2 * math.pi) * .9), 1.) + .07 * N3((x, 3, math.cos(zz / 4 * 2 * math.pi)), 1.7); P.append((x + (.16 * q * 6 if x > 6 else 0), h + q * e, zz))
    m = len(X); b.smooth(np.array(P), [t for i in range(nz) for k in range(m - 1) for c in [i * m + k] for t in ((c, c + m + 1, c + 1), (c, c + m, c + m + 1))])
    if b.lod == 0:
        for i in range(9): zc = .25 + i * .44; l = r.uniform(.2, .75); tube(b, [(6.60, 4.52, zc), (6.61, 4.52 - l * .5, zc), (6.60, 4.52 - l, zc)], [.05, .03, .004], 5, 'ice', kind=2, tint=1.)
PX = (-13.5, -11.5, -9.5, -7.5, -5.6, -3, 0, 3, 5.2, 6.2, 6.62); PH = (-1.3, .1, 1.9, 3.95, 5.9, 6.28, 6.02, 5.72, 5.46, 5.25, 4.98)
def portal(b, e=1):
    """the mouth of the gallery: squared timbers, a painted board, a lamp on each side. Stands at z = 0 and looks uphill (-z); e = -1: the lower end, which looks downhill"""
    W = 5.0
    for x, y in ((-W, 5.35), (W, 4.45)): b.post(x + (.2 if x < 0 else 0), -.28 * e, -3, y, .46, row=0)
    b.beam((-W - .2, 5.02, -.30 * e), (W + .9, 4.10, -.30 * e), .42, .56, row=0)
    for i in range(12): x = -4.8 + i * .8; y = 4.99 - (x + W) * .0885; b.beam((x + .02, y, -.55 * e), (x + .78, y - .07, -.55 * e), .05, .40, col='red' if i % 2 else 'cream', ends=b.lod == 0)
    for x in (-W + .75, W - .55): q = V3(x, 3.6 if x < 0 else 3.0, -.62 * e); b.beam(q, q + UP * .40, .25, .25, up=V3(1, 0, 0), col='lamp'); b.beam(q + UP * .40, q + UP * .48, .36, .36, up=V3(1, 0, 0), col='iron'); b.beam(q - UP * .04, q, .30, .30, up=V3(1, 0, 0), col='iron'); b.beam(q + UP * .48, q + UP * .95, .03, .03, up=V3(1, 0, 0), col='iron'); b.lamps.append([round(float(v), 2) for v in q + UP * .2])
    # the snow over it ends in a rounded brow
    ez = [math.sin(0) * .9 * .5, math.sin(4 / 4 * 2 * math.pi) * .9 * .5]; c1 = V3(0, 0, 1); P = []; K = ((0, .0), (.30, .06), (.55, .28), (.62, .62), (.52, 1.)) if b.lod == 0 else ((0, 0), (.5, .2), (.5, 1.)); xs = sorted(set(list(PX) + [x + .9 for x in PX[:-2]])) if b.lod == 0 else PX
    for x in xs:
        top = float(np.interp(x, PX, PH)) + (.14 * N3((x * .5, 0, 0), 1.) + .07 * N3((x, 3, math.cos(0)), 1.7) if x > -13 else 0); lo = 5.62 - (x + W) * .0885 - .30 if x > -5.35 else -3.4
        for d, k in K: P.append((x, top - k * (top - lo), -(d + .10 * N3((x, k * 3, e), .8) * (d > 0)) * e))
    m = len(K); T = [t for i in range(len(xs) - 1) for k in range(m - 1) for c in [i * m + k] for t in ((c, c + 1, c + m + 1), (c, c + m + 1, c + m))]; b.smooth(np.array(P), T if e < 0 else [(x, z, y) for x, y, z in T])
    b.lump((-W - .4, .1, -.4 * e), (1.3, 1.0, 1.2), 3.); b.lump((W + .3, .0, -.4 * e), (1.0, .7, 1.0), 6.)
def mouth(b): portal(b, -1)
def barn(b):
    """a hay barn dug into the slope: its roof goes on where the hill above it stops, a little less steep. 11 m wide, from z = -5 (buried) to the open front at z = 4.6"""
    X = 5.5; h = lambda z: 3.6 - .12 * z; S = {'f': ((-X, 0, 4.4), (1, 0, 0), 2 * X), 'r': ((X, 0, 4.4), (0, 0, -1), 9.6), 'l': ((-X, 0, -5.2), (0, 0, 1), 9.6)}; hf = h(4.4) - .12
    for k in 'frl': o, d, w = S[k]; b.wall(o, d, w, -4., .95, 'stone'); b.wall(o, d, w, .95, hf if k == 'f' else 2.9, 'board' if k == 'f' else 'log')
    for s, q in ((1, ((X, 4.4), (X, -5.2))), (-1, ((-X, -5.2), (-X, 4.4)))): (x0, z0), (x1, z1) = q; b.quad((x0, 2.9, z0), (x1, 2.9, z1), (x1, h(z1) - .1, z1), (x0, h(z0) - .1, z0), (2, 11.6, 'log', .5, 1.6), sub=(5, 1))
    o, d, w = S['f']; b.window(o, d, X - .66, .98, 'door', sill=False); b.window(o, d, X + .66, .98, 'door', sill=False); b.window(o, d, 2.2, 1.35, 'redlit'); b.window(o, d, 2 * X - 2.2, 1.35, 'redlit'); b.lantern(o, d, X - 1.75, 2.15)
    for x in np.linspace(-X + .12, X - .12, 5): b.post(x, 4.46, .9, hf, .22, row=0) if abs(x) > 1 else None
    b.beam((-X - .7, h(4.95) - .16, 4.95), (X + .7, h(4.95) - .16, 4.95), .26, .30, row=0)
    for x in np.linspace(-X + .1, X - .1, 7): b.beam((x, h(-4) - .14, -4), (x, h(5.2) - .14, 5.2), .16, .24, row=1) if b.lod < 2 else None
    e, r = h(5.3) - .02, h(-4.5) - .02; b.quad((X + .7, e, 5.3), (-X - .7, e, 5.3), (-X - .7, r, -4.5), (X + .7, r, -4.5), (0, 12.4, 'board', 0, 3), .7, sub=(6, 4)); b.quad((-X - .7, e, 5.32), (X + .7, e, 5.32), (X + .7, e + .22, 5.32), (-X - .7, e + .22, 5.32), (0, 12.4, 'beam', 0, .25))
    for s in (1, -1): q = [(s * (X + .7), e, 5.3), (s * (X + .7), r, -4.5), (s * (X + .7), r + .22, -4.5), (s * (X + .7), e + .22, 5.3)]; b.quad(*(q if s > 0 else [q[1], q[0], q[3], q[2]]), (0, 9.8, 'beam', 0, .25))
    # the snow on it: a flat quilt with a lip
    nx, nz = ((22, 14), (9, 5), (3, 2))[b.lod]; P = []; Zz = list(np.linspace(-8, 4.4, nz - 2)) + [4.9, 5.25, 5.42, 5.46] if b.lod < 2 else [-8, 5.1, 5.4]; Xx = [-X - 1.04, -X - 1.0, -X - .8, -X - .45] + list(np.linspace(-X + .1, X - .1, nx - 6)) + [X + .45, X + .8, X + 1.0, X + 1.04] if b.lod < 2 else [-X - 1, -X - .6, X + .6, X + 1]
    for zz in Zz:
        for x in Xx: ex = np.clip((abs(x) - X - .1) / .94, 0, 1); ez = np.clip((zz - 4.5) / .96, 0, 1); k = min(1, math.hypot(ex, ez)); q = .07 * N3((x, 0, zz), .5) + .03 * N3((x, 0, zz), 1.7); P.append((x, h(zz) + .55 + q * (1 - k) - .62 * (1 - math.sqrt(max(0, 1 - k ** 3))), zz + (.14 * N3((x, 0, 0), .9) if zz > 4.7 else 0)))
    m = len(Xx); b.smooth(np.array(P), [t for i in range(len(Zz) - 1) for k in range(m - 1) for c in [i * m + k] for t in ((c, c + m + 1, c + 1), (c, c + m, c + m + 1))])
    for s in (-1, 1):
        x = s * (X + .30); y = h(4.6); b.beam((x, y, 4.6), (x, y + 2.6, 4.6), .07, .07, up=V3(1, 0, 0), col='red')
        for k in (-1, 1): q = [V3(x + .02 + u, y + v, 4.6 + k * .012) for u, v in ((0, 1.92), (.95, 2.0), (.95, 2.42), (0, 2.58))]; b.cell(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), 'red')
    if b.lod == 0:
        for i in range(17): x = -X - .4 + i * .70 + b.R.uniform(-.15, .15); l = b.R.uniform(.2, .8); y = h(5.3) + .02; tube(b, [(x, y, 5.34), (x, y - l * .5, 5.35), (x, y - l, 5.34)], [.05, .03, .004], 5, 'ice', kind=2)
# ---------- ice
def spire(b, x, z, r, h, seed, n=10, m=9, lean=(0, 0)):
    n = max(5, n - 3 * b.lod); m = max(3, m - 3 * b.lod); t = np.linspace(0, 1, m) ** .9; P = np.c_[x + lean[0] * t ** 1.5 * h, -.7 + (h + .7) * t, z + lean[1] * t ** 1.5 * h]; R = r * (1.25 * (1 - t) ** 1.6 + .62 * (1 - t ** 3) * (1 + .22 * np.sin(t * 9 + seed)) + .04); tube(b, P, R, n, 'ice', kind=2, rough=.34, seed=seed, flute=.09)
def pillar(b):
    """a column of blue ice with smaller ones grown against it, 4 m"""
    spire(b, 0, 0, .78, 4.1, 1., 13, 13, (.03, .02)); spire(b, .85, .25, .42, 2.3, 4., 9, 8, (.06, 0)); spire(b, -.72, -.3, .36, 1.6, 7., 8, 7, (-.08, .03)); spire(b, .1, .85, .30, 1.1, 9., 8, 6)
    b.lump((0, -.10, 0), (1.55, .42, 1.45), 3.); b.lump((.02, 3.55, 0), (.30, .5, .28), 4.) if b.lod < 2 else None; b.lump((.93, 1.85, .25), (.2, .3, .2), 4.) if b.lod < 1 else None
def spikes(b):
    """knee- to chest-high ice that bursts"""
    r = random.Random(6)
    for i in range(7): a = i * 2.4; d = .18 + .11 * i; spire(b, math.cos(a) * d, math.sin(a) * d * .7, r.uniform(.12, .24), r.uniform(.55, 1.45) * (1 - i * .06), i * 3.1, 8, 6, (math.cos(a) * .12, math.sin(a) * .1))
    b.lump((0, -.08, 0), (1.1, .26, .85), 7.)
# ---------- rock, painted in the game like every other rock on the mountain
def block(q, k, s):
    """rock splits into blocks: every block stands out by its own amount"""
    p = noise.voronoi(Vector((q[0] * k + s, q[1] * k * 1.35, q[2] * k - s)))[1][0]; return N3((p[0], p[1], p[2]), 1.73, 4.2)
def rock(b, P, R, n, seed, amp=1., flat=1.):
    """a limb of rock: big shoulders, cracks, ledges. flat: how much deeper than wide"""
    P = np.asarray(P, 'f8'); m = len(P); D = np.gradient(P, axis=0); D /= np.linalg.norm(D, axis=1, keepdims=True); a = V3(0, 0, 1); Q = []
    for i in range(m):
        a = unit(a - D[i] * np.dot(a, D[i])); c = np.cross(D[i], a)
        for j in range(n):
            t = 2 * math.pi * j / n; d = a * math.cos(t) * flat + c * math.sin(t); q = P[i] + d * R[i]; w = q[1] * 1.15 + 2.2 * N3(q, .13, seed + 9); led = (w - math.floor(w)); led = .22 * (min(1, led * 3.2) - .5)
            Q.append(P[i] + d * (R[i] + amp * (1.05 * N3(q, .17, seed) + 1.25 * block(q, .30, seed) + .55 * block(q, .72, seed + 7) - .30 * abs(N3(q, .8, seed + 6)) + led) * min(1., R[i] / 1.4)))
    T = [t for i in range(m - 1) for j in range(n) for k, l in [(i * n + j, i * n + (j + 1) % n)] for t in ((k, l, k + n), (l, l + n, k + n))]; Q = np.array(Q)
    if np.dot(np.cross(Q[T[0][1]] - Q[T[0][0]], Q[T[0][2]] - Q[T[0][0]]), Q[T[0][0]] - P[0]) < 0: T = [(x, z, y) for x, y, z in T]
    skin(b, Q, T, [(.5, .5)] * len(Q))
def arch(b):
    """a bridge of rock over the couloir: 25 m clear between its feet, 9 m of air under it"""
    m, n = ((58, 22), (30, 13), (15, 8))[b.lod]; t = np.linspace(-.42, math.pi + .42, m); s = np.abs(np.cos(t)); P = np.c_[(15.6 + 1.2 * np.cos(t * 2)) * np.cos(t), 11.2 * np.sin(t) - .4 + 1.1 * np.sin(t * 2.0) + .5 * np.sin(t * 5), .9 * np.sin(t * 3.1 + 1)]; rock(b, P, 1.75 + 2.2 * s ** 2.2 + .35 * np.sin(t * 4), n, 4., 1.0, 1.45)
def crag(b):
    """a tower of rock beside the run, 9 m"""
    m, n = ((20, 20), (11, 12), (6, 7))[b.lod]; t = np.linspace(0, 1, m); P = np.c_[.7 * np.sin(t * 2.6), -3 + 12 * t, .5 * np.sin(t * 4 + 1)]; rock(b, P, np.where(t < .999, (3.3 * (1 - t ** 2.6) ** .55 + .25), .02), n, 11., 1.05, .85)
# ---------- machines and the clutter of the street
def ring(b, c, d, r0, r1, l, col, n=16, tint=1.):
    """a short pipe about the axis d"""
    n = max(6, n - 5 * b.lod); c, d = np.asarray(c, 'f8'), unit(np.asarray(d, 'f8')); tube(b, [c, c + d * l], [r1, r1], n, col, tint=tint)
    a = unit(np.cross(d, UP)); e = np.cross(d, a); P, U, T, k = [], [], [], CELL[col] * 1.25
    for j in range(n + 1):
        t = 2 * math.pi * j / n; q = a * math.cos(t) + e * math.sin(t)
        for y, r in ((l, r1), (l, r0), (l * .3, r0 * .92)): P.append(c + d * y + q * r); U.append(((k + .1 + tri(j / n * 6)) / SH, 1 - (.2 + y * .3) / SH))
    for j in range(n):
        for i in range(2): o = j * 3 + i; T += [(o, o + 1, o + 4), (o, o + 4, o + 3)]
    P = np.array(P); f = np.cross(P[T[0][1]] - P[T[0][0]], P[T[0][2]] - P[T[0][0]]); T = T if np.dot(f, d) > 0 else [(x, z, y) for x, y, z in T]; skin(b, P, T, U, tint)
def cannon(b):
    """a snow gun on its mast, blowing down the hill"""
    b.beam((0, -1.2, 0), (0, 2.35, 0), .22, .22, up=V3(1, 0, 0), col='iron'); d = unit(V3(0, .34, 1)); c = V3(0, 2.75, -.45); ring(b, c, d, .47, .56, 1.25, 'red', 18); ring(b, c + d * 1.22, d, .47, .62, .16, 'cream', 18); ring(b, c - d * .10, d, .30, .50, .14, 'iron', 18)
    n = max(6, 16 - 5 * b.lod); a = unit(np.cross(d, UP)); e = np.cross(d, a); q = c + d * .35; P = np.array([q] + [q + (a * math.cos(2 * math.pi * j / n) + e * math.sin(2 * math.pi * j / n)) * .47 for j in range(n)]); skin(b, P, [(0, 1 + (j + 1) % n, 1 + j) if np.dot(np.cross(P[1 + (j + 1) % n] - P[0], P[1 + j] - P[0]), d) > 0 else (0, 1 + j, 1 + (j + 1) % n) for j in range(n)], [((CELL['black'] * 1.25 + .6) / SH, 1 - .6 / SH)] * (n + 1), N=np.tile(d, (n + 1, 1)))
    if b.lod == 0:
        for i in range(7): t = 2 * math.pi * i / 7; b.beam(q + d * .06, q + d * .06 + (a * math.cos(t) + e * math.sin(t)) * .45, .02, .16, up=d + .5 * (e * math.cos(t) - a * math.sin(t)), col='iron', ends=False)
        for i in range(12): t = 2 * math.pi * i / 12; v = a * math.cos(t) + e * math.sin(t); b.beam(c + d * 1.36 + v * .545, c + d * 1.44 + v * .53, .05, .05, col='brass')
    b.box(-.30, .30, 1.35, 2.05, -.42, -.12, col='cream'); b.box(-.22, .22, 1.45, 1.75, -.44, -.42, col='iron') if b.lod < 2 else None; b.beam((0, 2.3, 0), (0, 2.62, 0), .5, .16, up=V3(0, 0, 1), col='iron')
    for s in (-1, 1): b.beam((s * .62, -.6, -.55), (0, .75, 0), .10, .10, col='iron'); b.beam((s * .62, -.6, .6), (0, .75, 0), .10, .10, col='iron')
    if b.lod < 2: tube(b, [(.15, 1.3, -.3), (.5, .5, -.8), (.9, .10, -1.5), (1.3, .06, -2.6)], .05, 6 if b.lod == 0 else 4, 'black'); b.lump((0, 0, 0), (1.1, .5, 1.0), 3.); b.lump(c + d * .55 + UP * .42, (.42, .20, .5), 8.)
def barrel(b):
    y = np.array([0, .12, .32, .52, .72, .84]); n = (14, 8, 6)[b.lod]; tube(b, np.c_[y * 0, y, y * 0], [.27, .30, .335, .335, .30, .27], n, row=0, caps='z', tint=1.1)
    if b.lod < 2:
        for q, r in ((.10, .300), (.27, .333), (.57, .333), (.74, .300)): tube(b, [(0, q, 0), (0, q + .05, 0)], [r + .006, r + .006], n, 'iron')
        b.lump((0, .82, 0), (.29, .16, .29), 2.)
def bench(b):
    b.beam((-.95, .46, 0), (.95, .46, 0), .36, .07, row=1, tint=1.1); b.beam((-.95, .80, -.20), (.95, .80, -.20), .05, .22, row=1, tint=1.1)
    for s in (-.75, .75): b.post(s, -.18, -.3, .9, .08, row=0); b.post(s, .12, -.3, .43, .08, row=0)
    if b.lod < 2: b.ridge((-.9, .49, .0), (.9, .49, .0), .30, .13)
def rack(b):
    """skis leaning in their rack outside the inn"""
    b.beam((-1.25, 1.02, 0), (1.25, 1.02, 0), .08, .10, row=0); b.beam((-1.25, .42, .10), (1.25, .42, .10), .08, .10, row=0)
    for s in (-1.2, 1.2): b.post(s, 0, -.3, 1.1, .10, row=0)
    r = random.Random(2); C_ = ['red', 'cream', 'green', 'black', 'brass', 'red', 'cream']
    for i in range(7):
        x = -1.02 + i * .34; h = r.uniform(1.55, 1.85); t = r.uniform(-.05, .05)
        for q in (0, .025) if b.lod == 0 else (0,): p0, p1 = V3(x, .02, .34 + q), V3(x + t, h * .93, -.02 + q); b.beam(p0, p1, .085, .016, up=V3(0, .2, 1), col=C_[i], tint=1.05); b.beam(p1, p1 + V3(t * .1, h * .07, .05), .075, .014, up=V3(0, .2, 1), col=C_[i]) if b.lod == 0 else None
        if b.lod == 0: m = V3(x + t * .45, h * .40, .20); b.beam(m, m + V3(0, .22, -.09), .07, .07, up=V3(0, .2, 1), col='iron'); b.beam((x + .12, .0, .36), (x + .12 + t, 1.2, -.0), .016, .016, col='iron')
    if b.lod < 2: b.ridge((-1.2, 1.07, 0), (1.2, 1.07, 0), .09, .07); b.lump((0, -.06, .2), (1.6, .22, .6), 4.)
def wood(b):
    """split firewood under its own roof of snow, 2.4 m"""
    r = random.Random(8); b.box(-1.2, 1.2, .0, 1.18, -.26, .22, strip='board', row=0, tint=.35) if 0 else None
    for s in (-1.24, 1.24): b.post(s, -.2, -.2, 1.42, .09, row=0); b.post(s, .2, -.2, 1.30, .09, row=0)
    nx, ny = (13, 7) if b.lod == 0 else (7, 4) if b.lod == 1 else (3, 2)
    for j in range(ny):
        for i in range(nx): w, h = 2.38 / nx, 1.18 / ny; x = -1.19 + (i + .5) * w + (w * .25 if j % 2 else -w * .25) * (0 < i < nx - 1); y = .04 + (j + .5) * h; z = .22 + r.uniform(-.03, .06); q = w * .47, h * .48; b.cell((x - q[0], y - q[1], z), (x + q[0], y - q[1], z), (x + q[0] * .9, y + q[1], z), (x - q[0] * .9, y + q[1], z), 'end', r.uniform(.8, 1.35), box=(.15, .85, .15, .85))
    b.quad((1.19, 0, .2), (1.19, 0, -.25), (1.19, 1.2, -.25), (1.19, 1.2, .2), (0, .5, 'log', 0, 1.2), .8); b.quad((-1.19, 0, -.25), (-1.19, 0, .2), (-1.19, 1.2, .2), (-1.19, 1.2, -.25), (3, 3.5, 'log', 0, 1.2), .8); b.quad((1.19, 0, -.25), (-1.19, 0, -.25), (-1.19, 1.2, -.25), (1.19, 1.2, -.25), (5, 7.4, 'log', 0, 1.2), .8); b.quad((-1.19, 1.17, .2), (1.19, 1.17, .2), (1.19, 1.17, -.25), (-1.19, 1.17, -.25), (5, 7.4, 'log', 0, .5), .6)
    b.beam((-1.45, 1.40, -.02), (1.45, 1.40, -.02), .74, .05, up=V3(0, 1, .13), row=1); b.ridge((-1.42, 1.43, -.02), (1.42, 1.43, -.02), .74, .30, gaps=False) if b.lod < 2 else b.beam((-1.42, 1.52, -.02), (1.42, 1.52, -.02), .7, .2, col='snow')
def sledge(b):
    """a horn sledge loaded with straw"""
    for s in (-.48, .48): tube(b, [(s, .05, 1.25), (s, .05, -.2), (s, .08, -.9), (s, .42, -1.30), (s, 1.0, -1.38)], .045, (7, 5, 3)[b.lod], row=0, caps='az'); [b.post(s, z, .05, .42, .07, row=0) for z in (-.6, .2, 1.)]
    for z in (-.6, .2, 1.): b.beam((-.58, .42, z), (.58, .42, z), .09, .09, row=0)
    one(b, (0, .46 + BH / 2, -.30), 0, 2., cap=False); one(b, (.02, .46 + BH / 2, .50), .05, 4., cap=False); one(b, (0, .46 + BH * 1.48, .10), -.1, 6.)
# ---------- what is left when something bursts
def lick(b):
    """a wisp of straw"""
    r = random.Random(3)
    for i in range(12 if b.lod == 0 else 4): c = V3(r.gauss(0, .06), r.gauss(0, .03), r.gauss(0, .06)); d = unit(V3(r.gauss(0, 1), r.gauss(0, .35), r.gauss(0, 1))) * r.uniform(.10, .24); b.beam(c - d, c + d, .010, .010, col='straw', ends=False, tint=1.5)
    soft(b, (0, 0, 0), (.09, .05, .07), .03, tint=1.1, div=(1, 1, 1), rough=.02)
def plank(b): b.beam((-.55, 0, 0), (.50, 0, 0), .15, .05, row=1, tint=1.15); b.beam((.45, 0, .03), (.74, .01, .05), .06, .03, row=1, tint=1.35); b.beam((.45, 0, -.04), (.62, 0, -.06), .05, .03, row=1, tint=1.35)
def shard(b): tube(b, [(-.16, 0, 0), (-.02, .03, .02), (.18, 0, 0)], [.05, .11, .02], 5, 'ice', kind=2, rough=.5, seed=2., caps='az')
def bell(b):
    """a cowbell on its strap; hangs from y = 0"""
    b.beam((0, 0, 0), (0, -.16, 0), .05, .02, up=V3(0, 0, 1), col='red'); tube(b, [(0, -.15, 0), (0, -.20, 0), (0, -.38, 0), (0, -.43, 0)], [.05, .085, .12, .14], (12, 8, 5)[b.lod], 'brass', tint=1.15); b.beam((0, -.36, 0), (0, -.47, 0), .035, .035, up=V3(1, 0, 0), col='iron')

THINGS = dict(bale=bale, stack=stack, trunk=trunk, snag=snag, pile=pile, duck=duck, rail=rail, gallery=gallery, portal=portal, mouth=mouth, barn=barn, arch=arch, crag=crag, pillar=pillar, spikes=spikes, cannon=cannon, barrel=barrel, bench=bench, rack=rack, wood=wood, sledge=sledge, lick=lick, plank=plank, shard=shard, bell=bell)
SLIM = ('trunk', 'snag', 'pile', 'duck', 'rail', 'portal', 'mouth', 'arch', 'crag', 'pillar', 'spikes', 'cannon', 'barrel', 'bench', 'rack', 'wood', 'sledge', 'bale', 'stack', 'lick', 'plank', 'shard', 'bell')
