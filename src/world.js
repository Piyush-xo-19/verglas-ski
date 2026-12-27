// The mountain: height field (shared by physics and GPU), CDLOD terrain, far range, baked sun shadows, snow deformation.
import * as THREE from 'three';
import { snowTiles } from './snow.js';
import { U, PLAY, Pass, matte, NOISE, AIR, clamp, lerp, smooth } from './shared.js';
import { PEAK, peakWorld, slot } from './peaks.js';

export const gz = async (url, load) => { const b = await load(url); return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); };
function unpack(u8, nx, nz, q, base) {
  const n = nx * nz, a = new Float32Array(n), p = new Int32Array(nx); let acc = 0;
  for (let j = 0, k = 0; j < nz; j++) { acc = 0; for (let i = 0; i < nx; i++, k++) { const z = u8[k] | u8[k + n] << 8; acc += (z >>> 1) ^ -(z & 1); if (k === 0) acc = base; p[i] = j ? p[i] + acc : acc; a[k] = p[i] * q; } }
  return a;
}
/** one channel of a picture at a point between its texels, blended the way the graphics card does it; the picture repeats */
const tap = (a, w, h, u, v, c) => { const i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, t = (x, y) => a[((y % h + h) % h * w + (x % w + w) % w) * 4 + c] / 255; return lerp(lerp(t(i, j), t(i + 1, j), p), lerp(t(i, j + 1), t(i + 1, j + 1), p), q); };
const up = new THREE.Vector3();
const f32 = (d, w, h) => { const t = new THREE.DataTexture(d, w, h, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };

const FN = 768, FM = 2048;   // far range: grid of heights, texels of baked relief
export const HGLSL = /* glsl */`
uniform highp sampler2D uH;
vec4 bsw(float t) { float s = 1. - t; return vec4(s * s * s, 4. - 6. * t * t + 3. * t * t * t, 4. - 6. * s * s + 3. * s * s * s, t * t * t) / 6.; }
float hAt(vec2 p) {
  vec2 g = (p - vec2(${PLAY.x0}., ${PLAY.z0}.)) * .5, i = floor(g), f = g - i; vec4 wx = bsw(f.x), wy = bsw(f.y); float r = 0.;
  for (int b = 0; b < 4; b++) { float s = 0.; for (int a = 0; a < 4; a++) s += wx[a] * texelFetch(uH, clamp(ivec2(i) + ivec2(a - 1, b - 1), ivec2(0), ivec2(1023, 2047)), 0).r; r += wy[b] * s; }
  return r;
}`;
const TRAIL = /* glsl */`
uniform sampler2D uTrailN, uTrailF; uniform vec4 uTrailC;
vec4 trail(vec2 p, out vec2 g) {
  vec2 d = abs(p - uTrailC.xy); float e = max(d.x, d.y), wn = 1. - smoothstep(uTrailC.z * .40, uTrailC.z * .48, e), wf = (1. - smoothstep(uTrailC.w * .40, uTrailC.w * .48, e)) * (1. - wn); vec4 r = vec4(0); g = vec2(0);
  if (wn > 0.) { vec2 u = p / uTrailC.z; float q = 1. / 2048.; vec4 c = texture2D(uTrailN, u); r += c * wn; vec4 a = texture2D(uTrailN, u + vec2(q, 0)), b = texture2D(uTrailN, u + vec2(0, q)), a2 = texture2D(uTrailN, u - vec2(q, 0)), b2 = texture2D(uTrailN, u - vec2(0, q));
    g += vec2((a.r - a.g) - (a2.r - a2.g), (b.r - b.g) - (b2.r - b2.g)) * wn / (2. * uTrailC.z * q); }
  if (wf > 0.) { vec2 u = p / uTrailC.w; float q = 1. / 1024.; vec4 c = texture2D(uTrailF, u); r += c * wf; g += vec2(texture2D(uTrailF, u + vec2(q, 0)).r - texture2D(uTrailF, u - vec2(q, 0)).r, texture2D(uTrailF, u + vec2(0, q)).r - texture2D(uTrailF, u - vec2(0, q)).r) * wf / (2. * uTrailC.w * q); }
  return r;
}
/** the walls and clods of a track throw shadows into it: a few steps towards the sun over the relief of the track. rel: how fast a sun ray climbs above this slope */
float trailSun(vec2 p, vec2 L, float rel) {
  vec2 a = texture2D(uTrailN, p / uTrailC.z).rg; float h = a.g - a.r, v = 1.;
  for (int i = 0; i < 4; i++) { float t = i == 0 ? .05 : i == 1 ? .12 : i == 2 ? .24 : .42; vec2 c = texture2D(uTrailN, (p + L * t) / uTrailC.z).rg; v = min(v, smoothstep(-.030, .012, h + t * rel - (c.g - c.r))); }
  return v;
}`;
export const ROCK = /* glsl */`
uniform sampler2D uNoise;
vec4 tri(vec3 p, vec3 n, float s) { vec3 w = pow(abs(n), vec3(4.)); w /= w.x + w.y + w.z; return texture2D(uNoise, p.zy * s) * w.x + texture2D(uNoise, p.xz * s) * w.y + texture2D(uNoise, p.xy * s) * w.z; }
vec3 rockCol(vec3 p, vec3 n, out float h) {
  vec4 a = tri(p, n, .021), b = tri(p, n, .11), c = tri(p, n, .53), d = tri(p, n, 2.3); float strat = .5 + .5 * sin(p.y * .9 + a.b * 9. + p.x * .06); h = a.b * .8 + b.b * .7 + c.b * .35 + d.b * .16;
  vec3 k = mix(vec3(.105, .098, .094), vec3(.235, .212, .188), smoothstep(.3, .75, a.b * .5 + b.b * .5)); k = mix(k, vec3(.17, .125, .090), .45 * strat * smoothstep(.45, .7, b.a)); 
  k *= .45 + .95 * smoothstep(.22, .72, c.b * .6 + d.b * .4); k = mix(k, vec3(.12, .135, .075), .35 * smoothstep(.62, .8, b.a * .6 + c.a * .4)); return k;
}`;

/** a mountain face seen from far away. p: position, f: baked relief (normal x and z, sun, height of the rib or gully), o: detailed normal */
const WALL = /* glsl */`
uniform sampler2D uFarN; uniform float uAlt; vec4 relief(vec2 p) { vec4 f = texture2D(uFarN, ((p - vec2(0., 2048.)) / 64. + ${FN / 2}.5) / ${FN}.); return vec4(f.xy * 2. - 1., f.z, f.w * 2. - 1.); }
vec3 wall(vec3 p, vec4 f, out vec3 o) {
  vec3 n = normalize(vec3(f.x, sqrt(max(.02, 1. - dot(f.xy, f.xy))), f.y)); vec4 a = texture2D(uNoise, p.xz * .0011), b = texture2D(uNoise, mat2(.84, .54, -.54, .84) * p.xz * .0052), c = texture2D(uNoise, mat2(.48, .88, -.88, .48) * p.xz * .021); vec2 tw = pow(abs(n.xz) + .02, vec2(3.)); tw /= tw.x + tw.y;
  vec2 u = vec2(p.z, p.x) + (b.rg - .5) * 40.; vec4 r = texture2D(uNoise, vec2(u.x * .0113, p.y * .0041) + a.ba) * tw.x + texture2D(uNoise, vec2(u.y * .0113, p.y * .0041) + a.ba) * tw.y;
  float dq = length(vRel), near = 1. - smoothstep(1500., 6000., dq), st = 1. - n.y;
  // rock shows where a flank is too steep to hold snow, broken up along the fall line; gullies stay filled
  float k = st - .385 + f.w * .17 + (r.b - .5) * .26 + (b.b - .5) * .34 + (c.b - .5) * .24 * near + (a.b - .5) * .46 + (a.a - .5) * .20, rk = smoothstep(-.005, .035 + .05 * (1. - near), k);
  vec2 s = (b.rg - .5) * .34 + (c.rg - .5) * .34 * near; vec3 q = vec3(tw.y * (r.r - .5), (r.g - .5) * .8, tw.x * (r.r - .5)); o = normalize(n - vec3(s.x, 0., s.y) * (.25 + .8 * st) - q * rk * .9);
  vec3 d = mix(vec3(.070, .072, .080), vec3(.215, .202, .192), smoothstep(.26, .76, r.a * .6 + c.a * .4)); d = mix(d, vec3(.17, .125, .095), .45 * smoothstep(.52, .70, a.a * .5 + r.b * .5));
  float tr = smoothstep(2150., 1750., p.y + uAlt + (a.b - .5) * 700. + (b.b - .5) * 300.) * smoothstep(.46, .62, c.a * .30 + b.a * .40 + a.a * .30) * smoothstep(.62, .8, n.y); if (tr > .01) tr *= mix(.55, smoothstep(.44, .56, texture2D(uNoise, p.xz * .13).b), near);
  return mix(mix(vec3(.90, .925, .955), d, rk), vec3(.055, .075, .065), tr * .85);
}`;

export class World {
  constructor(renderer, scene, load) { this.r = renderer; this.scene = scene; this.load = load; }
  async init(onp) {
    const L = this.load; U.uAlt.value = 0; let meta;
    if (PEAK) { const w = await peakWorld(PEAK, L, gz, unpack); this.peak = w.peak; meta = this.meta = w.meta; this.routes = meta.routes; U.uAlt.value = w.peak.off; onp?.(.5); this.nx = meta.play.nx; this.nz = meta.play.nz; this.h = w.h; this.nf = meta.far.n; this.hf = w.hf; this.mask = w.mask; this.trees = []; this.rocks = w.rocks; this.camps = w.camps; this.cracks = w.cracks; this.marks = w.marks; this.blocks = w.blocks; this.sections = w.sections; }
    else {
    meta = this.meta = JSON.parse(new TextDecoder().decode(await L('assets/world.json'))); this.routes = meta.routes;
    const [p, f, m, o] = await Promise.all(['play', 'far', 'mask', 'objects'].map(n => gz(`assets/${n}.bin`, L))); onp?.(.5);
    this.nx = meta.play.nx; this.nz = meta.play.nz; this.h = unpack(p, this.nx, this.nz, meta.play.q, meta.play.base); this.nf = meta.far.n; this.hf = unpack(f, this.nf, this.nf, meta.far.q, meta.far.base);
    const N = this.nx * this.nz; this.mask = new Uint8Array(N * 4); for (let k = 0; k < 4; k++) for (let i = 0, s = k * N; i < N; i++) this.mask[i * 4 + k] = m[s + i];
    const obj = (off, n) => { const u16 = new Uint16Array(o.buffer.slice(off, off + n * 4)), l = []; for (let i = 0; i < n; i++) l.push({ x: u16[i] / 32 - 1024, z: u16[n + i] / 16, t: o[off + n * 4 + i], s: o[off + n * 5 + i] / 64, r: o[off + n * 6 + i] / 255 }); return l; };
    const keep = this.keep || (() => true); this.trees = obj(0, meta.trees).filter(keep); this.rocks = obj(meta.trees * 7, meta.rocks).filter(keep);
    this.sculpt?.();   // the village is dug into the slope before anything reads the ground
    }
    U.uH.value = f32(this.h, this.nx, this.nz); const mt = new THREE.DataTexture(this.mask, this.nx, this.nz, THREE.RGBAFormat); mt.magFilter = mt.minFilter = THREE.LinearFilter; mt.needsUpdate = true; U.uMask.value = mt; U.uFar.value = f32(this.hf, this.nf, this.nf);
    this.noiseTex(); snowTiles(this.r); onp?.(.6); this.bakes(); this.terrain(); this.farRange(); this.trails(); onp?.(.8);
  }
  // ---- CPU queries, identical B-spline to the GPU
  height(x, z, g) {
    let u = (x - PLAY.x0) * .5, v = (z - PLAY.z0) * .5; u = clamp(u, 1, this.nx - 3); v = clamp(v, 1, this.nz - 3); const i = u | 0, j = v | 0, t = u - i, s = v - j, h = this.h, n = this.nx;
    const a = 1 - t, b = 1 - s, w0 = a * a * a / 6, w1 = (4 - 6 * t * t + 3 * t * t * t) / 6, w2 = (4 - 6 * a * a + 3 * a * a * a) / 6, w3 = t * t * t / 6;
    let k = (j - 1) * n + i - 1; const q0 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3], d = (k) => (-a * a * h[k] + (3 * t * t - 4 * t) * h[k + 1] + (1 + 2 * t - 3 * t * t) * h[k + 2] + t * t * h[k + 3]) * .5; let d0, d1, d2, d3; if (g) d0 = d(k);
    k += n; const q1 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3]; if (g) d1 = d(k); k += n; const q2 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3]; if (g) d2 = d(k); k += n; const q3 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3]; if (g) d3 = d(k);
    const y0 = b * b * b / 6, y1 = (4 - 6 * s * s + 3 * s * s * s) / 6, y2 = (4 - 6 * b * b + 3 * b * b * b) / 6, y3 = s * s * s / 6;
    if (g) { g.x = (y0 * d0 + y1 * d1 + y2 * d2 + y3 * d3) * .5; g.z = (-b * b * q0 + (3 * s * s - 4 * s) * q1 + (1 + 2 * s - 3 * s * s) * q2 + s * s * q3) * .25; }
    const y = y0 * q0 + y1 * q1 + y2 * q2 + y3 * q3; return this.solid ? this.solid.over(x, z, y, g) : y;
  }
  normal(x, z, out) { const g = this._g ||= { x: 0, z: 0 }; this.height(x, z, g); return out.set(-g.x, 1, -g.z).normalize(); }
  masks(x, z, out) { const u = clamp((x - PLAY.x0) * .5 - .5, 0, this.nx - 1.001), v = clamp(z * .5 - .5, 0, this.nz - 1.001), c = k => tap(this.mask, this.nx, this.nz, u, v, k); out.groom = c(0); out.rock = c(1); out.ice = c(2); out.trees = c(3); if (this.peak) out.groom = 88 / 255; return out; }   // blended as the snow is drawn, so grip does not jump at an edge
  /** the crevasse a place is well inside of, if any (real mountains only) */
  crack(x, z, min = .7) { if (this.cracks) for (const c of this.cracks) if (Math.abs(c.z - z) < 70 && slot(c, x, z) > min) return c; return null; }
  /** how much bare rock shows at a place, 0..1: the sum the snow shader does, without the finest grain. Only rock that can be seen may take a skier's balance */
  bare(x, z) {
    const g = tap(this.mask, this.nx, this.nz, (x - PLAY.x0) * .5 - .5, z * .5 - .5, 1); if (g < .3) return 0;
    const N = (u, v) => tap(this.grain, 512, 512, u * 512 - .5, v * 512 - .5, 2), a = N((x * .94 + z * .34) * .0036 + .17, (z * .94 - x * .34) * .0105 + .17) * .6 + N(x * .0093, z * .0093) * .4;
    const m = g * lerp(1, .30 + smooth(.42, .60, a), smooth(380, 480, Math.abs(x + 30)));
    return smooth(.47, .54, m - .038 + (N(x * .173 + .3, z * .173 + .3) - .5) * .3 * m - .6 * smooth(.80, .93, this.normal(x, z, up).y));
  }
  routeX(r, z) { const t = clamp((z - r.z0) / r.dz, 0, r.x.length - 1.001), i = t | 0; return r.x[i] + (r.x[i + 1] - r.x[i]) * (t - i); }
  routeW(r, z) { const t = clamp((z - r.z0) / r.dz, 0, r.x.length - 1.001) | 0; return r.w[t]; }

  noiseTex() { // tileable: rg = slope, b = height, a = second height. Dice of its own: bare rock shows where this pattern says, so it must be the same on every visit and for every friend on the mountain
    let q = 12; const dice = () => { q = q + 0x6D2B79F5 | 0; let t = Math.imul(q ^ q >>> 15, 1 | q); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const n = 512, H = [0, 1].map(s => { const a = new Float32Array(n * n); let amp = 1; for (let f = 8, o = 0; f <= 256; f *= 2, o++, amp *= .56) { const g = new Float32Array(f * f).map(dice); for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++) { const u = x * f / n, v = y * f / n, i = u | 0, j = v | 0; let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const i1 = (i + 1) % f, j1 = (j + 1) % f; a[k] += amp * ((g[j * f + i] * (1 - p) + g[j * f + i1] * p) * (1 - q) + (g[j1 * f + i] * (1 - p) + g[j1 * f + i1] * p) * q - .5); } } return a; });
    const d = new Uint8Array(n * n * 4), a = H[0], b = H[1]; for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++) { const gx = a[y * n + (x + 1) % n] - a[y * n + (x + n - 1) % n], gy = a[((y + 1) % n) * n + x] - a[((y + n - 1) % n) * n + x]; d[k * 4] = clamp(127.5 + gx * 420, 0, 255); d[k * 4 + 1] = clamp(127.5 + gy * 420, 0, 255); d[k * 4 + 2] = clamp(127.5 + a[k] * 150, 0, 255); d[k * 4 + 3] = clamp(127.5 + b[k] * 150, 0, 255); }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true; U.uNoise.value = t; this.grain = d;
  }
  /** how many samples the graphics card may take along a surface seen at a flat angle: the ground fills the screen, so this is a large part of the cost of a frame */
  aniso(k) { const r = this.r, gl = r.getContext(), e = gl.getExtension('EXT_texture_filter_anisotropic'); if (!e || this.an === k) return; this.an = k; U.uNoise.value.anisotropy = k; this.shadeRT.texture.anisotropy = this.farRT.texture.anisotropy = k; for (const t of [U.uNoise.value, this.shadeRT.texture, this.farRT.texture]) { const q = r.properties.get(t).__webglTexture; if (!q) continue; r.state.bindTexture(gl.TEXTURE_2D, q); gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, k); } }
  bakes() {
    const o = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };
    this.shadeRT = new THREE.WebGLRenderTarget(1024, 2048, o); this.shadeRT.texture.anisotropy = 2; this.farRT = new THREE.WebGLRenderTarget(FM, FM, { ...o, type: THREE.UnsignedByteType }); this.farRT.texture.anisotropy = 2; this.farS = new THREE.WebGLRenderTarget(FN, FN, { type: THREE.UnsignedByteType, depthBuffer: false }); this.reliefRT = new THREE.WebGLRenderTarget(FM, FM, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.ClampToEdgeWrapping });
    this.treeRT = new THREE.WebGLRenderTarget(1024, 2048, { depthBuffer: false, minFilter: THREE.LinearFilter });
    U.uShade.value = this.shadeRT.texture; U.uFarN.value = this.farRT.texture; U.uTreeShade.value = this.treeRT.texture;
    const common = `uniform highp sampler2D uH, uFar; uniform vec3 uSunDir;
      float bil(highp sampler2D t, vec2 g, ivec2 m) { vec2 i = floor(g), f = g - i; ivec2 k = ivec2(i); 
        return mix(mix(texelFetch(t, clamp(k, ivec2(0), m), 0).r, texelFetch(t, clamp(k + ivec2(1, 0), ivec2(0), m), 0).r, f.x), mix(texelFetch(t, clamp(k + ivec2(0, 1), ivec2(0), m), 0).r, texelFetch(t, clamp(k + ivec2(1, 1), ivec2(0), m), 0).r, f.x), f.y); }
      float farH(vec2 p) { return bil(uFar, (p - vec2(0., 2048.)) / 64. + ${this.nf / 2}., ivec2(${this.nf - 1})); }
      bool inside(vec2 p) { return p.x > -1020. && p.x < 1018. && p.y > 2. && p.y < 4090.; }
      float H(vec2 p) { return inside(p) ? bil(uH, (p + vec2(1024., 0.)) * .5, ivec2(1023, 2047)) : farH(p); }
      float sun(vec3 p, float t, float gr) { float v = 1.; vec3 d = uSunDir; for (int i = 0; i < 90; i++) { vec3 q = p + d * t; if (q.y > 5400.) break; v = min(v, .5 + (q.y - H(q.xz)) / t * 75.); if (v <= 0.) break; t *= gr; } v = clamp(v, 0., 1.); return v * v * (3. - 2. * v); }`;
    const us = { uH: U.uH, uFar: U.uFar, uSunDir: U.uSunDir };
    this.pShade = new Pass(common + `void main(){ vec2 g = gl_FragCoord.xy - .5; ivec2 k = ivec2(g), m = ivec2(1023, 2047);
      #define F(a,b) texelFetch(uH, clamp(k + ivec2(a, b), ivec2(0), m), 0).r
      float h = F(0,0); vec2 s = vec2((F(1,-1) + 4. * F(1,0) + F(1,1)) - (F(-1,-1) + 4. * F(-1,0) + F(-1,1)), (F(-1,1) + 4. * F(0,1) + F(1,1)) - (F(-1,-1) + 4. * F(0,-1) + F(1,-1))) / 24.; vec3 n = normalize(vec3(-s.x, 1., -s.y));
      vec2 p = g * 2. - vec2(1024., 0.); float v = sun(vec3(p.x, h + .35, p.y), 2.4, 1.082); float ao = 0.;
      for (int i = 0; i < 10; i++) { float a = float(i) * .6283; vec2 d = vec2(cos(a), sin(a)); float mx = 0., t = 2.5; for (int j = 0; j < 7; j++) { vec2 q = p + d * t; mx = max(mx, (H(q) - h) / t); t *= 1.75; } ao += 1. - mx / sqrt(1. + mx * mx); }
      gl_FragColor = vec4(n.x, n.z, v, ao / 10.); }`, us);
    // the far range is only a grid of 64 m: ribs and gullies are carved into it here, once, running down whatever slope is there (stripes laid across the slope, blended between cells, each octave steered by the last)
    this.pRelief = new Pass(common + `
      vec2 h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
      vec3 ero(vec2 p, vec2 d) { vec2 i = floor(p), f = p - i; vec3 a = vec3(0.); float W = 0.; for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) { vec2 o = vec2(x, y), q = f + o - h2(i - o) * .5; float w = exp(-dot(q, q) * 2.), m = dot(q, d) * 6.2832; W += w; a += vec3(cos(m), -sin(m) * 6.2832 * d) * w; } return a / W; }
      float q2(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h2(i).x, h2(i + vec2(1., 0.)).x, f.x), mix(h2(i + vec2(0., 1.)).x, h2(i + 1.).x, f.x), f.y); }
      vec3 base(vec2 g) { vec2 i = floor(g), f = g - i, s = 1. - f; ivec2 m = ivec2(${FN - 1}); vec4 wx = vec4(s.x * s.x * s.x, 4. - 6. * f.x * f.x + 3. * f.x * f.x * f.x, 4. - 6. * s.x * s.x + 3. * s.x * s.x * s.x, f.x * f.x * f.x) / 6., wy = vec4(s.y * s.y * s.y, 4. - 6. * f.y * f.y + 3. * f.y * f.y * f.y, 4. - 6. * s.y * s.y + 3. * s.y * s.y * s.y, f.y * f.y * f.y) / 6., dx = vec4(-s.x * s.x, 3. * f.x * f.x - 4. * f.x, 1. + 2. * f.x - 3. * f.x * f.x, f.x * f.x) * .5, dy = vec4(-s.y * s.y, 3. * f.y * f.y - 4. * f.y, 1. + 2. * f.y - 3. * f.y * f.y, f.y * f.y) * .5; vec3 r = vec3(0.);
        for (int b = 0; b < 4; b++) for (int a = 0; a < 4; a++) { float h = texelFetch(uFar, clamp(ivec2(i) + ivec2(a - 1, b - 1), ivec2(0), m), 0).r; r += h * vec3(wx[a] * wy[b], dx[a] * wy[b], wx[a] * dy[b]); } return vec3(r.x, r.yz / 64.); }
      void main(){ vec2 g = vUv * ${FN}. - .5, p = (g - ${FN / 2}.) * 64.; vec3 b = base(g); float sl = length(b.yz), st = smoothstep(.14, .90, sl); vec2 d = vec2(-b.z, b.y) / max(sl, 1e-3) * clamp(sl * 1.15, 0., 1.15); vec3 e = vec3(0.); float am = 1., fr = 1. / 430.; vec2 wp = p + 520. * (vec2(q2(p / 1100.), q2(p / 1100. + 31.)) - .5) + 170. * (vec2(q2(p / 330. + 7.), q2(p / 330. + 57.)) - .5);
        for (int i = 0; i < 4; i++) { vec3 q = ero(wp * fr + float(i) * 17.3, d + vec2(-e.z, e.y) * 150. * .55); e += q * am * vec3(1., fr, fr); am *= .50; fr *= 1.93; }
        float A = 60. * st * mix(.18, 1.35, smoothstep(.28, .72, q2(p / 1500. + 11.) * .6 + q2(p / 460. + 3.) * .4)); gl_FragColor = vec4(e.x * A, b.yz + e.yz * A, b.x); }`, us);
    this.pFarS = new Pass(common + `void main(){ vec2 g = gl_FragCoord.xy - .5; float h = texelFetch(uFar, ivec2(g), 0).r; vec2 p = (g - ${FN / 2}.) * 64. + vec2(0., 2048.); float v = 1., t = 90.;
      for (int i = 0; i < 70; i++) { vec3 q = vec3(p.x, h + 14., p.y) + uSunDir * t; if (q.y > 5400.) break; v = min(v, .5 + (q.y - farH(q.xz)) / t * 26.); t *= 1.075; } gl_FragColor = vec4(clamp(v, 0., 1.)); }`, us);
    this.pFar = new Pass(`uniform sampler2D rl, sh; uniform vec3 uSunDir; void main(){ vec4 r = texture2D(rl, vUv); vec3 n = normalize(vec3(-r.y, 1., -r.z)); float l = max(length(uSunDir.xz), .05), v = texture2D(sh, vUv).r; vec2 L = uSunDir.xz / l; float w = 1., t = 26., cl = dot(texture2D(rl, vUv + L * 300. / ${FN * 64}.).yz + texture2D(rl, vUv).yz, L) * .35, rel = uSunDir.y / l - cl;
      for (int i = 0; i < 9; i++) { float q = texture2D(rl, vUv + L * t / ${FN * 64}.).x; w = min(w, .5 + (r.x + 3. + t * rel - q) / (6. + t * .10)); t *= 1.42; } v = v * v * (3. - 2. * v) * clamp(w, 0., 1.); gl_FragColor = vec4(n.x * .5 + .5, n.z * .5 + .5, v, clamp(r.x / 110. + .5, 0., 1.)); }`, { rl: { value: this.reliefRT.texture }, sh: { value: this.farS.texture }, uSunDir: U.uSunDir });
    // soft tree shadows for the distance, drawn as sheared cones
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]), 3)); const a = new Float32Array(this.trees.length * 3), HT = [17, 12.5, 8, 4.2]; this.trees.forEach((t, i) => a.set([t.x, t.z, HT[t.t] * t.s], i * 3)); g.setAttribute('aT', new THREE.InstancedBufferAttribute(a, 3)); g.instanceCount = this.trees.length;
    this.treeSh = new THREE.Scene(); const tm = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: us, depthTest: false, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aT; uniform vec3 uSunDir; varying vec2 q; void main(){ vec2 d = -normalize(uSunDir.xz), s = vec2(-d.y, d.x); float L = min(aT.z / tan(asin(uSunDir.y) + .28), 60.); q = vec2(position.x, position.y); vec2 p = aT.xy + s * position.x * (aT.z * .21 + .8) + d * (position.y * L - .5); gl_Position = vec4((p.x + 1024.) / 1024. - 1., p.y / 2048. - 1., 0., 1.); }`,
      fragmentShader: `varying vec2 q; void main(){ float k = mix(1., .30, smoothstep(0., .18, 1. - q.y - abs(q.x))); gl_FragColor = vec4(k, k, k, 1.); }` })); tm.frustumCulled = false; this.treeSh.add(tm); this.oc = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
  }
  relight() { const r = this.r; this.pShade.render(r, this.shadeRT); if (!this.carved) { this.carved = 1; this.pRelief.render(r, this.reliefRT); } this.pFarS.render(r, this.farS); this.pFar.render(r, this.farRT); r.setRenderTarget(this.treeRT); const c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(); r.setClearColor(0xffffff, 1); r.clear(); r.render(this.treeSh, this.oc); r.setClearColor(c, a); r.setRenderTarget(null); }

  terrain() {
    const S = this.seg = 32, g = new THREE.InstancedBufferGeometry(), p = new Float32Array((S + 1) ** 2 * 3), ix = []; for (let j = 0, k = 0; j <= S; j++) for (let i = 0; i <= S; i++) { p[k++] = i; p[k++] = 0; p[k++] = j; }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; (i + j) & 1 ? ix.push(a, c, b, b, c, d) : ix.push(a, c, d, a, d, b); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(ix); this.tileA = new THREE.InstancedBufferAttribute(new Float32Array(900 * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', this.tileA); g.instanceCount = 0;
    const T = { key: 'terrain', sun: 'sh_.z * ts_; { float fs = smoothstep(uShadowR * .8, uShadowR * .98, distance(wPos.xz, uFocus.xz)); if (fs > 0.) sunK *= mix(1., texture2D(uTreeShade, playUV(wPos.xz)).r, fs); }', uniforms: { uCamH: this.uCamH = { value: 2 }, uCamP: this.uCamP = { value: new THREE.Vector2() } },
      vertPars: `attribute vec4 aTile; uniform vec2 uCamP; uniform float uCamH; uniform highp sampler2D uFar; varying vec3 vW; ${HGLSL} uniform sampler2D uTrailN; uniform vec4 uTrailC;`,
      vertBegin: `vec2 gp = position.xz; float cs = aTile.z; vec2 wp = aTile.xy + gp * cs; float dd = length(vec3(wp - uCamP, uCamH)); float mk = clamp((dd / aTile.w - .72) / .24, 0., 1.);
        gp -= fract(gp * .5) * 2. * mk; wp = aTile.xy + gp * cs; float hy = hAt(wp);
        if (cs < .3) { vec2 td = abs(wp - uTrailC.xy); float w = 1. - smoothstep(uTrailC.z * .3, uTrailC.z * .4, max(td.x, td.y)); if (w > 0.) { vec4 t = vec4(0.); for (int k = 0; k < 9; k++) { vec2 e = vec2(k % 3 - 1, k / 3 - 1); t += textureLod(uTrailN, (wp + e * .085) / uTrailC.z, 0.) * (e.x == 0. ? .5 : .25) * (e.y == 0. ? .5 : .25); } hy += (t.g * .8 - t.r) * smoothstep(.06, .13, max(t.r, t.g * 2.)) * w * (1. - mk * .5); } }
        { float bx = max(smoothstep(925., 975., abs(wp.x)), max(smoothstep(4060., 4088., wp.y), smoothstep(34., 6., wp.y))); if (bx > 0.) { vec2 g = (wp - vec2(0., 2048.)) / 64. + ${FN / 2}., f = fract(g); ivec2 k = ivec2(floor(g)); float a = texelFetch(uFar, k, 0).r, b = texelFetch(uFar, k + ivec2(1, 0), 0).r, c = texelFetch(uFar, k + ivec2(0, 1), 0).r, e = texelFetch(uFar, k + ivec2(1), 0).r; hy = mix(hy, max(hy, max(a + (b - a) * f.x + (e - b) * f.y, a + (c - a) * f.y + (e - c) * f.x) + .6), bx); hy = mix(hy, max(hy, max(b + (a - b) * (1. - f.x) + (c - a) * f.y, e + (c - e) * (1. - f.x) + (b - e) * (1. - f.y)) + .6), bx); } } // the last strip lies on top of the coarse far range, so no gap shows between the two
        vec3 transformed = vec3(wp.x, hy, wp.y); vW = transformed;`,
      fragPars: `varying vec3 vW; uniform sampler2D uMask; uniform float uTime, uSnowfall, uPix; uniform sampler2D uSnowA, uSnowB; ${ROCK} ${WALL} ${TRAIL} ${NOISE} vec4 sh_; vec4 mk_; vec4 tr_; vec2 tg_; float rk_, ts_, cv_; vec3 nW_; float glint_;`,
      fragColor: `{
        vec2 uv = playUV(vec2(vW.x, max(vW.z, 7.))), p = vW.xz; float d = length(vRel); sh_ = texture2D(uShade, uv); mk_ = texture2D(uMask, uv); tr_ = trail(p, tg_); ts_ = 1.; { vec2 e = abs(p - uTrailC.xy); float w = 1. - smoothstep(uTrailC.z * .32, uTrailC.z * .42, max(e.x, e.y)); if (w > 0.) { float l = max(length(uSunDir.xz), .05); vec2 L = uSunDir.xz / l; ts_ = mix(1., trailSun(p, L, uSunDir.y / l + dot(sh_.xy, L) / sqrt(max(.05, 1. - dot(sh_.xy, sh_.xy)))), w); } }
        nW_ = normalize(vec3(sh_.x, sqrt(max(.02, 1. - dot(sh_.xy, sh_.xy))), sh_.y)); float gr = uAlt != 0. ? 0. : smoothstep(.35, .75, mk_.r), near = 1. - smoothstep(6., 45., d), mid = 1. - smoothstep(60., 420., d);
        vec4 n1 = vec4(.5); if (d < 46.) n1 = texture2D(uNoise, p * vec2(.90, .55)); vec4 n2 = texture2D(uNoise, p * .173 + .3), n3 = texture2D(uNoise, p * mat2(.8, .6, -.6, .8) * vec2(.052, .021)), n4 = texture2D(uNoise, p * .0093);
        // the relief of the snow itself. Each tile is laid twice, turned and at another size, and a slow pattern chooses between the two, so no repetition shows
        const mat2 Ma = mat2(.62, .7846, -.7846, .62), Mb = mat2(.966, .2588, -.2588, .966); float wa = smoothstep(.44, .56, n2.a * .5 + n3.b * .5), wb = smoothstep(.45, .55, n4.a), quiet = 1. - smoothstep(.0, .02, tr_.r + tr_.g);
        vec4 B1 = texture2D(uSnowB, p / 44.), B2 = texture2D(uSnowB, Mb * p / 57. + .37); vec2 sb = mix((B2.rg - .5) * Mb, B1.rg - .5, wb) * 1.8; float scr = mix(B2.a, B1.a, wb); vec2 sa = vec2(0.); cv_ = .5;
        float worn = clamp(smoothstep(.40, .60, n3.a * .45 + n4.b * .30 + n2.a * .25) + scr * .8 + smoothstep(3290., 3400., p.y), 0., 1.) * gr, fa = 1. - smoothstep(34., 62., d);
        if (fa > 0.) { vec2 ua = p / 5., ub = Ma * p / 6.7 + .21; vec4 A1 = texture2D(uSnowA, ua), A2 = texture2D(uSnowA, ub); sa = mix((A2.rg - .5) * Ma, A1.rg - .5, wa) * 3.2 * fa; cv_ = mix(.5, mix(A2.a, A1.a, wa), fa);
          // lumps throw small shadows of their own
          if (d < 16.) { float l = max(length(uSunDir.xz), .05), rel = uSunDir.y / l + dot(sh_.xy, uSunDir.xz / l) / sqrt(max(.05, 1. - dot(sh_.xy, sh_.xy))), h0 = mix(A2.b, A1.b, wa), v = 1.; vec2 L = uSunDir.xz / l; for (int i = 0; i < 3; i++) { float t = i == 0 ? .022 : i == 1 ? .055 : .12; vec2 q = p + L * t; float h1 = mix(texture2D(uSnowA, Ma * q / 6.7 + .21).b, texture2D(uSnowA, q / 5.).b, wa); v = min(v, smoothstep(-.013, .003, (h0 - h1) * .11 + t * rel)); } ts_ *= mix(1., v, (1. - smoothstep(9., 16., d)) * quiet * mix(1., .3 + .7 * worn, gr)); } }
        vec2 s = sa * mix(1.25, .22 + .75 * worn, gr) * mix(.35, 1., quiet) + sb * mix(1.30, .40 + .55 * worn, gr) * (1. - smoothstep(120., 520., d)) + (n2.rg - .5) * .42 * mid * (1. - gr) + (n3.rg - .5) * .75 * (1. - gr) * mid + (n4.rg - .5) * mix(.34, .16, gr) + (n3.rg - .5) * .22 * gr * mid;
        // groomer corduroy: ridges down the fall line, with the seams between machine passes; where many have skied it is worn away
        float px = fwidth(p.x) * uPix, cu = p.x + .35 * sin(p.y * .021); float cf = gr * (1. - smoothstep(.007, .026, px)) * (1. - smoothstep(.004, .03, tr_.r + tr_.g * 1.6)); s.x += .42 * cos(cu * 6.2832 / .055) * cf * (.65 + .35 * n2.b) * (1. - worn); 
        float pass = abs(fract(cu / 5.2) - .5) * 5.2; s.x += gr * .10 * exp(-pow((pass - 2.45) / .09, 2.)) * mid;
        s += tg_ * 1.15; float tk = clamp(tr_.r * 9., 0., 1.);
        nW_ = normalize(nW_ + vec3(-s.x, 0., -s.y));
        float rh = 1.; vec3 rc = vec3(.2); // on the outer walls snow lies across the ledges in gullies, so the strata never read as stripes
        float gu = texture2D(uNoise, p * mat2(.94, .34, -.34, .94) * vec2(.0036, .0105) + .17).b * .6 + n4.b * .4, mg = mk_.g * mix(1., .30 + 1.0 * smoothstep(.42, .60, gu), smoothstep(380., 480., abs(p.x + 30.))); if (mg > .05) rc = rockCol(vW, nW_, rh); if (uAlt != 0.) rc = mix(rc, vec3(.30, .21, .10) * (.45 + 2.2 * dot(rc, vec3(.333))) * (.72 + .56 * texture2D(uNoise, vec2(vW.y * .09 + n2.b * .06, p.x * .004)).b), smoothstep(.2, .8, mk_.r)); /* the Yellow Band */   // rock cannot win below that
        rk_ = smoothstep(.47, .54, mg + (rh - 1.) * .34 + (n2.b - .5) * .3 * mg - .6 * smoothstep(.80, .93, nW_.y + (n1.b - .5) * .2));
        float tk0 = clamp(tr_.r * 9., 0., 1.); vec3 sn = mix(vec3(.905, .925, .950), vec3(.850, .880, .925), gr * .7); sn = mix(sn, vec3(.70, .79, .87), smoothstep(.35, .9, mk_.b) * (.45 + .4 * n2.b)); sn *= (1. - .10 * (n4.b - .5) - .05 * (n2.b - .5) * mid) * mix(1., .80 + .40 * cv_, 1. - .5 * tk0); sn = mix(sn, sn * vec3(.93, .955, .985), scr * .7);
        sn = mix(sn, sn * vec3(.90, .94, .985), tk * .55); if (uAlt != 0.) sn = mix(sn, vec3(.07, .22, .36), smoothstep(.12, .75, mk_.a)); /* on the real mountains this channel marks crevasses: blue ice */ float lit = (uAlt != 0. ? 0. : 1.) * smoothstep(.35, .95, mk_.a) * smoothstep(.60, .72, n1.a * .5 + n2.a * .5) * near; sn = mix(sn, vec3(.30, .28, .25), lit * .10);
        diffuseColor.rgb = mix(sn, rc, rk_); { float bd = smoothstep(800., 985., abs(p.x) + (n4.b - .5) * 110. * (1. - smoothstep(930., 985., abs(p.x)))); if (bd > 0.) { vec4 rf = relief(p); vec3 wn, wc = wall(vW, rf, wn); sh_.z = mix(sh_.z, rf.z, bd); diffuseColor.rgb = mix(diffuseColor.rgb, wc, bd); nW_ = normalize(mix(nW_, wn, bd)); } }
        // sparkle: random facets that catch the sun
        glint_ = 0.; if (d < 38.) { vec3 V = -normalize(vRel), Hv = normalize(V + uSunDir); float lv = clamp(log2(max(length(fwidth(p)) * .6, .0012) / .0012), 0., 5.); for (int k = 0; k < 2; k++) { float l = floor(lv) + float(k), c = .0055 * exp2(l); vec2 id = floor(p / c + float(k) * 17.); float a = h21(id), b = h21(id + 71.3); vec3 fn = normalize(nW_ + vec3(a - .5, 0., b - .5) * 1.5); vec2 pc = (fract(p / c + float(k) * 17.) - .5 - (vec2(b, a) - .5) * .5) * c; float g = pow(max(dot(fn, Hv), 0.), 700.) * smoothstep(.34, .10, length(pc) / max(c, .0001)) * min(1., .012 / c); glint_ += g * (k == 0 ? 1. - fract(lv) : fract(lv)); } glint_ *= (1. - smoothstep(14., 38., d)) * (1. - rk_); }
      }`,
      fragRough: `roughnessFactor = mix(mix(.70, .30, smoothstep(.3, .9, mk_.b) * .8), .85, rk_);`,
      fragNormal: `normal = normalize(mat3(viewMatrix) * nW_);`,
      fragLight: `{ // light scatters through snow: soft terminator, cool transmitted glow, bluish cavities
        float nl = dot(nW_, uSunDir), k = 1. - rk_; float vis = sunK * sh_.z; vis *= mix(1.6, 1., ts_);
        reflectedLight.directDiffuse += k * vis * uSunCol * diffuseColor.rgb * .318 * (max(0., (nl + .30) / 1.30) - max(0., nl)) * vec3(.50, .66, .85) * .75;
        reflectedLight.directSpecular *= mix(.55, .8, mk_.b) * k + rk_ * .5; float mu = max(dot(normalize(vRel), uSunDir), 0.); reflectedLight.directSpecular += k * vis * uSunCol * (glint_ * 9. + .05 * pow(mu, 5.) * pow(1. - max(dot(nW_, -normalize(vRel)), 0.), 3.)); }`,
      hook: s => { s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', `float aoT = mix(1., sh_.w, .85) * mix(1., .62 + .70 * min(cv_, .6), 1. - rk_); vec2 td; reflectedLight.indirectDiffuse *= aoT * (1. - .30 * clamp(tr_.r * 6., 0., 1.)); reflectedLight.indirectSpecular *= aoT * .5; reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(.90, .96, 1.06), 1. - rk_);`); } }, m = matte({ color: 0xffffff, roughness: .62 }, T);
    // the same snow on a mesh of its own, for whatever is heaped on top of the mountain
    const own = 'sh_ = texture2D(uShade, uv);'; this.heapM = matte({ color: 0xffffff, roughness: .62 }, { ...T, key: 'heap', vertPars: 'varying vec3 vW, vHn;', vertBegin: 'vec3 transformed = position; vW = position; vHn = normal;', fragPars: 'varying vec3 vHn; ' + T.fragPars, fragColor: T.fragColor.replace(own, own + ' sh_.xy = normalize(vHn).xz;') });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1;   /* near things first: what they hide is never shaded */ this.scene.add(this.mesh);
    // coarse min/max pyramid for culling
    this.mm = []; for (let l = 4; l <= 2048; l *= 2) { const w = 2048 / l, h = 4096 / l, a = new Float32Array(w * h * 2); this.mm.push(a); if (l === 4) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let mn = 1e9, mx = -1e9; for (let b = 0; b <= 2; b++) for (let c = 0; c <= 2; c++) { const v = this.h[Math.min(this.nz - 1, j * 2 + b) * this.nx + Math.min(this.nx - 1, i * 2 + c)]; if (v < mn) mn = v; if (v > mx) mx = v; } a[(j * w + i) * 2] = mn - 1; a[(j * w + i) * 2 + 1] = mx + 1; } } else { const q = this.mm[this.mm.length - 2], W = w * 2; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let mn = 1e9, mx = -1e9; for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) { const k = ((j * 2 + b) * W + i * 2 + c) * 2; mn = Math.min(mn, q[k]); mx = Math.max(mx, q[k + 1]); } a[(j * w + i) * 2] = mn; a[(j * w + i) * 2 + 1] = mx; } } }
    this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.box = new THREE.Box3(); this.quality = 1;
  }
  /** choose tiles for this camera */
  update(cam) {
    const cx = cam.position.x, cz = cam.position.z, ch = Math.max(0, cam.position.y - this.height(cx, cz)), a = this.tileA.array; let n = 0; const K = 3.4 * this.quality, rg = l => 4 * 2 ** l * K; this.uCamH.value = ch; this.uCamP.value.set(cx, cz);
    this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const B = this.box;
    const rec = (l, i, j) => { const s = 4 * 2 ** l, x = PLAY.x0 + i * s, z = j * s, m = this.mm[l], k = (j * (2048 / s) + i) * 2; B.min.set(x, m[k], z); B.max.set(x + s, m[k + 1], z + s); if (!this.fr.intersectsBox(B)) return;
      if (l > 0) { const dx = Math.max(x - cx, 0, cx - x - s), dz = Math.max(z - cz, 0, cz - z - s); if (dx * dx + dz * dz + ch * ch < rg(l - 1) ** 2) { for (let q = 0; q < 4; q++) rec(l - 1, i * 2 + (q & 1), j * 2 + (q >> 1)); return; } }
      if (n < 900) { a[n * 4] = x; a[n * 4 + 1] = z; a[n * 4 + 2] = s / this.seg; a[n * 4 + 3] = rg(l); n++; } };
    rec(9, 0, 0); rec(9, 0, 1); { const o = this.to ||= []; o.length = n; for (let i = 0; i < n; i++) { const h = a[i * 4 + 2] * this.seg / 2; o[i] = { d: (a[i * 4] + h - cx) ** 2 + (a[i * 4 + 1] + h - cz) ** 2, v: a.slice(i * 4, i * 4 + 4) }; } o.sort((p, q) => p.d - q.d); for (let i = 0; i < n; i++) a.set(o[i].v, i * 4); } this.mesh.geometry.instanceCount = n; this.tileA.clearUpdateRanges(); this.tileA.addUpdateRange(0, n * 4); this.tileA.needsUpdate = true; this.tiles = n;
  }

  farRange() {
    const n = this.nf, C = 64, at = (i, j) => this.hf[j * n + i], P = [], I = [], id = new Map(); const X = i => (i - n / 2) * C, Z = j => (j - n / 2) * C + 2048;
    const v = (i, j) => { const k = j * n + i; let q = id.get(k); if (q === undefined) { q = P.length / 3; id.set(k, q); const x = X(i), z = Z(j), ins = x > -1024 && x < 1022 && z > 0 && z < 4094; P.push(x, at(i, j) - (ins ? 60 : 0), z); } return q; };
    // cut into squares, so only the ones in view are drawn
    const B = new Map(), put = (i0, j0, i1, j1, s, hole) => { for (let j = j0; j < j1; j += s) for (let i = i0; i < i1; i += s) { if (hole && i >= hole[0] && i < hole[2] && j >= hole[1] && j < hole[3]) continue; const x = X(i), z = Z(j); if (s === 1 && x >= -960 && x + 64 <= 960 && z >= 64 && z + 64 <= 4032) continue; const a = v(i, j), b = v(Math.min(i + s, n - 1), j), c = v(i, Math.min(j + s, n - 1)), d = v(Math.min(i + s, n - 1), Math.min(j + s, n - 1)), k = (j / 80 | 0) * 100 + (i / 80 | 0); let I = B.get(k); if (!I) B.set(k, I = []); I.push(a, c, b, b, c, d); } };
    const h = n / 2, q = 160; put(h - q, h - q, h + q, h + q, 1); put(0, 0, n, n, 2, [h - q, h - q, h + q, h + q]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(P.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const m = matte({ roughness: .85 }, { gloss: 0, key: 'far', sun: '1.', vertPars: 'varying vec3 vW;', vertEnd: 'vW = position;',
      fragPars: `varying vec3 vW; uniform sampler2D uNoise; ${WALL} vec4 f_; vec3 nW_;`,
      fragColor: `{ if (abs(vW.x) < 984. && vW.z > 6. && vW.z < 4088.) discard; f_ = relief(vW.xz); diffuseColor.rgb = wall(vW, f_, nW_); }`,
      fragNormal: 'normal = normalize(mat3(viewMatrix) * nW_);', fragLight: 'reflectedLight.directDiffuse *= f_.z; reflectedLight.directSpecular *= f_.z * .3;' });
    this.far = new THREE.Group(); this.scene.add(this.far); const bx = new THREE.Box3(), p = new THREE.Vector3();
    for (const I of B.values()) { const q = new THREE.BufferGeometry(); q.setAttribute('position', g.attributes.position); q.setAttribute('normal', g.attributes.normal); q.setIndex(I); bx.makeEmpty(); for (const i of I) bx.expandByPoint(p.fromBufferAttribute(g.attributes.position, i)); q.boundingBox = bx.clone(); q.boundingSphere = bx.getBoundingSphere(new THREE.Sphere()); const o = new THREE.Mesh(q, m); o.renderOrder = 2; o.matrixAutoUpdate = false; this.far.add(o); }
    // sea of cloud
    const cg = new THREE.CircleGeometry(23000, 96, 0).rotateX(-Math.PI / 2); const cp = cg.attributes.position; 
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(47000, 47000, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 2048), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U }, vertexShader: 'varying vec3 vRel, vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vRel = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vRel, vW; uniform float uTime; uniform highp sampler2D uFar; ${AIR} ${NOISE}
        void main(){ vec2 g = (vW.xz - vec2(0., 2048.)) / 64. + ${n / 2}.; vec2 i = floor(g), f = g - i; ivec2 k = ivec2(i), m = ivec2(${n - 1}); float h = mix(mix(texelFetch(uFar, clamp(k, ivec2(0), m), 0).r, texelFetch(uFar, clamp(k + ivec2(1, 0), ivec2(0), m), 0).r, f.x), mix(texelFetch(uFar, clamp(k + ivec2(0, 1), ivec2(0), m), 0).r, texelFetch(uFar, clamp(k + ivec2(1), ivec2(0), m), 0).r, f.x), f.y);
        vec2 p = vW.xz * .00032 + uTime * .0006, w = vec2(fbm(p * 1.7), fbm(p * 1.7 + 8.)); vec2 e = vec2(.03, 0.); float a = fbm(p + w), ax = fbm(p + e.xy + w), ay = fbm(p + e.yx + w); vec3 n = normalize(vec3(a - ax, .055, a - ay)); float fine = fbm(p * 7. + w * 3.);
        float al = smoothstep(-40., 130., vW.y - h + (a - .5) * 260. + (fine - .5) * 90.) * smoothstep(23000., 15000., length(vW.xz - vec2(0., 2048.))); vec3 V = normalize(vRel); float mu = max(dot(V, uSunDir), 0.);
        vec3 c = textureLod(uSkyCube, vec3(n.x, 1.2, n.z), 6.).rgb * (.75 + .5 * a) + uSunCol * (.20 * max(dot(n, uSunDir), 0.) + .10 * pow(mu, 8.)) * (.8 + .4 * fine); gl_FragColor = vec4(applyAir(c * uValley.w, vRel), al); }` }));
    this.sea.position.y = 1500; this.sea.visible = !this.peak; /* from a real summit one should see the real valleys */ this.sea.renderOrder = 2; this.scene.add(this.sea);
  }

  // ---- deformable snow: two scrolling windows, wrapped so nothing is ever copied
  trails() {
    const mk = n => { const t = new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); return t; };
    this.tn = mk(2048); this.tf = mk(1024); U.uTrailN.value = this.tn.texture; U.uTrailF.value = this.tf.texture; const MAX = 220, g = new THREE.InstancedBufferGeometry(); this.tMax = MAX;
    this.tp = new Float32Array(MAX * 6 * 2); this.tq = new Float32Array(MAX * 6 * 4); this.tc = new Float32Array(MAX * 6 * 2);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 18), 3)); for (const [n, a, s] of [['aP', this.tp, 2], ['aC', this.tc, 2], ['aQ', this.tq, 4]]) g.setAttribute(n, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    const of = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) of.push(a, b); g.setAttribute('aO', new THREE.InstancedBufferAttribute(new Float32Array(of), 2)); g.instanceCount = 9; this.tg = g; this.tu = { uS: { value: 40 }, uClear: { value: 0 }, uFarK: { value: 0 } };
    const vs = 'attribute vec2 aP, aC, aO; attribute vec4 aQ; uniform float uS; varying vec4 q; void main(){ q = aQ; vec2 p = aP / uS - floor(aC / uS) + aO; gl_Position = vec4(p * 2. - 1., 0., 1.); }';
    const M = (o) => new THREE.ShaderMaterial({ uniforms: this.tu, vertexShader: vs, side: THREE.DoubleSide, depthTest: false, depthWrite: false, ...o });
    // aQ: x across -1..1, y depth (m), z edge bias, w berm
    this.mDraw = M({ fragmentShader: `varying vec4 q; uniform float uFarK; float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float vn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){ float x = q.x, a = abs(x); vec2 g = gl_FragCoord.xy; float c1 = vn(g * .085), c2 = vn(g * .23 + 9.), c3 = vn(g * .5 + 3.), cl = c1 * .55 + c2 * .32 + c3 * .13, dp = smoothstep(.03, .16, q.y); /* broken snow: clods along the rims, never a clean pipe */ a += (cl - .5) * mix(.10, .20, dp); float tilt = clamp(.55 + .45 * x * q.z, 0., 1.); float d = q.y * smoothstep(.62, .46, a) * mix(1., tilt, abs(q.z)); float b = q.w * smoothstep(.45, .66, a) * smoothstep(1., .72, a) * (1. + .8 * clamp(-x * q.z, -.8, 1.)) * mix(.6 + .8 * cl, .30 + 1.3 * smoothstep(.2, .8, cl), dp); d *= 1. - .18 * dp * c2; gl_FragColor = uFarK > .5 ? vec4(q.y * smoothstep(1., .1, a), 0., 0., 1.) : vec4(d, b, 0., 1.); }`, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.mClr = M({ fragmentShader: 'void main(){ gl_FragColor = vec4(0.); }' }); this.tm = new THREE.Mesh(g, this.mDraw); this.tm.frustumCulled = false; this.ts = new THREE.Scene(); this.ts.add(this.tm); this.stamps = []; this.tW = [null, null];
  }
  clearTrails() { const r = this.r, a = r.getClearAlpha(), c = r.getClearColor(new THREE.Color()); r.setClearColor(0, 0); for (const t of [this.tn, this.tf]) { r.setRenderTarget(t); r.clear(); } r.setRenderTarget(null); r.setClearColor(c, a); this.tW = [null, null]; this.stamps.length = 0; }
  /** quad from a to b; half = half width incl. berm */
  stamp(ax, az, bx, bz, half, depth, bias, berm, nx, nz, half2, depth2) { if (this.stamps.length < this.tMax) this.stamps.push([ax, az, bx, bz, half, depth, bias, berm, nx, nz, half2, depth2]); }
  _quads(list) { let n = 0; const P = this.tp, C = this.tc, Q = this.tq; for (const s of list) { const [ax, az, bx, bz, h, d, bi, be] = s, h2 = s[10] ?? h, d2 = s[11] ?? d; let nx = s[8], nz = s[9]; if (nx === undefined) { const l = Math.hypot(bx - ax, bz - az) || 1; nx = -(bz - az) / l; nz = (bx - ax) / l; } const v = [[ax - nx * h, az - nz * h, -1, d], [ax + nx * h, az + nz * h, 1, d], [bx + nx * h2, bz + nz * h2, 1, d2], [ax - nx * h, az - nz * h, -1, d], [bx + nx * h2, bz + nz * h2, 1, d2], [bx - nx * h2, bz - nz * h2, -1, d2]]; for (const p of v) { P[n * 2] = p[0]; P[n * 2 + 1] = p[1]; C[n * 2] = (ax + bx) / 2; C[n * 2 + 1] = (az + bz) / 2; Q[n * 4] = p[2]; Q[n * 4 + 1] = p[3]; Q[n * 4 + 2] = bi; Q[n * 4 + 3] = be; n++; } } for (const k of ['aP', 'aC', 'aQ']) this.tg.attributes[k].needsUpdate = true; this.tg.setDrawRange(0, n); }
  updateTrails(x, z) {
    const r = this.r, ac = r.autoClear; r.autoClear = false; const T = [this.tn, this.tf], S = [64, 400]; U.uTrailC.value.set(x, z, S[0], S[1]);
    for (let k = 0; k < 2; k++) { const s = S[k], w = this.tW[k]; this.tu.uS.value = s; this.tu.uFarK.value = k; const px = s / (k ? 1024 : 2048), X = Math.round(x / px) * px, Z = Math.round(z / px) * px; r.setRenderTarget(T[k]);
      if (w && (w[0] !== X || w[1] !== Z)) { const L = []; const dx = X - w[0], dz = Z - w[1], h = s / 2; if (Math.abs(dx) > h || Math.abs(dz) > h) L.push([X - h, Z, X + h, Z, h, 0, 0, 0, 0, 1]); else { if (dx) { const a = dx > 0 ? w[0] + h : X - h, b = dx > 0 ? X + h : w[0] - h; L.push([a, Z, b, Z, h, 0, 0, 0, 0, 1]); } if (dz) { const a = dz > 0 ? w[1] + h : Z - h, b = dz > 0 ? Z + h : w[1] - h; L.push([X, a, X, b, h, 0, 0, 0, 1, 0]); } } this._quads(L); this.tm.material = this.mClr; r.render(this.ts, this.oc); }
      this.tW[k] = [X, Z]; if (this.stamps.length) { this._quads(k ? this.stamps.filter(q => q[10] === undefined).map(q => [q[0], q[1], q[2], q[3], Math.max(.55, q[4] * 1.3), q[5] * .8, 0, 0, q[8], q[9]]) : this.stamps); this.tm.material = this.mDraw; r.render(this.ts, this.oc); } }
    this.stamps.length = 0; r.setRenderTarget(null); r.autoClear = ac;
  }
}


