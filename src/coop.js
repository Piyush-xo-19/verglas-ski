// Riding together: friends on the same mountain, the start that everybody hears at the same moment, team points and team times.
import * as THREE from 'three';
import { Net, newCode, invite } from './net.js';
import { Skier, STEP } from './skier.js';
import { TIMES } from './sky.js';
import { more } from './game.js';
import { clamp, lerp, damp, smooth } from './shared.js';
const V = () => new THREE.Vector3(), $ = s => document.querySelector(s), WHY = ['', 'balance', 'over-rotated', 'caught an edge', 'impact', 'tree', 'tower', 'finish', 'rock', 'net', 'friend', 'wall', 'house', 'beam', 'ice', 'barrier', 'slide'], GR = [null, 'Mute', 'Safety', 'Tail'], MODES = ['ground', 'air', 'crash'], ST = ['menu', 'count', 'run', 'finish', 'pause'];
export const SUITS = [['Red', null, '#d6451f'], ['Blue', [.035, .15, .62], '#3f7be0'], ['Green', [.04, .30, .09], '#46a862'], ['Yellow', [.86, .50, .02], '#eeb52c'], ['Violet', [.22, .07, .52], '#9168d8'], ['Teal', [.01, .33, .36], '#27b3b1'], ['Pink', [.76, .08, .26], '#ea6294'], ['White', [.80, .82, .85], '#eef1f3']];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** the numbers that make up the state of a skier, in the order they travel */
const F1 = ['yaw', 'yawRate', 'phi', 'phiV', 'legT', 'leg', 'load', 'pop', 'popK', 'popSteer', 'popPitch', 'tuck', 'brake', 'wedge', 'hock', 'sw', 'absorb', 'turnSide', 'pushPh', 'airTime', 'tk', 'grab', 'spin', 'flip', 'crashed'], N = 6 + F1.length + 7 + 6 + 3;
const pack = (s, i, now, st, pts, gi, prog) => { const b = new ArrayBuffer(8 + N * 4), d = new DataView(b), f = new Float32Array(b, 8); d.setUint8(0, 1); d.setUint8(1, MODES.indexOf(s.mode) | ST.indexOf(st) << 2 | (i.jump ? 32 : 0)); d.setUint8(2, Math.max(0, GR.indexOf(s.mode === 'air' ? i.grab || s.grabName : i.grab)) | (i.grab ? 8 : 0)); d.setUint8(3, Math.max(0, WHY.indexOf(s.why))); d.setUint32(4, Math.round(now) % 4294967296, true); let k = 0; const w = (...a) => { for (const x of a) f[k++] = x || 0; }; w(s.c.x, s.c.y, s.c.z, s.v.x, s.v.y, s.v.z); for (const q of F1) f[k++] = s[q] || 0; w(s.q.x, s.q.y, s.q.z, s.q.w, s.L.x, s.L.y, s.L.z, i.steer, i.pitch, i.tuck, i.brake, i.push, 0, pts, gi, prog); return b; };

/** somebody else's skier: the same physics, but what really happened to him is decided at his end */
class Ghost extends Skier {
  constructor(w, f) { super(w, null); this.f = f; this.bal = 1; }
  collide() { }
  crash(why, real) { if (real) return super.crash(why); this.bal = .6; if (this.mode === 'air') { this.mode = 'ground'; this.grab = 0; this.phi = 0; this.legT = .66; this.absorb = .3; this.yawRate = 0; } }
}

class Friend {
  constructor(co, p) { this.co = co; this.p = p; const g = co.g; this.s = new Ghost(g.world, g.forest); this.s.wind = g.sk.wind; this.i = { ...g.zero }; this.off = V(); this.st = 'menu'; this.t = 0; this.acc = 0; this.pts = 0; this.gi = 0; this.prog = 0; this.took = new Set(); this.res = null; this.rig = null; this.age = 60; this.vis = false; this.park(); this.el = co.tag(); this.dot = document.createElement('i'); $('#prog').append(this.dot); this.dress();
    const on = this.s.on; on.land = e => { const k = clamp(e.vn / 9, 0, 1.3); if (this.near(90)) this.puff(12 + k * 40, 1.2 + k * 2.4, .5 + .5 * k); }; on.crash = () => { if (this.near(120)) this.puff(56, 3, .9); };
  }
  get name() { return this.p.name; }
  puff(n, w, k) { const p = this.s.c.clone(); p.y = this.co.g.world.height(p.x, p.z); this.co.g.fx.burst(p, this.s.v, n, w, k); }
  near(d) { return this.vis && this.s.c.distanceTo(this.co.g.cam.position) < d; }
  dress() { const c = SUITS[this.co.colour(this.p.id)]; this.css = c[2]; this.el.style.setProperty('--c', c[2]); this.dot.style.background = c[2]; this.rig?.suit(c[1]); }
  park() { const [x, z, yaw = 0] = this.co.slot(this.p.id); this.s.reset(x, z, yaw); this.off.set(0, 0, 0); if (this.rig) { this.rig.rag = this.rig.fr = null; this.rig.sp = {}; this.rig.fxs = {}; } this.parked = `${x},${z}`; }
  /** a message about where he is arrived: take it over and catch up with the time it was under way */
  take(b) {
    const d = new DataView(b); if (b.byteLength !== 8 + N * 4 || d.getUint8(0) !== 1) return; const t = d.getUint32(4, true); if (this.last !== undefined && ((t - this.last) | 0) <= 0 && ((t - this.last) | 0) > -3000) return; this.last = t; const f = new Float32Array(b, 8); for (let k = 0; k < N; k++) if (!Number.isFinite(f[k])) return;
    const s = this.s, a = d.getUint8(1), g = d.getUint8(2), mode = MODES[a & 3] || 'ground', st = ST[a >> 2 & 7] || 'run', i = this.i, age = clamp((Math.round(this.co.net.now()) % 4294967296 - t) | 0, 0, 320); this.age = lerp(this.age, age, .1); this.got = performance.now(); const was = this.st; this.st = st; let k = 6 + F1.length + 7; i.steer = f[k++]; i.pitch = f[k++]; i.tuck = f[k++]; i.brake = f[k++]; i.push = f[k++]; k++; this.pts = f[k++]; this.gi = f[k++]; this.prog = f[k++]; i.jump = !!(a & 32); i.grab = g & 8 ? GR[g & 7] : null;
    if (st === 'menu') { if (was !== 'menu' || !this.parked) this.park(); return; } this.parked = '';
    if (mode === 'crash') { if (s.mode !== 'crash') { this.set(f, 'ground'); s.crash(WHY[d.getUint8(3)] || 'balance', true); } this.lie = [f[0], f[1], f[2]]; return; }
    const from = V().copy(s.c).add(this.off), fresh = was === 'menu' || s.mode === 'crash'; if (s.mode === 'crash' && this.rig) { this.rig.rag = this.rig.fr = null; if (this.near(100)) this.puff(20, 1.4, .8); } this.lie = null; this.set(f, mode); s.grabName = GR[g & 7]; if (st !== 'pause') for (let n = Math.max(1, Math.round(age / 1000 / STEP)); n > 0 && s.mode !== 'crash'; n--) s.step(i); else s.step(this.co.g.zero, 1e-5); this.acc = 0;
    this.off.copy(from).sub(s.c); if (fresh || this.off.length() > 7) { this.off.set(0, 0, 0); if (this.rig) { this.rig.fr = null; this.rig.fxs = {}; } }
  }
  set(f, mode) { const s = this.s; s.c.set(f[0], f[1], f[2]); s.v.set(f[3], f[4], f[5]); let k = 6; for (const q of F1) s[q] = f[k++]; s.q.set(f[k++], f[k++], f[k++], f[k++]); if (s.q.lengthSq() < .5) s.q.identity(); s.q.normalize(); s.L.set(f[k++], f[k++], f[k++]); s.mode = mode; s.speed = s.v.length(); s.invuln = 0; s.bal = 1; }
  frame(dt) {
    if (!this.rig && !this.busy && performance.now() > (this.again || 0)) this.co.body(this);   // nobody rides without a body
    const g = this.co.g, s = this.s, r = this.rig, cam = g.cam.position; this.quiet = performance.now() - (this.got || 0) > 1600; let idle = 0, live = false;
    if (this.st === 'menu') { idle = 1; const [x, z] = this.co.slot(this.p.id); if (this.parked !== `${x},${z}`) this.park(); }
    else if (this.st === 'count') idle = .6; else if (s.mode === 'crash') live = true;
    else if (this.st !== 'pause' && !this.quiet) { live = true; this.acc += dt; let n = 0; while (this.acc >= STEP && n < 60) { this.acc -= STEP; n++; s.step(this.i); } }
    this.off.multiplyScalar(Math.exp(-7 * dt)); this.airT = s.mode === 'air' && s.airTime > .3 ? 0 : (this.airT ?? 9) + dt;
    // the body in the snow and in the picture
    const far = s.c.distanceTo(cam), show = !!r && (far < 420 || g.watch === this) && g.state !== 'replay' && (g.state !== 'menu' || this.co.lobby); if (r && show !== this.vis) { this.vis = show; r.visible(show, false); if (!show) r.fxs = {}; } this.dt = dt; if (!show) return;
    const x = s.c.x, y = s.c.y, z = s.c.z; if (s.mode !== 'crash') { s.crashed = damp(s.crashed, 0, .05, dt); s.c.addScaledVector(s.v, live ? this.acc : 0).add(this.off); if (s.mode === 'ground') { const h = g.world.height(s.c.x, s.c.z) + .3; if (s.c.y < h) s.c.y = h; } } else s.crashed = 1; const tick = live || idle ? Math.max(dt, 1e-4) : 1e-4;
    r.update(s, this.i, tick, idle); if (live && far < 130) g.fx.skis(s, r, dt * smooth(130, 50, far)); if (live) g.fx.tracks(s, r);
    if (s.mode !== 'crash') s.c.set(x, y, z); else if (this.lie && r.rag) { const e = V().set(this.lie[0] - s.c.x, 0, this.lie[2] - s.c.z), L = e.length(); if (L > .25) { e.multiplyScalar(L > 6 ? 1 : Math.min(1, dt * 1.6)); for (const q of Object.values(r.rag.pt)) { const y0 = g.world.height(q.p.x, q.p.z); q.p.add(e); q.p.y += g.world.height(q.p.x, q.p.z) - y0; } } }
    g.props.knock(s, live, true);
  }
  gone() { this.el.remove(); this.dot.remove(); if (this.rig) { this.rig.visible(false, false); this.rig.rag = this.rig.fr = null; this.rig.sp = {}; this.co.pool.push(this.rig); this.rig = null; } }
}

export class Coop {
  constructor(g, make) {
    this.g = g; this.make = make; this.pool = []; this.F = new Map(); this.run = null; this.took = new Set(); this.mine = null; this.sent = 0; const st = g.store; st.me ||= { name: `Skier ${10 + Math.floor(Math.random() * 90)}`, col: 0 };
    this.net = new Net({ who: () => this.ui(), status: s => this.status(s), join: p => this.join(p), leave: p => this.leave(p), hear: (p, m) => this.hear(p, m), state: (p, b) => this.F.get(p.id)?.take(b) }); this.hidden();
  }
  // a hidden tab draws nothing, but the friends should still see where it stands. After three minutes it leaves the room and comes back on its own; a room nobody touches for twenty minutes is let go
  hidden() {
    let away = 0, act = performance.now(), code = null; for (const e of ['keydown', 'pointerdown', 'pointermove', 'gamepadconnected']) addEventListener(e, () => { act = performance.now(); }, { passive: true }); document.addEventListener('visibilitychange', () => { away = document.hidden ? performance.now() : 0; if (!document.hidden) { act = performance.now(); if (code && !this.net.room) this.enter(code); code = null; } });
    setInterval(() => { const now = performance.now(), I = this.g.input?.s; if (I && !document.hidden && (I.steer || I.tuck || I.jump || I.pitch || I.brake)) act = now; if (!this.net.room) return; if (document.hidden) { this.say(); if (away && now - away > 180000) { code = this.net.room; this.net.leave(); this.run = null; } } else if (now - act > 1200000) { this.quit(); this.slept = 1; if (this.g.state === 'menu') this.g.ui.show('coop'); } }, 1000);
  }
  get on() { return this.net.state === 'in' || this.net.state === 'lost'; }
  get lobby() { return this.on; }
  get friends() { return [...this.F.values()]; }
  /** everybody in the room, the one who has been here longest first: he is the host */
  who() { const n = this.net, L = [...n.peers.values()].map(p => ({ id: p.id, name: p.name, at: p.at, col: p.col, p })); if (n.you) L.push({ id: n.you, name: n.me.name, at: n.at, col: this.g.store.me.col, me: 1 }); return L.sort((a, b) => a.at - b.at || a.id - b.id); }
  get host() { return this.who()[0]; }
  get isHost() { return !this.on || !!this.host?.me; }
  /** two people in the same jacket would be hard to tell apart: whoever came later gets another one */
  colour(id) { const used = new Set(); for (const p of this.who()) { let c = p.col & 7; while (used.has(c)) c = (c + 1) & 7; used.add(c); if (p.id === id) return c; } return this.g.store.me.col & 7; }
  slot(id) { const L = this.run?.ids?.includes(id) ? this.run.ids : this.who().map(p => p.id), k = Math.max(0, L.indexOf(id)); const w = this.g.world, x = (k - (L.length - 1) / 2) * 1.55; if (w.peak) return w.start(L.length < 2 ? 0 : x, L.length < 2 ? 46.2 : 50.2); return L.length < 2 ? [0, 46.2] : [x, 50.2]; }
  // ---- coming and going
  create() { this.enter(newCode()); }
  enter(code) { this.run = null; this.slept = 0; this.net.join(code, { ...this.g.store.me }); try { history.replaceState(null, '', `?room=${code}`); } catch { /* sandboxed */ } }
  quit() { this.net.leave(); this.run = null; try { history.replaceState(null, '', location.pathname); } catch { /* sandboxed */ } this.g.rig.suit(SUITS[this.g.store.me.col & 7][1]); if (this.g.state === 'menu') this.g.place(); }
  status(s) { const g = this.g; if (s === 'in') { this.dress(); if (g.state === 'menu') { if (this.was !== 'in' && this.was !== 'lost') g.place(); if (['coop', 'title', 'setup'].includes(g.ui.name)) g.ui.show('lobby'); } } else if (s === 'off' || s === 'fail' || s === 'full' || s === 'moved') { for (const f of [...this.F.values()]) this.leave(f.p); if (g.state === 'menu' && ['lobby', 'coop'].includes(g.ui.name)) g.ui.show('coop'); } this.was = s; this.ui(); }
  join(p) { const f = new Friend(this, p); this.F.set(p.id, f); this.body(f); /* only now: a body that is kept ready is handed over at once, and only to somebody who is on the list */ const g = this.g; this.hi(p); if (this.net.state === 'in' && performance.now() - (this.t0 ||= performance.now()) > 1500) g.ui.pal(`${p.name} is here`, p.id); if (g.state === 'menu') g.place(); }
  leave(p) { const f = this.F.get(p.id); if (!f) return; const h = this.host; this.F.delete(p.id); f.gone(); if (this.net.room) this.g.ui.pal(`${p.name} left`, p.id); this.settle(); void h; if (this.g.state === 'menu') this.g.place(); }
  hi(p) { const g = this.g; this.net.send({ k: 'hi', st: this.st(), took: [...this.took], res: this.mine, run: this.run && { n: this.run.n, at: this.run.at, ids: this.run.ids, sel: this.run.sel }, sel: { ...g.sel } }, p); }
  st() { const s = this.g.state; return s === 'pause' ? this.g.prev === 'menu' ? 'menu' : 'pause' : s === 'replay' ? 'finish' : s; }
  dress() { this.g.rig.suit(SUITS[this.colour(this.net.you)][1]); for (const f of this.F.values()) f.dress(); }
  /** a body for a friend; loading one takes a moment, so bodies are kept for the next */
  async body(f) { let r = this.pool.pop(); if (!r) { f.busy = 1; try { r = await this.make(); } catch { f.busy = 0; f.again = performance.now() + 2000; return; } f.busy = 0; } if (this.F.get(f.p.id) !== f) { r.visible(false, false); this.pool.push(r); return; } r.visible(false, false); r.fxs = {}; r.sp = {}; r.fr = r.rag = null; f.rig = r; f.vis = false; f.dress(); }
  hear(p, m) {
    const g = this.g, f = this.F.get(p.id); if (!f) return; const boss = () => this.who()[0]?.id === p.id;
    if (m.k === 'hi') { if (Array.isArray(m.took)) f.took = new Set(m.took.filter(Number.isInteger)); f.res = m.res || null; if (typeof m.st === 'string' && ST.includes(m.st)) { f.st = m.st; } if (boss()) { if (m.run && !this.run) this.run = { n: m.run.n, at: +m.run.at, ids: (m.run.ids || []).map(Number), sel: m.run.sel, late: 1 }; if (m.sel && g.state === 'menu') this.apply(m.sel); } this.ui(); }
    else if (m.k === 'set') { if (boss() && g.state === 'menu') this.apply(m.sel); }
    else if (m.k === 'go') { if (boss()) this.start({ n: m.n | 0, at: +m.at, ids: (m.ids || []).map(Number), sel: m.sel }); }
    else if (m.k === 'gate') { if (m.n === this.run?.n && Number.isInteger(m.i)) f.took.add(m.i); }
    else if (m.k === 'tr') { if (g.state === 'run' || g.state === 'finish') g.ui.trick(`${p.name}: ${String(m.name).slice(0, 40)}`, +m.p || null, 1); }
    else if (m.k === 'br') { if (m.n === this.run?.n && Number.isInteger(m.i) && g.obst.free) g.broken(m.i, f.s.v.clone().clampLength(0, 45)); }
    else if (m.k === 'fin') { if (m.n !== this.run?.n) return; const r = m.r || {}; f.res = { t: +r.t || 0, pts: +r.pts || 0, top: +r.top || 0, falls: r.falls | 0, best: String(r.best || '').slice(0, 40) }; f.took = new Set((r.took || []).filter(Number.isInteger)); g.ui.pal(g.sel.event === 'slab' && f.res.pts < 5e4 ? `The snow got ${p.name}` : `${p.name} is down`, p.id); this.settle(); }
    else if (m.k === 'suit') this.dress();
  }
  // ---- choosing and starting
  apply(q) { const g = this.g, s = g.sel; if (!q || typeof q !== 'object') return; const e = ['free', 'dh', 'gs', 'slab'].includes(q.event) ? q.event : s.event, r = clamp(q.route | 0, 0, 2), t = TIMES[q.time] ? q.time : s.time; if (t !== s.time) g.setTime(t); if (e !== s.event || r !== s.route) { s.event = e; s.route = r; g.props.setCourse(e, r); } if (g.ui.name === 'lobby') g.ui.show('lobby', g.ui.idx); }
  set() { if (this.on && this.isHost) this.net.send({ k: 'set', sel: { ...this.g.sel } }); this.ui(); }
  /** the host sends everybody down */
  go() { const g = this.g; if (!this.on || !this.isHost) return; const m = { k: 'go', n: (this.run?.n || 0) + 1, at: Math.round(this.net.now() + 4600), ids: this.who().map(p => p.id), sel: { event: g.sel.event, route: g.sel.route, time: g.sel.time } }; this.net.send(m); this.start(m); }
  start(m) { const g = this.g; if (!Number.isFinite(m.at)) return; this.run = { n: m.n, at: m.at, ids: m.ids, sel: m.sel }; this.fresh(); this.apply(m.sel); g.begin(this.run); }
  /** a run is under way: go after them */
  late() { const g = this.g, r = this.run; if (!r) return; this.apply(r.sel); this.dk = 1; this.total = null; this.took.clear(); this.mine = null; this.side = 0; if (!r.ids.includes(this.net.you)) r.ids = [...r.ids, this.net.you]; g.begin(r); if (g.obst.free) { const f = this.friends.filter(q => q.st === 'run' && q.s.c.z > 160).sort((a, b) => a.s.c.z - b.s.c.z)[0]; if (f) { this.beside(f); if (g.slab.on) { const S = g.slab; S.z = Math.max(S.z, f.s.c.z - 95); S.v = 22; S.t = (this.net.now() - g.t0) / 1000 + 2.7; } } } }
  fresh() { this.dk = 1; this.took.clear(); this.mine = null; this.total = null; this.side = 0; this.watch = null; this.g.sk.draft = 1; for (const f of this.F.values()) { f.took.clear(); f.res = null; f.pts = 0; f.gi = 0; f.prog = 0; if (f.st !== 'menu') f.st = 'menu'; f.park(); } }
  get riding() { return this.friends.filter(f => ['count', 'run', 'pause'].includes(f.st) && !f.res); }
  // ---- while riding
  tick(dt) {
    if (!this.F.size && !this.on) return; const g = this.g, s = g.sk; for (const f of this.F.values()) f.frame(dt);
    if (this.on && this.F.size) { const now = performance.now(), st = this.st(), calm = st === 'menu' || st === 'pause' || st === 'finish' && s.speed < .5; if (now - this.sent >= (calm ? 400 : 48) || st !== this.lst) { this.sent = now; this.lst = st; if (g.state !== 'replay') this.say(); } }
    if (g.state === 'run') this.close(dt); this.tags(dt); if ((this.uiT = (this.uiT || 0) - dt) <= 0) { this.uiT = .5; g.ui.crew?.(); }
  }
  /** where I am, right now */
  say() { if (this.on && this.F.size) { const g = this.g; this.lst = this.st(); this.net.tell(pack(g.sk, g.inp || g.zero, this.net.now(), this.lst, g.points || 0, g.gi || 0, clamp((g.prog().s - 46) / (g.props.finZ - 46), 0, 1))); } }
  /** what bodies next to each other do: they bump, and the one behind sits in still air */
  close(dt) {
    const g = this.g, s = g.sk; if (s.mode === 'crash') return this.draft(1, dt); let best = 1, mate = false;
    for (const f of this.F.values()) {
      const q = f.s; if (f.st !== 'run' || q.mode === 'crash' || f.quiet) continue; const dx = s.c.x - q.c.x - f.off.x, dy = s.c.y - q.c.y - f.off.y, dz = s.c.z - q.c.z - f.off.z, r = Math.hypot(dx, dz);
      if (r < 45 && s.speed > 7 && q.speed > 7) mate = true;
      const sp = Math.hypot(q.v.x, q.v.z); if (sp > 8 && s.speed > 8 && Math.abs(dy) < 6) { const ux = q.v.x / sp, uz = q.v.z / sp, back = -(dx * ux + dz * uz), side = Math.abs(dx * uz - dz * ux), wide = .45 + back * .07; if (back > .8 && back < 16) best = Math.min(best, 1 - .34 * smooth(16, 2, back) * smooth(wide + .7, wide * .4, side)); }
      if (r < .72 && Math.abs(dy) < 1.5 && !s.invuln && !(g.clock < 4)) { const nx = r > .01 ? dx / r : 1, nz = r > .01 ? dz / r : 0, vn = -((s.v.x - q.v.x) * nx + (s.v.z - q.v.z) * nz), push = (.72 - r) * .5; g.nudge([nx * push, nz * push, nx * Math.max(0, vn) * .55, nz * Math.max(0, vn) * .55]); if (vn > 8.5) { g.tumble('friend'); g.ui.trick(`Ran into ${f.name}`, null); return; } if (vn > .5) { s.bal -= vn * .06; s.emit('bump', vn); } }
    }
    this.draft(Math.min(best, g.blast ?? 1), dt); if (best < .86 && g.t > (this.slT || 0)) { this.slT = g.t + 25; g.ui.trick('In the slipstream', null); }
    if (g.sel.event === 'free' && mate) { this.side = (this.side || 0) + dt; if (this.side > 6) { this.side = 0; g.score('Side by side', 180); } } else this.side = Math.max(0, (this.side || 0) - dt);
  }
  draft(k, dt) { const g = this.g, s = g.sk; this.dk = damp(this.dk ?? 1, k, 3, dt); const q = Math.round(this.dk * 25) / 25; if (q !== (s.draft ?? 1)) g.setDraft(q); }
  /** landed a trick while a friend was in the air too */
  synced() { const s = this.g.sk; return this.friends.find(f => f.st === 'run' && (f.airT ?? 9) < .7 && f.s.c.distanceTo(s.c) < 45); }
  trick(name, p) { if (this.F.size && this.on) this.net.send({ k: 'tr', name, p }); }
  /** what I broke is broken for all of us */
  broke(i) { if (this.F.size && this.on) this.net.send({ k: 'br', i, n: this.run?.n }); }
  gate(i, ok) { if (!this.on || !ok) return; this.took.add(i); this.net.send({ k: 'gate', i, n: this.run?.n }); }
  saved(i) { return this.friends.find(f => f.took.has(i)); }
  /** puts me next to a friend, a few metres behind, where there is room */
  beside(f) { const g = this.g, w = g.world, q = f.s, sp = Math.max(1, Math.hypot(q.v.x, q.v.z)), ux = sp > 1.5 ? q.v.x / sp : 0, uz = sp > 1.5 ? q.v.z / sp : 1, r = w.routes[g.sel.route]; let best = null; for (const [b, l] of [[5, 2.2], [5, -2.2], [9, 0], [12, 3], [12, -3], [18, 0], [26, 0]]) { const x = q.c.x - ux * b + uz * l, z = q.c.z - uz * b - ux * l; const o = w.along(r, x, z, {}); let free = o.s > 50 && o.s < g.props.finZ - 20 && w.bare(x, z) < .3 && (!w.peak || Math.abs(o.d) < o.w + 6 && w.gap(x, z) > 2); g.forest.query(x, z, 7, 'T', t => { if (Math.hypot(t.x - x, t.z - z) < t.cr + 2) free = false; }); for (const o of w.solids) if (Math.hypot(o.x - x, o.z - z) < 4) free = false; const yaw = w.peak ? Math.atan2(ux, uz) : clamp(Math.atan2(ux, uz), -.9, .9); if (g.obst.free && !g.obst.open(x, z, yaw)) free = false; if (free) { best = [x, z, yaw, clamp(q.speed * .9, 2.5, 16)]; break; } } if (!best) { const z = clamp(w.along(r, q.c.x, q.c.z, {}).s - 10, 50, g.props.finZ - 60), p = w.spot(r, z); best = w.peak ? [p.x, p.z, p.yaw, 4] : [w.routeX(r, z), z, 0, 4]; } g.rec.ev.push({ k: g.rec.n, p: best }); g.put(best); g.safe = g.safe2 = null; g.flash(); }
  // ---- the end
  finish(r) { this.mine = { t: r.t, pts: r.pts, top: r.top, falls: r.falls, best: r.best }; this.net.send({ k: 'fin', n: this.run?.n, r: { ...this.mine, took: [...this.took] } }); this.settle(); }
  /** the team's result, once everybody who rode is down */
  settle() {
    const g = this.g; if (!this.mine || !this.run) return null; const L = [{ me: 1, name: this.net.me.name, id: this.net.you, res: this.mine, took: this.took }, ...this.friends.filter(f => f.res || ['count', 'run', 'pause'].includes(f.st)).map(f => ({ name: f.name, id: f.p.id, res: f.res, took: f.took, f }))], open = L.filter(q => !q.res), e = g.sel.event, free = e === 'free', D = L.filter(q => q.res), out = D.filter(q => q.res.pts > 5e4).length; let miss = 0; if (!free) for (let i = 0; i < g.props.gates.length; i++) if (!L.some(q => q.took.has(i))) miss++;
    // an avalanche: if all got away, the time of the last one; otherwise how far down the team came on average
    const v = free ? D.reduce((a, q) => a + q.res.pts, 0) : e === 'slab' ? out === D.length ? Math.min(...D.map(q => q.res.pts)) : Math.round(D.reduce((a, q) => a + Math.min(q.res.pts, g.props.finZ - 46), 0) / D.length) : Math.max(...D.map(q => q.res.t)) + miss * 2, done = !open.length, key = `co${L.length}.${g.key()}`; if (done && this.total == null && L.length > 1) { const o = g.best[key]; this.old = o; this.isBest = o == null || (more(e) ? v > o : v < o); if (this.isBest) g.best[key] = v; g.save(); this.total = v; if (g.shown) { g.audio.cheer?.(.8); } }
    const T = this.ask(L.length), m = T.findIndex(q => more(e) ? v >= q : v <= q); return { L, open, done, v, miss, free, e, out, medal: done && m >= 0 ? ['Gold', 'Silver', 'Bronze'][m] : null, best: this.isBest ? this.old != null : false, old: this.old };
  }
  get points() { let p = this.g.points; for (const f of this.F.values()) p += f.res ? f.res.pts : f.pts; return Math.round(p); }
  // ---- names over heads, and at the edge of the picture when they are out of it
  tag() { const e = document.createElement('div'); e.className = 'pal'; e.innerHTML = '<i></i><b></b><span></span>'; $('#pals').append(e); return e; }
  tags() {
    const g = this.g, c = g.cam, show = this.on && ['menu', 'count', 'run', 'finish', 'pause'].includes(g.state) && (g.state !== 'menu' || g.ui.name === 'lobby') && !(g.state === 'pause'); const p = this._p ||= V(), W = innerWidth, H = innerHeight, mph = g.store.set.mph;
    for (const f of this.F.values()) {
      const e = f.el, s = f.s, d = s.c.distanceTo(g.sk.c); f.dot.hidden = !(this.on && f.st !== 'menu'); f.dot.style.setProperty('--p', `${(f.prog * 100).toFixed(1)}%`); if (!show || f.st === 'menu' && g.state !== 'menu' || g.ui.name === 'watch' && g.watch === f) { if (!e.hidden) e.hidden = true; continue; } if (e.hidden) e.hidden = false;
      if (f.vis && f.rig) p.copy(f.rig.P.head.p); else p.copy(s.c).add(f.off); p.y += f.vis ? .42 : 1.3; const cz = -(p.clone().applyMatrix4(c.matrixWorldInverse).z); p.project(c); let x = p.x * W / 2, y = -p.y * H / 2; const back = cz < .1; if (back) { x = -x; y = Math.abs(y) + H; } const mx = W / 2 - 74, my = H / 2 - 64, k = Math.max(Math.abs(x) / mx, Math.abs(y) / my), out = back || k > 1; if (out) { if (g.state === 'finish' || g.state === 'menu') { e.hidden = true; continue; } x /= k; y /= k; }
      const t = f.st === 'pause' ? 'paused' : f.quiet && f.st !== 'menu' ? 'no signal' : f.st === 'finish' || f.res ? g.sel.event === 'slab' && f.res?.pts < 5e4 ? 'caught' : 'down' : s.mode === 'crash' ? 'fell' : f.st === 'menu' ? '' : d < 12 || g.state === 'finish' ? '' : d < 1000 ? `${Math.round(mph ? d * 1.0936 : d)} ${mph ? 'yd' : 'm'}` : mph ? `${(d / 1609).toFixed(1)} mi` : `${(d / 1000).toFixed(1)} km`; if (e._n !== f.name) { e._n = f.name; e.children[1].textContent = f.name; } if (e._t !== t) { e._t = t; e.children[2].textContent = t; } e.classList.toggle('out', out); if (out) e.style.setProperty('--r', `${Math.atan2(y, x).toFixed(2)}rad`); e.style.transform = `translate(${(W / 2 + x).toFixed(1)}px,${(H / 2 + y).toFixed(1)}px)`;
    }
  }
  ui() { this.dress(); const u = this.g.ui; if (!u?.crew) return; const h = `${this.isHost}|${!!this.riding.length}|${this.F.size}|${this.mine ? 1 : 0}`; if (h !== this.uh && (u.name === 'lobby' || u.name === 'team')) { this.uh = h; u.show(u.name, u.idx); } this.uh = h; u.crew(); }
  /** what the team has reached on this line, and what the medals ask of it */
  board() { const g = this.g, n = this.who().length; return { best: g.best[n > 1 ? `co${n}.${g.key()}` : g.key()], target: this.ask(n), name: n > 1 ? 'Team best' : 'Your best' }; }
  ask(n) { const free = this.g.sel.event === 'free'; return this.g.target().map(q => free ? Math.round(q * (1 + .7 * (n - 1)) / 100) * 100 : q); }
  link() { return invite(this.net.room); }
  esc(s) { return esc(s); }
}
