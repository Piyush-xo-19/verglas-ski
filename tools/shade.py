"""Shade on cloth that opens up. The shade of the jacket is baked with hanging arms, so the folds under the arms and in the crook of the elbow stay black when the arm is raised, as in every hard carve.
This step looks at the jacket in poses of the running game (poses.json: place and turn of every joint, measured from the hips), asks how much sky each dark spot sees there and lifts its shade.
Runs after pack.mjs.   usage: python shade.py skier.glb poses.json jacket_o.webp out.webp"""
import json, struct, sys, numpy as np
import bpy                                            # mathutils comes with it
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy import ndimage as nd
T = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}; N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
unit = lambda a: a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-12)

class Glb:
    def __init__(s, f): d = open(f, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; s.j = json.loads(d[20:20 + n]); s.bin = d[28 + n:]
    def get(s, i, raw=False):
        a = s.j['accessors'][i]; v = s.j['bufferViews'][a['bufferView']]; t = np.dtype(T[a['componentType']]); k = N[a['type']]
        x = np.ndarray((a['count'], k), t, s.bin, v.get('byteOffset', 0) + a.get('byteOffset', 0), (v.get('byteStride') or t.itemsize * k, t.itemsize)); return x.astype(int) if raw else x.astype('f8') / (np.iinfo(t).max if a.get('normalized') else 1)

def rigid(q):
    x, y, z, w = q[3:]; m = np.eye(4); m[:3, 3] = q[:3]
    m[:3, :3] = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]; return m

class Cloth:
    def __init__(s, g, name, names):
        o = next(n for n in g.j['nodes'] if n.get('name') == name); sk = g.j['skins'][o['skin']]; p = g.j['meshes'][o['mesh']]['primitives'][0]; A = p['attributes']
        s.p, s.u, w = (g.get(A[k]) for k in ('POSITION', 'TEXCOORD_0', 'WEIGHTS_0')); s.j = g.get(A['JOINTS_0'], True); s.w = w / w.sum(1, keepdims=True); s.F = g.get(p['indices'], True).reshape(-1, 3)
        s.inv = g.get(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1); s.col = [names.index(n) if n in names else 0 for n in (g.j['nodes'][i]['name'] for i in sk['joints'])]
        s.one, s.wi = np.unique(np.round(s.p, 6), axis=0, return_index=True, return_inverse=True)[1:]; s.wi = s.wi.ravel(); e = np.concatenate([s.F[:, [0, 1]], s.F[:, [1, 2]], s.F[:, [2, 0]]]); s.E = np.unique(np.sort(s.wi[e], 1), axis=0)
    def place(s, pose):
        """the points in metres, in one pose"""
        B = np.array([rigid(pose[c]) for c in s.col]) @ s.inv; return np.einsum('vk,vkij,vj->vi', s.w, B[s.j], np.c_[s.p, np.ones(len(s.p))])[:, :3]
    def facing(s, P):
        """what the posed cloth really faces: corners weighted by their angle, seams closed"""
        q = P[s.F]; f = unit(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])); S = np.zeros((len(s.one), 3))
        for k in range(3): np.add.at(S, s.wi[s.F[:, k]], f * np.arccos(np.clip((unit(q[:, (k + 1) % 3] - q[:, k]) * unit(q[:, (k + 2) % 3] - q[:, k])).sum(1), -1, 1))[:, None])
        return unit(S)
    def even(s, x, it):
        """x (one number per welded point) spread over the neighbours"""
        d = np.bincount(s.E.ravel(), minlength=len(x)) + 1e-9
        for _ in range(it): y = np.zeros(len(x)); np.add.at(y, s.E[:, 0], x[s.E[:, 1]]); np.add.at(y, s.E[:, 1], x[s.E[:, 0]]); x = .5 * x + .5 * y / d
        return x

def openness(c, clothes, poses, pts, n=24, far=.22):
    """how much of the sky these welded points see past the clothes, in every pose (0..1)"""
    a, b = np.random.default_rng(3).random(n) * 6.2832, (np.arange(n) + .5) / n; D = np.stack([np.cos(a) * np.sqrt(b), np.sin(a) * np.sqrt(b), np.sqrt(1 - b)], 1); R = np.zeros((len(poses), len(pts)))
    for r, q in zip(R, poses):
        V, F, m = [], [], 0
        for o in clothes: P = o.place(q); V += [Vector(v) for v in P]; F += (o.F + m).tolist(); m += len(P)
        B = BVHTree.FromPolygons(V, F); P = c.place(q); g = c.facing(P)
        for i, k in enumerate(pts): z = g[k]; t = unit(np.cross(z, [0, 1, 0] if abs(z[1]) < .9 else [1, 0, 0])); o = Vector(P[c.one[k]] + z * .004); r[i] = sum(B.ray_cast(o, Vector(e), far)[0] is None for e in D[:, :1] * t + D[:, 1:2] * np.cross(z, t) + D[:, 2:] * z) / n
    return R

if __name__ == '__main__':
    glb, js, pic, out = sys.argv[1:5]; g = Glb(glb); J = json.load(open(js)); poses = [q['j'] for q in J['poses']]; c, trousers = clothes = [Cloth(g, n, J['names']) for n in ('S_Jacket', 'S_Pants')]
    im = np.array(Image.open(pic).convert('RGB')); H, W = im.shape[:2]; R = im[..., 0] / 255; old = R[np.clip((c.u[:, 1] * H).astype(int), 0, H - 1), np.clip((c.u[:, 0] * W).astype(int), 0, W - 1)]
    pts = np.nonzero(old[c.one] < .9)[0]; O = openness(c, clothes, poses, pts)
    # a pose counts for a spot as much as the spot can be seen in it: what goes on inside a closed armpit is nobody's business
    see = np.zeros(len(c.one)); see[pts] = (O ** 2).sum(0) / (O.sum(0) + 1e-6); up = np.maximum(see - old[c.one], 0); L = c.even(up * ss(up, .06, .20), 4)[c.wi] * (old < .97); A = np.zeros((H, W)); hit = np.zeros((H, W), bool)
    for t in c.F[(L[c.F] > .004).any(1)]:
        q = c.u[t] * [W, H]; lo = np.floor(q.min(0)).astype(int) - 1; hi = np.ceil(q.max(0)).astype(int) + 1; X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1) + .5, np.arange(lo[1], hi[1] + 1) + .5); (x0, y0), (x1, y1), (x2, y2) = q; dt = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(dt) < 1e-9: continue
        k0 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / dt; k1 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / dt; k2 = 1 - k0 - k1; ok = (k0 > -.02) & (k1 > -.02) & (k2 > -.02); xi, yi = (X[ok] - .5).astype(int) % W, (Y[ok] - .5).astype(int) % H; A[yi, xi] = np.maximum(A[yi, xi], (k0 * L[t[0]] + k1 * L[t[1]] + k2 * L[t[2]])[ok]); hit[yi, xi] = True
    dist, ix = nd.distance_transform_edt(~hit, return_indices=True); A = np.where(dist < 5, A[tuple(ix)], 0); im[..., 0] = np.clip((R + A) * 255 + .5, 0, 255); Image.fromarray(im).save(out, quality=90, method=6); print('dark points', len(pts), 'lifted', int((L > .1).sum()), 'by up to %.2f' % L.max())
