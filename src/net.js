// Finding friends and talking to them. A small server (server/rooms.js) introduces the players of a room to each other; from then on
// they speak directly over WebRTC, and the server only passes on what cannot get through directly.
import { clamp } from './shared.js';
const HOME = 'verglas-ski.vercel.app', ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
export const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const ses = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* private window */ } } }, hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(5))].map(b => LETTERS[b % 20]).join('');
export const own = () => /^https?:$/.test(location.protocol) && (/\.vercel\.app$/.test(location.hostname) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname));
export const invite = code => `${own() ? location.origin + location.pathname : `https://${HOME}/`}?room=${code}`;

/** the line to one friend: two data channels, one that may lose messages (where he is) and one that may not (what happened) */
class Peer {
  constructor(net, p) { this.net = net; this.id = p.id; this.age = 0; this.seen = 0; this.gone = 0; this.tries = 0; this.born = performance.now(); this.take(p); if (net.you < p.id) this.call(); }
  take(p) { this.name = p.name; this.col = p.col; this.at = p.at; this.far = p.far || ''; }
  get direct() { return this.r?.readyState === 'open'; }
  open(n) {
    this.hang(); this.n = n; this.t0 = performance.now(); this.wait = []; let pc; try { pc = this.pc = new RTCPeerConnection({ iceServers: this.net.ice }); } catch { this.never = 1; return null; } const mine = f => e => { if (this.pc === pc) f(e); };
    pc.onicecandidate = mine(e => { if (e.candidate) this.sig({ c: e.candidate.toJSON() }); }); pc.onconnectionstatechange = mine(() => { if (pc.connectionState === 'failed') this.bad = 1; });
    this.s = pc.createDataChannel('s', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 }); this.r = pc.createDataChannel('r', { negotiated: true, id: 1 }); this.s.binaryType = 'arraybuffer';
    this.s.onmessage = mine(e => { this.seen = performance.now(); this.net.on.state(this, e.data); }); this.r.onmessage = mine(e => { this.seen = performance.now(); let m; try { m = JSON.parse(e.data); } catch { return; } this.net.hear(this, m); }); this.r.onopen = mine(() => { this.tries = 0; this.bad = 0; this.net.on.who(); }); this.r.onclose = mine(() => { this.bad = 1; this.net.on.who(); }); return pc;
  }
  hang() { const pc = this.pc; this.pc = this.s = this.r = null; try { pc?.close(); } catch { /* already closed */ } }
  sig(o) { this.net.server({ t: 'to', id: this.id, m: { sig: { n: this.n, ...o } } }); }
  async call() { const pc = this.open(Date.now() % 1e9 | 0); if (!pc) return; try { await pc.setLocalDescription(await pc.createOffer()); if (this.pc === pc) this.sig({ d: pc.localDescription.toJSON() }); } catch { this.bad = 1; } }
  async signal(g) {
    try {
      if (g.again) { if (this.net.you < this.id && !this.direct) this.call(); return; }
      if (g.d?.type === 'offer') { if (this.net.you < this.id) return; const pc = this.open(g.n); if (!pc) return; await pc.setRemoteDescription(g.d); await pc.setLocalDescription(await pc.createAnswer()); if (this.pc !== pc) return; this.sig({ d: pc.localDescription.toJSON() }); this.flush(pc); }
      else if (g.n !== this.n || !this.pc) { if (g.c && this.net.you > this.id) (this.early ||= []).push(g); }
      else if (g.d) { const pc = this.pc; await pc.setRemoteDescription(g.d); this.flush(pc); } else if (g.c) { if (this.pc.remoteDescription) await this.pc.addIceCandidate(g.c); else this.wait.push(g.c); }
    } catch { /* a candidate that does not fit; the watch below tries again */ }
  }
  flush(pc) { for (const g of this.early || []) if (g.n === this.n) this.wait.push(g.c); this.early = null; for (const c of this.wait.splice(0)) pc.addIceCandidate(c).catch(() => {}); }
  watch(now) { if (this.never || this.direct || this.net.you > this.id) return; if ((this.bad && now - this.t0 > 1500 || now - this.t0 > 14000) && this.tries < 6) { this.tries++; this.bad = 0; this.call(); } }
}

export class Net {
  /** on: who() somebody came, went or changed; hear(peer, m) a message; state(peer, ArrayBuffer) where a friend is; status() the connection itself */
  constructor(on) { this.on = on; this.peers = new Map(); this.room = null; this.state = 'off'; this.you = 0; this.at = 0; this.skew = Date.now() - performance.now(); this.rtts = []; this.ice = ICE; this.back = 0; this.me = { name: 'Skier', col: 0 }; setInterval(() => this.tick(), 250); addEventListener('pagehide', () => { if (this.room) this.send({ k: 'bye' }); }); }
  url() { return own() ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws` : `wss://${HOME}/api/ws`; }
  /** the server's clock: the same moment for everybody in the room */
  now() { return performance.now() + this.skew; }
  join(code, me) { this.leave(); this.room = code; this.me = me; const k = 'verglas.' + code; this.tok = ses.get(k); if (!this.tok) ses.set(k, this.tok = hex(16)); this.at = 0; this.back = 0; this.set('wait'); this.dial(); }
  leave() { if (!this.room) return; this.send({ k: 'bye' }); this.server({ t: 'bye' }); const w = this.ws; this.room = null; this.ws = null; for (const s of this.socks || []) setTimeout(() => s.close(), 80); this.socks = null; void w; for (const p of [...this.peers.values()]) this.drop(p); this.you = 0; this.set('off'); }
  set(s) { if (this.state !== s) { this.state = s; this.on.status(s); } }
  dial() {
    if (!this.room) return; const code = this.room; let w; try { w = new WebSocket(this.url()); } catch { return this.set('fail'); } w.binaryType = 'arraybuffer'; (this.socks ||= new Set()).add(w); this.dialT = performance.now();
    w.onopen = () => { if (this.room !== code) return w.close(); w.send(JSON.stringify({ t: 'join', room: code, name: this.me.name, col: this.me.col, tok: this.tok, at: this.at || undefined })); };
    w.onclose = e => { this.socks?.delete(w); if (this.room !== code || this.ws && this.ws !== w) return; if (e.code === 4001) { if (this.ws === w) this.ws = null; if (this.socks.size) return; this.room = null; return this.set('moved'); } if (e.code === 4003) { this.room = null; this.ws = null; return this.set('full'); } if (this.ws === w) this.ws = null; const n = this.back++; if (this.state === 'wait' && n > 2) this.set('fail'); else if (this.state === 'in') this.set('lost'); setTimeout(() => { if (!this.ws) this.dial(); }, [300, 900, 2000, 4000, 8000][Math.min(n, 4)]); };
    w.onmessage = e => {
      if (this.room !== code) return; if (typeof e.data !== 'string') { const d = new DataView(e.data), p = this.peers.get(d.getUint32(0)); if (p) { p.seen = performance.now(); this.on.state(p, e.data.slice(4)); } return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'room') { this.ws = w; this.back = 0; if (w !== this.cur) { this.cur = w; for (const s of this.socks) if (s !== w) s.close(); this.old = performance.now(); if (!this.rtts.length) this.skew = m.now - performance.now(); this.pingT = 0; this.pings = 0; } this.you = m.you; this.at = m.at; this.members(m.who); this.set('in'); }
      else if (m.t === 'from') { const p = this.peers.get(m.id); p ? this.got(p, m.m) : (this.early ||= []).push([m.id, m.m]); }
      else if (m.t === 'q') { const t = performance.now(), rtt = t - m.c; this.rtts.push([rtt, m.s + rtt / 2 - t]); if (this.rtts.length > 10) this.rtts.shift(); const b = this.rtts.reduce((a, q) => q[0] < a[0] ? q : a), d = b[1] - this.skew; this.rtt = b[0]; this.skew += Math.abs(d) > 120 || this.pings < 6 ? d : clamp(d, -4, 4); }
    };
  }
  members(who) {
    const here = new Set(); for (const p of who) { if (p.id === this.you) { this.me.name = p.name; continue; } here.add(p.id); let q = this.peers.get(p.id); if (!q) { this.peers.set(p.id, q = new Peer(this, p)); this.on.join?.(q); } else q.take(p); q.gone = 0; } for (const p of this.peers.values()) if (!here.has(p.id)) p.gone ||= performance.now();
    if (this.early) { const E = this.early; this.early = null; for (const [id, m] of E) { const p = this.peers.get(id); if (p) this.got(p, m); } } this.on.who();
  }
  got(p, m) { m?.sig ? p.signal(m.sig) : this.hear(p, m); }
  drop(p) { if (this.peers.get(p.id) !== p) return; this.peers.delete(p.id); p.hang(); this.on.leave?.(p); this.on.who(); }
  hear(p, m) { if (!m || typeof m !== 'object') return; if (m.k === 'bye') return this.drop(p); if (m.k === 'pi') return this.send({ k: 'po', t: m.t }, p); if (m.k === 'po') { const d = performance.now() - m.t; if (d >= 0 && d < 2e4) { (p.rtts ||= []).push(d); if (p.rtts.length > 5) p.rtts.shift(); p.rtt = Math.min(...p.rtts); } return; } this.on.hear(p, m); }
  server(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  /** something that must arrive, for one friend or for all */
  send(m, to) { const t = JSON.stringify(m); for (const p of to ? [to] : this.peers.values()) { if (p.direct) try { p.r.send(t); continue; } catch { /* through the server then */ } this.server({ t: 'to', id: p.id, m }); } }
  /** where I am: the newest one counts, a lost one does not matter. Through the server only every other one goes out */
  tell(buf) { this.odd = !this.odd; for (const p of this.peers.values()) { if (p.direct && p.s?.readyState === 'open') { if (p.s.bufferedAmount < 4096) try { p.s.send(buf); } catch { /* closing */ } } else if (this.odd && this.ws?.readyState === 1 && this.ws.bufferedAmount < 8192) { const b = new Uint8Array(buf.byteLength + 4); new DataView(b.buffer).setUint32(0, p.id); b.set(new Uint8Array(buf), 4); this.ws.send(b); } } }
  rename(name, col) { this.me = { name, col }; this.server({ t: 'name', name, col }); }
  tick() {
    if (!this.room) return; const now = performance.now(); for (const p of [...this.peers.values()]) { p.watch(now); if (now - (p.pinged || 0) > 2500) { p.pinged = now; if (p.direct !== p.was) { p.was = p.direct; p.rtts = []; p.rtt = 0; } this.send({ k: 'pi', t: now }, p); } if (p.gone && now - p.gone > (p.direct && now - p.seen < 3000 ? 20000 : 3500)) this.drop(p); }
    if (this.ws?.readyState === 1 && now - (this.pingT || 0) > (this.pings < 6 ? 300 : 5000)) { this.pingT = now; this.pings++; this.server({ t: 'p', c: now }); }
    // a function on the server lives five minutes: a second line is up before the first one ends. The same when a friend sits on another copy of the server and no direct line comes about
    const apart = [...this.peers.values()].some(p => p.far && !p.direct && now - p.born > 16000 && p.at <= this.at); if (this.ws && this.socks?.size === 1 && (now - this.old > 270000 || apart && now - this.old > 9000 && (this.hops = (this.hops || 0) + 1) < 5)) { this.old = now - 240000; this.dial(); }
  }
}
