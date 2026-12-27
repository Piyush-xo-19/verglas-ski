// The world leaderboard: which runs count, who is where, and how it all fits into a free storage plan.
//
//   GET  /api/scores            → {lead: {board: [riders, id, name, col, value]}}      the first place of every board
//   GET  /api/scores?b=board    → {b, rows: [[id, name, col, value, top speed]]}       the first hundred
//   POST {t:'start', b, tok, c}                                    → {k}               a ticket for a run that has been going for c seconds
//   POST {t:'score', b, tok, k, v, s:{clock, top, falls}, name, col} → {you, rank, rows, name, saved}
//   POST {t:'name', tok, name, col}   {t:'gone', tok}              → {you, name, saved}  a new name, or off every board
//
// tok is a secret the browser makes up; what others see is its hash. Nothing else about a player is kept: a name, a suit, results.
//
// A ticket is signed and carries the time it was given out. A result is only taken when at least as much real time has passed as the
// run is said to have lasted, and when the numbers are possible on that course. The game runs in the player's browser and its source is
// open, so this keeps out made-up numbers, not somebody who is determined to cheat.
//
// Everything is one file. The free plan allows 2,000 writes a month and locks the store for thirty days after that. So writes are paid
// from a purse that fills by RATE a day. When it is empty, results wait in the cache and go in together with the next write; the browser
// also keeps a result until it hears that it was saved, and sends it again.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decent, tidy } from './names.js';

export const KEEP = 100;
const PURSE = 150, RATE = 50 / 864e5, FRESH = 15 * 6e4, WARM = 5000, OLD = 7 * 864e5;
/** the twenty mountains and the metres of their line */
const PEAKS = { everest: 11300, k2: 4330, kangchenjunga: 5410, lhotse: 3710, makalu: 4700, 'cho-oyu': 5900, dhaulagiri: 8210, manaslu: 7450, 'nanga-parbat': 6300, annapurna: 4640, 'gasherbrum-1': 3950, 'broad-peak': 4500, 'gasherbrum-2': 2560, shishapangma: 4300, 'mont-blanc': 7370, 'monte-rosa': 4850, matterhorn: 2500, jungfrau: 4350, eiger: 2900, grossglockner: 3560 };
const EVENTS = ['free', 'dh', 'gs', 'slab'], LEAST = { dh: 78, gs: 45, slab: 78 };
export class Conflict extends Error {}

/** 'free.0' at home, 'everest.free.0' on a real mountain */
export function course(b) {
  const q = String(b).split('.'); if (q.length === 2) return EVENTS.includes(q[0]) && /^[012]$/.test(q[1]) ? { e: q[0], more: q[0] === 'free' || q[0] === 'slab', metres: 3890 } : null;
  return q.length === 3 && q[1] === 'free' && q[2] === '0' && Object.hasOwn(PEAKS, q[0]) ? { e: 'free', more: true, metres: PEAKS[q[0]], peak: true } : null;
}
const num = v => typeof v === 'number' && Number.isFinite(v);
/** why a result cannot be right, or nothing */
export function doubt(b, v, s) {
  const c = course(b); if (!c || !num(v) || !s || !num(s.clock) || !num(s.top)) return 'form';
  if (s.clock <= 0 || s.clock > 21600 || s.top < 1 || s.top > (c.peak ? 140 : 85)) return 'numbers';
  if (c.e === 'free') return !Number.isInteger(v) || v < 0 || v < Math.floor(s.top * 14.4) || v > s.top * 14.4 + 2500 + s.clock * 450 || s.clock < c.metres / (c.peak ? 100 : 50) ? 'points' : '';
  if (c.e === 'slab' && v < 5e4) return !Number.isInteger(v) || v < 0 || v > 4000 || s.clock < v / 50 - 2 ? 'distance' : '';
  const t = c.e === 'slab' ? 1e5 - v : v; return t < LEAST[c.e] || t > 3600 || t < s.clock - .05 || s.top < 1500 / t ? 'time' : '';
}

/** what one request changes; true when something did */
function apply(d, o) {
  if (o.o === 'gone') { let hit = !!d.p[o.id]; delete d.p[o.id]; for (const b in d.b) { const L = d.b[b].filter(r => r[0] !== o.id); if (L.length !== d.b[b].length) { hit = true; d.b[b] = L; } } return hit; }
  if (o.o === 'name') { const p = d.p[o.id]; if (!p || p[0] === o.name && p[1] === o.col) return false; d.p[o.id] = [o.name, o.col]; return true; }
  const up = course(o.b).more ? 1 : -1, L = d.b[o.b] ||= [], i = L.findIndex(r => r[0] === o.id); if (i >= 0 && (o.v - L[i][1]) * up <= 0) return apply(d, { o: 'name', id: o.id, name: o.name, col: o.col });
  const at = L.findIndex(r => r[0] !== o.id && (o.v - r[1]) * up > 0); if (at < 0 && i < 0 && L.length >= KEEP) return false;   // an equal result stays behind the one that was there first
  const row = [o.id, o.v, o.top, o.day], rest = L.filter(r => r[0] !== o.id), k = at < 0 ? rest.length : rest.indexOf(L[at]); rest.splice(k, 0, row); const out = rest.splice(KEEP); d.b[o.b] = rest; d.p[o.id] = [o.name, o.col];
  for (const [id] of out) if (!Object.values(d.b).some(q => q.some(r => r[0] === id))) delete d.p[id];
  return true;
}

/**
 * store: read() → {text, etag} or null; write(text, etag or null for a new file) → etag, throws Conflict when somebody else was faster
 * cache: get(k), set(k, v, {ttl}) shared between instances, may forget at any time.   later(promise): lets work go on after the answer
 */
export function scores({ store, cache = null, now = Date.now, hidden = [], later = p => p }) {
  const K = 'verglas:scores', hid = new Set(hidden), hits = new Map(); let mem = null, wait = [], busy = null, down = 0, hold = 0;
  const soon = p => p && Promise.race([p.catch(() => null), new Promise(z => setTimeout(z, 900, null))]), share = (k, v, ttl) => soon(cache?.set(k, v, { ttl })), ask = k => soon(cache?.get(k));   // a slow cache must not hold anybody up
  const keep = (doc, etag) => { mem = { doc, etag, seen: now(), at: now(), late: mem?.late || [] }; share(K, { doc, etag, seen: mem.seen }, 864e2); return mem; };
  async function origin() {
    for (let i = 0; i < 3; i++) {
      const r = await store.read(); if (r) return keep(JSON.parse(r.text), r.etag);
      const doc = { v: 1, key: randomBytes(24).toString('hex'), at: now(), tk: PURSE, b: {}, p: {} }; try { return keep(doc, await store.write(JSON.stringify(doc), null)); } catch (e) { if (!(e instanceof Conflict)) throw e; }
    } throw new Error('no store');
  }
  async function load() {
    const t = now(); if (mem && t - mem.at < WARM) return mem;
    const [c, L] = await Promise.all([ask(K), ask(K + ':late')]), was = mem;
    if (c?.doc && (!mem || c.doc.at >= mem.doc.at)) mem = { ...c, at: t, late: [] }; else if (mem) mem.at = t;
    if (mem) mem.late = Array.isArray(L) ? L : was?.late || [];
    if (mem && t - mem.seen < FRESH) return mem;
    if (mem && t < down) return mem; try { return await origin(); } catch (e) { down = t + 6e4; if (mem) { console.warn('scores: the store does not answer', e?.message); return mem; } throw e; }
  }
  const purse = d => Math.min(PURSE, d.tk + Math.max(0, now() - d.at) * RATE);
  /** all that waits goes into one write */
  async function flush() {
    const mine = wait; wait = []; let s = await load(), spent = 0; const ops = [...s.late, ...mine.map(q => q.op)];
    for (let i = 0; ; i++) {
      const d = structuredClone(s.doc); let hit = false; for (const o of ops) hit = apply(d, o) || hit;
      const done = saved => { for (const q of mine) q.ok({ doc: d, saved }); };
      if (!hit) { if (s.late.length) { mem.late = []; share(K + ':late', [], 864e2); } return done(true); }
      const tk = purse(s.doc) - spent, put = async () => { mem.late = ops.slice(-400); await share(K + ':late', mem.late, 864e2); done(false); }; if (tk < 1 || i > 4 || now() < hold) return put();
      d.at = now(); d.tk = tk - 1; spent++;
      try { const e = await store.write(JSON.stringify(d), s.etag); keep(d, e); if (s.late.length || mem.late.length) { mem.late = []; share(K + ':late', [], 864e2); } return done(true); }
      catch (e) { const L = mem.late, was = s.etag; if (e instanceof Conflict) { s = await origin(); s.late = L; } if (!(e instanceof Conflict) || s.etag === was) { hold = now() + 6e4; /* refused, and not because somebody was faster: every further try would cost a write */ console.warn('scores: not written', e?.message); return put(); } await new Promise(z => setTimeout(z, 20 + Math.random() * 120 * (i + 1))); }
    }
  }
  const run = () => busy ||= (async () => { try { while (wait.length) { const mine = wait; try { await flush(); } catch (e) { for (const q of mine) q.no(e); } } } finally { busy = null; } })();
  const commit = op => new Promise((ok, no) => { wait.push({ op, ok, no }); run(); });
  /** as everybody should see it: with what still waits */
  const view = s => { if (!s.late.length) return s.doc; if (s.seenWith !== s.late) { const d = structuredClone(s.doc); for (const o of s.late) apply(d, o); s.shown = d; s.seenWith = s.late; } return s.shown; };
  const rows = (d, b) => (d.b[b] || []).filter(r => !hid.has(r[0]) && d.p[r[0]]).map(r => [r[0], ...d.p[r[0]], r[1], r[2]]);
  const sign = (key, s) => createHmac('sha256', key).update(s).digest('base64url').slice(0, 27);
  const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  /** so many of one kind an hour from one address; the address itself is not kept */
  const often = (ip, kind, max) => { const h = Math.floor(now() / 36e5), k = createHash('sha256').update(`${h}${kind}${ip}`).digest('base64').slice(0, 12); if (hits.size > 5000 || hits.h !== h) { hits.clear(); hits.h = h; } const n = (hits.get(k) || 0) + 1; hits.set(k, n); return n > max; };

  return async function answer(q) {
    const url = new URL(q.url), say = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...h } });
    try {
      if (q.method === 'GET') {
        const s = await load(), d = view(s), b = url.searchParams.get('b'), H = { 'cache-control': 'public, max-age=0, must-revalidate', 'vercel-cdn-cache-control': 'max-age=15, stale-while-revalidate=60' }; if (s.late.length && purse(s.doc) >= 1) later(drain());
        if (b != null) return course(b) ? say({ b, rows: rows(d, b) }, 200, H) : say({ no: 'board' }, 404);
        const lead = {}; for (const k in d.b) { const L = rows(d, k); if (L.length) lead[k] = [L.length, ...L[0].slice(0, 4)]; } return say({ lead }, 200, H);
      }
      if (q.method !== 'POST') return say({ no: 'method' }, 405, { allow: 'GET, POST' });
      const o = q.headers.get('origin'); if (o && (URL.canParse(o) ? new URL(o).host : o) !== (q.headers.get('x-forwarded-host') || q.headers.get('host') || url.host)) return say({ no: 'origin' }, 403);
      const text = await q.text(); if (text.length > 2000) return say({ no: 'size' }, 413); let m; try { m = JSON.parse(text); } catch { m = null; }
      if (!m || typeof m !== 'object' || typeof m.tok !== 'string' || !/^[0-9a-f]{32,64}$/.test(m.tok)) return say({ no: 'form' }, 400);
      const id = createHash('sha256').update('board' + m.tok).digest('hex').slice(0, 12), ip = (q.headers.get('x-real-ip') || q.headers.get('x-forwarded-for') || '').split(',')[0].trim();
      if (m.t === 'start') {
        if (!course(m.b) || !num(m.c) || m.c < 0 || m.c > 40) return say({ no: 'form' }, 400); if (often(ip, 'start', 240)) return say({ no: 'often' }, 429);
        const s = await load(), t = `${now().toString(36)}.${Math.ceil(m.c)}`; return say({ k: `${t}.${sign(s.doc.key, `${t}|${m.b}|${id}`)}` });
      }
      if (!['score', 'name', 'gone'].includes(m.t)) return say({ no: 'form' }, 400); if (often(ip, 'write', 90)) return say({ no: 'often' }, 429);
      if (m.t === 'gone') { const r = await commit({ o: 'gone', id }); return say({ you: id, saved: r.saved }); }
      let name = tidy(m.name) || 'Skier'; if (!decent(name)) name = 'Skier'; const col = (m.col | 0) & 7;
      if (m.t === 'name') { const r = await commit({ o: 'name', id, name, col }); return say({ you: id, name, saved: r.saved }); }
      const why = doubt(m.b, m.v, m.s); if (why) return say({ no: why }, 422); const s = await load(), [t, c, h] = String(m.k).split('.'), at = parseInt(t, 36), gone = now() - at;
      if (!h || !same(h, sign(s.doc.key, `${t}.${c}|${m.b}|${id}`))) return say({ no: 'ticket' }, 403); if (gone > OLD) return say({ no: 'old' }, 403); if (gone < (m.s.clock - c) * 1000 - 3000) return say({ no: 'early' }, 403);
      const v = course(m.b).e === 'free' ? m.v : Math.round(m.v * 1000) / 1000, r = await commit({ o: 'score', id, b: m.b, v, top: Math.round(m.s.top * 10) / 10, day: Math.floor(now() / 864e5), name, col }), L = rows(r.doc, m.b), i = L.findIndex(x => x[0] === id);
      return say({ you: id, name, rank: i < 0 ? 0 : i + 1, rows: L, saved: r.saved });
    } catch (e) { console.error('scores:', e?.message); return say({ no: 'store' }, 503); }
  };
  /** nobody has to finish a run for what waits to be written: looking at a board is enough */
  async function drain() { await busy; if (mem?.late.length) await commit({ o: 'name', id: '' }).catch(() => {}); }
}
