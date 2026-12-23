"""quick look render: python shot.py in.blend out.png [cx cy cz dist az el] [--only a,b]"""
import bpy, sys, math
from mathutils import Vector
a = sys.argv[1:]; bpy.ops.wm.open_mainfile(filepath=a[0])
only = None
if '--only' in a: i = a.index('--only'); only = a[i+1].split(','); a = a[:i]
if only:
    for o in bpy.data.objects:
        if o.type == 'MESH': o.hide_render = o.name not in only
c = [float(x) for x in a[2:]] or [0, 0, .85, 3.2, 35, 10]
s = bpy.context.scene
L = Vector(c[:3]); az, el = map(math.radians, c[4:6])
cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); s.collection.objects.link(cam); s.camera = cam; cam.data.lens = 60
cam.location = L + Vector((math.sin(az)*math.cos(el), -math.cos(az)*math.cos(el), math.sin(el))) * c[3]
cam.rotation_euler = (L - cam.location).to_track_quat('-Z', 'Y').to_euler()
sun = bpy.data.objects.new('S', bpy.data.lights.new('S', 'SUN')); s.collection.objects.link(sun); sun.data.energy = 3.2; sun.data.angle=.02; sun.rotation_euler = (.9, .3, .7)
w = bpy.data.worlds.new('W'); s.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (.35, .45, .6, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
s.render.engine = 'CYCLES'; s.cycles.samples = 24; s.cycles.use_denoising = True; s.cycles.device = 'CPU'
s.render.resolution_x = 900; s.render.resolution_y = 1000; s.render.filepath = a[1]; s.view_settings.view_transform = 'AgX'
bpy.ops.render.render(write_still=True)
