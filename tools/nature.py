"""Spruce trees and boulders. usage: python nature.py [boughs] out_dir   (boughs = only re-render the needle atlas)
Branch texture is a Cycles render of a real modelled spruce bough (thousands of needles + snow)."""
import bpy, bmesh, sys, math, random, os
import numpy as np
from mathutils import Vector, Matrix, noise
OUT = sys.argv[-1]; os.makedirs(OUT, exist_ok=True); random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True); C = bpy.context; sc = C.scene
def mat(name, col, rough=.8, sss=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; return m
def obj(name, bm, ms):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); C.collection.objects.link(o); [me.materials.append(m) for m in ms]; return o
G = [mat('n0', (.018, .045, .020)), mat('n1', (.030, .070, .028)), mat('n2', (.055, .095, .040))]; BR = mat('bark', (.07, .045, .03)); SN = mat('snow', (.86, .90, .96), .6)

# ---- bough lying in XY plane, growing +Y, unit length ~1, seen from above
def bough(seed, snow):
    random.seed(seed); bm = bmesh.new(); sb = bmesh.new()
    def needle(p, d, L, mi):
        s = d.cross(Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1)))).normalized() * .0022
        f = bm.faces.new([bm.verts.new(q) for q in (p - s, p + s, p + d * L * .7 + s * .8, p + d * L, p + d * L * .7 - s * .8)]); f.material_index = mi
    def twig(p, d, L, w, depth):
        n = max(3, int(L / .018)); pts = [p.copy()]; dd = d.copy()
        for i in range(n): dd = (dd + Vector((random.gauss(0, .05), random.gauss(0, .05), random.gauss(0, .02) - .004))).normalized(); pts.append(pts[-1] + dd * L / n)
        for i in range(n):
            a, b = pts[i], pts[i + 1]; ax = (b - a).normalized(); s = Vector((-ax.y, ax.x, 0)) * w * (1 - i / n * .7)
            f = bm.faces.new([bm.verts.new(q) for q in (a - s, a + s, b + s * .95, b - s * .95)]); f.material_index = 3
            nn = int(26 * L / n / .018)
            for k in range(nn):
                t = random.random(); q = a.lerp(b, t); th = random.uniform(0, 2 * math.pi); side = Vector((-ax.y, ax.x, 0)) * math.cos(th) + Vector((0, 0, 1)) * math.sin(th)
                nd = (ax * random.uniform(.5, .9) + side * .85).normalized(); tip = (i + t) / n
                needle(q, nd, random.uniform(.020, .030) * (1 - .35 * tip), random.choices((0, 1, 2), (.5, .4, .1 + .5 * tip))[0])
            if snow and noise.noise(a * 9 + Vector((seed * 5, 0, 0))) * .5 + .5 + random.gauss(0, .05) < snow:
                r = random.uniform(.011, .015) * (1.1 - .55 * i / n) * (1.2 if depth == 0 else 1); c_ = a.lerp(b, .5) + Vector((random.gauss(0, .004), random.gauss(0, .004), .016))
                bmesh.ops.create_icosphere(sb, subdivisions=1, radius=1, matrix=Matrix.Translation(c_) @ Matrix.Rotation(math.atan2(ax.y, ax.x), 4, 'Z') @ Matrix.Diagonal((r * 1.8, r * 1.15, r * .62, 1)))
        return pts
    m = twig(Vector((0, 0, 0)), Vector((0, 1, 0)), .97, .0065, 0)
    for i in range(4, len(m) - 2, 2):
        t = i / len(m)
        for sd in (-1, 1):
            if random.random() < .06: continue
            a = math.radians(random.uniform(42, 60)) * sd; L = (.29 * math.sin(math.pi * min(1, (t * .92 + .12))) ** .8 * (1.15 - .55 * t) + .03) * random.uniform(.75, 1.1)
            p2 = twig(m[i], Vector((math.sin(a), math.cos(a), 0)), L, .003, 1)
            if L > .12:
                for j in range(3, len(p2) - 1, 3):
                    for s2 in (-1, 1):
                        if random.random() < .3: continue
                        a2 = a + math.radians(random.uniform(38, 55)) * s2; twig(p2[j], Vector((math.sin(a2), math.cos(a2), 0)), L * .33 * random.uniform(.6, 1.1), .002, 2)
    so = obj('snow', sb, [SN]); C.view_layer.objects.active = so; so.select_set(True)
    m_ = so.modifiers.new('r', 'REMESH'); m_.mode = 'VOXEL'; m_.voxel_size = .0036; bpy.ops.object.modifier_apply(modifier='r')
    m_ = so.modifiers.new('s', 'SMOOTH'); m_.iterations = 5; m_.factor = .5; bpy.ops.object.modifier_apply(modifier='s'); so.data.materials.append(SN) if not so.data.materials else None
    for v in so.data.vertices: v.co += Vector(noise.noise_vector(v.co * 90)) * .0022 + Vector(noise.noise_vector(v.co * 260)) * .0008
    for f in so.data.polygons: f.use_smooth = True
    return obj('bough', bm, G + [BR]), so
cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); C.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 10; sc.cycles.use_denoising = False; sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
def atlas():
    cells = []
    for k, (seed, snow) in enumerate(((1, .36), (2, .47), (3, .60), (4, 0.24))):
        a, b = bough(seed, snow)
        cam.location = (0, .5, 2); cam.data.ortho_scale = 1.02; sc.render.resolution_x = 512; sc.render.resolution_y = 1024; sc.render.filepath = f'{OUT}/_b{k}.png'; bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(a); bpy.data.objects.remove(b); cells.append(sc.render.filepath)
    from PIL import Image
    from scipy import ndimage as nd
    at = Image.new('RGBA', (2048, 1024))
    for i, c in enumerate(cells): at.paste(Image.open(c), (i * 512, 0)); os.remove(c)
    A = np.asarray(at).astype('f') / 255; al = A[..., 3]; un = A[..., :3]; ok = al > .35
    idx = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True); rgb = un[tuple(idx)]        # bleed colour under transparent texels
    ex = np.clip(nd.gaussian_filter(al, .6) * 1.25, 0, 1)
    Image.fromarray((np.dstack([rgb, ex]) * 255).astype('u1'), 'RGBA').save(f'{OUT}/bough.png')
if 'boughs' in sys.argv: atlas(); sys.exit()

# ---- trees: trunk + curved bough cards in whorls. vertex colour r = ao, g = sway weight, b = snow line
def tree(name, H, seed, dens, lod):
    random.seed(seed); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UV'); col = bm.verts.layers.float_color.new('Col')
    R0 = H * .0135; seg = 10 if lod == 0 else 5; rows = []; lean = Vector((random.gauss(0, .012), random.gauss(0, .012), 0))
    hs = [0, .02, .06, .15, .3, .5, .7, .88, .99] if lod == 0 else [0, .05, .4, .97]
    for t in hs:
        r = R0 * (1 - t) ** .85 * (1 + .55 * math.exp(-t * 40)) + .006; rw = []
        for i in range(seg):
            a = i / seg * 2 * math.pi; v = bm.verts.new(Vector((math.cos(a) * r, math.sin(a) * r, t * H - (.5 if t == 0 else 0))) + lean * t * t * H); v[col] = (.55, t * t * .3, 0, 1); rw.append(v)
        rows.append(rw)
    for j, (a, b) in enumerate(zip(rows, rows[1:])):
        for i in range(seg):
            f = bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i])); f.material_index = 1; f.smooth = True
            for l, (u_, v_) in zip(f.loops, ((i, hs[j]), (i + 1, hs[j]), (i + 1, hs[j + 1]), (i, hs[j + 1]))): l[uv].uv = (u_ / seg * 2, v_ * H / 1.6)
    z = H * random.uniform(.06, .10); spin = random.random() * 6
    while z < H * .985:
        t = z / H; Rmax = H * .205 * (1 - t) ** .82 * (.8 + .2 * math.sin(t * 9)) + H * .012; n = max(3, round((9 if lod == 0 else 5) * dens * (1 - .42 * t)))
        for i in range(n):
            a = spin + (i + random.uniform(-.3, .3)) / n * 2 * math.pi; L = Rmax * random.uniform(.78, 1.14); 
            droop = (.62 - 1.02 * t) * random.uniform(.8, 1.2); d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0)); zz = z + random.uniform(-.02, .02) * H * (1 - t)
            cell = random.choices((0, 1, 2, 3), (.27, .40, .30, .03))[0]; W_ = L * .50 * random.uniform(.92, 1.15) * (1.25 if lod else 1); K = 4 if lod == 0 else 2; pr = None; roll = random.gauss(0, .22)
            for k in range(K + 1):
                q = k / K; c_ = d * (L * q * .97) + Vector((0, 0, zz - L * (droop * q - .42 * q * q * max(.2, droop)))) + lean * t * t * H
                fold = .20 * W_ * (1 - .4 * q); sr = s * math.cos(roll) + Vector((0, 0, math.sin(roll)))
                vs = [bm.verts.new(c_ - sr * W_ - Vector((0, 0, fold))), bm.verts.new(c_), bm.verts.new(c_ + sr * W_ - Vector((0, 0, fold)))]
                ao = .22 + .78 * min(1, (q * 1.02) ** .9 * (.75 + .25 * t) + .15 * t)
                for v in vs: v[col] = (ao, t * t * .4 + q * .35 * L / 2, 1, 1)
                if pr:
                    for m_ in (0, 1):
                        f = bm.faces.new((pr[m_], pr[m_ + 1], vs[m_ + 1], vs[m_])); f.material_index = 0; f.smooth = True
                        for l, (u_, v_) in zip(f.loops, ((m_, (k - 1) / K), (m_ + 1, (k - 1) / K), (m_ + 1, q), (m_, q))): l[uv].uv = ((cell + .02 + u_ / 2 * .96) / 4, .01 + v_ * .97)
                pr = vs
        spin += 2.4; z += H * (.034 if lod == 0 else .058) * (1.12 - .55 * t) / max(.8, dens)
    # leader
    for a in (0, 1.57):
        s = Vector((math.cos(a), math.sin(a), 0)) * H * .022; b0 = Vector((0, 0, H * .93)) + lean * H; b1 = Vector((0, 0, H * 1.03)) + lean * H
        vs = [bm.verts.new(q) for q in (b0 - s, b0 + s, b1 + s, b1 - s)]; f = bm.faces.new(vs); f.material_index = 0
        for v in vs: v[col] = (1, .5, 1, 1)
        for l, u_ in zip(f.loops, ((.26, .1), (.49, .1), (.49, .98), (.26, .98))): l[uv].uv = u_
    bm.normal_update()
    # normals bent outward from the trunk: soft foliage shading
    me = bpy.data.meshes.new(name); bm.to_mesh(me); fv = {v for p in me.polygons if p.material_index == 0 for v in p.vertices}
    nn = []
    for v in me.vertices:
        if v.index in fv: q = Vector((v.co.x, v.co.y, 0)); q = (q.normalized() if q.length > .01 else Vector()) * .75 + Vector((0, 0, .65)) + v.normal * (.35 if v.normal.z > 0 else -.35); nn.append(q.normalized())
        else: nn.append(v.normal.copy())
    me.normals_split_custom_set_from_vertices(nn); bm.free(); o = bpy.data.objects.new(name, me); C.collection.objects.link(o); me.materials.append(FO); me.materials.append(TR); me.color_attributes.active_color = me.color_attributes['Col']
    print(name, len(me.vertices), len(me.polygons)); return o
FO, TR = mat('Foliage', (1, 1, 1)), mat('Trunk', (1, 1, 1))
T = []
for i, (H, d) in enumerate(((17, 1.0), (12.5, 1.1), (8.0, 1.0), (4.2, .9))):
    for lod in (0, 1): T.append(tree(f'T{i}_{lod}', H, 40 + i, d, lod))
# ---- boulders
for i in range(4):
    for lod, sd in ((0, 5), (1, 3)):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sd, radius=1); random.seed(90 + i)
        pl = [(Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, .7))).normalized(), random.uniform(.55, .92)) for _ in range(15)]; o_ = Vector((i * 7.3, 1, 2)); sq = Vector((random.uniform(.8, 1.3), random.uniform(.7, 1.1), random.uniform(.6, .95)))
        for v in bm.verts:
            d = v.co.normalized(); r = 1.0
            for n, h in pl:
                c = d.dot(n)
                if c > .05: r = min(r, h / c)
            r += .10 * noise.fractal(d * 1.6 + o_, 1, 2, 4) + .05 * (noise.ridged_multi_fractal(d * 3.2 + o_, .9, 2.1, 5, 1, 2) - 1); v.co = Vector((d.x * sq.x, d.y * sq.y, d.z * sq.z)) * r
        for f in bm.faces: f.smooth = True
        o = obj(f'R{i}_{lod}', bm, [TR])
bpy.data.objects.remove(cam)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT + '/nature.glb', export_format='GLB', export_animations=False, export_yup=True, export_vertex_color='ACTIVE', export_materials='EXPORT')
print(os.path.getsize(OUT + '/nature.glb') / 1e6)
