"""Real mountains for the expedition mode.
usage: python peaks.py data_dir out_dir [id ...]     (tools/sources.py fills data_dir)
What is measured: elevation (Copernicus GLO-30, tops put back to their surveyed height), bare rock, snow, blue ice, the colour of the rock and the larger
crevasses (Sentinel-2, a clear day), and the way down (tools/routes.py). A picture also shows ribs, runnels and ice cliffs that a 30 m elevation model misses:
their light and shade is turned back into height. The Swiss and French summits have been scanned from the air: there the ground is taken from that, at 4 m.
For every mountain one file is written: the ground of the run at 8 m (4 m where it is scanned), and the range round it (49 km) at 64 m."""
import sys, os, json, gzip, math, heapq, glob, datetime, warnings
import numpy as np, rasterio, shapely, pyarrow.parquet as pq
from rasterio.warp import transform, reproject, Resampling; from rasterio.transform import from_origin; from rasterio.merge import merge
from scipy import ndimage as nd; from scipy.spatial import cKDTree; from skimage.morphology import skeletonize; from skimage.measure import label, regionprops
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from routes import ROUTES, DAY, LEN, CREST
warnings.filterwarnings('ignore'); A = sys.argv[1:] or ['.', '.']; DATA, OUT, WANT = A[0], A[1], A[2:]
PEAKS = [('everest', 'Everest', 'Himalaya', 8849, 27.9881, 86.9250), ('k2', 'K2', 'Karakoram', 8611, 35.8808, 76.5158), ('kangchenjunga', 'Kangchenjunga', 'Himalaya', 8586, 27.7025, 88.1475),
    ('lhotse', 'Lhotse', 'Himalaya', 8516, 27.9617, 86.9330), ('makalu', 'Makalu', 'Himalaya', 8485, 27.8897, 87.0889), ('cho-oyu', 'Cho Oyu', 'Himalaya', 8188, 28.0942, 86.6608),
    ('dhaulagiri', 'Dhaulagiri I', 'Himalaya', 8167, 28.6983, 83.4875), ('manaslu', 'Manaslu', 'Himalaya', 8163, 28.5497, 84.5597), ('nanga-parbat', 'Nanga Parbat', 'Himalaya', 8126, 35.2372, 74.5892),
    ('annapurna', 'Annapurna I', 'Himalaya', 8091, 28.5961, 83.8203), ('gasherbrum-1', 'Gasherbrum I', 'Karakoram', 8080, 35.7244, 76.6964), ('broad-peak', 'Broad Peak', 'Karakoram', 8051, 35.8122, 76.5650),
    ('gasherbrum-2', 'Gasherbrum II', 'Karakoram', 8034, 35.7581, 76.6533), ('shishapangma', 'Shishapangma', 'Himalaya', 8027, 28.3525, 85.7797),
    ('mont-blanc', 'Mont Blanc', 'Alps', 4806, 45.8326, 6.8652), ('monte-rosa', 'Monte Rosa', 'Alps', 4634, 45.9369, 7.8668), ('matterhorn', 'Matterhorn', 'Alps', 4478, 45.9763, 7.6586),
    ('jungfrau', 'Jungfrau', 'Alps', 4158, 46.5368, 7.9626), ('eiger', 'Eiger', 'Alps', 3967, 46.5775, 8.0053), ('grossglockner', 'Grossglockner', 'Alps', 3798, 47.0745, 12.6941)]
TOP = 3270.; R = 8000                                   # height of the summit in the game; half side of the square that is worked on, in metres
ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); blur = nd.gaussian_filter
at10 = lambda a, e, n, order=1: nd.map_coordinates(a, [(R - n) / 10 - .5, (e + R) / 10 - .5], order=order, mode='nearest')

def wide(i):
    """the 54 km around a summit at 60 m; the few places that no picture covers take what lies next to them"""
    v = np.load(f'{DATA}/s2/{i}.wide.npz'); v = {b: v[b] for b in v.files}; no = v['B03'] == 0
    if no.any(): k = tuple(nd.distance_transform_edt(no, return_distances=False, return_indices=True)); v = {b: a[k] for b, a in v.items()}
    return v

class Place:
    """everything known about one mountain, on a 10 m grid with north up"""
    def __init__(s, p):
        s.id, s.name, s.range, s.metres, s.lat, s.lon = p; z = np.load(f'{DATA}/s2/{s.id}.npz'); k = 0; s.xy = z['xy']; s.crs = f"EPSG:{int(z['epsg'])}"; s.when = str(z['dates'][k])[:10]
        s.b = {b: z[b][k].astype(np.float32) for b in ('B02', 'B03', 'B04', 'B08')}; s.b['B11'] = nd.zoom(z['B11'][k].astype(np.float32), 2, order=1); s.look(); s.ground()
    def feats(s, typ):
        for r in pq.read_table(f'{DATA}/ov/{typ}_{s.id}.parquet').to_pylist():
            c = dict((r.get('names') or {}).get('common') or []); r['name'] = c.get('en') or (r.get('names') or {}).get('primary'); r['g'] = shapely.from_wkb(r['geometry']); yield r
    def en(s, lon, lat):
        x, y = transform('EPSG:4326', s.crs, np.atleast_1d(lon).tolist(), np.atleast_1d(lat).tolist()); return np.array(x) - s.xy[0], np.array(y) - s.xy[1]
    def look(s):
        b = s.b; nds = (b['B03'] - b['B11']) / (b['B03'] + b['B11'] + 1); sn = ss(nds, .12, .48); v = b['B03'] + b['B04']; w = blur(v * sn, 5) / (blur(sn, 5) + .02)
        # 20 m of short-wave infrared says where rock is, the 10 m picture where its edge runs: next to snow, what is clearly darker and not blue shade is rock
        dark = ss(1 - v / (w + 1), .22, .5) * ss(b['B08'] / (b['B02'] + 1), .72, .95) * ss(blur(1 - sn, 3), .02, .2); s.rock = np.clip(np.maximum(1 - sn, dark), 0, 1)
        s.dim = ss(b['B02'] / (b['B04'] + 1), 1.13, 1.27) * (1 - s.rock); lit = ss(b['B03'], 2200, 4200) * (1 - s.dim); s.ice = ss(b['B08'] / (b['B03'] + 1), .80, .62) * lit * (1 - s.rock) * ss(nds, .5, .8); s.lum = v * .5
        m = (s.rock > .8) & (v > np.percentile(v[s.rock > .8], 45)) if (s.rock > .8).sum() > 500 else s.rock > .5; m = nd.binary_erosion(m) if m.sum() > 4000 else m; s.tone = [float(np.median(b[k][m])) / 1e4 for k in ('B04', 'B03', 'B02')] if m.any() else [.14, .12, .11]
        wt = np.where(m, 1., 0.) + 1e-4; s.tint = [blur(wt * b[k] / (b['B03'] + 1), 7) / blur(wt, 7) for k in ('B04', 'B02')]; s.tw = blur(np.where(m, 1., 0.), 7)
    def ground(s):
        n = 2 * R // 10; H = s.dem(R, 10, Resampling.cubic)
        Y, X = np.mgrid[0:n, 0:n]; pts = []
        for q in s.feats('land'):
            if q['class'] not in ('peak', 'saddle') or not q['elevation']: continue
            a, b = (v[0] for v in s.en(q['g'].x, q['g'].y)); 
            if abs(a) < R - 200 and abs(b) < R - 200: pts.append((s.metres if math.hypot(a, b) < 330 and abs(q['elevation'] - s.metres) < 25 else q['elevation'], a, b, q['class']))
        for e, a, b, c in sorted(pts):   # 30 m cells wear sharp tops down: their surveyed heights are put back
            r0, c0 = (R - b) / 10 - .5, (a + R) / 10 - .5; w = 9; rr, cc = int(r0), int(c0)
            if c == 'peak': W = H[rr - w:rr + w + 1, cc - w:cc + w + 1]; k = np.unravel_index(np.argmax(W - 4 * np.hypot(*np.mgrid[-w:w + 1, -w:w + 1])), W.shape); r0, c0 = rr - w + k[0], cc - w + k[1]
            d = e - H[min(max(int(round(r0)), 0), n - 1), min(max(int(round(c0)), 0), n - 1)]
            if not (0 < d < 330 if c == 'peak' else abs(d) < 60): continue
            H += d * np.exp(-np.hypot(Y - r0, X - c0) * 10 / (90 + d * .7))
        a, b = ROUTES[s.id][0]; d = s.metres - H[int((R - b) / 10), int((a + R) / 10)]
        if d > 0: H += d * np.exp(-(np.hypot(Y - (R - b) / 10 + .5, X - (a + R) / 10 + .5) * 10 / max(70, 1.1 * d)) ** 2)
        s.H0 = H.copy(); s.H = H + .35 * np.clip(H - blur(H, 4), -25, 25) + s.shade_to_height(H); s.fine = s.sheer = None; f = f'{DATA}/fine/{s.id}.npy'
        if os.path.exists(f):   # scanned: 4 m cells, over a smaller square, and not beyond the border
            F = np.load(f); s.half = F.shape[0] * 2; no = ~np.isfinite(F); k = tuple(nd.distance_transform_edt(no, return_distances=False, return_indices=True)); F = F[k]; G = np.pad(~no, 1)[1:-1, 1:-1]; G[[0, -1]] = False; G[:, [0, -1]] = False; W = ss(nd.distance_transform_edt(G) * 4, 4, 120).astype(np.float32); s.scan = F; t = (np.arange(F.shape[0]) + .5) * 4 - s.half; e, n4 = np.meshgrid(t, -t)
            for w, m in ((3.2, 3.), (1.4, 1.5)): F = F + np.clip(blur(F, w) - F, 0, m) * .85 * (1 - ss(at10(blur(s.rock, .7), e, n4, 1), .3, .7))   # the flights are made in late summer; by spring the winter's snow has filled the hollows
            s.deep = nd.grey_closing(blur(s.scan, .5), size=(7, 7)) - blur(s.scan, .5)   # how far a place lies below what is around it: crevasses, moats
            gy, gx = np.gradient(F, 4); s.sheer = blur((np.hypot(gx, gy) > 1.45).astype(np.float32), 1.6); s.fine = F.astype(np.float32), W
            E, N = (X + .5) * 10 - R, R - (Y + .5) * 10; w = s.at4(W, E, N, 1) * (np.maximum(np.abs(E), np.abs(N)) < s.half - 10); f10 = s.at4(blur(F, 1.0), E, N, 1); s.H0 = s.H0 * (1 - w) + f10 * w; s.H = s.H * (1 - w) + f10 * w
        s.H1 = s.H.copy()
    def at4(s, a, e, n, order=3): return nd.map_coordinates(a, [(s.half - n) / 4 - .5, (e + s.half) / 4 - .5], order=order, mode='nearest')
    def height(s, e, n):
        """the ground as it is best known, with what grade() changed"""
        y = at10(s.H, e, n, 3)
        if s.fine is None: return y
        F, W = s.fine; w = s.at4(W, e, n, 1) * (np.maximum(np.abs(e), np.abs(n)) < s.half - 10); return y * (1 - w) + (s.at4(F, e, n) + at10(s.H - s.H1, e, n)) * w
    def dem(s, half, cell, how):
        T = list(s.tiles(half * 1.02)); m, mt = merge(T); n = 2 * half // cell; a = np.full((n, n), np.nan, np.float32)
        reproject(m[0].astype(np.float32), a, src_transform=mt, src_crs=T[0].crs, dst_transform=from_origin(s.xy[0] - half, s.xy[1] + half, cell, cell), dst_crs=s.crs, resampling=how, dst_nodata=np.nan); return np.where(np.isnan(a), np.nanmin(a), a)
    def tiles(s, half):
        lon, lat = transform(s.crs, 'EPSG:4326', [s.xy[0] + a * half for a in (-1, 0, 1) for b in (-1, 0, 1)], [s.xy[1] + b * half for a in (-1, 0, 1) for b in (-1, 0, 1)])
        for t in sorted(glob.glob(f'{DATA}/dem/**/*.tif', recursive=True)):
            d = rasterio.open(t); b = d.bounds
            if max(lon) > b.left and min(lon) < b.right and max(lat) > b.bottom and min(lat) < b.top: yield d
    def sun(s):
        """azimuth from north and height of the sun when the picture was taken (Sentinel-2 passes at 10.30 local solar time)"""
        d = datetime.date.fromisoformat(s.when).timetuple().tm_yday; dec = math.radians(-23.44 * math.cos(2 * math.pi * (d + 10) / 365)); ha = math.radians(-22.5); la = math.radians(s.lat)
        el = math.asin(math.sin(la) * math.sin(dec) + math.cos(la) * math.cos(dec) * math.cos(ha)); return math.atan2(-math.cos(dec) * math.sin(ha), math.sin(dec) * math.cos(la) - math.cos(dec) * math.sin(la) * math.cos(ha)), el
    def shade_to_height(s, H):
        az, el = s.sun(); I = s.lum; c = (1 - s.rock - s.dim).clip(0), s.dim, s.rock; mean = sum(k * blur(I * k, 9) / (blur(k, 9) + .02) for k in c); d = np.clip(I / (mean + 30) - 1, -.5, .5) * (1 - .55 * s.dim)
        gy, gx = np.gradient(blur(H, 1), 10); hs = np.clip((-gx * math.sin(az) + gy * math.cos(az)) * math.cos(el) + math.sin(el), .02, 9) / np.sqrt(1 + gx * gx + gy * gy); d -= np.clip(hs / (blur(hs, 9) + .05) - 1, -.5, .5) * .8   # what the elevation model knows already
        F = np.fft.fft2(d); f = np.fft.fftfreq(d.shape[0], 10); fx, fy = np.meshgrid(f, -f); w = fx * math.sin(az) + fy * math.cos(az); D = 2j * math.pi * w; fr = np.hypot(fx, fy)
        band = (1 - np.exp(-(fr * 210) ** 2)) * np.exp(-(fr * 17) ** 2); h = np.real(np.fft.ifft2(-F * math.tan(el) * np.conj(D) / (np.abs(D) ** 2 + (2 * math.pi / 420) ** 2) * band)); return np.clip(h, -14, 14) * .85

    # ---- the way down
    def osm(s, a, b):
        best = None
        for f in s.feats('segment'):
            if f['g'].geom_type != 'LineString' or f['subtype'] == 'rail': continue
            q = np.array(f['g'].coords); x, y = s.en(q[:, 0], q[:, 1]); i = np.linspace(0, len(x) - 1, len(x) * 4); x, y = np.interp(i, np.arange(len(x)), x), np.interp(i, np.arange(len(y)), y)
            da, db = np.hypot(x - a[0], y - a[1]), np.hypot(x - b[0], y - b[1]); k, l = da.argmin(), db.argmin()
            if best is None or da[k] + db[l] < best[0]: best = da[k] + db[l], list(zip(x, y)), k, l
        c, q, k, l = best; assert c < 320, (s.id, a, b, c); return q[k:l + 1] if k <= l else q[l:k + 1][::-1]
    def leg(s, H, slp, a, b, wide=260):
        """cheapest way from a to b: on snow, not uphill, not over a cliff"""
        n = H.shape[0]; T = lambda p: (int(round((R - p[1]) / 10 - .5)), int(round((p[0] + R) / 10 - .5))); S, t = T(a), T(b); L = math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-6; ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        mv = [(i, j, math.hypot(i, j) * 10) for i in range(-2, 3) for j in range(-2, 3) if math.gcd(i, j) == 1]; best = {S: 0.}; back = {}; Q = [(0., S)]
        while Q:
            c, k = heapq.heappop(Q)
            if k == t: break
            if c > best[k]: continue
            for i, j, l in mv:
                r, q = k[0] + i, k[1] + j
                if not (0 <= r < n and 0 <= q < n): continue
                x, y = (q + .5) * 10 - R, R - (r + .5) * 10; v = (x - a[0]) * ux + (y - a[1]) * uy; w = abs((y - a[1]) * ux - (x - a[0]) * uy)
                if v < -120 or v > L + 120 or w > wide: continue
                g = (H[k] - H[r, q]) / l; e = c + l * (1 + 3.2 * s.rs[r, q] + max(.06 - g, 0) * 9 + max(-g, 0) * 22 + max(g - 1.05, 0) * (5 if s.fine is None else 70) + max(slp[r, q] - 1.3, 0) * (3 if s.fine is None else 12) + .0016 * w + s.open[r, q])
                if e < best.get((r, q), 1e18): best[(r, q)] = e; back[(r, q)] = k; heapq.heappush(Q, (e, (r, q)))
        p = [t]
        while p[-1] != S: p.append(back[p[-1]])
        return [((q + .5) * 10 - R, R - (r + .5) * 10) for r, q in p[::-1]]
    def way(s):
        H = blur(s.H0, 1.5); gy, gx = np.gradient(H, 10); slp = np.hypot(gx, gy); s.rs = blur(s.rock, 1)
        if s.sheer is not None: t = (np.arange(H.shape[0]) + .5) * 10 - R; e, n = np.meshgrid(t, -t); slp = np.maximum(slp, 1.3 + 2.2 * s.at4(s.sheer, e, n, 1) * (np.maximum(np.abs(e), np.abs(n)) < s.half - 10))   # keep off the steps that only the scan shows
        if s.sheer is not None: o = nd.maximum_filter(s.deep, 3); s.open = np.clip((s.at4(o, e, n, 1) - 1.2) / 2.5, 0, 1) * (np.maximum(np.abs(e), np.abs(n)) < s.half - 10) * 14   # and out of the open crevasses, which a party goes round
        else: s.open = np.zeros_like(H)
        out = []; last = None; W = list(ROUTES[s.id])
        if s.fine is not None:   # the scan knows where the top is
            t = np.arange(-120, 121, 4.); e, n = np.meshgrid(W[0][0] + t, W[0][1] + t); y = s.height(e, n) - .02 * np.hypot(e - W[0][0], n - W[0][1]); k = np.unravel_index(np.argmax(y), y.shape); W[0] = (float(e[k]), float(n[k])); print(s.id, 'top at', W[0], round(float(y[k]), 1), flush=True)
        for w in W:
            q = s.osm(w[1], w[2]) if w[0] == 'osm' else [w]
            if last is not None and math.hypot(last[0] - q[0][0], last[1] - q[0][1]) > 40: out += s.leg(H, slp, last, q[0], 260 if s.fine is None else 420)[1:]
            out += q; last = q[-1]
        def even(q): d = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; k = np.r_[True, np.diff(d) > 1e-6]; t = np.arange(0, d[-1], 10.); return np.stack([np.interp(t, d[k], q[k, i]) for i in (0, 1)], 1)
        if s.fine is not None:   # glaciers move: where a crevasse has opened across the mapped line since, go round it as a party would
            for _ in range(2):
                q = even(np.array(out)); i, j = ((R - q[:, 1]) / 10).astype(int), ((q[:, 0] + R) / 10).astype(int); bad = nd.binary_dilation((s.open[i, j] > 2) | (slp[i, j] > 1.75), iterations=8); bad[:4] = bad[-4:] = False; out = []; k = 0
                while k < len(q):
                    if not bad[k]: out.append(tuple(q[k])); k += 1; continue
                    m = k
                    while bad[m]: m += 1
                    out += s.leg(H, slp, out[-1], tuple(q[m]), 170)[1:]; k = m + 1
        q = even(np.array(out)); e = q[0].copy()   # a path on a map zigzags; no skier turns on a coin
        for i in (0, 1): q[:, i] = nd.gaussian_filter1d(q[:, i], 3.2, mode='nearest'); q[:, i] += np.interp(np.arange(len(q)) * 10., [0, 60], [e[i] - q[0, i], 0])
        for _ in range(400):   # and no bend tighter than about 48 m
            u = np.diff(q, axis=0); h = np.unwrap(np.arctan2(u[:, 1], u[:, 0])); k = np.abs(h[4:] - h[:-4]) / 40.; w = np.zeros(len(q)); w[2:2 + len(k)] = ss(k, 1 / 62, 1 / 44); w[:4] = w[-4:] = 0
            if w.max() < .3: break
            w = np.clip(nd.gaussian_filter1d(nd.maximum_filter1d(w, 7), 2), 0, 1)[:, None]; w[:2] = w[-2:] = 0; q = even(q + w * (nd.gaussian_filter1d(q, 2, axis=0, mode='nearest') - q))
        q = even(q)
        if s.id in CREST: q = even(s.crest(q, *CREST[s.id]))
        return q[:LEN.get(s.id, 10 ** 6) // 10 + 1]
    def crest(s, q, hi, lo):
        """moves the way sideways onto the highest ground beside it, where it follows a ridge"""
        H = blur(s.H0, .8); y = np.minimum.accumulate(at10(H, q[:, 0], q[:, 1])); a, b = int(np.argmax(y <= hi)), int(np.argmax(y <= lo)) or len(q); u = np.gradient(nd.gaussian_filter1d(q, 3, axis=0, mode='nearest'), axis=0); u /= np.hypot(*u.T)[:, None] + 1e-9; nrm = np.stack([-u[:, 1], u[:, 0]], 1)
        D = np.arange(-80, 81, 4.); v = at10(H, q[a:b, 0, None] + nrm[a:b, 0, None] * D, q[a:b, 1, None] + nrm[a:b, 1, None] * D) - .10 * np.abs(D); v = v - v.max(1, keepdims=True); m, n = v.shape
        best = v[0] - (1e3 * np.abs(D) if a == 0 else 40 * np.abs(D) / 80); back = np.zeros((m, n), int)   # the crest that can be followed without a jump: at most 8 m aside in 10 m of way
        for i in range(1, m):
            c = np.stack([np.pad(best, 2, constant_values=-1e9)[2 + o:2 + o + n] - .35 * abs(o) for o in (-2, -1, 0, 1, 2)]); k = c.argmax(0); back[i] = np.clip(np.arange(n) + k - 2, 0, n - 1); best = c.max(0) + v[i]
        k = int(best.argmax()); d = np.zeros(m)
        for i in range(m - 1, -1, -1): d[i] = D[k]; k = back[i, k]
        o = np.zeros(len(q)); o[a:b] = d; o[b:] = d[-1] * ss(np.arange(b, len(q)) - b, 16., 0.) if b < len(q) else 0; o[:a] = d[0] * ss(np.arange(a) - a, -16., 0.) if a else 0; o = nd.gaussian_filter1d(o, 2.2, mode='nearest'); o *= ss(np.arange(len(q)), 0, 5.)
        print(s.id, f'crest: {(b - a) * 10} m of the way moved by up to {np.abs(o).max():.0f} m, {np.abs(o[a:b]).mean():.0f} on average', flush=True); return q + nrm * o[:, None]

    def grade(s, q):
        """cells of 30 m put false humps under a line that really runs down all the way: they are taken off, and the ground beside them follows"""
        def runs(y, px, k):   # the nearest profile that never climbs, and falls by k at least
            x = np.arange(len(y)) * px; B = []
            for a in y + k * x:
                B.append([a, 1])
                while len(B) > 1 and B[-2][0] < B[-1][0]: a1, n1 = B.pop(); a0, n0 = B.pop(); B.append([(a0 * n0 + a1 * n1) / (n0 + n1), n0 + n1])
            return np.concatenate([np.full(n, a) for a, n in B]) - k * x
        y = nd.gaussian_filter1d(at10(s.H, q[:, 0], q[:, 1]), 1.5); d = nd.gaussian_filter1d(runs(y, 10., .085), 1.2) - y; n = s.H.shape[0]; Y, X = np.mgrid[0:n, 0:n]; E, N = (X + .5) * 10 - R, R - (Y + .5) * 10
        r, i = cKDTree(q).query(np.stack([E.ravel(), N.ravel()], 1), distance_upper_bound=170); ok = r < 170; f = np.zeros(n * n); f[ok] = d[i[ok]] * np.exp(-(r[ok] / 62) ** 2); s.H += f.reshape(n, n).astype(np.float32)
        if s.fine is not None:   # where the way has to cross one all the same, the winter's snow bridges it
            F, W = s.fine; m = F.shape[0]; t = (np.arange(m) + .5) * 4 - s.half; e, u = np.meshgrid(t, -t); P = np.stack([np.interp(np.arange(0, len(q) - 1, .2), np.arange(len(q)), q[:, k]) for k in (0, 1)], 1); r, i = cKDTree(P).query(np.stack([e.ravel(), u.ravel()], 1), distance_upper_bound=56); r = np.minimum(r, 99).reshape(m, m); i = np.minimum(i, len(P) - 1).reshape(m, m); s.fine = (F + (nd.grey_closing(F, size=(7, 7)) - F) * (1 - ss(r, 5, 14))).astype(np.float32), W
            for _ in range(2): y = nd.gaussian_filter1d(s.height(P[:, 0], P[:, 1]), 2); c = nd.gaussian_filter1d(runs(y, 2., .055), 3) - y; s.fine = (s.fine[0] + c[i] * np.exp(-(r / 17) ** 2) * (r < 56)).astype(np.float32), W   # humps on the way itself are worn down to a track, a few steps beside it the ground is as scanned
        return float(np.abs(d).max())

    # ---- crevasses that the picture shows: thin dark lines in the snow of a glacier
    def lines(s, r, on, px, half, k_):
        """the middle lines of what is marked in a map, cut into straight pieces: east, north, direction, half length, strength"""
        sk = skeletonize(on); sk &= nd.convolve(sk.astype(int), np.ones((3, 3), int)) <= 3; L = label(sk, connectivity=2); out = []
        for g in regionprops(L):
            c = g.coords
            if len(c) < 3: continue
            o = np.argsort(c @ np.linalg.svd(c - c.mean(0), full_matrices=False)[2][0]); c = c[o]
            for k in range(0, len(c), 8):
                p = c[k:k + 9]
                if len(p) < 3: continue
                m = p.mean(0); _, e, V = np.linalg.svd(p - m, full_matrices=False); v = V[0]
                if e[1] > .34 * e[0]: continue
                l = np.ptp((p - m) @ v) * px / 2 + px * .6; w = float(r[p[:, 0], p[:, 1]].mean()); out.append(((m[1] + .5) * px - half, half - (m[0] + .5) * px, math.atan2(-v[0], v[1]), l, w * k_ / 900))
        return out
    def crevasses(s):
        gy, gx = np.gradient(blur(s.H0, 2), 10); st = np.hypot(gx, gy); I = s.lum / (blur(s.lum, 6) + 50); xx, yy, xy = (nd.gaussian_filter(I, 1.15, order=o) for o in ((0, 2), (2, 0), (1, 1))); d = np.sqrt((xx - yy) ** 2 / 4 + xy ** 2); big = (xx + yy) / 2 + d; sm = (xx + yy) / 2 - d
        r = np.where((big > 0) & (np.abs(sm) < big * .7), big, 0) * ss(s.lum, 1200, 2600) * (1 - ss(blur(s.rock, 2.5), .04, .3)) * ss(st, 1.0, .68) * ss(nd.maximum_filter(l2 := blur(s.lum, 1.6), 5) / (nd.minimum_filter(l2, 5) + 50), 2.1, 1.6); s.crev = np.clip(blur((r > .035).astype(np.float32), 5) * 3.2, 0, 1)
        out = s.lines(r, nd.binary_propagation(r > .06, mask=r > .032), 10, R, 900)
        if s.fine is not None:   # scanned ground shows the open ones themselves: narrow trenches in the snow
            F, W = s.fine; h = s.half; t = (np.arange(2 * h // 4) + .5) * 4 - h; E, N = np.meshgrid(t, -t); snow = (at10(blur(s.rock, 1), E, N, 1) < .3) & (W > .5); gy, gx = np.gradient(blur(F, 3), 4); F = s.scan; D = s.deep * snow * (np.hypot(gx, gy) < .95)
            box = lambda q: (np.abs(q[0]) < h - 60) and (np.abs(q[1]) < h - 60) and W[int((h - q[1]) / 4), int((q[0] + h) / 4)] > .5; got = s.lines(D, nd.binary_propagation(D > 1.6, mask=D > .7), 4, h, 70); print(s.id, 'crevasses in the scan', len(got), flush=True); out = [q for q in out if not box(q)] + got
            c = s.at4(np.clip(blur((D > .7).astype(np.float32), 9) * 5, 0, 1), *np.meshgrid((np.arange(2 * R // 10) + .5) * 10 - R, R - (np.arange(2 * R // 10) + .5) * 10), 1); s.crev = np.maximum(s.crev * .6, c)
        jx, jy, jxy = blur(gx0 := nd.sobel(I, 1), 0) ** 2, nd.sobel(I, 0) ** 2, gx0 * nd.sobel(I, 0); s.dirc = blur(jx - jy, 6), blur(2 * jxy, 6); return out

def frame(q):
    """turn the map so that the run fits the smallest field; the run starts at the top"""
    best = None
    for t in range(0, 360, 2):
        th = math.radians(t); f = np.array([math.sin(th), math.cos(th)]); l = np.array([-f[1], f[0]]); x, z = q @ l, q @ f; X, Z = np.ptp(x), np.ptp(z)
        for w in (2048, 4096):
            for h in (4096, 6144, 8192):
                m = min(w - X, h - Z) / 2
                if m < 285: continue
                c = w * h * (1 + .25 * (z[0] - z.min()) / (Z + 1)) - min(m, 900) * 300
                if best is None or c < best[0]: best = c, t, w, h, float((x.max() + x.min()) / 2), float(z.min() - (h - Z) / 2)
    return best[1:]

def pack(a, q):
    i = np.round(a / q).astype(np.int64); r = i.copy(); r[1:] -= i[:-1]; r[:, 1:] -= i[:, :-1]; r[1:, 1:] += i[:-1, :-1]; r[0] = np.diff(i[0], prepend=0); r[:, 0] = np.diff(i[:, 0], prepend=0)
    assert np.abs(r[1:, 1:]).max() < 32767; v = r.copy(); v[0, 0] = 0; u = np.minimum((v << 1) ^ (v >> 63), 65535).astype(np.uint16); return (u & 255).astype('u1').tobytes() + (u >> 8).astype('u1').tobytes(), int(np.round(a[0, 0] / q))
def plane(a): u = np.round(np.clip(a, 0, 1) * 255 / 5).astype(np.int16) * 5; d = u.copy(); d[:, 1:] -= u[:, :-1]; return (d & 255).astype('u1').tobytes()   # 51 steps are plenty, and pack well

def build(p):
    s = Place(p); q = s.way(); eased = s.grade(q); t, w, h, cx, z0 = frame(q); th = math.radians(t); f = np.array([math.sin(th), math.cos(th)]); l = np.array([-f[1], f[0]]); x0 = -w / 2; off = s.metres - TOP
    G = lambda X, Z: (l[0] * (X + cx) + f[0] * (Z + z0), l[1] * (X + cx) + f[1] * (Z + z0)); X, Z = np.meshgrid(x0 + np.arange(w // 8) * 8., np.arange(h // 8) * 8.); E, N = G(X, Z); c = 8 if s.fine is None else 4
    # the range, 64 m, middle of the field in the middle
    NF, C = 768, 64.; a = (np.arange(NF) - NF / 2) * C; FX, FZ = np.meshgrid(a, a + h / 2); FE, FN = G(FX, FZ); RF, CF = 40000, 30; B = s.dem(RF, CF, Resampling.bilinear); far = nd.map_coordinates(blur(B, .8), [(RF - FN) / CF - .5, (FE + RF) / CF - .5], order=1, mode='nearest'); near = np.maximum(np.abs(FE), np.abs(FN)); k = ss(near, R - 100, R - 900); far = far * (1 - k) + at10(blur(s.H, 2), FE, FN) * k - off
    v = wide(s.id); nds = (v['B03'] - v['B11']) / (v['B03'] + v['B11'] + 1); W = 27000; fr = nd.map_coordinates(ss(nds, .45, .1), [(W - FN) / 60 - .5, (FE + W) / 60 - .5], order=1, mode='constant', cval=.5); fr = fr * (1 - k) + at10(blur(s.rock, 2), FE, FN) * k
    # the field: its outer strip runs over into the range
    Xc, Zc = np.meshgrid(x0 + np.arange(w // c) * float(c), np.arange(h // c) * float(c)); base = nd.map_coordinates(far, [(Zc - h / 2) / C + NF / 2, Xc / C + NF / 2], order=1, mode='nearest'); e = np.minimum(np.minimum(Xc - x0, -x0 - 8 - Xc), np.minimum(Zc, h - 8 - Zc)); y = s.height(*G(Xc, Zc)) - off; m = ss(e, 40, 230); y = base * (1 - m) + y * m
    cr = s.crevasses(); at = lambda a: at10(a, E, N); O = .5 * np.arctan2(s.dirc[1], s.dirc[0]); ang = (.5 * np.arctan2(at(s.dirc[1]), at(s.dirc[0])))   # direction of the gradient, i.e. across the crevasses, on the map
    gx, gy = np.cos(ang), -np.sin(ang); ax = np.arctan2(gx * f[0] + gy * f[1], gx * l[0] + gy * l[1]) % math.pi / math.pi
    P = np.stack([q @ l - cx, q @ f - z0], 1); C_ = []; dd = lambda x, z: np.hypot(P[:, 0] - x, P[:, 1] - z).min()
    for e_, n_, an, le, st in cr:
        x, z = l[0] * e_ + l[1] * n_ - cx, f[0] * e_ + f[1] * n_ - z0
        if abs(x) > w / 2 - 140 or z < 60 or z > h - 60: continue
        d = dd(x, z); 
        if d > 900: continue
        ux, uz = math.cos(an) * l[0] + math.sin(an) * l[1], math.cos(an) * f[0] + math.sin(an) * f[1]; C_.append((st * (1.6 if d < 250 else 1), round(x), round(z), round(math.atan2(uz, ux) % math.pi / math.pi * 255), round(min(le, 60)), min(255, round(st * 900))))
    C_ = [c[1:] for c in sorted(C_, reverse=True)[:2600]]
    tin = np.stack([np.clip(at(a)[::8, ::8] / 2, 0, 1) for a in (s.tint[0], s.tint[1])] + [np.clip(at(s.tw)[::8, ::8] * 4, 0, 1)]); pf, bf = pack(y, .1); pr, br = pack(far, .5)
    body = [pf, plane(at(blur(s.rock, .5))), plane(at(blur(s.ice, .8))), plane(at(s.crev)), (ax * 255).astype('u1')[::4, ::4].tobytes(), (tin * 255).astype('u1').tobytes(), np.array(C_, np.int16).tobytes() if C_ else b'', pr, plane(fr)]
    data = gzip.compress(b''.join(body), 9, mtime=0); open(f'{OUT}/{s.id}.bin', 'wb').write(data)
    on = at10(s.H, q[:, 0], q[:, 1]); sn = at10(s.rs, q[:, 0], q[:, 1]); g = np.degrees(np.arctan(-np.gradient(nd.gaussian_filter1d(on, 2), 10)))
    info = dict(id=s.id, cell=c, name=s.name, range=s.range, metres=s.metres, lat=s.lat, lon=s.lon, off=round(off, 1), bearing=t, day=s.when, w=w, h=h, drop=round(float(on[0] - on[-1])), length=(len(q) - 1) * 10, steep=round(float(np.percentile(g, 97))), mean=round(float(np.degrees(np.arctan((on[0] - on[-1]) / (len(q) * 10))))), snow=round(float((sn < .5).mean() * 100)),
        face=dict(q=.1, base=bf), far=dict(q=.5, base=br), cracks=len(C_), tone=[round(v, 3) for v in s.tone], p=[int(round(v * 10)) for v in P.ravel()])
    print(f"{s.id:14s} {s.when} turn {t:3d} field {w}x{h} length {info['length']} drop {info['drop']} steep {info['steep']} snow {info['snow']}% crevasses {len(cr)}/{len(C_)} rock {s.rock.mean():.2f} eased {eased:.0f} m tone {info['tone']} {len(data) // 1024} KB", flush=True); return info

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for p in PEAKS:
        if not WANT or p[0] in WANT: json.dump(build(p), open(f'{OUT}/{p[0]}.json', 'w'), separators=(',', ':'))
    have = [json.load(open(f'{OUT}/{p[0]}.json')) for p in PEAKS if os.path.exists(f'{OUT}/{p[0]}.json')]; json.dump([{k: v for k, v in i.items() if k != 'p'} for i in have], open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
