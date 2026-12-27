// Expedition mode: the real mountains. assets/peaks holds what tools/peaks.py cut out of the Copernicus elevation model:
// the face at 4 m and the range around it at 64 m. Here the face becomes the ground the game is played on.
import { clamp, smooth, lerp } from './shared.js';

const q = new URLSearchParams(location.search);
export const PEAK = /^[a-z0-9-]{2,24}$/.exec(q.get('m') || '')?.[0] || null;
/** go to a mountain (or home, with nothing): the world is built once, so the page starts again */
export function travel(id) { const u = new URL(location.href); id ? u.searchParams.set('m', id) : u.searchParams.delete('m'); u.searchParams.delete('room'); u.searchParams.set('go', id ? '1' : '0'); location.href = u.href; }
export const peakFiles = id => ['peaks/index.json', `peaks/${id}.face.bin`, `peaks/${id}.range.bin`];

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
  const lineX = z => { const t = clamp((z - 40) / 20, 0, P.x.length - 1.001), i = t | 0; return lerp(P.x[i], P.x[i + 1], t - i); }, lineW = z => P.w[clamp((z - 40) / 20, 0, P.w.length - 1) | 0];
  // twice as fine, by a smooth cubic through the measured points
  const cub = (p, t) => { const [a, b, c, d] = p; return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); };
  const half = new Float32Array(NX * 1024); for (let j = 0; j < 1024; j++) for (let i = 0; i < NX; i++) { const k = i >> 1, t = (i & 1) / 2; half[j * NX + i] = cub([-1, 0, 1, 2].map(o => lo[j * 512 + clamp(k + o, 0, 511)]), t); }
  for (let j = 0; j < NZ; j++) { const k = j >> 1, t = (j & 1) / 2, r = [-1, 0, 1, 2].map(o => clamp(k + o, 0, 1023) * NX); for (let i = 0; i < NX; i++) h[j * NX + i] = t ? cub([half[r[0] + i], half[r[1] + i], half[r[2] + i], half[r[3] + i]], t) : half[r[1] + i]; }
  // 30 m of measurement cannot hold ledges, ribs or wind pillows: they are added where the ground is steep, and left off the line
  const out = h.slice(), line = new Float32Array(N);
  for (let j = 0; j < NZ; j++) { const z = j * 2, cx = lineX(z), W = lineW(z), slant = Math.hypot(1, (lineX(z + 20) - lineX(z - 20)) / 40);
    for (let i = 0; i < NX; i++) { const k = j * NX + i, x = (i - 512) * 2, on = line[k] = smooth(W + 16, W, Math.abs(x - cx) / slant);
      const gx = (h[j * NX + Math.min(NX - 1, i + 3)] - h[j * NX + Math.max(0, i - 3)]) / 12, gz_ = (h[Math.min(NZ - 1, j + 3) * NX + i] - h[Math.max(0, j - 3) * NX + i]) / 12, st = Math.hypot(gx, gz_), crag = smooth(.75, 1.35, st);
      const edge = smooth(0, 60, Math.min(x + 1024, 1022 - x, 4094 - z)); // the last metres meet the range around it
      let y = h[k] + (1 - on) * edge * (crag * (7 * (1 - Math.abs(noise(x / 34 + noise(x / 90, z / 90), z / 52))) - 4 + 2.2 * noise(x / 11, z / 14)) + .9 * noise(x / 26, z / 26)) + .22 * noise(x / 9 + 40, z / 9) * edge;
      out[k] = y;
      const slope = Math.atan(st) * 57.3, ledge = noise(y / 8 + 1.6 * noise(x / 55, z / 55), (x + z) / 170) + .5 * noise((x - z) / 9, y / 26); /* snow stays on the ledges and in the grooves of a face */
      const rock = smooth(42, 54, slope + 8 * noise(x / 31, z / 31) + 4 * noise(x / 7, z / 7)) * smooth(-.55, .05, ledge) * (1 - on);
      const ice = smooth(.25, .6, noise(x / 60 + 9, z / 90) + .5 * noise(x / 17, z / 25)) * smooth(30, 40, slope);
      mask[k * 4] = 88; /* wind-packed snow, never groomed */ mask[k * 4 + 1] = rock * 255 + .5 | 0; mask[k * 4 + 2] = ice * 255 * (1 - rock) + .5 | 0; } }
  // ---- camps: four on the way down and one at the foot, each on a small shelf cut beside the line
  const camps = [['Camp 4', 640], ['Camp 3', 1420], ['Camp 2', 2220], ['Camp 1', 3050], ['Base Camp', 3900]].map(([name, z], n) => ({ name, z, side: n % 2 ? -1 : 1, tents: [] }));
  const at = (x, z) => out[clamp(Math.round(z / 2), 0, NZ - 1) * NX + clamp(Math.round(x / 2) + 512, 0, NX - 1)];
  for (const [n, c] of camps.entries()) for (let i = 0; i < (n === 4 ? 9 : 5); i++) { const z = c.z + (i - 2) * 7.5 + 3 * hash(n, i + 20), x = lineX(z) + c.side * (lineW(z) * .8 + (i % 2) * 5 + 1.5 * hash(n, i)), y = at(x, z); c.tents.push({ x, z, y, t: (n + i) % 3, r: hash(n, i + 40) }); }
  for (const c of camps) for (const t of c.tents) for (let j = Math.max(0, (t.z - 8) / 2 | 0); j <= Math.min(NZ - 1, (t.z + 8) / 2); j++) for (let i = Math.max(0, (t.x - 8) / 2 + 512 | 0); i <= Math.min(NX - 1, (t.x + 8) / 2 + 512); i++) { const k = j * NX + i, f = smooth(6, 2.5, Math.hypot((i - 512) * 2 - t.x, j * 2 - t.z)); out[k] = lerp(out[k], t.y, f); mask[k * 4 + 1] *= 1 - f; }
  // ---- crevasses. Across the line each leaves a snow bridge on one side; off the line they run as they please
  const cracks = [], crack = (x, z, tx, tz, v0, v1, hw, seed) => cracks.push({ x, z, tx, tz, v0, v1, hw, seed });
  for (let n = 0, z = 400; z < 3700; n++, z += 210 + 90 * hash(n, 71)) { if (camps.some(c => Math.abs(z - c.z) < 75)) continue;
    const dx = (lineX(z + 12) - lineX(z - 12)) / 24, l = Math.hypot(dx, 1), W = lineW(z), s = hash(n, 72) < .5 ? 1 : -1, bridge = W * (.30 + .15 * hash(n, 73)), a = -s * (W + 9), b = s * (W - bridge);
    crack(lineX(z), z, dx / l, 1 / l, Math.min(a, b), Math.max(a, b), 1.7 + .7 * hash(n, 74), n); }
  for (let n = 0; n < 900 && cracks.length < 70; n++) { const x = hash(n, 81) * 1500 - 750, z = 250 + hash(n, 82) * 3500, len = 14 + 34 * hash(n, 83); if (Math.abs(x - lineX(z)) < lineW(z) + len + 14 || camps.some(c => Math.abs(z - c.z) < 60 && Math.abs(x - lineX(z)) < 90)) continue;
    const gx = (at(x + 8, z) - at(x - 8, z)) / 16, gz_ = (at(x, z + 8) - at(x, z - 8)) / 16, g = Math.hypot(gx, gz_); if (g > .75) continue; crack(x, z, gx / (g || 1), gz_ / (g || 1), -len, len, 1.8 + 1.8 * hash(n, 84), n + 100); }
  for (const c of cracks) { const R = Math.max(-c.v0, c.v1) + 8, steep = Math.abs(at(c.x + c.tx * 8, c.z + c.tz * 8) - at(c.x - c.tx * 8, c.z - c.tz * 8)) / 16, deep = 7 + steep * 2 * (c.hw + 1.4); /* on a steep face the far lip is already lower: dig below it */ for (let j = Math.max(0, (c.z - R) / 2 | 0); j <= Math.min(NZ - 1, (c.z + R) / 2); j++) for (let i = Math.max(0, (c.x - R) / 2 + 512 | 0); i <= Math.min(NX - 1, (c.x + R) / 2 + 512); i++) { const x = (i - 512) * 2, z = j * 2, k = j * NX + i, f = slot(c, x, z);
      if (c.seed < 100) { const u = (x - c.x) * c.tx + (z - c.z) * c.tz, v = (x - c.x) * c.tz - (z - c.z) * c.tx, across = smooth(c.v0 - 1, c.v0 + 4, v) * smooth(c.v1 + 1, c.v1 - 4, v), e = c.hw + 1; // on the line: a lip that throws, and a far side that sits lower
        out[k] += across * (.9 * smooth(-e - 9, -e - 1, u) * smooth(-e + 1, -e - 1, u) - .5 * smooth(c.hw - 1, e, u) * smooth(e + 18, e + 3, u)); }
      const lip = slot({ ...c, hw: c.hw + 2.2 }, x, z); if (lip <= 0) continue; out[k] -= deep * f; mask[k * 4 + 3] = Math.max(mask[k * 4 + 3], Math.max(f, .55 * lip) * 255); mask[k * 4 + 1] *= 1 - f; mask[k * 4 + 2] *= 1 - f; } }
  const rocks = []; for (let n = 0; n < 30000 && rocks.length < 700; n++) { const x = hash(n, 1) * 1980 - 990, z = 80 + hash(n, 2) * 3960, k = (z / 2 | 0) * NX + ((x / 2 | 0) + 512); if (line[k] > .01 || mask[k * 4 + 3] || camps.some(c => c.tents.some(t => Math.abs(t.x - x) < 8 && Math.abs(t.z - z) < 8)) || Math.abs(x - lineX(z)) < lineW(z) + 8 || mask[k * 4 + 1] / 255 < hash(n, 3) + .25) continue; rocks.push({ x, z, t: hash(n, 4) * 3.999 | 0, s: .5 + 2.4 * hash(n, 5) ** 4, r: hash(n, 6) }); }
  return { peak: P, camps, cracks, h: out, hf: far, mask, rocks, meta: { play: { nx: NX, nz: NZ }, far: { n: 768 }, routes: [route] } };
}

/** air density, kg/m³, in the standard atmosphere, scaled so that the home mountain keeps its .96 at 2800 m */
export const airAt = m => .96 * Math.pow((1 - 2.25577e-5 * m) / (1 - 2.25577e-5 * 2800), 4.256);
