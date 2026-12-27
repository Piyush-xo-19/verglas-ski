"""Real mountains for the expedition mode, from the Copernicus GLO-30 elevation model.
usage: python peaks.py dem_dir out_dir [id ...]
dem_dir holds the Copernicus_DSM_COG_10_*.tif tiles. For every mountain: a descent line is searched on the real
terrain from the summit, and two grids are written: the face (2 x 4 km @ 4 m) and the range around it (49 km @ 64 m)."""
import sys, os, json, gzip, math
import numpy as np, tifffile
from scipy import ndimage as nd

# id, name, range, metres, lat, lon
PEAKS = [('everest', 'Everest', 'Himalaya', 8849, 27.9881, 86.9250), ('k2', 'K2', 'Karakoram', 8611, 35.8808, 76.5158), ('kangchenjunga', 'Kangchenjunga', 'Himalaya', 8586, 27.7025, 88.1475),
    ('lhotse', 'Lhotse', 'Himalaya', 8516, 27.9617, 86.9330), ('makalu', 'Makalu', 'Himalaya', 8485, 27.8897, 87.0889), ('cho-oyu', 'Cho Oyu', 'Himalaya', 8188, 28.0942, 86.6608),
    ('dhaulagiri', 'Dhaulagiri I', 'Himalaya', 8167, 28.6983, 83.4875), ('manaslu', 'Manaslu', 'Himalaya', 8163, 28.5497, 84.5597), ('nanga-parbat', 'Nanga Parbat', 'Himalaya', 8126, 35.2372, 74.5892),
    ('annapurna', 'Annapurna I', 'Himalaya', 8091, 28.5961, 83.8203), ('gasherbrum-1', 'Gasherbrum I', 'Karakoram', 8080, 35.7244, 76.6964), ('broad-peak', 'Broad Peak', 'Karakoram', 8051, 35.8122, 76.5650),
    ('gasherbrum-2', 'Gasherbrum II', 'Karakoram', 8034, 35.7581, 76.6533), ('shishapangma', 'Shishapangma', 'Himalaya', 8027, 28.3525, 85.7797),
    ('mont-blanc', 'Mont Blanc', 'Alps', 4806, 45.8326, 6.8652), ('monte-rosa', 'Monte Rosa', 'Alps', 4634, 45.9369, 7.8668), ('matterhorn', 'Matterhorn', 'Alps', 4478, 45.9763, 7.6586),
    ('jungfrau', 'Jungfrau', 'Alps', 4158, 46.5368, 7.9626), ('eiger', 'Eiger', 'Alps', 3967, 46.5775, 8.0053), ('grossglockner', 'Grossglockner', 'Alps', 3798, 47.0745, 12.6941)]
TOP, START = 3270., 46.          # the summit is put at this height and place in the game; the true altitude is kept in the metadata
ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def dem(folder, lat, lon, half=30000.):
    """one array around the summit: (values, lat of row 0, lon of column 0, degrees per row, degrees per column)"""
    dla, dlo = half / 111132., half / (111320. * math.cos(math.radians(lat)))
    la0, la1, lo0, lo1 = math.floor(lat - dla), math.floor(lat + dla), math.floor(lon - dlo), math.floor(lon + dlo)
    rows = []
    for a in range(la1, la0 - 1, -1):
        rows.append(np.hstack([tifffile.imread(f'{folder}/Copernicus_DSM_COG_10_N{a:02d}_00_E{b:03d}_00_DEM.tif').astype(np.float32) for b in range(lo0, lo1 + 1)]))
    d = np.vstack(rows); n = rows[0].shape[0]
    return d, la1 + 1, lo0, 1. / n, 1. / (rows[0].shape[1] / (lo1 - lo0 + 1))

class Ground:
    def __init__(self, folder, lat, lon):
        self.d, self.la, self.lo, self.sla, self.slo = dem(folder, lat, lon)
        self.lat, self.lon = lat, lon; self.kx = 111320. * math.cos(math.radians(lat)); self.ky = 111132.
    def __call__(self, e, n, order=3):
        """height at metres east / north of (lat, lon); pixels are points"""
        r = (self.la - (self.lat + n / self.ky)) / self.sla; c = (self.lon + e / self.kx - self.lo) / self.slo
        return nd.map_coordinates(self.d, [r, c], order=order, mode='nearest', prefilter=False if order < 2 else True)
    def crop(self, pad=26000.):
        """keep only what is needed, so that cubic sampling does not filter a whole mosaic every time"""
        r = int((self.la - self.lat) / self.sla); c = int((self.lon - self.lo) / self.slo); kr = int(pad / self.ky / self.sla); kc = int(pad / self.kx / self.slo)
        r0, c0 = max(0, r - kr), max(0, c - kc); self.d = self.d[r0:r + kr, c0:c + kc].copy(); self.la -= r0 * self.sla; self.lo += c0 * self.slo
        self.co = nd.spline_filter(self.d, 3)
    def at(self, e, n):
        r = (self.la - (self.lat + n / self.ky)) / self.sla; c = (self.lon + e / self.kx - self.lo) / self.slo
        return nd.map_coordinates(self.co, [r, c], order=3, mode='nearest', prefilter=False)

def summit(G):
    a = np.arange(-600, 601, 10.); E, N = np.meshgrid(a, a); h = G.at(E, N); h[np.hypot(E, N) > 600] = -1e9
    j, i = np.unravel_index(np.argmax(h), h.shape); return float(E[j, i]), float(N[j, i]), float(h[j, i])

def axes(th):
    """game +z runs down the line (bearing th from north), game +x is to its left, as in three.js"""
    f = np.array([math.sin(th), math.cos(th)]); return np.array([-f[1], f[0]]), f

def sample(G, s, th, x, z):
    l, f = axes(th); dz = z - START; return G.at(s[0] + l[0] * x + f[0] * dz, s[1] + l[1] * x + f[1] * dz)

def line(G, s, th):
    """cheapest way down, one step of 16 m at a time: not too flat, not uphill, as little cliff as possible"""
    D = 16.; xs = np.arange(-640, 641, D); zs = START + np.arange(0, 3920, D); X, Z = np.meshgrid(xs, zs); h = sample(G, s, th, X, Z)
    gz, gx = np.gradient(h, D); steep = np.hypot(gx, gz)
    nx = len(xs); cost = np.full(nx, 1e18); cost[nx // 2] = 0; back = np.zeros((len(zs), nx), int)
    moves = np.arange(-2, 3)
    for j in range(1, len(zs)):
        C = np.full((len(moves), nx), 1e18)
        for k, m in enumerate(moves):
            src = np.arange(nx) - m; ok = (src >= 0) & (src < nx); ln = math.hypot(D, m * D)
            g = (h[j - 1, src[ok]] - h[j, ok]) / ln
            c = 1 + np.maximum(.16 - g, 0) * 14 + np.maximum(-g, 0) * 30 + np.maximum(g - .84, 0) * 9 + np.maximum(g - 1.2, 0) * 40 + np.maximum(steep[j, ok] - 1.0, 0) * 7 + .15 * abs(m)
            C[k, ok] = cost[src[ok]] + c * ln
        k = np.argmin(C, 0); cost = C[k, np.arange(nx)]; back[j] = np.arange(nx) - moves[k]
    i = int(np.argmin(cost)); path = [i]
    for j in range(len(zs) - 1, 0, -1): i = back[j, i]; path.append(i)
    p = xs[path[::-1]]; drop = float(h[0, nx // 2] - h[-1, path[0]])
    return float(cost.min()) - 2.2 * drop, zs, p, drop

def pack(a, q):
    i = np.round(a / q).astype(np.int64); r = i.copy(); r[1:] -= i[:-1]; r[:, 1:] -= i[:, :-1]; r[1:, 1:] += i[:-1, :-1]; r[0] = np.diff(i[0], prepend=0); r[:, 0] = np.diff(i[:, 0], prepend=0)
    assert np.abs(r[1:, 1:]).max() < 32767; v = r.copy(); v[0, 0] = 0; u = np.minimum((v << 1) ^ (v >> 63), 65535).astype(np.uint16)
    return gzip.compress((u & 255).astype('u1').tobytes() + (u >> 8).astype('u1').tobytes(), 9, mtime=0), int(np.round(a[0, 0] / q))

def build(folder, out, pid, name, rng_, metres, lat, lon):
    G = Ground(folder, lat, lon); G.crop(); s = summit(G)
    best = min((line(G, s, math.radians(a)) + (a,) for a in range(0, 360, 5)), key=lambda r: r[0]); _, zs, xp, drop, bearing = best; th = math.radians(bearing)
    off = metres - TOP; lift = metres - s[2]   # 30 m cells wear a sharp summit down; what is missing is put back on the summit itself
    # the line itself: rounded corners, and no sharper than a skier can follow
    zr = np.arange(40, 4000, 20.); xr = nd.gaussian_filter1d(np.interp(zr, zs, xp), 3.5); xr -= xr[0]
    for i in range(1, len(xr)): xr[i] = xr[i - 1] + np.clip(xr[i] - xr[i - 1], -18, 18)
    xr = nd.gaussian_filter1d(xr, 1.2); xr -= xr[0]; width = np.interp(zr, [40, 120, 600, 3600, 4000], [30, 24, 20, 24, 34])
    # the face, 4 m
    x = (np.arange(512) - 256) * 4.; z = np.arange(1024) * 4.; X, Z = np.meshgrid(x, z); h = sample(G, s, th, X, Z) - off + lift * np.exp(-(X ** 2 + (Z - START) ** 2) / 150. ** 2)
    NF, CF = 768, 64.; f = (np.arange(NF) - NF / 2) * CF; FX, FZ = np.meshgrid(f, f + 2048); H = sample(G, s, th, FX, FZ) - off + lift * np.exp(-(FX ** 2 + (FZ - START) ** 2) / 150. ** 2)
    base = nd.map_coordinates(H, [(Z - 2048) / CF + NF / 2, X / CF + NF / 2], order=3, mode='nearest')
    edge = np.minimum(np.minimum(X + 1024, 1020 - X), np.minimum(Z + 240, 4092 - Z)); inn = ss(edge, 0, 200); h = base * (1 - inn) + h * inn
    # where the line runs over a cliff no ski can take, snow is laid into it: only there, and only along the line
    zc = np.arange(0, 4093, 4.); cx = np.interp(zc, zr, xr); cl = nd.gaussian_filter1d(nd.map_coordinates(h, [zc / 4, cx / 4 + 256], order=1, mode='nearest'), 5); raw = cl.copy()
    ds = np.hypot(4, np.diff(cx)); hi, lo = 1.04, .09; i0 = int(START / 4)
    a = cl.copy(); b = cl.copy()
    for i in range(i0 + 1, len(a)): a[i] = np.clip(a[i], a[i - 1] - hi * ds[i - 1], a[i - 1] - lo * ds[i - 1])
    for i in range(len(b) - 2, i0 - 1, -1): b[i] = np.clip(b[i], b[i + 1] + lo * ds[i], b[i + 1] + hi * ds[i])
    cl = a * .5 + b * .5; cl[:i0 + 1] = np.maximum(raw[:i0 + 1], cl[i0]); cl = nd.gaussian_filter1d(cl, 2)
    slope = np.gradient(cx, 4.); lat_ = (X - cx[:, None] if len(cx) == len(z) else X - np.interp(z, zc, cx)[:, None]) / np.sqrt(1 + np.interp(z, zc, slope)[:, None] ** 2); W = np.interp(z, zr, width)[:, None]
    m = ss(-np.abs(lat_), -(W + 46), -(W + 4)) * ss(z, 8, 44)[:, None]; tgt = np.interp(z, zc, cl)[:, None] + (h - np.interp(z, zc, raw)[:, None]) * .06
    h = h * (1 - m) + tgt * m
    pb, pbase = pack(h, .05); fb, fbase = pack(H, .5)
    open(f'{out}/{pid}.face.bin', 'wb').write(pb); open(f'{out}/{pid}.range.bin', 'wb').write(fb)
    on = nd.map_coordinates(h, [zr / 4, xr / 4 + 256], order=1); ang = np.degrees(np.arctan(-np.diff(on) / np.hypot(20, np.diff(xr)))); cut = np.abs(cl - raw)[i0:]
    info = dict(id=pid, name=name, range=rng_, metres=metres, lat=lat, lon=lon, dem=round(s[2]), off=round(off, 1), bearing=bearing, drop=round(float(on[0] - on[-1])),
                steep=round(float(np.percentile(ang, 97))), mean=round(float(ang.mean())), fill=[round(float(np.median(cut)), 1), round(float(np.percentile(cut, 95)), 1)],
                face=dict(q=.05, base=pbase), far=dict(q=.5, base=fbase), x=[round(float(v), 2) for v in xr], w=[round(float(v), 1) for v in width])
    print(f'{pid:14s} dem {s[2]:6.0f} bearing {bearing:3d} drop {info["drop"]:5d} mean {info["mean"]} steep {info["steep"]} fill {info["fill"]} {len(pb) // 1024}+{len(fb) // 1024} KB', flush=True)
    return info

if __name__ == '__main__':
    folder, out, want = sys.argv[1], sys.argv[2], sys.argv[3:]; os.makedirs(out, exist_ok=True); idx = f'{out}/index.json'
    have = {p['id']: p for p in json.load(open(idx))} if os.path.exists(idx) else {}
    for p in PEAKS:
        if not want or p[0] in want:
            have[p[0]] = build(folder, out, *p); json.dump([have[q[0]] for q in PEAKS if q[0] in have], open(idx, 'w'), separators=(',', ':'))
