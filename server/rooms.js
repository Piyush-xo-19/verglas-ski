// Co-op rooms: who is here, and passing messages between them. It knows nothing about skiing.
//
//   browser → server   {t:'join', room, name, col, tok, at}   tok is a secret the browser makes up; the public id is its hash, so a dropped
//                                                              connection can come back as the same person, on any instance
//                      {t:'to', id?, m}                        a message for one player, or for everyone else
//                      {t:'p', c}                              for measuring the delay
//                      binary: 4 bytes id (0 = everyone else) + data
//   server → browser   {t:'room', you, at, now, who:[{id, name, col, at}]}   whenever somebody comes or goes
//                      {t:'from', id, m}   {t:'q', c, s}   {t:'full'}   binary: 4 bytes id of the sender + data
//
// Two players can land on different instances of the function. Then the instances write what they have to say into the shared
// Runtime Cache and read each other's notes. It is slow, but enough for the players to find a direct connection.
import { createHash, randomBytes } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { WebSocketServer } from 'ws';

const MAX = 5, SIZE = 16384, ALIVE = 9000, me = randomBytes(6).toString('hex');
const clean = (s, n) => String(s ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}<>&"'`]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);
const idOf = tok => { const h = createHash('sha256').update(tok).digest(); return h.readUInt32BE(0) || 1; };
const okOrigin = (q, own) => { const o = q.headers.origin; if (!o || o === 'null') return true; try { const h = new URL(o); return h.host === q.headers.host || h.hostname === 'localhost' || h.hostname === '127.0.0.1' || own.includes(h.host); } catch { return false; } };

class Room {
  constructor(code, cache) { this.code = code; const via = f => (...a) => { const c = this.here.values().next().value; return c ? c.within(f, ...a) : f(...a); }; /* the cache only answers inside a request, so each call is made on behalf of a player who is connected */ this.cache = cache && { get: via(k => cache.get(k)), set: via((k, v, o) => cache.set(k, v, o)) }; this.here = new Map(); this.far = new Map(); this.out = []; this.n = 0; this.seen = new Map(); this.busy = false; this.next = 0; this.born = Date.now(); }
  who() { const L = []; for (const c of this.here.values()) L.push({ id: c.id, name: c.name, col: c.col, at: c.at }); for (const [i, f] of this.far) for (const p of f.who) if (!this.here.has(p.id)) L.push({ ...p, far: i.slice(0, 4) }); return L.sort((a, b) => a.at - b.at || a.id - b.id); }
  tell() { const who = this.who(), now = Date.now(); for (const c of this.here.values()) c.send({ t: 'room', you: c.id, at: c.at, now, who }); }
  /** a message (object) or data (buffer) from one player to another, or to everyone else when id is 0 */
  pass(from, id, m, bin, back = false) {
    for (const c of this.here.values()) if (c.id !== from && (!id || c.id === id)) { if (bin) { if (c.ws.bufferedAmount < 65536) { const b = Buffer.allocUnsafe(bin.length + 4); b.writeUInt32BE(from, 0); bin.copy(b, 4); c.ws.send(b, { binary: true }, () => {}); } } else c.send({ t: 'from', id: from, m }); }
    if (!back && this.far.size && (!id || !this.here.has(id))) { if (bin) { const i = this.out.findIndex(o => o[4] && o[1] === from && o[2] === id && o[4].length > 40 === bin.length > 30); if (i >= 0) this.out.splice(i, 1); } this.out.push([++this.n, from, id, m || 0, bin ? bin.toString('base64') : 0, Date.now()]); if (this.out.length > 120) this.out.shift(); this.next = Math.min(this.next, Date.now() + 60); }
  }
  /** compares notes with the other instances that hold players of this room */
  async bridge(now) {
    if (!this.cache || this.busy || now < this.next || !this.here.size) return; this.busy = true;
    try {
      const k = 'verglas:' + this.code; let idx = await this.cache.get(k) || {}; const old = Object.keys(idx).some(i => now - idx[i] > ALIVE);
      if (!idx[me] || now - idx[me] > 3000 || old) { idx = Object.fromEntries(Object.entries({ ...idx, [me]: now }).filter(([, t]) => now - t < ALIVE)); await this.cache.set(k, idx, { ttl: 60 }); }
      const others = Object.keys(idx).filter(i => i !== me), was = JSON.stringify(this.who().map(p => p.id));
      if (others.length || now - this.born < 6000) { this.out = this.out.filter(o => now - o[5] < 6000); await this.cache.set(`${k}:${me}`, { at: now, who: [...this.here.values()].map(c => ({ id: c.id, name: c.name, col: c.col, at: c.at })), out: this.out }, { ttl: 60 }); }
      for (const [i, f] of await Promise.all(others.map(async i => [i, await this.cache.get(`${k}:${i}`)]))) { if (!f || now - f.at > ALIVE) { this.far.delete(i); continue; } this.far.set(i, f); let s = this.seen.get(i) ?? f.out.filter(o => now - o[5] > 4000).reduce((a, o) => Math.max(a, o[0]), 0); for (const o of f.out) if (o[0] > s) { s = o[0]; this.pass(o[1], o[2], o[3], o[4] ? Buffer.from(o[4], 'base64') : null, true); } this.seen.set(i, s); }
      for (const i of [...this.far.keys()]) if (!others.includes(i)) this.far.delete(i);
      if (JSON.stringify(this.who().map(p => p.id)) !== was) this.tell();
    } catch (e) { console.warn('bridge', e?.message); }
    this.busy = false; this.next = Date.now() + (this.far.size ? 220 : Date.now() - this.born < 6000 ? 700 : 2500);
  }
}

export function attach(server, { cache = null, origins = [] } = {}) {
  const rooms = new Map(), wss = new WebSocketServer({ server, maxPayload: SIZE, verifyClient: ({ req }) => okOrigin(req, origins) });
  wss.on('connection', ws => {
    const c = { ws, within: AsyncLocalStorage.snapshot(), id: 0, room: null, name: '', col: 0, at: 0, fill: 400, t: Date.now(), last: Date.now(), send(o) { if (ws.readyState === 1) ws.send(JSON.stringify(o), () => {}); } }; ws.c = c;
    const hello = setTimeout(() => { if (!c.room) ws.close(4000, 'join first'); }, 8000);
    ws.on('error', () => {});
    ws.on('message', (d, bin) => {
      const now = Date.now(); c.fill = Math.min(400, c.fill + (now - c.t) * .16); c.t = c.last = now; if (--c.fill < 0) { if (c.fill < -2000) ws.close(4008, 'too many messages'); return; }
      if (bin) { if (c.room && d.length > 4 && d.length < 1024) c.room.pass(c.id, d.readUInt32BE(0), null, d.subarray(4)); return; }
      let m; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object') return;
      if (m.t === 'p') return c.send({ t: 'q', c: m.c, s: now });
      if (m.t === 'to' && c.room && m.m && typeof m.m === 'object') return c.room.pass(c.id, (m.id >>> 0) || 0, m.m, null);
      if (m.t === 'name' && c.room) { c.name = clean(m.name, 14) || c.name; c.col = (m.col | 0) & 7; return c.room.tell(); }
      if (m.t === 'join' && !c.room) {
        const code = String(m.room || '').toUpperCase(), tok = String(m.tok || ''); if (!/^[A-Z]{5}$/.test(code) || tok.length < 16 || tok.length > 64) return ws.close(4002, 'bad join');
        let r = rooms.get(code); if (!r) rooms.set(code, r = new Room(code, cache)); const id = idOf(tok), old = r.here.get(id); if (!old && r.who().filter(p => p.id !== id).length >= MAX) { c.send({ t: 'full' }); return ws.close(4003, 'full'); }
        clearTimeout(hello); c.id = id; c.name = clean(m.name, 14) || 'Skier'; c.col = (m.col | 0) & 7; c.at = +m.at > now - 432e5 && +m.at <= now ? +m.at : now; c.room = r; r.here.set(id, c); if (old) { old.room = null; old.ws.close(4001, 'moved'); } r.next = 0; r.tell();
      }
      if (m.t === 'bye') ws.close(1000);
    });
    ws.on('close', () => { clearTimeout(hello); const r = c.room; if (!r || r.here.get(c.id) !== c) return; r.here.delete(c.id); r.last = c; c.room = null; r.next = 0; if (r.here.size) r.tell(); });
  });
  setInterval(() => { const now = Date.now(); for (const [k, r] of rooms) { for (const c of r.here.values()) if (now - c.last > 40000) c.ws.terminate(); if (!r.here.size) { if (r.busy) continue; rooms.delete(k); if (r.far.size) r.last.within((k, v, o) => cache.set(k, v, o), `verglas:${k}:${me}`, { at: now, who: [], out: r.out.filter(o => now - o[5] < 6000) }, { ttl: 20 }).catch(() => {}); continue; } r.bridge(now); } }, 100).unref?.();
  return { rooms, wss };
}
