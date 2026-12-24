// Everything on the mountain that a skier can run into or ride on and that is not bare ground: walls of snow, houses. It lies in a grid of cells, so asking what is here costs next to nothing.
import { clamp, lerp } from './shared.js';
const S = 4, W = 512, H = 1024, G = { x: 0, z: 0 };

/** a piece of snow wall. x, z: where it begins, t: its direction, n: out of the street, y0 y1: its top at both ends, b0 b1: the ground behind it */
export class Wall {
  constructor(o) { Object.assign(this, o); this.on = true; const x1 = this.x + this.tx * this.l, z1 = this.z + this.tz * this.l, m = 5.2, ax = this.nx * m, az = this.nz * m; this.x0 = Math.min(this.x, x1, this.x + ax, x1 + ax) - 1; this.x1 = Math.max(this.x, x1, this.x + ax, x1 + ax) + 1; this.z0 = Math.min(this.z, z1, this.z + az, z1 + az) - 1; this.z1 = Math.max(this.z, z1, this.z + az, z1 + az) + 1; this.sl = (this.y1 - this.y0) / this.l; }
  /** the snow on top of it carries a skier */
  top(x, z, g) {
    const px = x - this.x, pz = z - this.z, a = px * this.tx + pz * this.tz, l = this.l; if (a < -.2 || a > l + .2) return -1e9; const d = px * this.nx + pz * this.nz; if (d < -.05 || d > 4.6) return -1e9; const t = clamp(a / l, 0, 1), q = this.y0 + (this.y1 - this.y0) * t + .04, b = this.b0 + (this.b1 - this.b0) * t - .3, k = d < 1.8 ? 0 : (b - q) / 2.8;
    g.x = this.sl * this.tx + k * this.nx; g.z = this.sl * this.tz + k * this.nz; return q + k * (d - 1.8) * (k ? 1 : 0);
  }
  /** how far a point stands in it, seen from the street, or 0 */
  deep(x, y, z, r, far = 1.6) { const px = x - this.x, pz = z - this.z, a = px * this.tx + pz * this.tz; if (a < -.2 || a > this.l + .2) return 0; const d = px * this.nx + pz * this.nz + r; return d <= 0 || d > far + r || y > lerp(this.y0, this.y1, clamp(a / this.l, 0, 1)) ? 0 : d; }
  /** snow gives way: whoever leans on it slides along, only a dive straight into it ends in a fall */
  touch(s) {
    const c = s.c, v = s.v, d = this.deep(c.x, c.y - .30, c.z, .36); if (!d) return; c.x -= this.nx * d; c.z -= this.nz * d; const vn = v.x * this.nx + v.z * this.nz; if (vn <= 0) return; const x = c.x + this.nx * .4, z = c.z + this.nz * .4;
    if (vn > 11 && !s.invuln) { s.emit('bank', { x, z, vn, full: 1 }); s.emit('hit', { vn: vn * .6, why: 'wall' }); return s.crash('wall'); }
    const a0 = Math.atan2(v.x, v.z); v.x -= this.nx * vn * 1.10; v.z -= this.nz * vn * 1.10; const along = v.x * this.tx + v.z * this.tz, k = Math.min(.35, vn * .028); v.x -= this.tx * along * k; v.z -= this.tz * along * k;
    if (s.mode === 'ground') { const q = Math.atan2(v.x, v.z) - a0; s.yaw += Math.atan2(Math.sin(q), Math.cos(q)) * .75; } if (vn > 1) s.bal -= vn * .035; s.emit('bank', { x, z, vn, v: Math.abs(along) });
  }
  push(q, r) { const d = this.deep(q.p.x, q.p.y, q.p.z, r, 1.2); if (!d) return 0; q.p.x -= this.nx * d; q.p.z -= this.nz * d; return 1; }
}

/** a house, or a part of it: a box turned by co, si round x, z; from u0 to u1 sideways and w0 to w1 in depth, y0 to y1 high */
export class Box {
  constructor(o) { Object.assign(this, { why: 'house', y0: -1e9, soft: 0 }, o); this.on = true; const X = [], Z = []; for (const u of [this.u0, this.u1]) for (const w of [this.w0, this.w1]) { X.push(this.x + u * this.co + w * this.si); Z.push(this.z - u * this.si + w * this.co); } this.x0 = Math.min(...X) - 1; this.x1 = Math.max(...X) + 1; this.z0 = Math.min(...Z) - 1; this.z1 = Math.max(...Z) + 1; }
  /** n: the way out, d: how far */
  out(x, z, r, n) {
    const dx = x - this.x, dz = z - this.z, u = dx * this.co - dz * this.si, w = dx * this.si + dz * this.co, a = u - this.u0 + r, b = this.u1 + r - u, e = w - this.w0 + r, f = this.w1 + r - w; if (a <= 0 || b <= 0 || e <= 0 || f <= 0) return 0;
    const m = Math.min(a, b, e, f), p = m === a ? -1 : m === b ? 1 : 0, q = p ? 0 : m === e ? -1 : 1; n.x = p * this.co + q * this.si; n.z = -p * this.si + q * this.co; return m;
  }
  touch(s) { const c = s.c; if (c.y - .8 > this.y1 || c.y + .6 < this.y0) return; const d = this.out(c.x, c.z, .36, G); if (d) s.strike(G.x, G.z, 1, 1 + d, this.why, null, this.soft); }
  push(q, r) { if (q.p.y > this.y1 || q.p.y < this.y0) return 0; const d = this.out(q.p.x, q.p.z, r, G); if (!d) return 0; q.p.x += G.x * d; q.p.z += G.z * d; return 1; }
  /** how far along the way from f to p this box stands in it, 0..1 */
  ray(f, p, r) {
    const y = Math.min(f.y, p.y); if (y > this.y1 || Math.max(f.y, p.y) < this.y0) return 1; const L = (q, t) => { const dx = q.x - this.x, dz = q.z - this.z; return t ? dx * this.si + dz * this.co : dx * this.co - dz * this.si; }, u = L(f, 0), w = L(f, 1), du = L(p, 0) - u, dw = L(p, 1) - w; let a = 0, b = 1;
    for (const [s, d, lo, hi] of [[u, du, this.u0 - r, this.u1 + r], [w, dw, this.w0 - r, this.w1 + r]]) { if (Math.abs(d) < 1e-6) { if (s < lo || s > hi) return 1; continue; } let t0 = (lo - s) / d, t1 = (hi - s) / d; if (t0 > t1) [t0, t1] = [t1, t0]; a = Math.max(a, t0); b = Math.min(b, t1); if (a > b) return 1; } return a;
  }
}

export class Solid {
  constructor() { this.flag = new Uint8Array(W * H); this.C = new Map(); this.yr = 1e9; }
  cells(o, f) { const c = (v, n) => clamp(Math.floor(v / S), 0, n - 1); for (let j = c(o.z0, H); j <= c(o.z1, H); j++) for (let i = c(o.x0 + 1024, W); i <= c(o.x1 + 1024, W); i++) f(j * W + i); }
  add(o) { this.cells(o, k => { let l = this.C.get(k); if (!l) this.C.set(k, l = []); l.push(o); this.flag[k] = 1; }); return o; }
  drop(o) { this.cells(o, k => { const l = this.C.get(k), i = l ? l.indexOf(o) : -1; if (i >= 0) l.splice(i, 1); if (!l?.length) { this.C.delete(k); this.flag[k] = 0; } }); }
  at(x, z) { const k = (z / S | 0) * W + ((x + 1024) / S | 0); return this.flag[k] ? this.C.get(k) : null; }
  /** the ground at y, or whatever lies on it and can be ridden on. Only what is below yr counts: the height of the feet of whoever is asking, so that nobody is lifted onto a wall he stands beside */
  over(x, z, y, g) { const L = this.at(x, z); if (L) for (const o of L) if (o.on && o.top) { const h = o.top(x, z, G); if (h > y && h < this.yr) { y = h; if (g) { g.x = G.x; g.z = G.z; } } } return y; }
  touch(s) { const L = this.at(s.c.x, s.c.z); if (L) for (let i = 0; i < L.length && s.mode !== 'crash'; i++) if (L[i].on) L[i].touch(s); }
  near(x, z, r) { const N = new Set(); for (let a = x - r; a < x + r + S; a += S) for (let b = z - r; b < z + r + S; b += S) { const L = this.at(Math.min(a, x + r), Math.min(b, z + r)); if (L) for (const o of L) if (o.on) N.add(o); } return N; }
  /** a camera behind somebody in the street stays in the street, and never looks out of a house. Returns how much of the way from f to p is free */
  hold(p, f) {
    const L = this.at(p.x, p.z); if (L) for (const o of L) if (o.deep && o.on) { const d = o.deep(p.x, p.y - .5, p.z, .45, 4.6); if (d && !(o.deep(f.x, f.y - .4, f.z, 0, 4.6) > .3)) { p.x -= o.nx * d; p.z -= o.nz * d; } }
    let k = 1; const dx = p.x - f.x, dz = p.z - f.z, n = Math.ceil(Math.hypot(dx, dz) / 2.5); for (let i = 0; i <= n; i++) { const L = this.at(f.x + dx * i / n, f.z + dz * i / n); if (L) for (const o of L) if (o.ray && o.on) k = Math.min(k, o.ray(f, p, .4)); } return k;
  }
}
