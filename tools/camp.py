# Expedition camp gear, modelled for the game: python tools/camp.py assets   (needs bpy)
# Three tents (dome, tunnel, the mess tent of a base camp), a wall of cut snow blocks, barrels, oxygen bottles with packs, a refuge. Colour is in the vertices.
import bpy, bmesh, math, random, sys, os, gzip
from mathutils import Vector, Matrix, noise
OUT = sys.argv[-1]; random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True); C = bpy.context.scene
M = bpy.data.materials.new('v'); M.use_nodes = True
a = M.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'col'; M.node_tree.links.new(a.outputs['Color'], M.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
lin = lambda c: tuple(((v / 255) / 12.92 if v / 255 <= .04045 else (((v / 255) + .055) / 1.055) ** 2.4) for v in ((c >> 16) & 255, (c >> 8) & 255, c & 255))

class Mesh:
    def __init__(s): s.v, s.f, s.c = [], [], []
    def vert(s, p): s.v.append(tuple(p)); return len(s.v) - 1
    def face(s, ids, col): s.f.append(ids); s.c.append(col)
    def quad(s, p, col): s.face([s.vert(q) for q in p], col)
    def cord(s, a, b, r, col):
        a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = d.orthogonal().normalized() * r; w = d.cross(u)
        ring = lambda p: [s.vert(p + u), s.vert(p + w), s.vert(p - u * .5 - w * .5)]
        A, B = ring(a), ring(b)
        for i in range(3): s.face([A[i], A[(i + 1) % 3], B[(i + 1) % 3], B[i]], col)
    def box(s, c, sz, col, rz=0, jit=0):
        R = Matrix.Rotation(rz, 3, 'Z')
        P = [s.vert(Vector(c) + R @ Vector((x * sz[0] / 2 + random.uniform(-jit, jit), y * sz[1] / 2 + random.uniform(-jit, jit), z * sz[2] / 2 + random.uniform(-jit, jit)))) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
        for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)): s.face([P[i] for i in f], col)
    def object(s, name):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], s.f); me.update()
        at = me.color_attributes.new('col', 'FLOAT_COLOR', 'CORNER')
        for p in me.polygons:
            c = s.c[p.index]; many = isinstance(c, list); p.use_smooth = many
            for k, li in enumerate(p.loop_indices): at.data[li].color = (*(c[k] if many else lin(c)), 1)
        me.color_attributes.active_color = at; me.materials.append(M)
        o = bpy.data.objects.new(name, me); C.collection.objects.link(o); return o

def shade(c, k): return sum(min(255, int(((c >> s) & 255) * k)) << s for s in (16, 8, 0))

FLY = 'fly'                                                      # cloth takes its colour in the game: stored as (k, 0, k), see props.js

def vcol(c, k=1): return (k, 0.0, k) if c == FLY else tuple(v * k for v in lin(c))

def grid(m, P, ni, nj, col, wrap=False, flip=False):
    """a smooth sheet P(i, j) with a colour for each vertex: col(i, j, p)"""
    I = [[None] * (nj + 1) for _ in range(ni + 1)]; K = {}
    for i in range(ni + (0 if wrap else 1)):
        for j in range(nj + 1): p = P(i, j); I[i][j] = m.vert(p); K[I[i][j]] = col(i, j, p)
    if wrap: I[ni] = I[0]
    for i in range(ni):
        for j in range(nj): q = [I[i][j], I[i + 1][j], I[i + 1][j + 1], I[i][j + 1]]; q = q[::-1] if flip else q; c = [K[v] for v in q]; key = [v[1] == 0 and v[0] == v[2] for v in c]; m.face(q, c if all(key) or not any(key) else [c[0]] * 4)

def line(m, pts, r, col, n=5):
    """a cord through points, smooth"""
    pts = [Vector(p) for p in pts]; R = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized(); u = d.cross(Vector((.3, .2, 1))).normalized(); w = d.cross(u); R.append([m.vert(p + (u * math.cos(k / n * 6.2832) + w * math.sin(k / n * 6.2832)) * r) for k in range(n)])
    c = [vcol(col)] * 4
    for A, B in zip(R, R[1:]):
        for k in range(n): m.face([A[k], A[(k + 1) % n], B[(k + 1) % n], B[k]], c)

def nz(x, y, z=0): return noise.noise(Vector((x, y, z)))

def bank(m, rx, ry, wind=1.0, seed=0, n=64):
    """spindrift banked against the foot of a tent: deep on the side the wind comes from, scoured on the other"""
    prof = [(1.62, -.14), (1.38, .02), (1.18, .13), (1.05, .20), (.94, .13), (.86, -.04)]
    def P(i, j):
        t = i / n * 6.2832; k, z = prof[j]; w = .55 + .75 * max(0, -math.cos(t)) * wind + .5 * nz(math.cos(t) * 1.7, math.sin(t) * 1.7, seed) + .25 * nz(math.cos(t) * 5, math.sin(t) * 5, seed); k2 = 1 + (k - 1) * (.75 + .5 * w) if k > 1 else k
        return (math.cos(t) * rx * k2, math.sin(t) * ry * k2, z * (w if z > 0 else 1) + .02 * nz(math.cos(t) * 9, math.sin(t) * 9, j))
    grid(m, P, n, len(prof) - 1, lambda i, j, p: vcol(0xe6ecf4, .96 + .08 * nz(p[0] * 3, p[1] * 3, 5)), wrap=True)

def peg(m, top, foot):
    """a guy line with its slider, tied to a snow stake"""
    a, b = Vector(top), Vector(foot); line(m, [a, a.lerp(b, .5) - Vector((0, 0, .02)), b], .005, 0xc9b23a, 4); q = a.lerp(b, .72); d = (b - a).normalized() * .05; line(m, [q - d, q + d], .011, 0x23272c, 4); m.box(b + Vector((0, 0, -.02)), (.035, .02, .22), 0xa9b0b7, math.atan2(foot[1], foot[0]))

def dome():
    """a geodesic tent for four seasons: three poles that cross, cloth drawn tight between them, a porch at the front"""
    m = Mesh(); RX, RY, H, NA, NH = 1.26, 1.10, 1.16, 88, 26; PL = [(math.cos(f), math.sin(f), d) for f, d in ((math.pi / 6, .20), (math.pi / 2, -.20), (5 * math.pi / 6, .20))]
    def S(a, t):
        c, z = max(math.cos(t), 0) ** .74, math.sin(t) ** .92; x, y = math.cos(a) * c * RX, math.sin(a) * c * RY
        d = min(abs(n0 * x + n1 * y - e) for n0, n1, e in PL); k = (1 - math.exp(-(d / .17) ** 1.4)) * math.sin(min(t * 1.5, math.pi / 2)) ** .7; sag = 1 - .105 * k + .007 * nz(a * 9, t * 7, 3) * k + .05 * max(0, .10 - t) / .10
        v = math.exp(-(math.atan2(math.sin(a), math.cos(a)) / .40) ** 2) * (1 - math.sin(t)) ** 1.1; return Vector((x * sag + .62 * v, y * sag * (1 - .1 * v), z * H * (1 - .06 * k) * (1 - .03 * v)))
    def on(x, y):                                                # the point of the cloth above a place on the floor plan
        a = math.atan2(y / RY, x / RX); lo, hi = 0, math.pi / 2
        for _ in range(22):
            t = (lo + hi) / 2; q = S(a, t)
            if math.hypot(q.x, q.y) > math.hypot(x, y): lo = t
            else: hi = t
        return S(a, lo)
    def col(i, j, p):
        z = p.z; a = i / NA * 6.2832; seg = int(((a + .26) / 6.2832 * 6) % 6); k = (.62, .70, .58, .66, .60, .68)[seg] * (.93 + .14 * nz(p.x * 2.2, p.y * 2.2, z * 2) + .10 * z)
        return vcol(0x24272b, .9 + .3 * z) if z < .13 else vcol(FLY, k * (.72 if z < .20 else 1))
    grid(m, lambda i, j: S(i / NA * 6.2832, (j / NH) ** 1.15 * math.pi / 2 * .9995), NA, NH, col, wrap=True)
    for n0, n1, e in PL:                                         # pole sleeves, foot to foot
        L = math.sqrt(1 - .03); pts = []
        for k in range(37):
            u = math.cos(k / 36 * math.pi) * L; x, y = n0 * e - n1 * u * RX * .99, n1 * e + n0 * u * RX * .99; r = math.hypot(x / RX, y / RY)
            if r > .999: x /= r * 1.001; y /= r * 1.001
            q = on(x, y); pts.append(q * 1.006 + Vector((0, 0, .004)))
        line(m, pts, .015, 0x1d2024, 6)
    zp = [S(a, t) * 1.004 for a, t in [(.30 * math.sin(k / 24 * math.pi * 1.0 - math.pi / 2) if False else .34 * math.cos(k / 24 * math.pi), .10 + .72 * math.sin(k / 24 * math.pi) ** .8) for k in range(25)]]; line(m, zp, .009, 0x15171a, 4)   # the zip of the porch
    line(m, [S(0, .06 + .76 * k / 12) * 1.004 for k in range(13)], .007, 0x15171a, 4)
    m.box(S(math.pi, .95) * 1.01, (.20, .30, .05), 0x2b2f34)
    for a in (.62, 1.57, 2.55, 3.73, 4.71, 5.66): t = S(a, .62); peg(m, t, (math.cos(a) * 2.25, math.sin(a) * 2.05, -.02))
    peg(m, S(0, .5), (2.75, .1, -.02)); bank(m, RX * 1.02, RY * 1.02, 1.0, 1)
    return m

def tunnel():
    """a tunnel tent on three hoops, closed at both ends, the tail turned to the wind"""
    m = Mesh(); L, NA, NL = 3.3, 26, 60; HO = (.17, .47, .78)
    def S(s, t):
        e = max(0, 1 - abs(2 * s - 1) ** 4.2) ** .58; x = (s - .5) * L; h, w = (1.10 - .30 * (1 - s) ** 1.5) * e, (.86 - .16 * (1 - s) ** 1.6) * (.25 + .75 * e) * min(1, e * 6)
        d = min(abs(s - q) for q in HO) * L; k = (1 - math.exp(-(d / .24) ** 1.4)) * math.sin(t); r = 1 - .075 * k + .007 * nz(s * 21, t * 4, 9) * k
        return Vector((x, math.cos(t) * w * r * (1 + .05 * (1 - math.sin(t)) ** 4), math.sin(t) ** .82 * h * r))
    def col(j, i, p): k = (.58 + .10 * ((p.x * 1.2 + 9) % 1 > .5)) * (.94 + .12 * nz(p.x * 2, p.y * 2, p.z * 2) + .08 * p.z); return vcol(0x24272b, .9) if p.z < .11 else vcol(FLY, k)
    grid(m, lambda j, i: S(j / NL * .998 + .001, i / NA * math.pi), NL, NA, col, flip=True)
    for q in HO: line(m, [S(q, k / 24 * math.pi) * 1.008 for k in range(25)], .015, 0x1d2024, 6)
    line(m, [S(.80 + .155 * math.sin(k / 20 * math.pi) ** .7 * 1.0, .35 + 2.44 * k / 20) * 1.004 for k in range(21)], .009, 0x15171a, 4)
    for q in HO:
        for t, y in ((.75, -1), (2.39, 1)): p = S(q, t); peg(m, p, (p.x + (q - .47) * 1.1, -y * 1.95, -.02))
    peg(m, S(.95, 1.57), (2.75, 0, -.02)); peg(m, S(.05, 1.57), (-2.6, 0, -.02)); bank(m, L * .50, .92, 1.3, 4)
    return m

def mess():
    """the big tent of a base camp where everyone eats: canvas over a frame, roped down"""
    m = Mesh(); LX, LY, W, H = 2.9, 2.0, 1.55, 2.45
    def roof(i, j): u, v = i / 24 * 2 - 1, j / 20 * 2 - 1; y = v * (LY + .22); z = H - (H - W) * abs(v) ** .94 - .07 * (1 - abs(abs(v) * 2 - 1)) - .05 * (1 - (u * 3 % 1 * 2 - 1) ** 2) * (1 - abs(v)) - (.16 if abs(v) > .98 else 0) + .012 * nz(u * 7, v * 7, 2); return Vector((u * (LX + .15), y, z))
    grid(m, roof, 24, 20, lambda i, j, p: vcol(FLY, .64 * (.94 + .10 * nz(p.x, p.y, 1)) * (.8 if j in (0, 20) else 1)))
    def side(s, n, f):
        def P(i, j): u, v = i / n * 2 - 1, j / 8; b = .05 * math.sin(v * math.pi) * (1 - (u * 2.5 % 1 * 2 - 1) ** 2) + .012 * nz(u * 6, v * 5, s); return f(u, v, b)
        return P
    for s in (-1, 1):
        grid(m, side(s, 20, lambda u, v, b: Vector((u * LX, s * (LY - b), v * (W + .05)))), 20, 8, lambda i, j, p: vcol(0x24272b) if j == 0 else vcol(0xc9d3da, .8) if 3 <= j <= 5 and i % 6 in (2, 3, 4) else vcol(FLY, .56), flip=s > 0)
        grid(m, side(s + 5, 16, lambda u, v, b: Vector((s * (LX - b), u * LY, v * (W + (H - W) * (1 - abs(u)) - .04)))), 16, 8, lambda i, j, p: vcol(0x17191c) if s > 0 and 6 <= i <= 9 and j < 7 else vcol(0x24272b) if j == 0 else vcol(FLY, .60), flip=s < 0)
        for x in (-LX, 0, LX): peg(m, (x, s * (LY + .2), W - .02), (x * 1.12, s * 3.7, -.02))
    bank(m, LX * 1.12, LY * 1.15, .3, 8); return m

def drums():
    """blue barrels, as every expedition ships its food in, and a pile of kit bags"""
    m = Mesh(); R = random.Random(4)
    def drum(x, y, a, lie, c):
        A = Matrix.Rotation(a, 3, 'Z') @ (Matrix.Rotation(math.pi / 2, 3, 'Y') if lie else Matrix.Identity(3)); o = Vector((x, y, .22 if lie else -.03)); pr = [(0, 0), (.21, 0), (.235, .03), (.245, .2), (.25, .22), (.245, .25), (.245, .42), (.25, .44), (.245, .47), (.235, .62), (.20, .66), (.20, .68), (.225, .68), (.225, .75), (.20, .765), (0, .77)]
        grid(m, lambda i, j: o + A @ Vector((math.cos(i / 20 * 6.2832) * pr[j][0], math.sin(i / 20 * 6.2832) * pr[j][0], pr[j][1])), 20, len(pr) - 1, lambda i, j, p: vcol(0x17191c) if j > 10 else vcol(c), wrap=True)
    for x, y, l in ((0, 0, 0), (.53, .06, 0), (.24, .47, 0), (-.5, .2, 0), (-.28, -.55, 1), (.95, .55, 0)): drum(x, y, R.uniform(0, 6), l, 0x17468c if R.random() < .8 else 0x1b57a0)
    for x, y, z, a, c in ((1.2, -.45, .18, .3, 0xb0651a), (1.35, -.2, .42, .9, 0x8c1f1a), (1.6, -.55, .18, 1.2, 0x20242a), (.7, -.75, .18, 2.2, 0xc49a1c)):
        A = Matrix.Rotation(a, 3, 'Z'); grid(m, lambda i, j: Vector((x, y, z)) + A @ Vector(((j / 12 - .5) * .82, math.cos(i / 16 * 6.2832) * .19 * (1 - abs(j / 6 - 1) ** 6) ** .5 * (1 + .1 * nz(j * .5, i * .5, x * 9)), math.sin(i / 16 * 6.2832) * .17 * (1 - abs(j / 6 - 1) ** 6) ** .5)), 16, 12, lambda i, j, p: vcol(0x15171a) if j in (4, 8) else vcol(c, .9 + .2 * nz(i, j)), wrap=True)
    return m

def wall():
    """a curved wall of snow cut with a saw, its edges rounded by the wind, some of it fallen"""
    m = Mesh(); R = random.Random(11)
    def block(c, s, rz, tilt=0):
        A = Matrix.Rotation(rz, 3, 'Z') @ Matrix.Rotation(tilt, 3, 'X'); sd = R.random() * 90
        def P(i, j):                                             # a rounded box as a squashed sphere
            a, t = i / 20 * 6.2832, (j / 10 - .5) * math.pi; sp = lambda v, e: math.copysign(abs(v) ** e, v); v = Vector((sp(math.cos(a), .32) * sp(math.cos(t), .32) * s[0] / 2, sp(math.sin(a), .32) * sp(math.cos(t), .32) * s[1] / 2, sp(math.sin(t), .32) * s[2] / 2)); return Vector(c) + A @ (v * (1 + .10 * nz(v.x * 6 + sd, v.y * 6, v.z * 6)))
        grid(m, P, 20, 10, lambda i, j, p: vcol(0xe4eaf3, .95 + .07 * nz(p.x * 5, p.y * 5, p.z * 5)), wrap=True)
    for row in range(3):
        n = 9 - row
        for i in range(n):
            a = (i + .5 * row - (n - 1) / 2 - row * .25) * .235
            if row == 2 and R.random() < .45 or row == 1 and R.random() < .12: continue
            block((math.sin(a) * 2.5, -math.cos(a) * 2.5 + R.uniform(-.03, .03), .12 + row * .27), (.56, .26, .28), a + R.uniform(-.05, .05), R.uniform(-.05, .05))
    for a, r in ((.6, 3.0), (-.4, 3.1), (.1, 2.05)): block((math.sin(a) * r, -math.cos(a) * r, .05), (.5, .26, .27), R.uniform(0, 3), R.uniform(.2, .5))
    return m

def stores():
    """oxygen bottles, a duffel or two, a shovel and an axe stood in the snow"""
    m = Mesh()
    def tube(a, b, r, col, n=10):
        a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = d.orthogonal().normalized(); w = d.cross(u)
        ring = lambda p: [m.vert(p + (u * math.cos(i / n * 6.2832) + w * math.sin(i / n * 6.2832)) * r) for i in range(n)]
        A, B = ring(a), ring(b)
        for i in range(n): m.face([A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]], col)
        m.face(A[::-1], col); m.face(B, col)
    for i in range(5):
        x, y = -.5 + i * .17 + random.uniform(-.02, .02), random.uniform(-.06, .06); col = (0xd8a21a, 0x9aa3ad, 0xc65a14)[i % 3]
        tube((x, y - .3, .09), (x, y + .24, .09), .075, col); tube((x, y + .24, .09), (x, y + .33, .09), .026, 0x30343a)
    for x, y, col in ((.75, .3, 0x20242a), (.95, -.25, 0x7a1f18), (.55, -.55, 0x1d3f73)): tube((x - .3, y, .17), (x + .3, y + .12, .17), .17, col, 12); m.cord((x - .12, y + .03, .35), (x + .14, y + .08, .35), .014, 0x111316)
    m.cord((-.95, .1, -.1), (-.85, .12, 1.0), .018, 0x8a9096); m.box((-.84, .12, 1.04), (.26, .03, .06), 0x50565e)
    m.cord((-1.1, -.3, -.1), (-1.14, -.34, .75), .022, 0x6b4a2c); m.box((-1.15, -.35, .9), (.24, .04, .3), 0xb81f1a)
    return m

def hut():
    """a high refuge: stone footing, a skin of weathered metal, small windows, a low pitched roof under snow"""
    m = Mesh()
    for i in range(26):
        a = i / 26 * 6.2832; m.box((max(-2.4, min(2.4, math.cos(a) * 3.0)), max(-1.7, min(1.7, math.sin(a) * 2.2)), .2), (.75, .6, .55), shade(0x6d665e, random.uniform(.8, 1.15)), 0, .09)
    m.box((0, 0, 1.45), (4.6, 3.2, 2.2), 0x8d939a)
    for i in range(16): x = -2.2 + i * .295; m.box((x, 0, 1.45), (.03, 3.24, 2.2), 0x6f757c)
    for s in (-1, 1):
        a = [(-2.45, s * 1.75, 2.5), (2.45, s * 1.75, 2.5), (2.45, 0, 3.35), (-2.45, 0, 3.35)]
        m.quad(a if s < 0 else a[::-1], 0x5a2f27); b = [(x, y * .8, z + .09) for x, y, z in a]; m.quad(b if s < 0 else b[::-1], 0xe9eef5)
    for x in (-2.3, 2.3): m.face([m.vert((x, -1.6, 2.55)), m.vert((x, 1.6, 2.55)), m.vert((x, 0, 3.33))], 0x80868d)
    for x in (-1.5, -.5, .9, 1.7):
        for s in (-1, 1): m.box((x, s * 1.62, 1.75), (.5, .06, .45), 0x1c2430); m.box((x, s * 1.66, 1.5), (.62, .09, .07), 0xb8bec4)
    m.box((2.33, 0, 1.15), (.08, .85, 1.55), 0x3a241c)
    return m

for o in (dome, tunnel, mess, drums, wall, stores, hut): o().object(o.__name__)
bpy.ops.export_scene.gltf(filepath=OUT + '/camp.glb', export_format='GLB', export_animations=False, export_yup=True, export_vertex_color='ACTIVE', export_materials='EXPORT', export_normals=True)
raw = open(OUT + '/camp.glb', 'rb').read(); open(OUT + '/camp.glb.bin', 'wb').write(gzip.compress(raw, 9)); os.remove(OUT + '/camp.glb'); print('camp', len(raw), os.path.getsize(OUT + '/camp.glb.bin'))
