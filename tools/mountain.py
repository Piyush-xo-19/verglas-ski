"""Builds the whole massif offline: far range (48 km), playable face (2 x 4 km @ 2 m), pistes, jumps, forest.
usage: python mountain.py out_dir [preview.png]"""
import sys, os, json, gzip, math
import numpy as np
from scipy import ndimage as nd
from scipy.interpolate import CubicSpline
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True); rng = np.random.default_rng(77)
ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
_G = rng.random((256, 256)) * 2 * np.pi; GX, GY = np.cos(_G), np.sin(_G)
def pn(x, y):
    """gradient noise with analytic derivatives"""
    i, j = np.floor(x).astype(int), np.floor(y).astype(int); u, v = x - i, y - j
    s = lambda t: t * t * t * (t * (t * 6 - 15) + 10); ds = lambda t: 30 * t * t * (t * (t - 2) + 1)
    def c(a, b): g = (i + a) & 255, (j + b) & 255; return GX[g], GY[g], GX[g] * (u - a) + GY[g] * (v - b)
    a, b, c_, d = c(0, 0), c(1, 0), c(0, 1), c(1, 1); su, sv, du, dv = s(u), s(v), ds(u), ds(v)
    k0, k1, k2, k3 = a[2], b[2] - a[2], c_[2] - a[2], a[2] - b[2] - c_[2] + d[2]
    n = k0 + su * k1 + sv * k2 + su * sv * k3
    f = lambda q: a[q] + su * (b[q] - a[q]) + sv * (c_[q] - a[q]) + su * sv * (a[q] - b[q] - c_[q] + d[q])
    return n * 1.5, (f(0) + du * (k1 + sv * k3)) * 1.5, (f(1) + dv * (k2 + su * k3)) * 1.5
def eroded(x, y, f, octs, ridge=0., k=1.):
    """fbm whose octaves fade on steep ground (reads as glacial erosion)"""
    r = 0; dx = dy = 0; a = 1.; ca, sa = math.cos(.65), math.sin(.65); x, y = x * f, y * f; amp = 0; ang = 0.
    for o in range(octs):
        n, gx, gy = pn(x + o * 19.7, y - o * 7.3)
        c, s = math.cos(ang), math.sin(ang); wx, wy = gx * c + gy * s, -gx * s + gy * c
        if ridge: q = 1 - np.sqrt(n * n + .0009) * 2; sg = -2 * np.tanh(n * 7); n_ = (1 - ridge) * n + ridge * (q - .4); wx = wx * ((1 - ridge) + ridge * sg); wy = wy * ((1 - ridge) + ridge * sg)
        else: n_ = n
        dx = dx + wx * .5; dy = dy + wy * .5
        r = r + a * n_ / (1 + k * (dx * dx + dy * dy)); amp += a; a *= .5
        x, y = 2.03 * (x * ca + y * sa), 2.03 * (-x * sa + y * ca); ang -= .65
    return r / amp
def peaks(x, y, f, octs, off=.96, gain=2.1, lac=2.07):
    """ridged multifractal: knife-edge aretes"""
    r = 0; w = 1.; a = 1.; tot = 0; ca, sa = math.cos(.5), math.sin(.5); x, y = x * f, y * f
    for o in range(octs):
        n = pn(x + 31.7 * o, y + 11.3 * o)[0]; q = np.clip(off - np.sqrt(n * n + .0004) * 1.25, 0, None) ** 2; q = q * w; w = np.clip(q * gain, 0, 1); r = r + q * a; tot += a; a *= .47; x, y = lac * (x * ca + y * sa), lac * (-x * sa + y * ca)
    return r / tot
def thermal(h, cell, talus, it, rate=.22):
    for _ in range(it):
        d = np.zeros_like(h)
        for ax in (0, 1):
            g = np.diff(h, axis=ax); e = np.sign(g) * np.maximum(np.abs(g) - talus * cell, 0) * rate
            a = [slice(None)] * 2; b = a[:]; a[ax] = slice(None, -1); b[ax] = slice(1, None); d[tuple(a)] += e; d[tuple(b)] -= e
        h = h + d
    return h
def hydro(h, cell, it, seed=1, kc=.5, ks=.16, kd=.10, rain=.012, evap=.03, dt=.05):
    """grid pipe-model hydraulic erosion"""
    b = h.copy() / cell; w = np.zeros_like(b); s = np.zeros_like(b); F = [np.zeros_like(b) for _ in range(4)]; r = np.random.default_rng(seed)
    sh = [(0, 1), (0, -1), (1, 1), (1, -1)]
    pr = .6 + .8 * nd.gaussian_filter(r.random(b.shape), 6)
    for n in range(it):
        w += dt * rain * pr; H = b + w
        for i, (ax, st) in enumerate(sh): F[i] = np.maximum(0, F[i] * .995 + dt * 9.8 * (H - np.roll(H, st, ax)))
        tot = sum(F); K = np.minimum(1, w / (tot * dt + 1e-9)); F = [f * K for f in F]
        inn = np.roll(F[0], -1, 0) + np.roll(F[1], 1, 0) + np.roll(F[2], -1, 1) + np.roll(F[3], 1, 1); w2 = np.maximum(w + dt * (inn - sum(F)), 0); wm = (w + w2) / 2 + 1e-5
        vy = (np.roll(F[1], 1, 0) - F[0] + F[1] - np.roll(F[0], -1, 0)) / 2 / wm; vx = (np.roll(F[3], 1, 1) - F[2] + F[3] - np.roll(F[2], -1, 1)) / 2 / wm
        sp = np.minimum(np.hypot(vx, vy), 3.); gy, gx = np.gradient(b); sl = np.hypot(gx, gy); C = kc * np.maximum(sl / np.sqrt(1 + sl * sl), .05) * sp * np.minimum(wm * 12, 1) * .12
        e = np.where(C > s, ks * (C - s), kd * (C - s)); b -= e; s += e; w = w2
        yy, xx = np.indices(b.shape); s = nd.map_coordinates(s, [yy - np.clip(vy, -2, 2) * dt * 4, xx - np.clip(vx, -2, 2) * dt * 4], order=1, mode='nearest'); w *= 1 - evap * dt * 10
    return b * cell

# ---------- far range
NF, CF = 768, 64.; fx = (np.arange(NF) - NF / 2) * CF; X, Z = np.meshgrid(fx, fx + 2048)
# the face: pitch angle along the fall line
zk = [-900, -300, 0, 180, 420, 700, 950, 1250, 1500, 1800, 2100, 2400, 2750, 3000, 3350, 3650, 3900, 4100, 5200]
ak = [35, 30, 17, 15, 23, 26, 16, 22, 29, 18, 14, 25, 21, 14, 24, 19, 11, 7, 12]
zz = np.arange(-900, 5201, 2.); pit = np.interp(zz, zk, ak); pit = nd.gaussian_filter1d(pit, 40); prof = -np.cumsum(np.tan(np.radians(pit))) * 2; prof -= np.interp(0, zz, prof); TOP = 3270.
face = lambda z: TOP + np.interp(z, zz, prof)
def massif(x, z):
    h = face(np.clip(z, -900, 5200)) - np.maximum(z - 5200, 0) * .12 - np.maximum(-900 - z, 0) * .55
    east = ss(x, 620, 1500); west = ss(-x, 760, 1900)
    return h + east * (430 + 160 * np.sin(z / 610 + 1) + .05 * (x - 620)) - west * (260 + .20 * np.maximum(-x - 760, 0)) + 26 * np.sin(x / 330 + z / 900) 
wx, wz = X + 1500 * pn(X / 7000, Z / 7000)[0], Z + 1500 * pn(X / 7000 + 9, Z / 7000)[0]; rng_ = peaks(wx, wz, 1 / 10500, 9) * (.72 + .5 * ss(pn(X / 15000 + 3, Z / 15000)[0], -.4, .5)); print('pk', rng_.min(), rng_.mean(), rng_.max()); H = 1050 + 3900 * (rng_ / np.percentile(rng_, 99.7)) ** .92
dist = np.hypot(np.maximum(np.abs(X) - 1100, 0), np.maximum(np.maximum(-900 - Z, Z - 4800), 0)); w = ss(dist, 200, 5200)
val = np.exp(-((Z - 9500 - .25 * X) / 3600) ** 2) * ss(Z, 4500, 8000); H = H * (1 - .55 * val) + 1000 * .55 * val          # long valley opening at the bottom of the run
H = massif(X, Z) * (1 - w) + H * w; d = hydro(H, CF, 110, 3) - H; H = H + np.clip(d, -260, 200) * .8; H = thermal(H, CF, 1.25, 8); H = np.maximum(H, 700)
print('far', H.min(), H.max())

# ---------- playable face
NX, NZ, CP = 1024, 2048, 2.; x = (np.arange(NX) - NX / 2) * CP; z = np.arange(NZ) * CP; PX, PZ = np.meshgrid(x, z)
base = nd.map_coordinates(H, [(PZ - 2048) / CF + NF / 2, PX / CF + NF / 2], order=3, mode='nearest')
edge = np.minimum(np.minimum(PX + 1024, 1022 - PX), np.minimum(PZ, 4094 - PZ)); inn = ss(edge, 0, 260)
massf = massif(PX, PZ); h = base * (1 - inn) + massf * inn
rough = .35 + .65 * ss(np.abs(PX + 40), 250, 800)
h += inn * rough * (70 * eroded(PX, PZ, 1 / 520, 6, .5, 1.) + 13 * eroded(PX + 900, PZ, 1 / 120, 5, .35, 1.2))
# rock bands: terrace the steep flanks
q = h / 46 + .9 * eroded(PX, PZ, 1 / 300, 3); fr = q - np.floor(q); band = (ss(fr, .10, .62) - fr) * 46; h += band * .55 * ss(np.abs(PX + 30), 480, 800) * inn
hh = nd.zoom(h, .5, order=1); d = nd.gaussian_filter(hh, 2.5); d = nd.gaussian_filter(np.clip(hydro(d, 4., 120, 5, rain=.02) - d, -14, 9), 1.6); h += nd.zoom(d, 2, order=1)[:NZ, :NX] * inn * (.35 + .65 * ss(np.abs(PX + 30), 380, 800)); h = thermal(h, CP, 1.9, 6)

# ---------- pistes
def route(name, pts, wid, kicks):
    p = np.array(pts, float); cs = CubicSpline(p[:, 0], p[:, 1], bc_type='natural'); zc = np.arange(40, 4000, 2.); return dict(name=name, z=zc, x=cs(zc), w=np.interp(zc, *zip(*wid)), kicks=kicks)
R = [route('Crown Line', [(40, 0), (200, 10), (480, -60), (800, 50), (1120, -40), (1450, 70), (1800, -30), (2150, 60), (2500, -50), (2850, 40), (3200, -30), (3600, 20), (4000, 0)], [(40, 24), (700, 20), (1500, 24), (2200, 28), (3300, 22), (4000, 32)], [(1010, 1.7), (1905, 2.3), (2120, 2.0), (3060, 2.6)]),
     route('Widow Couloir', [(40, 0), (180, 40), (420, 210), (700, 370), (1000, 350), (1300, 470), (1650, 400), (2000, 500), (2350, 390), (2700, 440), (3050, 300), (3450, 170), (3750, 40), (4000, 0)], [(40, 24), (400, 15), (1500, 13), (2400, 17), (3300, 18), (4000, 32)], [(905, 1.8), (1830, 2.6), (2960, 2.4)]),
     route('Larch Run', [(40, 0), (180, -40), (450, -220), (800, -330), (1150, -480), (1500, -400), (1800, -540), (2150, -430), (2500, -560), (2850, -420), (3200, -350), (3550, -160), (3800, -30), (4000, 0)], [(40, 24), (500, 20), (1300, 17), (2300, 16), (3300, 20), (4000, 32)], [(980, 1.6), (1960, 2.0), (2130, 1.8), (2980, 2.2), (3290, 2.0)])]
sm_ = nd.gaussian_filter(h, 13); groom = np.zeros_like(h); hp = h.copy(); shoulder = np.zeros_like(h)
for r in R:
    dxdz = np.gradient(r['x'], r['z']); cz = np.interp(z, r['z'], r['x'])[:, None]; tz = np.interp(z, r['z'], dxdz)[:, None]; W = np.interp(z, r['z'], r['w'])[:, None]
    lat = (PX - cz) / np.sqrt(1 + tz * tz); al = ss(z, 4, 40)[:, None] * 1.
    # height of the centre line, smoothed along the run, sheared so the piste crosses the slope cleanly
    cl = nd.map_coordinates(sm_, [z / CP, (cz[:, 0]) / CP + NX / 2], order=1, mode='nearest'); cl = nd.gaussian_filter1d(cl, 10)
    k = np.gradient(np.gradient(np.interp(z, r['z'], r['x']), z), z); k = nd.gaussian_filter1d(k, 12)[:, None]
    zs = np.clip((PZ + (PX - cz) * tz * .55) / CP, 0, NZ - 1); tgt = np.interp(zs.ravel(), np.arange(NZ), cl).reshape(zs.shape) + np.clip(-k * 260, -.16, .16) * -lat * .8
    m = ss(-np.abs(lat), -(W + 34), -(W + 3)); hp = hp * (1 - m) + (tgt * .86 + sm_ * .14) * m
    g_ = ss(-np.abs(lat), -(W + 1.5), -(W - 1.0)); groom = np.maximum(groom, g_ * al)
    shoulder = np.maximum(shoulder, np.exp(-((np.abs(lat) - W - 3) / 3.) ** 2)); r['lat'] = lat
h = hp + .45 * shoulder * (1 - groom)                                                       # soft pushed-up banks beside the piste
off = 1 - groom; h += inn * off * (.9 * pn(PX / 26, PZ / 26)[0] + .33 * pn(PX / 9 + 40, PZ / 9)[0])        # wind pillows
mog = ss(PZ, 1480, 1540) * (1 - ss(PZ, 1690, 1740)) * np.exp(-((PX - R[0]['lat'] * 0 - np.interp(z, R[0]['z'], R[0]['x'])[:, None] + 34) / 16) ** 2); h += mog * .55 * np.cos(PX / 4.6 * np.pi / 1.) * np.cos(PZ / 6.2 * np.pi)
for r in R:
    r['jumps'] = []
    for zk_, hk in r['kicks']:
        cx = np.interp(zk_, r['z'], r['x']); t = np.interp(zk_, r['z'], np.gradient(r['x'], r['z'])); n = math.hypot(1, t); ux, uz = t / n, 1 / n
        side = 7.0 if r['w'][int((zk_ - 40) / 2)] > 16 else 0; cx += side; u = (PX - cx) * ux + (PZ - zk_) * uz; v = (PX - cx) * uz - (PZ - zk_) * ux
        up = np.clip((u + 17) / 17, 0, 1); shape = np.where(u <= 0, up ** 2.1, np.clip(1 - u / 3.2, 0, 1) ** 1.2 * .92 + .0); wdt = ss(-np.abs(v), -6.5, -4.4)
        land = -1.0 * np.exp(-((u - 13) / 7.) ** 2) * ss(-np.abs(v), -11, -6)
        h += hk * shape * wdt + land; groom = np.maximum(groom, wdt * (np.abs(u + 6) < 14)); r['jumps'].append([round(float(cx), 1), zk_, hk])
# start plateau & finish bowl
c0 = h[34:38, 510:514].mean(); 
gy, gx = np.gradient(nd.gaussian_filter(h, .8), CP); slope = np.degrees(np.arctan(np.hypot(gx, gy)))
curv = nd.gaussian_filter(h, 7) - nd.gaussian_filter(h, 1.2)
rock = ss(slope + 9 * pn(PX / 31, PZ / 31)[0] + 5 * pn(PX / 7, PZ / 7)[0] - curv * 2.2, 43, 54) * (1 - nd.gaussian_filter(nd.maximum_filter(groom, 9), 2))
print('play', h.min(), h.max(), 'piste pitch', [round(float(np.degrees(np.arctan(-np.gradient(nd.map_coordinates(h, [r['z'] / 2, r['x'] / 2 + 512], order=1), 2.).mean()))), 1) for r in R], 'max', [round(float(slope[(r['z'] / 2).astype(int), (r['x'] / 2 + 512).astype(int)].max()), 1) for r in R])
ice = ss(pn(PX / 60 + 9, PZ / 90)[0] + .5 * pn(PX / 17, PZ / 25)[0], .30, .62) * groom * ss(slope, 15, 23)

# ---------- forest & boulders
near = np.min([np.abs(r['lat']) - np.interp(z, r['z'], r['w'])[:, None] for r in R], 0)
clump = pn(PX / 95, PZ / 95)[0] + .6 * pn(PX / 33 + 7, PZ / 33)[0]
tl = ss(PZ + 260 * pn(PX / 400, PZ / 400)[0], 820, 1750)                                    # tree line
dens = tl * ss(clump + .55 * tl - .28 * (np.abs(PX) < 260), -.25, .62) * ss(near, 3.5, 9) * (1 - ss(slope, 36, 45)) * (1 - rock) * (edge > 14) * ss(4040 - PZ, 0, 60)
dens = np.maximum(dens, .5 * np.exp(-((near - 9) / 6) ** 2) * ss(PZ, 1300, 1900) * (slope < 34) * (near > 4.5) * (edge > 14))
T = []; occ = {}; cand = rng.random((90000, 5)); sel = cand[:, :2] * [NX - 1, NZ - 1]; dv = dens[sel[:, 1].astype(int), sel[:, 0].astype(int)]
for (cx, cz_), dd, (_, _, a, b, c) in zip(sel, dv, cand):
    if c > dd * .8: continue
    wx, wz = (cx - NX / 2) * CP, cz_ * CP; key = (int(wx // 3.4), int(wz // 3.4))
    if any((key[0] + i, key[1] + j) in occ for i in (-1, 0, 1) for j in (-1, 0, 1)) and a > .22: continue
    occ[key] = 1; low = tl[int(cz_), int(cx)]; typ = rng.choice(4, p=[.40, .32, .18, .10]) if low > .6 else rng.choice(4, p=[.03, .17, .40, .40]); T.append((wx, wz, typ, rng.uniform(.78, 1.22), rng.random()))
    if len(T) >= 11000: break
B = []; rd = (ss(rock, .1, .5) * .7 + ss(-curv, .1, .8) * .25 + .02) * ss(near, 2.5, 8) * (edge > 14)
for cx, cz_, a, b, c in rng.random((26000, 5)):
    i, j = int(cz_ * (NZ - 1)), int(cx * (NX - 1))
    if c < rd[i, j] * .32: s = .35 + 2.6 * a ** 4 + .5 * b; B.append(((cx * (NX - 1) - NX / 2) * CP, cz_ * (NZ - 1) * CP, int(b * 3.999), s, a))
print('trees', len(T), 'rocks', len(B))

# ---------- pack: 2nd-order delta, gzip
def pack(a, qz):
    i = np.round(a / qz).astype(np.int64); r = i.copy(); r[1:] -= i[:-1]; r[:, 1:] -= i[:, :-1]; r[1:, 1:] += i[:-1, :-1]; r[0] = np.diff(i[0], prepend=0); r[:, 0] = np.diff(i[:, 0], prepend=0)
    assert np.abs(r[1:, 1:]).max() < 32767, np.abs(r).max(); return r
def dump(f, *arr): 
    b = b''.join(x.tobytes() for x in arr); open(f'{OUT}/{f}', 'wb').write(gzip.compress(b, 9)); return len(b)
def planes(r, base): # split bytes: compresses far better
    v = r.copy(); v[0, 0] = 0; u = ((v << 1) ^ (v >> 63)).astype(np.uint32); u = np.minimum(u, 65535).astype(np.uint16); return (u & 255).astype('u1'), (u >> 8).astype('u1')
Q1, Q2 = .004, .5; r1, r2 = pack(h, Q1), pack(H, Q2)
dump('play.bin', *planes(r1, 0)); dump('far.bin', *planes(r2, 0))
dump('mask.bin', *[(np.clip(a, 0, 1) * 255 + .5).astype('u1') for a in (groom, rock, ice, nd.gaussian_filter(dens, 2))])
def objs(L): a = np.array(L); return [((a[:, 0] + 1024) * 32).astype('<u2'), (a[:, 1] * 16).astype('<u2'), (a[:, 2]).astype('u1'), np.clip(a[:, 3] * 64, 1, 255).astype('u1'), (a[:, 4] * 255).astype('u1')]
dump('objects.bin', *objs(T), *objs(B))
json.dump(dict(play=dict(nx=NX, nz=NZ, cell=CP, q=Q1, base=int(np.round(h[0, 0] / Q1))), far=dict(n=NF, cell=CF, q=Q2, base=int(np.round(H[0, 0] / Q2)), cz=2048), trees=len(T), rocks=len(B),
    routes=[dict(name=r['name'], z0=40, dz=20, x=[round(float(v), 2) for v in r['x'][::10]], w=[round(float(v), 1) for v in r['w'][::10]], jumps=r['jumps']) for r in R]), open(f'{OUT}/world.json', 'w'))
for f in sorted(os.listdir(OUT)): print(f, os.path.getsize(f'{OUT}/{f}') // 1024, 'KB')
if len(sys.argv) > 2:
    from PIL import Image
    def shade(a, c): gy, gx = np.gradient(a, c); n = 1 / np.sqrt(1 + gx * gx + gy * gy); return np.clip((-gx * -.6 + gy * .25 * -1 + .55) * n, 0, 1)
    s1 = shade(h, CP); im = np.dstack([s1 * (1 - .6 * rock) - .15 * groom * 0, s1 * (1 - .55 * rock) - .12 * groom, s1 * (1 - .5 * rock) + .1 * groom]); 
    for t in T: im[int(t[1] / 2), int(t[0] / 2 + 512)] = (.05, .22, .08)
    s2 = shade(H, CF); A = Image.fromarray((np.clip(im, 0, 1) * 255).astype('u1')); F = Image.fromarray((s2 * 255).astype('u1')).convert('RGB').resize((1024, 1024)); o = Image.new('RGB', (2048, 2048)); o.paste(A, (0, 0)); o.paste(F, (1024, 0)); o.resize((1400, 1400)).save(sys.argv[2])
