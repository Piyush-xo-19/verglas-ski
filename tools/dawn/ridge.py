"""The ridge in front and the skier who waits on it, in the light that dawn.py env wrote (Blender's Python module, Cycles on the processor).
usage: ridge.py DIR WIDTH SAMPLES [tall]
Scene: the camera is the origin and looks along +Y; X to the right."""
import bpy, math, os, sys, numpy as np
from mathutils import Vector as V, Matrix as M, Quaternion as Q
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/'); D=math.pi/180
S,W,SPP=os.path.join(sys.argv[1],''),int(sys.argv[2]),int(sys.argv[3]); TALL='tall' in sys.argv; KIND='tall' if TALL else 'wide'
bpy.ops.wm.read_factory_settings(use_empty=True); import gzip,tempfile; G=tempfile.mktemp('.glb'); open(G,'wb').write(gzip.open(A+'skier.glb.bin').read()); bpy.ops.import_scene.gltf(filepath=G); O=bpy.data.objects; sc=bpy.context.scene
bpy.data.objects.remove(O['Icosphere']); up=lambda: bpy.context.view_layer.update()
rig=O['Rig']; P=rig.pose.bones
for b in P: b.rotation_mode='QUATERNION'
# ---- pose, in the space of the armature: he faces -Y, his left is +X
def head(n): return P[n].matrix.translation.copy()
def tail(n): return P[n].tail.copy()
def turn(n,q,p=None):   # turns a bone (and what hangs on it) about its own joint
    m=P[n].matrix.copy(); c=m.translation.copy(); P[n].matrix=M.Translation(p or c)@q.to_matrix().to_4x4()@M.Translation(-c)@m; up()
def aim(n,d): t=(tail(n)-head(n)).normalized(); turn(n,t.rotation_difference(V(d).normalized()))
rx=lambda a:Q((1,0,0),a*D); ry=lambda a:Q((0,1,0),a*D); rz=lambda a:Q((0,0,1),a*D)
L0={n:rig.data.bones[n].length for n in ('thigh_l','calf_l','upperarm_l','lowerarm_l')}
def limb(a,b,w,pole,la,lb):   # two bones reach a point, the joint in between towards the pole
    s=head(a); w=V(w); d=w-s; l=min(d.length,(la+lb)*.999); e=d.normalized(); x=(la*la-lb*lb+l*l)/(2*l); h=math.sqrt(max(0,la*la-x*x)); k=V(pole)-s; k=(k-e*k.dot(e)).normalized(); j=s+e*x+k*h; aim(a,j-s); aim(b,w-head(b))
dl=lambda a,b:(rig.data.bones[b].head_local-rig.data.bones[a].head_local).length
FOOT={'l':(V((.165,-.03,.144)),13),'r':(V((-.150,.13,.144)),-16)}
turn('pelvis',rz(-5),V((-.012,.085,1.002)))
for n,a in (('spine_01',-9),('spine_02',-9),('spine_03',-9)): turn(n,rx(a))
turn('spine_03',rz(7)); turn('neck_01',rx(-13)@rz(9)); turn('head',rz(20)@rx(-1))
for s,x in (('l',1),('r',-1)):
    f,yaw=FOOT[s]; q=P['foot_'+s].matrix.to_quaternion().copy(); limb('thigh_'+s,'calf_'+s,f,f+V((x*.10,-1.,.5)),dl('thigh_'+s,'calf_'+s),dl('calf_'+s,'foot_'+s))
    m=(rz(yaw)@rig.data.bones['foot_'+s].matrix_local.to_quaternion()).to_matrix().to_4x4(); m.translation=f; P['foot_'+s].matrix=m; up()
SK=dict(p=V((-.70,-.16,-.25)),lean=-3.5,side=3.0); HR=V((-.545,-.215,1.205)); HL=V((.47,-.27,1.02))
turn('clavicle_l',ry(4)); turn('clavicle_r',ry(-7))
g={'l':((.41909,-.5321,1.06894),(-.13059,-.62495,.76966)),'r':((-.41909,-.5321,1.06894),(.13059,-.62495,.76966))}
def hand(s,at,axis,elbow,twist=0):   # the fist closes round an axis at a point
    p0,a0=V(g[s][0]),V(g[s][1]).normalized(); R=rig.data.bones['hand_'+s].matrix_local; q=a0.rotation_difference(V(axis).normalized()); q=Q(V(axis).normalized(),twist*D)@q; m=q.to_matrix().to_4x4(); w=V(at)+q@(R.translation-p0); limb('upperarm_'+s,'lowerarm_'+s,w,elbow,dl('upperarm_'+s,'lowerarm_'+s),dl('lowerarm_'+s,'hand_'+s)); n=(q@R.to_quaternion()).to_matrix().to_4x4(); n.translation=head('lowerarm_'+s)+(w-head('lowerarm_'+s)).normalized()*dl('lowerarm_'+s,'hand_'+s); P['hand_'+s].matrix=n; up()
hand('l',HL,(-.06,-.10,1),(.75,.45,.9),-25); hand('r',HR,(.0,.02,1),(-.85,.55,.9),-20)
# ---- skis and poles
par=bpy.data.objects.new('man',None); sc.collection.objects.link(par); rig.parent=par
BASE={n:O[n].matrix_basis.copy() for n in ('Ski','Binding','PoleShaft','PoleGrip','PoleBasket')}   # the meshes are packed: the node carries their size
def inst(n,m):
    o=O[n].copy(); o.data=O[n].data; sc.collection.objects.link(o); o.parent=par; o.matrix_parent_inverse=M.Identity(4); o.matrix_basis=m@BASE[n]; return o
b=M.Translation(SK['p'])@(ry(SK['side'])@rx(SK['lean'])).to_matrix().to_4x4()   # foot of the pair, up the skis = +Z
for k in (1,-1):    # base to base, tips up
    r=M(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))      # -Y (tip) -> +Z, top sheet -> +Y (towards the camera)
    m=b@M.Translation(V((0,.012*k,.86)))@(rz(0 if k>0 else 180)@ry(.8*k)).to_matrix().to_4x4()@r; inst('Ski',m); inst('Binding',m)
for i,(dx,tw) in enumerate(((0,0),(.035,3.5))):
    ax=V((-.06,-.10,1)).normalized(); q=V((0,0,1)).rotation_difference(ax); q=rx(tw*.6)@ry(-tw)@q; m=M.Translation(HL+V((dx,-.01*i,.0)))@q.to_matrix().to_4x4()
    for n in ('PoleShaft','PoleGrip','PoleBasket'): inst(n,m)
for n in ('Ski','Binding','PoleShaft','PoleGrip','PoleBasket'): O[n].hide_render=True
# ---- materials
def mat(o,base=None,tex=None,rough=.6,metal=0.,nrm=None,orm=None,coat=0.,sheen=0.,vc=False,mul=1.):
    m=bpy.data.materials.new(o.name); m.use_nodes=True; N=m.node_tree.nodes; K=m.node_tree.links; p=N['Principled BSDF']; I=p.inputs; I['Roughness'].default_value=rough; I['Metallic'].default_value=metal; I['Coat Weight'].default_value=coat; I['Sheen Weight'].default_value=sheen; I['Sheen Roughness'].default_value=.4
    if base: I['Base Color'].default_value=(*base,1)
    def im(f,data=False): t=N.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(A+f,check_existing=True); t.image.colorspace_settings.name='Non-Color' if data else 'sRGB'; return t
    if tex: K.new(im(tex).outputs[0],I['Base Color'])
    if vc: c=N.new('ShaderNodeVertexColor'); c.layer_name='Color'; K.new(c.outputs[0],I['Base Color'])
    if nrm: q=N.new('ShaderNodeNormalMap'); q.inputs['Strength'].default_value=.9; K.new(im(nrm,1).outputs[0],q.inputs['Color']); K.new(q.outputs[0],I['Normal'])
    o.data.materials.clear(); o.data.materials.append(m)
mat(O['S_Jacket'],tex='jacket_c.webp',nrm='jacket_n.webp',rough=.82,sheen=.35); mat(O['S_Pants'],tex='pants_c.webp',nrm='pants_n.webp',rough=.85,sheen=.3); mat(O['S_Head'],tex='head_c.webp',nrm='head_n.webp',rough=.5)
mat(O['S_Lens'],base=(.45,.20,.06),metal=.85,rough=.08,coat=1); mat(O['S_Metal'],vc=1,metal=1,rough=.3); mat(O['S_Hair'],vc=1,rough=.6); mat(O['S_Fabric'],vc=1,rough=.9,sheen=.3); mat(O['S_Leather'],vc=1,rough=.55,sheen=.15); mat(O['S_Matte'],vc=1,rough=.42,coat=.25); mat(O['S_Plastic'],vc=1,rough=.36,coat=.4)
mat(O['Ski'],tex='ski_c.webp',rough=.28,coat=.6); mat(O['Binding'],vc=1,rough=.36,coat=.3); mat(O['PoleShaft'],vc=1,metal=1,rough=.3); mat(O['PoleGrip'],vc=1,rough=.6); mat(O['PoleBasket'],vc=1,rough=.4)
for o in sc.objects:
    if o.type=='MESH':
        for q in o.data.polygons: q.use_smooth=True
        o.data.update()
# ---- where he stands
MX,MY=2.62,9.05
ss=lambda t:(lambda t:t*t*(3-2*t))(np.clip(t,0,1))
rng=np.random.default_rng(5)
def noise(x,y,f,s,o=4,ax=1.,ay=1.):
    r=0;a=1.;x=np.asarray(x)*f*ax;y=np.asarray(y)*f*ay; G=np.random.default_rng(s).random((256,256))*2*np.pi
    for _ in range(o):
        i=np.floor(x).astype(int);j=np.floor(y).astype(int);u=x-i;v=y-j;su=u*u*u*(u*(u*6-15)+10);sv=v*v*v*(v*(v*6-15)+10);n=0
        for b in (0,1):
            for c in (0,1): t=G[(i+c)&255,(j+b)&255]; n=n+(np.cos(t)*(u-c)+np.sin(t)*(v-b))*(su if c else 1-su)*(sv if b else 1-sv)
        r=r+a*n*1.5; a*=.5; x=x*2.03+17.1; y=y*2.03+5.7
    return r
crestY=lambda x:9.75-.10*x+.42*np.sin(.62*x+.8)+.10*np.sin(1.9*x)
def crestZ(x): return np.interp(x,[-9,-6,-4.6,-3,-1.5,0,1.2,2.1,3.1,4.2,6,9],[-1.55,-1.42,-1.36,-1.33,-1.24,-1.08,-.86,-.66,-.60,-.46,-.25,0])
SL,RO=.27,1.25      # the near side of the ridge lies in the shade and rolls over to a crown that takes the light
def ground(x,y,fine=True):
    x=np.asarray(x,float); y=np.asarray(y,float); xs=np.stack([x+d for d in (-.6,-.3,0,.3,.6)]); cz=crestZ(xs).mean(0); cy=crestY(x); d=cy-y; t=np.clip(d/RO,0,1); f=np.where(d<=0,0,SL*RO*(t**3-t**4/2)+SL*np.maximum(d-RO,0)); z=cz-f-.05*np.maximum(d-3.2,0)
    q=np.maximum(-d,0); z=z-(q*.06+.50*np.maximum(q-.40,0)**1.35)
    if fine:
        w=1-.55*ss((.9-np.abs(d))/.9)
        z=z+.034*noise(x,y,.55,1,2)*(.4+.6*w)+.013*noise(x+.25*y,y,1.9,2,3,.45,1.5)*w+.0050*noise(x+.2*y,y,7.,3,3,.42,1.5)+.0016*noise(x+.1*y,y,24.,4,2,.6,1.3)
        g=noise(x*.8+.35*y,y,1.35,6,3,.42,1.7); z=z+.015*ss((g-.05)/.45)*ss(g/.06)*w+.007*ss((noise(x+.3*y,y,3.1,11,3,.38,1.7)-.12)/.10)      # wind-packed plates with a sharp lee edge
    return z
MZ=float(ground(MX,MY)); par.matrix_world=M.Translation(V((MX,MY,MZ-.085)))@rz(180+17).to_matrix().to_4x4(); up()
def sole(side):   # lowest points of a boot, in the scene
    dg=bpy.context.evaluated_depsgraph_get(); c=par.matrix_world@rig.matrix_basis@head('foot_'+side); q=[]
    for n in ('S_Plastic','S_Matte'):
        e=O[n].evaluated_get(dg); m=e.to_mesh(); v=np.empty(len(m.vertices)*3,np.float32); m.vertices.foreach_get('co',v); w=np.array(e.matrix_world); v=v.reshape(-1,3)@w[:3,:3].T+w[:3,3]; v=v[np.hypot(v[:,0]-c.x,v[:,1]-c.y)<.30]; q.append(v)
    v=np.concatenate(q); v=v[v[:,2]<v[:,2].min()+.05]; return v[:,0].mean(),v[:,1].mean(),v[:,2].min()
FEET=[sole(k) for k in 'lr']; SKI=par.matrix_world@SK['p']; print('feet',np.round(FEET,3),'ground',[round(float(ground(a,b)),3) for a,b,_ in FEET],'ski',[round(v,3) for v in SKI])
# bootprints up to where he stands
def prints():
    pts=[(-.9,4.7),(-.2,5.6),(.65,6.5),(1.45,7.3),(2.05,8.05),(MX-.10,MY-.42)]; P_=np.array(pts); s=np.r_[0,np.cumsum(np.hypot(*np.diff(P_,axis=0).T))]; n=int(s[-1]/.36); o=[]
    for i in range(n):
        q=s[-1]*(i+.5)/n; x=np.interp(q,s,P_[:,0]); y=np.interp(q,s,P_[:,1]); x2=np.interp(min(q+.1,s[-1]),s,P_[:,0])-np.interp(q-.1,s,P_[:,0]); y2=np.interp(min(q+.1,s[-1]),s,P_[:,1])-np.interp(q-.1,s,P_[:,1]); a=math.atan2(x2,y2); k=1 if i%2 else -1; o.append((x+k*.11*math.cos(a)+rng.normal(0,.02),y-k*.11*math.sin(a)+rng.normal(0,.03),a+k*.10+rng.normal(0,.05),rng.uniform(.075,.12)))
    return o
PR=prints()
def grid(x0,x1,y0,y1,c,name):
    global HOLE; xs=np.arange(x0,x1+c/2,c); ys=np.arange(y0,y1+c/2,c); X,Y=np.meshgrid(xs,ys); Z=ground(X,Y); HOLE=np.zeros_like(Z)
    for (px,py,a,d) in PR:
        u=(X-px)*math.cos(a)-(Y-py)*math.sin(a); v=(X-px)*math.sin(a)+(Y-py)*math.cos(a); r=np.sqrt((u/.070)**2+(v/.170)**2); wob=1+.07*noise(X,Y,14,9,2); r=r*wob; HOLE=np.maximum(HOLE,ss((1.02-r)/.22)); Z=Z-d*2.1*ss((1.10-r)/.16)+.007*np.exp(-((r-1.40)/.2)**2)*(1+.5*noise(X,Y,22,8,2))
    for fx,fy,fz in FEET:      # trodden snow that holds the boots, pushed up at its edge
        r=np.hypot((X-fx)/.17,(Y-fy)/.24)*(1+.10*noise(X,Y,9,12,2)); k=ss((1.5-r)/.7); Z=Z*(1-k)+(fz+.022)*k+.016*np.exp(-((r-1.30)/.20)**2)*(1+.6*noise(X,Y,16,13,2))
    r=np.hypot((X-SKI.x)/.10,(Y-SKI.y)/.07)*(1+.12*noise(X,Y,12,14,2)); Z=Z+.026*np.exp(-(r/1.5)**2)
    n=len(xs); m=bpy.data.meshes.new(name); v=np.stack([X,Y,Z],-1).reshape(-1,3).astype(np.float32); i=(np.arange(len(ys)-1)[:,None]*n+np.arange(n-1)).ravel(); f=np.stack([i,i+1,i+1+n,i+n],-1).astype(np.int32); m.vertices.add(len(v)); m.vertices.foreach_set('co',v.ravel()); m.loops.add(f.size); m.loops.foreach_set('vertex_index',f.ravel()); m.polygons.add(len(f)); m.polygons.foreach_set('loop_start',np.arange(len(f),dtype=np.int32)*4); m.polygons.foreach_set('use_smooth',np.ones(len(f),bool)); m.update(); m.validate(); o=bpy.data.objects.new(name,m); sc.collection.objects.link(o); return o
q=.0095 if W>1000 else .016; a=grid(*((-1.2,6.6,2.6,12.4) if TALL else (-6.6,7.2,4.6,12.4)),q,'Snow'); print('snow',len(a.data.vertices),flush=True)
m=bpy.data.materials.new('Snow'); m.use_nodes=True; I=m.node_tree.nodes['Principled BSDF'].inputs; I['Base Color'].default_value=(.90,.925,.955,1); I['Roughness'].default_value=.62; I['Subsurface Weight'].default_value=.55; I['Subsurface Radius'].default_value=(.060,.045,.034); I['Subsurface Scale'].default_value=.30; I['Specular IOR Level'].default_value=.35; a.data.materials.append(m)
N=m.node_tree.nodes; K=m.node_tree.links; tc=N.new('ShaderNodeTexCoord'); mp=N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(.7,1.25,1); K.new(tc.outputs['Object'],mp.inputs[0]); hn=[]
for sc_,dt in ((55.,3.),(210.,2.)): t=N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=sc_; t.inputs['Detail'].default_value=dt; K.new(mp.outputs[0],t.inputs['Vector']); hn.append(t)
b1=N.new('ShaderNodeBump'); b1.inputs['Strength'].default_value=.55; b1.inputs['Distance'].default_value=.004; K.new(hn[0].outputs[0],b1.inputs['Height']); b2=N.new('ShaderNodeBump'); b2.inputs['Strength'].default_value=.45; b2.inputs['Distance'].default_value=.0011; K.new(hn[1].outputs[0],b2.inputs['Height']); K.new(b1.outputs[0],b2.inputs['Normal']); K.new(b2.outputs[0],m.node_tree.nodes['Principled BSDF'].inputs['Normal'])
at=a.data.attributes.new('hole','FLOAT','POINT'); at.data.foreach_set('value',HOLE.astype(np.float32).ravel()); an=N.new('ShaderNodeAttribute'); an.attribute_name='hole'; mx=N.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[6].default_value=(.90,.925,.955,1); mx.inputs[7].default_value=(.60,.69,.80,1); K.new(an.outputs['Fac'],mx.inputs[0]); K.new(mx.outputs[2],m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
cd=bpy.data.cameras.new('c'); cd.sensor_fit='VERTICAL'; cd.angle_y=(56 if TALL else 30)*D; cd.clip_end=500; cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); cam.rotation_euler=((90+(3.4 if TALL else 2.4))*D,0,-9.5*D if TALL else 0); sc.camera=cam
r=sc.render; r.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=SPP; sc.cycles.use_denoising=True; sc.cycles.denoiser='OPENIMAGEDENOISE'; sc.cycles.max_bounces=6; sc.cycles.sample_clamp_indirect=6; sc.cycles.use_adaptive_sampling=True; sc.cycles.adaptive_threshold=.02; r.resolution_x=W; r.resolution_y=W*2 if TALL else W*9//16; r.film_transparent=True; r.image_settings.file_format='OPEN_EXR'; r.image_settings.color_depth='16'; r.image_settings.color_mode='RGBA'; sc.view_settings.view_transform='Raw'; r.use_persistent_data=True
ld=bpy.data.lights.new('s','SUN'); ld.angle=.0093; lo=bpy.data.objects.new('s',ld); sc.collection.objects.link(lo); l2=bpy.data.lights.new('m','SUN'); l2.angle=.03; lm=bpy.data.objects.new('m',l2); sc.collection.objects.link(lm); cm=bpy.data.collections.new('man'); cs=bpy.data.collections.new('snow'); cs.objects.link(a)
for o in sc.objects:
    if o.type=='MESH' and o is not a: cm.objects.link(o)
lm.light_linking.receiver_collection=cm; lo.light_linking.receiver_collection=cs; wd=bpy.data.worlds.new('w'); sc.world=wd; wd.use_nodes=True; N=wd.node_tree.nodes; K=wd.node_tree.links; te=N.new('ShaderNodeTexEnvironment'); K.new(te.outputs[0],N['Background'].inputs[0])
for st in ('night','glow','sun','sun0'):      # sun0: the same sky without the sun itself, to tell its light apart
    dark=st.endswith('0'); e=np.load(S+f"env_{st.rstrip('0')}_{KIND}.npz"); E=e['env'].astype(np.float32); h,w,_=E.shape; im=bpy.data.images.new('env_'+st,w,h,float_buffer=True); im.colorspace_settings.name='Non-Color'; px=np.ones((h,w,4),np.float32); px[...,:3]=E[::-1]; im.pixels.foreach_set(px.ravel()); im.update(); im.pack(); te.image=im
    s=e['sun']; k=float(max(s.max(),1e-9)); ld.energy=k; ld.color=tuple(float(v) for v in s/k); d=V([float(v) for v in e['dir']]); lo.rotation_euler=d.to_track_quat('Z','Y').to_euler(); lo.hide_render=bool(k<1e-6) or dark; lm.hide_render=lo.hide_render; l2.energy=k*1.9; l2.color=ld.color; q=(36 if TALL else 44)*D,9*D; lm.rotation_euler=V((-math.sin(q[0])*math.cos(q[1]),math.cos(q[0])*math.cos(q[1]),math.sin(q[1]))).to_track_quat('Z','Y').to_euler()
    r.filepath=S+f'ridge_{KIND}_{st}.exr'; bpy.ops.render.render(write_still=True); print('done',st,flush=True)
