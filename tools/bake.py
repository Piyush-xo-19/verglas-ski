"""Stage 3: textures (Cycles position/AO bakes + numpy painting), skin weights, GLB export.
usage: python bake.py gear.blend out_dir"""
import bpy, bmesh, sys, math, json, os
import numpy as np
from mathutils import Vector, Matrix
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy import ndimage as nd
SRC, OUT = sys.argv[-2:]; os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=SRC); C = bpy.context; sc = C.scene; O = bpy.data.objects
for o in list(O):
    if o.name.startswith('_') or o.name == 'Human': bpy.data.objects.remove(o)
info = json.loads(sc['info']); rig = O['Rig']; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ski import graphic
from fit import iron, tuck_in
iron(O['Jacket'], lambda p: (np.abs(p[:, 0]) > .15) & (np.abs(p[:, 0]) < .27) & (p[:, 2] < 1.06) & (p[:, 1] > -.17))   # a pleat beside the hip
iron(O['Jacket'], lambda p: p[:, 2] > 1., keep=.012, steps=120, back=.62)   # crumples in the elbows and under the arms
iron(O['Pants'], lambda p: (np.abs(p[:, 0]) < .05) & (p[:, 2] > .74) & (p[:, 2] < .96), keep=0, steps=200, back=.62)   # between the legs
iron(O['Pants'], lambda p: p[:, 2] < .6, keep=.012, steps=120, back=.62)   # knees and cuffs
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
def act(o):
    for x in O: x.select_set(False)
    o.select_set(True); C.view_layer.objects.active = o
def attr_mat(attr):
    m = bpy.data.materials.new('bake'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    a = t.nodes.new('ShaderNodeAttribute'); a.attribute_name = attr; e = t.nodes.new('ShaderNodeEmission'); u = t.nodes.new('ShaderNodeOutputMaterial')
    if attr: t.links.new(a.outputs['Vector'], e.inputs[0])
    t.links.new(e.outputs[0], u.inputs[0]); return m
def bake(o, size, kind, attr=None, spp=1, margin=8):
    im = bpy.data.images.new('b', size, size, float_buffer=True, alpha=True); im.generated_color = (0, 0, 0, 0)
    m = attr_mat(attr or 'restpos'); o.data.materials.clear(); o.data.materials.append(m)
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n
    act(o); sc.cycles.samples = spp; bpy.ops.object.bake(type=kind, margin=margin, use_clear=False)
    a = np.empty(size * size * 4, 'f'); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(size, size, 4)
sc.world = sc.world or bpy.data.worlds.new('w'); sc.world.light_settings.distance = .22
def unwrap(o, angle=62):
    act(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=.004); bpy.ops.object.mode_set(mode='OBJECT')
rng = np.random.default_rng(5)
def vnoise(p, f, seed=0):
    """3d value noise at points p (...,3)"""
    q = p * f + seed * 17.13; i = np.floor(q).astype(np.int64); t = q - i; t = t * t * (3 - 2 * t); r = 0
    def h(a): n = (a[..., 0] * 374761393 + a[..., 1] * 668265263 + a[..., 2] * 2147483647 + seed * 974711) & 0xffffffff; n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff; return ((n ^ (n >> 16)) & 0xffff) / 65535.
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); r = r + h(i + o) * np.prod(np.where(o, t, 1 - t), -1)
    return r * 2 - 1
def fbm(p, f, n=4, s=0): return sum(vnoise(p, f * 2 ** k, s + k) * .5 ** k for k in range(n))
ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
line = lambda d, w: np.exp(-(d / w) ** 2)
lin = lambda h: np.array([((int(h[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4)])
def srgb(a): a = np.clip(a, 0, 1); return np.where(a < .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
def mix(a, b, t): return a + (np.asarray(b) - a) * t[..., None]
def fill(a, ok):
    i = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True); return a[tuple(i)]
def save(name, a, q=90, mode='RGB'): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')[::-1], mode).save(f'{OUT}/{name}.jpg', quality=q, subsampling=0)
def nmap(h, P_, ok, k=1.):
    """tangent normal from a height field in metres, texel size measured from the position map"""
    du = np.linalg.norm(np.roll(P_, -1, 1) - np.roll(P_, 1, 1), axis=-1) / 2; dv = np.linalg.norm(np.roll(P_, -1, 0) - np.roll(P_, 1, 0), axis=-1) / 2
    med = np.median(du[ok]); du = np.where((du > 3 * med) | (du < med / 5), med, du); dv = np.where((dv > 3 * med) | (dv < med / 5), med, dv)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 / du * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 / dv * k
    e = nd.binary_erosion(ok, iterations=2); gx, gy = gx * e, gy * e
    n = np.stack([-gx, -gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return n * .5 + .5
def material(name, col=None, nrm=None, orm=None, rough=.8, metal=0., base=(1, 1, 1, 1), vcol=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = base
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    def tex(f, cs):
        n = t.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(f'{OUT}/{f}.jpg'); n.image.colorspace_settings.name = cs; return n
    if col: t.links.new(tex(col, 'sRGB').outputs[0], b.inputs['Base Color'])
    if nrm: n = t.nodes.new('ShaderNodeNormalMap'); t.links.new(tex(nrm, 'Non-Color').outputs[0], n.inputs['Color']); t.links.new(n.outputs[0], b.inputs['Normal'])
    if orm:
        s = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(tex(orm, 'Non-Color').outputs[0], s.inputs[0]); t.links.new(s.outputs[1], b.inputs['Roughness'])
    return m
def setmat(o, m): o.data.materials.clear(); o.data.materials.append(m)

# ============ garments
def seam(d): # d = distance field, metres
    return -.0011 * line(d, .0011) + .0004 * line(np.abs(d) - .0045, .0016)
def stitch(d, s, per=.0048): return .00035 * line(np.abs(np.abs(d) - .0042), .0007) * (np.sin(s / per * 2 * np.pi) > -.3)
zones = {}
def garment(o, size, paint):
    unwrap(o); R_ = bake(o, size, 'EMIT', 'restpos'); A = bake(o, size, 'AO', spp=48)
    ok = R_[..., 3] > .5; P_ = R_[..., :3].astype('f8'); ao = A[..., 0]
    P_ = fill(P_, ok); ao = nd.gaussian_filter(fill(ao, ok), 1.2)
    col, h, ro = paint(P_)
    wear = fbm(P_, 60, 3, 3); col = col * (1 + .07 * wear + .05 * fbm(P_, 9, 3, 8))[..., None]
    col = col * (1 - .25 * np.clip(1 - ao * 1.15, 0, 1))[..., None]
    save(o.name + '_c', srgb(col), 88); save(o.name + '_n', nmap(h, P_, ok), 90)
    save(o.name + '_o', np.stack([np.clip(ao * 1.12 + .24 * np.clip(1 - ao, 0, 1) ** 4, 0, 1), np.clip(ro + .06 * wear, .2, 1), 0 * ao], -1), 85)   # never quite black: cloth moves, and what a hem hides here is open in the next pose
    setmat(o, material(o.name, o.name + '_c', o.name + '_n', o.name + '_o'))
RUST, INK, CREAM, COAL = lin('b8431a'), lin('20272d'), lin('d9cfbb'), lin('17191b')
def pjacket(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]; ax = np.abs(x); front = y < -.02
    arm = ss(ax, .215, .235) * 1.
    yoke = z - (1.335 - .10 * ax / .2 * (y < 0) + .02 * (y >= 0))                      # upper block edge
    s = ((ax - .17) * .62 - (z - 1.42) * .78)                                         # length along sleeve
    sl = s - .235                                                                     # forearm block below elbow
    d = np.where(ax > .20, -sl, yoke)
    col = np.where((d > 0)[..., None], RUST, INK)
    pipe = np.abs(d - .004) < .0032; col = np.where(pipe[..., None], CREAM, col)
    h = seam(d) + stitch(d, x + y * .7 + z * .3) + .0009 * line(d - .004, .003)
    ro = np.where(d > 0, .74, .82)
    # centre zip under a storm flap
    zp = np.abs(x - .004); tz = front & (z > .8); h += tz * (.0016 * ss(.017 - zp, 0, .003) - .0016 * line(zp - .0165, .0012)); teeth = tz & (zp < .0042)
    col = np.where(teeth[..., None], COAL * 1.6, col); h += teeth * (.0008 * np.sin(z / .0022 * 2 * np.pi) - .0008); ro = np.where(teeth, .4, ro)
    # hand & chest pocket zips
    for sx, x0, z0, dx, dz, L in ((1, .125, 1.02, .30, .954, .085), (-1, .125, 1.02, .30, .954, .085), (1, .085, 1.285, .05, .998, .055)):
        u = (x * sx - x0) * dx + (z - z0) * dz; v = (x * sx - x0) * dz - (z - z0) * dx; m = front & (np.abs(u) < L)
        h += m * (.0012 * ss(.011 - np.abs(v), 0, .003) - .0016 * line(v, .0016)); zc = m & (np.abs(v) < .0024); col = np.where(zc[..., None], COAL * 1.4, col); ro = np.where(zc, .45, ro)
    # small woven chest label + sleeve badge
    lb = front & (np.abs(x + .095) < .026) & (np.abs(z - 1.30) < .0075); col = np.where(lb[..., None], CREAM, col); h += .0006 * lb
    bar = lb & (np.abs(z - 1.30) < .0028) & (np.sin((x + .095) / .0068 * 2 * np.pi) > -.35) & (np.abs(x + .095) < .021); col = np.where(bar[..., None], INK, col)
    # hem & collar bands, side seams
    for c_ in (.812, neck_z + .040): h += seam(z - c_) * (ax < .24) + stitch(z - c_, x + y)
    h += seam(y - .012) * (ax > .1) + .00022 * fbm(p, 420, 2, 5)
    col = np.where((z > neck_z + .046)[..., None] & (ax < .2)[..., None], INK * 1.1, col)
    return col.astype('f8'), h, ro
def ppants(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]; ax = np.abs(x); lx = ax - .105 + (z - .5) * -.035
    base = lin('2c2d2a'); dark = lin('161718')
    knee = np.maximum(np.abs(z - .50) - .115, np.abs(lx) - .062); kn = (y < -.0) ; d = np.where(kn, knee, .1)
    cuff = (z - .285 - .03 * (y < 0)); col = np.where(((d < 0) | ((cuff < 0) & (lx < .02)))[..., None], dark, base)
    h = seam(d) + stitch(d, z + x) + seam(cuff) * (lx < .02) + seam(lx - .085) * .8
    vz = np.abs(y - .02 - .0); m = (lx > .03) & (z > .33) & (z < .80); h += m * (.0012 * ss(.010 - vz, 0, .003) - .0014 * line(vz, .0015)); zc = m & (vz < .0022); col = np.where(zc[..., None], RUST * .9, col)
    cp = np.maximum(np.abs(z - .70) - .075, np.abs(y + .035) - .055); m2 = (lx > .04) & (y < .015); h += m2 * (seam(cp) + .0012 * ss(-cp, 0, .004))
    h += .00022 * fbm(p, 420, 2, 6)
    return col.astype('f8'), h, np.where(d < 0, .9, .82)
neck_z = rig.data.bones['neck_01'].head_local.z
hide = lambda names, v: [setattr(O[n], 'hide_render', v) for n in names if n in O]
garment(O['Jacket'], 2048, pjacket); garment(O['Pants'], 2048, ppants)

# ============ skin
head = O['Head']; me = head.data
bm = bmesh.new(); bm.from_mesh(me); rl = bm.verts.layers.float_vector['restpos']
hz = rig.data.bones['head'].head_local.z
bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v[rl].z > hz + .115 or v[rl].z < neck_z - .02 or (v[rl].y > .0) for v in f.verts)], context='FACES'); bm.to_mesh(me); bm.free()
act(head); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=.004); bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(me.loops) * 2, 'f'); me.uv_layers[0].data.foreach_get('uv', uv); print('head uv', uv.reshape(-1, 2).min(0), uv.reshape(-1, 2).max(0))
SZ = 2048; hide(['Beard', 'Lens', 'GoggleFrame', 'Strap'], True)
R_ = bake(head, SZ, 'EMIT', 'restpos'); B_ = bake(head, SZ, 'EMIT', 'beard'); hide(['Lens', 'GoggleFrame', 'Strap'], False); A = bake(head, SZ, 'AO', spp=48); hide(['Beard'], False)
ok = R_[..., 3] > .5; p = fill(R_[..., :3].astype('f8'), ok); ao = nd.gaussian_filter(fill(A[..., 0], ok), 1.5); bd = fill(B_[..., 0], ok)
fr = p[(np.abs(p[..., 0]) < .004) & ok]; lipz = sc.get('lipz', None)
v = np.array([q.co for q in me.vertices]); rp = np.array([a.vector for a in me.attributes['restpos'].data])
mid = np.abs(rp[:, 0]) < .012; jz = 1.6517; nose = rp[mid & (rp[:, 2] > jz + .012) & (rp[:, 2] < jz + .06)]; nose = nose[np.argmin(nose[:, 1])]; lipy = rp[mid & (np.abs(rp[:, 2] - jz) < .008)][:, 1].min(); print('nose tip', nose, 'lip', lipy)
x, y, z = p[..., 0], p[..., 1], p[..., 2]
skin = np.ones((SZ, SZ, 3)) * lin('c08a6c'); skin = mix(skin, lin('a9694c'), .45 + .45 * np.clip(fbm(p, 28, 4, 1), -1, 1))
g = lambda c, r: np.exp(-(((p - np.array(c)) / np.array(r)) ** 2).sum(-1))
red = .75 * g(nose, (.016, .02, .016)) + .55 * (g((.047, nose[1] + .045, nose[2] - .004), (.024, .04, .020)) + g((-.047, nose[1] + .045, nose[2] - .004), (.024, .04, .020))) + .35 * (np.abs(x) > .07) + .25 * g((0, lipy, jz - .035), (.018, .03, .012))
red = np.clip(red * (1 + .5 * fbm(p, 90, 3, 2)), 0, 1); skin = mix(skin, lin('a34a38'), red * .62)                     # wind-burn
skin = mix(skin, lin('8a5038'), np.clip(ss(fbm(p, 330, 2, 7), .52, .8) * .35 * (z > jz), 0, 1))                       # freckles/sun spots
lip = np.exp(-((x / .0245) ** 4 + ((z - jz - .0005 + .0022 * np.cos(x / .012)) / (.0088 - .09 * np.abs(x) * .6)) ** 4)) * (y < lipy + .022); skin = mix(skin, lin('8f4a40'), np.clip(lip * 1.1, 0, 1) * .8)
skin = mix(skin, lin('5a2a22'), line(z - jz + .0002, .0011) * (np.abs(x) < .026) * (y < lipy + .02) * .8)
fol = ss(vnoise(p, 900, 11) + .5 * vnoise(p, 1500, 12), .15, .6); skin = mix(skin, lin('2e1d14'), np.clip(bd, 0, 1) * (.40 + .38 * fol))
skin *= (1 + .10 * fbm(p, 240, 3, 9))[..., None]
pore = -ss(vnoise(p, 700, 21), .35, .9) * .00016 * (1 - lip) - ss(vnoise(p, 1300, 22), .3, .9) * .00008
wr = .00025 * fbm(p * np.array([.5, 1, 2.2]), 110, 3, 23) + lip * .0003 * np.sin(x / .0016 * 2 * np.pi + 3 * vnoise(p, 200, 5)) * .5
save('Head_c', srgb(skin * (.72 + .28 * np.clip(ao * 1.1, 0, 1))[..., None]), 92); save('Head_n', nmap(nd.gaussian_filter(pore + wr, .7), p, ok, .9), 92)
save('Head_o', np.stack([np.clip(ao * 1.1, 0, 1), np.clip(.50 - .12 * g(nose, (.03, .04, .05)) - .12 * lip + .10 * fbm(p, 200, 2, 30) + .18 * bd, .25, 1), 0 * ao], -1), 85)
setmat(head, material('Head', 'Head_c', 'Head_n', 'Head_o'))

# ============ print of the skis
graphic(f'{OUT}/Ski_c.jpg')

# ============ hard goods: vertex colour = tint * ambient occlusion
T_ = dict(Helmet=('1b1d1f', 'Matte'), HelmetLiner=('0b0b0c', 'Fabric'), GoggleFrame=('101112', 'Matte'), Strap=('b8431a', 'Fabric'), Lens=('ffffff', 'Lens'), Gaiter=('262d33', 'Fabric'), Beard=('3a2417', 'Hair'))
for sd in 'lr': T_.update({f'Glove_{sd}': ('26221e', 'Leather'), f'Guard_{sd}': ('b8431a', 'Leather'), f'Cuff_{sd}': ('1c2228', 'Fabric'), f'WStrap_{sd}': ('b8431a', 'Fabric'), f'Shell_{sd}': ('1a1c1f', 'Plastic'), f'Cuffb_{sd}': ('d8d4ca', 'Plastic'), f'Tongue_{sd}': ('1a1c1f', 'Plastic'), f'Sole_{sd}': ('0c0c0d', 'Matte'), f'Buckle_{sd}': ('9a9ea3', 'Metal')})
T_.update(Ski=('ffffff', 'Ski'), Binding=('17191b', 'Plastic'), PoleShaft=('b0b4b8', 'Metal'), PoleGrip=('0f1011', 'Matte'), PoleBasket=('b8431a', 'Plastic'))
mats = dict(Matte=(.55, 0), Fabric=(.92, 0), Lens=(.05, 1), Hair=(.6, 0), Leather=(.62, 0), Plastic=(.32, 0), Metal=(.28, 1))
MB = {k: material(k, rough=r, metal=m) for k, (r, m) in mats.items()}
MB['Ski'] = material('Ski', 'Ski_c', rough=.22)
stat = ('Ski', 'Binding', 'PoleShaft', 'PoleGrip', 'PoleBasket')
for n in stat: O[n].hide_render = False; O[n].location = (0, 0, -20 - 3 * stat.index(n))
hide(['Beard'], True)
for n, (tint, mt) in T_.items():
    o = O[n]; ca = o.data.color_attributes.new('Col', 'BYTE_COLOR' if 0 else 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color = ca
    N = len(o.data.vertices); k = np.ones((N, 4), 'f')
    if mt not in ('Hair', 'Lens', 'Ski'):
        setmat(o, attr_mat('restpos')); act(o); sc.cycles.samples = 48; bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); ca.data.foreach_get('color', k.ravel()); b = np.empty(N * 4, 'f'); ca.data.foreach_get('color', b); k = b.reshape(-1, 4)
    a_ = np.clip(k[:, :1] * 1.15, .12, 1); t = lin(tint)[None, :3] * a_
    if 'tint' in o.data.attributes: q = np.empty(N * 4, 'f'); o.data.attributes['tint'].data.foreach_get('color', q); t = q.reshape(-1, 4)[:, :3] * a_; o.data.attributes.remove(o.data.attributes['tint']); ca = o.data.color_attributes['Col']
    if n == 'Beard': f = np.repeat(rng.uniform(.55, 1.7, N // 5 + 1), 5)[:N, None]; t = t * f; grey = np.repeat(rng.random(N // 5 + 1) < .06, 5)[:N]; t[grey] = lin('8a7a6c')
    out = np.concatenate([t, np.ones((N, 1))], 1).astype('f'); ca.data.foreach_set('color', out.ravel()); setmat(o, MB[mt])
for n in stat: O[n].location = (0, 0, 0)

# ============ skeleton: current pose becomes the bind pose, fingers folded into the hand
keep = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head'] + [f'{b}_{s}' for b in ('clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot') for s in 'lr']
def target(n):
    if n in keep: return n
    if n[:5] in ('index', 'middl', 'ring_', 'pinky', 'thumb'): return 'hand' + n[-2:]
    if n.startswith('ball'): return 'foot' + n[-2:]
    return 'pelvis'
grip = {}
for s in 'lr':
    pc, ax = map(Vector, info['grip'][s]); grip[s] = (pc, ax)
act(rig); rig.hide_set(False); bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.select_all(action='SELECT'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='EDIT')
for b in list(rig.data.edit_bones):
    if b.name not in keep and b.name != 'Root': rig.data.edit_bones.remove(b)
bpy.ops.object.mode_set(mode='OBJECT')
x0, z0, t0, h0 = info['soles']['l']; off = Vector((0, -(t0 + h0) / 2, -(z0 - .043)))
Mv = Matrix.Translation(off); rig.data.transform(Mv)
rb = rig.data.bones
def rigid(o, f):
    o.vertex_groups.clear(); G = {}
    for vtx in o.data.vertices:
        for b, w in f(vtx.co).items():
            if w > .001: G.setdefault(b, o.vertex_groups[b] if b in o.vertex_groups else o.vertex_groups.new(name=b)).add([vtx.index], w, 'REPLACE')
def merge(o):
    W = [{} for _ in o.data.vertices]
    for vtx in o.data.vertices:
        for g_ in vtx.groups: n = target(o.vertex_groups[g_.group].name); W[vtx.index][n] = W[vtx.index].get(n, 0) + g_.weight
    o.vertex_groups.clear()
    for i, w in enumerate(W):
        t = sorted(w.items(), key=lambda q: -q[1])[:4]; s_ = sum(q[1] for q in t) or 1
        if not t: t = [('spine_03', 1)]; s_ = 1
        for n, q in t: (o.vertex_groups[n] if n in o.vertex_groups else o.vertex_groups.new(name=n)).add([i], q / s_, 'REPLACE')
for n in ('Jacket', 'Pants', 'Head'): merge(O[n])
tuck_in(O['Pants'], O['Jacket'])
for n in ('Helmet', 'HelmetLiner', 'GoggleFrame', 'Strap', 'Lens', 'Beard'): rigid(O[n], lambda c: {'head': 1})
nk, hd = rb['neck_01'].head_local - off, rb['head'].head_local - off
def gw(c): t = (c - nk).dot(hd - nk) / (hd - nk).length_squared; a = max(0, min(1, (t + .1) / .35)); b = max(0, min(1, (t - .55) / .5)); return {'spine_03': 1 - a, 'neck_01': a * (1 - b), 'head': a * b}
rigid(O['Gaiter'], gw)
for s in 'lr':
    rigid(O['Glove_' + s], lambda c: {'hand_' + s: 1}); rigid(O['Guard_' + s], lambda c: {'hand_' + s: 1})
    h_ = rb['hand_' + s].head_local - off; fa = (h_ - (rb['lowerarm_' + s].head_local - off)).normalized()
    for n in ('Cuff_', 'WStrap_'): rigid(O[n + s], lambda c: (lambda t: {'lowerarm_' + s: 1 - t, 'hand_' + s: t})(max(0, min(1, ((c - h_).dot(fa) + .022) / .030))))
    for n in ('Shell_', 'Sole_', ): rigid(O[n + s], lambda c: {'foot_' + s: 1})
    rigid(O['Cuffb_' + s], lambda c: {'calf_' + s: 1}); rigid(O['Tongue_' + s], lambda c: {'calf_' + s: 1})
    az = rb['foot_' + s].head_local.z - off.z; rigid(O['Buckle_' + s], lambda c: {('calf_' if c.z > az + .03 else 'foot_') + s: 1})
skinned = [o for o in O if o.type == 'MESH' and o.name not in stat]
for o in skinned: o.data.transform(Mv)
# join by material to keep draw calls low
bym = {}
for o in skinned: bym.setdefault(o.data.materials[0].name, []).append(o)
for m, l in bym.items():
    act(l[0]); [q.select_set(True) for q in l]; bpy.ops.object.join() if len(l) > 1 else None; l[0].name = 'S_' + m
for grp_, l in (('PoleHard', ['PoleGrip', 'PoleBasket']),): pass
for o in [o for o in O if o.type == 'MESH']:
    for a_ in list(o.data.attributes):
        if a_.name in ('restpos', 'grp', 'beard'): o.data.attributes.remove(a_)
    if o.name not in stat:
        o.parent = rig; m = o.modifiers.new('A', 'ARMATURE'); m.object = rig
    else: 
        o.parent = None
    print(o.name, len(o.data.vertices), [q.name for q in o.data.materials])
gy = lambda v: [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]
meta = dict(stance=round(x0, 5), grip={s: dict(p=gy(grip[s][0] + off), axis=gy(grip[s][1])) for s in 'lr'}, soleTop=.043)
json.dump(meta, open(f'{OUT}/skier.json', 'w'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.wm.save_as_mainfile(filepath=OUT + '/skier.blend')
bpy.ops.export_scene.gltf(filepath=OUT + '/skier.glb', export_format='GLB', export_animations=False, export_skins=True, export_yup=True, export_image_format='AUTO', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_def_bones=False, export_tangents=False, export_apply=False)
print('glb', os.path.getsize(OUT + '/skier.glb') / 1e6, 'MB', meta)
