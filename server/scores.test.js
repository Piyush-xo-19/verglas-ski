// node --test server/scores.test.js
import test from 'node:test'; import assert from 'node:assert/strict'; import { Conflict, KEEP, course, doubt, scores } from './scores.js'; import { decent, tidy } from './names.js';

const T0 = Date.UTC(2027, 0, 5), tick = n => n.toString(16).padStart(32, '0');
/** a store that behaves like Blob: a write needs the tag of what it replaces */
const disk = (slow = 0) => { const s = { text: null, tag: 0, writes: 0, reads: 0, off: false, async read() { s.reads++; if (s.off) throw new Error('suspended'); const r = s.text && { text: s.text, etag: `${s.tag}` }; if (slow) await new Promise(z => setTimeout(z, slow)); return r; }, async write(t, e) { s.writes++; if (s.off) throw new Error('suspended'); if (slow) await new Promise(z => setTimeout(z, slow)); if (e == null ? s.text != null : e !== `${s.tag}`) throw new Conflict(); s.text = t; return `${++s.tag}`; } }; return s; };
const cacheOf = () => { const m = new Map(); return { m, get: async k => { const v = m.get(k); return v === undefined ? undefined : JSON.parse(v); }, set: async (k, v) => { m.set(k, JSON.stringify(v)); } }; };
const world = (o = {}) => { const c = { t: T0 }, store = o.store || disk(), cache = o.cache === undefined ? cacheOf() : o.cache, clock = o.clock || c, f = scores({ store, cache, now: () => clock.t, hidden: o.hidden || [], ...o.more });
  const post = async (m, h = {}) => { const r = await f(new Request('https://game.test/api/scores', { method: 'POST', body: typeof m === 'string' ? m : JSON.stringify(m), headers: { host: 'game.test', 'content-type': 'application/json', ...h } })); return { status: r.status, ...await r.json() }; };
  const get = async (q = '') => { const r = await f(new Request('https://game.test/api/scores' + q)); return { status: r.status, h: r.headers, ...await r.json() }; };
  /** a whole run: ticket at 6 s, finish after the time it took */
  const ride = async (tok, b, v, x = {}) => { const s = { clock: 130, top: 38, falls: 0, ...x.s }, k = x.k || (await post({ t: 'start', b, tok, c: 6 }, x.h)).k; if (!x.hurry) clock.t += (s.clock - 6) * 1000; return post({ t: 'score', b, tok, k, v, s, name: x.name ?? 'Mira', col: x.col ?? 1 }, x.h); };
  return { store, cache, clock, post, get, ride, f }; };

test('a run gets its place, better ones replace it, worse ones do not', async () => {
  const w = world(), a = tick(1), b = tick(2);
  let r = await w.ride(a, 'free.0', 5000); assert.equal(r.status, 200); assert.equal(r.rank, 1); assert.equal(r.saved, true);
  r = await w.ride(b, 'free.0', 6000, { name: 'Jo' }); assert.equal(r.rank, 1); r = await w.ride(a, 'free.0', 4000); assert.equal(r.rank, 2); assert.equal(r.rows[1][3], 5000);
  r = await w.ride(a, 'free.0', 6000); assert.equal(r.rank, 2, 'an equal result stays behind the first'); r = await w.ride(a, 'free.0', 6001); assert.equal(r.rank, 1);
  const g = await w.get('?b=free.0'); assert.deepEqual(g.rows.map(q => [q[1], q[3]]), [['Mira', 6001], ['Jo', 6000]]); assert.equal(g.rows.length, 2); assert.ok(!JSON.stringify(g).includes(a), 'the secret never leaves');
  r = await w.ride(a, 'dh.0', 120.1234, { s: { clock: 120.12 } }); assert.equal(r.rank, 1); r = await w.ride(b, 'dh.0', 119, { s: { clock: 119 } }); assert.equal(r.rank, 1, 'less time is better');
  r = await w.ride(a, 'slab.0', 1800, { s: { clock: 60 } }); assert.equal(r.rank, 1); r = await w.ride(b, 'slab.0', 1e5 - 140, { s: { clock: 140 } }); assert.equal(r.rank, 1, 'getting away beats being caught');
  const L = (await w.get()).lead; assert.deepEqual(L['free.0'].slice(0, 1).concat(L['free.0'].slice(2)), [2, 'Mira', 1, 6001]);
});
test('tickets', async () => {
  const w = world(), a = tick(1), b = tick(2), s = { clock: 130, top: 38 }, k = (await w.post({ t: 'start', b: 'free.0', tok: a, c: 6 })).k, send = (o = {}) => w.post({ t: 'score', b: 'free.0', tok: a, k, v: 5000, s, name: 'A', ...o });
  assert.equal((await send()).no, 'early'); w.clock.t += 60e3; assert.equal((await send()).no, 'early'); w.clock.t += 64e3; assert.equal((await send()).rank, 1);
  assert.equal((await send({ tok: b })).no, 'ticket'); assert.equal((await send({ b: 'free.1' })).no, 'ticket'); assert.equal((await send({ k: undefined })).no, 'ticket'); assert.equal((await send({ k: k.replace('.6.', '.39.') })).no, 'ticket');
  assert.equal((await send({ v: 5200 })).rank, 1, 'sending again later is fine'); w.clock.t += 8 * 864e5; assert.equal((await send({ v: 5300 })).no, 'old');
  assert.equal((await w.post({ t: 'start', b: 'free.0', tok: a, c: 200 })).status, 400);
});
test('impossible numbers', () => {
  const s = { clock: 130, top: 38 }, ok = (b, v, x) => assert.equal(doubt(b, v, { ...s, ...x }), '', `${b} ${v}`), no = (b, v, x) => assert.ok(doubt(b, v, { ...s, ...x }), `${b} ${v}`);
  ok('free.0', 8000); ok('free.0', 40000); ok('everest.free.0', 30000, { clock: 420, top: 88 }); ok('matterhorn.free.0', 2000, { clock: 60, top: 60 }); ok('dh.1', 118.2, { clock: 118.2 }); ok('gs.0', 84.3, { clock: 82.3, top: 26 }); ok('slab.2', 0, { clock: 5 }); ok('slab.0', 99862, { clock: 138 });
  no('free.0', 1e9); no('free.0', 100); no('free.0', 8000, { clock: 20 }); no('free.0', 8000.5); no('free.0', NaN); no('free.0', 8000, { top: 300 }); no('dh.0', 12, { clock: 12 }); no('dh.0', 100, { clock: 118 }); no('dh.0', 90, { clock: 90, top: 3 }); no('gs.0', -5); no('slab.0', 99990, { clock: 10 }); no('slab.0', 3900, { clock: 9 }); no('everest.dh.0', 100); no('olympus.free.0', 100); no('__proto__.free.0', 100); no('free.3', 1); no(null, 1); no('free.0', '8000');
  assert.equal(course('toString'), null);
});
test('what a stranger may send', async () => {
  const w = world(), a = tick(1); for (const m of ['', '{', '[]', 'null', '"x"', { t: 'score' }, { t: 'start', tok: 'zz', b: 'free.0', c: 1 }, { t: 'boo', tok: a }, { t: 'start', tok: a, b: { x: 1 }, c: 1 }, { t: 'start', tok: a, b: 'free.0' }]) assert.equal((await w.post(m)).status, 400, JSON.stringify(m));
  assert.equal((await w.post('x'.repeat(3000))).status, 413); assert.equal((await w.post({ t: 'gone', tok: a }, { origin: 'https://evil.test' })).status, 403); assert.equal((await w.post({ t: 'gone', tok: a }, { origin: 'null' })).status, 403); assert.equal((await w.post({ t: 'gone', tok: a }, { origin: 'https://game.test' })).status, 200);
  assert.equal((await w.get('?b=nope')).status, 404); assert.equal((await w.f(new Request('https://game.test/api/scores', { method: 'DELETE' }))).status, 405); assert.equal((await w.ride(a, 'free.0', 5000, { s: null })).status, 200); assert.equal((await w.post({ t: 'score', b: 'free.0', tok: a, k: 'a.b.c', v: 5000 })).status, 422);
});
test('names', async () => {
  assert.equal(tidy('  <b>Zoë</b>  '), 'b Zoë b'); assert.equal(tidy('पीयूष'), 'पीयूष'.normalize('NFKC')); assert.equal(tidy('x'.repeat(40)).length, 14); assert.equal(tidy('‮evil\u0000'), 'evil'); assert.equal(tidy(undefined), ''); assert.equal(tidy('😀'), '');
  for (const n of ['Skier 42', 'Dickson', 'Scunthorpe', 'Grandi', 'Cassie', 'Assam', 'Essex', 'Peacock', 'Sunil MC2', 'Raccoon', 'Hancock', 'Lundqvist', 'Randir', 'Analyst', 'Tito', 'Mira']) assert.ok(decent(n), n);
  for (const n of ['fuck', 'F.U.C.K', 'fuuuck', 'Sh1t', 'n1gger', 'BhenChod', 'ch00tiya chutiya', 'big dick', 'xXfuckXx', 'BigCock']) assert.ok(!decent(n), n);
  const w = world(), r = await w.ride(tick(1), 'free.0', 5000, { name: 'fuck you' }); assert.equal(r.rows[0][1], 'Skier'); const q = await w.post({ t: 'name', tok: tick(1), name: 'Anna', col: 5 }); assert.equal(q.name, 'Anna'); assert.deepEqual((await w.get('?b=free.0')).rows[0].slice(1, 3), ['Anna', 5]);
});
test('leaving takes everything out', async () => {
  const w = world(), a = tick(1); await w.ride(a, 'free.0', 5000); await w.ride(a, 'k2.free.0', 5000, { s: { clock: 200 } }); await w.ride(tick(2), 'free.0', 4000); const r = await w.post({ t: 'gone', tok: a }); assert.equal(r.saved, true); const L = (await w.get()).lead; assert.deepEqual(Object.keys(L), ['free.0']); assert.equal(L['free.0'][0], 1); assert.ok(!w.store.text.includes(r.you));
});
test('a hundred per board, and names of those who fall out are forgotten', async () => {
  const w = world({ store: disk() }); let d; for (let i = 0; i < 130; i++) { d = await w.ride(tick(i + 1), 'free.0', 3000 + i * 10, { h: { 'x-real-ip': `10.0.0.${i}` } }); assert.equal(d.status, 200); w.clock.t += 36e5; } const doc = JSON.parse(w.store.text); assert.equal(doc.b['free.0'].length, KEEP); assert.equal(Object.keys(doc.p).length, KEEP); assert.equal(doc.b['free.0'][0][1], 4290);
  const r = await w.ride(tick(999), 'free.0', 3100); assert.equal(r.rank, 0); assert.equal(r.saved, true); assert.equal(r.rows.length, KEEP);
});
test('the purse: never more than 1,700 writes in thirty days, and nothing is lost while it is empty', async () => {
  const w = world(); let n = 0, best = 3000; const wrote = []; for (let day = 0; day < 40; day++) for (let i = 0; i < 120; i++) { const b = w.store.writes, r = await w.ride(tick(1 + n % 50), `free.${n % 3}`, 2000 + ++n, { h: { 'x-real-ip': `10.0.${n % 250}.1` } }); assert.equal(r.status, 200); assert.ok(r.rank > 0); if (w.store.writes > b) wrote.push(w.clock.t); w.clock.t += 864e5 / 120 - 124e3; }
  for (const t of wrote) assert.ok(wrote.filter(q => q >= t && q < t + 30 * 864e5).length <= 1700); assert.ok(wrote.length > 1500); const saw = (await w.get('?b=free.0')).rows; w.clock.t += 864e5; await w.get(); await new Promise(z => setTimeout(z, 30)); const doc = JSON.parse(w.store.text); assert.deepEqual(doc.b['free.0'].map(r => r[1]), saw.map(r => r[3]), 'what waited was written');
});
test('eight instances at once lose nothing', async () => {
  const store = disk(3), cache = cacheOf(), clock = { t: T0 }, W = [...Array(8)].map(() => world({ store, cache, clock })), K = await Promise.all(W.flatMap((w, i) => [...Array(5)].map(async (_, j) => [w, tick(100 + i * 5 + j), (await w.post({ t: 'start', b: 'free.0', tok: tick(100 + i * 5 + j), c: 0 })).k]))); clock.t += 200e3;
  const send = () => Promise.all(K.map(([w, tok, k], n) => w.post({ t: 'score', b: 'free.0', tok, k, v: 5000 + n, s: { clock: 130, top: 38 }, name: `R${n}`, col: 0 }))); const R = await send(); assert.ok(R.every(r => r.status === 200)); await Promise.all(K.map(([w, tok, k], n) => R[n].saved ? 0 : w.post({ t: 'score', b: 'free.0', tok, k, v: 5000 + n, s: { clock: 130, top: 38 }, name: `R${n}`, col: 0 })));
  const rows = JSON.parse(store.text).b['free.0']; assert.equal(rows.length, 40); assert.deepEqual(rows.map(r => r[1]), rows.map(r => r[1]).sort((a, b) => b - a)); assert.equal(new Set(rows.map(r => r[0])).size, 40);
});
test('a store that does not answer', async () => {
  const w = world(); assert.equal((await w.ride(tick(1), 'free.0', 5000)).saved, true); w.store.off = true; const r = await w.ride(tick(2), 'free.0', 6000); assert.equal(r.status, 200); assert.equal(r.saved, false); assert.equal(r.rank, 1); w.clock.t += 36e5; assert.equal((await w.get('?b=free.0')).rows.length, 2, 'shown from memory'); w.store.off = false; w.clock.t += 36e5; await w.get(); await new Promise(z => setTimeout(z, 20)); assert.equal(JSON.parse(w.store.text).b['free.0'].length, 2);
  const x = world({ store: Object.assign(disk(), { off: true }), cache: null }); assert.equal((await x.get()).status, 503); assert.equal((await x.post({ t: 'start', b: 'free.0', tok: tick(1), c: 1 })).status, 503); x.store.off = false; assert.equal((await x.get()).status, 200);
  const y = world({ store: Object.assign(disk(), { text: 'broken' }) }); assert.equal((await y.get()).status, 503); assert.equal(y.store.text, 'broken', 'a file that cannot be read is never written over');
});
test('a store that refuses every write is not hammered', async () => {
  const w = world(); await w.ride(tick(1), 'free.0', 5000); const n = w.store.writes, old = w.store.write; w.store.write = async () => { w.store.writes++; throw new Conflict(); }; for (let i = 0; i < 20; i++) { const r = await w.ride(tick(2 + i), 'free.0', 5100 + i, { h: { 'x-real-ip': `1.1.1.${i}` }, hurry: 1, s: { clock: 100 } }); assert.ok(r.no === 'early' || r.saved === false); }
  const k = (await w.post({ t: 'start', b: 'free.0', tok: tick(50), c: 0 })).k; w.clock.t += 2e5; for (let i = 0; i < 20; i++) { const r = await w.post({ t: 'score', b: 'free.0', tok: tick(50), k, v: 6000 + i, s: { clock: 120, top: 38 }, name: 'Z' }); assert.equal(r.saved, false); assert.equal(r.rank, 1); } assert.equal(w.store.writes - n, 1); w.store.write = old; w.clock.t += 61e3; await w.get(); await new Promise(z => setTimeout(z, 20)); assert.equal(JSON.parse(w.store.text).b['free.0'][0][1], 6019);
});
test('hidden riders and too many requests', async () => {
  const w = world(); const you = (await w.ride(tick(1), 'free.0', 9000)).you; await w.ride(tick(2), 'free.0', 4000); const h = world({ store: w.store, hidden: [you], clock: w.clock }); assert.equal((await h.get('?b=free.0')).rows.length, 1); assert.equal((await h.get()).lead['free.0'][0], 1);
  let last; for (let i = 0; i < 260; i++) last = await w.post({ t: 'start', b: 'free.0', tok: tick(5), c: 1 }, { 'x-real-ip': '9.9.9.9' }); assert.equal(last.status, 429); assert.equal((await w.post({ t: 'start', b: 'free.0', tok: tick(5), c: 1 }, { 'x-real-ip': '9.9.9.8' })).status, 200); w.clock.t += 36e5; assert.equal((await w.post({ t: 'start', b: 'free.0', tok: tick(5), c: 1 }, { 'x-real-ip': '9.9.9.9' })).status, 200);
});
test('looking costs few reads of the store', async () => { const w = world(); await w.ride(tick(1), 'free.0', 5000); const n = w.store.reads; for (let i = 0; i < 2000; i++) { await w.get(i % 2 ? '' : '?b=free.0'); w.clock.t += 43200; } assert.ok(w.store.reads - n <= 97, `${w.store.reads - n} in a day`); });
