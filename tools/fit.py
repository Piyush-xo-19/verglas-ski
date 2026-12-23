"""Last touches to the clothes. iron() takes out places where the simulated cloth runs through itself (bake.py calls it first), tuck_in() keeps the trousers under
the jacket (bake.py calls it once both have their skin weights). On its own this file tucks in the trousers of a skier that is already built:
  python fit.py skier.blend out.blend"""
import bpy, sys, numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree

def edge(m):
    """points on the open edges of a mesh"""
    use = {}
    for f in m.polygons:
        for e in f.edge_keys: use[e] = use.get(e, 0) + 1
    return np.unique([v for e, q in use.items() if q == 1 for v in e])

def iron(o, where, keep=.020, rounds=8, steps=60, back=0.):
    """Smooths the cloth around faces that cross each other, a little wider each round, as long as that helps. where: which points (n x 3) may be touched.
    What is nearer than `keep` metres to an open edge stays, so that hems and cuffs hold their line. back: after each step this much of it is undone at large scale,
    which takes out crumples and leaves the shape"""
    m = o.data; n = len(m.vertices); p = np.array([v.co[:] for v in m.vertices]); F = [tuple(f.vertices) for f in m.polygons]; S = [set(f) for f in F]; E = np.array([e.vertices[:] for e in m.edges]); hit = np.zeros(n, bool); log = []; rim = edge(m)
    T = KDTree(len(rim)); [T.insert(Vector(p[i]), int(i)) for i in rim]; T.balance(); may = where(p) & np.array([T.find(Vector(c))[2] > keep for c in p])
    for r in range(rounds):
        B = BVHTree.FromPolygons([Vector(c) for c in p], F); bad = {q for a, b in B.overlap(B) if a < b and not S[a] & S[b] for q in (a, b)}; now = np.zeros(n, bool); now[[v for f in bad for v in F[f]]] = True; now &= may; log.append(int(now.sum()))
        if not now.any() or (r and log[-1] >= log[-2]): break
        hit |= now; k = hit.astype(float)
        for _ in range(3 + r): np.maximum.at(k, E[:, 0], hit[E[:, 1]]); np.maximum.at(k, E[:, 1], hit[E[:, 0]]); hit = k > 0
        for q in range(steps):
            s, c = np.zeros((n, 3)), np.zeros(n); np.add.at(s, E[:, 0], p[E[:, 1]]); np.add.at(s, E[:, 1], p[E[:, 0]]); np.add.at(c, E[:, 0], 1); np.add.at(c, E[:, 1], 1); w = hit & may; p[w] += (s[w] / c[w, None] - p[w]) * (-back if back and q % 2 else .6)
    for i in np.nonzero(hit & may)[0]: m.vertices[int(i)].co = Vector(p[i])
    m.update(); print('ironed', o.name, 'points on crossing faces per round', log, 'moved', int((hit & may).sum()))

def tuck_in(pants, jacket, lo=.012, hi=.065, deep=.020):
    """Where the jacket covers the trousers they are drawn in by up to `deep` metres and follow the bones of the jacket above them, so they stay inside when the hips bend.
    lo, hi: distance from the hem at which this starts and at which it is complete"""
    P, J = pants.data, jacket.data; n = len(P.vertices); co = lambda m: np.array([v.co[:] for v in m.vertices]); p, j = co(P), co(J); nr = np.array([v.normal[:] for v in P.vertices])
    # the hem: the lowest open edge around the hips
    rim = edge(J); top = p[:, 2].max(); rim = rim[(np.abs(j[rim, 0]) < .30) & (j[rim, 2] < top + .02)]
    T = KDTree(len(rim)); [T.insert(Vector(j[i]), int(i)) for i in rim]; T.balance(); A = KDTree(len(j)); [A.insert(Vector(c), i) for i, c in enumerate(j)]; A.balance()
    B = BVHTree.FromPolygons([Vector(c) for c in j], [tuple(f.vertices) for f in J.polygons]); axis = p[p[:, 2] > top - .06][:, :2].mean(0); k = np.zeros(n)
    for i in range(n):
        if p[i, 2] < j[rim, 2].min(): continue
        q = Vector(p[i]); out = Vector((p[i, 0] - axis[0], p[i, 1] - axis[1], 0)).normalized()
        if any(B.ray_cast(q - d * .01, d, .14)[0] is not None for d in (Vector(nr[i]), out)): t = min(max((T.find(q)[2] - lo) / (hi - lo), 0), 1); k[i] = t * t * (3 - 2 * t)
    # even out single vertices that the rays judged differently from their neighbours
    E = np.array([e.vertices[:] for e in P.edges])
    for _ in range(6): s, c = k.copy(), np.ones(n); np.add.at(s, E[:, 0], k[E[:, 1]]); np.add.at(s, E[:, 1], k[E[:, 0]]); np.add.at(c, E[:, 0], 1); np.add.at(c, E[:, 1], 1); k = s / c
    name = lambda o: {g.index: g.name for g in o.vertex_groups}; gp, gj = name(pants), name(jacket)
    for i in np.nonzero(k > .01)[0]:
        i = int(i); w = {gp[g.group]: g.weight * (1 - k[i]) for g in P.vertices[i].groups}; near = A.find_n(Vector(p[i]), 6); s = sum(1 / (d + .004) for _, _, d in near)
        for _, q, d in near:
            for g in J.vertices[q].groups: b = gj[g.group]; w[b] = w.get(b, 0) + g.weight * k[i] / (d + .004) / s
        w = sorted(w.items(), key=lambda x: -x[1])[:4]; s = sum(x[1] for x in w)
        for g in list(P.vertices[i].groups): pants.vertex_groups[g.group].remove([i])
        for b, x in w: (pants.vertex_groups.get(b) or pants.vertex_groups.new(name=b)).add([i], x / s, 'REPLACE')
        P.vertices[i].co = Vector(p[i] - nr[i] * deep * k[i])
    P.update(); print('tucked in', int((k > .01).sum()), 'of', n, 'fully', int((k > .95).sum()), 'hem', len(rim), 'z %.3f..%.3f' % (j[rim, 2].min(), j[rim, 2].max())); return k

if __name__ == '__main__':
    bpy.ops.wm.open_mainfile(filepath=sys.argv[1]); O = bpy.data.objects; tuck_in(O['S_Pants'], O['S_Jacket']); bpy.ops.wm.save_as_mainfile(filepath=sys.argv[2])
