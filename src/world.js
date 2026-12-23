// The mountain: height field (shared by physics and GPU), CDLOD terrain, far range, baked sun shadows, snow deformation.
import * as THREE from 'three';
import { U, PLAY, Pass, enhance, NOISE, AIR, clamp } from './shared.js';

const gz = async (url, load) => { const b = await load(url); return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); };
function unpack(u8, nx, nz, q, base) {
  const n = nx * nz, a = new Float32Array(n), p = new Int32Array(nx); let acc = 0;
  for (let j = 0, k = 0; j < nz; j++) { acc = 0; for (let i = 0; i < nx; i++, k++) { const z = u8[k] | u8[k + n] << 8; acc += (z >>> 1) ^ -(z & 1); if (k === 0) acc = base; p[i] = j ? p[i] + acc : acc; a[k] = p[i] * q; } }
  return a;
}
const f32 = (d, w, h) => { const t = new THREE.DataTexture(d, w, h, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };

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
  if (wn > 0.) { vec2 u = p / uTrailC.z; float q = 1. / 1024.; vec4 c = texture2D(uTrailN, u); r += c * wn; vec4 a = texture2D(uTrailN, u + vec2(q, 0)), b = texture2D(uTrailN, u + vec2(0, q)), a2 = texture2D(uTrailN, u - vec2(q, 0)), b2 = texture2D(uTrailN, u - vec2(0, q));
    g += vec2((a.r - a.g) - (a2.r - a2.g), (b.r - b.g) - (b2.r - b2.g)) * wn / (2. * uTrailC.z * q); }
  if (wf > 0.) { vec2 u = p / uTrailC.w; float q = 1. / 1024.; vec4 c = texture2D(uTrailF, u); r += c * wf; g += vec2(texture2D(uTrailF, u + vec2(q, 0)).r - texture2D(uTrailF, u - vec2(q, 0)).r, texture2D(uTrailF, u + vec2(0, q)).r - texture2D(uTrailF, u - vec2(0, q)).r) * wf / (2. * uTrailC.w * q); }
  return r;
}`;
export const ROCK = /* glsl */`
uniform sampler2D uNoise;
vec4 tri(vec3 p, vec3 n, float s) { vec3 w = pow(abs(n), vec3(4.)); w /= w.x + w.y + w.z; return texture2D(uNoise, p.zy * s) * w.x + texture2D(uNoise, p.xz * s) * w.y + texture2D(uNoise, p.xy * s) * w.z; }
vec3 rockCol(vec3 p, vec3 n, out float h) {
  vec4 a = tri(p, n, .021), b = tri(p, n, .11), c = tri(p, n, .53), d = tri(p, n, 2.3); float strat = .5 + .5 * sin(p.y * .9 + a.b * 9. + p.x * .06); h = a.b * .8 + b.b * .7 + c.b * .35 + d.b * .16;
  vec3 k = mix(vec3(.105, .098, .094), vec3(.235, .212, .188), smoothstep(.3, .75, a.b * .5 + b.b * .5)); k = mix(k, vec3(.17, .125, .090), .45 * strat * smoothstep(.45, .7, b.a)); 
  k *= .45 + .95 * smoothstep(.22, .72, c.b * .6 + d.b * .4); k = mix(k, vec3(.12, .135, .075), .35 * smoothstep(.62, .8, b.a * .6 + c.a * .4)); return k;
}`;

export class World {
  constructor(renderer, scene, load) { this.r = renderer; this.scene = scene; this.load = load; }
  async init(onp) {
    const L = this.load, meta = this.meta = JSON.parse(new TextDecoder().decode(await L('assets/world.json'))); this.routes = meta.routes;
    const [p, f, m, o] = await Promise.all(['play', 'far', 'mask', 'objects'].map(n => gz(`assets/${n}.bin`, L))); onp?.(.5);
    this.nx = meta.play.nx; this.nz = meta.play.nz; this.h = unpack(p, this.nx, this.nz, meta.play.q, meta.play.base); this.nf = meta.far.n; this.hf = unpack(f, this.nf, this.nf, meta.far.q, meta.far.base);
    const N = this.nx * this.nz; this.mask = new Uint8Array(N * 4); for (let k = 0; k < 4; k++) for (let i = 0, s = k * N; i < N; i++) this.mask[i * 4 + k] = m[s + i];
    const obj = (off, n) => { const u16 = new Uint16Array(o.buffer.slice(off, off + n * 4)), l = []; for (let i = 0; i < n; i++) l.push({ x: u16[i] / 32 - 1024, z: u16[n + i] / 16, t: o[off + n * 4 + i], s: o[off + n * 5 + i] / 64, r: o[off + n * 6 + i] / 255 }); return l; };
    const keep = this.keep || (() => true); this.trees = obj(0, meta.trees).filter(keep); this.rocks = obj(meta.trees * 7, meta.rocks).filter(keep);
    U.uH.value = f32(this.h, this.nx, this.nz); const mt = new THREE.DataTexture(this.mask, this.nx, this.nz, THREE.RGBAFormat); mt.magFilter = mt.minFilter = THREE.LinearFilter; mt.needsUpdate = true; U.uMask.value = mt; U.uFar.value = f32(this.hf, this.nf, this.nf);
    this.noiseTex(); onp?.(.6); this.bakes(); this.terrain(); this.farRange(); this.trails(); onp?.(.8);
  }
  // ---- CPU queries, identical B-spline to the GPU
  height(x, z, g) {
    let u = (x - PLAY.x0) * .5, v = (z - PLAY.z0) * .5; u = clamp(u, 1, this.nx - 3); v = clamp(v, 1, this.nz - 3); const i = u | 0, j = v | 0, t = u - i, s = v - j, h = this.h, n = this.nx;
    const a = 1 - t, b = 1 - s, w0 = a * a * a / 6, w1 = (4 - 6 * t * t + 3 * t * t * t) / 6, w2 = (4 - 6 * a * a + 3 * a * a * a) / 6, w3 = t * t * t / 6;
    let k = (j - 1) * n + i - 1; const q0 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3], d = (k) => (-a * a * h[k] + (3 * t * t - 4 * t) * h[k + 1] + (1 + 2 * t - 3 * t * t) * h[k + 2] + t * t * h[k + 3]) * .5; let d0, d1, d2, d3; if (g) d0 = d(k);
    k += n; const q1 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3]; if (g) d1 = d(k); k += n; const q2 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3]; if (g) d2 = d(k); k += n; const q3 = w0 * h[k] + w1 * h[k + 1] + w2 * h[k + 2] + w3 * h[k + 3]; if (g) d3 = d(k);
    const y0 = b * b * b / 6, y1 = (4 - 6 * s * s + 3 * s * s * s) / 6, y2 = (4 - 6 * b * b + 3 * b * b * b) / 6, y3 = s * s * s / 6;
    if (g) { g.x = (y0 * d0 + y1 * d1 + y2 * d2 + y3 * d3) * .5; g.z = (-b * b * q0 + (3 * s * s - 4 * s) * q1 + (1 + 2 * s - 3 * s * s) * q2 + s * s * q3) * .25; }
    return y0 * q0 + y1 * q1 + y2 * q2 + y3 * q3;
  }
  normal(x, z, out) { const g = this._g ||= { x: 0, z: 0 }; this.height(x, z, g); return out.set(-g.x, 1, -g.z).normalize(); }
  masks(x, z, out) { const i = clamp(Math.round((x - PLAY.x0) * .5), 0, this.nx - 1), j = clamp(Math.round(z * .5), 0, this.nz - 1), k = (j * this.nx + i) * 4, m = this.mask; out.groom = m[k] / 255; out.rock = m[k + 1] / 255; out.ice = m[k + 2] / 255; out.trees = m[k + 3] / 255; return out; }
  routeX(r, z) { const t = clamp((z - r.z0) / r.dz, 0, r.x.length - 1.001), i = t | 0; return r.x[i] + (r.x[i + 1] - r.x[i]) * (t - i); }
  routeW(r, z) { const t = clamp((z - r.z0) / r.dz, 0, r.x.length - 1.001) | 0; return r.w[t]; }

  noiseTex() { // tileable: rg = slope, b = height, a = second height
    const n = 512, H = [0, 1].map(s => { const a = new Float32Array(n * n); let amp = 1; for (let f = 8, o = 0; f <= 256; f *= 2, o++, amp *= .56) { const g = new Float32Array(f * f).map(() => Math.random()); for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++) { const u = x * f / n, v = y * f / n, i = u | 0, j = v | 0; let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const i1 = (i + 1) % f, j1 = (j + 1) % f; a[k] += amp * ((g[j * f + i] * (1 - p) + g[j * f + i1] * p) * (1 - q) + (g[j1 * f + i] * (1 - p) + g[j1 * f + i1] * p) * q - .5); } } return a; });
    const d = new Uint8Array(n * n * 4), a = H[0], b = H[1]; for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++) { const gx = a[y * n + (x + 1) % n] - a[y * n + (x + n - 1) % n], gy = a[((y + 1) % n) * n + x] - a[((y + n - 1) % n) * n + x]; d[k * 4] = clamp(127.5 + gx * 420, 0, 255); d[k * 4 + 1] = clamp(127.5 + gy * 420, 0, 255); d[k * 4 + 2] = clamp(127.5 + a[k] * 150, 0, 255); d[k * 4 + 3] = clamp(127.5 + b[k] * 150, 0, 255); }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; U.uNoise.value = t;
  }
  bakes() {
    const o = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };
    this.shadeRT = new THREE.WebGLRenderTarget(1024, 2048, o); this.shadeRT.texture.anisotropy = 8; this.farRT = new THREE.WebGLRenderTarget(this.nf, this.nf, o); this.farRT.texture.anisotropy = 8;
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
    this.pFar = new Pass(common + `void main(){ vec2 g = gl_FragCoord.xy - .5; ivec2 k = ivec2(g), m = ivec2(${this.nf - 1});
      #define G(a,b) texelFetch(uFar, clamp(k + ivec2(a, b), ivec2(0), m), 0).r
      float h = G(0,0); vec3 n = normalize(vec3(G(-1,0) - G(1,0), 128., G(0,-1) - G(0,1))); vec2 p = (g - ${this.nf / 2}.) * 64. + vec2(0., 2048.); float v = 1., t = 90.;
      for (int i = 0; i < 70; i++) { vec3 q = vec3(p.x, h + 8., p.y) + uSunDir * t; if (q.y > 5400.) break; v = min(v, .5 + (q.y - farH(q.xz)) / t * 26.); t *= 1.075; } v = clamp(v, 0., 1.); gl_FragColor = vec4(n.x, n.z, v * v * (3. - 2. * v), 1.); }`, us);
    // soft tree shadows for the distance, drawn as sheared cones
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]), 3)); const a = new Float32Array(this.trees.length * 3), HT = [17, 12.5, 8, 4.2]; this.trees.forEach((t, i) => a.set([t.x, t.z, HT[t.t] * t.s], i * 3)); g.setAttribute('aT', new THREE.InstancedBufferAttribute(a, 3)); g.instanceCount = this.trees.length;
    this.treeSh = new THREE.Scene(); const tm = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: us, depthTest: false, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aT; uniform vec3 uSunDir; varying vec2 q; void main(){ vec2 d = -normalize(uSunDir.xz), s = vec2(-d.y, d.x); float L = min(aT.z / tan(asin(uSunDir.y) + .28), 60.); q = vec2(position.x, position.y); vec2 p = aT.xy + s * position.x * (aT.z * .21 + .8) + d * (position.y * L - .5); gl_Position = vec4((p.x + 1024.) / 1024. - 1., p.y / 2048. - 1., 0., 1.); }`,
      fragmentShader: `varying vec2 q; void main(){ float k = mix(1., .30, smoothstep(0., .18, 1. - q.y - abs(q.x))); gl_FragColor = vec4(k, k, k, 1.); }` })); tm.frustumCulled = false; this.treeSh.add(tm); this.oc = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
  }
  relight() { const r = this.r; this.pShade.render(r, this.shadeRT); this.pFar.render(r, this.farRT); r.setRenderTarget(this.treeRT); const c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(); r.setClearColor(0xffffff, 1); r.clear(); r.render(this.treeSh, this.oc); r.setClearColor(c, a); r.setRenderTarget(null); }

  terrain() {
    const S = this.seg = 32, g = new THREE.InstancedBufferGeometry(), p = new Float32Array((S + 1) ** 2 * 3), ix = []; for (let j = 0, k = 0; j <= S; j++) for (let i = 0; i <= S; i++) { p[k++] = i; p[k++] = 0; p[k++] = j; }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; (i + j) & 1 ? ix.push(a, c, b, b, c, d) : ix.push(a, c, d, a, d, b); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(ix); this.tileA = new THREE.InstancedBufferAttribute(new Float32Array(900 * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', this.tileA); g.instanceCount = 0;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .62, metalness: 0 });
    enhance(m, { key: 'terrain', self: true, uniforms: { uCamH: this.uCamH = { value: 2 }, uCamP: this.uCamP = { value: new THREE.Vector2() } },
      vertPars: `attribute vec4 aTile; uniform vec2 uCamP; uniform float uCamH; varying vec3 vW; ${HGLSL} uniform sampler2D uTrailN; uniform vec4 uTrailC;`,
      vertBegin: `vec2 gp = position.xz; float cs = aTile.z; vec2 wp = aTile.xy + gp * cs; float dd = length(vec3(wp - uCamP, uCamH)); float mk = clamp((dd / aTile.w - .72) / .24, 0., 1.);
        gp -= fract(gp * .5) * 2. * mk; wp = aTile.xy + gp * cs; float hy = hAt(wp);
        if (cs < .3) { vec2 td = abs(wp - uTrailC.xy); float w = 1. - smoothstep(uTrailC.z * .3, uTrailC.z * .4, max(td.x, td.y)); if (w > 0.) { vec4 t = textureLod(uTrailN, wp / uTrailC.z, 0.); hy += (t.g - t.r) * smoothstep(.03, .09, max(t.r, t.g * 2.)) * w * (1. - mk * .5); } }
        if (wp.x <= -1023.9 || wp.x >= 1021.9 || wp.y <= .1 || wp.y >= 4093.9) hy -= 40.;
        vec3 transformed = vec3(wp.x, hy, wp.y); vW = transformed;`,
      fragPars: `varying vec3 vW; uniform sampler2D uMask; uniform float uTime, uSnowfall; ${ROCK} ${TRAIL} ${NOISE} vec4 sh_; vec4 mk_; vec4 tr_; vec2 tg_; float rk_; vec3 nW_; float glint_;`,
      fragColor: `{
        vec2 uv = playUV(vW.xz), p = vW.xz; float d = length(vRel); sh_ = texture2D(uShade, uv); mk_ = texture2D(uMask, uv); tr_ = trail(p, tg_);
        nW_ = normalize(vec3(sh_.x, sqrt(max(.02, 1. - dot(sh_.xy, sh_.xy))), sh_.y)); float gr = smoothstep(.35, .75, mk_.r), near = 1. - smoothstep(6., 45., d), mid = 1. - smoothstep(60., 420., d);
        vec4 n1 = texture2D(uNoise, p * vec2(.90, .55)), n2 = texture2D(uNoise, p * .173 + .3), n3 = texture2D(uNoise, p * mat2(.8, .6, -.6, .8) * vec2(.052, .021)), n4 = texture2D(uNoise, p * .0093);
        vec2 s = ((n1.rg - .5) * .50 * near + (n2.rg - .5) * .55 * mid) * mix(1., .30, gr) + (n3.rg - .5) * .75 * (1. - gr) * mid + (n4.rg - .5) * mix(.34, .16, gr) + (n3.rg - .5) * .16 * gr * mid;
        // groomer corduroy: ridges down the fall line, with the seams between machine passes
        float px = max(fwidth(p.x), fwidth(p.y)), cu = p.x + .35 * sin(p.y * .021); float cf = gr * (1. - smoothstep(.007, .026, px)); s.x += .42 * cos(cu * 6.2832 / .055) * cf * (.65 + .35 * n2.b); 
        float pass = abs(fract(cu / 5.2) - .5) * 5.2; s.x += gr * .10 * exp(-pow((pass - 2.45) / .09, 2.)) * mid; float worn = smoothstep(.55, .75, n2.a * .6 + n3.a * .4) * gr; s *= 1. - .35 * worn;
        s += tg_ * 1.15; float tk = clamp(tr_.r * 9., 0., 1.);
        nW_ = normalize(nW_ + vec3(-s.x, 0., -s.y));
        float rh = 1.; vec3 rc = vec3(.2); // on the outer walls snow lies across the ledges in gullies, so the strata never read as stripes
        float gu = texture2D(uNoise, p * mat2(.94, .34, -.34, .94) * vec2(.0036, .0105) + .17).b * .6 + n4.b * .4, mg = mk_.g * mix(1., .30 + 1.0 * smoothstep(.42, .60, gu), smoothstep(380., 480., abs(p.x + 30.))); if (mg > .05) rc = rockCol(vW, nW_, rh);   // rock cannot win below that
        rk_ = smoothstep(.42, .60, mg + (rh - 1.) * .34 + (n2.b - .5) * .3 * mg); rk_ *= 1. - smoothstep(.80, .93, nW_.y + (n1.b - .5) * .2);
        vec3 sn = mix(vec3(.905, .925, .950), vec3(.850, .880, .925), gr * .7); sn = mix(sn, vec3(.70, .79, .87), smoothstep(.35, .9, mk_.b) * (.45 + .4 * n2.b)); sn *= 1. - .10 * (n4.b - .5) - .05 * (n2.b - .5) * mid;
        sn = mix(sn, sn * vec3(.90, .94, .985), tk * .55); float lit = smoothstep(.35, .95, mk_.a) * smoothstep(.60, .72, n1.a * .5 + n2.a * .5) * near; sn = mix(sn, vec3(.20, .16, .11), lit * .35);
        diffuseColor.rgb = mix(sn, rc, rk_);
        // sparkle: random facets that catch the sun
        glint_ = 0.; if (d < 38.) { vec3 V = -normalize(vRel), Hv = normalize(V + uSunDir); float lv = clamp(log2(max(length(fwidth(p)) * .6, .0012) / .0012), 0., 5.); for (int k = 0; k < 2; k++) { float l = floor(lv) + float(k), c = .0055 * exp2(l); vec2 id = floor(p / c + float(k) * 17.); float a = h21(id), b = h21(id + 71.3); vec3 fn = normalize(nW_ + vec3(a - .5, 0., b - .5) * 1.5); vec2 pc = (fract(p / c + float(k) * 17.) - .5 - (vec2(b, a) - .5) * .5) * c; float g = pow(max(dot(fn, Hv), 0.), 700.) * smoothstep(.34, .10, length(pc) / max(c, .0001)) * min(1., .012 / c); glint_ += g * (k == 0 ? 1. - fract(lv) : fract(lv)); } glint_ *= (1. - smoothstep(14., 38., d)) * (1. - rk_); }
      }`,
      fragRough: `roughnessFactor = mix(mix(.70, .30, smoothstep(.3, .9, mk_.b) * .8), .85, rk_);`,
      fragNormal: `normal = normalize(mat3(viewMatrix) * nW_);`,
      fragLight: `{ // light scatters through snow: soft terminator, cool transmitted glow, bluish cavities
        float nl = dot(nW_, uSunDir), k = 1. - rk_; float vis = sunK * bakedSun(vec3(wPos.x, 0., wPos.z), 1.);
        reflectedLight.directDiffuse += k * vis * uSunCol * diffuseColor.rgb * .318 * (max(0., (nl + .30) / 1.30) - max(0., nl)) * vec3(.50, .66, .85) * .75;
        reflectedLight.directSpecular *= mix(.55, .8, mk_.b) * k + rk_ * .5; float mu = max(dot(normalize(vRel), uSunDir), 0.); reflectedLight.directSpecular += k * vis * uSunCol * (glint_ * 9. + .05 * pow(mu, 5.) * pow(1. - max(dot(nW_, -normalize(vRel)), 0.), 3.)); }`,
      hook: s => { s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', `float aoT = mix(1., sh_.w, .85); vec2 td; reflectedLight.indirectDiffuse *= aoT * (1. - .30 * clamp(tr_.r * 6., 0., 1.)); reflectedLight.indirectSpecular *= aoT * .5; reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(.90, .96, 1.06), 1. - rk_);`); } });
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
    const put = (i0, j0, i1, j1, s, hole) => { for (let j = j0; j < j1; j += s) for (let i = i0; i < i1; i += s) { if (hole && i >= hole[0] && i < hole[2] && j >= hole[1] && j < hole[3]) continue; const x = X(i), z = Z(j); if (s === 1 && x >= -960 && x + 64 <= 960 && z >= 64 && z + 64 <= 4032) continue; const a = v(i, j), b = v(Math.min(i + s, n - 1), j), c = v(i, Math.min(j + s, n - 1)), d = v(Math.min(i + s, n - 1), Math.min(j + s, n - 1)); I.push(a, c, b, b, c, d); } };
    const h = n / 2, q = 160; put(h - q, h - q, h + q, h + q, 1); put(0, 0, n, n, 2, [h - q, h - q, h + q, h + q]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(P.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(I);
    const m = enhance(new THREE.MeshStandardMaterial({ roughness: .85 }), { key: 'far', noBaked: true, vertPars: 'varying vec3 vW;', vertEnd: 'vW = position;',
      fragPars: `varying vec3 vW; uniform sampler2D uFarN; ${ROCK} vec4 f_; vec3 nW_; float rk_;`,
      fragColor: `{ if (abs(vW.x) < 1016. && vW.z > 6. && vW.z < 4088.) discard; vec2 uv = ((vW.xz - vec2(0., 2048.)) / 64. + ${n / 2}.5) / ${n}.; f_ = texture2D(uFarN, uv); vec4 a = texture2D(uNoise, vW.xz * .0011), b = texture2D(uNoise, vW.xz * .0052), c = texture2D(uNoise, vW.xz * .021);
        vec2 s = (a.rg - .5) * .9 + (b.rg - .5) * .38 + (c.rg - .5) * .20; vec3 n0 = normalize(vec3(f_.x, sqrt(max(.02, 1. - dot(f_.xy, f_.xy))), f_.y)); float st = 1. - n0.y; nW_ = normalize(n0 + vec3(-s.x, 0., -s.y) * (.18 + 1.2 * st));
        // snow lies in gullies: noise stretched down the fall line, not blotches
        vec2 tw = pow(abs(n0.xz) + .02, vec2(3.)); tw /= tw.x + tw.y; vec4 g1 = texture2D(uNoise, vec2(vW.z * .0031 + a.r * .25, vW.y * .00062)) * tw.x + texture2D(uNoise, vec2(vW.x * .0031 + a.g * .25, vW.y * .00062)) * tw.y; float g2 = texture2D(uNoise, vec2(vW.z * .0127 + b.r * .2, vW.y * .0034)).b * tw.x + texture2D(uNoise, vec2(vW.x * .0127 + b.g * .2, vW.y * .0034)).b * tw.y;
        rk_ = smoothstep(.0, .13, .735 - n0.y + (g1.b - .5) * .62 + (g2 - .5) * .30 + (a.b - .5) * .16 - .00007 * (vW.y - 2600.)); float rh; vec3 rc = vec3(.2); if (rk_ > .001) rc = rockCol(vW * .22, nW_, rh); float tr = smoothstep(2150., 1750., vW.y + (a.b - .5) * 700. + (b.b - .5) * 300.) * smoothstep(.40, .56, texture2D(uNoise, vW.zx * mat2(.8, .6, -.6, .8) * .0019).a * .45 + b.a * .25 + c.a * .3) * smoothstep(.62, .8, n0.y);
        diffuseColor.rgb = mix(mix(vec3(.90, .925, .95), rc * mix(.55, .95, g1.a), rk_), vec3(.055, .075, .065), tr * .85); }`,
      fragNormal: 'normal = normalize(mat3(viewMatrix) * nW_);', fragLight: 'reflectedLight.directDiffuse *= f_.z; reflectedLight.directSpecular *= f_.z * .3;' });
    this.far = new THREE.Mesh(g, m); this.far.frustumCulled = false; this.far.renderOrder = 2; this.scene.add(this.far);
    // sea of cloud
    const cg = new THREE.CircleGeometry(23000, 96, 0).rotateX(-Math.PI / 2); const cp = cg.attributes.position; 
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(47000, 47000, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 2048), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U }, vertexShader: 'varying vec3 vRel, vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vRel = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vRel, vW; uniform float uTime; uniform highp sampler2D uFar; ${AIR} ${NOISE}
        void main(){ vec2 g = (vW.xz - vec2(0., 2048.)) / 64. + ${n / 2}.; vec2 i = floor(g), f = g - i; ivec2 k = ivec2(i), m = ivec2(${n - 1}); float h = mix(mix(texelFetch(uFar, clamp(k, ivec2(0), m), 0).r, texelFetch(uFar, clamp(k + ivec2(1, 0), ivec2(0), m), 0).r, f.x), mix(texelFetch(uFar, clamp(k + ivec2(0, 1), ivec2(0), m), 0).r, texelFetch(uFar, clamp(k + ivec2(1), ivec2(0), m), 0).r, f.x), f.y);
        vec2 p = vW.xz * .00032 + uTime * .0006, w = vec2(fbm(p * 1.7), fbm(p * 1.7 + 8.)); vec2 e = vec2(.03, 0.); float a = fbm(p + w), ax = fbm(p + e.xy + w), ay = fbm(p + e.yx + w); vec3 n = normalize(vec3(a - ax, .055, a - ay)); float fine = fbm(p * 7. + w * 3.);
        float al = smoothstep(-40., 130., vW.y - h + (a - .5) * 260. + (fine - .5) * 90.) * smoothstep(23000., 15000., length(vW.xz - vec2(0., 2048.))); vec3 V = normalize(vRel); float mu = max(dot(V, uSunDir), 0.);
        vec3 c = textureLod(uSkyCube, vec3(n.x, 1.2, n.z), 6.).rgb * (.75 + .5 * a) + uSunCol * (.20 * max(dot(n, uSunDir), 0.) + .10 * pow(mu, 8.)) * (.8 + .4 * fine); gl_FragColor = vec4(applyAir(c * uValley.w, vRel), al); }` }));
    this.sea.position.y = 1500; this.sea.renderOrder = 2; this.scene.add(this.sea);
  }

  // ---- deformable snow: two scrolling windows, wrapped so nothing is ever copied
  trails() {
    const mk = () => { const t = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); return t; };
    this.tn = mk(); this.tf = mk(); U.uTrailN.value = this.tn.texture; U.uTrailF.value = this.tf.texture; const MAX = 220, g = new THREE.InstancedBufferGeometry(); this.tMax = MAX;
    this.tp = new Float32Array(MAX * 6 * 2); this.tq = new Float32Array(MAX * 6 * 4); this.tc = new Float32Array(MAX * 6 * 2);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 18), 3)); for (const [n, a, s] of [['aP', this.tp, 2], ['aC', this.tc, 2], ['aQ', this.tq, 4]]) g.setAttribute(n, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    const of = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) of.push(a, b); g.setAttribute('aO', new THREE.InstancedBufferAttribute(new Float32Array(of), 2)); g.instanceCount = 9; this.tg = g; this.tu = { uS: { value: 40 }, uClear: { value: 0 }, uFarK: { value: 0 } };
    const vs = 'attribute vec2 aP, aC, aO; attribute vec4 aQ; uniform float uS; varying vec4 q; void main(){ q = aQ; vec2 p = aP / uS - floor(aC / uS) + aO; gl_Position = vec4(p * 2. - 1., 0., 1.); }';
    const M = (o) => new THREE.ShaderMaterial({ uniforms: this.tu, vertexShader: vs, side: THREE.DoubleSide, depthTest: false, depthWrite: false, ...o });
    // aQ: x across -1..1, y depth (m), z edge bias, w berm
    this.mDraw = M({ fragmentShader: `varying vec4 q; uniform float uFarK; void main(){ float x = q.x, a = abs(x); float tilt = clamp(.55 + .45 * x * q.z, 0., 1.); float d = q.y * smoothstep(.62, .46, a) * mix(1., tilt, abs(q.z)); float b = q.w * smoothstep(.45, .66, a) * smoothstep(1., .72, a) * (1. + .8 * clamp(-x * q.z, -.8, 1.)); gl_FragColor = uFarK > .5 ? vec4(q.y * smoothstep(1., .1, a), 0., 0., 1.) : vec4(d, b, 0., 1.); }`, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.mClr = M({ fragmentShader: 'void main(){ gl_FragColor = vec4(0.); }' }); this.tm = new THREE.Mesh(g, this.mDraw); this.tm.frustumCulled = false; this.ts = new THREE.Scene(); this.ts.add(this.tm); this.stamps = []; this.tW = [null, null];
  }
  clearTrails() { const r = this.r, a = r.getClearAlpha(), c = r.getClearColor(new THREE.Color()); r.setClearColor(0, 0); for (const t of [this.tn, this.tf]) { r.setRenderTarget(t); r.clear(); } r.setRenderTarget(null); r.setClearColor(c, a); this.tW = [null, null]; this.stamps.length = 0; }
  /** quad from a to b; half = half width incl. berm */
  stamp(ax, az, bx, bz, half, depth, bias, berm, nx, nz) { if (this.stamps.length < this.tMax) this.stamps.push([ax, az, bx, bz, half, depth, bias, berm, nx, nz]); }
  _quads(list) { let n = 0; const P = this.tp, C = this.tc, Q = this.tq; for (const s of list) { const [ax, az, bx, bz, h, d, bi, be] = s; let nx = s[8], nz = s[9]; if (nx === undefined) { const l = Math.hypot(bx - ax, bz - az) || 1; nx = -(bz - az) / l; nz = (bx - ax) / l; } const v = [[ax - nx * h, az - nz * h, -1], [ax + nx * h, az + nz * h, 1], [bx + nx * h, bz + nz * h, 1], [ax - nx * h, az - nz * h, -1], [bx + nx * h, bz + nz * h, 1], [bx - nx * h, bz - nz * h, -1]]; for (const p of v) { P[n * 2] = p[0]; P[n * 2 + 1] = p[1]; C[n * 2] = (ax + bx) / 2; C[n * 2 + 1] = (az + bz) / 2; Q[n * 4] = p[2]; Q[n * 4 + 1] = d; Q[n * 4 + 2] = bi; Q[n * 4 + 3] = be; n++; } } for (const k of ['aP', 'aC', 'aQ']) this.tg.attributes[k].needsUpdate = true; this.tg.setDrawRange(0, n); }
  updateTrails(x, z) {
    const r = this.r, ac = r.autoClear; r.autoClear = false; const T = [this.tn, this.tf], S = [40, 400]; U.uTrailC.value.set(x, z, S[0], S[1]);
    for (let k = 0; k < 2; k++) { const s = S[k], w = this.tW[k]; this.tu.uS.value = s; this.tu.uFarK.value = k; const px = s / 1024, X = Math.round(x / px) * px, Z = Math.round(z / px) * px; r.setRenderTarget(T[k]);
      if (w && (w[0] !== X || w[1] !== Z)) { const L = []; const dx = X - w[0], dz = Z - w[1], h = s / 2; if (Math.abs(dx) > h || Math.abs(dz) > h) L.push([X - h, Z, X + h, Z, h, 0, 0, 0, 0, 1]); else { if (dx) { const a = dx > 0 ? w[0] + h : X - h, b = dx > 0 ? X + h : w[0] - h; L.push([a, Z, b, Z, h, 0, 0, 0, 0, 1]); } if (dz) { const a = dz > 0 ? w[1] + h : Z - h, b = dz > 0 ? Z + h : w[1] - h; L.push([X, a, X, b, h, 0, 0, 0, 1, 0]); } } this._quads(L); this.tm.material = this.mClr; r.render(this.ts, this.oc); }
      this.tW[k] = [X, Z]; if (this.stamps.length) { this._quads(k ? this.stamps.map(q => [q[0], q[1], q[2], q[3], Math.max(.55, q[4] * 1.3), q[5] * .8, 0, 0, q[8], q[9]]) : this.stamps); this.tm.material = this.mDraw; r.render(this.ts, this.oc); } }
    this.stamps.length = 0; r.setRenderTarget(null); r.autoClear = ac;
  }
}


