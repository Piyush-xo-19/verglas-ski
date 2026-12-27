// The world leaderboard as the browser sees it. server/scores.js decides what counts; without that server the game simply has no leaderboard.
import { more } from './game.js';
const API = 'api/scores', hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
/** the lines of the home mountain, for a player who looks from another one */
export const LINES = ['Crown Line', 'Widow Couloir', 'Larch Run'], TOP = 100;
/** the event of a board: 'free.0' at home, 'everest.free.0' on a real mountain */
export const kind = b => b.split('.').at(-2);
const beats = (b, a, z) => z == null || (more(kind(b)) ? a > z : a < z);

export class Ranks {
  /** what stays in the browser: tok, a secret that makes the results his; on, whether he takes part; best, what the board has of him; wait, what it has not confirmed yet */
  constructor(store, save) { this.me = store.me; this.st = store; this.s = store.lb ||= {}; this.s.tok ||= hex(16); this.s.best ||= {}; this.s.wait ||= {}; this.save = save; this.live = !window.__pack && /^https?:$/.test(location.protocol); this.seen = new Map(); this.last = null; this.tk = null; this.n = 0; this.asked = 0; this.busy = 0; this.onchange = () => {}; if (this.live) setTimeout(() => this.again(), 9000); }
  get on() { return this.live && !!this.s.on; }
  async ask(q, m) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 9000);
    try { const r = await fetch(API + q, m ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...m, tok: this.s.tok }), signal: c.signal } : { signal: c.signal }); return r.headers.get('content-type')?.includes('json') ? await r.json() : { no: 'net' }; } catch { return { no: 'net' }; } finally { clearTimeout(t); }
  }
  /** the first hundred of one board, or null when nobody answers */
  async look(b, fresh = 3e4) { const s = this.seen.get(b); if (s && performance.now() - s.t < fresh) return s.rows; const r = await this.ask(`?b=${b}`); if (!r.rows) return s?.rows || null; this.seen.set(b, { rows: r.rows, t: performance.now() }); return r.rows; }
  /** the first place of every board */
  async lead() { if (!this.live) return null; if (this.L && performance.now() - this.Lt < 6e4) return this.L; const r = await this.ask(''); if (r.lead) { this.L = r.lead; this.Lt = performance.now(); } return this.L || null; }

  // ---- a run
  start() { this.n++; this.tk = null; this.asked = 0; this.last = null; }
  /** a few seconds into the run it asks for a ticket: most restarts come sooner */
  ride(b, clock) { if (!this.live || this.tk || clock < 6 || clock > 38 || this.asked && clock < this.asked + 7) return; this.asked = clock; const n = this.n; this.ask('', { t: 'start', b, c: clock }).then(r => { if (r.k && n === this.n) this.tk = { b, k: r.k }; }); }
  done(b, v, s) {
    const t = this.tk; this.tk = null; if (!this.live) return; const L = this.last = { b, v, st: 'wait', rank: 0 }; if (t?.b !== b) { L.st = this.asked ? 'none' : ''; return; } const m = { t: 'score', b, k: t.k, v, s };
    if (this.on) return this.send(m, L); if (!this.s.wait[b] || beats(b, v, this.s.wait[b].v)) this.s.wait[b] = m; /* in case he decides to take part */ this.look(b).then(rows => { if (this.last !== L || L.st !== 'wait') return; L.rows = rows; L.rank = rows ? this.place(b, v, rows) : 0; L.st = !rows ? '' : L.rank ? 'would' : 'out'; this.onchange(); });
  }
  /** the place a result would take; 0: not among the first hundred */
  place(b, v, rows) { const n = rows.filter(r => r[0] !== this.s.id && !beats(b, v, r[3])).length + 1; return n > TOP ? 0 : n; }
  mine(rows) { return (rows || []).findIndex(r => r[0] === this.s.id); }
  async send(m, L) {
    if (!beats(m.b, m.v, this.s.best[m.b])) { const rows = await this.look(m.b), i = this.mine(rows); L.rows = rows; L.rank = i + 1; L.st = !rows ? '' : i < 0 ? 'out' : 'same'; return this.onchange(); }
    this.s.wait[m.b] = m; this.save(); this.busy++; const r = await this.ask('', { ...m, name: this.me.name, col: this.me.col }); this.busy--; if (r.rows) { this.took(m, r); L.rows = r.rows; L.rank = r.rank; L.st = r.rank ? 'in' : 'out'; } else if (this.later(r)) L.st = 'kept'; else { delete this.s.wait[m.b]; this.save(); L.st = 'no'; } this.onchange();
  }
  took(m, r) { this.s.id = r.you; this.s.as = r.name; if (beats(m.b, m.v, this.s.best[m.b])) this.s.best[m.b] = m.v; if (r.saved && this.s.wait[m.b]?.v === m.v) delete this.s.wait[m.b]; this.seen.set(m.b, { rows: r.rows, t: performance.now() }); this.L = null; this.save(); }
  later(r) { return ['net', 'store', 'often'].includes(r.no); }
  /** whatever the board has not confirmed goes out once more */
  async again() { if (!this.on || this.busy) return; this.busy++; for (const m of Object.values(this.s.wait)) { const r = await this.ask('', { ...m, name: this.me.name, col: this.me.col }); if (r.rows) this.took(m, r); else if (this.later(r)) break; else { delete this.s.wait[m.b]; this.save(); } } this.busy--; }

  // ---- taking part
  async join() { this.s.on = 1; this.save(); const L = this.last, m = L && this.s.wait[L.b]; if (m) { L.st = 'wait'; await this.send(m, L); } await this.again(); this.onchange(); }
  /** a new name or suit, once he has stopped changing it */
  dress() { if (!this.on || !this.s.id) return; clearTimeout(this.dT); this.dT = setTimeout(async () => { const r = await this.ask('', { t: 'name', name: this.me.name, col: this.me.col }); if (r.name) { this.s.as = r.name; for (const { rows } of this.seen.values()) for (const q of rows) if (q[0] === this.s.id) { q[1] = r.name; q[2] = this.me.col; } this.save(); this.onchange(); } }, 900); }
  /** everything of his is taken down; true when the board has done it */
  async leave() { const r = await this.ask('', { t: 'gone' }); if (r.no) return false; this.s = this.st.lb = { tok: hex(16), best: {}, wait: {} }; this.seen.clear(); this.L = null; this.save(); return true; }
}
