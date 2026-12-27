// Uniforms and GLSL shared by every material in the game, so that snow, rock, trees and skier all sit in the same air and light.
import * as THREE from 'three';
import { FW, FH } from './mountains.js';

export const PLAY = { x0: -FW / 2, z0: 0, w: FW, h: FH };   // 2048 by 4096 m at home; each real mountain has its own
const v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
export const U = {
  uTime: { value: 0 }, uSunDir: v3(0, 1, 0), uSunCol: v3(1, 1, 1), uSkyCube: { value: null },
  uShade: { value: null }, uDust: { value: 0 }, uSnowA: { value: null }, uSnowB: { value: null }, uTreeShade: { value: null }, uH: { value: null }, uMask: { value: null }, uFar: { value: null }, uFarN: { value: null }, uFarM: { value: null }, uNoise: { value: null },
  uHaze: { value: new THREE.Vector4(5.5e-5, 1700, 1400, 0) },     // density, base height, scale height, extra uniform fog
  uValley: { value: new THREE.Vector4(6e-3, 1500, 55, 1) },       // valley cloud: density, top, softness, brightness
  uPow: { value: new THREE.Vector4(1, 1, 1, 0) },                   // powder thrown into the air by an avalanche: its colour, and how much of it
  uWind: { value: new THREE.Vector2(3, 1) }, uFocus: v3(), uShadowR: { value: 50 },
  uTrailN: { value: null }, uTrailF: { value: null }, uTrailC: { value: new THREE.Vector4(0, 0, 40, 400) }, uSnowfall: { value: 0 }, uAlt: { value: 0 }, uDet: { value: null }, uGust: { value: new THREE.Vector2(1, 0) }, uTint: { value: null }, uTone: v3(.2, .18, .15), uFarK: { value: null }, uFrame: { value: 0 }, uPix: { value: 1 }, uThin: v3(1, 1, 0), uSH: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
};

export const AIR = /* glsl */`
uniform samplerCube uSkyCube; uniform vec3 uSunDir, uSunCol; uniform vec4 uHaze, uValley, uPow; uniform float uDust;
float layerTau(float beta, float base, float scale, float y0, float dy, float d) {
  float k = dy / scale; float a = beta * exp(-clamp((y0 - base) / scale, -6., 30.)) * d;
  return a * (abs(k) < 1e-3 ? 1. : (1. - exp(-clamp(k, -9., 30.))) / k);
}
vec3 applyAir(vec3 col, vec3 rel) {
  float d = length(rel); vec3 dir = rel / max(d, 1e-4);
  float t1 = layerTau(uHaze.x, uHaze.y, uHaze.z, cameraPosition.y, rel.y, d), tw = uHaze.w * d;   // air reddens what is far away, falling snow only greys it
  float t2 = min(layerTau(uValley.x, uValley.y, uValley.z, cameraPosition.y, rel.y, d), 40.);
  vec3 T1 = exp(-t1 * vec3(.62, 1., 1.55) - tw); t1 += tw;
  vec3 inS = textureLod(uSkyCube, vec3(dir.x, max(dir.y, .025), dir.z), 5.).rgb;
  float mu = max(dot(dir, uSunDir), 0.); 
  col = mix(inS, col, T1);
  { float m4 = mu * mu; m4 *= m4; float t3 = uDust * d / (1. + d * 4.5e-4); col = col * (1. - .30 * min(t3, 1.)) + uSunCol * t3 * (.012 + .10 * m4 + .34 * m4 * m4 * m4 * m4); }   // fine ice in the air lights up towards the sun
  vec3 cloud = (textureLod(uSkyCube, vec3(dir.x * .3, 1., dir.z * .3), 6.).rgb * .9 + uSunCol * (.055 + .16 * pow(mu, 6.))) * uValley.w;
  col = mix(mix(cloud, inS, 1. - exp(-t1 * .8)), col, exp(-t2)); return uPow.w > 0. ? mix(uPow.rgb, col, exp(-uPow.w * min(d, min(230., 45. * d / max(rel.y, .001))))) : col;   /* the powder hangs low and only near by */
}`;

const LOCAL = /* glsl */`
uniform sampler2D uShade, uTreeShade; uniform vec3 uFocus; uniform float uShadowR;
vec2 playUV(vec2 p) { return (p - vec2(${PLAY.x0}., ${PLAY.z0}.)) / vec2(${PLAY.w}., ${PLAY.h}.); }
float bakedSun(vec3 w, float lift) {
  vec2 uv = playUV(w.xz); if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return 1.;
  float s = texture2D(uShade, uv).z; float far = smoothstep(uShadowR * .8, uShadowR * .98, distance(w.xz, uFocus.xz));
  return s * mix(1., texture2D(uTreeShade, uv).r, far * lift);
}`;

/** Matte ground, trees and props: Lambert with the light of the whole sky from nine numbers, instead of reading a filtered sky picture several times per pixel. */
const MATTE = /* glsl */`
uniform vec3 uSH[9]; vec3 skyOn(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * n.x * n.z + uSH[7] * (3. * n.z * n.z - 1.) + uSH[8] * (n.x * n.x - n.y * n.y), 0.); }`, GLOSS = /* glsl */`
{ vec3 V_ = normalize(vViewPosition), L_ = directLight.direction, H_ = normalize(L_ + V_); float nl = clamp(dot(normal, L_), 0., 1.), nv = clamp(dot(normal, V_), 0., 1.) + 1e-3, nh = clamp(dot(normal, H_), 0., 1.), vh = 1. - clamp(dot(V_, H_), 0., 1.), a = roughnessFactor * roughnessFactor, a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  if (nl > 0.) reflectedLight.directSpecular += directLight.color * (nl * a2 / (3.14159 * d * d) * .5 / mix(2. * nl * nv, nl + nv, a) * (.04 + .96 * vh * vh * vh * vh * vh));
  vec4 r_ = roughnessFactor * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float q_ = min(r_.x * r_.x, exp2(-9.28 * nv)) * r_.x + r_.y; vec2 f_g = vec2(-1.04, 1.04) * q_ + r_.zw; reflectedLight.indirectSpecular += textureLod(uSkyCube, transpose(mat3(viewMatrix)) * reflect(-V_, normal), roughnessFactor * 9.5).rgb * (.04 * f_g.x + f_g.y); }`;
export const matte = ({ roughness = .8, ...p }, o = {}) => enhance(new THREE.MeshLambertMaterial(p), { ...o, matte: 1, rough: roughness, key: `m${o.key || ''}${roughness}${o.gloss === 0 ? 'n' : ''}` });

/** patches a built-in material: aerial perspective, baked terrain shadow, optional extra GLSL */
export function enhance(mat, o = {}) {
  mat.onBeforeCompile = sh => {
    for (const k in U) sh.uniforms[k] = U[k];
    for (const k in (o.uniforms || {})) sh.uniforms[k] = o.uniforms[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRel;\n' + (o.vertPars || ''))
      .replace('#include <fog_vertex>', 'vRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n' + (o.vertEnd || ''));
    if (o.vertBegin) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', o.vertBegin);
    if (o.vertNormal) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', o.vertNormal);
    let f = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRel;\n' + AIR + LOCAL + (o.matte ? MATTE : '') + (o.fragPars || ''))
      .replace('#include <fog_fragment>', (o.fragEnd || '') + '\ngl_FragColor.rgb = applyAir(gl_FragColor.rgb, vRel);' + (o.body ? ' gl_FragColor.a = .5;' : ''))
      .replace('#include <lights_fragment_begin>', `vec3 wPos = vRel + cameraPosition; float sunK = ${o.sun || 'bakedSun(wPos, 1.)'};
        ${o.matte ? `float roughnessFactor = ${o.rough.toFixed(3)}; ${o.fragRough || ''}` : ''}
        #include <lights_fragment_begin>
        ${o.matte ? `reflectedLight.indirectDiffuse += skyOn(transpose(mat3(viewMatrix)) * normal) * diffuseColor.rgb; ${o.gloss === 0 ? '' : GLOSS}` : ''}
        ${o.graze ? 'sunK *= smoothstep(.0, .13, dot(normal, directionalLights[0].direction));   /* light that only brushes a face would show the steps of the shadow map */' : ''}
        reflectedLight.directDiffuse *= sunK; reflectedLight.directSpecular *= sunK;\n` + (o.fragLight || ''));
    if (o.fragColor) f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + o.fragColor);
    if (o.fragNormal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + o.fragNormal);
    if (o.matte) f = f.replace('#include <envmap_fragment>', 'outgoingLight += reflectedLight.directSpecular + reflectedLight.indirectSpecular;'); else if (o.fragRough) f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + o.fragRough);
    sh.fragmentShader = f; if (o.hook) o.hook(sh);
  };
  mat.customProgramCacheKey = () => o.key || 'std';
  return mat;
}

/** foliage right in front of the lens, or between the lens and the skier, thins out so that a tree never blocks the view */
export const CLEARVIEW = /* glsl */`{ vec3 fo = uFocus - cameraPosition; float L = length(vRel), k = dot(vRel, fo) / max(dot(fo, fo), .01), v = smoothstep(1.3, 2.3, L); if (k > .0 && k < .95 && dot(fo, fo) > 1.5) v = min(v, smoothstep(.8, 1.35, length(vRel - fo * k))); if (v < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588 * mod(uFrame, 32.), vec2(.06711056, .00583715)))) >= v) discard; }`;

/** a pole thinner than a pixel would come out as a row of dots: it is never drawn thinner than that (up to k times its radius) */
export const THIN = (r, k) => `{ float t_ = clamp(uThin.z * gl_Position.w - ${r}, 0., ${(r * k).toFixed(4)}); gl_Position.xy += normalize(transformedNormal).xy * uThin.xy * t_; }`;

/** depth material for alpha-tested instanced casters is handled by three itself (customDepthMaterial) */
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

/** critically damped spring towards a moving goal */
export class Spring {
  constructor(x = 0, w = 10, z = 1) { this.x = x; this.v = 0; this.w = w; this.z = z; }
  to(g, dt, w = this.w) { const n = Math.max(1, Math.ceil(dt * w / .5)), h = dt / n; for (let i = 0; i < n; i++) { this.v += ((g - this.x) * w * w - 2 * this.z * w * this.v) * h; this.x += this.v * h; } return this.x; }
  set(x) { this.x = x; this.v = 0; return this; }
}

/** full-screen pass helper */
const quadGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
export class Pass {
  constructor(frag, uniforms = {}, o = {}) {
    this.m = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 vUv;\n' + frag, uniforms, depthTest: false, depthWrite: false, ...o });
    this.mesh = new THREE.Mesh(quadGeo, this.m); this.mesh.frustumCulled = false; this.s = new THREE.Scene(); this.s.add(this.mesh); this.u = this.m.uniforms;
  }
  render(r, target) { const a = r.autoClear; r.autoClear = false; r.setRenderTarget(target); r.render(this.s, cam); r.autoClear = a; }
}
export const NOISE = /* glsl */`
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float a = .5, r = 0.; for (int i = 0; i < 6; i++) { r += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7; a *= .5; } return r; }`;
