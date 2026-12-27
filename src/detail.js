// The small shape of high ground, finer than the 2 m of the height field: broken rock, shattered ice, wind-carved snow, avalanche clods.
// One tile, 64 m square, that repeats. The graphics card lifts the mesh by it and the skis ride over it, so both read the same numbers.
export const TILE = 64, DN = 512, PN = 256;
const hash = (i, j, s) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 2147483647 - 58) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); h = Math.imul(h ^ h >>> 15, 1911520717); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const mod = (a, n) => (a % n + n) % n;
/** value noise that repeats after fx and fy cells */
function wave(u, v, fx, fy, s) { const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y); let p = x - i, q = y - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const i0 = mod(i, fx), i1 = mod(i + 1, fx), j0 = mod(j, fy), j1 = mod(j + 1, fy), a = hash(i0, j0, s), b = hash(i1, j0, s), c = hash(i0, j1, s), d = hash(i1, j1, s); return (a + (b - a) * p) * (1 - q) + (c + (d - c) * p) * q; }
/** broken plates: every cell is a slab with a height and a tilt of its own. Gives the height, and how near the crack between two slabs is */
const PL = [0, 0], table = (f, s) => { const T = new Float32Array(f * f * 5); for (let j = 0, k = 0; j < f; j++) for (let i = 0; i < f; i++) for (let q = 0; q < 5; q++) T[k++] = hash(i, j, s + q); return { f, T }; };
function plates(u, v, { f, T }, tilt) { const x = u * f, y = v * f, i = Math.floor(x), j = Math.floor(y); let d1 = 9, d2 = 9, h = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = (mod(j + b, f) * f + mod(i + a, f)) * 5, dx = i + a + .1 + .8 * T[k] - x, dy = j + b + .1 + .8 * T[k + 1] - y, e = Math.abs(dx * .92 + dy * .4), g = Math.abs(dy * .92 - dx * .4), d = (e > g ? e : g) + .25 * (Math.abs(dx) + Math.abs(dy)); if (d < d1) { d2 = d1; d1 = d; h = T[k + 2] - dx * tilt * (T[k + 3] - .5) * 2 - dy * tilt * (T[k + 4] - .5) * 2; } else if (d < d2) d2 = d; } PL[0] = h; PL[1] = d2 - d1; }
const st = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** four heights at each point, each about 0..1: rock, ice, snow, clods */
export function detail() {
  const D = new Float32Array(DN * DN * 4), P = [table(9, 1), table(27, 11), table(74, 21), table(13, 31), table(38, 41)], C = [[23, 71, .62], [58, 81, .30], [120, 91, .12]].map(([f, s, w]) => ({ ...table(f, s), w }));
  // sastrugi: tongues of hard snow, blunt where the wind comes from (u = 0) and running out thin behind
  const Z = new Float32Array(DN * DN), R = i => hash(i, 7, 301); for (let n = 0, q = 0; n < 620; n++) { const x0 = R(q++) * DN, y0 = R(q++) * DN, big = R(q++) ** 2, L = (1.3 + 6.5 * big) * 8, w = (.16 + .55 * big + .2 * R(q++)) * 8, h = .35 + .65 * R(q++) * (.5 + .5 * big), b1 = (R(q++) - .5) * .5 * w, ph = R(q++) * 6.3, wv = 3 + 4 * R(q++);
    for (let i = -2; i <= L; i++) { const t = i / L, hw = w * st(-.03, .10, t) * Math.pow(Math.max(0, 1 - t), .55) * (1 + .22 * Math.sin(t * wv * 5 + ph)), mid = y0 + b1 * Math.sin(t * wv + ph) + .5 * w * Math.sin(t * 2.2 + ph * 2), a = h * st(-.02, .05, t) * (1 - .75 * t); for (let j = Math.floor(mid - hw - 1); j <= mid + hw + 1; j++) { const e = Math.abs(j - mid) / Math.max(hw, .4), v = a * (1 - st(.55, 1.15, e)); if (v > 0) { const k = mod(j, DN) * DN + mod(Math.floor(x0) + i, DN); if (v > Z[k]) Z[k] = v; } } } }
  for (let j = 0, k = 0; j < DN; j++) for (let i = 0; i < DN; i++, k += 4) { const u = i / DN, v = j / DN;
    let r = 0; plates(u, v, P[0], .9); r += .52 * PL[0] - .16 * st(.10, .0, PL[1]); plates(u, v, P[1], .8); r += .30 * PL[0] - .08 * st(.14, .0, PL[1]); plates(u, v, P[2], .6); r += .14 * PL[0]; D[k] = r + .10;
    let g = 0; plates(u, v, P[3], .35); g += .55 * PL[0] - .32 * st(.16, .0, PL[1]); plates(u, v, P[4], .5); g += .25 * PL[0] - .12 * st(.18, .02, PL[1]); D[k + 1] = g + .28;
    const dr = wave(u, v, 5, 9, 63) * .65 + wave(u, v, 13, 21, 65) * .35; D[k + 2] = .34 * dr + .62 * Z[j * DN + i] * (.45 + .55 * st(.3, .6, dr)) + .06 * wave(u, v, 90, 200, 64) + .05 * wave(u, v, 40, 70, 66);
    let c = 0; for (const { f, T, w } of C) { const x = u * f, y = v * f, a0 = Math.floor(x), b0 = Math.floor(y); let m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q0 = (mod(b0 + b, f) * f + mod(a0 + a, f)) * 5, R = .30 + .45 * T[q0 + 2], dx = a0 + a + T[q0] - x, dy = b0 + b + T[q0 + 1] - y, q = (dx * dx + dy * dy) / (R * R); if (q < 1) m = Math.max(m, Math.sqrt(1 - q) * R * 1.4); } c += w * m; } D[k + 3] = c; }
  // what a ski feels: half as fine, and what is shorter than the ski is smoothed away
  const Q = new Float32Array(PN * PN * 4), T = new Float32Array(PN * PN * 4); for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) for (let c = 0; c < 4; c++) { let s = 0; for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) s += D[((j * 2 + b) * DN + i * 2 + a) * 4 + c]; T[(j * PN + i) * 4 + c] = s / 4; }
  const K = [.4, .3]; for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) for (let c = 0; c < 4; c++) { const at = (a, b) => T[(mod(j + b, PN) * PN + mod(i + a, PN)) * 4 + c]; let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += at(a, b) * K[Math.abs(a)] * K[Math.abs(b)]; Q[(j * PN + i) * 4 + c] = s; }
  return { D, Q };
}
/** how strongly each of the four shows, from the ground's masks. r: how broken the place is, g: rock, b: ice. In metres; the shader has the same lines */
export const AMP = `vec4 amp(vec4 m) { float s = 1. - m.g; return vec4(m.g * (.35 + 1.0 * m.r), m.b * s * (.20 + .55 * m.r), s * (1. - .7 * m.b) * (.17 + .32 * m.r), s * .75 * smoothstep(.62, .95, m.r)); }`;
export const amp = (r, g, b, o) => { const s = 1 - g; o[0] = g * (.35 + r); o[1] = b * s * (.20 + .55 * r); o[2] = s * (1 - .7 * b) * (.17 + .32 * r); o[3] = s * .75 * st(.62, .95, r); };
