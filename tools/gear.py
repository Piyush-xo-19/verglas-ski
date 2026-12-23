"""Stage 2: builds the skier's outfit on the posed body. Jacket and trousers are real cloth sims.
usage: python gear.py human.blend out.blend"""
import bpy, bmesh, sys, math, random
import numpy as np
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree
SRC, OUT = sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=SRC)
C = bpy.context; hum = bpy.data.objects['Human']; rig = bpy.data.objects['Rig']
dg = C.evaluated_depsgraph_get()
P = rig.pose.bones
names = [g.name for g in hum.vertex_groups]

# ---------- posed copy of the whole mesh, grouped
base = bpy.data.meshes.new_from_object(hum.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
def sub(name, keep):
    """copy with only faces where keep(face index)"""
    me = base.copy(); o = bpy.data.objects.new(name, me); C.collection.objects.link(o)
    for g in names: o.vertex_groups.new(name=g)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context='FACES')
    bm.to_mesh(me); bm.free(); return o
n = len(base.vertices); grp = np.zeros(len(base.polygons), int); base.attributes['grp'].data.foreach_get('value', grp)
rest = np.zeros(n * 3, 'f'); base.attributes['restpos'].data.foreach_get('vector', rest); rest = rest.reshape(-1, 3)
W = np.zeros((n, len(names)), 'f')
for v in base.vertices:
    for g in v.groups: W[v.index, g.group] = g.weight
armi = [i for i, k in enumerate(names) if k[:-2] in ('upperarm', 'lowerarm', 'hand') or k[:5] in ('index', 'middl', 'ring_', 'pinky', 'thumb')]
handi = [i for i, k in enumerate(names) if k.startswith('hand') or k[:5] in ('index', 'middl', 'ring_', 'pinky', 'thumb')]
armw, handw = W[:, armi].sum(1), W[:, handi].sum(1)
def fm(cond):  # vertex bool -> face bool (all)
    return np.array([all(cond[i] for i in p.vertices) for p in base.polygons])
wrist = np.array([abs(rig.data.bones['hand_l'].head_local.x), rig.data.bones['hand_l'].head_local.z])
elbow = np.array([abs(rig.data.bones['lowerarm_l'].head_local.x), rig.data.bones['lowerarm_l'].head_local.z])
ad = (wrist - elbow) / np.linalg.norm(wrist - elbow)
along = (np.abs(rest[:, 0]) - wrist[0]) * ad[0] + (rest[:, 2] - wrist[1]) * ad[1]   # >0 past the wrist
isarm = armw > .5
neckz = rig.data.bones['neck_01'].head_local.z; headz = rig.data.bones['head'].head_local.z
print('neck', neckz, 'head', headz, 'wrist', wrist)

def activate(o):
    for x in bpy.data.objects: x.select_set(False)
    o.select_set(True); C.view_layer.objects.active = o
def apply(o, m): activate(o); bpy.ops.object.modifier_apply(modifier=m)
def subsurf(o, k):
    m = o.modifiers.new('s', 'SUBSURF'); m.levels = k; m.render_levels = k; m.boundary_smooth = 'PRESERVE_CORNERS'; apply(o, 's')
def coords(o):
    a = np.zeros(len(o.data.vertices) * 3, 'f'); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def setc(o, a): o.data.vertices.foreach_set('co', a.astype('f').ravel()); o.data.update()
def norms(o):
    a = np.zeros(len(o.data.vertices) * 3, 'f'); o.data.vertices.foreach_get('normal', a); return a.reshape(-1, 3)
def restc(o):
    a = np.zeros(len(o.data.vertices) * 3, 'f'); o.data.attributes['restpos'].data.foreach_get('vector', a); return a.reshape(-1, 3)
def nbr(o):
    from scipy.sparse import coo_matrix, diags
    e = np.zeros(len(o.data.edges) * 2, 'i'); o.data.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); N = len(o.data.vertices)
    A = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (N, N)).tocsr()
    return diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
def smooth(o, it, f=.5, mask=None):
    A = nbr(o); c = coords(o)
    for _ in range(it):
        d = (A @ c - c) * f; c = c + (d if mask is None else d * mask[:, None])
    setc(o, c)
def boundary(o):
    bm = bmesh.new(); bm.from_mesh(o.data); b = np.array([v.is_boundary for v in bm.verts]); bm.free(); return b
def shade(o):
    for p in o.data.polygons: p.use_smooth = True
def armwt(o):
    w = np.zeros(len(o.data.vertices)); H = np.zeros(len(o.data.vertices)); idx = set(armi)
    for v in o.data.vertices:
        for g in v.groups:
            if g.group in idx: w[v.index] += g.weight
    return w

# ---------- garments
tight = grp == 1
col_z = neckz + .045
jk = tight & fm((isarm & (along < .012)) | (~isarm & (rest[:, 2] > .815) & (rest[:, 2] < col_z)))
pk = tight & fm(~isarm & (rest[:, 2] > .20) & (rest[:, 2] < 1.06))
jacket, pants = sub('Jacket', jk), sub('Pants', pk)
bodyc = sub('Collider', (grp == 0))
for o in (jacket, pants): subsurf(o, 2); shade(o)
def garment(o, thick, grow, pinfn, frames, pressure, pre=6):
    smooth(o, pre, .5, (~boundary(o)).astype('f') * .999)
    c, nn, rp = coords(o), norms(o), restc(o)
    setc(o, c + nn * thick(rp, armwt(o))[:, None]); smooth(o, 3)
    c, rp = coords(o), restc(o)
    pin = pinfn(rp, armwt(o), boundary(o))
    G = o.vertex_groups.new(name='pin')
    for i in np.nonzero(pin > .01)[0]: G.add([int(i)], float(pin[i]), 'REPLACE')
    m = o.modifiers.new('Cloth', 'CLOTH'); s = m.settings
    s.quality = 7; s.mass = .25; s.tension_stiffness = 25; s.compression_stiffness = 25; s.shear_stiffness = 12; s.bending_stiffness = .8
    s.tension_damping = 8; s.compression_damping = 8; s.shear_damping = 8; s.bending_damping = .8; s.air_damping = 3
    H = o.vertex_groups.new(name='shr'); q_ = np.maximum(1 - sm(rp[:, 2], .82, .97), 0) * (armwt(o) < .5) if o.name == 'Jacket' else np.zeros(len(rp))
    for i in range(len(rp)): H.add([i], float(q_[i]), 'REPLACE')
    s.vertex_group_shrink = 'shr'; s.vertex_group_mass = 'pin'; s.shrink_min = -grow; s.shrink_max = .0; s.use_pressure = True; s.uniform_pressure_force = pressure
    m.collision_settings.use_collision = True; m.collision_settings.distance_min = .006; m.collision_settings.collision_quality = 3
    m.collision_settings.use_self_collision = False
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    sc = C.scene; sc.frame_start = 1; sc.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    apply(o, 'Cloth'); o.vertex_groups.remove(o.vertex_groups['pin']); o.vertex_groups.remove(o.vertex_groups['shr'])
    print(o.name, len(o.data.vertices), 'z', coords(o)[:, 2].min(), coords(o)[:, 2].max())
cm = bodyc.modifiers.new('Col', 'COLLISION'); bodyc.collision.thickness_outer = .006; bodyc.collision.cloth_friction = 12
sm = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
ax_rest = lambda rp: (np.abs(rp[:, 0]) - wrist[0]) * ad[0] + (rp[:, 2] - wrist[1]) * ad[1]
def jt(rp, aw): 
    t = .030 - .010 * aw; t = t + .022 * (1 - sm(rp[:, 2], .84, 1.02)) * (1 - aw); return t - .008 * sm(rp[:, 2], neckz - .02, col_z) * (1 - aw)
def jp(rp, aw, b):
    a = ax_rest(rp); cuff = aw * sm(a, -.035, -.012); coll = (1 - aw) * sm(rp[:, 2], neckz - .015, neckz + .01)
    hem = .97 * (1 - sm(rp[:, 2], .815, .85)) * (1 - aw); return np.maximum.reduce([cuff, coll, hem])
def pt(rp, aw): return .019 + .015 * (1 - sm(rp[:, 2], .22, .46)) + .006 * np.exp(-((rp[:, 2] - .50) / .09) ** 2) - .008 * sm(rp[:, 2], .74, .82)
def pp(rp, aw, b): return np.maximum(sm(rp[:, 2], .93, .98), 1 - sm(rp[:, 2], .21, .25))
garment(pants, pt, .10, pp, 34, .5)
garment(jacket, jt, .115, jp, 36, .8)
for o in (jacket, pants): smooth(o, 1, .35)
# trousers disappear under the jacket: trim them and tuck the overlap in
bm = bmesh.new(); bm.from_mesh(pants.data); rl_ = bm.verts.layers.float_vector['restpos']
bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v[rl_].z > .955 for v in f.verts)], context='FACES'); bm.to_mesh(pants.data); bm.free()
bt = BVHTree.FromObject(bodyc, C.evaluated_depsgraph_get()); c, rp = coords(pants), restc(pants)
for i in np.nonzero(rp[:, 2] > .78)[0]:
    q, nn, _, d_ = bt.find_nearest(Vector(c[i])); t = float(sm(rp[i, 2], .78, .84)); c[i] = np.array(Vector(c[i]).lerp(q + nn * min(d_, .010), t))
setc(pants, c)
_hv = [Vector(v) for v in coords(pants)]; _hf = [tuple(q.vertices) for q in pants.data.polygons]; _n = len(_hv); _hv += [Vector(v) for v in coords(bodyc)]; _hf += [tuple(i + _n for i in q.vertices) for q in bodyc.data.polygons]
HIPS = BVHTree.FromPolygons(_hv, _hf)          # what the hem has to clear
bpy.data.objects.remove(bodyc)

# borders: relax the loops, then a stand-up collar, ribbed hem and folded edges
def loops(bm, test):
    rl = bm.verts.layers.float_vector['restpos']
    return [e for e in bm.edges if e.is_boundary and all(test(v[rl]) for v in e.verts)], rl
def relax(o, it):
    bm = bmesh.new(); bm.from_mesh(o.data); bv = [v for v in bm.verts if v.is_boundary]
    nb = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in bv}
    for _ in range(it):
        nw = {v: v.co * .4 + sum((q.co for q in nb[v]), Vector()) * (.6 / len(nb[v])) for v in bv}
        for v, c_ in nw.items(): v.co = c_
    bm.to_mesh(o.data); bm.free()
relax(jacket, 26); relax(pants, 30)
def band(o, test, steps, front_=0):
    """extrude a border along (direction, inward) steps"""
    bm = bmesh.new(); bm.from_mesh(o.data); ed, rl = loops(bm, test); bm.normal_update()
    if steps[0][0] is None:      # follow the cloth's own surface downwards
        bs = {v for e in ed for v in e.verts}
        T_ = {v: (v.co - sum((e.other_vert(v).co for e in v.link_edges if e.other_vert(v) not in bs), Vector()) / max(1, sum(e.other_vert(v) not in bs for e in v.link_edges))).normalized() for v in bs}
        nb = {v: [e.other_vert(v) for e in v.link_edges if e in ed or e.other_vert(v) in bs] for v in bs}
        for _ in range(12): T_ = {v: (T_[v] + sum((T_[q] for q in nb[v]), Vector())).normalized() for v in bs}
        N_ = {v: v.normal.copy() for v in bs}
        for _ in range(6): N_ = {v: (N_[v] + sum((N_[q] for q in nb[v]), Vector())).normalized() for v in bs}
        prev = {v: v for v in bs}; pe = [tuple(e.verts) for e in ed]
        for _, along_, out_, rz in steps:
            cur_ = {}
            for v in bs:
                q = bm.verts.new(prev[v].co + T_[v] * along_ + N_[v] * out_, prev[v]); q[rl] = prev[v][rl] + Vector((0, 0, rz)); cur_[v] = q
            for a_, b_ in pe: bm.faces.new((prev[a_], prev[b_], cur_[b_], cur_[a_]))
            prev = cur_
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); shade(o); return
    for d, inw, rz in steps:
        r_ = bmesh.ops.extrude_edge_only(bm, edges=ed); vs = [g for g in r_['geom'] if isinstance(g, bmesh.types.BMVert)]
        ed = [e for e in r_['geom'] if isinstance(e, bmesh.types.BMEdge) and e.is_boundary]
        ctr_ = sum((v.co for v in vs), Vector()) / len(vs)
        for v in vs:
            ra_ = v.co - ctr_; dd = d.normalized() if d.length else Vector((0, 0, 1)); ra_ -= dd * ra_.dot(dd); fr = max(0, -ra_.normalized().y) * front_; v.co += d * (1 + fr) - ra_.normalized() * (inw + .10 * fr * d.length * (d.dot(nd) > 0)); v[rl] = v[rl] + Vector((0, 0, rz))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); shade(o)
nd = (P['neck_01'].tail - P['neck_01'].head).normalized(); nd = (nd + Vector((0, -.12, 0))).normalized()
band(jacket, lambda q: q.z > 1.3 and abs(q.x) < .2, [(nd * .016, -.004, .016), (nd * .020, 0, .02), (nd * .020, .002, .02), (nd * .005, .003, .004), (nd * .0, .005, 0), (nd * -.03, .003, -.03)], 1.15)
sp = (P['spine_01'].head - P['spine_01'].tail).normalized()
def skirt(o):
    """cut the simulated cloth at the waist and hang a clean, turned hem over the hips"""
    D = Vector((0, .30, -.95)).normalized(); p0 = P['pelvis'].head - D * .055; fr = Vector((0, -1, 0)); fr = (fr - D * fr.dot(D)).normalized(); sd = D.cross(fr).normalized()
    bm = bmesh.new(); bm.from_mesh(o.data); rl = bm.verts.layers.float_vector['restpos']; dl = bm.verts.layers.deform.verify()
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=p0, plane_no=D, clear_outer=True)
    ed = [e for e in bm.edges if e.is_boundary and all(abs((v.co - p0).dot(D)) < 1e-3 for v in e.verts)]; bs = list({v for e in ed for v in e.verts}); nb = {v: [e.other_vert(v) for e in v.link_edges if e in set(ed)] for v in bs} if len(ed) < 40 else None
    es = set(ed); nb = {v: [e.other_vert(v) for e in v.link_edges if e in es] for v in bs}; c0 = sum((v.co for v in bs), Vector()) / len(bs)
    info = {}
    for v in bs: q = v.co - c0; a, b = q.dot(fr), q.dot(sd); l = math.hypot(a, b); info[v] = (a / l, b / l, l)
    def sm_(f, it):
        for _ in range(it): f = {v: f[v] * .4 + sum(f[q] for q in nb[v]) / len(nb[v]) * .6 for v in bs}
        return f
    r0 = sm_({v: info[v][2] for v in bs}, 30); K = 9; prev = {v: v for v in bs}; pe = [tuple(e.verts) for e in ed]; Ln = {v: .128 - .034 * info[v][0] - .008 * abs(info[v][1]) for v in bs}; last = dict(r0); new = []
    for k in range(1, K + 1):
        R = {}
        for v in bs:
            a, b, l = info[v]; d = fr * a + sd * b; o_ = c0 + D * (Ln[v] * k / K); reach = .30 if a > .3 else .45; hit = HIPS.ray_cast(o_ + d * reach, -d, reach); rr = (reach - hit[3]) if hit[0] else 0; lim = .035 + .050 * (1 - max(a, 0)); R[v] = min(max(rr + .013, r0[v] + .004), r0[v] + lim)
        R = sm_(R, 14); R = {v: max(R[v], last[v] - .004) for v in bs}; last = R; cur = {}
        for v in bs:
            a, b, l = info[v]; t = min(1, k / 3); d = fr * a + sd * b; q = bm.verts.new(c0 + D * (Ln[v] * k / K) + d * (R[v] + .0022 * math.sin(math.atan2(b, a) * 11 + 1.3) * t), prev[v]); q[rl] = prev[v][rl] + Vector((0, 0, -Ln[v] / K)); cur[v] = q; new.append(q)
        for a_, b_ in pe: bm.faces.new((prev[a_], prev[b_], cur[b_], cur[a_]))
        prev = cur
    for up, inw in ((.002, .005), (-.030, .003)):   # turned edge
        cur = {}
        for v in bs: a, b, l = info[v]; q = bm.verts.new(prev[v].co + D * up - (fr * a + sd * b) * inw, prev[v]); q[rl] = prev[v][rl] + Vector((0, 0, -up)); cur[v] = q; new.append(q)
        for a_, b_ in pe: bm.faces.new((prev[a_], prev[b_], cur[b_], cur[a_]))
        prev = cur
    # weights: the hips carry it, thighs lift it when they fold up
    gi = {g.name: g.index for g in o.vertex_groups}; pw = [dict((g.group, g.weight) for g in v.groups) for v in pants.data.vertices]; pn = {g.index: g.name for g in pants.vertex_groups}; kd = mathutils.kdtree.KDTree(len(pw))
    for i, v in enumerate(pants.data.vertices): kd.insert(v.co, i)
    kd.balance()
    for q in new:
        f = min(1, max(0, (q.co - p0).dot(D) / .10)); w = {}; near = kd.find_n(q.co, 24); S = sum(1 / (d_ + .01) for _, _, d_ in near)
        for _, i, d_ in near:
            for g, x in pw[i].items():
                n_ = pn[g]; k_ = (1 / (d_ + .01)) / S * x
                if n_.startswith('thigh'): w[n_] = w.get(n_, 0) + k_ * .62; w['pelvis'] = w.get('pelvis', 0) + k_ * .38
                elif n_ in gi and not n_.startswith(('calf', 'foot')): w[n_] = w.get(n_, 0) + k_
                else: w['pelvis'] = w.get('pelvis', 0) + k_
        old = dict(q[dl].items()); q[dl].clear()
        for g, x in old.items(): q[dl][g] = x * (1 - f)
        for n_, x in w.items():
            if n_ in gi: q[dl][gi[n_]] = q[dl].get(gi[n_], 0) + x * f
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); shade(o)
    c = coords(o); h = (c - np.array(p0)) @ np.array(D); am = armwt(o) < .3; smooth(o, 14, .5, (am * sm(h, -.13, -.03) * (1 - sm(h, .03, .07))).astype('f'))
import mathutils
skirt(jacket)
band(jacket, lambda q: abs(q.x) > .4, [(Vector((0, 0, 0)), .008, 0)])
band(pants, lambda q: q.z < .5 and q.x > 0, [(Vector((0, 0, -.006)), .001, -.006), (Vector((0, 0, -.002)), .006, 0), (Vector((0, 0, .03)), .004, 0)])
band(pants, lambda q: q.z < .5 and q.x < 0, [(Vector((0, 0, -.006)), .001, -.006), (Vector((0, 0, -.002)), .006, 0), (Vector((0, 0, .03)), .004, 0)])
for o in (jacket, pants): bpy.data.meshes[o.data.name].update()

# ---------- helpers for hard gear
def new(name, me): o = bpy.data.objects.new(name, me); C.collection.objects.link(o); return o
def frombm(name, bm): me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free(); o = new(name, me); shade(o); return o
def join(name, obs):
    activate(obs[0]); [o.select_set(True) for o in obs]; bpy.ops.object.join(); obs[0].name = name; return obs[0]
def remesh(o, vox, sm_it, faces):
    m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = vox; apply(o, 'r'); smooth(o, sm_it, .5)
    if faces and len(o.data.polygons) > faces:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = faces / (2 * len(o.data.polygons)); apply(o, 'd')
    shade(o); return o
def hull(pts, off):
    bm = bmesh.new(); [bm.verts.new(p) for p in pts]; r = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bm.normal_update()
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=1); bm.normal_update()
    for v in bm.verts: v.co += v.normal * off
    return bm
def tree(o): return BVHTree.FromObject(o, C.evaluated_depsgraph_get())
def ring(bvh, org, axis, ref, a0, a1, N, width, thick, off=.0, mat=0, name='ring'):
    """ribbon wrapped on a surface, found by casting rays in from outside"""
    axis = axis.normalized(); u = (ref - axis * ref.dot(axis)).normalized(); v = axis.cross(u); bm = bmesh.new(); rows = []
    closed = abs(a1 - a0) > 359
    for i in range(N + (0 if closed else 1)):
        t = math.radians(a0 + (a1 - a0) * i / N); d = u * math.cos(t) + v * math.sin(t); row = []
        hs = []
        for k in (-1, 1):
            o_ = org + axis * (width / 2 * k); h = bvh.ray_cast(o_ + d * .5, -d); hs.append(((h[0] - o_).length if h[0] else .1))
        rr = max(hs)
        prof = [(-1, 0), (-.8, 1), (.8, 1), (1, 0)]
        for k, q in prof:
            rad = (hs[0] * (1 - k) / 2 + hs[1] * (1 + k) / 2) * .4 + rr * .6
            row.append(bm.verts.new(org + axis * (width / 2 * k) + d * (rad + off + thick * q - .001 * (1 - q))))
        rows.append(row)
    for i in range(len(rows) if closed else len(rows) - 1):
        a, b = rows[i], rows[(i + 1) % len(rows)]
        for k in range(3): bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return frombm(name, bm)
def box(name, c, sz, rot=Matrix.Identity(3), bev=.003):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); 
    for v in bm.verts: v.co = Vector((v.co.x * sz[0], v.co.y * sz[1], v.co.z * sz[2]))
    bmesh.ops.bevel(bm, geom=bm.edges, offset=bev, segments=2, affect='EDGES', profile=.6)
    for v in bm.verts: v.co = rot @ v.co + Vector(c)
    return frombm(name, bm)

# ---------- head & gaiter
hk = (grp == 0) & fm((rest[:, 2] > neckz - .06) & ~isarm)
head = sub('Head', hk); subsurf(head, 1); shade(head)
ht = tree(head); n0, n1 = P['neck_01'].head.copy(), P['head'].head.copy(); na = (n1 - n0).normalized()
bm = bmesh.new(); prev = None; NG = 72
u0 = Vector((0, -1, 0)); u0 = (u0 - na * u0.dot(na)).normalized(); v0 = na.cross(u0)
rowsR = []
for t in np.linspace(-.30, .86, 26):
    o_ = n0 + (n1 - n0) * t; row = []
    for i in range(NG):
        a_ = i / NG * 2 * math.pi; tilt = (.012 - .034 * math.cos(a_)) * max(0, t)      # lower under the chin, higher at the nape
        d = u0 * math.cos(a_) + v0 * math.sin(a_); q = o_ + na * tilt; h = ht.ray_cast(q + d * .3, -d); row.append(min((h[0] - q).length if h[0] else .062, .088))
    rowsR.append(row)
RG = np.array(rowsR)
for _ in range(5): RG = (RG + np.roll(RG, 1, 1) + np.roll(RG, -1, 1) + np.vstack([RG[:1], RG[:-1]]) + np.vstack([RG[1:], RG[-1:]])) / 5
for k, t in enumerate(np.linspace(-.30, .86, 26)):
    o_ = n0 + (n1 - n0) * t; row = []
    for i in range(NG):
        a_ = i / NG * 2 * math.pi; tilt = (.012 - .034 * math.cos(a_)) * max(0, t); d = u0 * math.cos(a_) + v0 * math.sin(a_); q = o_ + na * tilt
        fold = .0035 * math.sin(k * 1.9 + 2.2 * noise.noise(Vector((math.cos(a_) * 1.3, math.sin(a_) * 1.3, k * .12))) * 3) 
        edge = -.004 if k == 25 else 0
        row.append(bm.verts.new(q + d * (RG[k, i] + .0085 + fold + edge)))
    if prev:
        for i in range(NG): bm.faces.new((prev[i], prev[(i + 1) % NG], row[(i + 1) % NG], row[i]))
    prev = row
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); gait = frombm('Gaiter', bm); subsurf(gait, 1); shade(gait)

HM = P['head'].matrix @ rig.data.bones['head'].matrix_local.inverted()     # rest head space -> posed
hidx = np.nonzero((W[:, names.index('head')] > .6))[0]
bodyv = np.zeros(n, bool); 
for p, g in zip(base.polygons, grp):
    if g == 0: bodyv[list(p.vertices)] = True
hp = rest[[i for i in hidx if bodyv[i]]]
top = hp[:, 2].max(); cz = top - .105; cy = (hp[hp[:, 2] > cz][:, 1].max() + hp[hp[:, 2] > cz][:, 1].min()) / 2
ctr = Vector((0, float(cy), float(cz))); print('head ctr', ctr, 'top', top)
bmh = hull([Vector(p) for p in hp[(hp[:, 2] > cz - .10)] if not (p[1] < cy - .075 and p[2] < cz - .01)], 0)
bh = BVHTree.FromBMesh(bmh)
def hrad(d): 
    h = bh.ray_cast(ctr + d * .4, -d); return (h[0] - ctr).length if h[0] else .09
NU, NV = 96, 56
R = np.zeros((NV, NU))
for j in range(NV):
    for i in range(NU):
        el = math.pi / 2 - (j + .5) / NV * 2.55; az = i / NU * 2 * math.pi
        R[j, i] = hrad(Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))))
for _ in range(14): R = (R + np.roll(R, 1, 1) + np.roll(R, -1, 1) + np.vstack([R[:1], R[:-1]]) + np.vstack([R[1:], R[-1:]])) / 5
R[:1] = R[:1].mean()
def hs(az, el, off=0):
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    j = min(max((math.pi / 2 - el) / 2.55 * NV - .5, 0), NV - 1.001); i = (az / (2 * math.pi) * NU) % NU
    j0, i0 = int(j), int(i) % NU; fj, fi = j - j0, i - int(i); i1 = (i0 + 1) % NU
    r_ = (R[j0, i0] * (1 - fi) + R[j0, i1] * fi) * (1 - fj) + (R[j0 + 1, i0] * (1 - fi) + R[j0 + 1, i1] * fi) * fj
    return ctr + d * (r_ + off)
def rim(az):  # lowest elevation of the shell as function of azimuth
    a = abs((az + math.pi) % (2 * math.pi) - math.pi); deg = math.degrees(a)
    pts = [(0, 22.5), (38, 20), (58, 9), (72, -22), (86, -42), (110, -46), (135, -36), (180, -30)]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if deg <= x1: t = (deg - x0) / (x1 - x0); t = t * t * (3 - 2 * t); return math.radians(y0 + (y1 - y0) * t)
    return math.radians(-30)
bm = bmesh.new(); rows = []; NA, NE = 120, 34
topv = None
def shell(az, t, off):
    el = math.pi / 2 + (rim(az) - math.pi / 2) * t
    o_ = off + .004 * math.exp(-((t - 1) / .06) ** 2)                        # rolled lip
    a = abs((az + math.pi) % (2 * math.pi) - math.pi)
    o_ += .0045 * (1 / (1 + math.exp((abs(math.degrees(a) - 0) * math.cos(el) - 26) / 1.2))) * (el > .3)  # raised centre panel
    return hs(az, el, o_)
for k in range(1, NE + 1): rows.append([bm.verts.new(shell(i / NA * 2 * math.pi, k / NE, .024)) for i in range(NA)])
inner = [[bm.verts.new(shell(i / NA * 2 * math.pi, t, o_)) for i in range(NA)] for t, o_ in ((1.005, .016), (.99, .007), (.93, .004))]
tv = bm.verts.new(hs(0, math.pi / 2, .0285))
for i in range(NA): bm.faces.new((tv, rows[0][i], rows[0][(i + 1) % NA]))
al = rows + inner
for a, b in zip(al, al[1:]):
    for i in range(NA): bm.faces.new((a[i], b[i], b[(i + 1) % NA], a[(i + 1) % NA]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
helmet = frombm('Helmet', bm)
# vents: real cut slots
cut = []
for sx in (-1, 1):
    for (a, e, L_, w) in ((14, 58, .05, .009), (16, 82, .045, .009), (40, 48, .055, .010), (52, 70, .045, .009), (150, 62, .05, .010), (160, 36, .045, .009), (120, 50, .05, .009)):
        az, el = math.radians(a) * sx, math.radians(e); p0 = hs(az, el, .02); nrm = (p0 - ctr).normalized()
        fwd = Vector((0, -1, 0)); fwd = (fwd - nrm * fwd.dot(nrm)).normalized(); sdv = nrm.cross(fwd)
        cut.append(box('v', p0, (w, L_, .03), Matrix((sdv, fwd, nrm)).transposed(), .0035))
cut = join('cut', cut); m = helmet.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cut; m.solver = 'EXACT'; apply(helmet, 'b'); bpy.data.objects.remove(cut)
liner = bmesh.new(); rows = [[liner.verts.new(shell(i / 60 * 2 * math.pi, k / 12 * .985, .008)) for i in range(60)] for k in range(1, 13)]
for a, b in zip(rows, rows[1:]):
    for i in range(60): liner.faces.new((a[i], b[i], b[(i + 1) % 60], a[(i + 1) % 60]))
bmesh.ops.recalc_face_normals(liner, faces=liner.faces); liner = frombm('HelmetLiner', liner)
hb = tree(helmet)

# goggles: spherical-ish lens patch with superellipse outline and nose cut
def faceR(az, el): return .0
GA, GE, GC = math.radians(56), math.radians(21.5), math.radians(4)
facev = hp[(hp[:, 1] < cy - .02)]
def gp(u, v, off):
    """u,v in unit disc"""
    az, el = u * GA, GC + v * GE
    if v < 0: el += GE * .42 * max(0, 1 - (abs(u) / .26) ** 2) * (-v) ** 1.5 
    x = math.sin(az) * .098; y = -math.cos(az) * .125; z = math.tan(el) * .112
    return ctr + Vector((x * 1.0, y - .012 + .010 * v * v, z - .012)) + Vector((math.sin(az), -math.cos(az), .25 * v)) * off
def se(t, p=3.0):
    c_, s_ = math.cos(t), math.sin(t); r_ = (abs(c_) ** p + abs(s_) ** p) ** (-1 / p); return c_ * r_, s_ * r_
def patch(name, off, scale, bulge):
    bm = bmesh.new(); c0 = bm.verts.new(gp(0, 0, off + bulge)); prev = None; N = 72; K = 10
    for k in range(1, K + 1):
        rw = []
        for i in range(N):
            u, v = se(i / N * 2 * math.pi); q = k / K * scale; rw.append(bm.verts.new(gp(u * q, v * q, off + bulge * (1 - (k / K) ** 2))))
        for i in range(N):
            if prev: bm.faces.new((prev[i], rw[i], rw[(i + 1) % N], prev[(i + 1) % N]))
            else: bm.faces.new((c0, rw[i], rw[(i + 1) % N]))
        prev = rw
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return frombm(name, bm)
lens = patch('Lens', .006, .955, .004)
bm = bmesh.new(); prev = None; N = 72; rr = []
for (q, o_) in ((.93, .003), (.955, .0085), (1.0, .010), (1.05, .007), (1.07, -.002), (1.06, -.022), (1.0, -.034)):
    rr.append([bm.verts.new(gp(se(i / N * 2 * math.pi)[0] * q, se(i / N * 2 * math.pi)[1] * q, o_)) for i in range(N)])
for a, b in zip(rr, rr[1:]):
    for i in range(N): bm.faces.new((a[i], b[i], b[(i + 1) % N], a[(i + 1) % N]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); frame = frombm('GoggleFrame', bm)
bm = bmesh.new(); prev = None
for i in range(81):
    az = math.radians(56 + (304 - 56) * i / 80); row = []
    wd = .019
    for k, q in ((-1, 0), (-.9, 1), (.9, 1), (1, 0)):
        z0 = -.012 + wd * k + .016 * (1 - math.cos(az - math.pi)) * 0 + .012 * (1 - abs(math.degrees(az) - 180) / 124)
        d = Vector((math.sin(az), -math.cos(az), 0)); o_ = ctr + Vector((0, 0, z0)); h = hb.ray_cast(o_ + d * .4, -d)
        ed = abs(math.degrees(az) - 180); r_ = (h[0] - o_).length if h[0] else .11
        g_ = gp(math.copysign(1.04, math.sin(az)), k * .55, -.004); t = max(0, min(1, (ed - 104) / 20)); t = t * t * (3 - 2 * t)
        row.append(bm.verts.new((o_ + d * (r_ + .0012 + .0022 * q)).lerp(g_, t)))
    if prev:
        for k in range(3): bm.faces.new((prev[k], row[k], row[k + 1], prev[k + 1]))
    prev = row
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); strap = frombm('Strap', bm)
for o in (helmet, liner, lens, frame, strap): o.data.transform(HM); o.data.update()

# ---------- gloves: padded ski mitts closed round the grip, modelled as one smooth solid (a distance field), so that fingers, thumb and palm flow into each other
from skimage.measure import marching_cubes
def smin(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def cap(p, a, b, ra, rb=None):
    a, b = np.array(a, float), np.array(b, float); d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1); rb = ra if rb is None else rb
    return np.linalg.norm(p - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)
def rbox(p, c, h, r): q = np.abs(p - np.array(c)) - np.array(h) + r; return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r
# hand frame, metres: x = away from the wrist, y = towards the back of the hand, z = up the pole (thumb side); origin = middle of the grip
GW = (-.095, 0, -.030); FA = np.array((.953, 0, .301))            # wrist, and where the forearm points when the wrist is straight
def fist(p):
    d = np.full(p.shape[:-1], 9.)
    for z, r, s_ in ((.0335, .0132, 1), (.0110, .0136, 1.04), (-.0115, .0132, 1), (-.0325, .0118, .93)):      # index .. little finger
        q = [(.016 * s_, .0325, z), (.0375 * s_, .0045, z - .001), (.0135, -.0315 * s_, z), (-.0125, -.0285 * s_, z + .001)]
        f = np.minimum(np.minimum(cap(p, q[0], q[1], r + .0012, r), cap(p, q[1], q[2], r, r - .0006)), cap(p, q[2], q[3], r - .0006, r - .0014)); d = smin(d, f, .0035)
        m = cap(p, q[0], (-.074, .010, z * .62 - .022), r + .0022, .0165); d = smin(d, m, .010)               # back of the hand
    d = smin(d, cap(p, (-.076, -.006, -.014), (-.030, -.020, .020), .0195, .0165), .014); d = smin(d, cap(p, (-.076, -.004, -.044), (-.024, -.017, -.030), .017, .0145), .012)
    th = np.minimum(cap(p, (-.050, -.017, .024), (-.014, -.0335, .0500), .0165, .0148), cap(p, (-.014, -.0335, .0500), (.0165, -.0285, .0570), .0148, .0128)); d = smin(d, th, .008)
    q = p - np.array(GW); t = q @ FA; w = np.linalg.norm((q - t[..., None] * FA) * np.array((1, 1.18, .94)), axis=-1) - .033; d = smin(d, np.maximum(w, np.abs(t - .0) - .034), .020)
    return np.maximum(d, .0150 - np.hypot(p[..., 0], p[..., 1]))
def solid(name, fn, lo, hi, h, faces, M):
    ax_ = [np.arange(a, b, h) for a, b in zip(lo, hi)]; g_ = np.stack(np.meshgrid(*ax_, indexing='ij'), -1); v, f, _, _ = marching_cubes(fn(g_).astype('f'), 0, spacing=(h,) * 3); v = v + np.array(lo)
    me = bpy.data.meshes.new(name); w = [M @ Vector(q) for q in v]; f = f if M.to_3x3().determinant() > 0 else f[:, ::-1]; me.from_pydata(w, [], f.tolist()); o = new(name, me); smooth(o, 3, .5)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if len(me.polygons) > faces: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = faces / len(me.polygons); apply(o, 'd')
    shade(o); return o
gl = {}; grips = {}
CUFF = ((.024, .0335), (.006, .0365), (-.012, .0375), (-.030, .0400), (-.055, .0445), (-.080, .0490), (-.104, .0525), (-.110, .0520), (-.108, .0480), (-.085, .0445))   # gauntlet: along the forearm, radius
crad = lambda t: np.interp(-t, [-q[0] for q in CUFF[:7]], [q[1] for q in CUFF[:7]])
for sd, sx in (('l', 1), ('r', -1)):
    a = (P['index_01_' + sd].head - P['pinky_01_' + sd].head).normalized(); wr = P['hand_' + sd].head.copy(); pc0 = (P['middle_01_' + sd].head + P['middle_03_' + sd].tail) / 2
    f = pc0 - wr; f = (f - a * f.dot(a)).normalized(); b = a.cross(f); b = b if b.x * sx > 0 else -b; pc = wr - f * GW[0] - a * GW[2]; grips[sd] = ([*pc], [*a])
    M = Matrix((f, b, a)).transposed().to_4x4(); M.translation = pc
    g = solid('Glove_' + sd, fist, (-.14, -.062, -.085), (.066, .066, .088), .0021, 9000, M)
    # moulded guard over the knuckles and the back of the hand
    def guard(p):
        q = p.copy(); q[..., 2] = q[..., 2] + .10 * q[..., 0]; r_ = np.minimum(np.abs(((q[..., 0] + .020) / .0105) % 1 - .5) * .0105, .003) * (q[..., 0] < .002)
        return np.maximum(np.maximum(fist(p) - .0036 + .0011 * np.exp(-(r_ / .0011) ** 2), rbox(q, (-.018, .046, -.001), (.036, .034, .041), .012)), .012 - p[..., 1] - .35 * np.maximum(p[..., 0], 0))
    gd = solid('Guard_' + sd, guard, (-.07, -.03, -.06), (.05, .07, .06), .0021, 3600, M)
    fa = (P['lowerarm_' + sd].tail - P['lowerarm_' + sd].head).normalized(); hd = (f * FA[0] + a * FA[2]).normalized(); up = (a - fa * a.dot(fa)).normalized(); si = fa.cross(up); bm = bmesh.new(); rows = []
    for t, rad in CUFF:
        x_ = fa.lerp(hd, min(1, max(0, (t + .015) / .035))).normalized(); u_ = (up - x_ * up.dot(x_)).normalized(); v_ = x_.cross(u_)
        rows.append([bm.verts.new(wr + (fa * t if t < 0 else hd * t) + (u_ * math.cos(q) * 1.05 + v_ * math.sin(q) * .95) * (rad + .0009 * math.sin(q * 3 + t * 90))) for q in [i / 44 * 2 * math.pi for i in range(44)]])
    for r0_, r1_ in zip(rows, rows[1:]):
        for i in range(44): bm.faces.new((r0_[i], r1_[i], r1_[(i + 1) % 44], r0_[(i + 1) % 44]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); cf = frombm('Cuff_' + sd, bm); m = cf.modifiers.new('s', 'SUBSURF'); m.levels = 1; apply(cf, 's'); tr_ = tree(cf)
    st = join('WStrap_' + sd, [ring(tr_, wr + fa * -.016, fa, up, 0, 360, 48, .022, .0032, name='s'), ring(tr_, wr + fa * -.098, fa, up, 0, 360, 48, .008, .0018, name='s2')]); gl[sd] = (g, gd, cf, st)
    # the sleeve ends inside the gauntlet
    bm = bmesh.new(); bm.from_mesh(jacket.data); rl_ = bm.verts.layers.float_vector['restpos']; at = lambda v: (abs(v[rl_].x) - wrist[0]) * ad[0] + (v[rl_].z - wrist[1]) * ad[1]
    bmesh.ops.delete(bm, geom=[q for q in bm.faces if all(v[rl_].x * sx > .3 and at(v) > -.050 for v in q.verts)], context='FACES'); bm.to_mesh(jacket.data); bm.free()
    c = coords(jacket); rp = restc(jacket); q = c - np.array(wr); t = q @ np.array(fa); rv = q - t[:, None] * np.array(fa); r_ = np.linalg.norm(rv, axis=1); m_ = (rp[:, 0] * sx > .3) & (t > -.20)
    lim = crad(np.clip(t, -.104, 0)) - .0055 + .040 * sm(-t, .104, .190); k_ = np.where(m_, np.minimum(1, lim / np.maximum(r_, 1e-5)), 1); setc(jacket, c + rv * (k_ - 1)[:, None])

# ---------- boots
soles = {}
def prism(o_, sections, N=28):
    """loft of superellipse sections: (centre, half width x, half depth, tilt, power)"""
    bm = bmesh.new(); rows = []
    for c_, a_, b_, tl, p in sections:
        rw = []
        for i in range(N):
            u, v = se(i / N * 2 * math.pi, p); y, z = v * b_ * math.cos(tl), v * b_ * math.sin(tl)
            rw.append(bm.verts.new(Vector(c_) + Vector((u * a_, y, z))))
        rows.append(rw)
    for a, b in zip(rows, rows[1:]):
        for i in range(N): bm.faces.new((a[i], b[i], b[(i + 1) % N], a[(i + 1) % N]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return frombm(o_, bm)
for sd, sx in (('l', 1), ('r', -1)):
    fi = [i for i in np.nonzero(bodyv & (W[:, names.index('foot_' + sd)] + W[:, names.index('ball_' + sd)] > .5))[0]]
    FV = np.array([base.vertices[i].co for i in fi]); z0 = FV[:, 2].min(); y0, y1 = FV[:, 1].min(), FV[:, 1].max(); xc = (FV[:, 0].min() + FV[:, 0].max()) / 2
    ank = P['foot_' + sd].head; kn = P['calf_' + sd].head; sh = (kn - ank).normalized(); xa = ank.x
    print('foot', sd, 'sole z', z0, 'y', y0, y1, 'x', xc, 'ank', ank)
    zb = z0 - .022; toe, heel = y0 - .016, y1 + .014; L_ = heel - toe; ym = (toe + heel) / 2
    lo = prism('Shell_' + sd, [((xc, ym + .0, zb + .012), .047, L_ / 2 - .004, 0, 2.7), ((xc, ym, zb + .03), .055, L_ / 2, 0, 2.6), ((xc, ym, zb + .058), .056, L_ / 2 - .002, 0, 2.5),
        ((xc, ym + .012, zb + .085), .052, L_ / 2 - .016, .10, 2.4), ((xa, ym + .045, zb + .112), .049, L_ / 2 - .050, .22, 2.3), ((xa, ank.y - .002, zb + .15), .049, .078, .28, 2.2), ((xa, ank.y - .012, zb + .19), .050, .070, .22, 2.2)])
    cu = prism('Cuffb_' + sd, [(ank + sh * a, w, d_, -.12 + a * .2, 2.25) for a, w, d_ in ((-.035, .049, .066), (0, .055, .073), (.05, .057, .074), (.10, .059, .074), (.15, .061, .076), (.175, .060, .075), (.182, .056, .071))])
    for q in (lo, cu): 
        m = q.modifiers.new('s', 'SUBSURF'); m.levels = 1; apply(q, 's')
    lo = remesh(lo, .004, 3, 5000); 
    m = cu.modifiers.new('b', 'BEVEL'); m.width = .002; m.segments = 2; m.limit_method = 'ANGLE'; apply(cu, 'b')
    ti = prism('Tongue_' + sd, [(ank + sh * a + Vector((0, -.006, 0)), w, d_, 0, 2.2) for a, w, d_ in ((.12, .045, .062), (.17, .048, .066), (.205, .047, .064), (.214, .043, .060))])
    so = [box('so', (xc, toe + .035, zb + .004), (.069, .085, .018)), box('so', (xc, heel - .04, zb + .004), (.069, .09, .018)), box('so', (xc, ym, zb + .011), (.055, L_ * .8, .012))]
    bk = []
    bl, bc = tree(lo), tree(cu); xs = Vector((0, -1, 0))
    for y, tl, b_ in ((toe + .085, .35, bl), (toe + .135, .75, bl)):
        ax = Vector((0, -math.cos(tl), math.sin(tl) * -1)).normalized() * -1; ax = Vector((0, math.cos(tl), -math.sin(tl)))
        o_ = Vector((xc, y, zb + .055)); bk.append(ring(b_, o_, ax, Vector((0, 0, 1)), -88, 88, 26, .017, .004, .001))
        h = b_.ray_cast(o_ + Vector((sx * .3, 0, .012)), Vector((-sx, 0, 0)))
        if h[0]: bk.append(box('bk', h[0] + Vector((sx * .005, 0, 0)), (.009, .021, .044)))
    for a in (.055, .125):
        o_ = ank + sh * a; bk.append(ring(bc, o_, sh, xs, -100, 100, 30, .021, .004, .001))
        d = Vector((sx, -.35, 0)).normalized(); h = bc.ray_cast(o_ + d * .3, -d)
        if h[0]: bk.append(box('bk', h[0] + d * .005, (.009, .050, .023), Matrix.Rotation(math.atan2(-.35 * sx, 1), 3, 'Z') if sx > 0 else Matrix.Rotation(math.atan2(.35, 1), 3, 'Z')))
    bk.append(ring(tree(ti), ank + sh * .192, sh, xs, 0, 360, 44, .026, .0035, .002))
    so = join('Sole_' + sd, so); bk = join('Buckle_' + sd, bk)
    soles[sd] = (xc, zb - .005, toe, heel); 
    globals()['boot_' + sd] = (lo, cu, ti, so, bk)

# trousers hang outside the boot cuffs
for sd in 'lr':
    k = globals()['boot_' + sd]; ank = P['foot_' + sd].head; sh = (P['calf_' + sd].head - ank).normalized(); c = coords(pants)
    trs = [tree(k[i]) for i in (0, 1, 2, 4)]
    for i in np.nonzero((c[:, 2] < ank.z + .26) & (c[:, 0] * ank.x > 0))[0]:
        p_ = Vector(c[i]); q = ank + sh * (p_ - ank).dot(sh); d = p_ - q; r_ = d.length; d.normalize(); far = 0
        for t_ in trs:
            h = t_.ray_cast(q + d * .3, -d)
            if h[0]: far = max(far, (h[0] - q).length)
        if far and r_ < far + .009: c[i] = np.array(q + d * (far + .009))
    setc(pants, c)
smooth(pants, 2, .3, (coords(pants)[:, 2] < .40).astype('f'))

# ---------- skis (own origin: under boot centre, forward -Y) and poles (origin: grip, shaft towards -Z)
def ski():
    bm = bmesh.new(); L0, L1 = -.96, .80; N = 90; rows = []
    for i in range(N + 1):
        t = i / N; y = L0 + (L1 - L0) * t      # -.96 = tip
        tt = (y + .80) / 1.42                  # 0 at widest shovel, 1 at widest tail
        if tt < 0: w = .060 * math.sqrt(max(0, 1 - (tt / (-.16 / 1.42)) ** 2.6))
        elif tt > 1: w = .0525 * max(0, 1 - ((tt - 1) / (.18 / 1.42)) ** 5) ** .5
        else: w = .039 + (.060 * (1 - tt) + .0525 * tt - .039) * (2 * tt - 1 if tt > .5 else 1 - 2 * tt) ** 2 
        w = max(w, .003)
        z = 0
        if y < -.66: z = ((-.66 - y) / .30) ** 2.1 * .085
        if y > .66: z = ((y - .66) / .14) ** 2 * .012
        th = .0055 + .012 * math.exp(-(y / .42) ** 2) 
        rows.append([bm.verts.new((x * w, y, z + h)) for x, h in ((-1, 0), (-1, .002), (-.985, th * .62), (-.90, th), (-.4, th + .0008), (.4, th + .0008), (.90, th), (.985, th * .62), (1, .002), (1, 0))])
    for a, b in zip(rows, rows[1:]):
        for k in range(10): bm.faces.new((a[k], b[k], b[(k + 1) % 10], a[(k + 1) % 10]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new('UV')
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (l.vert.co.x / .13 + .5, (l.vert.co.y + .96) / 1.76)
    o = frombm('Ski', bm)
    for p in o.data.polygons: p.use_smooth = True
    L2 = soles['l'][3] - soles['l'][2]; t0, h0 = -L2 / 2, L2 / 2
    b = [box('b', (0, t0 + .03, .028), (.062, .11, .028)), box('b', (0, t0 - .032, .046), (.060, .070, .046), bev=.010), box('b', (0, t0 - .010, .066), (.052, .045, .022), bev=.006),
         box('b', (0, h0 - .03, .028), (.060, .12, .028)), box('b', (0, h0 + .045, .046), (.056, .085, .052), bev=.012), box('b', (0, h0 + .02, .080), (.046, .055, .024), bev=.007), box('b', (0, h0 + .098, .070), (.030, .060, .010), Matrix.Rotation(.45, 3, 'X'), .004),
         box('b', (0, h0 - .105, .030), (.098, .032, .006)), box('b', (.052, h0 - .085, .024), (.006, .075, .014)), box('b', (-.052, h0 - .085, .024), (.006, .075, .014))]
    return o, join('Binding', b)
skio, bind = ski()
def lathe(name, prof, N=14):
    bm = bmesh.new(); rows = [[bm.verts.new((r_ * math.cos(a), r_ * math.sin(a) * ey, z)) for a in [i / N * 2 * math.pi for i in range(N)]] for z, r_, ey in prof]
    for a, b in zip(rows, rows[1:]):
        for i in range(N): bm.faces.new((a[i], b[i], b[(i + 1) % N], a[(i + 1) % N]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return frombm(name, bm)
shaft = lathe('PoleShaft', [(-.06, .0085, 1), (-.5, .008, 1), (-.98, .0055, 1), (-1.04, .005, 1), (-1.075, .0045, 1), (-1.10, .0015, 1)])
grip = lathe('PoleGrip', [(-.075, .010, 1), (-.07, .015, 1.1), (-.055, .0165, 1.15), (-.03, .0145, 1.2), (0, .0165, 1.2), (.03, .0145, 1.2), (.052, .017, 1.2), (.064, .021, 1.15), (.073, .019, 1.1), (.078, .010, 1)])
bask = lathe('PoleBasket', [(-1.020, .010, 1), (-1.030, .040, 1), (-1.033, .046, 1), (-1.037, .044, 1), (-1.040, .010, 1)], 24)

# ---------- short beard: thousands of real strands
random.seed(4)
hm = head.data; hm.calc_loop_triangles(); hr = restc(head)
mouth = V_ = None
fz = lambda p: p
mj = rig.data.bones['head'].head_local
sel = []; ar = []
yf = hp[:, 1].min()
lipm = [Vector(rest[i]) for i in range(0)]
# lips: use vertex ring centre from the mouth joint cube
import json
mc = Vector(rest[14590:14598].mean(0)); front = min((Vector(p) for p in hr if abs(p[0]) < .01 and abs(p[2] - mc.z) < .004), key=lambda q: q.y); print('mouth', mc, front)
def beard(p):
    """density in rest space"""
    if p.y > ctr.y - .02 or p.z > front.z + .03: return 0
    jaw = 1 - max(0, min(1, (p.z - (front.z - .003 + max(0, abs(p.x) - .025) * .95)) / .010))
    mus = math.exp(-((p.z - front.z - .0165) / .0062) ** 2) * (abs(p.x) < .030) * (p.y < front.y + .03)
    lip = math.exp(-(((p.x) / .027) ** 4 + ((p.z - front.z + .001) / .0095) ** 4))
    soul = 1 if p.z < front.z - .019 or abs(p.x) > .03 else .25 + .75 * math.exp(-((p.x / .010) ** 2))
    neck = max(0, min(1, (p.z - (front.z - .075)) / .02))
    return max(0, min(1, max(jaw * neck * soul, mus) * (1 - lip) ** 3))
bpt = hm.attributes.new('beard', 'FLOAT', 'POINT'); bpt.data.foreach_set('value', [beard(Vector(p)) for p in hr])
tris = [t.vertices[:] for t in hm.loop_triangles]; hc = coords(head); hn = norms(head)
wt = [t_.area * max(beard(Vector(hr[a])) + beard(Vector(hr[b])) + beard(Vector(hr[c_])), 0) for t_, (a, b, c_) in zip(hm.loop_triangles, tris)]
bm = bmesh.new(); dn = HM.to_3x3() @ Vector((0, 0, -1))
for t in random.choices(range(len(tris)), wt, k=11000):
    a, b, c_ = tris[t]; u, v = random.random(), random.random()
    if u + v > 1: u, v = 1 - u, 1 - v
    w_ = (1 - u - v, u, v); p = Vector(hc[a] * w_[0] + hc[b] * w_[1] + hc[c_] * w_[2]); nn = Vector(hn[a] * w_[0] + hn[b] * w_[1] + hn[c_] * w_[2]).normalized()
    q = Vector(hr[a] * w_[0] + hr[b] * w_[1] + hr[c_] * w_[2]); d_ = beard(q)
    if random.random() > d_ * 1.1: continue
    dr = (nn * .55 + dn * .8 + Vector((random.gauss(0, .28), random.gauss(0, .28), random.gauss(0, .28)))).normalized()
    L_ = random.uniform(.0045, .0085) * (.55 + .45 * d_); sd_ = dr.cross(Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1)))).normalized() * random.uniform(.00022, .00036)
    p1 = p + dr * L_ * .55; dr2 = (dr + dn * .5).normalized(); p2 = p1 + dr2 * L_ * .45
    vs = [bm.verts.new(x) for x in (p - sd_ - nn * .0005, p + sd_ - nn * .0005, p1 + sd_ * .8, p1 - sd_ * .8, p2)]
    bm.faces.new(vs[:4]); bm.faces.new((vs[3], vs[2], vs[4]))
beardo = frombm('Beard', bm); print('beard faces', len(beardo.data.polygons))
hum.hide_render = True; hum.hide_set(True)
import json as J
info = dict(soles={k: [float(x) for x in v] for k, v in soles.items()}, grip=grips); C.scene['info'] = J.dumps(info); print(info)
# preview placement of skis & poles
for sd in 'lr':
    for o in (skio, bind):
        q = bpy.data.objects.new(f'_{o.name}_{sd}', o.data); C.collection.objects.link(q); x, z, t, h = soles[sd]; q.location = (x, (t + h) / 2, z - .043)
    pc, ax = map(Vector, grips[sd])
    for o in (shaft, grip, bask):
        q = bpy.data.objects.new(f'_{o.name}_{sd}', o.data); C.collection.objects.link(q); q.matrix_world = Matrix.Translation(pc) @ Vector((0, 0, 1)).rotation_difference(ax).to_matrix().to_4x4()
for o in (skio, bind, shaft, grip, bask): o.hide_render = True
bpy.ops.wm.save_as_mainfile(filepath=OUT)
