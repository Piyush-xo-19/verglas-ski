"""Portraits of the real mountains, rendered in Blender from the same elevation model the game is built from,
with the line one skis drawn on the face. usage: python portraits.py dem_dir peaks_dir [id ...]"""
import sys, os, json, math
import numpy as np, bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import peaks as P

folder, out, want = sys.argv[1], sys.argv[2], sys.argv[3:]
INFO = {p['id']: p for p in json.load(open(f'{out}/index.json'))}

def mesh(name, V, F, mat):
    m = bpy.data.meshes.new(name); m.from_pydata(V, [], F); m.update(); m.polygons.foreach_set('use_smooth', [True] * len(m.polygons))
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o); m.materials.append(mat); return o

def material():
    """snow lies where it can: flanks steeper than about 45 degrees show rock, banded and broken"""
    m = bpy.data.materials.new('mountain'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; N.clear()
    def n(kind, **kw):
        q = N.new(kind)
        for k, v in kw.items(): setattr(q, k, v)
        return q
    def math_(op, a, b=None):
        q = n('ShaderNodeMath', operation=op)
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: L.new(v, q.inputs[i])
        return q.outputs[0]
    geo = n('ShaderNodeNewGeometry'); sep = n('ShaderNodeSeparateXYZ'); L.new(geo.outputs['True Normal'], sep.inputs[0])
    def noise(scale, detail=6., squash=(1, 1, 1)):
        mp = n('ShaderNodeMapping'); mp.inputs['Scale'].default_value = squash; L.new(geo.outputs['Position'], mp.inputs['Vector'])
        q = n('ShaderNodeTexNoise'); q.inputs['Scale'].default_value = scale; q.inputs['Detail'].default_value = detail; q.inputs['Roughness'].default_value = .68; L.new(mp.outputs[0], q.inputs['Vector']); return q.outputs['Fac']
    big, fine, rib = noise(.0022), noise(.02, 5.), noise(.012, 4., (1, 1, .22))
    k = math_('ADD', math_('SUBTRACT', 1., sep.outputs['Z']), math_('MULTIPLY', math_('SUBTRACT', rib, .5), .75))
    k = math_('ADD', k, math_('MULTIPLY', math_('SUBTRACT', big, .5), .35))
    mask = n('ShaderNodeMapRange'); mask.inputs['From Min'].default_value = .30; mask.inputs['From Max'].default_value = .36; L.new(k, mask.inputs['Value'])
    rock = n('ShaderNodeValToRGB'); e = rock.color_ramp.elements; e[0].position = .35; e[0].color = (.028, .026, .027, 1); e[1].position = .7; e[1].color = (.16, .125, .10, 1); L.new(noise(.006, 7., (1, 1, 6)), rock.inputs['Fac'])
    mix = n('ShaderNodeMix', data_type='RGBA'); L.new(mask.outputs[0], mix.inputs[0]); mix.inputs[6].default_value = (.80, .83, .87, 1); L.new(rock.outputs[0], mix.inputs[7])
    bump = n('ShaderNodeBump'); bump.inputs['Strength'].default_value = .55; bump.inputs['Distance'].default_value = 28.; L.new(math_('ADD', fine, math_('MULTIPLY', rib, 1.6)), bump.inputs['Height'])
    b = n('ShaderNodeBsdfPrincipled'); b.inputs['Roughness'].default_value = .78; L.new(mix.outputs[2], b.inputs['Base Color']); L.new(bump.outputs[0], b.inputs['Normal'])
    # the air between: distant ridges fade into blue
    cam = n('ShaderNodeCameraData'); haze = math_('SUBTRACT', 1., math_('POWER', 2.718, math_('MULTIPLY', math_('MAXIMUM', math_('SUBTRACT', cam.outputs['View Distance'], 6000.), 0.), -1 / 38000.)))
    em = n('ShaderNodeEmission'); em.inputs['Color'].default_value = (.25, .40, .62, 1); sh = n('ShaderNodeMixShader'); L.new(haze, sh.inputs['Fac']); L.new(b.outputs[0], sh.inputs[1]); L.new(em.outputs[0], sh.inputs[2])
    o = n('ShaderNodeOutputMaterial'); L.new(sh.outputs[0], o.inputs['Surface']); return m

def render(pid):
    p = INFO[pid]; G = P.Ground(folder, p['lat'], p['lon']); G.crop(); s = P.summit(G); th = math.radians(p['bearing']); l, f = P.axes(th); lift = p['metres'] - s[2]
    def hgt(E, N): return G.at(E, N) + lift * np.exp(-((E - s[0]) ** 2 + (N - s[1]) ** 2) / 110. ** 2)
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    # fine near the summit, coarse far away: rings of one grid with stretched spacing
    u = np.linspace(-1, 1, 700); d = 26000 * np.sign(u) * (.22 * np.abs(u) + .78 * np.abs(u) ** 3); E, N = np.meshgrid(s[0] + d, s[1] + d); H = hgt(E, N); n = len(u)
    V = np.stack([E - s[0], N - s[1], H], -1).reshape(-1, 3).tolist(); idx = np.arange(n * n).reshape(n, n)
    F = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4).tolist(); mesh('ground', V, F, material())
    # the line, as laid in the game: x to the left of the way down, z along it
    zr = 40 + 20 * np.arange(len(p['x'])); xr = np.array(p['x']); zz = np.arange(46, 3941, 24.); xx = np.interp(zz, zr, xr)
    le = s[0] + l[0] * xx + f[0] * (zz - P.START); ln = s[1] + l[1] * xx + f[1] * (zz - P.START); lh = hgt(le, ln) + 16
    cu = bpy.data.curves.new('line', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 11; sp = cu.splines.new('POLY'); sp.points.add(len(zz) - 1)
    for i in range(len(zz)): sp.points[i].co = (le[i] - s[0], ln[i] - s[1], lh[i], 1)
    red = bpy.data.materials.new('red'); red.use_nodes = True; t = red.node_tree; e = t.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (.95, .09, .015, 1); e.inputs['Strength'].default_value = 1.2; t.links.new(e.outputs[0], t.nodes['Material Output'].inputs['Surface'])
    cu.materials.append(red); sc.collection.objects.link(bpy.data.objects.new('line', cu))
    # camera: out beyond the foot of the line, off to one side, high enough to see the summit and the face
    top = Vector((0, 0, p['metres'])); mid = Vector((float(le[len(le) // 2] - s[0]), float(ln[len(ln) // 2] - s[1]), float(lh[len(lh) // 2])))
    def sees(c, t_):
        k = np.linspace(.03, .97, 120); pt = np.array(c)[None] + (np.array(t_) - np.array(c))[None] * k[:, None]; return bool(np.all(hgt(pt[:, 0] + s[0], pt[:, 1] + s[1]) < pt[:, 2] + 5))
    cam_at = None
    for up in (-600, -200, 300, 900, 1600, 2600):
        for da in (22, -22, 40, -40, 0):
            a = th + math.radians(da); c = Vector((math.sin(a) * 7600, math.cos(a) * 7600, p['metres'] + up)); c.z = max(c.z, float(hgt(np.array([c.x + s[0]]), np.array([c.y + s[1]]))[0]) + 500)
            if sees(c, top + Vector((0, 0, 30))) and sees(c, mid + Vector((0, 0, 30))): cam_at = c; break
        if cam_at: break
    cam_at = cam_at or Vector((math.sin(th) * 7000, math.cos(th) * 7000, p['metres'] + 2600))
    aim = top.lerp(mid, .62); cam = bpy.data.cameras.new('c'); cam.lens = 45; cam.clip_end = 200000; o = bpy.data.objects.new('c', cam); sc.collection.objects.link(o); o.location = cam_at; o.rotation_euler = (aim - cam_at).to_track_quat('-Z', 'Y').to_euler(); sc.camera = o
    # low sun from the side of the camera, so that ribs throw shadows
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.2; sun.color = (1., .83, .62); sun.angle = math.radians(.6); so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
    az = math.atan2(cam_at.x, cam_at.y) + math.radians(68); el = math.radians(20); sd = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el))); so.rotation_euler = sd.to_track_quat('Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; tc = t.nodes.new('ShaderNodeTexCoord'); sx = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Generated'], sx.inputs[0]); r = t.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; e[0].position = 0.; e[0].color = (.42, .55, .74, 1); e[1].position = .45; e[1].color = (.025, .075, .22, 1); t.links.new(sx.outputs['Z'], r.inputs['Fac']); t.links.new(r.outputs[0], bg.inputs['Color']); bg.inputs['Strength'].default_value = .85
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3; sc.render.resolution_x, sc.render.resolution_y = 960, 600
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.quality = 82
    sc.render.filepath = os.path.abspath(f'{out}/{pid}.webp'); bpy.ops.render.render(write_still=True); print('done', pid, flush=True)

for p in P.PEAKS:
    if not want or p[0] in want: render(p[0])
