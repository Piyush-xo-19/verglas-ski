# Expedition camp gear, modelled for the game: python tools/camp.py assets   (needs bpy)
# Two tents (dome, tunnel), a wall of cut snow blocks, oxygen bottles with packs. Colour is in the vertices.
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
        at = me.color_attributes.new('col', 'BYTE_COLOR', 'CORNER')
        for p in me.polygons:
            for li in p.loop_indices: at.data[li].color = (*lin(s.c[p.index]), 1)
        me.color_attributes.active_color = at; me.materials.append(M)
        o = bpy.data.objects.new(name, me); C.collection.objects.link(o); return o

def shade(c, k): return sum(min(255, int(((c >> s) & 255) * k)) << s for s in (16, 8, 0))

def skirt(m, rx, ry, n=36):
    """spindrift banked against the foot of a tent, and blocks of snow weighing the flaps down"""
    for i in range(n):
        a, b = i / n * 6.2832, (i + 1) / n * 6.2832
        def ring(t, k, z): return (math.cos(t) * rx * k, math.sin(t) * ry * k, z + .05 * noise.noise(Vector((math.cos(t) * 3, math.sin(t) * 3, k))))
        m.quad([ring(a, 1.22, -.06), ring(b, 1.22, -.06), ring(b, 1.06, .13), ring(a, 1.06, .13)], 0xe9eef5)
        m.quad([ring(a, 1.06, .13), ring(b, 1.06, .13), ring(b, .93, .04), ring(a, .93, .04)], 0xdfe6f0)

def dome(colour):
    m = Mesh(); R, H, NA, NH = 1.25, 1.12, 48, 12
    def P(i, j):
        a, t = i / NA * 6.2832, j / NH * math.pi / 2
        pole = abs(math.cos(a * 3)) ** .35                       # six pole feet; the cloth sags between them
        sag = 1 - .11 * (1 - pole) * math.sin(t * 2) ** .8 - .012 * noise.noise(Vector((a * 7, t * 9, 1)))
        return Vector((math.cos(a) * math.cos(t) ** .82 * R * sag * 1.08, math.sin(a) * math.cos(t) ** .82 * R * sag, math.sin(t) ** .9 * H * sag))
    for i in range(NA):
        for j in range(NH):
            a = (i + .5) / NA * 6.2832; door = abs(math.atan2(math.sin(a), math.cos(a))) < .42 and j < 6
            col = 0x2a2d31 if j < 2 else shade(colour, .93 + .14 * abs(math.cos(a * 3)) + random.uniform(-.03, .03))
            if door: col = 0x1b1e22 if j < 4 else shade(colour, .55)
            m.quad([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], col)
    for k in range(6):                                           # pole sleeves
        i = k * NA // 6
        for j in range(NH): m.cord(P(i, j) * 1.012, P(i, j + 1) * 1.012, .014, 0x22262b)
    for k in range(6):
        a = (k + .5) / 6 * 6.2832; top = P(int((k + .5) * NA / 6), 6); peg = Vector((math.cos(a) * 2.3, math.sin(a) * 2.1, .02))
        m.cord(top, peg, .007, 0x3a4048); m.box(peg, (.10, .05, .16), 0x50565e, a)
    skirt(m, R * 1.08, R)
    return m

def tunnel(colour):
    m = Mesh(); L, NA, NL = 2.7, 14, 22
    def P(i, j):
        t, s = i / NA * math.pi, j / NL; x = (s - .5) * L
        h = .98 - .34 * s ** 1.6; w = .82 - .2 * s ** 2
        hoop = abs(math.cos(s * math.pi * 3)) ** .4; k = 1 - .09 * (1 - hoop) * math.sin(t) - .012 * noise.noise(Vector((i * 1.3, j * .9, 2)))
        return Vector((x, math.cos(t) * w * k, math.sin(t) ** .8 * h * k))
    for j in range(NL):
        for i in range(NA): m.quad([P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)], 0x2a2d31 if i in (0, NA - 1) else shade(colour, (.9 if i % 2 else 1.0) + random.uniform(-.04, .04)))
    for j, col in ((0, 0x1b1e22), (NL, shade(colour, .6))):
        c = m.vert((P(0, j).x, 0, .02)); ring = [m.vert(P(i, j)) for i in range(NA + 1)]
        for i in range(NA): m.face([c, ring[i], ring[i + 1]], col)
    for s in (0, 1 / 3, 2 / 3, 1):
        j = round(s * NL)
        for i in range(NA): m.cord(P(i, j) * 1.01, P(i + 1, j) * 1.01, .013, 0x22262b)
    for e, j in ((-1, 0), (1, NL)):
        top = P(NA // 2, j)
        for y in (-.8, .8): peg = Vector((top.x + e * .9, y, .02)); m.cord(top, peg, .007, 0x3a4048); m.box(peg, (.06, .06, .15), 0x50565e)
    skirt(m, L * .52, .86)
    return m

def wall():
    """a curved wall of cut blocks against the wind"""
    m = Mesh()
    for row in range(3):
        n = 9 - row
        for i in range(n):
            a = (i + .5 * row - (n - 1) / 2 - row * .25) * .235
            if row == 2 and random.random() < .35: continue
            m.box((math.sin(a) * 2.4, -math.cos(a) * 2.4, .14 + row * .27), (.52, .26, .27), shade(0xe6ecf4, random.uniform(.94, 1.04)), a, .045)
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

for n, o in enumerate([dome(0xc9661c), dome(0xd9a51e), dome(0xa83222), tunnel(0xb9a03a), tunnel(0x9c4a26), wall(), stores(), hut()]):
    o.object(['dome0', 'dome1', 'dome2', 'tunnel0', 'tunnel1', 'wall', 'stores', 'hut'][n])
bpy.ops.export_scene.gltf(filepath=OUT + '/camp.glb', export_format='GLB', export_animations=False, export_yup=True, export_vertex_color='ACTIVE', export_materials='EXPORT', export_normals=True)
raw = open(OUT + '/camp.glb', 'rb').read(); open(OUT + '/camp.glb.bin', 'wb').write(gzip.compress(raw, 9)); os.remove(OUT + '/camp.glb'); print('camp', len(raw), os.path.getsize(OUT + '/camp.glb.bin'))
