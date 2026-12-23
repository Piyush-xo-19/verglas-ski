// Game flow: menu -> start -> run -> crash / finish -> results -> replay.
import * as THREE from 'three';
import { U, clamp, lerp, smooth, damp } from './shared.js';
import { TIMES } from './sky.js';
import { Skier, STEP } from './skier.js';
import { Cam, CAMS, CAM_NAMES } from './camera.js';
export const EVENTS = { free: { name: 'Free ride', note: 'The whole mountain. Tricks, speed and near misses score.' }, dh: { name: 'Downhill', note: 'Four kilometres against the clock. Stay between the gates.' }, gs: { name: 'Giant slalom', note: 'Round every gate, red then blue. A miss costs two seconds.' } };
export const GRADES = ['Red', 'Black', 'Blue'];
const MEDAL = { gs: [[90, 100, 120], [94, 105, 125], [92, 103, 122]], dh: [[132, 143, 162], [124, 134, 152], [140, 152, 170]], free: [[7000, 3500, 1500], [8000, 4000, 1800], [8000, 4000, 1800]] };
const V = () => new THREE.Vector3(), GR = [null, 'Mute', 'Safety', 'Tail'];
export const fmt = t => { if (t == null) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };

export class Game {
  constructor(o) {
    Object.assign(this, o); this.sk = new Skier(this.world, this.forest); this.cam = new THREE.PerspectiveCamera(56, 1, .1, 60000); this.C = new Cam(this.cam, this.world, this.forest); this.state = 'menu'; this.sel = { event: 'free', route: 0, time: 'golden' }; this.acc = 0; this.slow = 1; this.t = 0; this.portrait = 0; this.fade = 1; this.fadeTo = 0; this.bars = .06; this.best = this.store.best ||= {}; this.rec = null; this.clock = 0; this.blurK = 1; this.feed = []; this.zero = { steer: 0, pitch: 0, tuck: 0, brake: 0, jump: false, grab: null, push: 0, lookX: 0, lookY: 0, back: false };
    const on = this.sk.on, live = () => this.state !== 'replay'; on.takeoff = e => { this.air0 = this.sk.c.clone(); }; on.plant = () => { this.audio.plant(); if (live()) this.input.rumble(0, .15, 40); };
    on.land = e => { const k = clamp(e.vn / 9, 0, 1.3); this.audio.land(k); if (live()) this.input.rumble(k * .9, k * .6, 120 + 160 * k); this.C.shake = Math.max(this.C.shake, k * .9); const p = this.sk.c.clone(); p.y = this.world.height(p.x, p.z); this.fx.burst(p, this.sk.v, 12 + k * 46, 1.2 + k * 2.6, .5 + .5 * k); if (!e.crash && live()) this.trick(e); };
    on.crash = e => { this.audio.hit(clamp(e.speed / 22, .3, 1)); if (live()) this.input.rumble(1, 1, 420); this.C.shake = 1.4; const p = this.sk.c.clone(); p.y = this.world.height(p.x, p.z); this.fx.burst(p, this.sk.v, 70, 3.2, 1.2); if (live()) { this.run.crashes++; this.combo = 0; this.why = e.why; } this.crashT = 0; };
    on.bump = v => { this.audio.hit(.25); this.C.shake = Math.max(this.C.shake, .4); if (live()) this.input.rumble(.5, .3, 90); }; on.scrape = () => { if (live()) this.input.rumble(.5, .5, 60); }; on.brush = t => { this.audio.brush(); const p = V().set(t.x, this.sk.c.y + .6, t.z); this.fx.burst(p.lerp(this.sk.c, .5), this.sk.v, 26, 1.4, .8); };
    on.near = e => { if (live() && this.state === 'run') this.score('Close shave', Math.round(60 + e.s * 5)); };
    this.props.onhit = p => { this.audio.gate(true); if (live()) this.input.rumble(.35, .5, 70); };
    this.setTime(this.store.time || 'golden'); this.toMenu(true);
  }
  setTime(k) { this.sel.time = TIMES[k] ? k : 'golden'; this.sky.set(this.sel.time); this.world.relight(); const t = TIMES[this.sel.time]; U.uWind.value.set(t.wind * .9, t.wind * -.35); U.uSnowfall.value = t.storm || 0; this.sk.wind.set(U.uWind.value.x * .5, 0, U.uWind.value.y * .5); this.sun.color.setRGB(U.uSunCol.value.x, U.uSunCol.value.y, U.uSunCol.value.z); }
  key() { return `${this.sel.event}.${this.sel.route}`; }
  medal(v = this.best[this.key()], e = this.sel.event, r = this.sel.route) { if (v == null) return null; const m = MEDAL[e][r]; const i = e === 'free' ? m.findIndex(q => v >= q) : m.findIndex(q => v <= q); return i < 0 ? null : ['Gold', 'Silver', 'Bronze'][i]; }
  target() { return MEDAL[this.sel.event][this.sel.route]; }
  flash() { this.fade = 1; this.fadeTo = 0; }
  toMenu(first) { this.state = 'menu'; this.props.hutShadow(false); this.rec = first ? null : this.rec; this.place(); this.props.setCourse(this.sel.event, this.sel.route); this.C.fresh = 1; this.flash(); this.ui.show(first ? 'title' : 'setup'); }
  place() { const s = this.sk; s.reset(0, 46.2, 0); s.crashed = 0; this.rig.rag = null; this.rig.fr = null; this.rig.sp = {}; this.world.clearTrails(); this.fx.tr = {}; this.acc = 0; this.slow = 1; this.safe = null; this.finT = 0; this.props.openWand(0); this.rig.lookT = null; }
  begin() {
    this.props.hutShadow(true); this.place(); this.props.setCourse(this.sel.event, this.sel.route); const timed = this.sel.event !== 'free'; this.state = timed ? 'count' : 'run'; this.count = 3.4; this.lastBeep = 4; this.clock = 0; this.gi = 0; this.pen = 0; this.points = 0; this.combo = 0; this.comboT = 0; this.run = { crashes: 0, top: 0, air: 0, best: null, splits: [], missed: 0, tricks: 0, dist: 0 }; this.rec = { d: [], ev: [], n: 0, event: this.sel.event, route: this.sel.route, time: this.sel.time }; this.sk.invuln = 1; this.C.mode = this.store.cam && CAMS.includes(this.store.cam) ? this.store.cam : 'chase'; this.C.snap(); this.flash(); this.input.clear(); this.ui.show('hud'); this.feed.length = 0; this.tips = this.store.tips || 0; this.tipT = 1.2;
    if (!timed) this.ui.msg(EVENTS.free.name, this.world.routes[this.sel.route].name);
  }
  // ---- scoring
  score(name, pts) { if (this.sel.event !== 'free') { this.ui.trick(name, null); return; } this.combo = Math.min(this.combo + 1, 8); this.comboT = 7; const p = Math.round(pts * (1 + (this.combo - 1) * .25)); this.points += p; this.ui.trick(name, p, this.combo); }
  trick(e) {
    if (e.air > this.run.air) this.run.air = e.air; if (e.air < .55) return; const s = Math.abs(e.spin) * 57.3, f = Math.round(Math.abs(e.flip) / 6.283 + .12), sp = Math.round(s / 180) * 180, n = []; if (this.sk.sw && sp % 360 === 0) n.push('Switch'); if (f) n.push((f > 1 ? 'Double ' : '') + (e.flip > 0 ? 'Front flip' : 'Backflip')); if (sp) n.push(String(sp)); const g = e.name && e.grab > .18; if (g) n.push(e.name); const plain = !f && !sp && !g; if (plain) n.push(e.air > 1.4 ? 'Huge air' : 'Air'); const q = clamp(e.q, .2, 1); if (q > .93 && !plain) n.push('stomped');
    const p = (e.air * 130 + sp / 180 * 210 * (1 + sp / 1080) + f * 780 + (g ? 160 + e.grab * 300 : 0)) * (.55 + .5 * q); this.run.tricks++; const name = n.join(' '); if (!this.run.best || p > this.run.best.p) this.run.best = { p, name }; this.score(name, p);
  }
  // ---- per frame
  frame(dt) {
    dt = Math.min(dt, .1); this.t += dt; const I = this.input; I.play(this.state === 'run' || this.state === 'count'); const i = I.poll(dt), s = this.sk; U.uTime.value += dt; let step = 0, inp = this.zero, idle = 0; const st = this.state; this.fade = damp(this.fade, this.fadeTo, 5, dt); if (I.take('mute')) this.audio.mute(!this.audio.muted);
    if (st === 'menu') { idle = 1; this.ui.nav(I); }
    else if (st === 'pause') { this.ui.nav(I); if (I.take('pause')) this.resume(); return this.draw(0); }
    else if (st === 'count') { idle = clamp(this.count / 2, .2, 1); this.count -= dt; const k = Math.ceil(this.count); if (k < this.lastBeep && k <= 3) { this.lastBeep = k; this.audio.beep(k <= 0); this.ui.count(k > 0 ? k : 'Go'); if (k <= 0) { this.state = 'run'; I.rumble(.3, .6, 160); this.kick = 1; } } if (I.take('pause')) this.pause(); }
    else if (st === 'run') { inp = i; step = 1; if (I.take('pause')) return this.pause(); if (I.take('cam')) this.nextCam(); if (I.take('restart')) return this.begin(); if (s.mode === 'crash') { inp = this.zero; this.crashT += dt; if ((this.crashT > 1.1 && I.take('ok')) || this.crashT > 4.2) this.respawn(); } else I.take('ok'); }
    else if (st === 'finish') { step = 1; this.finT += dt; inp = this.finI ||= { ...this.zero }; inp.brake = s.speed > .8 ? 1 : 0; const back = this.props.finX - s.c.x; inp.steer = s.speed > 9 ? 0 : 0; if (this.finT > 2.6 && !this.shown) { this.shown = 1; this.results(); } if (this.shown) this.ui.nav(I); }
    else if (st === 'replay') { this.replayTick(dt, I); }
    // simulation
    const want = s.mode === 'crash' && st === 'run' ? (this.crashT < .9 ? .32 : 1) : 1; this.slow = damp(this.slow, want, 7, dt); const sdt = dt * (st === 'replay' ? this.rs : this.slow);
    if (step) { this.acc += sdt; let n = 0; const r = this.rec; while (this.acc >= STEP && n < 60) { this.acc -= STEP; n++; if (st === 'run' && r && r.n < 240 * 400) { r.d.push(inp.steer, inp.pitch, inp.tuck, inp.brake, (inp.jump ? 1 : 0) + 2 * GR.indexOf(inp.grab), inp.push); r.n++; } else if (st === 'finish' && r) { r.d.push(0, 0, 0, inp.brake, 0, 0); r.n++; } s.step(inp); if (st === 'run' && s.mode !== 'crash') this.track(STEP); } if (st === 'run' || st === 'finish') this.clockTick(sdt, s); }
    // pose at the exact display time, a fraction of a step ahead of the physics
    const ox = s.c.x, oy = s.c.y, oz = s.c.z, cr = s.mode === 'crash'; if (!cr && (step || st === 'replay')) s.c.addScaledVector(s.v, this.acc); const rI = st === 'replay' ? this.ri : inp; if (st !== 'menu' && st !== 'count') this.lookAhead(s); else this.rig.lookT = null;
    if (cr) s.crashed = 1; else s.crashed = damp(s.crashed, 0, .05, sdt); this.rig.update(s, rI, sdt || 1e-4, idle); this.fx.skis(s, this.rig, sdt); this.fx.tracks(s, this.rig);
    if (st === 'menu') this.C.portrait(this.rig, s, dt, this.portrait); else { const mode = st === 'replay' ? this.rcam : st === 'finish' ? 'broadcast' : this.C.mode; this.C.update(s, this.rig, st === 'replay' ? this.zero : i, st === 'replay' ? Math.max(sdt, 1e-4) : dt, mode); }
    if (!cr) s.c.set(ox, oy, oz); this.props.update(sdt, s, this.cam, step || st === 'replay'); if (this.kick) { this.kick = Math.max(0, this.kick - dt * .9); this.props.openWand(Math.sin(clamp((1 - this.kick) * 2.4, 0, 1) * 1.57)); } else if (st === 'run' && this.sel.event === 'free') this.props.openWand(1);
    this.fx.update(sdt, this.cam, st === 'menu' ? V() : s.v, TIMES[this.sel.time].storm); this.audio.update(s, st === 'run' || st === 'finish' || st === 'replay', st === 'replay' ? clamp(this.rs, .4, 1) : lerp(.5, 1, this.slow)); if (st === 'run') { this.ui.hud(this, dt); if (s.speed > 9 && this.t > (this.brT || 0) && s.mode === 'ground') { this.audio.breath(); this.brT = this.t + 1.6 + Math.random(); } if (s.mode === 'ground') { const k = clamp(s.skid / 14 + Math.max(0, s.gf - 1.6) * .22, 0, .7); if (k > .12) I.rumble(k * .35, k * .55, 60); } }
    this.draw(sdt);
  }
  lookAhead(s) { const r = this.world.routes[this.sel.route], w = this.world, L = 12 + s.speed * 1.1, q = this._l ||= V(); let tx, z = s.c.z + L; const g = this.props.gates[this.gi]; if (g && this.sel.event === 'gs') { z = s.c.z + 9 + s.speed * .7; tx = this.props.line(z, this.gi); } else tx = w.routeX(r, z); if (Math.abs(tx - s.c.x) > 60) { this.rig.lookT = null; return; } q.set(tx - s.c.x, w.height(tx, z) + 1.4 - s.c.y, z - s.c.z).normalize(); const v = this._v ||= V(); v.copy(s.v).normalize(); if (s.speed < 2) v.copy(q); this.rig.lookT = v.lerp(q, .55).normalize(); }
  track(dt) { // gates, clock, safe spots, finish
    const s = this.sk, G = this.props.gates; this.clock += dt; this.run.top = Math.max(this.run.top, s.speed); this.run.dist += s.speed * dt; if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;
    const g = G[this.gi]; if (g && s.c.z > g.z) { const a = Math.min(g.x0, g.x1) - .8, b = Math.max(g.x0, g.x1) + .8, ok = s.c.x > a && s.c.x < b; this.gi++; if (!ok) { this.pen += 2; this.run.missed++; this.audio.gate(false); this.ui.split('Missed gate', '+2.00', 'bad'); } else { const bs = this.best[this.key() + '.s']?.[g.n], d = bs != null ? this.clock + this.pen - bs : null; this.audio.gate(true); if (this.sel.event === 'dh' || g.n % 6 === 5) this.ui.split(fmt(this.clock + this.pen), d == null ? '' : (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2), d == null ? '' : d < 0 ? 'good' : 'bad'); } this.run.splits[g.n] = this.clock + this.pen; }
    if ((this.sfT = (this.sfT || 0) - dt) <= 0) { this.sfT = .4; if (s.mode === 'ground' && s.bal > .75) { const m = this.world.masks(s.c.x, s.c.z, {}); let free = m.rock < .3; this.forest.query(s.c.x, s.c.z, 4, 'T', t => { if (Math.hypot(t.x - s.c.x, t.z - s.c.z) < 3.2) free = false; }); if (free) { this.safe2 = this.safe; this.safe = { x: s.c.x, z: s.c.z, yaw: Math.atan2(s.v.x, s.v.z) }; } } }
    if (s.off > 1.2) { this.ui.msg('Out of bounds', ''); this.respawn(true); } if (s.still > 7 && this.sel.event !== 'free' && !this.stillT) { this.stillT = 1; } if (s.c.z > this.props.finZ && this.state === 'run') this.finish();
  }
  clockTick() { }
  respawn(edge) {
    const s = this.sk, w = this.world, r = w.routes[this.sel.route]; let p = this.safe2 || this.safe || { x: 0, z: 50, yaw: 0 }; if (edge) { const z = clamp(s.c.z, 60, this.props.finZ - 60); p = { x: w.routeX(r, z), z, yaw: 0 }; } const yaw = clamp(p.yaw, -.9, .9); this.rec.ev.push({ k: this.rec.n, p: [p.x, p.z, yaw, 2.5] }); this.put([p.x, p.z, yaw, 2.5]); this.safe = this.safe2 = null; this.flash(); this.input.clear();
  }
  put(p) { const s = this.sk; s.reset(...p); s.top = this.run?.top || 0; this.rig.rag = null; this.rig.fr = null; this.C.snap(); this.fx.tr = {}; this.slow = 1; }
  finish() {
    this.state = 'finish'; this.finT = 0; this.shown = 0; const total = this.clock + this.pen, k = this.key(), v = this.sel.event === 'free' ? Math.round(this.points + this.run.top * 3.6 * 4) : total; this.final = v; const old = this.best[k]; this.isBest = old == null || (this.sel.event === 'free' ? v > old : v < old); this.old = old; if (this.isBest) { this.best[k] = v; if (this.sel.event !== 'free') this.best[k + '.s'] = this.run.splits.slice(); } this.save(); this.audio.beep(true); this.input.rumble(.4, .7, 260); this.ui.msg(this.sel.event === 'free' ? `${v.toLocaleString('en')} points` : fmt(total), this.isBest && old != null ? 'New best' : 'Finish'); this.C.shot = null;
  }
  results() { const r = this.run, f = this.sel.event === 'free'; this.ui.results({ title: `${EVENTS[this.sel.event].name}, ${this.world.routes[this.sel.route].name}`, big: f ? this.final.toLocaleString('en') : fmt(this.final), unit: f ? 'points' : '', medal: this.medal(this.final), next: this.nextMedal(), best: this.isBest ? (this.old != null ? 'New personal best' : 'First time on the board') : `Best ${f ? this.old.toLocaleString('en') : fmt(this.old)}`, rows: [['Top speed', this.ui.speed(r.top)], ['Longest air', r.air ? `${r.air.toFixed(1)} s` : '–'], ...(f ? [['Best trick', r.best?.name || '–'], ['Tricks landed', r.tricks]] : [['Gates missed', `${r.missed} of ${this.props.gates.length}`], ['Penalty', `+${this.pen.toFixed(2)}`]]), ['Falls', r.crashes]] }); }
  nextMedal() { const m = this.target(), f = this.sel.event === 'free', v = this.final, i = m.map(q => f ? v >= q : v <= q).indexOf(true), n = ['Gold', 'Silver', 'Bronze']; const k = i < 0 ? 2 : i - 1; return k < 0 ? '' : `${n[k]} ${f ? 'from ' + m[k].toLocaleString('en') : 'under ' + fmt(m[k])}`; }
  pause() { if (this.state === 'pause') return; this.prev = this.state; this.state = 'pause'; this.ui.show('pause'); this.audio.update(this.sk, false); }
  resume() { this.state = this.prev === 'pause' ? 'run' : this.prev; this.ui.show(this.state === 'replay' ? 'replay' : 'hud'); this.input.clear(); this.last = 0; }
  nextCam() { const l = CAMS; this.C.mode = l[(l.indexOf(this.C.mode) + 1) % l.length]; this.store.cam = this.C.mode; this.save(); this.ui.msg('', CAM_NAMES[this.C.mode]); }
  // ---- replay: the recorded inputs go back through the same physics
  replay() { const r = this.rec; if (!r?.n) return; this.sel.event = r.event; this.sel.route = r.route; if (r.time !== this.sel.time) this.setTime(r.time); this.place(); this.props.setCourse(r.event, r.route); this.sk.invuln = 1; this.state = 'replay'; this.rk = 0; this.re = 0; this.rs = 1; this.rcam = 'broadcast'; this.ri = { ...this.zero }; this.C.snap(); this.C.shot = null; this.flash(); this.input.clear(); this.ui.show('replay'); this.gi = 0; }
  replayTick(dt, I) {
    const r = this.rec, s = this.sk, i = this.ri; const slowBtn = I.s.jump || I.s.brake > .4; const auto = s.mode === 'air' && s.airTime > .25 && s.tti > .22 ? .42 : 1; this.rs = damp(this.rs, slowBtn ? .22 : I.s.tuck > .4 ? 2.4 : auto, 6, dt); if (I.take('cam') || I.take('right')) { const l = ['broadcast', 'chase', 'far', 'helmet']; this.rcam = l[(l.indexOf(this.rcam) + 1) % 4]; this.ui.msg('', CAM_NAMES[this.rcam]); } if (I.take('backm') || I.take('pause')) return this.endReplay();
    this.acc += dt * this.rs; let n = 0; while (this.acc >= STEP && n < 90) { this.acc -= STEP; n++; if (this.rk >= r.n) return this.endReplay(); while (r.ev[this.re] && r.ev[this.re].k <= this.rk) this.put(r.ev[this.re++].p); const k = this.rk * 6, d = r.d, b = d[k + 4]; i.steer = d[k]; i.pitch = d[k + 1]; i.tuck = d[k + 2]; i.brake = d[k + 3]; i.jump = !!(b & 1); i.grab = GR[b >> 1] || null; i.push = d[k + 5]; s.step(i); this.rk++; const g = this.props.gates[this.gi]; if (g && s.c.z > g.z) this.gi++; }
    this.ui.progress(this.rk / r.n);
  }
  endReplay() { this.toMenu(); }
  save() { this.store.time = this.sel.time; this.onsave?.(); }
  draw(sdt) {
    const s = this.sk, c = this.cam, fo = this.rig.focus, T = TIMES[this.sel.time], q = this.quality, menu = this.state === 'menu' || this.prev === 'menu' && this.state === 'pause', set = this.store.set; const f = V().copy(fo); if (f.distanceTo(c.position) > 45) f.sub(c.position).setLength(45).add(c.position);
    // sun shadow: a texel-snapped box around the action
    const R = menu ? 9 : q.shadowR, sc = this.sun.shadow.camera; if (sc.right !== R) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.updateProjectionMatrix(); U.uShadowR.value = R; } const px = 2 * R / this.sun.shadow.mapSize.x, D = U.uSunDir.value, rx = V().crossVectors(new THREE.Vector3(0, 1, 0), D).normalize(), ry = V().crossVectors(D, rx), a = f.dot(rx), b = f.dot(ry); f.addScaledVector(rx, Math.round(a / px) * px - a).addScaledVector(ry, Math.round(b / px) * px - b); U.uFocus.value.copy(f); this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(D, 200); this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
    const mode = this.state === 'replay' ? this.rcam : this.C.lm; this.rig.visible(true, mode === 'helmet' && s.mode !== 'crash'); this.world.updateTrails(fo.x, fo.z); this.world.update(c); this.forest.update(c, f); const cine = menu || this.state === 'replay' || this.state === 'finish'; this.bars = damp(this.bars, cine && !(this.state === 'finish' && this.shown) ? .075 : 0, 4, .016);
    const dof = set.dof && (menu || mode === 'broadcast') ? (this.C.dof || 0) : 0; this.post.render(this.scene, c, { focus: mode === 'broadcast' || mode === 'helmet' ? V().set(0, -1e5, 0) : fo, blur: set.blur && !menu && sdt ? .55 * (mode === 'broadcast' ? .4 : 1) * smooth(0, 1, 1) : 0, dof, fd: this.C.fd, cut: this.C.cut, exposure: T.exposure, key: T.key, dt: sdt || .016, wb: this.sky.wb, frost: (T.storm ? .16 : 0) + (s.mode === 'crash' ? .3 * smooth(0, .4, s.crashT) : 0) + clamp(s.powder * s.speed * .002, 0, .05), fade: clamp(this.fade, 0, 1), bars: this.bars, shafts: T.storm ? 0 : .05 }); this.C.cut = 0;
  }
}
