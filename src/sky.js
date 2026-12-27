// Physically based sky: single scattering (Rayleigh + Mie + ozone) marched once per time of day into a cube map.
import * as THREE from 'three';
import { U, NOISE, Pass } from './shared.js';

export const TIMES = {
  dawn:   { name: 'First light', key: -.48, pre: .72, dust: 1, el: 10, az: -50, haze: 5e-5, valley: 1, cirrus: .75, exposure: 0.66, sun: 1, wind: 2.5, temp: -14, tone: [1.035, .995, .975] },
  noon:   { name: 'Bluebird', key: -.41, pre: .58, dust: .75, el: 17, az: -38, haze: 3.0e-5, valley: .55, cirrus: .35, exposure: 0.4, sun: 1, wind: 2, temp: -6, tone: [.995, 1.0, 1.01] },
  golden: { name: 'Golden hour', pre: .68, dust: 1.25, el: 12, az: 46, haze: 8e-5, valley: 1, cirrus: .9, exposure: 0.66, sun: 1, wind: 3, temp: -9, tone: [1.085, .985, .885] },
  storm:  { name: 'Whiteout', pre: .8, dust: 0, el: 24, az: 30, haze: 9e-5, valley: 1, cirrus: 1, exposure: 0.8, sun: .10, storm: 1, wind: 13, temp: -17, tone: [.95, 1, 1.05] },
};
const R = THREE.MathUtils.degToRad, lerp = THREE.MathUtils.lerp;

const SKY = /* glsl */`
uniform vec3 uSunDir; uniform float uCirrus, uStorm, uSunK, uObs; varying vec3 vD;
${NOISE}
const vec3 bR = vec3(5.8e-6, 13.5e-6, 33.1e-6), bO = vec3(.65e-6, 1.88e-6, .085e-6); const float bM = 5.5e-6, Re = 6360e3, Ra = 6420e3;
float hit(vec3 o, vec3 d, float r) { float b = dot(o, d), c = dot(o, o) - r * r, q = b * b - c; return q < 0. ? -1. : -b + sqrt(q); }
vec3 dens(float h) { return vec3(exp(-h / 8000.), exp(-h / 1200.), max(0., 1. - abs(h - 25000.) / 15000.)); }
vec3 od(vec3 o, vec3 d) { float L = hit(o, d, Ra) / 10.; vec3 s = vec3(0); for (int i = 0; i < 10; i++) s += dens(length(o + d * L * (float(i) + .5)) - Re) * L; return s; }
vec3 ext(vec3 t) { return exp(-(bR * t.x + bM * 1.1 * t.y + bO * t.z)); }
vec3 sky(vec3 d) {
  vec3 o = vec3(0, Re + uObs, 0); if (d.y < -.01) d = vec3(d.x + 1e-4, -.01 * length(d.xz + 1e-4), d.z); d = normalize(d); float L = hit(o, d, Ra), mu = dot(d, uSunDir); vec3 acc = vec3(0), ms = vec3(0), sR = vec3(0), sM = vec3(0); float p = 0.;
  for (int i = 0; i < 32; i++) { float t1 = L * pow((float(i) + 1.) / 32., 2.), dt = t1 - p; vec3 x = o + d * (p + dt * .5); p = t1; float h = length(x) - Re; vec3 dn = dens(h) * dt; acc += dn; vec3 T = ext(acc + od(x, uSunDir)); sR += T * dn.x; sM += T * dn.y; ms += ext(acc) * dn.x; }
  float g = .78, pr = .0597 * (1. + mu * mu), pm = .1194 * (1. - g * g) * (1. + mu * mu) / ((2. + g * g) * pow(1. + g * g - 2. * g * mu, 1.5));
  vec3 sunT = ext(od(o, uSunDir));
  return 22. * (sR * bR * pr + sM * bM * pm + ms * bR * .010 * (sunT * .7 + .3) * (.3 + uSunDir.y));
}
void main() {
  vec3 d = normalize(vD), col = sky(d); float mu = max(dot(d, uSunDir), 0.); vec3 sunT = ext(od(vec3(0, Re + uObs, 0), uSunDir)) * 22.;
  if (d.y > 0.) { // cirrus, two sheets with domain warp
    vec2 p = d.xz / (d.y + .10) * 1.15; vec2 w = vec2(fbm(p * .7 + 3.), fbm(p * .7 + 9.)); vec2 q = p * mat2(.86, .5, -.5, .86) * vec2(.55, 2.1) + w * 1.9;
    float c = smoothstep(.50, .92, fbm(q) * .72 + fbm(p * .45 + 20.) * .48) * smoothstep(.0, .16, d.y) * uCirrus; float c2 = smoothstep(.55, .85, fbm(p * 3.1 + w * 2.)) * smoothstep(.45, .7, fbm(p * .6 + 40.)) * .5 * uCirrus * smoothstep(.02, .2, d.y);
    c = clamp(c + c2, 0., 1.); float fwd = .22 + 1.0 * pow(mu, 5.) + 2.2 * pow(mu, 60.); vec3 cc = sunT * .075 * fwd + sky(vec3(d.x, .7, d.z)) * 1.1; col = mix(col, cc, c * .72);
  }
  if (uStorm > 0.) { float n = fbm(d.xz / (abs(d.y) + .35) * 1.6); vec3 g = vec3(.50, .55, .62) * (.62 + .34 * n + .5 * pow(mu, 4.)) * (.75 + .45 * smoothstep(-.1, .7, d.y)); col = mix(col, g, .97 * uStorm); }
  if (d.y < 0.) { vec3 up = sky(vec3(d.x * .2, 1., d.z * .2)); vec3 snow = .82 * (sunT * uSunK * max(uSunDir.y, 0.) * .318 * .9 + up * 1.05); snow = mix(snow, vec3(.42, .46, .52), uStorm); col = mix(col, snow, smoothstep(0., -.12, d.y)); }
  gl_FragColor = vec4(col, 1.);
}`;

export class Sky {
  constructor(renderer, scene) {
    this.r = renderer; this.scene = scene; this.pm = new THREE.PMREMGenerator(renderer);
    this.rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cc = new THREE.CubeCamera(.1, 10, this.rt); this.u = { uSunDir: U.uSunDir, uCirrus: { value: .5 }, uStorm: { value: 0 }, uSunK: { value: 1 }, uObs: { value: 2600 } };
    const vs = 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
    this.s = new THREE.Scene(); this.s.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: vs, fragmentShader: SKY, uniforms: this.u, depthWrite: false })));
    this.disc = { value: 1 };
    this.dome = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uSkyCube: U.uSkyCube, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uDisc: this.disc, uDust: U.uDust, uPow: U.uPow },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `uniform samplerCube uSkyCube; uniform vec3 uSunDir, uSunCol; uniform float uDisc, uDust; uniform vec4 uPow; varying vec3 vD;
        void main(){ vec3 d = normalize(vD); vec3 c = textureLod(uSkyCube, vec3(d.x, max(d.y, .012), d.z), 0.).rgb; float a = acos(clamp(dot(d, uSunDir), -1., 1.));
        c += uSunCol * uDisc * (14. * smoothstep(.0085, .0065, a) + .10 * exp(-a * 26.) + .03 * exp(-a * 7.) + .020 * uDust * 3850. * exp(-a * 3.4)); gl_FragColor = vec4(mix(uPow.rgb, c, exp(-uPow.w * min(230., 45. / max(normalize(vD).y, .001)))), 1.); }` }));
    this.dome.frustumCulled = false; this.dome.renderOrder = 3; scene.add(this.dome);
  }
  set(key) {
    const t = this.t = TIMES[key], el = R(t.el), az = R(t.az), st = t.storm || 0;           // azimuth 0 = straight down the hill
    U.uSunDir.value.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.u.uCirrus.value = t.cirrus; this.u.uStorm.value = st; this.u.uSunK.value = t.sun; this.disc.value = st ? 0 : 1; this.u.uObs.value = U.uAlt.value ? Math.max(2600, U.uAlt.value + 1500) : 2600;
    // sun colour after the atmosphere (matches the shader's extinction)
    const m = 1 / (Math.sin(el) + .15 * Math.pow(t.el + 3.885, -1.253)) * .74, T = [5.8e-6, 13.5e-6, 33.1e-6].map((b, i) => Math.exp(-(b * 8000 * m + 5.5e-6 * 1200 * m * .6 + [.65e-6, 1.88e-6, .085e-6][i] * 15000 * m)));
    U.uSunCol.value.set(...T).multiplyScalar(19 * t.sun);
    U.uHaze.value.set(t.haze, U.uAlt.value ? 500 : 1700, 1400, st * 3.4e-3); U.uValley.value.set(U.uAlt.value ? 0 : 7e-3 * t.valley, /* the real mountains go far below the home valley, which lies under cloud */ 1480, 60, st ? .9 : 1.12); U.uDust.value = 2.6e-4 * t.dust;
    this.cc.update(this.r, this.s); U.uSkyCube.value = this.rt.texture;
    // the same sky as nine numbers for everything matte
    if (!this.shP) { this.shT = new THREE.WebGLRenderTarget(9, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }); this.shP = new Pass(`uniform samplerCube uSkyCube; void main(){ int k = int(gl_FragCoord.x); vec3 s = vec3(0.); for (int i = 0; i < 384; i++) { float y = 1. - (float(i) + .5) / 192., r = sqrt(1. - y * y), a = float(i) * 2.399963; vec3 d = vec3(cos(a) * r, y, sin(a) * r);
      float b = k == 0 ? .079577 : k == 1 ? .159155 * d.y : k == 2 ? .159155 * d.z : k == 3 ? .159155 * d.x : k == 4 ? .298415 * d.x * d.y : k == 5 ? .298415 * d.y * d.z : k == 6 ? .298415 * d.x * d.z : k == 7 ? .024868 * (3. * d.z * d.z - 1.) : .074604 * (d.x * d.x - d.y * d.y); s += min(textureLod(uSkyCube, d, 6.).rgb, 60.) * b; } gl_FragColor = vec4(s * 12.56637 / 384., 1.); }`, { uSkyCube: U.uSkyCube }); }
    { const b = new Float32Array(36), q = U.uSH.value, k = st ? 1.05 : .54; this.shP.render(this.r, this.shT); this.r.setRenderTarget(null); this.r.readRenderTargetPixels(this.shT, 0, 0, 9, 1, b); if (b[0] > 0 && Number.isFinite(b[0])) q.forEach((v, i) => v.set(b[i * 4], b[i * 4 + 1], b[i * 4 + 2]).multiplyScalar(k)); else { q.forEach(v => v.set(0, 0, 0)); q[0].set(.30, .34, .42).multiplyScalar(k); q[1].set(-.05, .0, .06); } }
    // among white faces a shadow is lit by all the snow around it as well, which takes the ink out of the blue
    if (U.uAlt.value && !st) { const S = U.uSunCol.value, e = U.uSunDir.value.y * .318 * .82, q = U.uSH.value; q.forEach(v => { const l = v.x * .2126 + v.y * .7152 + v.z * .0722; v.set(lerp(v.x, l, .30), lerp(v.y, l, .30), lerp(v.z, l, .30)); }); q[0].x += S.x * e * .13; q[0].y += S.y * e * .13; q[0].z += S.z * e * .13; }
    if (this.env) this.env.dispose(); this.env = this.pm.fromCubemap(this.rt.texture); this.scene.environment = this.env.texture; this.scene.environmentIntensity = st ? 1.05 : .54;
    // camera white balance: judged on sunlit snow, then leaned towards the mood of the hour
    const c = U.uSunCol.value, sk = st ? [.50, .55, .62] : [.15, .23, .36], e = [c.x, c.y, c.z].map((v, i) => v * Math.max(.05, U.uSunDir.value.y) * .318 + sk[i]), l = e[0] * .2126 + e[1] * .7152 + e[2] * .0722, w = e.map((v, i) => (t.tone[i] * l / v)), wl = w[0] * .2126 + w[1] * .7152 + w[2] * .0722; this.wb = w.map(v => v / wl);
    return t;
  }
}
