// Expedition mode: the real mountains. assets/peaks holds what tools/peaks.py cut out of the Copernicus elevation model:
// the face at 4 m and the range around it at 64 m. Here the face becomes the ground the game is played on.
import { clamp, smooth, lerp } from './shared.js';
import { MOUNTAINS } from './mountains.js';

const q = new URLSearchParams(location.search);
export const PEAK = /^[a-z0-9-]{2,24}$/.exec(q.get('m') || '')?.[0] || null;
/** go to a mountain (or home, with nothing): the world is built once, so the page starts again */
export function travel(id) { const u = new URL(location.href); id ? u.searchParams.set('m', id) : u.searchParams.delete('m'); u.searchParams.delete('room'); u.searchParams.set('go', id ? '1' : '0'); location.href = u.href; }
export const peakFiles = id => ['peaks/index.json', `peaks/${id}.face.bin`, `peaks/${id}.range.bin`, 'camp.glb.bin'];

/** on a real mountain there is no village, nothing to knock over, no one to watch */
export const NOBODY = {
  village: () => ({ lead: () => 0, hold: () => 0, clear: () => false, sculpt() {}, async build() {}, hour() {}, update() {}, funnel() {} }),
  obstacles: () => ({ free: false, all: [], on: {}, set() {}, build() {}, update() {}, way: p => p, ahead: () => null, open: () => true, clear: () => false, smash() {} }),
};

const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v); return lerp(lerp(hash(i, j), hash(i + 1, j), s), lerp(hash(i, j + 1), hash(i + 1, j + 1), s), t) * 2 - 1; }

/** how far into a crevasse a place is, 0 to 1 */
export function slot(c, x, z) {
  const dx = x - c.x, dz = z - c.z, u = dx * c.tx + dz * c.tz, v = dx * c.tz - dz * c.tx; if (v < c.v0 || v > c.v1 || Math.abs(u) > c.hw + 4) return 0;
  return smooth(c.hw + 1.2, c.hw - 1, Math.abs(u - 1.6 * noise(v / 9, c.seed * 3.7))) * smooth(c.v0, c.v0 + 4, v) * smooth(c.v1, c.v1 - 4, v);
}

export async function peakWorld(id, load, gz, unpack) {
  const P = JSON.parse(new TextDecoder().decode(await load('assets/peaks/index.json'))).find(p => p.id === id); if (!P) throw new Error(`no mountain called ${id}`);
  const [a, b] = await Promise.all(['face', 'range'].map(k => gz(`assets/peaks/${id}.${k}.bin`, load)));
  const lo = unpack(a, 512, 1024, P.face.q, P.face.base), far = unpack(b, 768, 768, P.far.q, P.far.base);
  const NX = 1024, NZ = 2048, N = NX * NZ, h = new Float32Array(N), mask = new Uint8Array(N * 4), route = { name: P.name, z0: 40, dz: 20, x: P.x, w: P.w, jumps: [] };
  const lineX = z => { const t = clamp((z - 40) / 20, 0, P.x.length - 1.001), i = t | 0; return lerp(P.x[i], P.x[i + 1], t - i); };
  // twice as fine, by a smooth cubic through the measured points
  const cub = (p, t) => { const [a, b, c, d] = p; return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); };
  const half = new Float32Array(NX * 1024); for (let j = 0; j < 1024; j++) for (let i = 0; i < NX; i++) { const k = i >> 1, t = (i & 1) / 2; half[j * NX + i] = cub([-1, 0, 1, 2].map(o => lo[j * 512 + clamp(k + o, 0, 511)]), t); }
  for (let j = 0; j < NZ; j++) { const k = j >> 1, t = (j & 1) / 2, r = [-1, 0, 1, 2].map(o => clamp(k + o, 0, 1023) * NX); for (let i = 0; i < NX; i++) h[j * NX + i] = t ? cub([half[r[0] + i], half[r[1] + i], half[r[2] + i], half[r[3] + i]], t) : half[r[1] + i]; }
  // 30 m of measurement cannot hold ledges, ribs or wind pillows: they are added where the ground is steep, and left off the line
  const out = h.slice(), line = new Float32Array(N);
  // ---- where each piece of ground lies along the line: by the altitude the line really has there
  const alt = z => h[clamp(Math.round(z / 2), 0, NZ - 1) * NX + clamp(Math.round(lineX(z) / 2) + 512, 0, NX - 1)] + P.off;
  const whenAt = m => { let z = 80; while (z < 3960 && alt(z) > m) z += 4; return z; };
  const top = alt(80), foot = alt(3900), sections = [];
  const M = MOUNTAINS[id] || { way: [], camps: [], ice: [] };
  for (const [name, hi, lo, kind] of M.way) { const z0 = whenAt(hi), z1 = Math.max(whenAt(lo), z0 + (kind === 'step' ? 40 : 70)); if (z0 < 3820) sections.push({ name, z0, z1, kind }); }
  const inside = (z, kind, ease = 40) => { let v = 0; for (const s of sections) if (s.kind === kind) v = Math.max(v, smooth(s.z0 - ease, s.z0, z) * smooth(s.z1 + ease, s.z1, z)); return v; };
  // how wide the way is: never a piste. It opens and pinches, and in a gully or on a ridge there is hardly room to turn
  const HALF = { ridge: 9, step: 8, cliff: 14, couloir: 8.5, serac: 13, band: 13, yellow: 16, face: 19, shelf: 27, cwm: 26 };
  route.w = P.w.map((w, i) => { const z = 40 + i * 20; let W = clamp(w * (.72 + .42 * noise(z / 170, 3.3) + .18 * noise(z / 57, 9.1)), 12, 30); for (const s of sections) W = lerp(W, HALF[s.kind], smooth(s.z0 - 70, s.z0, z) * smooth(s.z1 + 70, s.z1, z)); return W * (z < 130 ? 1.2 : 1); });
  const wideAt = z => { const t = clamp((z - 40) / 20, 0, route.w.length - 1.001), i = t | 0; return lerp(route.w[i], route.w[i + 1], t - i); };
  for (let j = 0; j < NZ; j++) { const z = j * 2, cx = lineX(z), W = wideAt(z), S = { ridge: Math.max(inside(z, 'ridge'), inside(z, 'step', 20)), couloir: inside(z, 'couloir'), band: inside(z, 'band', 14), yellow: inside(z, 'yellow', 14), face: inside(z, 'face'), serac: inside(z, 'serac'), cwm: inside(z, 'cwm') }, open = smooth(70, 170, z) * smooth(3980, 3880, z), step = sections.find(s => (s.kind === 'step' || s.kind === 'cliff') && Math.abs(z - s.z0 - 16) < 30), slant = Math.hypot(1, (lineX(z + 20) - lineX(z - 20)) / 40);
    for (let i = 0; i < NX; i++) { const k = j * NX + i, x = (i - 512) * 2, on = line[k] = smooth(W + 16, W, Math.abs(x - cx) / slant);
      const gx = (h[j * NX + Math.min(NX - 1, i + 3)] - h[j * NX + Math.max(0, i - 3)]) / 12, gz_ = (h[Math.min(NZ - 1, j + 3) * NX + i] - h[Math.max(0, j - 3) * NX + i]) / 12, st = Math.hypot(gx, gz_), crag = smooth(.75, 1.35, st);
      const edge = smooth(0, 60, Math.min(x + 1024, 1022 - x, 4094 - z)); // the last metres meet the range around it
      let y = h[k] + (1 - on) * edge * (crag * (7 * (1 - Math.abs(noise(x / 34 + noise(x / 90, z / 90), z / 52))) - 4 + 2.2 * noise(x / 11, z / 14)) + .9 * noise(x / 26, z / 26)) + .22 * noise(x / 9 + 40, z / 9) * edge;
      // ---- the way itself: wind-carved, lumpy, rolling
      const d = Math.abs(x - cx) / slant, way = smooth(W + 14, W - 1, d), rough = 1 - .6 * S.cwm - .45 * S.face;
      y += way * open * rough * (2.3 * noise(x / 34, z / 41) + 1.3 * noise(x / 12 + 7, z / 13) + .75 * noise(x / 6.5, z / 7.5 + 3) + .6 * Math.abs(noise((x + .5 * z) / 5, (z - .5 * x) / 19)));
      // a ridge falls away on both sides; a gully and a serac wall rise from them
      if (S.ridge > 0) y -= S.ridge * 15 * smooth(W + 1, W + 20, d) * smooth(W + 75, W + 35, d);
      const wall = S.couloir * smooth(W + 1, W + 9, d) * smooth(W + 46, W + 20, d);
      if (wall > 0) y += wall * (11 + 5 * noise(x / 13, z / 17) + 2.5 * noise(x / 5, z / 6));
      if (S.face > 0) y += S.face * way * (.45 * Math.abs(noise(x / 5.5, z / 55)) - .2); // runnels down an ice face
      if (S.band + S.yellow > 0) { const st = z / 13 + 1.5 * noise(x / 27, z / 45) + .4 * noise(x / 6, z / 11), f = st - Math.floor(st); y += (S.band + S.yellow) * smooth(W + 30, W + 6, d) * (2.8 * (smooth(.66, 1, f) - f) + 1.4 + 1.1 * Math.abs(noise(x / 9, z / 7))); } // tilted slabs, stepping down
      if (S.serac > 0) y += S.serac * way * 1.5 * Math.max(0, noise(x / 10 + 3, z / 9));
      if (step) { const v = z - step.z0 - 16; y += way * 3.2 * smooth(-18, -1, v) * smooth(5, -1, v); }
      out[k] = y;
      const slope = Math.atan(st) * 57.3, ledge = noise(y / 8 + 1.6 * noise(x / 55, z / 55), (x + z) / 170) + .5 * noise((x - z) / 9, y / 26); /* snow stays on the ledges and in the grooves of a face */
      const rock = smooth(42, 54, slope + 8 * noise(x / 31, z / 31) + 4 * noise(x / 7, z / 7)) * smooth(-.55, .05, ledge) * (1 - on);
      const ice = smooth(.25, .6, noise(x / 60 + 9, z / 90) + .5 * noise(x / 17, z / 25)) * smooth(30, 40, slope);
      // bands of rock right across the way, with tongues of snow through them; ice on the faces; rock in the gully walls
      const tongue = smooth(.15, .6, noise(x / 8 + 5, z / 23)), bandRock = Math.max(S.band, S.yellow) * smooth(W + 30, W + 6, d) * (1 - .8 * tongue) * smooth(-.8, -.25, noise(x / 19, z / 8) + .5 * noise(x / 6, z / 5));
      const wallRock = wall * smooth(-.35, .2, noise(y / 6 + noise(x / 20, z / 20), z / 40));
      const R = Math.max(rock, bandRock, wallRock);
      mask[k * 4] = S.yellow * smooth(W + 40, W + 10, d) * 255 + .5 | 0; /* on the real mountains this channel tints the rock yellow */ mask[k * 4 + 1] = R * 255 + .5 | 0; mask[k * 4 + 2] = Math.max(ice, S.face * smooth(-.45, .25, noise(x / 14, z / 30) + .4 * noise(x / 4, z / 12)) * smooth(W + 50, W + 10, d)) * 255 * (1 - R) + .5 | 0; } }
  // ---- camps, at their altitudes: tents pitched where they can be, not in rows, with a snow wall and the stores
  const want = M.camps;
  const at = (x, z) => out[clamp(Math.round(z / 2), 0, NZ - 1) * NX + clamp(Math.round(x / 2) + 512, 0, NX - 1)];
  const camps = want.filter(([, m]) => m > foot - 90).map(([name, m], n) => ({ name, hut: /Hut/.test(name), z: clamp(whenAt(m), 260, 3900), side: n % 2 ? -1 : 1, tents: [], gear: [] }));
  for (const c of camps) { const z2 = sections.find(s => s.kind === 'couloir' || s.kind === 'ridge' ? c.z > s.z0 - 90 && c.z < s.z1 + 90 : false); if (z2) c.z = clamp(z2.z1 + 110, 260, 3900); } // no one pitches in a gully or on a knife edge
  camps.forEach((c, n) => { if (n && c.z < camps[n - 1].z + 170) c.z = Math.min(3900, camps[n - 1].z + 170); });
  for (const [n, c] of camps.entries()) {
    const many = c.hut ? 1 : /4|Base/.test(c.name) ? 7 : 5;
    for (let i = 0; i < 40 && c.tents.length < many; i++) { const z = c.z + (hash(n, i + 20) - .5) * 46, x = lineX(z) + c.side * (wideAt(z) * .72 + 1.5 + hash(n, i) * 11); if (c.tents.some(t => Math.hypot(t.x - x, t.z - z) < 4.6)) continue; c.tents.push({ x, z, y: at(x, z), kind: c.hut ? 5 : hash(n, i + 30) * 5 | 0, r: hash(n, i + 40), yaw: (hash(n, i + 50) - .5) * 1.1 }); }
    for (const [i, t] of c.tents.entries()) { if (c.hut) break; if (i % 2 === 0) c.gear.push({ x: t.x, z: t.z, kind: 'wall', yaw: Math.PI + (hash(n, i + 60) - .5) * .5, r: hash(n, i + 61) }); if (i % 3 === 1) c.gear.push({ x: t.x - c.side * 2.6, z: t.z + 1.4, kind: 'stores', yaw: hash(n, i + 62) * 6.28, r: .5 }); } }
  for (const c of camps) for (const t of c.tents) { t.y = at(t.x, t.z); const R = c.hut ? 10 : 7; for (let j = Math.max(0, (t.z - R) / 2 | 0); j <= Math.min(NZ - 1, (t.z + R) / 2); j++) for (let i = Math.max(0, (t.x - R) / 2 + 512 | 0); i <= Math.min(NX - 1, (t.x + R) / 2 + 512); i++) { const k = j * NX + i, f = smooth(R - 2, R - 5, Math.hypot((i - 512) * 2 - t.x, j * 2 - t.z)); out[k] = lerp(out[k], t.y - .15, f); mask[k * 4 + 1] *= 1 - f; } }
  // ---- blocks of glacier ice beside the way where seracs stand, and above the gullies
  const blocks = []; for (const [n, q] of sections.entries()) if (q.kind === 'serac' || /Serac|Bottleneck/.test(q.name)) for (let i = 0; i < (q.kind === 'serac' ? 46 : 14); i++) { const z = lerp(q.z0 - 20, q.z1 + 20, hash(n, i + 300)), side = q.name === 'Serac' ? 1 : hash(n, i + 301) < .5 ? -1 : 1, s = 1.2 + 4.8 * hash(n, i + 302) ** 2, x = lineX(z) + side * (wideAt(z) + s * .8 + 1 + hash(n, i + 303) * (q.name === 'Serac' ? 6 : 20)); if (camps.some(c => c.tents.some(t => Math.hypot(t.x - x, t.z - z) < s + 4))) continue; blocks.push({ x, z, s, tall: (q.name === 'Serac' ? 2.1 : 1) * (.7 + hash(n, i + 304)), r: hash(n, i + 305) }); }
  // ---- crevasses. Across the line each leaves a snow bridge on one side; off the line they run as they please
  const cracks = [], crack = (x, z, tx, tz, v0, v1, hw, seed) => cracks.push({ x, z, tx, tz, v0, v1, hw, seed });
  const tight = z => sections.some(s => ['ridge', 'step', 'cliff', 'couloir', 'face', 'yellow', 'band'].includes(s.kind) && z > s.z0 - 60 && z < s.z1 + 60);
  const icy = m => M.ice.some(([hi, lo]) => m <= hi && m >= lo);
  for (let n = 0, z = 380; z < 3700; n++, z += (icy(alt(z)) ? 95 : 260) + 80 * hash(n, 71)) { if (tight(z) || camps.some(c => Math.abs(z - c.z) < 75)) continue;
    const dx = (lineX(z + 12) - lineX(z - 12)) / 24, l = Math.hypot(dx, 1), W = wideAt(z), s = hash(n, 72) < .5 ? 1 : -1, bridge = W * (.30 + .15 * hash(n, 73)), a = -s * (W + 9), b = s * (W - bridge);
    crack(lineX(z), z, dx / l, 1 / l, Math.min(a, b), Math.max(a, b), 1.7 + .7 * hash(n, 74), n); }
  // over the whole mountain, in families that lie across the slope: crowded on the glaciers, fewer elsewhere, none on the steep walls
  for (let n = 0, groups = 0; n < 4000 && groups < 120; n++) { const x0 = hash(n, 81) * 1900 - 950, z0 = 160 + hash(n, 82) * 3750, m = h[clamp(Math.round(z0 / 2), 0, NZ - 1) * NX + clamp(Math.round(x0 / 2) + 512, 0, NX - 1)] + P.off;
    if (!icy(m) && hash(n, 85) > .3) continue;
    const gx = (at(x0 + 14, z0) - at(x0 - 14, z0)) / 28, gz_ = (at(x0, z0 + 14) - at(x0, z0 - 14)) / 28, g = Math.hypot(gx, gz_); if (g > .85) continue; const tx = gx / (g || 1), tz = gz_ / (g || 1), many = 2 + (hash(n, 86) * (icy(m) ? 5 : 2) | 0); let made = 0;
    for (let i = 0; i < many; i++) { const u = (i - many / 2) * (13 + 8 * hash(n, 87)), side = (hash(n, i + 90) - .5) * 26, x = x0 + tx * u + tz * side, z = z0 + tz * u - tx * side, len = 9 + 34 * hash(n, i + 120);
      if (z < 150 || Math.abs(x - lineX(z)) < wideAt(z) + len + 10 || camps.some(c => Math.abs(z - c.z) < 60 && Math.abs(x - lineX(z)) < 90)) continue; crack(x, z, tx, tz, -len, len, 1.6 + 2.2 * hash(n, i + 150) ** 2, 100 + n * 8 + i); made++; }
    if (made) groups++; }
  for (const c of cracks) { const R = Math.max(-c.v0, c.v1) + 8, steep = Math.abs(at(c.x + c.tx * 8, c.z + c.tz * 8) - at(c.x - c.tx * 8, c.z - c.tz * 8)) / 16, deep = 7 + steep * 2 * (c.hw + 1.4); /* on a steep face the far lip is already lower: dig below it */ for (let j = Math.max(0, (c.z - R) / 2 | 0); j <= Math.min(NZ - 1, (c.z + R) / 2); j++) for (let i = Math.max(0, (c.x - R) / 2 + 512 | 0); i <= Math.min(NX - 1, (c.x + R) / 2 + 512); i++) { const x = (i - 512) * 2, z = j * 2, k = j * NX + i, f = slot(c, x, z);
      if (c.seed < 100) { const u = (x - c.x) * c.tx + (z - c.z) * c.tz, v = (x - c.x) * c.tz - (z - c.z) * c.tx, across = smooth(c.v0 - 1, c.v0 + 4, v) * smooth(c.v1 + 1, c.v1 - 4, v), e = c.hw + 1; // on the line: a lip that throws, and a far side that sits lower
        out[k] += across * (.9 * smooth(-e - 9, -e - 1, u) * smooth(-e + 1, -e - 1, u) - .5 * smooth(c.hw - 1, e, u) * smooth(e + 18, e + 3, u)); }
      const lip = slot({ ...c, hw: c.hw + 2.2 }, x, z); if (lip <= 0) continue; out[k] -= deep * f; mask[k * 4 + 3] = Math.max(mask[k * 4 + 3], Math.max(f, .55 * lip) * 255); mask[k * 4 + 1] *= 1 - f; mask[k * 4 + 2] *= 1 - f; } }
  const rocks = []; for (let n = 0; n < 30000 && rocks.length < 700; n++) { const x = hash(n, 1) * 1980 - 990, z = 80 + hash(n, 2) * 3960, k = (z / 2 | 0) * NX + ((x / 2 | 0) + 512); if (line[k] > .01 || mask[k * 4 + 3] || camps.some(c => c.tents.some(t => Math.abs(t.x - x) < 8 && Math.abs(t.z - z) < 8)) || Math.abs(x - lineX(z)) < wideAt(z) + 8 || mask[k * 4 + 1] / 255 < hash(n, 3) + .25) continue; rocks.push({ x, z, t: hash(n, 4) * 3.999 | 0, s: .5 + 2.4 * hash(n, 5) ** 4, r: hash(n, 6) }); }
  const marks = [...sections.map(q => ({ name: q.name, z: q.z0 })), ...camps.map(c => ({ name: c.name, z: c.z - 12 }))].sort((a, b) => a.z - b.z);
  return { peak: P, camps, sections, marks, blocks, cracks, h: out, hf: far, mask, rocks, meta: { play: { nx: NX, nz: NZ }, far: { n: 768 }, routes: [route] } };
}

/** air density, kg/m³, in the standard atmosphere, scaled so that the home mountain keeps its .96 at 2800 m */
export const airAt = m => .96 * Math.pow((1 - 2.25577e-5 * m) / (1 - 2.25577e-5 * 2800), 4.256);
