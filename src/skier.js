// Ski physics, fixed 240 Hz. Forces only: gravity, leg spring on the snow, edge grip, friction, air drag, angular momentum.
// World axes: +Z is downhill, +Y up; facing +Z, left is +X. Yaw 0 looks down +Z and grows to the left.
import * as THREE from 'three';
import { clamp, lerp, smooth, damp } from './shared.js';
import { airAt } from './peaks.js';
const V = () => new THREE.Vector3(), wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
/** the flat heading whose projection onto the slope n points along d. Reading d's heading straight off would be a few degrees out on any traverse */
const headingOf = (d, n) => { const k = d.y / n.y; return Math.atan2(d.x - k * n.x, d.z - k * n.z); };
export const MASS = 90, G = 9.81, STEP = 1 / 240;
const K = 9200, C = 2 * Math.sqrt(K * MASS) * .62, LEG_MAX = 1.0, LEG_MIN = .46, SAG = MASS * G / K, SIDECUT = 17.5;

export class Skier {
  constructor(world, forest) {
    this.w = world; this.f = forest; this.c = V(); this.v = V(); this.n = V().set(0, 1, 0); this.fw = V(); this.lf = V(); this.q = new THREE.Quaternion(); this.L = V(); this.acc = V(); this.t1 = V(); this.t2 = V(); this.t3 = V(); this.m = {}; this.g = { x: 0, z: 0 };
    this.on = {}; this.assist = 1; this.draft = 1; this.wind = V(); this.reset(0, 40, 0);
  }
  emit(k, e) { this.on[k]?.(e); }
  reset(x, z, yaw, speed = 0) {
    this.w.normal(x, z, this.n); this.c.set(x, this.w.height(x, z), z).addScaledVector(this.n, .86); this.yaw = yaw; this.v.set(Math.sin(yaw), 0, Math.cos(yaw)); this.v.addScaledVector(this.n, -this.v.dot(this.n)).normalize().multiplyScalar(speed);
    Object.assign(this, { mode: 'ground', crashed: 0, yawRate: 0, phi: 0, phiV: 0, beta: 0, N: MASS * G, side: 0, leg: .86, legT: .86, load: 0, pop: 0, tuck: 0, brake: 0, wedge: 0, sw: 0, swT: 0, air: 0, bal: 1, gf: 1, edge: 0, skid: 0, crashT: 0, still: 0, airTime: 0, spin: 0, flip: 0, grab: 0, grabT: 0, absorb: 0, wind0: 0, wind1: 0, impact: 0, speed, d: .86, plant: 0, dist: 0, top: 0, slopeDeg: 0, turnSide: 1, rough: 0, brush: 0, pushPh: 0, pushing: 0, hock: 0, tk: 0, popK: 0, popSteer: 0, popPitch: 0, nm: 0, over: 0, lost: false, powder: 0, ice: 0, grabName: null, plantSide: 1, tti: 9, agl: 0, off: 0, invuln: 1 }); this.L.set(0, 0, 0); this.basis();
  }
  basis() { const n = this.n; this.fw.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.fw.addScaledVector(n, -this.fw.dot(n)).normalize(); this.lf.crossVectors(n, this.fw); }
  /** i: { steer -1..1 right+, pitch -1..1 (forward+), tuck, brake, jump, grab, push } */
  step(i, dt = STEP) {
    if (this.mode === 'crash') { this.crashT += dt; return; }
    this.invuln = Math.max(0, this.invuln - dt); this.tuck = damp(this.tuck, i.tuck * (this.mode === 'air' ? 1 : 1 - .3 * smooth(.6, 1, Math.abs(i.steer))), 8, dt); this.open = damp(this.open || 0, smooth(.35, .85, Math.abs(i.steer)), 8, dt);   /* the tuck holds as long as it is asked for; the hips give a little in a hard turn, so that the skis still come round */ this.brake = damp(this.brake, i.brake, 9, dt); this.bal = Math.min(1, this.bal + dt * .34); this.brush = damp(this.brush, 0, 5, dt);
    if (this.w.solid) this.w.solid.yr = this.c.y - .30; this.w.gulf = !!this.w.cracks; /* only for the skis is there nothing under a crevasse */ this.mode === 'air' ? this.stepAir(i, dt) : this.stepGround(i, dt); this.w.gulf = false; if (this.mode !== 'crash') this.collide(dt);
    this.speed = this.v.length(); this.top = Math.max(this.top, this.speed); this.dist += this.speed * dt; this.impact = damp(this.impact, 0, 6, dt); this.plant = Math.max(0, this.plant - dt);
    if (!Number.isFinite(this.c.x + this.v.x)) this.reset(0, 40, 0);
  }
  drag(cda, dt) { const rel = this.t1.copy(this.v).sub(this.wind), s = rel.length(); this.acc.addScaledVector(rel, -.5 * (this.w.peak ? airAt(this.c.y + this.w.peak.off) : .96) * cda * this.draft * s / MASS); }      // air at ~2800 m, -8 C; on the real mountains it thins with altitude
  stepGround(i, dt) {
    const w = this.w, c = this.c, v = this.v, h = w.height(c.x, c.z, this.g), n = this.n, m = w.masks(c.x, c.z, this.m), px = n.x, pz = n.z; n.set(-this.g.x, 1, -this.g.z).normalize(); this.rough = damp(this.rough, (Math.abs(n.x - px) + Math.abs(n.z - pz)) / dt, 8, dt);
    const d = this.d = (c.y - h) * n.y, dd = v.dot(n); this.basis(); const powder = 1 - m.groom, ice = m.ice, rock = !w.peak && w.bare(c.x, c.z) > .55; /* on the real mountains one rides over rock without falling for it */ this.powder = powder; this.ice = ice; this.slopeDeg = Math.acos(n.y) * 57.3;

    // ---- legs: a damped spring whose rest length is the skier's choice (crouch, stand, pop, absorb)
    this.absorb = Math.max(0, this.absorb - dt); const ready = i.jump && !this.pop; this.load = ready ? Math.min(1, this.load + dt * 2.6) : this.load;
    if (!i.jump && this.load > .12 && !this.pop) { this.pop = .20; this.popK = this.load; this.popSteer = Math.abs(i.steer) > .3 ? i.steer : this.wind0; this.popPitch = Math.abs(i.pitch) > .4 ? i.pitch : this.wind1; }
    if (i.jump) { this.wind0 = damp(this.wind0, i.steer, 9, dt); this.wind1 = damp(this.wind1, i.pitch, 9, dt); }
    let tgt = lerp(.90, .63, this.tuck); tgt = lerp(tgt, .76, this.brake); tgt -= .07 * Math.min(1, Math.abs(this.phi)) + .03 * smooth(8, 25, this.speed); if (this.load && !this.pop) tgt = lerp(tgt, .56, this.load); if (this.absorb) tgt = Math.min(tgt, .60);
    if (this.pop) { this.pop -= dt; tgt = lerp(.91, .99, this.popK); if (this.pop <= 0) { this.pop = 0; this.load = 0; } }
    this.legT = this.pop ? tgt : damp(this.legT, tgt, this.absorb ? 24 : 9, dt); let F = K * (this.legT + SAG - d) - C * (dd > 0 && this.pop ? .15 : 1) * dd; if (d < LEG_MIN) F += 60000 * (LEG_MIN - d) - 900 * Math.min(0, dd);
    F = d > LEG_MAX ? 0 : clamp(F, 0, 14000); const N = this.N = F; this.leg = d; this.acc.set(0, -G, 0).addScaledVector(n, N / MASS);

    // ---- steering: the rider commands an inclination, the skis have to earn the turn
    const f = this.fw, l = this.lf, vt = this.t2.copy(v).addScaledVector(n, -dd), s = vt.length(); const psiV = s > .6 ? headingOf(vt, n) : this.yaw, gN = Math.max(2, N / MASS);
    const steer = Math.sign(i.steer) * Math.pow(Math.abs(i.steer), 1.2), lim = lerp(.36, 1.17, smooth(2, 13, s)) * lerp(1, .62, this.tuck * (1 - .92 * this.open)) * lerp(1, .92, powder);   // 65 degrees over at full stick, as in a World Cup turn
    this.phiC = steer * lim;
    const wn = lerp(10.5, 9.5, smooth(10, 32, s)); this.phiV += ((this.phiC - this.phi) * wn * wn - 2 * .92 * wn * this.phiV) * dt; const p0 = this.phi; this.phi += this.phiV * dt; if (p0 * this.phi < 0 && Math.abs(this.phiC) > .35 && s > 4) { this.plant = .42; this.plantSide = this.phiC > 0 ? -1 : 1; this.emit('plant'); }
    if (Math.abs(this.phi) > .15) this.turnSide = Math.sign(this.phi);
    const eg = this.edge = clamp(this.phi * 1.12 + Math.sign(this.phi) * .20 * smooth(.05, .4, Math.abs(this.phi)), -1.25, 1.25), se = Math.abs(Math.sin(eg));
    let grip = (.42 + 2.15 * Math.max(se, Math.abs(Math.sin(this.phiC)) * .7 * smooth(.02, .2, Math.abs(this.phi)) * (this.phi * this.phiC > 0 ? 1 : 0))) * lerp(1, .52, ice) * lerp(1, .80, powder); const b0 = lerp(.055, .13, powder), bet = this.beta = s > .6 ? wrap(this.yaw - psiV) : 0;
    this.wedge = damp(this.wedge, this.brake * (1 - smooth(6, 9.5, s)), 8, dt); const hock = this.brake * smooth(6, 9.5, s); this.hock = damp(this.hock || 0, hock, 9, dt);
    // slip angle the rider holds: just enough for the turn, or skis thrown sideways to stop
    const lead = this.phi + clamp(this.phiC - this.phi, -.5, .5) * .75;   // the feet turn first, the body falls in after them
    const want = clamp(Math.tan(lead) * (N > 60 ? 1 : 0) / grip, -.965, .965); let bT = -b0 * Math.atanh(want); if (hock > .02) { const sd = Math.abs(i.steer) > .25 ? Math.sign(i.steer) : this.turnSide; bT = lerp(bT, -sd * 1.28, hock); }
    const path = s > 1.5 ? clamp(-(gN * Math.tan(this.phi)) / Math.max(s, 3), -2.6, 2.6) : 0; let wT = s > 1.5 ? path * (1 - hock) + clamp((bT - bet) * lerp(11, 8, hock), -4.2, 4.2) : -steer * 1.7; if (s < 5) wT = lerp(-steer * 1.7, wT, smooth(1.2, 5, s));
    if (N < 40) wT = this.yawRate; const aMax = lerp(34, 22, smooth(5, 25, s)); this.yawRate += clamp(wT - this.yawRate, -aMax * dt, aMax * dt); this.yaw = wrap(this.yaw + this.yawRate * dt);
    // side force from edges; past ~20 deg of slip the edge ploughs instead of holding
    const ab = Math.abs(bet), ab2 = ab > Math.PI / 2 ? Math.PI - ab : ab; let plough = lerp(lerp(.66, .30, ice), .88, powder); if (this.w.peak) plough = Math.max(plough, lerp(1.30, 1.08, ice) * Math.sqrt(1 - n.y * n.y) / Math.max(.4, n.y)); /* on a steep face the edges bite in: a rider can side-slip and stop there, slowly on ice */ grip = lerp(grip, plough, smooth(.22, .75, ab2)); const vl = vt.dot(l), vf = vt.dot(f);
    let Fl = 0; if (s > .05) { const sl = clamp(vl / Math.max(s, 1.2), -1, 1); Fl = -N * grip * Math.tanh(Math.asin(sl) / b0); const stop = Math.abs(vl) * MASS / dt * .6; Fl = clamp(Fl, -stop, stop); } 
    if (this.wedge > .02 || s < 1.2) { const hold = -vl * MASS / dt * .35, mx = N * .9; Fl = lerp(Fl, clamp(hold, -mx, mx), Math.max(this.wedge, 1 - smooth(.4, 1.2, s))); }
    // folded up over flat skis they glide: less rubs on the snow, less snow is pushed aside, and the slope pulls through. Most of what makes a tuck worth holding is here, the air alone would give a kilometre an hour in the first three seconds
    const tk = this.tuck * (1 - this.brake) * (N > 40 ? 1 : 0), fall = s > .6 ? Math.max(0, -vt.y / s) : 0, glide = tk * (1 - .6 * se) * G * (.09 * smooth(.02, .10, fall) + .20 * fall) * smooth(44, 20, s);
    const mu = lerp(lerp(.042, .026, ice), .072, powder) * (1 - .4 * tk * (1 - se)) + .048 * se * se + this.wedge * lerp(.34, .2, ice) + (rock ? .45 : 0); let Ff = -Math.sign(vf) * Math.min(N * mu, Math.abs(vf) * MASS / dt) - lerp(.30, .13, tk) * powder * vf * Math.abs(vf) * (N > 40 ? 1 : 0) + Math.sign(vf) * glide * MASS;
    // poles: from a standstill, on the flat and up a rise. The brake eases off without ever quite reaching nothing, so it is asked whether it still bites. At walking pace the skis are set on their edges and carry him up a slope of up to some 16 degrees without sliding back
    const poling = i.push && this.brake < .12 ? smooth(7.4, 5.8, s) : 0; this.pushing = damp(this.pushing || 0, poling, 8, dt); if (poling > 0) { this.pushPh = ((this.pushPh || 0) + dt * 1.05) % 1; if (s < 6.5) Ff += this.pushPh > .28 && this.pushPh < .72 ? 420 * (1 - s / 7) : 0; const rise = f.y * MASS * G; if (rise > 0) Ff += Math.min(rise, .28 * N) * smooth(2.6, 1, vf) + (vf < 0 ? Math.min(-vf * MASS / dt * .2, .3 * N) : 0); }   /* the pose fades over a small speed range, so it does not flick to and fro at the threshold */
    this.acc.addScaledVector(l, Fl / MASS).addScaledVector(f, Ff / MASS); this.drag(lerp(lerp(.46, .20, this.tuck), .62, Math.max(this.brake, .6 * (this.load > .5 ? 0 : 0))), dt); this.side = Fl / MASS; this.skid = Math.sin(ab2) * s * (N > 60 ? 1 : 0); this.gf = damp(this.gf, Math.hypot(N, Fl) / (MASS * G), 14, dt);
    v.addScaledVector(this.acc, dt); c.addScaledVector(v, dt); this.air = 0;
    // riding switch after a half spin: skis pivot back round once settled
    if (this.sw) { this.swT += dt; }
    // ice wash-outs and rock cost balance
    if (this.gf > 4.6) this.bal -= dt * 1.2; if (rock && s > 5) { this.bal -= dt * 2.4; this.emit('scrape', s); } if (this.bal <= 0) return this.crash('balance');
    if (s < .35 && !i.push) this.still += dt; else this.still = 0;
    if (d > LEG_MAX + .015) this.takeoff(i);
  }
  /** over a crevasse, in the air by speed or by a jump: who drops below its edge, or meets the far wall, is in it. h: the ground here, 9 m lower inside one */
  pit(h) {
    const g = this.w.gap(this.c.x, this.c.z); if (g < -.45) { this.over = Math.max(this.over || 0, -g); if (this.c.y > h + 9 - .30) return false; } else { const o = this.over; if (!o) return false; this.over = 0; if (this.c.y - h > .34) { if (o > .7) this.emit('gap', { w: o * 2 }); return false; } }
    this.over = 0; this.w.gulf = false; this.crash('crevasse'); return true;
  }
  takeoff(i) {
    this.mode = 'air'; this.airTime = 0; this.spin = this.flip = 0; this.grabT = 0; this.grabName = null; this.basis(); const up = this.t1.copy(this.n).addScaledVector(this.lf, -Math.sin(this.phi) * .35).normalize(), z = this.t2.copy(this.fw).addScaledVector(up, -this.fw.dot(up)).normalize(), x = this.t3.crossVectors(up, z);
    this.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z)); const k = this.pop || this.load > .1 ? Math.max(this.popK || 0, this.load) : 0, st = this.pop ? this.popSteer : i.steer, pt = this.pop ? this.popPitch : i.pitch;
    // whatever rotation the body carries off the lip is all it gets: L is conserved from here on
    const wy = Math.abs(st) > .3 ? -Math.sign(st) * (Math.abs(st) - .15) * 5.4 * k * smooth(.10, .35, k) : 0, wx = Math.abs(pt) > .45 ? Math.sign(pt) * (Math.abs(pt) - .2) * lerp(0, 5.0, k) : 0; const I = this.inertia(0); this.w0 = [wx, wy]; this.L.set(wx * I.x, wy * I.y + this.yawRate * .25 * I.y, 0).applyQuaternion(this.q);
    this.pop = this.load = this.wind0 = this.wind1 = 0; this.y0 = this.c.y; this.v0 = this.speed; this.emit('takeoff', { k });
  }
  inertia(t) { return this.I ||= V(), this.I.set(lerp(13.5, 6.2, t), lerp(4.4, 2.9, t), lerp(14, 7, t)); }          // kg m2: open -> tucked, skis included
  stepAir(i, dt) {
    this.airTime += dt; const c = this.c, v = this.v, q = this.q; this.acc.set(0, -G, 0); this.drag(lerp(.58, .34, this.tuck), dt); v.addScaledVector(this.acc, dt); c.addScaledVector(v, dt); this.gf = damp(this.gf, 0, 10, dt); this.N = 0; this.skid = 0;
    const gr = i.grab ? 1 : 0; this.grab = damp(this.grab, gr, 11, dt); if (gr) { this.grabT += dt; this.grabName = i.grab; } const t = Math.max(this.tuck, this.grab * .85); this.tk = damp(this.tk || 0, t, 9, dt); const I = this.inertia(this.tk);
    // torque-free rigid body: omega = R I^-1 R^T L
    const qi = this.qi ||= new THREE.Quaternion(); qi.copy(q).invert(); const o = this.t1.copy(this.L).applyQuaternion(qi); o.x /= I.x; o.y /= I.y; o.z /= I.z; const bx = o.x, by = o.y; this.spin += by * dt; this.flip += bx * dt;
    // limbs can still re-aim the body a little without any net momentum (the cat trick)
    const spinning = Math.abs(bx) + Math.abs(by) > .8; if (!spinning) { o.y += -i.steer * .9; o.x += i.pitch * .55; }
    o.applyQuaternion(q); const a = o.length(); if (a > 1e-6) { q.premultiply(qi.setFromAxisAngle(o.divideScalar(a), a * dt)); q.normalize(); }
    const h = this.w.height(c.x, c.z, this.g), n = this.n.set(-this.g.x, 1, -this.g.z).normalize(), up = this.t2.set(0, 1, 0).applyQuaternion(q); if (this.w.cracks && this.pit(h)) return; const hgt = (c.y - h) * n.y; this.d = hgt; this.agl = Math.max(0, hgt - .86);
    const vn = -v.dot(n); this.tti = vn > .1 ? Math.max(0, hgt - .8) / vn : 9; const tilt = Math.acos(clamp(up.dot(n), -1, 1));
    // spotting the landing: level out to the slope when nearly upright
    if (this.assist && this.tti < .75 && tilt > .01 && tilt < 1.15 && Math.abs(bx) < 3.2) { const ax = this.t3.crossVectors(up, n).normalize(), k = Math.min(tilt, dt * (1.0 + 2.4 * smooth(.75, .15, this.tti)) * this.assist * (spinning ? .6 : 1)); q.premultiply(qi.setFromAxisAngle(ax, k)); }
    const hold = this.w.peak && Math.abs(i.steer) < .1 && Math.abs(i.pitch) < .1 && Math.abs(by) < 2.2 && Math.abs(bx) < 2.2; // real mountains: hands off in the air and the skis find the way they are going, so a crevasse jump is fair
    if (hold && this.assist) this.L.multiplyScalar(Math.exp(-5 * dt)); /* whatever twist the take-off gave dies away */
    if (this.assist && (!spinning || hold) && (this.tti < .9 || hold) && Math.hypot(v.x, v.z) > 3) { const z0 = this.t3.set(0, 0, 1).applyQuaternion(q); let sl = wrap(headingOf(z0, n) - headingOf(this.t1.copy(v).addScaledVector(n, -v.dot(n)), n)); if (Math.abs(sl) > Math.PI / 2) sl = wrap(sl + Math.PI); q.premultiply(qi.setFromAxisAngle(this.t3.copy(n), -clamp(sl, -(hold ? 3 : 1.5) * dt, (hold ? 3 : 1.5) * dt) * this.assist)); }
    this.leg = damp(this.leg, lerp(.84, .60, this.tk) + .10 * smooth(.35, .05, this.tti) * (1 - this.tk), 9, dt); const z = this.t3.set(0, 0, 1).applyQuaternion(q); this.yaw = headingOf(z, n); this.phi = damp(this.phi, 0, 3, dt); this.phiV = 0;
    const fx = c.x - up.x * this.leg, fy = c.y - up.y * this.leg, fz = c.z - up.z * this.leg, fd = (fy - this.w.height(fx, fz)) * n.y;
    if (fd <= .02 && vn > 0 || hgt < .42) this.land(i, vn, tilt, hgt);
  }
  land(i, vn, tilt, hgt) {
    const v = this.v, n = this.n, psi = headingOf(this.t1.copy(v).addScaledVector(n, -v.dot(n)), n); let sl = wrap(this.yaw - psi), sw = 0; if (Math.abs(sl) > Math.PI / 2) { sw = 1; this.yaw = wrap(this.yaw + Math.PI); sl = wrap(this.yaw - psi); }
    const hs = Math.hypot(v.x, v.z), as = Math.abs(sl) * smooth(3, 8, hs), long = this.airTime > .28; const e = { air: this.airTime, vn, tilt, slip: as, spin: this.spin, flip: this.flip, sw, grab: this.grabT, name: this.grabName, drop: vn * vn / (2 * G), dist: 0 };
    const badTilt = tilt > lerp(.62, .95, this.assist), badSlip = as > 1.0, hard = vn > 11.5; e.q = 1 - clamp(tilt / .7, 0, 1) * .5 - clamp(as / 1.0, 0, 1) * .35 - smooth(5, 11, vn) * .35;
    if (long && (badTilt || badSlip || hard || hgt < .40)) { this.emit('land', { ...e, crash: 1 }); return this.crash(hard ? 'impact' : badTilt ? 'over-rotated' : 'caught an edge'); }
    this.mode = 'ground'; this.sw = sw ? 1 - this.sw : this.sw; this.swT = 0; this.yawRate = clamp(-sl * 3, -3, 3); this.grab = 0; this.impact = clamp(vn / 9, 0, 1.4); this.absorb = lerp(.12, .42, clamp(vn / 9, 0, 1)); this.legT = Math.min(this.legT, clamp(hgt - .05, .60, .86)); this.phi = clamp(-this.lfDot(), -.5, .5); this.load = this.pop = 0;
    if (long) this.bal -= clamp((tilt - .22) * .9, 0, .5) + clamp((as - .35) * .8, 0, .5) + smooth(7.5, 11.5, vn) * .5; if (this.bal <= 0) return this.crash('balance'); if (long || vn > 2) this.emit('land', e); this.air = 0;
  }
  lfDot() { const up = this.t2.set(0, 1, 0).applyQuaternion(this.q); this.basis(); return up.dot(this.lf); }
  /** trunks, lift towers and rocks are solid; branches are a thick, springy mass that grabs harder towards the trunk */
  collide(dt) {
    const c = this.c, v = this.v; if (!this.f) return; const s = this.speed, y = c.y; let near = 9;
    this.f.query(c.x, c.z, 7, 'T', t => {
      if (this.mode === 'crash') return; const dx = c.x - t.x, dz = c.z - t.z, r = Math.hypot(dx, dz), up = y - t.y; if (up > t.h || up < -1.5) return; const cr = t.cr * clamp(1 - Math.max(0, up - 1) / t.h, 0, 1) + .25; near = Math.min(near, r - cr); if (this.invuln) return;
      if (r < t.rad + .33) return this.strike(dx, dz, r, t.rad + .33, 'tree', t);
      const k = smooth(cr, cr * .5, r); if (k > 0 && s > 1) { v.multiplyScalar(Math.exp(-dt * k * (1.2 + .30 * s))); this.bal -= dt * k * s * .55 * smooth(3, 8, s); if (this.brush < .3) this.emit('brush', t); this.brush = 1; if (this.bal <= 0) { this.emit('hit', { t, vn: s * .5, why: 'tree' }); this.crash('tree'); } }
    });
    if (this.mode === 'crash') return;
    for (const o of this.w.solids || []) { const dz = c.z - o.z; if (dz > 3 || dz < -3) continue; const dx = c.x - o.x, r = Math.hypot(dx, dz); if (r < o.r + .33 && y - .85 < o.y1 && !this.invuln) { this.strike(dx, dz, r, o.r + .33, o.why, null, o.soft); if (this.mode === 'crash') return; } }
    { const e = this.w.nets?.end; if (e && c.z > e.z - .4 && c.z < e.z + 2 && v.z > 0 && c.x > e.x0 - 1 && c.x < e.x1 + 1 && y - .8 < this.w.height(c.x, c.z) + 1.8) { if (v.z > 9) return this.crash('net'); v.z *= -.2; v.x *= .8; c.z = e.z - .4; this.emit('bump', Math.abs(v.z)); } }
    for (const o of this.w.nets || []) { if (c.z < o.z0 || c.z > o.z1 || y - .8 > o.y(c.z) + 1.75) continue; const e = (c.x - o.x(c.z)) * o.s, vn = v.x * o.s; if (Math.abs(e) < .4 && e * vn < 0) { if (Math.abs(vn) > 9) return this.crash('net'); v.x *= -.2; v.z *= .9; c.x = o.x(c.z) + o.s * Math.sign(e || -vn) * .4; this.bal -= Math.abs(vn) * .06; this.emit('bump', Math.abs(vn)); } }
    this.f.query(c.x, c.z, 6, 'R', o => { const dx = c.x - o.x, dy = (y - .75) - o.y, dz = c.z - o.z, r = Math.hypot(dx, dy * 1.15, dz), R = o.rad * .92 + .16; if (r < R && !this.invuln) { const nx = dx / r, ny = dy / r, nz = dz / r, vn = -(v.x * nx + v.y * ny + v.z * nz); c.x += nx * (R - r); c.y += ny * (R - r); c.z += nz * (R - r); if (vn > 5 && !this.w.peak) return this.crash('rock'); if (vn > 0) { v.x += nx * vn; v.y += ny * vn; v.z += nz * vn; } if (vn > .5) { this.bal -= vn * .1; this.emit('bump', vn); } } });
    this.w.solid?.touch(this); if (this.mode === 'crash') return;
    if (near < 1.1 && near > -.5 && s > 13 && !this.nm && this.mode !== 'crash') { this.nm = 1; this.emit('near', { d: near, s }); } if (near > 2) this.nm = 0;
    if (this.w.peak) { if (!(this.tick = ((this.tick || 0) + 1) % 24)) { const o = this.w.along(this.w.routes[0], c.x, c.z, this.o ||= {}); this.lost = Math.abs(o.d) > o.w + 95; } } else this.lost = Math.abs(c.x) > 960 || c.z > 4075 || c.z < 12;
    if (this.lost) this.off += dt; else this.off = 0;
  }
  /** something upright and solid: a slow touch glances off and shuffles round it, a fast one hands the body over to the ragdoll with all its speed, so that it hits and wraps for real */
  strike(dx, dz, r, R, why, t, soft = 0) {
    const nx = dx / (r || 1), nz = dz / (r || 1), v = this.v, vn = -(v.x * nx + v.z * nz); this.c.x += nx * (R - r); this.c.z += nz * (R - r); if (vn <= 0) return; if (vn > 4.2 + soft) { this.emit('hit', { t, vn, why }); return this.crash(why); }
    v.x += nx * vn * 1.15; v.z += nz * vn * 1.15; if (this.speed < 2 && nz < .2) { const q = nx < 0 ? -1 : 1; this.c.x -= nz * q * .003; this.c.z += nx * q * .003; } if (vn > .5) { this.bal -= vn * .12; this.emit('bump', vn); }
  }
  crash(why) { if (this.mode === 'crash') return; if (this.mode === 'ground') { this.basis(); const l = this.lf.clone(), u = this.n.clone().addScaledVector(l, -Math.sin(this.phi)).normalize(), z = this.fw.clone().addScaledVector(u, -this.fw.dot(u)).normalize(); this.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(u, z), u, z)); } this.mode = 'crash'; this.crashT = 0; this.why = why; this.emit('crash', { why, speed: this.speed }); }
}
