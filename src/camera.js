// Cameras: chase (near / far), helmet, trackside broadcast, menu portraits, crash.
import * as THREE from 'three';
import { clamp, lerp, smooth, damp, Spring } from './shared.js';
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Y = v3(0, 1, 0);
const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
export const CAMS = ['chase', 'far', 'helmet', 'broadcast'], CAM_NAMES = { chase: 'Chase', far: 'Drone', helmet: 'Helmet cam', broadcast: 'Broadcast' };
export class Cam {
  constructor(cam, world, forest) { this.cam = cam; this.w = world; this.f = forest; this.mode = 'chase'; this.pos = v3(); this.tgt = v3(); this.yaw = 0; this.yv = 0; this.dist = 5; this.fov = 60; this.roll = 0; this.t = 0; this.shake = 0; this.free = [0, 0]; this.gy = new Spring(0, 11, 1); this.pitch = -.2; this.air = 0; this.cut = 1; this.shotT = 0; this.shift = 0; this.dir = v3(0, 0, 1); }
  snap() { this.fresh = 1; this.cut = 1; this.shot = null; }
  n(k) { const t = this.t * k; return Math.sin(t) * .5 + Math.sin(t * 2.17 + 1.3) * .3 + Math.sin(t * 4.31 + .7) * .2; }
  ground(p, h) { const S = this.w.solid; if (S) S.yr = p.y + .2; const g = this.w.height(p.x, p.z) + h; if (p.y < g) p.y = g; return p; }
  update(s, rig, i, dt, mode = this.mode) {
    this.t += dt; const c = this.cam; this.cut = this.fresh ? 1 : 0; if (this.lm !== mode) { this.fresh = 1; this.cut = 1; this.lm = mode; } this.shake = damp(this.shake, 0, 5, dt);
    if (mode === 'broadcast') this.broadcast(s, rig, dt); else if (mode === 'helmet' && s.mode !== 'crash') this.helmet(s, rig, i, dt); else this.chase(s, rig, i, dt, mode === 'far');
    this.fresh = 0; c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  chase(s, rig, i, dt, far) {
    const c = this.cam, F = this.fresh, sp = s.speed, crash = s.mode === 'crash', inAir = s.mode === 'air', f = rig.focus; const vx = s.v.x, vz = s.v.z, hv = Math.hypot(vx, vz);
    // heading: the line of travel, nudged by where the skis point, never by the spin of a trick
    let want = hv > (crash ? 6 : 1.2) ? Math.atan2(vx, vz) : crash ? this.yaw : s.yaw; if (!inAir && !crash && hv > 1.2) want += clamp(wrap(s.yaw - want), -.5, .5) * .30; if (F) { this.yaw = want; this.yv = 0; }
    const wn = lerp(3.6, 6.2, smooth(2, 18, sp)) * (inAir ? .55 : 1) * (crash ? .4 : 1), e = wrap(want - this.yaw); this.yv += (e * wn * wn - 2 * wn * this.yv) * dt; this.yaw = wrap(this.yaw + this.yv * dt);
    const lx = i?.lookX || 0, ly = i?.lookY || 0; this.free[0] = damp(this.free[0], i?.back ? Math.PI : -lx * 2.2, lx || i?.back ? 7 : 4, dt); this.free[1] = damp(this.free[1], ly * .7, 5, dt); if (crash && !F) { if ((this.ct = (this.ct ?? 0) - dt) <= 0) { this.ct = .35; this.cg = this.clear(f, 5.4); } this.co = damp(this.co || 0, this.cg, 2.6, dt); } else { this.co = F ? 0 : damp(this.co || 0, 0, 3, dt); this.ct = 0; } const yaw = this.yaw + this.free[0] + this.co;
    // slope under the action, heavily smoothed: the camera flies, it does not ride the bumps
    const gp = this.gp ||= v3(), d = v3(Math.sin(yaw), 0, Math.cos(yaw)), a = this.w.height(f.x + d.x * 9, f.z + d.z * 9), b = this.w.height(f.x - d.x * 9, f.z - d.z * 9), sl = clamp(Math.atan2(a - b, 18), -.75, .5); this.pitch = F ? sl : damp(this.pitch, sl, inAir ? 1.6 : 3.2, dt); this.air = damp(this.air, inAir && s.airTime > .22 ? 1 : 0, 2.6, dt);
    const D = (far ? lerp(7.5, 10.5, smooth(5, 35, sp)) : lerp(3.2, 3.9, smooth(4, 34, sp)) + this.air * 1.3) + (crash ? 1.5 : 0) + (rig.sp.idle?.x || 0) * .3; this.dist = F ? D : damp(this.dist, D, 2.6, dt); const H = far ? 3.3 : lerp(1.15, 1.42, smooth(4, 34, sp)) - this.air * .30 - s.tuck * .22 + this.free[1] * 2.2 + (crash ? .55 : 0);
    const y = F ? (this.gy.set(f.y), f.y) : this.gy.to(f.y, dt, inAir ? 9 : 13); if (Math.abs(this.gy.x - f.y) > 1.6) this.gy.x = f.y + 1.6 * Math.sign(this.gy.x - f.y); const cp = Math.cos(this.pitch * .86), sn = Math.sin(this.pitch * .86);
    this.shift = F ? 0 : damp(this.shift, clamp(s.phi || 0, -1, 1) * (far ? .9 : .62), 2.4, dt); const rx = -d.z, rz = d.x;                          // slides to the outside of the turn, so the body line reads
    const p = gp.set(f.x - d.x * this.dist * cp - rx * this.shift, y - sn * this.dist + H, f.z - d.z * this.dist * cp - rz * this.shift); this.ground(p, .62);
    if (F) this.pos.copy(p); else { const k = 1 - Math.exp(-26 * dt); this.pos.lerp(p, k); this.pos.y = p.y; } this.avoid(this.pos, f);
    const la = lerp(1.0, 3.6, smooth(4, 30, sp)) * (crash ? 0 : 1) * (Math.abs(this.free[0]) > .8 ? 0 : 1), t = v3(f.x + d.x * la, y + .06 + sn * la + this.air * -.30, f.z + d.z * la); if (F) this.tgt.copy(t); else this.tgt.lerp(t, 1 - Math.exp(-18 * dt));
    this.roll = damp(this.roll, clamp(s.phi || 0, -1, 1) * -.085 * (inAir ? 0 : 1), 4, dt); this.fov = F ? 58 : damp(this.fov, lerp(54, far ? 72 : 76, smooth(6, 40, sp)) + this.air * 4 + s.tuck * 3, 2.4, dt);
    const sh = (.0045 * smooth(12, 38, sp) * (inAir ? .25 : 1) + .010 * smooth(2, 9, s.skid || 0) + this.shake * .06); c.position.copy(this.pos); c.up.copy(Y); c.lookAt(this.tgt); c.rotateZ(this.roll + this.n(23) * sh * .7); c.rotateX(this.n(31) * sh); c.rotateY(this.n(27) * sh); c.fov = this.fov; this.fd = this.dist;
  }
  /** after a fall: how far to swing round the body for a view that no tree stands in */
  clear(f, D) {
    const T = []; this.f?.query(f.x, f.z, D + 5, 'T', t => T.push(t)); for (const o of this.w.solids || []) if (Math.hypot(o.x - f.x, o.z - f.z) < D + 3) T.push({ x: o.x, z: o.z, cr: o.r + .5 }); let best = 0, bc = 1e9; for (const o of [0, .45, -.45, .9, -.9, 1.4, -1.4, 2, -2, 2.7, -2.7]) { const a = this.yaw + o, dx = -Math.sin(a), dz = -Math.cos(a), h = this.w.height(f.x + dx * D, f.z + dz * D) - f.y; let c = Math.abs(o) * .5 + Math.abs(o - (this.cg || 0)) * .25 + Math.max(0, h - .5) * .8 + Math.max(0, -h - 3) * .5; for (const t of T) { const tx = t.x - f.x, tz = t.z - f.z, u = clamp(tx * dx + tz * dz, D * .2, D), d = Math.hypot(tx - dx * u, tz - dz * u), R = t.cr * .9 + .5; if (d < R) c += 1 + (R - d) * 1.5; } if (c < bc) { bc = c; best = o; } } return best;
  }
  avoid(p, f) { let dx = p.x - f.x, dz = p.z - f.z; const L = Math.hypot(dx, dz) || 1; let best = 1; this.f?.query((p.x + f.x) / 2, (p.z + f.z) / 2, L / 2 + 3, 'T', t => { const u = ((t.x - f.x) * dx + (t.z - f.z) * dz) / (L * L); if (u < .12 || u > 1.1) return; const px = f.x + dx * u - t.x, pz = f.z + dz * u - t.z, r = Math.hypot(px, pz); if (r < t.rad + .45) best = Math.min(best, u - .08); }); const k = this.w.solid ? this.w.solid.hold(p, f) : 1; if (k < 1) best = Math.min(best, Math.max(.12, k - .04)); dx = p.x - f.x; dz = p.z - f.z; this.occ = this.fresh ? best : damp(this.occ ?? 1, best, best < (this.occ ?? 1) ? 12 : 2, 1 / 60); if (this.occ < .995) { p.x = f.x + dx * this.occ; p.z = f.z + dz * this.occ; this.ground(p, .62); } }
  helmet(s, rig, i, dt) {
    const c = this.cam, d = v3().copy(s.speed > 2 && s.mode !== 'air' ? s.v : rig.look).normalize(), l = rig.look.clone().lerp(d, s.mode === 'air' ? 0 : .55).normalize(); this.dir.lerp(l, this.fresh ? 1 : 1 - Math.exp(-(s.mode === 'air' ? 30 : 11) * dt)).normalize(); const up = rig.headUp.clone().lerp(Y, s.mode === 'air' ? 0 : .12).normalize(); this.free[0] = damp(this.free[0], -(i?.lookX || 0) * 1.6, 7, dt); this.free[1] = damp(this.free[1], (i?.lookY || 0) * .8, 7, dt); (rig.camDir ||= v3()).copy(this.dir);
    c.position.copy(rig.eye).addScaledVector(rig.look, -.07); c.up.copy(up); const m = v3().copy(c.position).add(this.dir); c.lookAt(m); c.rotateY(this.free[0]); const sh = .006 * smooth(10, 36, s.speed) + this.shake * .08; c.rotateX(this.n(33) * sh - lerp(.17, .05, s.tuck || 0) - this.free[1]); c.rotateZ(this.n(25) * sh); this.fov = damp(this.fov, lerp(80, 94, smooth(8, 38, s.speed)), 3, dt); c.fov = this.fov; this.fd = 6;
  }
  /** cameras stay on the skiers' side of the fences at the finish: from behind them the crowd fills the picture. Returns how far it had to move */
  inside(p) { let d = this.w.village?.hold(p) || 0; for (const n of this.w.nets || []) if (p.z > n.z0 - 3 && p.z < n.z1 + 3) { const o = n.s * (p.x - n.x(p.z)) + 1.1; if (o > 0) { p.x -= n.s * o; d += o; } } return d; }
  /** long-lens cameras planted beside the line, as on TV */
  broadcast(s, rig, dt) {
    const c = this.cam, f = rig.focus, sp = Math.max(s.speed, 6); this.shotT -= dt; let o = this.shot; const dist = o ? o.p.distanceTo(f) : 0; const past = o && !o.follow && v3().subVectors(f, o.p).dot(s.v) > 0 && dist > o.keep;
    if (!o || past || this.shotT <= 0 || dist > 170) { this.k = (this.k || 0) + 1; const kind = this.k % 4, vd = v3(s.v.x, 0, s.v.z); if (vd.lengthSq() < 1) vd.set(Math.sin(s.yaw), 0, Math.cos(s.yaw)); vd.normalize(); const sd = this.k % 2 ? 1 : -1, r = v3(-vd.z, 0, vd.x);
      if (kind === 3) { o = { follow: 1, sd, h: .75 + Math.random(), r: 3.4 + Math.random() * 1.6, a: 1.1 + Math.random() * .7 }; this.shotT = 4.2; o.p = f.clone(); }
      else { const ahead = clamp(sp * (kind === 1 ? 1.9 : 2.6), 20, 80); let best = null, bs = 1e9; for (let q = 0; q < 9; q++) { const p = f.clone().addScaledVector(vd, ahead + q * 1.5).addScaledVector(r, sd * (kind === 1 ? 5 + q * .6 : 11 + q * 1.4)); const cut = this.inside(p); if (this.w.solid) this.w.solid.yr = -1e9; p.y = this.w.height(p.x, p.z) + (kind === 1 ? .8 : kind === 2 ? 5.5 : 2.2); let cost = cut * .35 + (p.distanceTo(f) < 5 ? 3 : 0); const mid = f.clone().addScaledVector(vd, ahead * .6); this.f?.query(p.x, p.z, 9, 'T', t => { const d = Math.hypot(t.x - p.x, t.z - p.z); cost += Math.max(0, 5 - d); }); for (let u = .15; u < 1; u += .14) { const x = lerp(p.x, mid.x, u), z = lerp(p.z, mid.z, u), y = lerp(p.y, this.w.height(mid.x, mid.z) + 1.2, u); if (this.w.height(x, z) > y - .1) cost += 4; } if (cost < bs) { bs = cost; best = p; } } o = { p: best, keep: 16 + Math.random() * 14 }; this.shotT = 9; }
      this.shot = o; this.cut = 1; this.tgt.copy(f); }
    if (o.follow) { const vd = v3(s.v.x, 0, s.v.z).normalize(), r = v3(-vd.z, 0, vd.x); if (this.cut) this.dir.copy(vd); this.dir.lerp(vd, 1 - Math.exp(-3 * dt)); const a = o.a, q = v3(f.x + (r.x * Math.sin(a) * o.sd + this.dir.x * Math.cos(a)) * o.r, f.y + o.h - .5, f.z + (r.z * Math.sin(a) * o.sd + this.dir.z * Math.cos(a)) * o.r); this.inside(q); this.ground(q, .45); o.p.lerp(q, this.cut ? 1 : 1 - Math.exp(-14 * dt)); this.fov = 46; }
    const lead = f.clone().addScaledVector(s.v, .10); this.tgt.lerp(lead, this.cut ? 1 : 1 - Math.exp(-13 * dt)); const D = o.p.distanceTo(this.tgt); if (!o.follow) { const w = clamp(2 * Math.atan(2.3 / D) * 57.3, 9, 58); this.fov = this.cut ? w : damp(this.fov, w, 3, dt); } c.position.copy(o.p); c.up.copy(Y); c.lookAt(this.tgt); const j = .0016; c.rotateX(this.n(3.1) * j); c.rotateY(this.n(2.3) * j * 1.5); c.fov = this.fov; this.fd = D; this.dof = o.follow ? .25 : .10;
  }
  /** slow orbit used behind the menus */
  portrait(rig, s, dt, k = 0, n = 1) {
    if (k === 3) { // everybody in the room, side by side in front of the hut
      this.t += dt; const c = this.cam, f = rig.focus, wide = c.aspect > 1.2, q = v3(n > 1 ? 0 : f.x, f.y, f.z), W = 1.7 + 1.55 * (n - 1), a = -.5 + Math.sin(this.t * .11) * .12, fov = 30, h = Math.tan(fov / 2 / 57.3), D = Math.max(5.4, W / (2 * h * c.aspect * (wide ? .5 : .84)) + .8 * (n - 1)), p = v3(q.x + Math.sin(a) * D, q.y + .1, q.z + Math.cos(a) * D); this.ground(p, .6); const r = v3(Math.cos(a), 0, -Math.sin(a)), t = q.clone().addScaledVector(r, -D * h * c.aspect * (wide ? .30 : 0)); t.y -= D * h * (wide ? .16 : .42); this.cut = this.pk !== k + n * 10 || this.fresh ? 1 : 0; this.pk = k + n * 10; this.fresh = 0;
      c.position.copy(p); c.up.copy(Y); c.lookAt(t); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); this.fd = D; this.dof = .25; this.lm = 'portrait'; return;
    }
    this.t += dt; const c = this.cam, f = rig.focus, S = [[2.7, .55, .12, 31, .55], [1.5, .95, .52, 26, .8], [5.6, -.75, .5, 34, .3], [2.2, 2.5, .2, 34, .5]][k % 4], a = s.yaw + S[1] + Math.sin(this.t * .11) * .28, p = v3(f.x + Math.sin(a) * S[0], f.y + S[2] + Math.sin(this.t * .17) * .05, f.z + Math.cos(a) * S[0]); this.ground(p, .5); const wide = c.aspect > 1.2 ? 1 : 0, r = v3(Math.cos(a), 0, -Math.sin(a)); const t = v3(f.x, f.y + (k % 4 === 1 ? .36 : .12), f.z).addScaledVector(r, -S[0] * (k % 4 === 2 ? .02 : .20) * wide); this.cut = this.pk !== k || this.fresh ? 1 : 0; this.pk = k; this.fresh = 0;
    c.position.copy(p); c.up.copy(Y); c.lookAt(t); c.fov = S[3] * (wide ? 1 : 1.5); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.fd = p.distanceTo(f) - .12; this.dof = S[4]; this.lm = 'portrait';
  }
}
