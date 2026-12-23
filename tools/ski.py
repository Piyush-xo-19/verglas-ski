"""Freeride ski 138/98/126, 184 cm, sidecut radius 17.5 m as in src/skier.js, its binding and its print.
gear.py takes ski(), bake.py takes graphic(). On its own it puts a fresh pair into a skier that is already built:
  python ski.py skier.blend outdir"""
import os, sys, math, numpy as np
from PIL import Image, ImageDraw, ImageFont

RED, WHITE, BLACK = (189, 42, 20), (238, 235, 227), (17, 19, 22)
K = .25 * .94 / .15                                                                       # metres across -> atlas
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ---------------------------------------------------------------- shape (boot centre at 0, forward -Y, sole of the ski at z 0)
def rows():
    a = np.linspace(0, math.pi / 2, 15); tip = -.80 - .18 * np.sin(a)[::-1]; tail = .74 + .12 * np.sin(np.linspace(0, math.pi / 2, 12))
    out = []
    for y in np.concatenate([tip, np.linspace(-.80, .74, 62)[1:-1], tail]):
        t = (y + .80) / 1.54
        if t < 0: w = .069 * max(0, 1 - ((-.80 - y) / .18) ** 2.3) ** .5
        elif t > 1: w = .063 * max(0, 1 - ((y - .74) / .12) ** 3) ** .5
        else: w = .049 + ((.069 if t < .5 else .063) - .049) * (2 * t - 1) ** 2
        z = max(0, (-.60 - y) / .38) ** 2.1 * .088 + max(0, (y - .62) / .24) ** 2 * .034
        out.append((y, max(w, .0035), z, .0066 + .0112 * math.exp(-(y / .40) ** 2), float(sm(.78, .42, abs(y)))))
    return out

def ski():
    import bpy, bmesh
    from mathutils import Matrix, Vector
    R = rows(); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UV'); vv = lambda y: (y + .99) / 1.86
    def strip(prof, u):                                                                   # own vertices for every strip: crisp borders
        g = [[(bm.verts.new((x, y, z0 + z)), u(x, i)) for i, (x, z) in enumerate(prof(w, th, sp))] for y, w, z0, th, sp in R]
        for (a, b), r0, r1 in zip(zip(g, g[1:]), R, R[1:]):
            for k in range(len(a) - 1):
                f = bm.faces.new((a[k][0], b[k][0], b[k + 1][0], a[k + 1][0])); f.smooth = True
                for l, (q, r) in zip(f.loops, ((a[k], r0), (b[k], r1), (b[k + 1], r1), (a[k + 1], r0))): l[uv].uv = (q[1], vv(r[0]))
    top, base = (lambda x, i: .125 + x * K), (lambda x, i: .625 + x * K); c = lambda w: min(1, w / .022)
    for s in (1, -1):
        o = (lambda l: l) if s > 0 else (lambda l: l[::-1])                               # winding: every strip faces outward
        strip(lambda w, th, sp: o([(s * w, 0), (s * w, .0024)]), lambda x, i: .78)                                                  # steel edge, side
        strip(lambda w, th, sp: o([(s * w, .0024), (s * (w - .0012 * c(w)), th - .0034)]), lambda x, i: (.835 if (i == 0) == (s > 0) else .89))  # sidewall
        strip(lambda w, th, sp: o([(s * (w - .0012 * c(w)), th - .0034), (s * (w - .0054 * c(w)), th)]), top)                        # chamfer
        strip(lambda w, th, sp: o([(s * (w - .0026 * c(w)), 0), (s * w, 0)]), lambda x, i: .78)                                    # steel edge, sole
    strip(lambda w, th, sp: [((w - .0054 * c(w)) * k, th + h * sp) for k, h in ((1, 0), (.74, .0004), (.58, .0030), (.30, .0038), (0, .0040), (-.30, .0038), (-.58, .0030), (-.74, .0004), (-1, 0))], top)
    strip(lambda w, th, sp: [((w - .0026 * c(w)) * k, 0) for k in (-1, -.5, 0, .5, 1)], base)
    me = bpy.data.meshes.new('Ski'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('Ski', me); bpy.context.collection.objects.link(o)

    # binding: closed on a boot 300 mm long. (centre, size, bevel, colour, tilt)
    DK, MD, GR, RD, ST = (.010, .011, .013), (.026, .028, .032), (.10, .105, .11), (.42, .028, .010), (.36, .37, .38)
    P = [((0, -.140, .0215), (.076, .165, .010), .003, MD, 0), ((0, -.118, .0345), (.072, .050, .017), .004, GR, 0),
         ((0, -.190, .0480), (.068, .074, .044), .013, DK, -.10), ((0, -.194, .0712), (.046, .054, .010), .004, RD, -.10), ((0, -.170, .0770), (.018, .010, .003), .001, ST, -.10),
         ((.031, -.156, .0640), (.018, .040, .022), .006, DK, 0), ((-.031, -.156, .0640), (.018, .040, .022), .006, DK, 0), ((0, -.242, .0440), (.044, .046, .011), .004, GR, .42),
         ((0, .205, .0215), (.068, .230, .010), .003, MD, 0), ((0, .075, .0370), (.066, .064, .010), .004, GR, 0),
         ((0, .196, .0510), (.062, .084, .056), .015, DK, 0), ((0, .163, .0790), (.054, .044, .030), .008, DK, .10), ((0, .205, .0835), (.044, .040, .012), .005, RD, .12), ((0, .252, .0840), (.032, .080, .010), .004, RD, -.42),
         ((.0560, .242, .0400), (.011, .060, .016), .004, DK, -.10), ((-.0560, .242, .0400), (.011, .060, .016), .004, DK, -.10)]
    bm = bmesh.new(); col = bm.verts.layers.float_color.new('tint')
    def add(b, colr, M):
        n = len(bm.verts); bmesh.ops.transform(b, matrix=M, verts=b.verts); t = bpy.data.meshes.new('t'); b.to_mesh(t); b.free(); bm.from_mesh(t); bpy.data.meshes.remove(t); bm.verts.ensure_lookup_table()
        for v in bm.verts[n:]: v[col] = (*colr, 1)
    for p, s, bev, q, a in P:
        b = bmesh.new(); bmesh.ops.create_cube(b, size=1); bmesh.ops.scale(b, vec=s, verts=b.verts); bmesh.ops.bevel(b, geom=b.edges[:], offset=bev, segments=2, profile=.6, affect='EDGES'); add(b, q, Matrix.Translation(p) @ Matrix.Rotation(a, 4, 'X'))
    for s in (1, -1):                                                                     # brake arms, folded along the ski
        a, e = Vector((s * .040, .078, .036)), Vector((s * .0560, .230, .0385)); b = bmesh.new(); bmesh.ops.create_cone(b, segments=8, radius1=.0032, radius2=.0032, depth=(e - a).length); add(b, ST, Matrix.Translation((a + e) / 2) @ (e - a).to_track_quat('Z', 'Y').to_matrix().to_4x4())
    for f in bm.faces: f.smooth = True
    for e in bm.edges: e.smooth = len(e.link_faces) == 2 and e.calc_face_angle() < .7
    me = bpy.data.meshes.new('Binding'); bm.to_mesh(me); bm.free(); b = bpy.data.objects.new('Binding', me); bpy.context.collection.objects.link(b)
    return o, b

# ---------------------------------------------------------------- print, drawn flat in quarter millimetres: tail left, tip right
W, H = 7440, 638                                                                          # 1860 x 159.6 mm; boot centre at 870 mm
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'BarlowCondensed-Black.ttf')
def graphic(path, font=FONT, seed=5):
    rng = np.random.default_rng(seed); X, Y = np.meshgrid(np.arange(W) / 4, np.arange(H) / 4)
    lin = lambda n, step, amp, r=rng: np.interp(np.arange(n) / 4, np.arange(0, n / 4 + step * 2, step) + r.uniform(-.35, .35, len(np.arange(0, n / 4 + step * 2, step))) * step, r.uniform(-1, 1, len(np.arange(0, n / 4 + step * 2, step))) * amp)
    def field(sx, sy, r):                                                                 # soft noise
        g = Image.fromarray(r.random((max(4, int(H / 4 / sy) + 3), max(4, int(W / 4 / sx) + 3))).astype('f')); return np.asarray(g.resize((W, H), Image.BICUBIC))
    def text(im, s, box, colour, ink=0, tracking=0):                                      # box in mm: x0, y0, x1, y1
        f = ImageFont.truetype(font, 700); w = sum(f.getlength(c) + tracking for c in s); t = Image.new('L', (int(w) + 60, 900), 0); d = ImageDraw.Draw(t); x = 20
        for c in s: d.text((x, 40), c, font=f, fill=255); x += f.getlength(c) + tracking
        t = t.crop(t.getbbox()); x0, y0, x1, y1 = [int(q * 4) for q in box]; t = t.resize((x1 - x0, y1 - y0), Image.LANCZOS)
        if ink:
            from PIL import ImageFilter; g = Image.new('L', (t.width + 80, t.height + 80), 0); g.paste(t, (40, 40)); g = g.filter(ImageFilter.MaxFilter(2 * int(ink * 4) + 1)); im.paste(BLACK, (x0 - 40, y0 - 40), g)
        im.paste(colour, (x0, y0), t)
    def paint(a, m, c): m = np.clip(m, 0, 1)[..., None]; a[:] = a * (1 - m) + np.array(c, 'f') * m
    aa = lambda d: d * 4 + .5                                                             # signed distance in mm -> coverage
    def peaks(a, tones, step, amp, base, r):                                              # ranges of hills, one behind the other
        for i, t in enumerate(tones): paint(a, aa(Y - (base + i * 26 + lin(W, step, amp, r)[None] + lin(W, step / 3.1, amp * .3, r)[None])), t)
    def topo(a, r, c):
        h = field(120, 46, r) + .45 * field(48, 22, r); gx, gy = np.gradient(h, .25, .25); q = np.abs((h * 9) % 1 - .5) / (9 * np.hypot(gx, gy) + 1e-4); paint(a, np.clip(1.1 - q, 0, 1) * .9, c)
    def torn(at, way, r, thick=46, drip=120):                                             # the snow edge right across the ski: torn on one side, dripping on the other
        l = at + way * (lin(H, 13, 20, r) + lin(H, 4.3, 5, r)); w = thick * (1 + .35 * lin(H, 17, 1, r)); y = np.arange(H) / 4
        for _ in range(9): c, q, z = r.uniform(6, 154), r.uniform(3.2, 7.5), r.uniform(.35, 1) * drip; w = np.maximum(w, thick * .6 + z * np.sqrt(np.clip(1 - ((y - c) / q) ** 2, 0, 1)) ** .7)
        return (X - l[:, None]) * way, (X - (l + way * w)[:, None]) * way                 # > 0 beyond the first and the second line

    cols = []
    for side in (0, 1):
        r = np.random.default_rng(seed + side); a = np.zeros((H, W, 3), 'f'); a[:] = RED
        peaks(a, ((204, 56, 28), (170, 34, 17), (146, 27, 14)), 46, 26, 34, r); q1, q2 = torn(455, 1, r); m1, m2 = torn(1668, -1, r, 34, 92)
        dark = np.zeros((H, W, 3), 'f'); dark[:] = BLACK; topo(dark, r, (47, 51, 57)); mid = np.minimum(q2, m2); w = np.clip(aa(mid), 0, 1)[..., None]
        paint(a, np.minimum(aa(q1), aa(m1)), WHITE); a = a * (1 - w) + dark * w
        if side: a = a[::-1].copy()                                                       # the pair mirrors each other, the letters do not
        im = Image.fromarray(np.clip(a, 0, 255).astype('u1')); text(im, 'VERGLAS', (1150, 40, 1596, 120), WHITE, 2.2); text(im, 'VERGLAS', (92, 50, 330, 93), WHITE)
        text(im, '138 98 126   R17.5   184', (92, 100, 224, 108), WHITE); cols.append(np.asarray(im.resize((2048, 256), Image.LANCZOS))[::-1].transpose(1, 0, 2))
    # sole: red over black with the torn snow edge along the whole ski, big letters
    r = np.random.default_rng(seed + 7); a = np.zeros((H, W, 3), 'f'); a[:] = RED; l = 52 + lin(W, 30, 7, r) + lin(W, 9, 3, r); t = 15 * (1 + .4 * lin(W, 26, 1, r)); x = np.arange(W) / 4
    for c in np.arange(8, 1860, 21): c, q, z = c + r.uniform(-8, 8), r.uniform(3, 7), r.uniform(8, 30); t = np.maximum(t, 9 + z * np.sqrt(np.clip(1 - ((x - c) / q) ** 2, 0, 1)) ** .7)
    paint(a, aa(Y - l[None]), WHITE); paint(a, aa(Y - (l + t)[None]), BLACK); im = Image.fromarray(np.clip(a, 0, 255).astype('u1'))
    text(im, 'VERGLAS', (120, 60, 800, 121), WHITE, 3.2); text(im, 'VERGLAS', (980, 60, 1660, 121), WHITE, 3.2); cols.append(np.asarray(im.resize((2048, 256), Image.LANCZOS)).transpose(1, 0, 2))
    e = np.zeros((2048, 256, 3), 'u1'); e[:, :60] = (178, 182, 186); e[:, 60:] = (15, 16, 18); e[:, 92:112] = RED; cols.append(e)   # steel, sidewall with its line
    a = np.concatenate(cols, 1).astype('f'); a *= 1 + .018 * np.random.default_rng(1).normal(size=(2048, 1024, 1)); im = Image.fromarray(np.clip(a, 0, 255).astype('u1')); im.save(path, quality=92); return im

if __name__ == '__main__':
    import bpy
    SRC, OUT = sys.argv[1:3]; os.makedirs(OUT, exist_ok=True); graphic(f'{OUT}/Ski_c.png')
    bpy.ops.wm.open_mainfile(filepath=SRC); O = bpy.data.objects; mt = {n: O[n].data.materials[0] for n in ('Ski', 'Binding')}
    for n in ('Ski', 'Binding'): bpy.data.meshes.remove(O[n].data)
    s, b = ski(); s.name, b.name = 'Ski', 'Binding'; N = len(b.data.vertices); t = np.empty(N * 4, 'f'); b.data.attributes['tint'].data.foreach_get('color', t)
    for o in O: o.hide_render = o.name != 'Binding'
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; m = bpy.data.materials.new('ao'); b.data.materials.append(m); ca = b.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); b.data.color_attributes.active_color = ca
    bpy.ops.object.select_all(action='DESELECT'); b.select_set(True); bpy.context.view_layer.objects.active = b; bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); k = np.empty(N * 4, 'f'); ca.data.foreach_get('color', k)
    k = np.clip(k.reshape(-1, 4)[:, :1] * 1.15, .12, 1); ca.data.foreach_set('color', np.concatenate([t.reshape(-1, 4)[:, :3] * k, np.ones((N, 1), 'f')], 1).astype('f').ravel()); b.data.attributes.remove(b.data.attributes['tint'])
    for o, n in ((s, 'Ski'), (b, 'Binding')): o.data.materials.clear(); o.data.materials.append(mt[n])
    for o in O: o.hide_render = False
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.wm.save_as_mainfile(filepath=OUT + '/skier.blend')
    bpy.ops.export_scene.gltf(filepath=OUT + '/skier.glb', export_format='GLB', export_animations=False, export_skins=True, export_yup=True, export_image_format='AUTO', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_def_bones=False, export_tangents=False, export_apply=False)
    print('ski', len(s.data.vertices), 'binding', N)
