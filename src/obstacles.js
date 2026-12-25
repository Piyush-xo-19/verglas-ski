// What stands and lies in the way on a free ride: straw that bursts, trees brought down by the wind, beams to duck under, ice, a roof to jump from, timber galleries, a bridge of rock. A race is ridden on a clear course.
import * as THREE from 'three';
import { U, clamp, lerp, smooth } from './shared.js';
import { Box } from './solid.js';
import { Kit } from './kit.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), G = { x: 0, z: 0 }, UP = V(0, 1, 0), D2 = Math.PI / 180;
const dice = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const smax = (a, b, k) => { const q = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + q * q * k / 4; };
// how low and how high the body reaches: a tuck makes it short
const feet = s => s.c.y - (s.mode === 'ground' ? s.leg : .80), head = s => s.c.y + lerp(.82, .48, s.tuck) - (s.mode === 'ground' ? (1 - Math.cos(s.phi)) * 1.5 : 0);   // whoever leans into a turn is lower as well
const frame = o => { o.co = Math.cos(o.ry); o.si = Math.sin(o.ry); return o; }, L0 = [0, 0], local = (o, x, z) => { const dx = x - o.x, dz = z - o.z; L0[0] = dx * o.co - dz * o.si; L0[1] = dx * o.si + dz * o.co; return L0; };
const box = (o, u0, u1, w0, w1, m = 1) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const u of [u0, u1]) for (const w of [w0, w1]) { const x = o.x + u * o.co + w * o.si, z = o.z - u * o.si + w * o.co; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } o.x0 = a - m; o.x1 = b + m; o.z0 = c - m; o.z1 = d + m; };

/** a trunk or a beam from a to b: duck under it, jump over it, or meet it */
export class Bar {
  constructor(o) { Object.assign(this, { r0: .3, r1: .3, why: 'beam' }, o); const { a, b } = this, m = 1.6; this.x0 = Math.min(a.x, b.x) - m; this.x1 = Math.max(a.x, b.x) + m; this.z0 = Math.min(a.z, b.z) - m; this.z1 = Math.max(a.z, b.z) + m; const dx = b.x - a.x, dz = b.z - a.z; this.L = Math.hypot(dx, dz); this.tx = dx / this.L; this.tz = dz / this.L; this.sd = 0; }
  reset() { this.sd = 0; }
  touch(s) {
    const c = s.c, a = this.a, px = c.x - a.x, pz = c.z - a.z, u = px * this.tx + pz * this.tz, e = px * this.tz - pz * this.tx; if (u < -.3 || u > this.L + .3) { this.sd = 0; return; }
    const t = clamp(u / this.L, 0, 1), y = lerp(a.y, this.b.y, t), r = lerp(this.r0, this.r1, t), lo = feet(s), hi = head(s), sd = e < 0 ? -1 : 1, was = this.sd; this.sd = sd;
    if (was && was !== sd) { if (lo > y) s.emit('pass', { o: this, over: 1, gap: lo - y - r }); else if (hi < y) s.emit('pass', { o: this, over: 0, gap: y - r - hi }); }
    if (this.bush && Math.abs(e) < 2) bough(this, s, u, e, y); if (Math.abs(e) > r + .24 || lo > y + r || hi < y - r || s.invuln) return; const nx = this.tz * sd, nz = -this.tx * sd, v = s.v, vn = -(v.x * nx + v.z * nz), cut = y + r - lo;
    if (cut < .24) { c.y += cut; if (s.mode === 'ground') { if (vn > 2) { s.bal -= .22; s.emit('bump', 2.5); } } v.y = Math.max(v.y, 0); if (s.bal <= 0) s.crash(this.why); return; }   // the skis knock against it and ride over
    s.strike(nx, nz, 1, 1 + r + .24 - Math.abs(e), this.why, null, 0);
  }
  push(q, r) { const { a, b } = this, p = q.p, u = clamp(((p.x - a.x) * this.tx + (p.z - a.z) * this.tz) / this.L, 0, 1), dx = p.x - lerp(a.x, b.x, u), dy = p.y - lerp(a.y, b.y, u), dz = p.z - lerp(a.z, b.z, u), d = Math.hypot(dx, dy, dz) || 1, m = lerp(this.r0, this.r1, u) + r - d; if (m <= 0) return 0; p.x += dx / d * m; p.y += dy / d * m; p.z += dz / d * m; return 1; }
}
/** the crown that a fallen spruce still carries, from u metres along its trunk to the tip: branches brake and whip, as those of a standing tree do */
const bough = (o, s, u, e, y) => { const k = (u - o.bush) / (o.L - o.bush); if (k < -.05 || k > 1.05) return; const R = 1.75 - 1.35 * clamp(k, 0, 1), d = Math.hypot(e, Math.max(0, feet(s) - y)); if (d > R || s.invuln) return; const q = smooth(R, R * .45, d) * .8, v = s.speed; if (v < 1) return; s.v.multiplyScalar(Math.exp(-(1 / 240) * q * (1.2 + .30 * v))); s.bal -= (1 / 240) * q * v * .5 * smooth(3, 8, v); if (s.brush < .3) s.emit('brush', { x: s.c.x, z: s.c.z }); s.brush = 1; };
/** something upright and round. taper: how much thinner it is at the top. Passing it closely at speed is noticed */
export class Round {
  constructor(o) { Object.assign(this, { why: 'barrier', taper: 0, soft: 0 }, o); const m = this.r + 2; this.x0 = this.x - m; this.x1 = this.x + m; this.z0 = this.z - m; this.z1 = this.z + m; this.hot = 0; }
  reset() { this.hot = 0; }
  touch(s) {
    const c = s.c, dx = c.x - this.x, dz = c.z - this.z, d = Math.hypot(dx, dz), h = c.y - .5 - this.y0; if (feet(s) > this.y1) return; const r = this.r * (1 - this.taper * clamp(h / (this.y1 - this.y0), 0, 1)) + .33;
    if (d < r) { if (!s.invuln) s.strike(dx, dz, d, r, this.why, null, this.soft); return; } if (this.close && d < r + .8 && !this.hot && s.speed > 13) { this.hot = 1; s.emit('near', { d: d - r, s: s.speed }); }
  }
  push(q, r) { if (q.p.y > this.y1 || q.p.y < this.y0 - 2) return 0; const dx = q.p.x - this.x, dz = q.p.z - this.z, d = Math.hypot(dx, dz) || 1, m = this.r * (1 - this.taper * .5) + r - d; if (m <= 0) return 0; q.p.x += dx / d * m; q.p.z += dz / d * m; return 1; }
}
/** gives way at speed and costs a little of it, and some balance */
export class Burst {
  constructor(o) { Object.assign(this, { keep: .94, cost: .2, y0: -1 }, o); box(this, -this.hu, this.hu, -this.hw, this.hw); }
  touch(s) {
    if (s.invuln || feet(s) > this.y1 || s.c.y + .6 < this.y - 1) return; const [u, w] = local(this, s.c.x, s.c.z), a = this.hu + .32 - Math.abs(u), b = this.hw + .32 - Math.abs(w); if (a <= 0 || b <= 0) return; const v = s.speed;
    if (v < 4) { const p = a < b ? Math.sign(u) : 0, q = p ? 0 : Math.sign(w) || 1; return s.strike(p * this.co + q * this.si, -p * this.si + q * this.co, 1, 1 + Math.min(a, b), 'barrier', null, 9); }
    this.on = false; if (this.item) this.item.on = false; const low = clamp((this.y1 - feet(s)) / .8, .3, 1), cost = this.cost * low * clamp(v / 20, .5, 1.35); s.v.multiplyScalar(lerp(1, this.keep, low)); s.bal -= cost; s.emit('burst', { o: this, v: s.v, s: v }); if (s.bal <= 0) { s.emit('hit', { vn: v * .4, why: 'barrier' }); s.crash('barrier'); }
  }
  /** a tumbling body breaks it as well */
  push(q, r) { const p = q.p; if (p.y > this.y1 || p.y < this.y - 1) return 0; const [u, w] = local(this, p.x, p.z); if (Math.abs(u) > this.hu + r || Math.abs(w) > this.hw + r || !this.bust || q.v.length() < 4) return 0; this.bust(this, q.v); return 1; }
}
/** a heap of snow, or a roof: heights on a turned grid that carry a skier */
export class Field {
  constructor(o) { Object.assign(this, o); box(this, this.u0, this.u0 + (this.nu - 1) * this.st, this.w0, this.w0 + (this.nw - 1) * this.st, 0); }
  top(x, z, g) {
    const [u, w] = local(this, x, z), a = (u - this.u0) / this.st, b = (w - this.w0) / this.st; if (a < 0 || b < 0 || a >= this.nu - 1 || b >= this.nw - 1) return -1e9; const i = a | 0, j = b | 0, p = a - i, q = b - j, H = this.H, k = j * this.nu + i, h0 = H[k], h1 = H[k + 1], h2 = H[k + this.nu], h3 = H[k + this.nu + 1], h = (h0 * (1 - p) + h1 * p) * (1 - q) + (h2 * (1 - p) + h3 * p) * q;
    if (!(h > -1e8)) return -1e9; const du = ((h1 - h0) * (1 - q) + (h3 - h2) * q) / this.st, dw = ((h2 - h0) * (1 - p) + (h3 - h1) * p) / this.st; g.x = du * this.co + dw * this.si; g.z = -du * this.si + dw * this.co; return h;
  }
  touch() { } push() { return 0; }
}
/** a line across the way: whoever crosses it between two heights has done something */
export class Line {
  constructor(o) { Object.assign(this, o); box(this, -this.hu, this.hu, -.5, .5); this.sd = 0; }
  reset() { this.sd = 0; }
  touch(s) { const [u, w] = local(this, s.c.x, s.c.z); if (Math.abs(u) > this.hu) { this.sd = 0; return; } const d = w < 0 ? -1 : 1, was = this.sd; this.sd = d; if (was < 0 && d > 0 && s.c.y > this.y0 && s.c.y < this.y1) s.emit('pass', { o: this }); }
  push() { return 0; }
}
const PX = [-13.5, -11.5, -9.5, -7.5, -5.6, -3, 0, 3, 5.2, 6.2, 6.62], PH = [-1.3, .1, 1.9, 3.95, 5.9, 6.28, 6.02, 5.72, 5.46, 5.25, 4.98];   // the snow over a gallery, from the hill to the eaves
/** a timber gallery: ride through it, over it, or into it. Its frame has the wall at u = -5 and the posts at u = 5; Y: height of the ground at every post */
export class Gallery {
  constructor(o) { Object.assign(this, o); this.L = (this.Y.length - 1) * 4; box(this, -13.6, 6.7, 0, this.L); this.pu = 0; this.in = 0; }
  reset() { this.pu = this.in = 0; }
  gy(w) { const t = clamp(w / 4, 0, this.Y.length - 1.001), i = t | 0; return lerp(this.Y[i], this.Y[i + 1], t - i); }
  top(x, z, g) { const [u, w] = local(this, x, z); if (w < -.4 || w > this.L + .4 || u <= PX[0] || u >= PX[10]) return -1e9; let i = 0; while (u > PX[i + 1]) i++; const k = (PH[i + 1] - PH[i]) / (PX[i + 1] - PX[i]), m = this.gy(w), q = (this.gy(w + 1) - this.gy(w - 1)) / 2; g.x = k * this.co + q * this.si; g.z = -k * this.si + q * this.co; return m + PH[i] + k * (u - PX[i]); }
  touch(s) {
    const c = s.c, v = s.v, [u, w] = local(this, c.x, c.z), n = this.pu; this.pu = u; if (w < -.5 || w > this.L + .5 || u < PX[0] || u > PX[10]) { if (this.in && Math.abs(u) < 5) s.emit('pass', { o: this, over: this.in === 2 ? 1 : 0 }); this.in = 0; return; }
    let i = 0; while (u > PX[i + 1]) i++; const y = this.gy(w), t = y + lerp(PH[i], PH[i + 1], (u - PX[i]) / (PX[i + 1] - PX[i])), end = Math.min(w + .5, this.L + .5 - w) < .9, f = w < this.L / 2 ? -1 : 1; if (feet(s) > t - .6) { this.in = 2; return; } if (s.invuln) return;
    if (u < -4.75) { if (end) return s.strike(f * this.si, f * this.co, 1, 1.2, 'wall', null, 2); if (n >= -4.9 || u > -6.5) s.strike(this.co, -this.si, 1, 1 - 4.75 - u, 'house', null, 0); return; }
    this.in ||= 1; const roof = y + 5.5 - (u + 5) * .1 - .72, hi = head(s); if (hi > roof) { if (end && !(w > 0 && w < this.L)) return s.strike(f * this.si, f * this.co, 1, 1.2, 'beam', null, 2); c.y -= hi - roof; const q = (this.gy(w + 1) - this.gy(w - 1)) / 2 * (v.x * this.si + v.z * this.co); if (v.y > q) { if (v.y - q > 1) s.emit('bump', v.y - q); v.y = q; } }
    if (Math.abs(u - 5.02) < .40 && feet(s) < y + 1.25) { const d = n < 5.02 ? -1 : 1; s.strike(d * this.co, -d * this.si, 1, 1.40 - Math.abs(u - 5.02), 'barrier', null, 2.5); }
  }
  /** a camera that looks into it from outside comes in under the roof */
  ray(f, p) { const [u0, w0] = local(this, f.x, f.z); if (Math.abs(u0) > 5 || w0 < 0 || w0 > this.L || f.y > this.gy(w0) + 4.6) return 1; const [u1, w1] = local(this, p.x, p.z); let k = 1; for (let t = .1; t <= 1; t += .1) { const u = lerp(u0, u1, t), w = lerp(w0, w1, t), y = lerp(f.y, p.y, t); if (w < -.8 || w > this.L + .8) break; if (u < -4.4 || y > this.gy(w) + 4.35 - (u + 5) * .1) { k = t - .1; break; } } return Math.max(.05, k); }
  push(q, r) { const p = q.p, [u, w] = local(this, p.x, p.z); if (w < 0 || w > this.L || u < -7 || u > 5.4 || p.y > this.gy(w) + 5) return 0; if (u < -4.9 + r) { const d = -4.9 + r - u; p.x += this.co * d; p.z -= this.si * d; return 1; } if (u > 4.9 - r && p.y < this.gy(w) + 1.2) { const d = 4.9 - r - u; p.x += this.co * d; p.z -= this.si * d; return 1; } return 0; }
}

// ---------- the course. Each line: kind, metres down the run, metres left (+) or right (-) of its middle, then what the kind asks for
const PLAN = [[
  // Crown Line: straw, a windfall, snow guns, a barn, ice, the long gallery, timber
  ['stack', 548, 7], ['stack', 566, -8, 12], ['bale', 566, -3.6, 40], ['stack', 586, 4, -8], ['bale', 588, 10, 15], ['stack', 606, -5, 6], ['bale', 616, 9, -30], ['stack', 628, 10, 10], ['stack', 646, -1, -5], ['bale', 650, -10, 70],
  ['tree', 762, -13, 1, 6], ['fence', 850, -19, -4], ['fence', 878, 3, 18],
  ['cannon', 1142, -17, 28], ['whale', 1172, -7, 1.9], ['cannon', 1186, 18, -34], ['whale', 1206, 6, 2.2], ['whale', 1238, -4, 2.1],
  ['fence', 1452, -21, -3.5], ['fence', 1452, 3, 20.5], ['duck', 1512, -9], ['stack', 1514, 6, 6], ['spikes', 1580, 3, 1.1], ['spikes', 1596, -8, 1], ['spikes', 1612, 9, 1.2], ['barn', 1748, 3],
  ['pillar', 2282, 8, 1], ['pillar', 2296, -9, 1.15], ['pillar', 2312, 0, .9], ['spikes', 2318, 13, 1], ['pillar', 2330, -14, 1], ['pillar', 2338, 11, 1.2], ['spikes', 2346, -4, 1.2], ['pillar', 2360, 4, 1.05], ['pillar', 2372, -8, .9], ['spikes', 2384, 13, 1],
  ['gallery', 2500, 9, 12, -1], ['stack', 2540, -9, 0], ['tree', 2664, 14, -1, -5], ['bale', 2668, -12, 20], ['pile', 2826, -3], ['sledge', 2880, 9, 24], ['stack', 2934, -8, 10], ['stack', 2950, 5, -12], ['duck', 3250, 6], ['fence', 3256, -20, -3],
  ['stack', 3444, 4.5, 8], ['barrel', 3492, -7], ['barrel', 3493, -6], ['sledge', 3528, 5, -20], ['stack', 3588, -5, 12], ['barrel', 3640, 7.4], ['barrel', 3641.4, 6.6], ['barrel', 3642, 7.8], ['stack', 3690, -3, -10]], [
  // Widow Couloir: rock and ice
  ['fence', 322, -15, 0], ['tree', 428, 11, -1, 4], ['arch', 752, 0, 1.22], ['crag', 800, 19, .9, 40], ['spikes', 824, -4, 1], ['spikes', 836, 6, 1.1], ['whale', 1068, -4, 1.7], ['whale', 1096, 5, 1.9], ['pillar', 1190, 7, .9], ['pillar', 1206, -7, 1], ['spikes', 1222, 1, 1.1],
  ['gallery', 1402, 0, 15, 1], ['pillar', 1560, 10, 1.1], ['spikes', 1568, -2, 1.2], ['pillar', 1582, -9, 1], ['pillar', 1596, 5, .9], ['spikes', 1610, -4, 1.1], ['pillar', 1622, 9, 1.1], ['pillar', 1640, -6, 1.1], ['fence', 1738, -12.5, 0], ['fence', 1738, 5.5, 13],
  ['tree', 2066, 12, -1, 8], ['tree', 2112, -13, 1, -6], ['whale', 2262, 4, 2], ['whale', 2292, -6, 2.1], ['pillar', 2404, -9, 1], ['pillar', 2416, 3, 1.15], ['spikes', 2424, -3, 1], ['pillar', 2436, 11, .95], ['pillar', 2452, -7, 1.1], ['duck', 2570, 0], ['crag', 2690, 15, .8, 10], ['crag', 2704, -14, .9, 200], ['stack', 2700, 1, 0], ['pile', 2786, 4],
  ['stack', 3178, 6, 10], ['stack', 3196, -7, -10], ['bale', 3198, 2, 30], ['duck', 3262, -5], ['stack', 3444, -4, 10], ['barrel', 3500, 6], ['barrel', 3501, 7], ['sledge', 3570, -4, 160], ['stack', 3660, 4, -8]], [
  // Larch Run: farms and forest
  ['fence', 428, -18, 4], ['fence', 462, -3, 19], ['fence', 496, -18, 4], ['tree', 640, -14, 1, 6], ['tree', 700, 14, -1, 6], ['pile', 826, 3], ['barn', 1180, 0], ['stack', 1322, 7, 8], ['stack', 1338, -7, -8], ['bale', 1340, 0, 30], ['stack', 1356, 3, 12], ['bale', 1362, -9, 10], ['stack', 1378, -4, 0], ['stack', 1394, 9, -12], ['duck', 1446, 2],
  ['snag', 1622, 7], ['snag', 1634, -6], ['snag', 1648, 2], ['snag', 1660, -10], ['snag', 1668, 10], ['snag', 1682, -2], ['fence', 1794, -16, -6], ['fence', 1794, 0, 17.5], ['sledge', 1826, 4, 30], ['fence', 1862, -15, 2], ['stack', 1866, 9, 6],
  ['tree', 2300, 13, -1, 6], ['tree', 2350, -13, 1, 6], ['tree', 2404, 12, -1, -4], ['whale', 2494, -4, 1.9], ['whale', 2522, 5, 2.1], ['duck', 2624, -4], ['stack', 2700, 6, 10], ['stack', 2716, -6, -6], ['pile', 2826, -2], ['fence', 2890, -17, 3], ['fence', 2890, 9, 19], ['stack', 3150, 8, 10], ['stack', 3166, -7, 0], ['bale', 3168, 1, 45], ['tree', 3226, 15, -1, 6],
  ['stack', 3480, 4, 12], ['sledge', 3540, -4, 150], ['barrel', 3600, 6], ['barrel', 3601, 7], ['stack', 3668, -4, 6]]];
const WIDE = { barn: 15, gallery: 15, tree: 8, duck: 6.5, arch: 9, crag: 5, pillar: 3, whale: 9, pile: 9, cannon: 4, snag: 3 };

export class Obstacles {
  /** v: the village, whose kit and whose grid of solid things it shares */
  constructor(v) { this.v = v; this.w = v.w; this.all = []; this.fields = []; this.items = []; this.guns = []; this.fell = []; this.R = dice(77); this.bust = (o, v) => this.onbust?.(o, v); }
  X(r, z) { return this.w.routeX(this.w.routes[r], z); }
  at(r, z, d = 0) { const t = (this.X(r, z + 4) - this.X(r, z - 4)) / 8, l = Math.hypot(1, t); return { x: this.X(r, z) + d / l, z: z - d * t / l, ry: Math.atan(t) }; }
  /** nothing may grow here */
  clear(x, z) {
    if (!this.C) { this.C = []; PLAN.forEach((P, r) => { for (const [k, q, d, n] of P) { const R = WIDE[k]; if (!R) continue; const put = (a, b, c = R) => { const p = this.at(r, a, b); this.C.push([p.x, p.z, c]); }; if (k === 'arch') { put(q, d + 16.5 * n); put(q, d - 16.5 * n); } else if (k === 'gallery') for (let i = 0; i <= n; i += 3) put(q + i * 4, d - 3); else if (k === 'barn') { put(q, d); put(q - 16, d, 12); } else if (k === 'tree') { put(q, d, 4); put(q, d + n * 7); } else put(q, d); } }); }
    for (const c of this.C) if ((c[0] - x) ** 2 + (c[1] - z) ** 2 < c[2] * c[2]) return true; return false;
  }
  build(scene, forest) {
    const rockM = forest.rockM, v = this.v, w = this.w, S = this.S = v.S, kit = this.kit = v.kit; this.g = new THREE.Group(); scene.add(this.g); this.rock = new Kit(scene, v.models, rockM); S.yr = -1e9;
    PLAN.forEach((P, r) => { this.r = r; for (const [k, z, d, ...a] of P) { this.zn = z; this.dn = d; this[k](this.at(r, z, d), ...a); } }); this.gun(); this.yards(); kit.build({ bale: 520, barrel: 300, rail: 420, spikes: 420, sledge: 420, rack: 240, bench: 200, wood: 260 }); this.rock.build(); this.bits = new Bits(this.g, v.models, kit); this.crowns(forest); this.set('free');
  }
  // ---- helpers for putting things down
  h(x, z) { return this.w.height(x, z); }
  add(o) { o.on = true; o.id = this.all.length; o.haz = !(o instanceof Field || o instanceof Line); this.all.push(o); this.S.add(o); return o; }
  put(k, o, kit = this.kit) { const i = kit.put(k, o); i.r0 = this.r; this.items.push(i); return i; }
  /** turned with the slope it lies on. lean: how much of the slope it follows down the hill */
  lie(f, turn = 0, s = 1, lift = 0) { const { x, z } = f, ry = f.ry + turn, e = 1, sx = (this.h(x + e, z) - this.h(x - e, z)) / 2, sz = (this.h(x, z + e) - this.h(x, z - e)) / 2, n = V(-sx, 1, -sz).normalize(), Z = V(Math.sin(ry), 0, Math.cos(ry)); Z.addScaledVector(n, -Z.dot(n)).normalize(); const X = V().crossVectors(n, Z); return new THREE.Matrix4().makeBasis(X.multiplyScalar(s), n.multiplyScalar(s), Z.multiplyScalar(s)).setPosition(x, this.h(x, z) + lift, z); }
  burst(k, f, turn, o, s = 1) { const y = this.h(f.x, f.z), item = this.put(k, { x: f.x, z: f.z, y, m: this.lie(f, turn, s, -.03) }), b = this.add(new Burst({ ...frame({ x: f.x, z: f.z, ry: f.ry + turn }), ...o, y, y1: y + o.h, item, type: k, bust: this.bust })); return b; }
  snow(f, u0, u1, w0, w1, st, want, skin = () => true) {
    const nu = Math.round((u1 - u0) / st) + 1, nw = Math.round((w1 - w0) / st) + 1, H = new Float32Array(nu * nw), Gd = new Float32Array(nu * nw), P = new Float32Array(nu * nw * 3), I = []; for (let j = 0; j < nw; j++) for (let i = 0; i < nu; i++) { const u = u0 + i * st, q = w0 + j * st, x = f.x + u * f.co + q * f.si, z = f.z - u * f.si + q * f.co, g = this.h(x, z), k = j * nu + i, h = want(u, q, g); H[k] = h; Gd[k] = g; P.set([x, h > -1e8 ? h : g, z], k * 3); }
    for (let j = 0; j < nw - 1; j++) for (let i = 0; i < nu - 1; i++) { const a = j * nu + i, b = a + 1, c = a + nu, d = c + 1; if (![a, b, c, d].every(k => H[k] > -1e8) || !skin(u0 + (i + .5) * st, w0 + (j + .5) * st) || ![a, b, c, d].some(k => H[k] > Gd[k] - .02)) continue; I.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.w.heapM); m.receiveShadow = m.castShadow = true; m.matrixAutoUpdate = false; this.g.add(m); this.fields.push(m); m.r0 = this.r; const F = this.add(new Field({ x: f.x, z: f.z, co: f.co, si: f.si, u0, w0, nu, nw, st, H })); return F;
  }
  // ---- the kinds
  bale(f, t = 0) { this.burst('bale', f, t * D2, { hu: .65, hw: .35, h: .62, keep: .965, cost: .13, kind: 'straw', name: 'Straw burst', pts: 40 }); }
  stack(f, t = 0) { this.burst('stack', f, t * D2, { hu: 2.0, hw: .38, h: 1.22, keep: .92, cost: .30, kind: 'straw', name: 'Straw burst', pts: 80 }); }
  barrel(f) { this.burst('barrel', f, this.R() * 6, { hu: .34, hw: .34, h: .86, keep: .97, cost: .16, kind: 'wood', name: 'Barrel', pts: 50 }); }
  sledge(f, t = 0) { this.burst('sledge', f, t * D2, { hu: .62, hw: 1.35, h: 1.6, keep: .88, cost: .38, kind: 'straw', name: 'Hay sledge', pts: 120 }); }
  spikes(f, s = 1) { this.burst('spikes', f, this.R() * 6, { hu: .9 * s, hw: .75 * s, h: 1.1 * s, keep: .93, cost: .30, kind: 'ice', name: 'Ice breaker', pts: 90 }, s); }
  fence(f, d1) { const p = this.PL ??= 0, r = this.r, z = this.zn, d0 = (f.x - this.X(r, z)) * Math.hypot(1, Math.tan(f.ry)), n = Math.round((d1 - d0) / 2.5); for (let i = 0; i < n; i++) { const a = this.at(r, z, d0 + i * 2.5), b = this.at(r, z, d0 + (i + 1) * 2.5), ya = this.h(a.x, a.z), yb = this.h(b.x, b.z), X = V(b.x - a.x, yb - ya, b.z - a.z).multiplyScalar(1 / 2.5), Z = V(-(b.z - a.z), 0, b.x - a.x).normalize(), item = this.put('rail', { x: a.x, z: a.z, y: ya, m: new THREE.Matrix4().makeBasis(X, UP, Z).setPosition(a.x, ya - .04, a.z) }), y = (ya + yb) / 2; this.add(new Burst({ ...frame({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, ry: f.ry }), hu: 1.25, hw: .1, y, y1: y + 1.02, keep: .95, cost: .22, kind: 'wood', name: 'Through the fence', pts: 70, item, type: 'rail', bust: this.bust })); } }
  pillar(f, s = 1) { const y = this.h(f.x, f.z); this.put('pillar', { x: f.x, z: f.z, y: y - .1, ry: this.R() * 6, s }); this.add(new Round({ x: f.x, z: f.z, r: .95 * s, y0: y, y1: y + 4 * s, taper: .72, why: 'ice', close: 1 })); }
  snag(f) { const y = this.h(f.x, f.z); this.put('snag', { x: f.x, z: f.z, y, ry: this.R() * 6 }); this.add(new Round({ x: f.x, z: f.z, r: .42, y0: y, y1: y + 2.5, why: 'tree', close: 1 })); return y; }
  /** a snapped spruce: the stump, and the trunk that still hangs on it. side: where it fell, lean: metres down (+) or up the hill */
  tree(f, side, lean = 0) {
    const y = this.snag(f), a = V(f.x, y + 2.34, f.z), c = Math.cos(f.ry), s = Math.sin(f.ry), l = Math.sqrt(12.7 ** 2 - lean * lean), ex = f.x + side * l * c + lean * s, ez = f.z - side * l * s + lean * c, b = V(ex, this.h(ex, ez) + .10, ez); const X = V().subVectors(b, a).divideScalar(13); X.setLength(Math.max(.9, X.length())); const Z = V().crossVectors(X, UP).normalize(), Y = V().crossVectors(Z, X).normalize();
    this.put('trunk', { x: a.x, z: a.z, y: a.y, m: new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a) }); this.add(new Bar({ a, b, r0: .31, r1: .12, name: ['Under the spruce', 'Over the spruce'], pts: 150, bush: 4.7 })); this.fell.push([a.clone(), X.clone(), Y.clone(), Z.clone()]);
  }
  /** the branches of the fallen trees are those of the forest's own spruces, without the first whorls, so that one sees where there is room to duck through */
  crowns(forest) {
    const n = this.fell.length; this.crown = []; if (!forest.G || !n) return; for (const l of [0, 1]) {
      const g = forest.G[`T1_${l}`].Foliage, p = g.attributes.position, ix = g.index, N = ix ? ix.count : p.count, I = []; for (let i = 0; i < N; i += 3) { const t = [0, 1, 2].map(k => ix ? ix.getX(i + k) : i + k); const y = Math.min(...t.map(k => p.getY(k))), n = Math.sin(Math.floor(Math.atan2(p.getZ(t[0]), p.getX(t[0])) / .55) * 12.99 + Math.floor(y / .42) * 78.2) * 4375.5; if (y > 3.5 + 3 * (n - Math.floor(n))) I.push(...t); } const q = new THREE.BufferGeometry(), P = p.clone(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); for (let i = 0; i < P.count; i++) { const k = .42 + .55 * smooth(3.6, 7.4, P.getY(i)); P.setX(i, P.getX(i) * k); P.setZ(i, P.getZ(i) * k); } q.setAttribute('position', P); q.setIndex(I);
      const m = new THREE.InstancedMesh(q, forest.fol, n); m.customDepthMaterial = forest.sh[1][0].customDepthMaterial; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.g.add(m); this.crown.push(m); }
    this.fell = this.fell.map(([a, X, Y, Z], i) => { const c = Math.cos(i * 2.4), s = Math.sin(i * 2.4), k = X.length() * 13 / 12.6, x = X.clone().normalize(), y = Y.clone(), z = Z.clone(); return new THREE.Matrix4().makeBasis(y.clone().multiplyScalar(c).addScaledVector(z, s).multiplyScalar(.92), x.multiplyScalar(k), y.multiplyScalar(-s).addScaledVector(z, c).multiplyScalar(-.92)).setPosition(a); });
  }
  duck(f) {
    const F = frame(f), y = this.h(f.x, f.z), e = (d, w = 0) => this.h(f.x + d * F.co + w * F.si, f.z - d * F.si + w * F.co), k = (e(4) - e(-4)) / 8; this.put('duck', { x: f.x, z: f.z, y, m: new THREE.Matrix4().makeBasis(V(F.co, k, -F.si), UP, V(F.si, 0, F.co)).setPosition(f.x, y, f.z) });
    const p = d => V(f.x + d * F.co, y + k * d + 1.63, f.z - d * F.si); this.add(new Bar({ a: p(-4.2), b: p(4.2), r0: .21, r1: .21, name: ['Low bridge', 'Over the beam'], pts: 130 })); for (const d of [-4.15, 4.15]) this.add(new Round({ x: f.x + d * F.co, z: f.z - d * F.si, r: .20, y0: y + k * d, y1: y + k * d + 2.5, why: 'beam', close: 1 }));
  }
  /** what a snow gun leaves behind: a long hump with a round crest */
  whale(f, h) { const F = frame(f), a = 4.6 + h, b = 10, c = 6.5; this.snow(F, -a - 1, a + 1, -b - 1, c + 1, .75, (u, w, g) => { const q = Math.min(1, Math.abs(u) / a), p = w < 0 ? -w / b : w / c; return g - .06 + (p < 1 ? h * (1 - q * q) ** 2 * (1 - p * p * (3 - 2 * p)) * 1.0 : 0); }); }
  cannon(f, t = 0) { const y = this.h(f.x, f.z), ry = f.ry + t * D2; this.put('cannon', { x: f.x, z: f.z, y, ry }); this.add(new Round({ x: f.x, z: f.z, r: .45, y0: y, y1: y + 3.3, why: 'barrier', close: 1 })); this.guns.push([f.x + Math.sin(ry) * .9, y + 3.2, f.z + Math.cos(ry) * .9, ry]); }
  pile(f) {
    const F = frame(f), y = this.h(f.x, f.z); this.put('pile', { x: f.x, z: f.z, y, m: this.lie(f, 0, 1, -.05) }); const lip = -1.75, back = -13, y1 = y + 1.62; this.add(new Box({ x: f.x, z: f.z, co: F.co, si: F.si, u0: -2.6, u1: 2.6, w0: -1.35, w1: 1.35, y1, why: 'barrier' }));
    const hl = this.h(f.x + lip * F.si, f.z + lip * F.co), s0 = (this.h(f.x + (lip - 4) * F.si, f.z + (lip - 4) * F.co) - hl) / 4; this.snow(F, -5.25, 5.25, back, lip, .75, (u, w, g) => { if (w > lip + .01) return NaN; const t = clamp((w - back) / (lip - back), 0, 1), H = 1.75 * t * t * (1.6 - .6 * t), q = Math.max(0, Math.abs(u) - 2.6); return g - .06 + Math.max(-.1, H - q * .95 * (1 + q * .1)); });
    this.add(new Line({ ...F, hu: 3, y0: y1 + .4, y1: y + 60, name: 'Over the logs', pts: 120 }));
  }
  barn(f) {
    const F = frame(f), e = (u, w) => this.h(f.x + u * F.co + w * F.si, f.z - u * F.si + w * F.co), y = Math.min(e(-5, 4.8), e(0, 4.8), e(5, 4.8)) + .05, T = w => y + 4.15 - .12 * w; this.put('barn', { x: f.x, z: f.z, y, ry: f.ry });
    this.snow(F, -12, 12, -33, 5.25, .75, (u, w, g) => { if (w > 5.2 || w > -5.4 && Math.abs(u) > 6.4) return NaN; const p = T(w) - Math.max(0, Math.abs(u) - 5.6) * (w < -5.4 ? 1.05 : 0), k = 3.4 * smooth(-4.4, -12, w); return k > .01 ? smax(g - .06, p, k) : p; }, (u, w) => w < -5.1);
    for (const [a, b] of [[-5.2, -2], [-2, 1.2], [1.2, 4.4]]) this.add(new Box({ x: f.x, z: f.z, co: F.co, si: F.si, u0: -5.5, u1: 5.5, w0: a, w1: b, y1: T(b) - .75, why: 'house' })); this.add(new Line({ ...frame({ x: f.x + 5 * F.si, z: f.z + 5 * F.co, ry: f.ry }), hu: 6.5, y0: T(5) + .2, y1: y + 40, name: 'Roof drop', pts: 200 }));
  }
  /** n bays of 4 m from z downhill; side: 1 if the hill rises to the right (-x), -1 if to the left */
  gallery(f, n, side) {
    // along the line from its upper to its lower end, so that the run does not bend away from it
    const len = n * 4, e = this.at(this.r, this.zn + len * Math.cos(f.ry), this.dn), o = frame({ x: f.x, z: f.z, ry: Math.atan2(e.x - f.x, e.z - f.z) }); if (side < 0) { o.x += o.si * len; o.z += o.co * len; o.ry += Math.PI; frame(o); } const Y = []; for (let i = 0; i <= n; i++) Y.push(this.h(o.x + o.si * i * 4, o.z + o.co * i * 4)); const P = i => V(o.x + o.si * i * 4, Y[i], o.z + o.co * i * 4), X = V(o.co, 0, -o.si), Z0 = V(o.si, 0, o.co);
    for (let i = 0; i < n; i++) this.put('gallery', { x: o.x, z: o.z, y: Y[i], m: new THREE.Matrix4().makeBasis(X, UP, P(i + 1).sub(P(i)).divideScalar(4)).setPosition(P(i)) }); this.put('portal', { x: o.x, z: o.z, y: Y[0], m: new THREE.Matrix4().makeBasis(X, UP, Z0).setPosition(P(0)) }); this.put('mouth', { x: o.x, z: o.z, y: Y[n], m: new THREE.Matrix4().makeBasis(X, UP, Z0).setPosition(P(n)) });
    this.add(new Gallery({ ...o, Y, name: ['Through the gallery', 'Over the gallery'], pts: 180 })); for (let i = 0; i <= n; i++) { const x = o.x + 5 * o.co + o.si * i * 4, z = o.z - 5 * o.si + o.co * i * 4; this.add(new Round({ x, z, r: .24, y0: Y[i] - 2, y1: Y[i] + 4.2, why: 'beam', close: i % 3 === 0 })); }
  }
  arch(f, s) { const y = this.h(f.x, f.z) - .4, F = frame(f); this.put('arch', { x: f.x, z: f.z, y, ry: f.ry, s }, this.rock).keep = 1; for (const d of [-16.7, 16.7]) this.add(new Round({ x: f.x + d * s * F.co, z: f.z - d * s * F.si, r: 3.7 * s, y0: y - 6, y1: y + 9 * s, taper: .2, why: 'rock', close: 1 })).keep = 1; this.add(new Line({ ...F, hu: 13 * s, y0: y - 3, y1: y + 9.5 * s, name: 'Under the arch', pts: 100 })); }
  crag(f, s, t) { const y = this.h(f.x, f.z); this.put('crag', { x: f.x, z: f.z, y: y - .5, ry: t * D2, s }, this.rock).keep = 1; this.add(new Round({ x: f.x, z: f.z, r: 3.25 * s, y0: y - 3, y1: y + 8 * s, taper: .5, why: 'rock', close: 1 })).keep = 1; }
  // ---- clutter in the yards of the village: nobody rides there
  yards() { const v = this.v, w = this.w, R = this.R; this.r = -1; const put = (k, o, u, q, t) => { const x = o.x + u * o.co + q * o.si, z = o.z - u * o.si + q * o.co; if (v.edge(x, z) < 2.2) return; for (const p of v.H) if (p !== o && p.type !== 'bridge' && Math.abs(p.x - x) < 24 && Math.abs(p.z - z) < 24 && v.out(p, x, z) < .6) return; this.put(k, { x, z, y: w.height(x, z) + .02, ry: o.ry + t }).keep = 1; };
    for (const o of v.H) { if (o.type === 'lodge') { put('rack', o, 5.6, 7.9, 0); put('rack', o, -5.4, 7.9, 0); put('bench', o, 2.6, 7.7, 0); put('bench', o, -2.6, 7.7, 0); put('barrel', o, 8.1, 7.9, 1); } else if (o.type === 'chalet') { if (R() < .75) put('wood', o, R() < .5 ? 6.2 : -6.2, -1 + R() * 3, R() < .5 ? Math.PI / 2 : -Math.PI / 2); if (R() < .6) put('bench', o, 2.3, 6.9, 0); if (R() < .5) put('barrel', o, -4.4, 6.9, 0); } else if (o.type === 'row') { put('bench', o, -5, 7.6, 0); if (R() < .6) put('rack', o, 4.6, 7.8, 0); } else if (o.type === 'stadel') { if (R() < .6) put('wood', o, 0, 4.0, 0); } } }
  /** the cloud that hangs in front of a snow gun */
  gun() { }
  // ---- in play
  /** a race clears the course. Everything stands again */
  set(ev) { const on = this.free = ev === 'free' || ev === 'slab'; for (const i of this.items) i.on = on || !!i.keep; for (const o of this.all) { o.on = on || !!o.keep; o.reset?.(); } for (const m of this.fields) m.visible = on; this.bits?.clear(); if (this.lights) this.lights.visible = on; if (this.plume) this.plume.visible = on; }
  /** is the way open from here: nothing around, nothing right ahead for L metres */
  open(x, z, yaw, L = 20) { const s = Math.sin(yaw), c = Math.cos(yaw); for (const o of this.all) if (o.on && o.haz && o.z1 > z - 4 && o.z0 < z + L + 2) for (let q = 0; q <= L; q += 2) { const R = q ? .9 : 2.5, a = x + s * q, b = z + c * q; if (a > o.x0 - R + 1 && a < o.x1 + R - 1 && b > o.z0 - R && b < o.z1 + R) return false; } return true; }
  /** a beam or a trunk that this skier is heading for */
  ahead(s) { const v = s.speed; if (v < 5) return null; for (const o of this.all) if (o instanceof Bar && o.z0 > s.c.z + 3 && o.z0 < s.c.z + v * 2.6) { const t = ((o.a.z + o.b.z) / 2 - s.c.z) / Math.max(1, s.v.z), x = s.c.x + s.v.x * t; if (x > o.x0 && x < o.x1) return o; } return null; }
  /** the nearest place to p to start again from with an open way */
  way(p, r) {
    if (!this.free || this.open(p.x, p.z, p.yaw)) return p; const w = this.w, R = w.routes[r]; for (const b of [0, 8, 16, 28, 44]) { const z = Math.max(50, p.z - b), t = (this.X(r, z + 4) - this.X(r, z - 4)) / 8, c = this.X(r, z), half = w.routeW(R, z) - 3, d0 = clamp(p.x - c, -half, half), yaw = Math.atan(t); for (const d of [0, 3, -3, 6, -6, 9, -9, 12, -12, 16, -16]) { const x = c + d0 + d; if (Math.abs(d0 + d) > half || w.bare(x, z) > .3) continue; if (this.open(x, z, yaw)) return { x, z, yaw }; } } return p;
  }
  /** something has given way: pieces fly on with whoever hit it */
  smash(o, v) { o.on = false; if (o.item) o.item.on = false; this.bits.burst(o, v); }
  update(dt, cam, f) {
    if (this.crown.length) { const n = [0, 0], p = cam.position; if (this.free) for (const m of this.fell) { const e = m.elements, d = Math.hypot(e[12] + e[4] * 6 - p.x, e[14] + e[6] * 6 - p.z); if (d < 420) { const l = d < 48 * this.kit.q ? 0 : 1; this.crown[l].setMatrixAt(n[l]++, m); } } this.crown.forEach((m, l) => { m.count = n[l]; m.visible = n[l] > 0; m.instanceMatrix.needsUpdate = true; }); }
    this.rock.q = this.kit.q; this.rock.update(cam, this.w.fr, f); this.bits.update(dt, this.w, cam.position); if (this.free) for (const m of this.fields) { const s = m.geometry.boundingSphere || (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere); m.visible = s.center.distanceTo(cam.position) < 620; } }
}

/** pieces of whatever has burst. They fly, tumble, and stay where they come to rest */
class Bits {
  constructor(g, M, kit) { this.K = {}; const mat = kit.loose; for (const [k, n] of [['lick', 150], ['bale', 10], ['plank', 48], ['shard', 110]]) { const m = new THREE.InstancedMesh(M[k].geo[k === 'bale' ? 1 : 0], mat, n); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.visible = false; g.add(m); this.K[k] = { m, n, i: 0, L: [] }; } this.t = V(); this.n = V(); this.m4 = new THREE.Matrix4(); }
  clear() { for (const k in this.K) { const q = this.K[k]; q.L.length = 0; q.i = 0; q.m.count = 0; q.m.visible = false; } }
  add(k, p, v, s, spin, r) { const q = this.K[k], o = { p: p.clone(), v: v.clone(), q: new THREE.Quaternion().setFromAxisAngle(V(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize(), Math.random() * 6), w: V(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(spin), s, r, rest: 0, drag: k === 'lick' ? 1.9 : .12 }; q.L[q.i] = o; q.i = (q.i + 1) % q.n; }
  burst(o, v) {
    const R = Math.random, sp = Math.hypot(v.x, v.z), y = o.y, at = () => { const u = (R() * 2 - 1) * o.hu, w = (R() * 2 - 1) * o.hw; return V(o.x + u * o.co + w * o.si, y + .1 + R() * (o.y1 - y), o.z - u * o.si + w * o.co); }, go = (a, b, up) => V(v.x * (a + R() * b) + (R() - .5) * sp * .28, Math.max(0, v.y * .3) + up * (.4 + R()) + sp * .05, v.z * (a + R() * b) + (R() - .5) * sp * .28), big = o.type === 'stack' || o.type === 'sledge';
    if (o.kind === 'straw') { for (let i = 0; i < (big ? 62 : 26); i++) this.add('lick', at(), go(.35, .75, 2.6), .45 + R() * R() * 1.1, 16, .05); if (big) for (const q of [-1, 1]) { const p = V(o.x + q * o.co * 1.5, y + .5, o.z - q * o.si * 1.5), u = V(v.x * .45 + q * o.co * (2.2 + sp * .17), 1.6 + R(), v.z * .45 - q * o.si * (2.2 + sp * .17)); this.add('bale', p, u, .96, 5, .30); } if (o.type === 'sledge') for (let i = 0; i < 6; i++) this.add('plank', at(), go(.3, .4, 2), .8 + R() * .5, 14, .06); }
    if (o.kind === 'wood') for (let i = 0; i < (o.type === 'rail' ? 7 : 9); i++) this.add('plank', at(), go(.3, .55, 2.4), .55 + R() * .75, 15, .06);
    if (o.kind === 'ice') for (let i = 0; i < 34; i++) this.add('shard', at(), go(.3, .6, 2.6), .35 + R() * R() * 1.5, 18, .07);
  }
  update(dt, w, eye) {
    dt = Math.min(dt, .05); if (dt <= 0) return; for (const k in this.K) { const q = this.K[k], L = q.L; if (!L.length) continue; let ch = false; if (w.solid) w.solid.yr = -1e9;
      L.forEach((o, i) => { if (o.rest === 2) return; ch = true; if (!o.rest) { o.v.y -= 9.81 * dt; const d = Math.exp(-o.drag * dt); o.v.x *= d; o.v.z *= d; if (o.v.y < 0) o.v.y *= Math.exp(-o.drag * 1.3 * dt); o.p.addScaledVector(o.v, dt); const a = o.w.length(); if (a > .05) o.q.premultiply(_q.setFromAxisAngle(this.t.copy(o.w).divideScalar(a), a * dt)); const g = w.height(o.p.x, o.p.z) + o.r * o.s;
          if (o.p.y < g) { o.p.y = g; w.normal(o.p.x, o.p.z, this.n); const vn = o.v.dot(this.n); if (vn < 0) o.v.addScaledVector(this.n, -vn * (k === 'shard' ? 1.35 : 1.18)); o.v.multiplyScalar(Math.exp(-(k === 'lick' ? 9 : k === 'bale' ? 1.6 : 2.6) * dt * 2.5)); o.w.multiplyScalar(Math.exp(-4 * dt)); if (o.v.length() < .9) o.rest = 1; } } else o.rest = 2; const e = o.r * 5 + .6; q.m.setMatrixAt(i, this.m4.compose(o.p, o.q, this.t.setScalar(o.s * smooth(e, e * 2, o.p.distanceTo(eye)) || 1e-4))); });   /* nothing flies into the lens */
      if (ch) { q.m.count = L.length; q.m.visible = true; q.m.instanceMatrix.needsUpdate = true; } }
  }
}
const _q = new THREE.Quaternion();
