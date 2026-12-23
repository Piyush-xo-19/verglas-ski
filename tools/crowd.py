# Spectators for the finish: the skier's own body and clothes, stood up in a few poses, thinned out and packed with a dye mask.
# usage: python crowd.py skier.blend crowd.glb
import bpy, sys, math, numpy as np
from mathutils import Matrix, Vector, Quaternion
src, dst = sys.argv[1:3]; bpy.ops.wm.open_mainfile(filepath=src); O = bpy.data.objects; rig = [o for o in O if o.type == 'ARMATURE'][0]; rb = rig.data.bones
for o in list(O):
    if o.type == 'MESH' and not o.name.startswith('S_') and not any(m.type == 'ARMATURE' for m in o.modifiers): bpy.data.objects.remove(o)
SK = [o for o in O if o.type == 'MESH' and not o.name.startswith(('S_Hair', 'S_Metal'))]; H = {b.name: rig.matrix_world @ b.head_local for b in rb}; print(sorted(H)); UP = Vector((0, 0, 1)); FW = Vector((0, -1, 0))
def solve(pose):
    """bone world matrices for a set of limb directions; every bone is turned about its own head"""
    D = {}; R0 = {n: rb[n].matrix_local.to_3x3() for n in H}; tr = lambda a, b: a.normalized().rotation_difference(b.normalized()); I = Quaternion()
    spine0 = H['neck_01'] - H['pelvis']; lean = Vector((0, -math.sin(pose.get('lean', .04)), math.cos(pose.get('lean', .04)))); q = {}
    qp = Quaternion((1, 0, 0), math.radians(-pose.get('hip', 24))); q['pelvis'] = qp; q['spine_01'] = qp; qs = tr(H['neck_01'] - H['spine_01'], lean); q['spine_02'] = qp.slerp(qs, .6); q['spine_03'] = qs; q['neck_01'] = qs; q['head'] = tr(UP * .0 + (H['head'] - H['neck_01']), Vector((0, -.18, 1)))
    P = {'pelvis': Vector((0, 0, 0))}; ch = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head']
    for a, b in zip(ch, ch[1:]): P[b] = P[a] + q[a] @ (H[b] - H[a])
    q['head'] = Quaternion((1, 0, 0), math.radians(pose.get('nod', 0))) @ Quaternion((0, 0, 1), math.radians(pose.get('look', 0)))
    for s, sd in (('l', 1), ('r', -1)):
        m = lambda v: Vector((v[0] * sd, v[1], v[2])); p = pose.get(s, pose.get('both')); n = lambda b: f'{b}_{s}'
        q[n('clavicle')] = Quaternion((0, 1, 0), -sd * p.get('shrug', 0)) @ qs; P[n('clavicle')] = P['spine_03'] + qs @ (H[n('clavicle')] - H['spine_03'])
        P[n('upperarm')] = P[n('clavicle')] + q[n('clavicle')] @ (H[n('upperarm')] - H[n('clavicle')])
        q[n('upperarm')] = tr(H[n('lowerarm')] - H[n('upperarm')], m(p['ua'])); P[n('lowerarm')] = P[n('upperarm')] + q[n('upperarm')] @ (H[n('lowerarm')] - H[n('upperarm')])
        q[n('lowerarm')] = tr(H[n('hand')] - H[n('lowerarm')], m(p['la'])); P[n('hand')] = P[n('lowerarm')] + q[n('lowerarm')] @ (H[n('hand')] - H[n('lowerarm')]); q[n('hand')] = q[n('lowerarm')]
        P[n('thigh')] = P['pelvis'] + q['pelvis'] @ (H[n('thigh')] - H['pelvis']); th, ca = m(p.get('th', (.07, -.06, -1))), m(p.get('ca', (.02, .05, -1)))
        q[n('thigh')] = tr(H[n('calf')] - H[n('thigh')], th); P[n('calf')] = P[n('thigh')] + q[n('thigh')] @ (H[n('calf')] - H[n('thigh')]); q[n('calf')] = tr(H[n('foot')] - H[n('calf')], ca); P[n('foot')] = P[n('calf')] + q[n('calf')] @ (H[n('foot')] - H[n('calf')]); q[n('foot')] = Quaternion((0, 0, 1), sd * .22)
    return {n: Matrix.Translation(P[n]) @ q[n].to_matrix().to_4x4() @ Matrix.Translation(-H[n]) for n in P}
POSES = [dict(both=dict(ua=(.22, -.12, -1), la=(-.42, -.80, -.12), th=(.09, -.05, -1))),                                                       # hands together in front
         dict(lean=.02, nod=-6, both=dict(ua=(.55, -.25, .75), la=(.10, -.20, 1), shrug=.25, th=(.12, -.04, -1))),                               # both arms up
         dict(lean=.06, look=12, l=dict(ua=(.20, .02, -1), la=(.05, -.35, -1)), r=dict(ua=(.45, -.55, .65), la=(-.05, -.35, 1), shrug=.2)),       # one arm up
         dict(lean=.14, look=-10, both=dict(ua=(.18, -.60, -.75), la=(-.25, -1, .15), th=(.08, -.12, -1), ca=(.02, .10, -1)))]                  # leaning over the fence, clapping
COL = {'S_Jacket': ((.80, .80, .80), 1), 'S_Pants': ((.045, .050, .058), 0), 'S_Head': ((.42, .24, .16), 0), 'S_Hair': ((.05, .035, .025), 0)}; out = []; TARGET = 1000
for k, pose in enumerate(POSES):
    W = solve(pose); parts = []
    for o in SK:
        me = o.data; n = len(me.vertices); c = np.empty(n * 3); me.vertices.foreach_get('co', c); c = np.c_[c.reshape(-1, 3), np.ones(n)] @ np.array(o.matrix_world).T; r = np.zeros((n, 3)); ws = np.zeros(n); G = {g.index: g.name for g in o.vertex_groups}; idx = {}
        for v in me.vertices:
            for g in v.groups: idx.setdefault(G[g.group], []).append((v.index, g.weight))
        for b, L in idx.items():
            i = np.array([q[0] for q in L]); w = np.array([q[1] for q in L]); r[i] += w[:, None] * (c[i] @ np.array(W[b]).T)[:, :3]; ws[i] += w
        r /= np.maximum(ws, 1e-6)[:, None]; m2 = me.copy(); m2.transform(Matrix()); m2.vertices.foreach_set('co', r.ravel()); m2.update(); q = bpy.data.objects.new(f'{o.name}_{k}', m2); bpy.context.scene.collection.objects.link(q)
        base = next((v for a, v in COL.items() if o.name.startswith(a)), None); vc = me.color_attributes.active_color
        for a in list(m2.uv_layers): m2.uv_layers.remove(a)
        att = m2.color_attributes.new('K', 'FLOAT_COLOR', 'POINT'); cc = np.ones((n, 4), 'f')
        if base: cc[:, :3] = base[0]; cc[:, 3] = 1 - base[1] * .999
        elif vc and vc.domain == 'POINT': t = np.empty(n * 4, 'f'); vc.data.foreach_get('color', t); cc[:, :3] = t.reshape(-1, 4)[:, :3]
        elif vc: t = np.empty(len(vc.data) * 4, 'f'); vc.data.foreach_get('color', t); li = np.empty(len(me.loops), 'i'); me.loops.foreach_get('vertex_index', li); cc[li, :3] = t.reshape(-1, 4)[:, :3]
        att.data.foreach_set('color', cc.ravel())
        for a in list(m2.color_attributes):
            if a.name != 'K': m2.color_attributes.remove(a)
        for a in ('NORMAL', 'custom_normal'):
            if a in m2.attributes: m2.attributes.remove(m2.attributes[a])
        share = {'S_Jacket': .30, 'S_Pants': .22, 'S_Head': .13}.get(o.name, None); f = len(m2.polygons); tri = sum(len(p.vertices) - 2 for p in m2.polygons); print(k, o.name, tri); parts.append((q, tri, share))
    for i, (q, tri, share) in enumerate(parts):   # the hard parts are hundreds of loose shells: skin them over before thinning
        if q.name.startswith('S_Matte'):
            m = q.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .012; bpy.context.view_layer.objects.active = q; bpy.ops.object.select_all(action='DESELECT'); q.select_set(True); bpy.ops.object.modifier_apply(modifier='r'); [q.data.color_attributes.remove(a) for a in list(q.data.color_attributes)]
            att = q.data.color_attributes.new('K', 'FLOAT_COLOR', 'POINT'); att.data.foreach_set('color', np.tile(np.array([.035, .037, .042, 1], 'f'), len(q.data.vertices))); parts[i] = (q, sum(len(p.vertices) - 2 for p in q.data.polygons), .10)
    rest = sum(t for _, t, s in parts if s is None)
    for q, tri, share in parts:
        want = TARGET * (share if share else .35 * tri / max(rest, 1)); m = q.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, want / tri); bpy.context.view_layer.objects.active = q; bpy.ops.object.select_all(action='DESELECT'); q.select_set(True); bpy.ops.object.modifier_apply(modifier='d'); print('  part', q.name, len(q.data.polygons))
    bpy.ops.object.select_all(action='DESELECT'); [q.select_set(True) for q, *_ in parts]; bpy.context.view_layer.objects.active = parts[0][0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = f'P{k}'; o.data.materials.clear(); mt = bpy.data.materials.get('crowd') or bpy.data.materials.new('crowd'); o.data.materials.append(mt)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.delete_loose(); bpy.ops.object.mode_set(mode='OBJECT'); z = min(v.co.z for v in o.data.vertices); o.data.transform(Matrix.Translation((0, 0, -z))); bpy.ops.object.shade_smooth(); o.data.color_attributes.active_color = o.data.color_attributes['K']; out.append(o); print('pose', k, len(o.data.vertices), len(o.data.polygons), 'height', max(v.co.z for v in o.data.vertices))
bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in out]
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', use_selection=True, export_animations=False, export_skins=False, export_yup=True, export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True, export_tangents=False, export_texcoords=False)
bpy.ops.wm.save_as_mainfile(filepath=dst.replace('.glb', '.blend'))
