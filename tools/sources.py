"""Downloads what tools/peaks.py works from, all of it open data. usage: python sources.py data_dir [id ...]     (about 40 MB a mountain)
dem/   Copernicus DEM GLO-30, elevation, one height every 30 m
s2/    Sentinel-2 L2A satellite pictures: the 16 km around the summit on one clear day (routes.py, DAY) at 10 m, and the 54 km around it at 60 m
ov/    OpenStreetMap as packed by Overture Maps: summits, saddles, mapped climbing routes, camps and huts"""
import os, re, sys, json, urllib.request, numpy as np, rasterio
from concurrent.futures import ThreadPoolExecutor as TP
from rasterio.warp import reproject, Resampling, transform; from rasterio.transform import from_origin; from rasterio.windows import from_bounds
A = sys.argv[1:]; sys.argv = [sys.argv[0], *A]; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from peaks import PEAKS; from routes import DAY
OUT, WANT = A[0], A[1:]; S2, DEM, OVERTURE = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/', 'https://copernicus-dem-30m.s3.amazonaws.com/', '2026-12-16.0'; BANDS = ('B02', 'B03', 'B04', 'B08', 'B11'); R, WIDE, CELL = 8000, 27000, 60
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='4', GDAL_HTTP_RETRY_DELAY='1')
if os.environ.get('SSL_CERT_FILE'): os.environ.setdefault('CURL_CA_BUNDLE', os.environ['SSL_CERT_FILE'])

def get(u, n=4):
    for k in range(n):
        try: return urllib.request.urlopen(u, timeout=60).read()
        except Exception as e:
            if k == n - 1: raise e

def tiles(p, half):
    """the squares of the satellite's grid that the ground around a summit lies in, the one of the summit first"""
    import mgrs; m = mgrs.MGRS(); _, _, _, _, la, lo = p; d = half / 111320; c = max(.2, np.cos(np.radians(la))); T = [m.toMGRS(la, lo, MGRSPrecision=0)]
    for a in (-1, -.5, 0, .5, 1):
        for b in (-1, -.5, 0, .5, 1):
            t = m.toMGRS(la + a * d, lo + b * d / c, MGRSPrecision=0); t not in T and T.append(t)
    return T

SEEN = {}
def scenes(tile, months):
    """every picture of a square in these months: cloud in %, part of the square covered in %, day, path"""
    if (tile, months) in SEEN: return SEEN[tile, months]
    z, b, s = re.match(r'(\d+)(\w)(\w\w)', tile).groups(); ls = lambda a: re.findall(r'<Prefix>([^<]*L2A)/</Prefix>', get(f'{S2}?list-type=2&prefix=sentinel-s2-l2a-cogs/{int(z)}/{b}/{s}/{a[0]}/{a[1]}/&delimiter=/').decode())
    def meta(q):
        try: j = json.loads(get(f"{S2}{q}/{q.split('/')[-1]}.json"))['properties']; return j['eo:cloud_cover'], 100 - j.get('s2:nodata_pixel_percentage', 0), j['datetime'][:10], q
        except Exception: return None
    with TP(16) as e: Q = [q for l in e.map(ls, [(y, m) for y in range(2021, 2026) for m in months]) for q in l]; SEEN[tile, months] = sorted(x for x in e.map(meta, Q) if x)
    return SEEN[tile, months]

def close(p):
    f = f'{OUT}/s2/{p[0]}.npz'
    if os.path.exists(f): return
    day = DAY[p[0]]; L = []
    for t in tiles(p, R): L += [q for c, n, d, q in scenes(t, (int(day[5:7]),)) if d == day]
    with rasterio.open(f'/vsicurl/{S2}{L[0]}/B11.tif') as g: crs = g.crs
    x, y = transform('EPSG:4326', crs, [p[5]], [p[4]]); xy = (round(x[0] / 20) * 20, round(y[0] / 20) * 20); out = {}
    def read(a):
        n = 1600 if a[1] != 'B11' else 800; o = np.zeros((n, n), np.float32)
        with rasterio.open(f'/vsicurl/{S2}{a[0]}/{a[1]}.tif') as g:
            if g.crs == crs: return g.read(1, window=from_bounds(xy[0] - R, xy[1] - R, xy[0] + R, xy[1] + R, g.transform), out_shape=(n, n), boundless=True, fill_value=0)
            reproject(rasterio.band(g, 1), o, dst_transform=from_origin(xy[0] - R, xy[1] + R, 2 * R / n, 2 * R / n), dst_crs=crs, resampling=Resampling.bilinear, src_nodata=0, dst_nodata=0); return o.astype(np.uint16)
    with TP(8) as e:
        for q, v in zip([(q, b) for q in L for b in BANDS], e.map(read, [(q, b) for q in L for b in BANDS])): out[q[1]] = np.where(out[q[1]] > 0, out[q[1]], v) if q[1] in out else v
    np.savez_compressed(f, xy=xy, epsg=crs.to_epsg(), dates=[day], **{b: v[None] for b, v in out.items()}); print(p[0], 'close', day, len(L), 'picture(s)', flush=True)

def wide(p):
    f = f'{OUT}/s2/{p[0]}.wide.npz'
    if os.path.exists(f): return
    z = np.load(f'{OUT}/s2/{p[0]}.npz'); xy = z['xy']; crs = f"EPSG:{int(z['epsg'])}"; N = 2 * WIDE // CELL; T = from_origin(xy[0] - WIDE, xy[1] + WIDE, CELL, CELL); out = {b: np.zeros((N, N), np.float32) for b in BANDS}
    months = (4, 5, 6) if p[2] == 'Alps' else (7, 8, 9) if p[2] == 'Karakoram' or p[0] == 'nanga-parbat' else (10, 11)
    def read(a):
        o = np.zeros((N, N), np.float32)
        try:
            with rasterio.open(f'/vsicurl/{S2}{a[0]}/{a[1]}.tif', overview_level=0 if a[1] == 'B11' else 1) as g: reproject(rasterio.band(g, 1), o, dst_transform=T, dst_crs=crs, resampling=Resampling.average, src_nodata=0, dst_nodata=0)
        except rasterio.errors.RasterioError: print(p[0], 'left out', a[0].split('/')[-1], a[1], flush=True); o[:] = 0   # a few pictures of the archive lack a band
        return o
    doy = lambda d: int(d[5:7]) * 30.4 + int(d[8:10]); off = lambda d: min(abs(doy(d) - doy(DAY[p[0]])), 365 - abs(doy(d) - doy(DAY[p[0]])))   # the same season as the picture of the summit, so that no edge shows between two squares
    for t in tiles(p, WIDE):
        for c, n, d, q in sorted([x for x in scenes(t, months) if x[0] < 30 and x[1] > 8], key=lambda x: x[0] + max(0, 96 - x[1]) * .4 + .45 * off(x[2]))[:9]:
            with TP(5) as e: v = list(e.map(read, [(q, b) for b in BANDS]))
            new = (out['B03'] == 0) & np.all([w > 0 for w in v], 0)
            for b, w in zip(BANDS, v): out[b][new] = w[new]
    np.savez_compressed(f, **out); print(p[0], 'wide', f"{(out['B03'] > 0).mean():.0%} covered", flush=True)

def dem(p):
    d = 42000 / 111320; c = np.cos(np.radians(p[4])); os.makedirs(f'{OUT}/dem', exist_ok=True)
    for a in range(int(np.floor(p[4] - d)), int(np.floor(p[4] + d)) + 1):
        for o in range(int(np.floor(p[5] - d / c)), int(np.floor(p[5] + d / c)) + 1):
            n = f'Copernicus_DSM_COG_10_N{a:02d}_00_E{o:03d}_00_DEM'
            if not os.path.exists(f'{OUT}/dem/{n}.tif'): b = get(f'{DEM}{n}/{n}.tif'); open(f'{OUT}/dem/{n}.tif', 'wb').write(b); print(p[0], n, flush=True)

def osm(p):
    import pyarrow.fs as fs, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq
    kw = {k: v for k, v in dict(proxy_options=os.environ.get('HTTPS_PROXY'), tls_ca_file_path=os.environ.get('SSL_CERT_FILE')).items() if v}; s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', **kw); b = (p[5] - .11, p[4] - .08, p[5] + .11, p[4] + .08)
    for theme, typ in (('base', 'land'), ('base', 'infrastructure'), ('transportation', 'segment'), ('buildings', 'building')):
        if os.path.exists(f'{OUT}/ov/{typ}_{p[0]}.parquet'): continue
        d = ds.dataset(f'overturemaps-us-west-2/release/{OVERTURE}/theme={theme}/type={typ}/', filesystem=s3, format='parquet'); F = pc.field; t = d.to_table(filter=(F('bbox', 'xmin') < b[2]) & (F('bbox', 'xmax') > b[0]) & (F('bbox', 'ymin') < b[3]) & (F('bbox', 'ymax') > b[1]), columns=[c for c in ('id', 'geometry', 'names', 'subtype', 'class', 'elevation', 'source_tags', 'surface', 'road_surface') if c in d.schema.names]); pq.write_table(t, f'{OUT}/ov/{typ}_{p[0]}.parquet'); print(p[0], typ, t.num_rows, flush=True)

if __name__ == '__main__':
    for d in ('s2', 'ov'): os.makedirs(f'{OUT}/{d}', exist_ok=True)
    for p in PEAKS:
        if not WANT or p[0] in WANT: dem(p); close(p); wide(p); osm(p)
