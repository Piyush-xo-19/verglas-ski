"""The pictures of the loading screen: the far range of the game at first light above a sea of fog, in three lights (night, glow, sun).
Terrain, sky, sun and air are computed here; ridge.py renders the skier in front in the same light. make.sh runs all of it in order.
usage: dawn.py terrain DIR                    refine the heights in assets/far.bin: ridges, erosion, scree
       dawn.py env DIR [tall]                 the painted sky as light for ridge.py
       dawn.py range DIR WIDTH [tall]         the range, WIDTH pixels wide
       dawn.py layers DIR [tall]              cut range and ridge into the layers of the page, as wide as the ridge; the range may be 2 or more times as wide
tall: the picture for phones held upright
The erosion runs in several threads on one height field, so details of the rock come out a little different each time."""
import gzip, json, math, os, sys, time, numpy as np
from numba import njit, prange
from scipy import ndimage as nd
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../'); CMD,S=sys.argv[1],os.path.join(sys.argv[2],''); TALL='tall' in sys.argv; K='tall' if TALL else 'wide'; os.makedirs(S,exist_ok=True)
# ---------------------------------------------------------------- terrain
C=12.; X0,X1,Z0,Z1=-17000.,9000.,-500.,26500.; NX=int((X1-X0)/C); NZ=int((Z1-Z0)/C)
def far():
    f=json.load(open(R+'assets/world.json'))['far']; n=f['n']; b=np.frombuffer(gzip.open(R+'assets/far.bin').read(),np.uint8).astype(np.int64); u=(b[:n*n]|b[n*n:]<<8).reshape(n,n); r=(u>>1)^-(u&1); r[0,0]=f['base']; return np.cumsum(np.cumsum(r,0),1)*f['q'],n
@njit(cache=True)
def hsh(i,j,s):
    h=(i*374761393+j*668265263+s*1274126177)&0xffffffff; h=((h^(h>>13))*1274126177)&0xffffffff; return ((h^(h>>16))&0xffffff)/16777216.
@njit(cache=True)
def gn(x,y,s):   # gradient noise, about -1..1
    i=int(np.floor(x)); j=int(np.floor(y)); u=x-i; v=y-j; su=u*u*u*(u*(u*6-15)+10); sv=v*v*v*(v*(v*6-15)+10); r=0.
    for b in range(2):
        for a in range(2):
            t=hsh(i+a,j+b,s)*6.2831853; g=np.cos(t)*(u-a)+np.sin(t)*(v-b); r+=g*(su if a else 1-su)*(sv if b else 1-sv)
    return r*1.5
@njit(parallel=True,cache=True)
def rough(H,C,X0,Z0,out):
    nz,nx=H.shape
    for z in prange(nz):
        for x in range(nx):
            a=min(x+2,nx-1); b=max(x-2,0); c=min(z+2,nz-1); d=max(z-2,0); gx=(H[z,a]-H[z,b])/((a-b)*C); gz=(H[c,x]-H[d,x])/((c-d)*C); sl=np.sqrt(gx*gx+gz*gz); st=min(1.,max(0.,(sl-.12)/.7)); px=X0+x*C; pz=Z0+z*C
            q=0.; am=46.; fr=1/900.; w=1.
            for o in range(5):
                wx=gn(px*fr*.5+7,pz*fr*.5,40+o)*.5; k=1-abs(gn(px*fr+wx,pz*fr-wx,o))*1.9; k=max(k,0.); k*=k*w; w=min(1.,k*1.6+.1); q+=(k-.35)*am; am*=.52; fr*=2.05
            out[z,x]=H[z,x]+q*st*(1. if H[z,x]>1500 else max(0.,(H[z,x]-900)/600))
@njit(parallel=True,cache=True)
def drops(H,n,seed,inertia=.10,cap=.55,ero=.12,dep=.22,evap=.02,mins=.05,life=60):
    nz,nx=H.shape; T=16
    # brush of radius 2
    B=[(a,b,max(0.,2.6-np.sqrt(a*a+b*b))) for a in range(-2,3) for b in range(-2,3)]; W=0.
    for q in B: W+=q[2]
    for t in prange(T):
        np.random.seed(seed*97+t)
        for _ in range(n//T):
            x=np.random.random()*(nx-8)+3; z=np.random.random()*(nz-8)+3; dx=0.; dz=0.; sp=1.; wa=1.; se=0.
            for k in range(life):
                i=int(x); j=int(z); u=x-i; v=z-j; a=H[j,i]; b=H[j,i+1]; c=H[j+1,i]; d=H[j+1,i+1]; gx=(b-a)*(1-v)+(d-c)*v; gz=(c-a)*(1-u)+(d-b)*u; h=a*(1-u)*(1-v)+b*u*(1-v)+c*(1-u)*v+d*u*v
                dx=dx*inertia-gx*(1-inertia); dz=dz*inertia-gz*(1-inertia); l=np.sqrt(dx*dx+dz*dz)
                if l<1e-6: break
                dx/=l; dz/=l; x2=x+dx; z2=z+dz
                if x2<3 or z2<3 or x2>nx-5 or z2>nz-5: break
                i2=int(x2); j2=int(z2); u2=x2-i2; v2=z2-j2; h2=H[j2,i2]*(1-u2)*(1-v2)+H[j2,i2+1]*u2*(1-v2)+H[j2+1,i2]*(1-u2)*v2+H[j2+1,i2+1]*u2*v2; dh=h2-h
                cc=max(-dh,mins)*sp*wa*cap
                if se>cc or dh>0:
                    am=min(dh*.5,se) if dh>0 else (se-cc)*dep; am=min(am,1.); se-=am; H[j,i]+=am*(1-u)*(1-v); H[j,i+1]+=am*u*(1-v); H[j+1,i]+=am*(1-u)*v; H[j+1,i+1]+=am*u*v
                else:
                    am=min(min((cc-se)*ero,-dh*.5),1.2)
                    for q in B: H[j+q[0],i+q[1]]-=am*q[2]/W
                    se+=am
                sp=np.sqrt(max(0.,sp*sp-dh*.12)); sp=min(sp,4.); wa*=1-evap; x=x2; z=z2
def talus(h,cell,t,it,rate=.22):
    for _ in range(it):
        d=np.zeros_like(h)
        for ax in (0,1):
            g=np.diff(h,axis=ax); e=np.sign(g)*np.maximum(np.abs(g)-t*cell,0)*rate; a=[slice(None)]*2; b=a[:]; a[ax]=slice(None,-1); b[ax]=slice(1,None); d[tuple(a)]+=e; d[tuple(b)]-=e
        h=h+d
    return h
def terrain():
    t=time.time(); H,n=far(); print('far',H.min(),H.max(),n)
    x=X0+np.arange(NX)*C; z=Z0+np.arange(NZ)*C; gx=x/64+n/2; gz=(z-2048)/64+n/2; co=np.meshgrid(gz,gx,indexing='ij'); h=nd.map_coordinates(nd.gaussian_filter(H,.45),co,order=3,mode='nearest'); print('up',h.shape,round(time.time()-t,1))
    o=np.empty_like(h); rough(h,C,X0,Z0,o); print('rough',round(time.time()-t,1)); h=o
    c=nd.zoom(nd.gaussian_filter(h,1.2),1/3,order=1); c0=c.copy(); c/=3.; k0=c.copy(); drops(c,2600000,11); c=k0+np.clip(c-k0,-34,16); d=nd.zoom((c-k0)*3,(h.shape[0]/c.shape[0],h.shape[1]/c.shape[1]),order=3); h=h+nd.gaussian_filter(d,1.); print('coarse',round(time.time()-t,1),d.min(),d.max())
    b=h.copy(); drops(h,8000000,3); print('drops',round(time.time()-t,1),(h-b).min(),(h-b).max()); h=b+np.clip(h-b,-90,40); h=talus(h,C,1.75,6); print('talus',round(time.time()-t,1),h.min(),h.max())
    np.save(S+'h.npy',h.astype(np.float32)); (os.path.exists(S+'hz.npy') and os.remove(S+'hz.npy'))
# ---------------------------------------------------------------- light on the ground and in the air
D=math.pi/180
bR=np.array([5.8e-6,13.5e-6,33.1e-6])
CAM=np.array([3.27,3272.,60.])
@njit(cache=True)
def bil(H,x,z):
    nz,nx=H.shape; u=(x-X0)/C; v=(z-Z0)/C; u=min(max(u,0.),nx-1.001); v=min(max(v,0.),nz-1.001); i=int(u); j=int(v); a=u-i; b=v-j
    return (H[j,i]*(1-a)+H[j,i+1]*a)*(1-b)+(H[j+1,i]*(1-a)+H[j+1,i+1]*a)*b
@njit(parallel=True,cache=True)
def trace(H,V,cam,tmax):
    h,w,_=V.shape; T=np.full((h,w),-1.); lo=(H.max())
    for j in prange(h):
        for i in range(w):
            dx,dy,dz=V[j,i]; t=900.; pt=t; pd=1.
            while t<tmax:
                y=cam[1]+dy*t
                if dy>0 and y>lo: break
                g=y-bil(H,cam[0]+dx*t,cam[2]+dz*t)
                if g<0:
                    a,b=pt,t
                    for _ in range(14):
                        m=.5*(a+b); q=cam[1]+dy*m-bil(H,cam[0]+dx*m,cam[2]+dz*m)
                        if q<0: b=m
                        else: a=m
                    T[j,i]=.5*(a+b); break
                pt=t; t+=max(4.,min(g*.45,220.),t*.0006)
    return T
@njit(parallel=True,cache=True)
def shadow(H,sx,sy,sz,step,far):   # height below which the ground lies in shadow, and how far away what shades it is
    nz,nx=H.shape; O=np.empty_like(H); W=np.empty_like(H); l=math.sqrt(sx*sx+sz*sz); ux,uz=sx/l,sz/l; ta=sy/l; top=H.max()
    for j in prange(nz):
        for i in range(nx):
            x=X0+i*C; z=Z0+j*C; m=-1e9; d=0.; t=step
            while t<far:
                if top-t*ta<max(m,H[j,i]-50): break
                q=bil(H,x+ux*t,z+uz*t)-t*ta
                if q>m: m=q; d=t
                t+=max(step,t*.012)
            O[j,i]=m; W[j,i]=d
    return O,W
@njit(parallel=True,cache=True)
def horizons(H,step,na,far):   # tangent of the skyline in na directions, on every 3rd cell
    nz,nx=(H.shape[0]+2)//3,(H.shape[1]+2)//3; O=np.zeros((nz,nx,na),np.float32)
    for j in prange(nz):
        for i in range(nx):
            x=X0+i*3*C; z=Z0+j*3*C; h=bil(H,x,z)+4.
            for a in range(na):
                q=2*math.pi*a/na; ux,uz=math.sin(q),math.cos(q); t=step; m=-.2
                while t<far: m=max(m,(bil(H,x+ux*t,z+uz*t)-h)/t); t*=1.35
                O[j,i,a]=m
    return O
@njit(cache=True)
def h3(i,j,k,s):
    n=(i*374761393+j*668265263+k*1440662683+s*974634777)&0xffffffff; n=((n^(n>>13))*1274126177)&0xffffffff; n=((n^(n>>16))*2246822519)&0xffffffff; return (n^(n>>13))&0xffffffff
@njit(cache=True)
def gn3(x,y,z,s):   # gradient noise in space, about -1..1
    i,j,k=math.floor(x),math.floor(y),math.floor(z); u,v,w=x-i,y-j,z-k; a=u*u*u*(u*(u*6-15)+10); b=v*v*v*(v*(v*6-15)+10); c=w*w*w*(w*(w*6-15)+10); r=0.
    for dk in range(2):
        for dj in range(2):
            for di in range(2):
                q=h3(int(i)+di,int(j)+dj,int(k)+dk,s)&15; p0,p1,p2=u-di,v-dj,w-dk; e=p0 if q<8 else p1; f=p1 if q<4 else (p0 if q==12 or q==14 else p2); g=(e if q&1==0 else -e)+(f if q&2==0 else -f)
                r+=g*(a if di else 1-a)*(b if dj else 1-b)*(c if dk else 1-c)
    return r
@njit(cache=True)
def crag(x,y,z,lod):   # relief of the rock in metres: broken edges at every size, and ledges along the layers
    d=0.; a=15.; l=1/105.; w=1.
    for o in range(5):
        if 1/l<lod*1.2: break
        n=1-abs(gn3(x*l,y*l*.8,z*l,40+o))*1.6; n=max(0.,n); d+=a*n*n*(.35+.65*w); w=min(1.,n*1.3); a*=.50; l*=2.13
    q=(y+.22*x-.16*z+gn3(x/310.,y/310.,z/310.,50)*70)/31.; f=q-math.floor(q); d+=5.5*(f*f*(3-2*f))*(.5+gn3(x/160.,y/160.,z/160.,51)) if lod<20 else 0.
    return d
@njit(parallel=True,cache=True)
def shade(H,HS,HZ,SH,SW,T,V,cam,sd,sun,LT,ELS,GR,px,out,vis):
    # sunlight and skylight on the ground. HS: smoothed heights; LT: light of the sky by direction (na, ne, 3); GR: light coming back from the snow around; px: angle of a pixel
    h,w=T.shape; na,ne=LT.shape[0],LT.shape[1]
    for j in prange(h):
        E=np.zeros(3)
        for i in range(w):
            t=T[j,i]
            if t<0: continue
            x=cam[0]+V[j,i,0]*t; y=cam[1]+V[j,i,1]*t; z=cam[2]+V[j,i,2]*t; lod=t*px
            e=max(C*.8,lod); gx=(bil(H,x+e,z)-bil(H,x-e,z))/(2*e); gz=(bil(H,x,z+e)-bil(H,x,z-e))/(2*e); n=1/math.sqrt(1+gx*gx+gz*gz); nx,ny,nz=-gx*n,n,-gz*n
            e2=60.; g2x=(bil(HS,x+e2,z)-bil(HS,x-e2,z))/(2*e2); g2z=(bil(HS,x,z+e2)-bil(HS,x,z-e2))/(2*e2); lap=(bil(HS,x+e2,z)+bil(HS,x-e2,z)+bil(HS,x,z+e2)+bil(HS,x,z-e2)-4*bil(HS,x,z))/e2; sl2=math.sqrt(g2x*g2x+g2z*g2z)
            # rock relief: slope of the crag field along two tangents
            ux,uy,uz=ny,-nx,0.; l=1/math.sqrt(ux*ux+uy*uy); ux*=l; uy*=l; vx,vy,vz=ny*uz-nz*uy,nz*ux-nx*uz,nx*uy-ny*ux; q=max(3.,lod); d0=crag(x,y,z,lod); du=(crag(x+ux*q,y+uy*q,z,lod)-d0)/q; dv=(crag(x+vx*q,y+vy*q,z+vz*q,lod)-d0)/q
            bx,by,bz=nx-1.*(ux*du+vx*dv),ny-1.*(uy*du+vy*dv),nz-1.*(vz*dv); l=1/math.sqrt(bx*bx+by*by+bz*bz); bx*=l; by*=l; bz*=l
            f2=gn(x/520.,z/520.+y/400.,31)*.55+gn(x/1300.+y/1100.,z/1300.,34)*.75; f=gn3(x/48.,y/48.,z/48.,21)*.6+gn3(x/19.,y/19.,z/19.,22)*.4
            k=sl2-.98-lap*.75+f2*.50+f*.13; k=min(k,.42)-max(0.,by-.60)*1.35      # ledges keep their snow
            rk=min(1.,max(0.,k/.09+.5)); rk=rk*rk*(3-2*rk)
            c0=.115+.05*gn3(x/210.,y/90.,z/210.,24)+.035*f+.03*(d0-14)/14.; c0=min(.22,max(.055,c0)); cw=.5+.5*gn(x/800.,z/800.,25); ax,ay,az=.90,.92,.95; ax+=(c0*(1.02+.12*cw)-ax)*rk; ay+=(c0-ay)*rk; az+=(c0*(1.02-.12*cw)-az)*rk
            s=.16*(1-rk); nx+=(bx-nx)*(rk+s*(1-rk)); ny+=(by-ny)*(rk+s*(1-rk)); nz+=(bz-nz)*(rk+s*(1-rk)); l=1/math.sqrt(nx*nx+ny*ny+nz*nz); nx*=l; ny*=l; nz*=l
            S=bil(SH,x,z); wd=bil(SW,x,z); pn=max(6.,wd*.0095); v=min(1.,max(0.,(y+3.-S)/pn+.5)); v=v*v*(3-2*v); mu=nx*sd[0]+ny*sd[1]+nz*sd[2]; nl=max(0.,mu)*(.75+.25*rk)+.25*(1-rk)*max(0.,(mu+.30)/1.30)
            E[:]=0; j3=min(HZ.shape[0]-1,int((z-Z0)/C/3+.5)); i3=min(HZ.shape[1]-1,int((x-X0)/C/3+.5)); dw=2*math.pi/na; op=0.
            for a in range(na):
                q=2*math.pi*a/na; u0,u1=math.sin(q),math.cos(q); hz=HZ[j3,i3,a]
                for b in range(ne):
                    el=ELS[b]; c=math.cos(el); s=math.sin(el); de=(math.pi/2)/ne; co=nx*u0*c+ny*s+nz*u1*c
                    if co<=0: continue
                    Wt=co*c*de*dw; vs=min(1.,max(0.,(math.tan(el)-hz)/.12+.5)); op+=Wt*vs
                    for q3 in range(3): E[q3]+=Wt*(vs*LT[a,b,q3]+(1-vs)*GR[q3])
            low=.5*(1-ny)*math.pi; ao=1-rk*.45*max(0.,1-d0/13.)
            for q3 in range(3):
                al=(ax,ay,az)[q3]; out[j,i,q3]=al/math.pi*(sun[q3]*nl*v+(E[q3]+GR[q3]*low)*ao)
            vis[j,i]=v
@njit(parallel=True,cache=True)
def beyond(T,V,L,G):
    h,w=T.shape
    for j in prange(h):
        for i in range(w):
            if T[j,i]>0: continue
            dx,dy,dz=V[j,i]; q=math.atan2(dx,dz); e=math.atan2(dy,math.sqrt(dx*dx+dz*dz))/D
            for k in range(3):
                b=(.62,.80,.95)[k]; am=(.95,.75,.55)[k]; fr=(9.,13.,19.)[k]; r=0.; a=1.; f=fr; W=1.
                for o in range(7): n=1-abs(gn(q*f+k*9.3,k*5.1+o,80+k))*1.7; n=max(0.,n); n*=n*W; W=min(1.,n*1.5+.15); r+=a*(n-.42); a*=.5; f*=2.07
                if e<b+r*am-.35:
                    T[j,i]=(30000.,41000.,55000.)[k]; m=.5+.45*gn(q*150.+e*7,e*3.,90)+.25*gn(q*420.,e*9.,91); m=min(1.,max(0.,m)); L[j,i]=G*(.42+.40*m); break
def look(yaw,pit,fov,W,H,cx=0,cy=0):
    y,p=yaw*D,pit*D; f=np.array([math.sin(y)*math.cos(p),math.sin(p),math.cos(y)*math.cos(p)]); r=np.cross(f,[0,1,0]); r/=np.linalg.norm(r); u=np.cross(r,f); t=math.tan(fov*D/2); X,Y=np.meshgrid((np.arange(W)+.5)/W*2-1,1-(np.arange(H)+.5)/H*2); V=f+X[...,None]*r*t*W/H+Y[...,None]*u*t; return V/np.linalg.norm(V,axis=-1,keepdims=True)
@njit(parallel=True,cache=True)
def fogtop(base,out):
    nz,nx=out.shape
    for j in prange(nz):
        for i in range(nx):
            x=X0+i*C; z=Z0+j*C; wx=gn(x/1500.,z/1500.,71)*.45; q=60*gn(x/5200.,z/5200.,70); a=125.; fr=1/1900.; w=1.
            for o in range(6):
                n=1-abs(gn(x*fr+wx,z*fr*1.15-wx,60+o))*2.1; n=max(0.,n); q+=a*(math.sqrt(n+.02)-.62)*(.35+.65*w); w=min(1.,.25+n); a*=.52; fr*=2.17
            out[j,i]=base+q-40.
@njit(parallel=True,cache=True)
def air(L,T,V,cam,SH,SW,FT,sd,sun,KH,KW,kd,ks,am,av,hz,ff,N,far,out,fa):
    # what the air adds and takes on the way: haze that thins out with height, and the sea of fog; both only shine where the sun reaches them
    h,w=T.shape
    for j in prange(h):
        for i in range(w):
            t1=T[j,i] if T[j,i]>0 else far; dx,dy,dz=V[j,i]; mu=dx*sd[0]+dy*sd[1]+dz*sd[2]; g=.74; pm=.1194*(1-g*g)*(1+mu*mu)/((2+g*g)*(1+g*g-2*g*mu)**1.5); g=.3; pw=.0796*(1-g*g)/(1+g*g-2*g*mu)**1.5; tr0=tr1=tr2=1.; a0=a1=a2=0.; p=0.; u=hsh(i,j,9); fo=1.
            for k in range(N):
                e=t1*((k+1)/N)**1.35; dt=e-p; t=p+dt*u; p=e; x=cam[0]+dx*t; y=cam[1]+dy*t; z=cam[2]+dz*t
                d=hz[0]*math.exp(-max(0.,y-hz[1])/hz[2]); S=bil(SH,x,z) if y<5400 else -1e9; W=max(30.,bil(SW,x,z)*.0095) if y<5400 else 30.; v=min(1.,max(0.,(y-S)/W+.5)); v=v*v*(3-2*v)
                r0,r1,r2=bR[0]*1.0*.66,bR[1]*1.0*.66,bR[2]*1.0*.66
                c0=d*(sun[0]*v*(pm*.8+.02)+am[0]*.0796); c1=d*(sun[1]*v*(pm*.8+.02)+am[1]*.0796); c2=d*(sun[2]*v*(pm*.8+.02)+am[2]*.0796); pr=.0597*(1+mu*mu); c0+=r0*(sun[0]*v*pr+am[0]*.0796); c1+=r1*(sun[1]*v*pr+am[1]*.0796); c2+=r2*(sun[2]*v*pr+am[2]*.0796); x0,x1,x2=d+r0,d+r1,d+r2
                if ff>0 and y<2600:
                    F=bil(FT,x,z); q=(F-y)/70.
                    if q>0:
                        q=min(q,1.); q=q*q*(3-2*q); f=q*ff; dep=F-y; gx=(bil(FT,x+24,z)-bil(FT,x-24,z))/48; gz=(bil(FT,x,z+24)-bil(FT,x,z-24))/48; n=1/math.sqrt(1+gx*gx+gz*gz); nl=(-gx*kd[0]+kd[1]-gz*kd[2])*n; wr=max(0.,(nl+.12)/1.12); S=bil(KH,x,z); W=max(60.,bil(KW,x,z)*.0095); v=min(1.,max(0.,(max(y,F-40)-S)/W+.5)); ls=wr*math.exp(-max(0.,dep-20)/110.)*v*.95; ab=(.35+.65*n*n)*math.exp(-dep/300.)
                        c0+=f*(ks[0]*ls*.24+av[0]*ab*.29); c1+=f*(ks[1]*ls*.24+av[1]*ab*.29); c2+=f*(ks[2]*ls*.24+av[2]*ab*.29); x0+=f; x1+=f; x2+=f; fo*=math.exp(-f*dt)
                e0,e1,e2=math.exp(-x0*dt),math.exp(-x1*dt),math.exp(-x2*dt); a0+=tr0*c0/x0*(1-e0); a1+=tr1*c1/x1*(1-e1); a2+=tr2*c2/x2*(1-e2); tr0*=e0; tr1*=e1; tr2*=e2
                if tr1<.004: break
            out[j,i,0]=a0+tr0*L[j,i,0]; out[j,i,1]=a1+tr1*L[j,i,1]; out[j,i,2]=a2+tr2*L[j,i,2]; fa[j,i]=1-fo
def blur(c,s):      # wide blurs on a smaller picture
    d=max(1,int(s/6))
    if d==1: return nd.gaussian_filter(c,(s,s,0),mode='nearest',truncate=3)
    h,w=c.shape[:2]; p=np.pad(c,((0,-h%d),(0,-w%d),(0,0)),mode='edge'); q=nd.gaussian_filter(p.reshape(p.shape[0]//d,d,p.shape[1]//d,d,-1).mean((1,3)),(s/d,s/d,0),mode='nearest',truncate=3)
    for ax,n in ((0,h),(1,w)): t=np.clip((np.arange(n)+.5)/d-.5,0,q.shape[ax]-1); i=np.minimum(t.astype(int),q.shape[ax]-2); f=(t-i)[:,None,None] if ax==0 else (t-i)[None,:,None]; q=np.take(q,i,ax)*(1-f)+np.take(q,i+1,ax)*f
    return q
def bloom(L,k=.06,cap=60.,h=None):
    c=np.minimum(L,cap); h=h or L.shape[0]/540; o=np.zeros_like(L); W=0
    for s_,w in ((2,.35),(6,.25),(18,.18),(52,.13),(130,.09)): o+=w*blur(c,s_*h); W+=w
    return L*(1-k)+o/W*k
# ---------------------------------------------------------------- the three lights: every colour of the sky is chosen, and the ground is lit by exactly that sky
def lin(h): c=np.array([int(h[i:i+2],16) for i in (1,3,5)])/255; return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def itm(y): y=np.minimum(y,.985); a,b,q,d,e=2.51,.03,2.43,.59,.14; A=a-q*y; B=b-d*y; return (-B+np.sqrt(B*B+4*A*e*y))/(2*A)      # scene light that the film curve turns into this colour
def dev(c): a,b,q,d,e=2.51,.03,2.43,.59,.14; c=np.maximum(c,0); c=np.clip(c*(a*c+b)/(c*(q*c+d)+e),0,1); return np.where(c<=.0031308,12.92*c,1.055*c**(1/2.4)-.055)
AZ=19. if TALL else -12.6; KEY=69 if TALL else -66      # a phone held upright gets its own picture: the sun comes up in the notch beside the peak
ST={
 'night':dict(el=-7.,to=[(-3,'#63607e'),(0,'#7d6f8a'),(1.6,'#626589'),(4,'#3c5280'),(8,'#213a63'),(14,'#132747'),(30,'#0b1a35'),(90,'#081328')],aw=[(-3,'#1b2d50'),(0,'#1f3358'),(7,'#20355c'),(14,'#162949'),(30,'#0d1c38'),(90,'#081328')],glow=[('#7a4a3c',.10,3.5)],sun=(0,0,0),haze=(1.7e-5,1500.,1500.)),
 'glow':dict(el=.45,to=[(-3,'#f0b79c'),(0,'#ffc9a0'),(1.6,'#f7b19c'),(4,'#d29aa9'),(7,'#9a8db6'),(11,'#6380b4'),(17,'#3d64a0'),(30,'#2c5089'),(90,'#1f3f74')],aw=[(-3,'#7083b3'),(0,'#7f8dba'),(5,'#c49ab2'),(12,'#c09dbb'),(20,'#8390c1'),(38,'#44669f'),(90,'#1f3f74')],glow=[('#ffb27a',.35,2.2),('#ff9f7a',.16,8.)],sun=(2.9,1.05,.62),haze=(1.6e-5,1500.,1300.),key=(KEY,2.2,(4.2,1.35,.80)),veil=('#ffc79a',.30,2.4)),
 'sun':dict(el=2.5 if TALL else 2.7,to=[(-3,'#f3c9a2'),(0,'#ffdcae'),(1.6,'#ffd2a4'),(4,'#eec0a6'),(7,'#aeb2c8'),(11,'#6d97c9'),(17,'#3f78b8'),(30,'#2f65a5'),(90,'#234f8c')],aw=[(-3,'#a4adcb'),(0,'#b3b5cd'),(5,'#c5bccd'),(12,'#9db4d8'),(20,'#719dd0'),(38,'#4279b8'),(90,'#234f8c')],glow=[('#fff0cc',2.6,.8),('#ffd79a',.60,2.6),('#ffb878',.16,10.)],sun=(4.2,2.6,1.35),haze=(1.25e-5,1500.,1200.),key=(KEY,9.,(6.4,3.7,1.75)),veil=('#fff0cf',.80,2.1)),
}
def dirn(el,az): e,a=el*D,az*D; return np.array([-math.sin(a)*math.cos(e),math.sin(e),math.cos(a)*math.cos(e)])
SOFT=dict(night=.12,glow=.25,sun=.38)      # the light that falls on snow is paler than the sky it comes from
def pale(c,k): l=(c@np.array([.2126,.7152,.0722]))[...,None]; return c+(l-c)*k
class Art:
    def __init__(s,n):
        q=ST[n]; e,a=q['el']*D,AZ*D; s.d=np.array([-math.sin(a)*math.cos(e),math.sin(e),math.cos(a)*math.cos(e)]); s.sun=np.array(q['sun'],float); s.q=q
        s.g=[(np.array([t[0] for t in k]),np.array([itm(lin(t[1])) for t in k])) for k in (q['to'],q['aw'])]
    def rad(s,V):
        e=np.degrees(np.arcsin(np.clip(V[...,1],-1,1))); az=np.degrees(np.arctan2(V[...,0],V[...,2])-math.atan2(s.d[0],s.d[2])); az=(az+180)%360-180; w=np.exp(-(az/46.)**2)[...,None]; mu=np.degrees(np.arccos(np.clip(V@s.d,-1,1)))[...,None]
        from scipy.interpolate import PchipInterpolator as P
        c=[np.exp(P(x,np.log(y+1e-4))(np.clip(e,x[0],90)))-1e-4 for x,y in s.g]; o=c[0]*w+c[1]*(1-w)
        for h,k,r in s.q['glow']: o=o+lin(h)*k*np.exp(-mu/r)
        return np.maximum(o,0)
class Paint:
    def __init__(s,W,H,yaw=-8,pit=2.4,fov=30,fog=2050.):
        s.H=np.load(S+'h.npy').astype(np.float64); z=Z0+np.arange(s.H.shape[0])*C; e=np.clip((z-21500.)/4200.,0,1); e=(e*e*(3-2*e))[:,None]; s.H=s.H*(1-e)+np.minimum(s.H,900.)*e; s.HS=nd.gaussian_filter(s.H,4.); s.px=fov*D/H; s.V=np.ascontiguousarray(look(yaw,pit,fov,W,H)[:int(H*(.695 if TALL else .87))]); s.T=trace(s.H,s.V,CAM,60000.); s.F=np.empty_like(s.H); fogtop(fog,s.F)
        try: s.HZ=np.load(S+'hz.npy').astype(np.float64)
        except Exception: s.HZ=horizons(s.H,40.,16,16000.).astype(np.float64); np.save(S+'hz.npy',s.HZ.astype(np.float32))
    def light(s,n,fog=1/110.,N=110,amb=1.):
        k=Art(n); q=k.q; sky=k.rad(s.V); on=k.sun.max()>0; SH,SW=shadow(s.H,*k.d,24.,26000.) if on else (np.full_like(s.H,1e9),np.zeros_like(s.H)); na,ne=16,7; ELS=(np.arange(ne)+.5)/ne*math.pi/2; a=2*math.pi*np.arange(na)/na; dv=np.stack([np.stack([np.sin(a)*math.cos(e),np.full(na,math.sin(e)),np.cos(a)*math.cos(e)],-1) for e in ELS],1); LT=np.ascontiguousarray(pale(k.rad(dv)*amb,SOFT[n]))
        up=sum(LT[:,b].mean(0)*math.sin(ELS[b])*math.cos(ELS[b]) for b in range(ne))*2*math.pi*(math.pi/2/ne); GR=up/math.pi*.55+k.sun*max(0,k.d[1])*.12; L=np.where((s.T<0)[...,None],sky,0.); T=s.T.copy(); beyond(T,s.V,L,up/math.pi*.75); s.Tb=T; g=np.zeros_like(L); vis=np.zeros_like(s.T); kd,ks,KH,KW=k.d,k.sun,SH,SW
        if 'key' in q: kd=dirn(q['key'][1],q['key'][0]); ks=np.array(q['key'][2],float); KH,KW=shadow(s.H,*kd,24.,26000.)
        shade(s.H,s.HS,s.HZ,KH,KW,s.T,s.V,CAM,kd,ks,LT,ELS,GR,s.px,g,vis); L=np.where((s.T<0)[...,None],L,g)
        o=np.zeros_like(L); fa=np.zeros_like(s.T); air(L,T,s.V,CAM,SH,SW,s.F,k.d,k.sun,KH,KW,kd,ks,up*1.6,up,np.array(q['haze']),fog,N,60000.,o,fa); s.k=k; s.up=up; s.sky=sky; s.fa=fa; return np.where((T<0)[...,None],sky,o)
VIEW=dict(yaw=-17.5,pit=3.4,fov=56) if TALL else dict(yaw=-8,pit=2.4,fov=30)
def env(n,h=256,yaw=-8):   # the same sky for the scene in front, in the space of its camera
    k=Art(n); w=h*2; e=(.5-(np.arange(h)+.5)/h)*math.pi; a=((np.arange(w)+.5)/w-.5)*2*math.pi; E,A=np.meshgrid(e,a,indexing='ij'); x=np.cos(A)*np.cos(E); y=-np.sin(A)*np.cos(E); z=np.sin(E); q=yaw*D; f=np.array([math.sin(q),0,math.cos(q)]); r=np.array([-math.cos(q),0,math.sin(q)])
    s=pale(k.rad(np.ascontiguousarray(x[...,None]*r+y[...,None]*f+z[...,None]*np.array([0,1.,0]))),SOFT[n]); up=(s*(np.sin(E)*np.cos(E)*(E>0))[...,None]).sum((0,1))*(math.pi/h)*(2*math.pi/w); g=up/math.pi*.75; t=np.clip((z+.012)/.024,0,1)[...,None]; s=s*t+g*(1-t); FK={'sun':(8. if TALL else 26.,6.,(10.5,6.2,2.9)),'glow':(38.,2.,(0,0,0)),'night':(38.,2.,(0,0,0))}[n]; b,c=FK[0]*D,FK[1]*D
    np.savez(S+f'env_{n}_{K}.npz',env=s,sun=np.array(FK[2],float),dir=np.array([-math.sin(b)*math.cos(c),math.cos(b)*math.cos(c),math.sin(c)]))
# ---------------------------------------------------------------- layers
def layers():
    import bpy; from PIL import Image; O=S+K; os.makedirs(O,exist_ok=True); rng=np.random.default_rng(3); BOX={}
    def exr(p): im=bpy.data.images.load(p); w,h=im.size; a=np.empty(w*h*4,np.float32); im.pixels.foreach_get(a); return a.reshape(h,w,4)[::-1].astype(float)
    def rows(a,k,pad=2):      # the rows that hold anything, for all lights together
        y=np.where((a[...,0]>.004).any(1))[0]; o=BOX.get(k); lo,hi=max(0,int(y.min())-pad),min(a.shape[0],int(y.max())+1+pad); BOX[k]=[min(lo,o[0]),max(hi,o[1])] if o else [lo,hi]
    def save(n,c,a=None):
        c=c*255+(rng.random(c.shape)-.5)*.9; im=np.clip(c+.5,0,255).astype('u1')
        if a is not None: im=np.concatenate([im,np.clip(a*255+.5,0,255).astype('u1')],-1)
        Image.fromarray(im).save(f'{O}/{n}.png')
    SS=np.load(S+f'{K}_sun.npz')['T'].shape[1]//exr(S+f'ridge_{K}_sun.exr').shape[1]; box=lambda a:a.reshape(a.shape[0]//SS,SS,a.shape[1]//SS,SS,-1).mean((1,3))
    FW=np.load(S+f'{K}_sun.npz')['T'].shape[1]//SS; FH=FW*2 if TALL else FW*9//16; VV=look(VIEW['yaw'],VIEW['pit'],VIEW['fov'],FW,FH); lin2=lambda h:np.array([int(h[i:i+2],16) for i in (1,3,5)])/255
    for n in ST:
        q=np.load(S+f'{K}_{n}.npz'); L,T,sky=q['L'].astype(float),q['T'],q['sky'].astype(float); PX=L.shape[1]/(540 if TALL else 960); B=bloom(np.where((T>0)[...,None],L,sky),.05,h=PX); m=(T>0)[...,None].astype(float); a=box(m); c=box(dev(B)*m)/np.maximum(a,1e-4)
        H=FH; a=np.concatenate([a,np.ones((H-a.shape[0],)+a.shape[1:])]) if a.shape[0]<H else a; c=np.concatenate([c,np.repeat(c[-1:],H-c.shape[0],0)]) if c.shape[0]<H else c
        # colour also under the clear edge, so that nothing dark bleeds in when the picture is scaled
        f=c*(a>0); w=(a>0).astype(float)
        for s_ in (1,2,4,8): k=nd.gaussian_filter(w,(s_,s_,0)); f=np.where(w>0,f,nd.gaussian_filter(f*w,(s_,s_,0))/np.maximum(k,1e-6)); w=np.maximum(w,(k>1e-3))
        G=ST[n].get('veil')
        if G:      # the sun is brighter than the letters it stands behind
            th=np.degrees(np.arccos(np.clip(VV@Art(n).d,-1,1)))[...,None]; k=np.exp(-(np.maximum(th-.24,0)/.20)**1.1)*(n=='sun'); g=np.clip(np.maximum(G[1]*np.exp(-(th/G[2])**1.15),k),0,1)*(1-a); t=a+g; w=lin2(G[0])*(1-k)+np.array([1.,.995,.965])*k; f=(f*a+w*g)/np.maximum(t,1e-4)*(t>0)+f*(t<=0); a=t
        rows(a,'far'); save('range_'+n,f,a); s=box(dev(sky)); s=np.concatenate([s,np.repeat(s[-1:],H-s.shape[0],0)]) if s.shape[0]<H else s; save('sky_'+n,s)
    def fore(n):
        e=exr(S+f'ridge_{K}_{n}.exr'); a=np.clip(e[...,3:],0,1); c=e[...,:3]/np.maximum(a,1e-4); h,w=a.shape[:2]; y=((np.arange(h)+.5)/h)[:,None,None]; t=np.clip((y-(.665 if TALL else .72))/(.33 if TALL else .28),0,1); t=t*t*(3-2*t); return dev(c*(1-(.62 if n[:3]=='sun' else .35)*t)),a
    def full(c,a):
        f=c*(a>.02); w=(a>.02).astype(float)
        for s_ in (1,2,4,8): k=nd.gaussian_filter(w,(s_,s_,0)); f=np.where(w>0,f,nd.gaussian_filter(f*w,(s_,s_,0))/np.maximum(k,1e-6)); w=np.maximum(w,(k>1e-3))
        return f
    for n,m in (('night','night'),('glow','glow'),('sun0','sun')):
        c,a=fore(n); rows(a,'near'); save('ridge_'+m,full(c,a),a)
    f,a=fore('sun'); b,_=fore('sun0'); C=np.array([1.,.93,.78]); g=np.max(np.clip(f-b,0,1)/np.maximum(C-b,.05),-1,keepdims=True); g=np.clip(g*1.06-.02,0,1); c=np.clip((f-b*(1-g))/np.maximum(g,.02),0,1); c=np.where(g>.03,c,C*np.array([1,.86,.62])); g=g*np.clip((g-.012)/.03,0,1); rows(g*a,'light',4); save('light',c,g*a); BOX['h']=a.shape[0]; json.dump(BOX,open(f'{O}/box.json','w'))
    print('layers',O)
if CMD=='terrain': terrain()
elif CMD=='env':
    for n in ST: env(n)
elif CMD=='range':
    t=time.time(); W=int(sys.argv[3]); s=Paint(W,W*2 if TALL else W*9//16,**VIEW)
    for n in ST: L=s.light(n,N=120); np.savez(S+f'{K}_{n}.npz',L=L.astype(np.float32),T=s.Tb.astype(np.float32),sky=s.sky.astype(np.float32)); print(n,round(time.time()-t),flush=True)
elif CMD=='layers': layers()
