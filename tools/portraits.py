"""Portraits of the real mountains, rendered in Blender: the elevation the game is built from, rock, snow and ice where the satellite saw them,
and the line one skis drawn on it. usage: python portraits.py data_dir peaks_dir [id ...]     (tools/sources.py fills data_dir)"""
import sys, os, math
import numpy as np, bpy
from mathutils import Vector
from scipy import ndimage as nd
A = sys.argv[1:]; sys.argv = [sys.argv[0], *A]; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import peaks as P
OUT = A[1]; FAR = 30000; LENS = 50.; W, H = 960, 600

def picture(s):
    """what lies on the ground, 10 m a pixel: the sun of the day of the picture is taken out as far as it goes, so that Blender's own sun can light it"""
    n = s.rock.shape[0]; lum = s.lum / (P.blur(s.lum * s.rock, 25) / (P.blur(s.rock, 25) + .02) + 60); rock = np.stack([np.clip(s.tone[k] * np.clip(lum, .55, 1.7) * f, 0, .6) for k, f in enumerate((1.02, 1., .97))], -1) * .82
    g = np.random.default_rng(3); no = sum(P.blur(g.standard_normal((n, n)), q) * q * a for q, a in ((1.2, .5), (3, .8), (8, .9))); k = P.ss(s.rock + .20 * no * (1 - np.abs(2 * s.rock - 1)), .42, .58)[..., None]; ice = np.clip(s.ice, 0, 1)[..., None]
    snow = np.array([.83, .86, .90]) * (1 - ice) + np.array([.50, .68, .80]) * ice; c = snow * (1 - k) + rock * k; return np.concatenate([c, k], -1).astype(np.float32)

def image(name, a):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], float_buffer=True, is_data=True); im.pixels.foreach_set(a[::-1].astype(np.float32).ravel()); im.pack(); return im

def material(name, im, bumpy):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; N.clear()
    def n(kind, **kw):
        q = N.new(kind)
        for k, v in kw.items(): setattr(q, k, v)
        return q
    def m2(op, a, b):
        q = n('ShaderNodeMath', operation=op)
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: L.new(v, q.inputs[i])
        return q.outputs[0]
    geo = n('ShaderNodeNewGeometry'); tx = n('ShaderNodeTexImage', image=im, interpolation='Cubic'); mp = n('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, .3); L.new(geo.outputs['Position'], mp.inputs['Vector']); no = n('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = .014; no.inputs['Detail'].default_value = 7.; no.inputs['Roughness'].default_value = .66; L.new(mp.outputs[0], no.inputs['Vector'])
    b = n('ShaderNodeBsdfPrincipled'); b.inputs['Roughness'].default_value = .8; L.new(tx.outputs['Color'], b.inputs['Base Color'])
    if bumpy: bu = n('ShaderNodeBump'); bu.inputs['Distance'].default_value = 34.; L.new(m2('ADD', m2('MULTIPLY', tx.outputs['Alpha'], .75), .22), bu.inputs['Strength']); L.new(no.outputs['Fac'], bu.inputs['Height']); L.new(bu.outputs[0], b.inputs['Normal'])
    # the air between: distant ridges fade into blue
    cam = n('ShaderNodeCameraData'); hz = m2('SUBTRACT', 1., m2('POWER', 2.718, m2('MULTIPLY', m2('MAXIMUM', m2('SUBTRACT', cam.outputs['View Distance'], HAZE[0]), 0.), -1 / 52000.)))
    em = n('ShaderNodeEmission'); em.inputs['Color'].default_value = (.27, .42, .64, 1); sh = n('ShaderNodeMixShader'); L.new(hz, sh.inputs['Fac']); L.new(b.outputs[0], sh.inputs[1]); L.new(em.outputs[0], sh.inputs[2]); o = n('ShaderNodeOutputMaterial'); L.new(sh.outputs[0], o.inputs['Surface']); return m

def sheet(name, x, y, z, half, mat, hole=None):
    n, m = z.shape; X, Y = np.meshgrid(x, y); me = bpy.data.meshes.new(name); idx = np.arange(n * m).reshape(n, m); F = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1)
    if hole: cx, cy = (X[:-1, :-1] + X[1:, 1:]) / 2, (Y[:-1, :-1] + Y[1:, 1:]) / 2; F = F[~((np.abs(cx) < hole) & (np.abs(cy) < hole))]
    F = F.reshape(-1, 4); me.vertices.add(n * m); me.vertices.foreach_set('co', np.stack([X, Y, z], -1).astype(np.float32).ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel()); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, 4, dtype=np.int32)); me.polygons.foreach_set('use_smooth', [True] * len(F))
    uv = me.uv_layers.new(name='UVMap'); U = np.stack([(X + half) / (2 * half), (Y + half) / (2 * half)], -1).reshape(-1, 2)[F.ravel()]; uv.data.foreach_set('uv', U.astype(np.float32).ravel()); me.update(calc_edges=True); me.materials.append(mat); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)

def view(hgt, q, h, top):
    """the place in the air from which most of the line is seen, not too far away and not straight from above"""
    best = None; pick = np.linspace(0, len(q) - 1, 70).astype(int); T = np.stack([q[pick, 0], q[pick, 1], h[pick] + 25], -1); mid = (T.min(0) + T.max(0)) / 2; mid[2] = (T[:, 2].max() * .55 + T[:, 2].min() * .45); k = np.linspace(.02, .985, 150)[:, None]; tan = 18. / LENS
    for az in np.arange(0, 360, 12):
        for el in (8, 14, 20, 27, 35):
            a, e = math.radians(az), math.radians(el); d = np.array([math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)]); r = np.array([-math.cos(a), math.sin(a), 0.]); u = np.cross(d, r) * (1 if np.cross(d, r)[2] > 0 else -1); v = T - mid; away = v @ d; far = max((np.abs(v @ r) / (tan * .74) + away).max(), (np.abs(v @ u) / (tan * H / W * .74) + away).max(), 4200.); c = mid + d * far
            if c[2] < hgt([c[0]], [c[1]])[0] + 250: continue
            p = c[None, None] + (T[None] - c[None, None]) * k[:, None]; free = (hgt(p[..., 0], p[..., 1]) < p[..., 2] + 4).all(0); score = free.mean() + .30 * free[:6].mean() - .000012 * far - .006 * abs(el - 17) - (.0 if free[0] else .4)
            if best is None or score > best[0]: best = (score, c, mid, free.mean(), az, el, far)
    return best

def render(p):
    s = P.Place(p); q = s.way(); s.grade(q); q = np.asarray(q); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; R = P.R
    x = np.arange(-R + 5, R, 12.); near = P.at10(s.H, *np.meshgrid(x, x)); y = np.arange(-FAR, FAR + 1, 100.); B = s.dem(FAR + 1000, 50, P.Resampling.bilinear); rows, cols = (FAR + 1000 - y) / 50 - .5, (y + FAR + 1000) / 50 - .5; far = nd.map_coordinates(P.blur(B, .8), np.meshgrid(rows, cols, indexing='ij'), order=1)
    X, Y = np.meshgrid(x, x); e = np.maximum(np.abs(X), np.abs(Y)); k = P.ss(e, R - 60, R - 900); near = nd.map_coordinates(far, [(Y + FAR) / 100, (X + FAR) / 100], order=1) * (1 - k) + near * k
    def hgt(a, b): a, b = np.asarray(a, float), np.asarray(b, float); i = np.maximum(np.abs(a), np.abs(b)) < R - 20; return np.where(i, nd.map_coordinates(near, [(b + R - 5) / 12, (a + R - 5) / 12], order=1, mode='nearest'), nd.map_coordinates(far, [(b + FAR) / 100, (a + FAR) / 100], order=1, mode='nearest'))
    lh = hgt(q[:, 0], q[:, 1]); score, c, mid, seen, az, el, away = view(hgt, q, lh, s.metres); HAZE[0] = away * .95
    v = P.wide(s.id); nds = (v['B03'] - v['B11']) / (v['B03'] + v['B11'] + 1); rk = P.ss(nds, .45, .1); wide = np.array([.80, .84, .89]) * (1 - rk[..., None]) + np.clip(np.stack([v[b] / 1e4 for b in ('B04', 'B03', 'B02')], -1) * .9, .05, .4) * rk[..., None]; half = 27000
    sheet('range', y, y, far - 25 * (np.maximum(*np.abs(np.meshgrid(y, y))) < R), half, material('range', image('wide', np.concatenate([wide, rk[..., None]], -1)), False), R - 150); sheet('mountain', x, x, near, R, material('mountain', image('near', picture(s)), True))
    cu = bpy.data.curves.new('line', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = away * .00125; sp = cu.splines.new('POLY'); sp.points.add((len(q) - 1) // 2)
    for i in range(len(sp.points)): sp.points[i].co = (q[i * 2, 0], q[i * 2, 1], lh[i * 2] + 6 + away * .0008, 1)
    red = bpy.data.materials.new('red'); red.use_nodes = True; t = red.node_tree; em = t.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (.95, .09, .015, 1); em.inputs['Strength'].default_value = 1.25; t.links.new(em.outputs[0], t.nodes['Material Output'].inputs['Surface']); cu.materials.append(red); lo = bpy.data.objects.new('line', cu); lo.visible_shadow = lo.visible_diffuse = lo.visible_glossy = False; sc.collection.objects.link(lo)
    cam = bpy.data.cameras.new('c'); cam.lens = LENS; cam.clip_end = 200000; o = bpy.data.objects.new('c', cam); sc.collection.objects.link(o); o.location = c; o.rotation_euler = (Vector(mid) + Vector((0, 0, away * .018)) - Vector(c)).to_track_quat('-Z', 'Y').to_euler(); sc.camera = o
    # low sun from the side of the camera where the line itself lies in the light
    def lit(side): a = math.radians(az + side); d = np.array([math.sin(a), math.cos(a)]); r = np.arange(60, 5000, 60.)[:, None]; i = np.linspace(0, len(q) - 1, 60).astype(int); return (hgt(q[i, 0] + d[0] * r, q[i, 1] + d[1] * r) < lh[i] + 10 + r * math.tan(math.radians(27))).all(0).mean()
    side = max((62, -62), key=lit); a, e = math.radians(az + side), math.radians(27); sd = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))); sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.3; sun.color = (1., .87, .70); sun.angle = math.radians(.6); so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = sd.to_track_quat('Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; tc = t.nodes.new('ShaderNodeTexCoord'); sx = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Generated'], sx.inputs[0]); r = t.nodes.new('ShaderNodeValToRGB'); g = r.color_ramp.elements; g[0].position = 0.; g[0].color = (.42, .56, .76, 1); g[1].position = .42; g[1].color = (.025, .08, .24, 1); t.links.new(sx.outputs['Z'], r.inputs['Fac']); t.links.new(r.outputs[0], bg.inputs['Color']); bg.inputs['Strength'].default_value = .8
    sc.render.engine = 'CYCLES'; sc.cycles.samples = int(os.environ.get('SAMPLES', 16)); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3; sc.render.resolution_x, sc.render.resolution_y = W, H; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - High Contrast'; sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.quality = 82
    sc.render.filepath = os.path.abspath(f'{OUT}/{s.id}.webp'); bpy.ops.render.render(write_still=True); print(f'done {s.id} from {az} at {el} degrees, {away / 1000:.1f} km, {seen * 100:.0f}% of the line in view', flush=True)

HAZE = [6000.]
if __name__ == '__main__':
    for p in P.PEAKS:
        if len(A) < 3 or p[0] in A[2:]: render(p)
