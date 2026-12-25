// Verglas-le-Haut, the village where the three runs meet: streets cut through deep snow, timber houses, lanterns, smoke, people.
import * as THREE from 'three';
import { U, matte, clamp, lerp, smooth } from './shared.js';
import { Solid, Wall, Box } from './solid.js';
import { Kit, kitMaterial, unpackKit, uLit, CRUST, GLOW } from './kit.js';
// x, z and the way the front looks (degrees), laid out along the streets so that nothing touches
const PLACE = {
  lodge: [[28.9, 3486.4, 262], [-15, 3570.7, 119], [-110.2, 3576.1, 282], [-162.4, 3603.2, 142], [105.4, 3659.4, 226]],
  tower: [[14, 3440.4, 262], [29.4, 3516.2, 261], [44.5, 3614.5, 256], [-20.1, 3500.6, 122], [-1.4, 3613.5, 116], [-160.9, 3506.6, 283], [-104.4, 3595.6, 281], [-58.9, 3675, 278], [-209.5, 3515.4, 143], [-142, 3621.3, 141], [-101.3, 3692.1, 138], [146.7, 3558.7, 225], [92.8, 3674.9, 227], [63.7, 3750.8, 233], [112.5, 3524.4, 85], [-28.3, 3583.5, 114], [-23.1, 3615.8, 111]],
  chalet: [[12.3, 3423.7, 257], [19.3, 3458, 258], [34.3, 3533, 257], [44.3, 3597.6, 253], [-36.6, 3428.8, 125], [-25.1, 3484.4, 126], [-18.1, 3518.8, 125], [-5.2, 3596.2, 122], [.5, 3658.9, 117], [-168.2, 3492.2, 279], [-129.5, 3552.4, 278], [-93.6, 3610, 277], [-64.9, 3660.2, 275], [-225.7, 3493.2, 147], [-201.2, 3531.3, 147], [-176.1, 3570.2, 147], [-134.6, 3637, 145], [-110.8, 3678.3, 143], [-94.3, 3709.2, 141], [155.3, 3544.3, 221], [140.4, 3576, 221], [114.9, 3629.8, 221], [87.5, 3691.7, 224], [70.7, 3735.5, 227], [122.9, 3497.9, 90], [103.3, 3540.1, 89], [83.4, 3582, 89], [70.6, 3609.2, 89], [-25.3, 3598.9, 108]],
  stadel: [[5.6, 3408, 263], [25, 3502.9, 263], [43.8, 3627.2, 257], [-30.4, 3441.7, 119], [4.6, 3671.8, 110], [-179.8, 3480.6, 285], [-155.6, 3518.1, 285], [-89.6, 3623.8, 283], [-215.7, 3502.4, 141], [-165.6, 3580.2, 140], [158.7, 3528.8, 227], [118.8, 3613.4, 227], [58.2, 3762.3, 235], [120.4, 3511.7, 83], [80.8, 3595.6, 83]],
  row: [[39.9, 3574.5, 269], [-28.7, 3461.7, 112], [-12.7, 3541.8, 111], [0, 3635.5, 105], [-143, 3533.4, 293], [-77.8, 3639.4, 290], [-187.6, 3550.2, 133], [-121.3, 3657, 130], [129.3, 3596.5, 235], [77.6, 3713.2, 239], [94.4, 3561.5, 75]],
  church: [[-9.5, 3777.5, 0]], bridge: [[14.2, 3560, 8]],
};
// where a body meets them: x0, x1, z0, z1, height
const BOX = { lodge: [[-9, 9, -7.2, 7.2, 19], [-16.7, -8.6, -7, 4, 11]], tower: [[-5.2, 5.2, -5.2, 5.2, 22]], chalet: [[-5.6, 5.6, -6.1, 6.1, 10.5]], stadel: [[-3.2, 3.2, -3.5, 3.5, 6.5]], row: [[-10.6, 10.6, -4.7, 4.7, 11], [-10.7, 10.7, 6.4, 6.8, 2.8]], church: [[-2.8, 2.8, -2.8, 2.8, 26], [-4.1, 4.1, -14.8, -2.4, 7]], bridge: [[-17.3, -13.3, -2.7, 2.7, 9], [13.3, 17.3, -2.7, 2.7, 9]], gate: [[-13.9, -11.3, -1.3, 1.3, 10], [11.3, 13.9, -1.3, 1.3, 10]] };
const HW = 10.5, ZIN = [3400, 3490, 3440], NOSE = 3797, END = 3800;   // half a street, where each of them has narrowed to that, the end of the island, the end of the walls that never change
const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b); };
const dice = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
/** distance to the nearest and to the second nearest of scattered points: the pattern of broken lumps */
const cell = (x, y, o) => { const i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const u = i + p, v = j + q, dx = u + hash(u, v) - x, dy = v + hash(u + 57, v + 113) - y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } o[0] = Math.sqrt(a); o[1] = Math.sqrt(b); return o; };
const smin = (a, b, k) => { const q = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - q * q * k / 4; }, V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Village {
  constructor(world, bin) { this.w = world; this.models = unpackKit(bin); this.H = []; for (const k in PLACE) for (const [x, z, deg] of PLACE[k]) { const a = deg * Math.PI / 180; this.H.push({ type: k, x, z, ry: a, co: Math.cos(a), si: Math.sin(a) }); } }
  // ---- the plan
  X(r, z) { return this.w.routeX(this.w.routes[r], z); }
  half(r, z) { const q = this.w.routes[r], t = clamp((z - q.z0) / q.dz, 0, q.w.length - 1.001), i = t | 0, W = lerp(q.w[i], q.w[i + 1], t - i) + 1.5; return lerp(W, HW, smooth(ZIN[r] - 115, ZIN[r] - 4, z)); }
  one(r, x, z) { const s = (this.X(r, z + 2) - this.X(r, z - 2)) / 4; return Math.abs(x - this.X(r, z)) / Math.sqrt(1 + s * s) - this.half(r, z); }
  /** metres to the edge of the streets, negative inside them */
  edge(x, z) { const m = smin(smin(this.one(0, x, z), this.one(1, x, z), 7), this.one(2, x, z), 7); return x > this.X(2, z) && x < this.X(0, z) ? smin(m, NOSE - z, 16) : m; }
  near(x, z) { let b = 0, d = 1e9; for (let r = 0; r < 3; r++) { const q = Math.abs(x - this.X(r, z)) - this.half(r, z); if (q < d) { d = q; b = r; } } return b; }
  /** 0 on the open slope, 1 at the gate: how high the walls stand that lead there */
  lead(x, z) { const q = ZIN[this.near(x, z)]; return smooth(q - 108, q - 18, z); }
  /** 0 above the village, 1 in it */
  in(x, z) { return smooth(ZIN[this.near(x, z)] - 25, ZIN[this.near(x, z)] + 30, z); }
  local(o, x, z) { const dx = x - o.x, dz = z - o.z; return [dx * o.co - dz * o.si, dx * o.si + dz * o.co]; }
  out(o, x, z) { const [u, v] = this.local(o, x, z), f = o.foot ||= BOX[o.type].reduce((a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])], [9, -9, 9, -9]), a = Math.max(f[0] - u, 0, u - f[1]), b = Math.max(f[2] - v, 0, v - f[3]); return Math.hypot(a, b); }
  /** no trees and no boulders here */
  clear(x, z) { if (z < 3280 || z > 3860 || x < -330 || x > 260) return false; if (this.edge(x, z) < 3.5 && this.lead(x, z) > .02) return true; for (const o of this.H) if (Math.abs(o.x - x) < 26 && Math.abs(o.z - z) < 26 && this.out(o, x, z) < 3.6) return true; return false; }
  /** changes the height field before anything reads it: beside the streets lies the snow that was never cleared, and every house stands on its own step in the slope */
  sculpt() {
    const w = this.w, h = w.h, n = w.nx, m = w.mask, i0 = (-420 + 1024) >> 1, i1 = (300 + 1024) >> 1, j0 = 3280 >> 1, j1 = 3850 >> 1, out = []; for (const o of this.H) { o.y0 = w.height(o.x, o.z); if (o.type === 'bridge') { o.y = w.height(o.x, o.z) + .15; continue; } o.base = o.y0 + 1.15; const f = BOX[o.type][0][3] + .8, a = w.height(o.x + o.si * f, o.z + o.co * f); o.y = o.base + .32 * (a - o.y0) + .02; }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * 2 - 1024, z = j * 2, k = j * n + i, d = this.edge(x, z), e = this.in(x, z), u = this.lead(x, z); if (u <= 0 || d > 70) continue; const g = k * 4; if (d > .2) m[g] *= 1 - u; else if (d > -1.8) m[g] *= 1 - u * smooth(-1.8, .2, d) * .85; if (e <= 0) continue;
      m[g + 1] *= 1 - e * smooth(60, 25, d); if (d < 2) continue; const lift = 1.5 * smooth(2, 6.4, d) * e * (1 - smooth(3772, 3806, z)) * (1 - smooth(34, 62, d)); let y = h[k] + lift, sw = 0, st = 0;
      for (const o of this.H) { if (o.base === undefined || Math.abs(o.x - x) > 30 || Math.abs(o.z - z) > 30) continue; const q = smooth(6.5, 1.4, this.out(o, x, z)) * smooth(2, 4.6, d); if (q > 0) { sw += q; st += q * (o.base + .32 * (h[k] - o.y0)); } } if (sw) y = lerp(y, st / sw, Math.min(1, sw)); out.push(k, y);
    }
    for (let i = 0; i < out.length; i += 2) h[out[i]] = out[i + 1];
  }
  // ---- walls of cleared snow
  /** the edge of the streets as lines, the street on their left */
  trace() {
    const G = 1.5, x0 = -420, z0 = 3280, nx = 480, nz = 352, f = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) f[j * nx + i] = this.edge(x0 + i * G, z0 + j * G);
    const P = new Map(), N = new Map(), prev = new Set(), E = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]], [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], []];
    const pt = (i, j, e) => { const a = e === 0 ? [i, j, i + 1, j] : e === 1 ? [i + 1, j, i + 1, j + 1] : e === 2 ? [i, j + 1, i + 1, j + 1] : [i, j, i, j + 1], k = `${a[0]},${a[1]},${a[2] - a[0]}`; if (!P.has(k)) { const p = f[a[1] * nx + a[0]], q = f[a[3] * nx + a[2]], t = p / (p - q); P.set(k, [x0 + lerp(a[0], a[2], t) * G, z0 + lerp(a[1], a[3], t) * G]); } return k; };
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = f[j * nx + i] < 0, b = f[j * nx + i + 1] < 0, c = f[(j + 1) * nx + i + 1] < 0, d = f[(j + 1) * nx + i] < 0; for (const [p, q] of E[a | b << 1 | c << 2 | d << 3]) { const s = pt(i, j, p), t = pt(i, j, q); N.set(s, t); prev.add(t); } }
    const L = []; for (const s of N.keys()) if (!prev.has(s)) { const l = []; let k = s; while (k) { l.push(P.get(k)); k = N.get(k); } L.push(l); } return L.map(l => this.even(l.filter(p => p[1] > ZIN[this.near(...p)] - 106 && p[1] < END), .75)).filter(l => l.length > 8);
  }
  /** the same line with a point every `st` metres */
  even(l, st) { const o = [l[0]]; let need = st; for (let i = 1; i < l.length; i++) { let [ax, az] = l[i - 1]; const [bx, bz] = l[i]; let d = Math.hypot(bx - ax, bz - az); if (d > 6) return o; while (d >= need) { const t = need / d; ax += (bx - ax) * t; az += (bz - az) * t; o.push([ax, az]); d -= need; need = st; } need -= d; } return o; }
  /** gives every point of a line its way out of the street, the ground on both sides and the top of the wall */
  wall(l, open = false) {
    const w = this.w; return l.map(([x, z], i) => { const a = l[Math.max(0, i - 2)], b = l[Math.min(l.length - 1, i + 2)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let nx = (b[1] - a[1]) / d, nz = -(b[0] - a[0]) / d; if (!open && this.edge(x + nx, z + nz) < this.edge(x - nx, z - nz) || open && nx * open < 0) { nx = -nx; nz = -nz; }
      const yl = w.height(x - nx * .3, z - nz * .3), yb = w.height(x + nx * 4.3, z + nz * 4.3), u = i * .75, e = open ? 1 : this.lead(x, z), H = (1.75 + .75 * vn(x * .11, z * .11) + .30 * vn(x * .55 + 9, z * .55)) * e; return { x, z, nx, nz, yl, yb, e, top: Math.max(yl + H, Math.min(yb + .28 * e, yl + 3.3)), u }; });
  }
  /** the bank itself. near: broken snow in lumps, as a blower leaves it; far: only its shape */
  geo(W, near) {
    const P = [], I = [], A = [], n = near ? 12 : 5, D = near ? [-.62, -.14, 0, .07, .12, .17, .24, .46, .92, 1.7, 2.8, 4.6] : [-.5, .02, .22, 1.05, 4.6], K = near ? [0, .02, .17, .35, .53, .71, .87, .99, 1.04, 1.03, 0, 0] : [0, .25, .93, 1.05, 0], m = W.length - 1, st = near ? 1 / 3 : 4, c = [0, 0], c2 = [0, 0]; let r = 0;
    for (let i = 0; ; i += st) { const t = Math.min(i, m), i0 = Math.min(m - 1, Math.floor(t)), f = t - i0, a = W[i0], b = W[i0 + 1], l = (k => lerp(a[k], b[k], f)), x0 = l('x'), z0 = l('z'), nx = l('nx'), nz = l('nz'), yl = l('yl'), yb = l('yb'), top = l('top'), u = l('u'), e = l('e'), H = top - yl;
      for (let k = 0; k < n; k++) { let d = D[k], y = k === 0 ? yl - .4 : k === n - 1 ? yb - .3 : D[k] > 2 ? lerp(top, yb, .42) : yl + H * K[k], ao = k === 0 ? .4 : near ? clamp(.62 + .6 * K[k], 0, 1) : .55 + .4 * K[k];
        if (near && k > 0 && k < n - 1) { const v = k < 8 ? y - yl : H + d; cell(u * .85 + 40, v * .95, c); cell(u * 2.3 + 11, v * 2.3 + 5, c2); const big = 1 - Math.min(1, c[0] * 1.25), sm = 1 - Math.min(1, c2[0] * 1.3), gap = smooth(0, .30, c[1] - c[0]) * .75 + smooth(0, .25, c2[1] - c2[0]) * .25, wave = vn(u * .22, v * .3 + 3) - .5; ao *= .52 + .48 * gap; const q = (big * .34 + sm * .11 - .20 + wave * .45) * e;
          if (k < 7) { d -= q * (k === 1 ? .5 : 1); y += (vn(u * 3.1, k * 5.3) - .5) * .12; } else if (k === 7) { d -= q * .7; y += q * .35; } else y += q * (k > 9 ? .3 : .62); }
        P.push(x0 + nx * d, y, z0 + nz * d); A.push(ao); }
      if (r) for (let k = 0; k < n - 1; k++) { const a = (r - 1) * n + k; I.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); } r++; if (i >= m) break; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aO', new THREE.Float32BufferAttribute(A, 1)); if (W[0].nx * (W[1].z - W[0].z) - W[0].nz * (W[1].x - W[0].x) > 0) I.reverse(); g.setIndex(I); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
  /** cut into pieces, each with its near and its far shape. The near one is made when somebody first comes by */
  bank(W, up) { const out = [], N = 32; for (let i = 0; i < W.length - 1; i += N) { const q = W.slice(i, i + N + 1); if (q.length < 2) break; const f = this.geo(q, false); out.push({ W: q, up, f, a: null, c: f.boundingSphere.center, r: f.boundingSphere.radius, clods: this.crumbs(q) }); } return out; }
  /** all far shapes are one mesh; its triangles are listed anew whenever a piece comes near or falls behind */
  sew() { const m = this.farM ||= new THREE.Mesh(new THREE.BufferGeometry(), this.snowM); if (!m.parent) { m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; this.g.add(m); } m.geometry.dispose(); const g = m.geometry = new THREE.BufferGeometry(), n = this.banks.reduce((q, b) => q + b.f.attributes.position.count, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), A = new Float32Array(n); let o = 0, t = 0; for (const b of this.banks) { const k = b.f.attributes; P.set(k.position.array, o * 3); N.set(k.normal.array, o * 3); A.set(k.aO.array, o); b.o = o; o += k.position.count; t += b.f.index.count; } g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aO', new THREE.BufferAttribute(A, 1)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(t), 1).setUsage(THREE.DynamicDrawUsage)); this.farId = null; }
  close(b) { const a = b.a = new THREE.Mesh(this.geo(b.W, true), this.snowM); a.receiveShadow = a.castShadow = true; a.matrixAutoUpdate = false; b.up.add(a); }
  /** what has fallen off lies at the foot */
  crumbs(W) { const L = [], R = dice(W[0].x * 131 + W[0].z * 977 | 0), m = new THREE.Matrix4(), q = new THREE.Quaternion(), E = new THREE.Euler(); for (let i = 0; i < W.length * 1.7; i++) { const a = W[R() * W.length | 0], big = R() ** 3, s = .035 + big * .24, d = -.10 - R() ** 2 * (big > .3 ? .7 : 1.9) - s * .4; if (a.e < .5) continue; const x = a.x + a.nx * d + (R() - .5) * .6, z = a.z + a.nz * d + (R() - .5) * .6, k = [0, 1, 2].map(() => s * (.7 + R() * .6)); L.push(m.compose(V(x, this.w.height(x, z) + s * .22, z), q.setFromEuler(E.set(R() * 6, R() * 6, R() * 6)), V(...k)).clone()); } return L; }
  /** the same line for the physics */
  solid(W) { const o = []; for (let i = 0; i < W.length - 1; i++) { const a = W[i], b = W[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); if (l < .05) continue; o.push(this.S.add(new Wall({ x: a.x, z: a.z, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l, nx: a.nx, nz: a.nz, l, y0: a.top, y1: b.top, b0: a.yb, b1: b.yb }))); } return o; }
  /** keeps a point m metres inside the streets; how far it had to move */
  hold(p, m = 1.1) { let s = 0; if (p.z > END || p.z < 3300 || this.lead(p.x, p.z) < .3) return 0; for (let i = 0; i < 4; i++) { const d = this.edge(p.x, p.z) + m; if (d <= .01) break; const gx = this.edge(p.x + .5, p.z) - this.edge(p.x - .5, p.z), gz = this.edge(p.x, p.z + .5) - this.edge(p.x, p.z - .5), l = Math.hypot(gx, gz) || 1; p.x -= gx / l * d; p.z -= gz / l * d; s += d; } return s; }

  async build(scene, col, nrm) {
    const w = this.w, g = this.g = new THREE.Group(); scene.add(g); this.kit = new Kit(scene, this.models, kitMaterial(col, nrm)); this.kit.loose = kitMaterial(col, nrm, true); this.far = { fence: 260, lamp: 420 };
    this.snowM = matte({}, { key: 'bank', gloss: 0, graze: 1, vertPars: 'attribute float aO; varying float vO; varying vec3 vNw;', vertBegin: `vec3 transformed = position; vO = aO; vNw = normal;
      #ifdef USE_INSTANCING
      vNw = mat3(instanceMatrix) * normal;
      #endif`, fragPars: `varying float vO; varying vec3 vNw; uniform sampler2D uNoise; vec3 nW_; float hg_; ${CRUST}`,
      fragColor: 'nW_ = crust(vRel + cameraPosition, normalize(vNw), .95, hg_); diffuseColor.rgb = mix(vec3(.80, .855, .92), vec3(.905, .925, .95), smoothstep(.35, .60, hg_));', fragNormal: 'normal = normalize(mat3(viewMatrix) * nW_);',
      fragLight: `reflectedLight.indirectDiffuse *= vO * mix(.62, 1.08, smoothstep(.34, .58, hg_)); reflectedLight.directDiffuse *= mix(.80, 1., smoothstep(.36, .50, hg_)); ${GLOW('.9')}` });
    for (const o of this.H) this.kit.put(o.type, o);
    // lumps of snow in one shape, turned and squeezed every which way
    { const q = new THREE.IcosahedronGeometry(1, 2), p = q.attributes.position, c = [0, 0], v = V(0, 0, 0), a = []; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); cell(v.x * 1.3 + v.y * .7 + 9, v.z * 1.3 - v.y * .8 + 4, c); v.multiplyScalar(.72 + .42 * (1 - Math.min(1, c[0]))); p.setXYZ(i, v.x, v.y, v.z); a.push(.8 + .2 * smooth(0, .25, c[1] - c[0])); } q.setAttribute('aO', new THREE.Float32BufferAttribute(a, 1)); q.computeVertexNormals(); const m = this.clods = new THREE.InstancedMesh(q, this.snowM, 1400); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = true; g.add(m); }
    // gates over the streets
    this.H.push(...[0, 1, 2].map(r => { const z = ZIN[r] + 4, x = this.X(r, z), t = (this.X(r, z + 4) - this.X(r, z - 4)) / 8, a = Math.atan(t); return this.kit.put('gate', { x, z, ry: a, co: Math.cos(a), si: Math.sin(a), y: w.height(x, z) + .3 }); }));
    this.lines = this.trace().map(l => this.wall(l)); this.banks = this.lines.flatMap(l => this.bank(l, g)); this.S = new Solid(); for (const l of this.lines) this.solid(l);
    for (const o of this.H) for (const b of BOX[o.type]) this.S.add(new Box({ x: o.x, z: o.z, co: o.co, si: o.si, u0: b[0], u1: b[1], w0: b[2], w1: b[3], y1: o.y + b[4] }));
    this.furnish(); this.kit.build(this.far); w.village = this; w.solid = this.S;
  }
  furnish() {
    // fences and lamps on top of the walls
    const R = dice(7), w = this.w, m = new THREE.Matrix4(); for (const l of this.lines) { let d = 4 + R() * 10, run = 0; for (let i = 0; i + 4 < l.length; i++) { d -= .75; const q = l[i]; if (q.e < .8) continue; if (d <= 0 && run <= 0) { run = 5 + R() * 9 | 0; d = 0; }
      if (run > 0 && i % 3 === 0) { const a = l[i], b = l[Math.min(l.length - 1, i + 3)], o = .75, ax = a.x + a.nx * o, az = a.z + a.nz * o, bx = b.x + b.nx * o, bz = b.z + b.nz * o, L = Math.hypot(bx - ax, bz - az); if (L < 1.2 || L > 3.6) continue; const X = V((bx - ax) / 2.5, (b.top - a.top) / 2.5, (bz - az) / 2.5), Z = V(-(bz - az) / L, 0, (bx - ax) / L); this.kit.put('fence', { x: ax, z: az, y: a.top, m: new THREE.Matrix4().makeBasis(X, V(0, 1, 0), Z).setPosition(ax, a.top - .10, az) }); if (--run === 0) d = 9 + R() * 26; } }
      for (let i = 14 + R() * 16 | 0; i < l.length - 6; i += 34 + R() * 14 | 0) { const q = l[i]; if (q.e < 1) continue; this.kit.put('lamp', { x: q.x + q.nx * 1.25, z: q.z + q.nz * 1.25, y: q.top - .15, ry: Math.atan2(-q.nx, -q.nz) }); } }
  }
  /** the last walls lead to whatever finish has been set up. at(s): where its fence begins on that side */
  funnel(at) {
    if (this.fun) { this.g.remove(this.fun); this.fun.traverse(o => o.geometry?.dispose()); this.banks.length = this.nb; this.funS.forEach(o => this.S.drop(o)); } else this.nb = this.banks.length; this.funS = []; const f = this.fun = new THREE.Group(); this.g.add(f); const E = this.lines.map(l => [l[0], l[l.length - 1]]).flat().filter(p => p.z > END - 3);
    if (E.length) for (const s of [1, -1]) { const p = E.reduce((a, b) => b.x * s > a.x * s ? b : a), q = at(s), t = p.nz / p.nx * -1, L = []; for (let i = 0; i <= 60; i++) { const u = i / 60, h = q[1] - p.z; L.push([lerp(p.x, q[0], u * u * (3 - 2 * u)) + (t * h) * (u - 2 * u * u + u * u * u), p.z + h * u]); } const W = this.wall(this.even(L, .75), s); this.banks.push(...this.bank(W, f)); this.funS.push(...this.solid(W)); }
    this.sew();
  }
  /** at which hour the lamps are lit */
  hour(t) { uLit.value = t.storm ? 1.5 : t.el < 11 ? 1.7 : t.el < 14 ? 1.15 : .40; }
  set quality(k) { if (this.kit) this.kit.q = k; }
  update(cam, f) { const p = cam.position; this.kit.update(cam, this.w.fr, f); this.life?.update(cam); const on = p.z > 2300; this.g.visible = on; if (!on) return; let id = '', fid = ''; this.banks.forEach((b, i) => { const d = Math.hypot(b.c.x - p.x, b.c.y - p.y, b.c.z - p.z) - b.r, near = b.near = d < 46 * this.kit.q; if (near && !b.a) this.close(b); if (b.a) b.a.visible = near; if (near) fid += i + ','; b.lie = d < 34 * this.kit.q; if (b.lie) id += i + ','; });
    if (fid !== this.farId && this.farM) { this.farId = fid; const g = this.farM.geometry, I = g.index.array; let n = 0; for (const b of this.banks) if (!b.near) { const J = b.f.index.array; for (let i = 0; i < J.length; i++) I[n++] = J[i] + b.o; } g.setDrawRange(0, n); g.index.needsUpdate = true; }
    if (id !== this.lieId) { this.lieId = id; const m = this.clods; let n = 0; for (const b of this.banks) if (b.lie) for (const q of b.clods) if (n < m.instanceMatrix.count) m.setMatrixAt(n++, q); m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; } }
}
