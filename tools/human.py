"""Stage 1: MakeHuman (CC0) base mesh + morph targets -> athletic adult, rigged, posed into a ski stance.
usage: python human.py <mpfb data dir> <out.blend>"""
import bpy, sys, json, gzip, math, os
import numpy as np
from mathutils import Vector, Matrix, Quaternion
D, OUT = sys.argv[-2], sys.argv[-1]
T = D + '/targets/'
bpy.ops.wm.read_factory_settings(use_empty=True)

verts, uvs, faces, fuv, fgrp = [], [], [], [], []
g = ''
for l in open(D + '/3dobjs/base.obj'):
    p = l.split()
    if not p: continue
    if p[0] == 'v': verts.append([float(x) for x in p[1:4]])
    elif p[0] == 'vt': uvs.append([float(x) for x in p[1:3]])
    elif p[0] == 'g': g = p[1]
    elif p[0] == 'f':
        q = [x.split('/') for x in p[1:]]
        faces.append([int(a[0]) - 1 for a in q]); fuv.append([int(a[1]) - 1 for a in q]); fgrp.append(g)
V = np.array(verts)

def tgt(name, w):
    f = T + name + '.target.gz'
    n = 0
    for l in gzip.open(f, 'rt'):
        if l[0] == '#' or not l.strip(): continue
        i, x, y, z = l.split(); V[int(i)] += w * np.array([float(x), float(y), float(z)]); n += 1

# macro: male, ~30 years, lean-muscular, tall-ish
tgt('macrodetails/caucasian-male-young', .82); tgt('macrodetails/caucasian-male-old', .18)
for age, wa in (('young', .82), ('old', .18)):
    tgt(f'macrodetails/universal-male-{age}-averagemuscle-averageweight', .45 * wa)
    tgt(f'macrodetails/universal-male-{age}-maxmuscle-averageweight', .55 * wa)
import glob
for f in glob.glob(T + 'macrodetails/proportions/male-young-averagemuscle-averageweight-ideal*'):
    tgt('macrodetails/proportions/' + os.path.basename(f)[:-10], .7)
# face character: stops it reading as the default MakeHuman head
face = {'head/head-rectangular': .35, 'head/head-fat-decr': .35, 'head/head-angle-in': .1,
        'chin/chin-width-incr': .3, 'chin/chin-bones-incr': .45, 'chin/chin-prominent-incr': .25, 'chin/chin-cleft-incr': .3,
        'nose/nose-hump-incr': .35, 'nose/nose-width2-decr': .3, 'nose/nose-point-down': .15, 'nose/nose-scale-vert-incr': .2,
        'mouth/mouth-scale-horiz-incr': .25, 'mouth/mouth-upperlip-height-decr': .3, 'mouth/mouth-laugh-lines-in': .5,
        'cheek/l-cheek-bones-incr': .5, 'cheek/r-cheek-bones-incr': .5, 'cheek/l-cheek-inner-decr': .45, 'cheek/r-cheek-inner-decr': .4,
        'cheek/l-cheek-volume-decr': .3, 'cheek/r-cheek-volume-decr': .3, 'eyebrows/eyebrows-trans-forward': .3}
for k, w in face.items(): tgt(k, w)

# decimetres, y-up -> metres, z-up, facing -Y
V = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1) * .1
body_h = V[:13380, 2].max() - V[:13380, 2].min(); s = 1.80 / body_h
V *= s; V[:, 2] -= V[:13380, 2].min()

me = bpy.data.meshes.new('Human'); me.from_pydata(V.tolist(), [], faces)
uvl = me.uv_layers.new(name='UV')
flat = [u for f in fuv for u in f]
uvl.data.foreach_set('uv', np.array([uvs[i] for i in flat]).ravel())
ob = bpy.data.objects.new('Human', me); bpy.context.collection.objects.link(ob)
at = me.attributes.new('grp', 'INT', 'FACE')
code = {'body': 0, 'helper-tights': 1}
at.data.foreach_set('value', [code.get(x, 9) for x in fgrp])
# A-pose coordinates kept for texturing after we pose
ra = me.attributes.new('restpos', 'FLOAT_VECTOR', 'POINT'); ra.data.foreach_set('vector', V.astype('f').ravel())

vg = json.load(open(D + '/mesh_metadata/basemesh_vertex_groups.json'))
rig = json.load(open(D + '/rigs/standard/rig.game_engine.json')); rig = rig.get('bones', rig)
wts = json.load(open(D + '/rigs/standard/weights.game_engine.json'))['weights']
def loc(e):
    st = e['strategy']
    if st == 'CUBE':
        a, b = vg[e['cube_name']][0]; return Vector(V[a:b + 1].mean(0))
    if st == 'VERTEX': return Vector(V[e['vertex_index']])
    if st == 'MEAN': return Vector(V[e['vertex_indices']].mean(0))
    p = e['default_position']; return Vector(p) * s
arm = bpy.data.armatures.new('Rig'); ao = bpy.data.objects.new('Rig', arm); bpy.context.collection.objects.link(ao)
bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
for n, b in rig.items():
    e = arm.edit_bones.new(n); e.head = loc(b['head']); e.tail = loc(b['tail']); e.roll = b.get('roll', 0)
    if (e.tail - e.head).length < .005: e.tail = e.head + Vector((0, 0, .05))
for n, b in rig.items():
    if b['parent']: arm.edit_bones[n].parent = arm.edit_bones[b['parent']]
bpy.ops.object.mode_set(mode='OBJECT')
for n, l in wts.items():
    if n == 'Root': continue
    G = ob.vertex_groups.new(name=n)
    for i, w in l: G.add([i], w, 'REPLACE')
m = ob.modifiers.new('A', 'ARMATURE'); m.object = ao

# --- pose: athletic skiing stance. Every bone is aimed at a world direction (x = skier's left, -y = forward)
def D3(yf, z, x=0): return Vector((x, -yf, z)).normalized()
P = ao.pose.bones
def aim(n, d, roll=0):
    bpy.context.view_layer.update()
    b = P[n]; cur = (b.tail - b.head).normalized(); q = cur.rotation_difference(d)
    R = Quaternion(d, roll) @ q
    M = Matrix.Translation(b.head) @ R.to_matrix().to_4x4() @ Matrix.Translation(-b.head) @ b.matrix
    b.matrix = M
def turn(n, axis, ang):
    bpy.context.view_layer.update(); b = P[n]
    b.matrix = Matrix.Translation(b.head) @ Matrix.Rotation(ang, 4, axis) @ Matrix.Translation(-b.head) @ b.matrix
r = math.radians
X = Vector((1, 0, 0))
turn('pelvis', X, r(22)); turn('spine_01', X, r(7)); turn('spine_02', X, r(8)); turn('spine_03', X, r(6))
turn('neck_01', X, r(-14)); turn('head', X, r(-24))
for sd, sx in (('l', 1), ('r', -1)):
    aim('thigh_' + sd, D3(.62, -.80, .06 * sx)); aim('calf_' + sd, D3(-.31, -.95, .0))
    bpy.context.view_layer.update()
    # restore feet to flat, pointing straight ahead
    fb = P['foot_' + sd]; rest = ao.data.bones['foot_' + sd].matrix_local.copy()
    yaw = math.atan2(-(rest.to_3x3() @ Vector((0, 1, 0))).x, (rest.to_3x3() @ Vector((0, 1, 0))).y)
    M = Matrix.Rotation(-yaw + (math.pi if abs(yaw) > 1.6 else 0), 4, 'Z') @ rest; M.translation = fb.head; fb.matrix = M
    aim('upperarm_' + sd, D3(.36, -.80, .50 * sx)); aim('lowerarm_' + sd, D3(.90, .06, .20 * sx))
    aim('hand_' + sd, D3(.86, -.42, .02 * sx))
    # curl fingers round the pole grip
    bpy.context.view_layer.update()
    k, i = P['index_01_' + sd].head, P['pinky_01_' + sd].head
    ax = (i - k).normalized()
    hd = (P['hand_' + sd].tail - P['hand_' + sd].head).normalized(); 
    # roll hand so the knuckle line is vertical-ish (index on top)
    n = hd; cur = (k - i) - n * (k - i).dot(n); want = Vector((-.12 * sx, -.55, .85)); want -= n * want.dot(n)
    ang = cur.angle(want); ang = ang if cur.cross(want).dot(n) > 0 else -ang
    turn('lowerarm_' + sd, (P['lowerarm_' + sd].tail - P['lowerarm_' + sd].head).normalized(), ang * .5)
    bpy.context.view_layer.update()
    hd = (P['hand_' + sd].tail - P['hand_' + sd].head).normalized(); cur = P['index_01_' + sd].head - P['pinky_01_' + sd].head
    cur -= hd * cur.dot(hd); want = Vector((-.12 * sx, -.55, .85)); want -= hd * want.dot(hd)
    ang = cur.angle(want); ang = ang if cur.cross(want).dot(hd) > 0 else -ang
    turn('hand_' + sd, hd, ang)
    bpy.context.view_layer.update()
    ax = (P['index_01_' + sd].head - P['pinky_01_' + sd].head).normalized() * sx
    for f in ('index', 'middle', 'ring', 'pinky'):
        for j, a in (('01', 62), ('02', 78), ('03', 48)): turn(f'{f}_{j}_{sd}', ax, r(a))
    turn('thumb_01_' + sd, ax, r(20)); turn('thumb_02_' + sd, ax, r(30)); turn('thumb_03_' + sd, ax, r(30))
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=OUT)
for n in ('foot_l', 'hand_l', 'hand_r', 'head', 'pelvis', 'calf_l', 'thumb_02_l'): print(n, [round(x, 3) for x in P[n].head], [round(x, 3) for x in P[n].tail])
