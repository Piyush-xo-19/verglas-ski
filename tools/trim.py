"""Trim sheet of the village: every wall, beam, shutter and stone of the houses shares this one picture. Modelled and rendered in Blender.
usage: python trim.py out_dir [size]      16 m x 16 m on size x size texels -> trim_c.png (colour), trim_n.png (normal x, normal y, light behind the glass), trim_ao.png"""
import bpy, bmesh, sys, os, math, random
import numpy as np
from mathutils import Vector, Matrix, noise
OUT = sys.argv[1]; RES = int(sys.argv[2]) if len(sys.argv) > 2 else 2048; os.makedirs(OUT, exist_ok=True); R = random.Random(5)
# rows of the sheet from the top, in texels of 1/128 m. The houses read the same table.
ROWS = [('log', 384), ('board', 384), ('stone', 384), ('win', 256), ('rail1', 144), ('rail2', 144), ('shingle', 128), ('beam', 64), ('misc', 160)]
Y = {}; _y = 16.
for n, h in ROWS: _y -= h / 128; Y[n] = (_y, h / 128)                     # lower edge and height in metres, sheet standing on y = 0
bpy.ops.wm.read_factory_settings(use_empty=True); C = bpy.context; sc = C.scene

# ---------- materials: colour, bump height and light are built once; the three passes only show a different one of them
class Mat:
    def __init__(s, name): s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.t.nodes.clear(); s.out = s.t.nodes.new('ShaderNodeOutputMaterial'); s.em = s.t.nodes.new('ShaderNodeEmission'); s.t.links.new(s.em.outputs[0], s.out.inputs[0]); s.col = s.h = None; s.lit = 0.; MATS.append(s)
    def n(s, typ, props=None, **k):
        q = s.t.nodes.new('ShaderNode' + typ)
        for a, b in (props or {}).items(): setattr(q, a, b)
        for a, b in k.items():
            i = q.inputs[int(a[1:])] if a[0] == '_' else q.inputs[a.replace('_', ' ')]
            if isinstance(b, bpy.types.NodeSocket): s.t.links.new(b, i)
            else: i.default_value = b
        return q
    def math(s, op, a, b=0., c=0.): return s.n('Math', {'operation': op}, _0=a, _1=b, _2=c).outputs[0]
    def mix(s, f, a, b, mode='MIX'):
        q = s.n('Mix', {'data_type': 'RGBA', 'blend_type': mode}); i = {k: [x for x in q.inputs if x.name == k and x.enabled] for k in ('Factor', 'A', 'B')}
        for k, v in (('Factor', f), ('A', a), ('B', b)):
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, i[k][0])
            else: i[k][0].default_value = v if k == 'Factor' else (*v, 1) if len(v) == 3 else v
        return next(o for o in q.outputs if o.enabled)
    def ramp(s, f, stops, ip='EASE'):
        q = s.n('ValToRGB'); s.t.links.new(f, q.inputs[0]); e = q.color_ramp; e.interpolation = ip
        while len(e.elements) < len(stops): e.elements.new(.5)
        for a, (p, c) in zip(e.elements, stops): a.position = p; a.color = (*c, 1) if hasattr(c, '__len__') else (c, c, c, 1)
        return q.outputs[0]
    def attr(s, name): return s.n('Attribute', {'attribute_name': name}).outputs
    def noise(s, vec, scale, detail=4., rough=.55, dist=0.): return s.n('TexNoise', Vector=vec, Scale=scale, Detail=detail, Roughness=rough, Distortion=dist).outputs[0]
    def scaled(s, vec, k): return s.n('VectorMath', {'operation': 'MULTIPLY'}, _0=vec, _1=k).outputs[0]
    def bumped(s, strength, dist=.01): return s.n('Bump', Strength=strength, Distance=dist, Height=s.h).outputs[0]
    def show(s, what):
        for l in list(s.em.inputs[0].links): s.t.links.remove(l)
        if what == 'col': src = s.col
        elif what == 'nrm':
            nn = s.bump if s.h is not None else s.n('NewGeometry').outputs['Normal']; q = s.n('VectorMath', {'operation': 'MULTIPLY_ADD'}, _0=nn, _1=(.5, .5, .5), _2=(.5, .5, .5)); src = q.outputs[0]
        elif what == 'ao': src = s.n('AmbientOcclusion', {'samples': 12}, Distance=.35).outputs[1]
        else: src = s.lit
        if isinstance(src, bpy.types.NodeSocket): s.t.links.new(src, s.em.inputs[0])
        else: s.em.inputs[0].default_value = (*src, 1) if hasattr(src, '__len__') else (src, src, src, 1)
MATS = []

def wood(name, dark, mid, light, grey=.35, knots=1., cracks=1., vary=1., paint=None):
    """grain runs along x of the local coordinates 'lc'; 'rn' is one random triple per piece"""
    m = Mat(name); lc = m.attr('lc')['Vector']; rn = m.n('SeparateXYZ', Vector=m.attr('rn')['Vector']).outputs
    off = m.n('CombineXYZ', X=m.math('MULTIPLY', rn[0], 91.), Y=m.math('MULTIPLY', rn[1], 37.), Z=m.math('MULTIPLY', rn[2], 53.)).outputs[0]; p = m.n('VectorMath', {'operation': 'ADD'}, _0=lc, _1=off).outputs[0]
    # a knot pushes the grain aside, so the rings flow round it
    kp = m.scaled(p, (1.1, 5.2, 1.)); vo = m.n('TexVoronoi', {'feature': 'F1'}, Vector=kp, Scale=1., Randomness=1.).outputs['Distance']; kn = m.math('MULTIPLY', m.math('SUBTRACT', 1., m.n('MapRange', {'interpolation_type': 'SMOOTHSTEP'}, Value=vo, _1=.05, _2=.42).outputs[0]), knots); wob = m.noise(m.scaled(p, (.55, 3., 1.)), 1., 2.)
    q = m.n('SeparateXYZ', Vector=p).outputs; yy = m.math('ADD', q[1], m.math('ADD', m.math('MULTIPLY', kn, .030), m.math('MULTIPLY', wob, .075))); g = m.n('CombineXYZ', X=q[0], Y=yy, Z=q[2]).outputs[0]
    fine = m.noise(m.scaled(g, (2.2, 170., 9.)), 1., 5., .62); band = m.noise(m.scaled(g, (.7, 34., 5.)), 1., 3., .5); wide = m.noise(m.scaled(p, (.8, 2.4, 1.)), 1., 3.)
    f = m.math('ADD', m.math('ADD', m.math('MULTIPLY', fine, .46), m.math('MULTIPLY', band, .42)), m.math('MULTIPLY', wide, .16)); col = m.ramp(f, [(.36, dark), (.52, mid), (.70, light)])
    col = m.mix(m.math('MULTIPLY', m.ramp(wide, [(.42, 0), (.68, 1)]), grey), col, m.mix(.8, col, (.155, .140, .122)))                                       # weathered to silver here and there
    if paint: worn = m.ramp(m.math('ADD', m.math('MULTIPLY', fine, .6), m.math('MULTIPLY', wide, .5)), [(.60, 0), (.70, 1)]); col = m.mix(worn, m.mix(m.math('MULTIPLY', fine, .5), paint, tuple(c * .62 for c in paint)), col)
    k = .25 if paint else 1.; hs = m.n('HueSaturation', Hue=m.math('ADD', .5 - .010 * k, m.math('MULTIPLY', rn[2], .016 * k)), Saturation=m.math('ADD', 1. - .30 * k, m.math('MULTIPLY', rn[1], .42 * k)), Value=m.math('ADD', 1. - .48 * vary, m.math('MULTIPLY', m.math('POWER', rn[0], 1.5), 1.25 * vary)), Color=col).outputs[0]
    cr = m.ramp(m.noise(m.scaled(g, (.9, 58., 3.)), 1., 2., .4), [(.30, 1), (.36, 0)]); dk = m.math('MULTIPLY', cr, .75 * cracks); col = m.mix(dk, hs, (.010, .007, .005)); col = m.mix(m.math('MULTIPLY', m.ramp(kn, [(.62, 0), (.95, 1)]), .8), col, (.020, .011, .006)); m.col = col
    m.h = m.math('SUBTRACT', m.math('ADD', m.math('MULTIPLY', fine, .55), m.math('MULTIPLY', band, .7)), m.math('MULTIPLY', cr, 1.1 * cracks)); m.bump = m.bumped(.55, .009); return m
def flat(name, col, lit=0., vary=.0, bump=0., scale=30.):
    m = Mat(name); m.col = (*col,); m.lit = lit
    if vary or bump:
        lc = m.attr('lc')['Vector']; n = m.noise(lc, scale, 5.); 
        if vary: m.col = m.mix(n, tuple(c * (1 - vary) for c in col), tuple(c * (1 + vary) for c in col))
        if bump: m.h = n; m.bump = m.bumped(bump, .01)
    return m
def stone(name):
    m = Mat(name); lc = m.attr('lc')['Vector']; rn = m.n('SeparateXYZ', Vector=m.attr('rn')['Vector']).outputs; p = m.n('VectorMath', {'operation': 'ADD'}, _0=lc, _1=m.n('CombineXYZ', X=m.math('MULTIPLY', rn[0], 60.), Y=m.math('MULTIPLY', rn[1], 60.)).outputs[0]).outputs[0]
    a, b, c = m.noise(p, 5., 6., .62), m.noise(p, 38., 5., .65), m.noise(m.scaled(p, (1., 3.4, 1.)), 9., 4., .6, .6); f = m.math('ADD', m.math('MULTIPLY', a, .5), m.math('ADD', m.math('MULTIPLY', b, .28), m.math('MULTIPLY', c, .22)))
    col = m.ramp(f, [(.34, (.060, .058, .056)), (.50, (.150, .143, .132)), (.68, (.300, .286, .262))]); warm = m.mix(rn[2], (.86, .95, 1.08), (1.22, 1.02, .80)); col = m.mix(1., col, warm, 'MULTIPLY'); lich = m.ramp(m.noise(p, 3.1, 5., .7), [(.60, 0), (.70, 1)]); col = m.mix(m.math('MULTIPLY', lich, .55), col, (.21, .19, .09))
    m.col = m.n('HueSaturation', Value=m.math('ADD', .62, m.math('MULTIPLY', rn[0], .75)), Color=col).outputs[0]; m.h = m.math('ADD', m.math('MULTIPLY', a, .9), m.math('MULTIPLY', b, .35)); m.bump = m.bumped(.8, .022); return m

LARCH = wood('larch', (.016, .0085, .0050), (.068, .035, .018), (.165, .092, .046)); OLD = wood('old', (.013, .0078, .0052), (.046, .027, .016), (.120, .076, .046), grey=.6); PALE = wood('pale', (.060, .030, .013), (.185, .100, .046), (.330, .205, .105), grey=.15, cracks=.6)
RED = wood('red', (.03, .008, .004), (.09, .03, .015), (.16, .06, .03), grey=.1, knots=.3, vary=.35, paint=(.285, .040, .016)); CREAM = wood('cream', (.10, .07, .05), (.20, .16, .12), (.3, .25, .2), grey=.1, knots=.3, vary=.25, paint=(.62, .545, .420)); GREEN = wood('green', (.02, .02, .012), (.05, .05, .03), (.09, .08, .05), grey=.1, knots=.3, vary=.3, paint=(.036, .072, .058))
STONE = stone('stone'); MORTAR = flat('mortar', (.115, .108, .098), vary=.35, bump=.8, scale=26.); GAP = flat('gap', (.0055, .0042, .0034)); IRON = flat('iron', (.030, .031, .034), vary=.4, bump=.3, scale=45.); SNOWM = flat('snow', (.86, .895, .94), vary=.035, bump=.35, scale=11.)
CURT = flat('curtain', (.62, .57, .48), lit=.75, vary=.06); CURT0 = flat('curtain0', (.40, .40, .39), vary=.06); BRASS = flat('brass', (.42, .27, .08), vary=.3); ICE = flat('ice', (.52, .68, .78), vary=.15, bump=.5, scale=8.); LAMP = flat('lamp', (.95, .62, .28), lit=1.); STRAW = wood('straw', (.16, .095, .030), (.42, .285, .105), (.66, .50, .235), grey=.12, knots=0., cracks=0.)
def glass(name, lit):
    m = Mat(name); y = m.n('SeparateXYZ', Vector=m.attr('lc')['Vector']).outputs; n = m.noise(m.attr('lc')['Vector'], 2.4, 3.); f = m.math('ADD', m.math('MULTIPLY', y[1], .55), m.math('MULTIPLY', n, .35))
    if lit: m.col = m.ramp(f, [(.1, (.30, .16, .06)), (.6, (.62, .36, .14))]); m.lit = m.math('ADD', .45, m.math('MULTIPLY', n, .75))
    else: m.col = m.ramp(f, [(.10, (.012, .016, .022)), (.42, (.030, .045, .062)), (.75, (.110, .155, .200))]); m.lit = .20                                 # a piece of sky stands in the upper panes; the .20 only tells the game that this is glass
    return m
GLASS, GLOW = glass('glass', 0), glass('glow', 1)

# ---------- pieces: one mesh for everything, with a material index, local coordinates along the grain and a random triple per piece
V, F, MI, LC, RN = [], [], [], [], []; IDX = {}
def mid(m):
    if m not in IDX: IDX[m] = len(IDX)
    return IDX[m]
def add(verts, faces, m, lc, rn=None): 
    b = len(V); rn = rn or (R.random(), R.random(), R.random()); V.extend(verts); LC.extend(lc); RN.extend([rn] * len(verts)); F.extend([tuple(b + i for i in f) for f in faces]); MI.extend([mid(m)] * len(faces))
def slab(x0, x1, y0, y1, z0, z1, m, grain='x', bev=.006, tilt=(0, 0), rn=None, wane=0.):
    """a bevelled piece lying on the sheet; it may lean a little and have a wavy edge"""
    nx = max(1, int((x1 - x0) / .30)) if wane and grain == 'x' else 1; ny = max(1, int((y1 - y0) / .30)) if wane and grain == 'y' else 1; P, Q, lc = [], [], []; bx, by = min(bev, (x1 - x0) * .3), min(bev, (y1 - y0) * .3)
    xs = [x0, x0 + bx] + [x0 + bx + (x1 - x0 - 2 * bx) * i / nx for i in range(1, nx)] + [x1 - bx, x1]; ys = [y0, y0 + by] + [y0 + by + (y1 - y0 - 2 * by) * i / ny for i in range(1, ny)] + [y1 - by, y1]; s1, s2, s3, s4 = (R.random() * 99 for _ in range(4)); w = lambda t, s: noise.noise(Vector((t * 1.3, s, 0))) * wane
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            e = i in (0, len(xs) - 1) or j in (0, len(ys) - 1); px, py = x, y
            if wane:
                if grain == 'x': k = (y - y0) / (y1 - y0); py += w(x, s1) * (1 - k) + w(x, s2) * k
                else: k = (x - x0) / (x1 - x0); px += w(y, s3) * (1 - k) + w(y, s4) * k
            z = (z1 - bev if e else z1) + tilt[0] * (x - (x0 + x1) / 2) + tilt[1] * (y - (y0 + y1) / 2); P.append((px, py, z)); lc.append((x, y, z) if grain == 'x' else (y, x, z))
    n = len(xs); top = len(P)
    for j in range(len(ys) - 1):
        for i in range(n - 1): a = j * n + i; Q.append((a, a + 1, a + n + 1, a + n))
    rim = [i for i in range(n)] + [j * n + n - 1 for j in range(1, len(ys))] + [(len(ys) - 1) * n + i for i in range(n - 2, -1, -1)] + [j * n for j in range(len(ys) - 2, 0, -1)]
    for a in rim: x, y, z = P[a]; P.append((x, y, z0)); lc.append(lc[a])
    for k in range(len(rim)): a, b = rim[k], rim[(k + 1) % len(rim)]; Q.append((b, a, top + k, top + (k + 1) % len(rim)))
    add(P, Q, m, lc, rn)
def outline(pts, z0, z1, m, grain='y', bev=.005, rn=None):
    """a sawn board of any outline"""
    n = len(pts); cx = sum(p[0] for p in pts) / n; cy = sum(p[1] for p in pts) / n; P = [(x, y, z1 - bev) for x, y in pts]; ins = []
    for i, (x, y) in enumerate(pts):
        (ax, ay), (bx, by) = pts[i - 1], pts[(i + 1) % n]; d1 = Vector((x - ax, y - ay)).normalized(); d2 = Vector((bx - x, by - y)).normalized(); nn = (Vector((-d1.y, d1.x)) + Vector((-d2.y, d2.x))); nn = nn.normalized() if nn.length > 1e-6 else Vector((0, 0)); ins.append((x + nn.x * bev, y + nn.y * bev, z1))
    P += ins + [(x, y, z0) for x, y in pts]; Q = [tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [(2 * n + i, 2 * n + (i + 1) % n, (i + 1) % n, i) for i in range(n)]; add(P, Q, m, [(y, x, z) if grain == 'y' else (x, y, z) for x, y, z in P], rn)
def disc(cx, cy, r, z0, z1, m, n=20, dome=0.): 
    P = [(cx + r * math.cos(a), cy + r * math.sin(a), z1) for a in (2 * math.pi * i / n for i in range(n))]; P += [(cx, cy, z1 + dome)] + [(x, y, z0) for x, y, _ in P]; Q = [(i, (i + 1) % n, n) for i in range(n)] + [(n + 1 + i, n + 1 + (i + 1) % n, (i + 1) % n, i) for i in range(n)]; add(P, Q, m, P)
def back(y0, h, m=GAP, x0=0, x1=16, z=-.06): add([(x0, y0, z), (x1, y0, z), (x1, y0 + h, z), (x0, y0 + h, z)], [(0, 1, 2, 3)], m, [(x0, y0, 0), (x1, y0, 0), (x1, y0 + h, 0), (x0, y0 + h, 0)])
def rock(x, y, w, h, z, m, q=9):
    """a dressed stone: rounded, a little crooked, broken face"""
    P, Q, lc = [], [], []; s = R.random() * 99; jx, jy = [R.uniform(-.018, .018) for _ in range(4)], [R.uniform(-.018, .018) for _ in range(4)]; k = q + 1; nx, ny = max(3, int(w / .045)), max(3, int(h / .045))
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny; dx = (jx[0] * (1 - u) + jx[1] * u) * (1 - v) + (jx[2] * (1 - u) + jx[3] * u) * v; dy = (jy[0] * (1 - u) + jy[1] * u) * (1 - v) + (jy[2] * (1 - u) + jy[3] * u) * v; e = min(u * w, (1 - u) * w, v * h, (1 - v) * h); rnd = 1 - max(0, 1 - e / .05) ** 2.2
            nn = noise.noise(Vector((x + u * w, y + v * h, s)) * 5.) * .020 + noise.noise(Vector((x + u * w, y + v * h, s)) * 17.) * .009; cu, cv = u * 2 - 1, v * 2 - 1; pin = .022 * abs(cu) ** 3 * abs(cv) ** 3; P.append((x + u * w + dx - cu * pin, y + v * h + dy - cv * pin, z * rnd + nn - .035)); lc.append((x + u * w, y + v * h, 0))
    for j in range(ny):
        for i in range(nx): a = j * (nx + 1) + i; Q.append((a, a + 1, a + nx + 2, a + nx + 1))
    add(P, Q, m, lc)
cuts = lambda L, a, b: (lambda c: [x * L / c[-1] for x in c])(np.cumsum([0] + [R.uniform(a, b) for _ in range(max(2, round(2 * L / (a + b))))]).tolist())

# ---------- the rows
y0, h = Y['log']; back(y0, h)                                                                                       # squared logs, darkened by the sun
for k in range(12):
    c = cuts(16, 3.2, 6.4)
    for a, b in zip(c, c[1:]): slab(a + .004, b - .004, y0 + k * .25 + .008, y0 + (k + 1) * .25 - .008, -.06, R.uniform(-.006, .010), LARCH if R.random() < .72 else OLD, 'x', .022, (R.uniform(-.002, .002), R.uniform(-.03, .03)), wane=.006)
y0, h = Y['board']; back(y0, h); c = cuts(16, .17, .27)                                                              # upright boards with battens over the joints
for i, (a, b) in enumerate(zip(c, c[1:])):
    j = R.choice([0, 0, 0, R.uniform(.8, 2.2)]); m = R.choices((LARCH, OLD, PALE), (.62, .30, .08))[0]; rn = (R.random(), R.random(), R.random()); t = (R.uniform(-.035, .035), 0)
    if j: slab(a + .003, b - .003, y0, y0 + j - .003, -.05, R.uniform(-.008, .006), m, 'y', .007, t, wane=.003); slab(a + .003, b - .003, y0 + j + .003, y0 + h, -.05, R.uniform(-.008, .006), m, 'y', .007, t, wane=.003)
    else: slab(a + .003, b - .003, y0, y0 + h, -.05, R.uniform(-.008, .006), m, 'y', .007, t, wane=.003)
    if i % 2 == 0: slab(b - .026, b + .026, y0, y0 + h, -.03, .024, OLD if R.random() < .5 else LARCH, 'y', .006, wane=.002) if b < 15.9 else (slab(15.974, 16.026, y0, y0 + h, -.03, .024, OLD, 'y', .006, rn=(.4, .4, .4)), slab(-.026, .026, y0, y0 + h, -.03, .024, OLD, 'y', .006, rn=(.4, .4, .4)))
y0, h = Y['stone']; back(y0, h, MORTAR, z=-.022); yy = y0; hs = cuts(3, .17, .42)                                    # granite, roughly in courses
for a, b in zip(hs, hs[1:]):
    s = R.uniform(0, 1); c = cuts(16, .24, .78)
    for p, q in zip(c, c[1:]):
        for sh in ((0, -16) if q + s > 16 else (0,)):
            st = R.getstate() if sh == 0 else st; R.setstate(st) if sh else None
            if sh == 0 and R.random() < .16 and q - p > .3 and b - a > .27: m_ = a + (b - a) * R.uniform(.4, .6); rock(p + s + .012 + sh, y0 + a + .010, q - p - .024, m_ - a - .020, R.uniform(.055, .090), STONE); rock(p + s + .012 + sh, y0 + m_ + .010, q - p - .024, b - m_ - .020, R.uniform(.055, .090), STONE)
            else: rock(p + s + .012 + sh, y0 + a + .010, q - p - .024, b - a - .020, R.uniform(.055, .095), STONE)

# windows and doors, eight cells of 2 x 2 m
y0, _ = Y['win']; back(y0, 2., OLD, z=-.10)
def frame(x0, x1, y0, y1, w, m, z=.03): slab(x0, x1, y0, y0 + w, -.09, z, m); slab(x0, x1, y1 - w, y1, -.09, z, m); slab(x0, x0 + w, y0 + w, y1 - w, -.09, z, m, 'y'); slab(x1 - w, x1, y0 + w, y1 - w, -.09, z, m, 'y')
def pane(x0, x1, y0, y1, g, curt=None, nx=2, ny=3, m=CREAM):
    add([(x0, y0, -.085), (x1, y0, -.085), (x1, y1, -.085), (x0, y1, -.085)], [(0, 1, 2, 3)], g, [(0, 0, 0), (x1 - x0, 0, 0), (x1 - x0, 1, 0), (0, 1, 0)])
    if curt is not None:
        c, wd = curt; W = (x1 - x0) * wd                                                                          # two curtains, gathered at the side
        for sd in (0, 1):
            P, Q, n = [], [], 26
            for j in range(2):
                for i in range(n + 1): u = i / n; x = u * W * (1 - .18 * (j == 0) * 0); P.append(((x0 + x) if sd == 0 else (x1 - x), y0 if j == 0 else y1, -.078 + .010 * math.sin(u * W / .021)))
            for i in range(n): Q.append((i, i + 1, n + 2 + i, n + 1 + i) if sd == 0 else (i + 1, i, n + 1 + i, n + 2 + i))
            add(P, Q, c, [(p[0] * 3, p[1], 0) for p in P])
    for i in range(1, nx): x = x0 + (x1 - x0) * i / nx; slab(x - .016, x + .016, y0, y1, -.09, -.045, m, 'y', .004)
    for j in range(1, ny): y = y0 + (y1 - y0) * j / ny; slab(x0, x1, y - .012, y + .012, -.09, -.050, m, 'x', .004)
def shutter(x0, x1, y0, y1, m, kind=0):
    c0 = (R.random(), R.random(), R.random()); hue = lambda: tuple(min(1, max(0, q + R.uniform(-.13, .13))) for q in c0); frame(x0, x1, y0, y1, .055, m, .035); ym = (y0 + y1) / 2; slab(x0, x1, ym - .03, ym + .03, -.05, .035, m)
    if kind == 0:                                                                                                  # louvres
        for a, b in ((y0 + .055, ym - .03), (ym + .03, y1 - .055)):
            n = int((b - a) / .042)
            for i in range(n): slab(x0 + .055, x1 - .055, a + (b - a) * i / n, a + (b - a) * (i + .82) / n, -.05, .012, m, 'x', .004, (0, -.45), hue())
    else:                                                                                                          # boards with a small diamond sawn out
        c = [x0 + .055 + (x1 - x0 - .11) * i / 3 for i in range(4)]
        for a, b in zip(c, c[1:]): slab(a + .002, b - .002, y0 + .05, y1 - .05, -.05, .012, m, 'y', .005, rn=hue())
        cx, cy = (x0 + x1) / 2, y1 - .32; outline([(cx, cy - .06), (cx + .038, cy), (cx, cy + .06), (cx - .038, cy)], .005, .0135, GAP, bev=.0005)
def window(cx, w, h, yb, g, curt, m, sh=None, kind=0, nx=2, ny=3):
    x0, x1 = cx - w / 2, cx + w / 2; frame(x0 - .07, x1 + .07, yb - .07, yb + h + .07, .07, m); frame(x0, x1, yb, yb + h, .035, m, -.02); pane(x0 + .035, x1 - .035, yb + .035, yb + h - .035, g, curt, nx, ny, m)
    if sh: s = (2. - w - .14) / 2 - .01; shutter(cx - 1 + .005, cx - 1 + s, yb - .05, yb + h + .05, sh, kind); shutter(cx + 1 - s, cx + 1 - .005, yb - .05, yb + h + .05, sh, kind)
for i in range(8): slab(i * 2 + .002, i * 2 + 1.998, y0 + .002, y0 + 1.998, -.10, -.088, OLD, 'x', .002)
window(1, .92, 1.28, y0 + .40, GLASS, (CURT0, .20), CREAM, RED, 0); window(3, .92, 1.28, y0 + .40, GLOW, (CURT, .24), CREAM, RED, 0); window(5, .92, 1.28, y0 + .40, GLASS, (CURT0, .30), CREAM, CREAM, 1)
window(7, 1.72, 1.50, y0 + .30, GLOW, (CURT, .10), PALE, nx=4, ny=2); window(9, 1.72, 1.50, y0 + .30, GLASS, (CURT0, .12), PALE, nx=4, ny=2)
window(10.62, .92, 1.90, y0 + .05, GLASS, (CURT0, .28), CREAM, nx=2, ny=4); window(11.60, .56, 1.28, y0 + .40, GLASS, (CURT0, .3), CREAM, nx=1, ny=3)        # door to the balcony with its side light
frame(12.36, 13.64, y0 + .0, y0 + 1.98, .10, OLD, .05); c = [12.46 + 1.08 * i / 6 for i in range(7)]                    # house door: boards, iron straps, a small lit pane
for a, b in zip(c, c[1:]): slab(a + .003, b - .003, y0 + .02, y0 + 1.88, -.09, R.uniform(-.004, .004), RED, 'y', .007)
for q in (.34, 1.42): slab(12.48, 13.40, y0 + q, y0 + q + .055, -.02, .016, IRON, 'x', .004)
for q in (.34, 1.42):
    for i in range(5): disc(12.56 + i * .19, y0 + q + .028, .012, 0, .020, IRON, 8, .006)
disc(13.42, y0 + .98, .035, 0, .03, BRASS, 14, .02)
slab(12.06, 12.30, y0 + 1.05, y0 + 1.42, -.08, .05, IRON, 'y', .01); slab(12.09, 12.27, y0 + 1.09, y0 + 1.38, .04, .07, LAMP, 'y', .02)
window(15, .78, .98, y0 + .56, GLOW, (CURT, .2), OLD, GREEN, 1, 2, 2)

y0, h = Y['rail1']; back(y0, h); n = 72; w_ = 16 / n                                                                   # balcony front: sawn boards, their notches meet as diamonds
for i in range(n):
    a, b = i * w_ + .003, (i + 1) * w_ - .003; yb, yt = y0 + .05, y0 + 1.03; q = .046; L = [(a, yb), ((a + b) / 2, yb - .035), (b, yb)]; L += [(b, yb + .20), (b - q * .6, yb + .27), (b, yb + .34), (b, yb + .46), (b - q, yb + .58), (b, yb + .70), (b, yt), (a, yt), (a, yb + .70), (a + q, yb + .58), (a, yb + .46), (a, yb + .34), (a + q * .6, yb + .27), (a, yb + .20)]
    outline(L, -.04, R.uniform(-.004, .006), R.choices((LARCH, OLD, PALE), (.55, .3, .15))[0], 'y', .005)
for a, b in zip((0, 4, 8, 12), (4, 8, 12, 16)): slab(a + .003, b - .003, y0 + 1.0, y0 + 1.115, -.04, .055, OLD, 'x', .014, wane=.002); slab(a + .003, b - .003, y0 + .10, y0 + .17, -.04, .030, LARCH, 'x', .008)
y0, h = Y['rail2']; back(y0, h)                                                                                       # crossed laths between posts
for i in range(16):
    a = i + .05; b = i + .95; o = .032
    for (xa, ya, xb, yb) in ((a, .16, b, .96), (a, .96, b, .16)): d = Vector((xb - xa, yb - ya)).normalized(); nn = Vector((-d.y, d.x)) * o; z = .0 if ya < .5 else .018; outline([(xa - nn.x, y0 + ya - nn.y), (xb - nn.x, y0 + yb - nn.y), (xb + nn.x, y0 + yb + nn.y), (xa + nn.x, y0 + ya + nn.y)], -.04, z, LARCH if ya < .5 else PALE, 'x', .005)
    slab(i - .05 if i else 0, i + .05, y0, y0 + 1.0, -.04, .042, OLD, 'y', .010, rn=(.3, .5, .5)); disc(i + .5, y0 + .56, .055, .0, .034, RED, 18, .008)
slab(15.95, 16.05, y0, y0 + 1.0, -.04, .042, OLD, 'y', .010, rn=(.3, .5, .5))
for a, b in zip((0, 5, 10), (5, 10, 16)): slab(a + .003, b - .003, y0 + 1.0, y0 + 1.115, -.04, .060, OLD, 'x', .014, wane=.002); slab(a + .003, b - .003, y0 + .08, y0 + .16, -.04, .036, LARCH, 'x', .008)
y0, h = Y['shingle']; back(y0, h, OLD)                                                                               # split shingles in seven courses
for k in range(7, -1, -1):
    c = cuts(16, .09, .19)
    for a, b in zip(c, c[1:]): slab(a + .003, b - .003, max(y0, y0 + k / 7 - .035 + R.uniform(-.012, .012)), min(y0 + h, y0 + k / 7 + .26), -.05, .012, R.choices((OLD, LARCH, PALE), (.62, .33, .05))[0], 'y', .004, (R.uniform(-.05, .05), -.10), wane=.002)
y0, h = Y['beam']                                                                                                    # two long beams, one dark and one lighter
for k, ms in enumerate(((OLD, OLD), (LARCH, PALE))):
    for a, b, m in zip((0, 7.4), (7.4, 16), ms): slab(a, b, y0 + k * .25, y0 + (k + 1) * .25, -.05, 0, m, 'x', .012, rn=(R.uniform(.3, .6), R.random(), R.random()))
y0, h = Y['misc']; S = 1.25; cell = lambda i, m, z=0.: add([(i * S, y0, z), ((i + 1) * S, y0, z), ((i + 1) * S, y0 + h, z), (i * S, y0 + h, z)], [(0, 1, 2, 3)], m, [(i * S, y0, 0), ((i + 1) * S, y0, 0), ((i + 1) * S, y0 + h, 0), (i * S, y0 + h, 0)])
cell(0, SNOWM); cell(1, OLD, -.05); disc(1.5 * S, y0 + S / 2, .60, -.05, 0, PALE, 40)                                      # snow | sawn end of a log
for i in range(9): r = .06 + i * .058; n = 48; P = [(1.5 * S + (r + d) * math.cos(a) * (1 + .03 * math.sin(3 * a + i)), y0 + S / 2 + (r + d) * math.sin(a) * (1 + .03 * math.sin(3 * a + i)), .0015) for a in (2 * math.pi * k / n for k in range(n)) for d in (0, .012 + .008 * R.random())]; add(P, [(2 * k, 2 * ((k + 1) % n), 2 * ((k + 1) % n) + 1, 2 * k + 1) for k in range(n)], LARCH, P)
cell(2, IRON); 
for i, m in ((3, RED), (4, CREAM), (5, GREEN)):
    for k in range(5): slab(i * S + .002, (i + 1) * S - .002, y0 + k * h / 5 + .002, y0 + (k + 1) * h / 5 - .002, -.03, 0, m, 'x', .004)
cell(6, LAMP); cell(7, ICE); cell(8, BRASS); cell(9, GAP); cell(11, GLASS); cell(12, MORTAR)

back(y0, h, GAP, 10 * S, 11 * S, -.10)                                                                      # straw: a mat of pressed stalks
for i in range(2600):
    a = R.gauss(0, .33) if R.random() < .85 else R.uniform(-1.5, 1.5); L = R.uniform(.10, .42); cx, cy = 10 * S + R.random() * S, y0 + R.random() * h; d = Vector((math.cos(a), math.sin(a))) * L / 2; o = Vector((-d.y, d.x)).normalized() * R.uniform(.0028, .0055); z = -.09 + .10 * i / 2600; P = [Vector((cx, cy)) + q for q in (-d - o, d - o, d + o, -d + o)]; P = [(min(11 * S - .001, max(10 * S + .001, p.x)), min(y0 + h - .001, max(y0 + .001, p.y))) for p in P]
    outline(P, z - .004, z + .002, STRAW, 'x', .001)

# ---------- one mesh, three pictures
me = bpy.data.meshes.new('sheet'); me.from_pydata(V, [], F); ob = bpy.data.objects.new('sheet', me); C.collection.objects.link(ob)
for m in sorted(IDX, key=IDX.get): me.materials.append(m.m)
me.polygons.foreach_set('material_index', MI)
for n, d in (('lc', LC), ('rn', RN)): a = me.attributes.new(n, 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', np.array(d, 'f4').ravel())
me.update(); print('faces', len(F))
cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); C.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 16; cam.location = (8, 8, 5); w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0, 0, 0)
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 0; sc.render.resolution_x = sc.render.resolution_y = RES; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '16'; sc.render.filter_size = 1.2
for what, spp in (('col', 24), ('nrm', 24), ('ao', 12), ('lit', 8)):
    for m in MATS: m.show(what)
    sc.cycles.samples = spp; sc.render.filepath = f'{OUT}/_{what}.png'; bpy.ops.render.render(write_still=True); print(what, flush=True)
