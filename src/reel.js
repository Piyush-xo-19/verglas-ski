// What plays behind the title: somebody rides down through the village, and a drone films it in one take. Another street each time.
import * as THREE from 'three';
import { clamp, damp, lerp } from './shared.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);

/** r: the run, v: how fast he likes it.
 *  line: his turns, each one a [z, metres to the left of the middle of the run].
 *  fly: where the drone is when he is at z: metres ahead of him, to the left, above the snow; how far ahead of him and above him it looks; its lens; how much it goes along with his turns */
const TAKES = [
  { r: 0, v: 14.5, line: [[3310, -3], [3338, 5], [3368, -5], [3398, 3], [3438, -4], [3468, 4], [3498, -1], [3528, -4], [3556, 4], [3584, 0], [3612, 4], [3640, -3], [3670, 4], [3700, 4], [3760, 0]],
    fly: [[3310, -17, 7, 10, 26, 0, 50, .1], [3362, -13, 6, 8, 16, 0, 50, .2], [3402, -8.5, 3.5, 2.8, 8, .5, 48, .4], [3440, -6.6, 2.6, 1.7, 4, .4, 46, .5], [3500, -6.4, -2.4, 1.5, 4, .4, 46, .5], [3562, -6.4, 1.6, 1.6, 5, .5, 47, .5], [3592, -8, 3, 2.0, 7, .5, 48, .4], [3640, -15, 5, 9, 14, -.5, 50, .2], [3700, -21, 6, 15, 24, -1, 52, .1]] },
  { r: 1, v: 14, line: [[3410, 3], [3440, 3], [3470, -4], [3500, 1], [3530, -4], [3558, 4], [3588, 1], [3616, -4], [3644, -2], [3674, 0], [3704, 4], [3734, -4], [3764, 3], [3800, 0]],
    fly: [[3410, 11, 4, 2.4, -6, .5, 42, .3], [3470, 9, 3, 1.6, -5, .5, 44, .4], [3530, 7.5, -3, 1.3, -4, .4, 46, .4], [3600, 9, -4, 1.5, -5, .5, 44, .4], [3660, 8, 5, 1.8, -3, .4, 46, .3], [3700, 0, 7, 2.2, 0, .3, 48, .2], [3740, -9, 6, 3.4, 8, .4, 50, .2], [3790, -16, 5, 7, 18, 0, 52, .1]] },
  { r: 2, v: 14, line: [[3390, 3], [3420, -4], [3450, 3], [3480, -2], [3510, 3], [3540, 2], [3570, -4], [3600, 1], [3630, -4], [3660, 3], [3690, 0], [3720, -4], [3750, 4], [3800, 0]],
    fly: [[3390, -14, -8, 9, 18, 0, 50, .1], [3440, -8, -6, 4, 6, .4, 48, .3], [3490, 1, -8, 1.8, 2, .3, 48, .3], [3560, 4, -7.5, 1.5, 0, .3, 46, .3], [3630, 1, 7.5, 1.8, 2, .3, 48, .3], [3680, -7, 6, 3, 8, .4, 48, .3], [3740, -14, 4, 8, 20, .4, 50, .2], [3790, -20, 3, 13, 30, 0, 52, .1]] }];

/** a smooth curve through keys that stand at uneven distances */
const curve = (K, z, i) => {
  let a = 0; while (a < K.length - 2 && z > K[a + 1][0]) a++; const p = K[a], q = K[a + 1], h = q[0] - p[0], t = clamp((z - p[0]) / h, 0, 1), s = (q[i] - p[i]) / h, slope = (l, r) => { const A = (r[i] - K[l][i]) / (r[0] - K[l][0]); return A; };
  const m0 = a > 0 ? slope(a - 1, q) : s, m1 = a < K.length - 2 ? slope(a, K[a + 2]) : s, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * p[i] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * q[i] + (t3 - t2) * h * m1;
};
/** from turn to turn: straight on at the ends, so that every key is the middle of a bend */
const bend = (K, z) => { let a = 0; while (a < K.length - 2 && z > K[a + 1][0]) a++; const t = clamp((z - K[a][0]) / (K[a + 1][0] - K[a][0]), 0, 1); return lerp(K[a][1], K[a + 1][1], t * t * (3 - 2 * t)); };

export class Reel {
  constructor(g) { this.g = g; this.on = false; this.k = 0; this.inp = { ...g.zero }; }
  X(z) { const w = this.g.world; return w.routeX(w.routes[this.T.r], z); }
  /** somebody at the top of the next street, already on the move */
  start(k = this.k) {
    const g = this.g, T = this.T = TAKES[this.k = k % TAKES.length]; this.out = 0; g.props.setCourse('free', T.r); const z = T.line[0][0], x = this.X(z) + bend(T.line, z), t = (this.X(z + 6) + bend(T.line, z + 6) - x) / 6;
    g.place([x, z]); this.on = true; g.sk.reset(x, z, Math.atan(t), T.v); this.z = z; this.vz = T.v; this.at = null; this.end = T.fly.at(-1)[0]; g.C.fresh = 1; this.cut = 1; g.flash();
  }
  /** back to the hut, where the menus are */
  stop() { const g = this.g; this.k++; g.place(); g.props.setCourse(g.sel.event, g.sel.route); g.C.fresh = 1; g.flash(); }
  /** he looks where he wants to be in half a second and steers there */
  steer() {
    if (this.out > .75) this.start(this.k + 1);
    const s = this.g.sk, i = this.inp, T = this.T, L = 5 + s.speed * .5, z = s.c.z + L, a = Math.atan2(this.X(z) + bend(T.line, z) - s.c.x, L), h = Math.atan2(s.v.x, s.v.z); s.invuln = Math.max(s.invuln, .5); i.steer = s.mode === 'air' ? 0 : clamp((h - a) * 2.6, -1, 1); i.brake = clamp((s.speed - T.v) * .12, 0, .5); i.push = s.speed < 5 ? 1 : 0; i.tuck = 0; return i;
  }
  /** the drone. When the take is over, the picture goes dark */
  shoot(dt) {
    const g = this.g, s = g.sk, w = g.world, c = g.cam, T = this.T, f = g.rig.focus, K = (z, i) => curve(T.fly, z, i); this.vz = damp(this.vz, s.v.z, 1.6, dt); this.z += this.vz * dt + (s.c.z - this.z) * Math.min(1, dt * .9); const z = this.z, q = z + K(z, 1), mid = this.X(s.c.z);
    this.d = this.at ? damp(this.d, s.c.x - mid, 2.2, dt) : s.c.x - mid; const x = this.X(q) + K(z, 2) + this.d * K(z, 7); let y = 0; for (const o of [-9, -4.5, 0, 4.5, 9]) y += w.height(this.X(q + o) + K(z, 2) * .6, q + o) / 5; const p = V(x, Math.max(y + K(z, 3), w.height(x, q) + .7), q);
    if (this.at) this.at.lerp(f, 1 - Math.exp(-7 * dt)); else this.at = f.clone(); const u = z + K(z, 4), t = V(this.at.x + this.X(u) - this.X(z), this.at.y + (w.height(this.X(u), u) - w.height(this.X(z), z)) + K(z, 5), this.at.z + K(z, 4));
    g.C.film(p, t, K(z, 6), dt, this.cut, this.at); this.cut = 0;
    if (s.c.z > this.end || s.mode === 'crash') { this.out += dt; g.fadeTo = 1; }
  }
}
