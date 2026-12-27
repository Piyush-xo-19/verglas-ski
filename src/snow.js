// Snow seen from close by. Two square tiles are made once, when the game starts, on the graphics card itself, so nothing has to be downloaded:
// A, 5 m wide: wind crust, lumps and loose clods. B, 44 m wide: the bumps of a skied slope with the tracks of everybody who came by earlier.
// Each holds in rg the slope, in b the height and in a: how high a spot stands above its surroundings (A), how much it was scraped smooth (B).
import * as THREE from 'three';
import { Pass, U } from './shared.js';
import { PEAK } from './mountains.js';

const GEN = /* glsl */`
float h1(ivec2 i, int s) { uint n = uint(i.x) * 1597334673u ^ uint(i.y) * 3812015801u ^ uint(s) * 2798796415u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; n *= 3266489917u; n ^= n >> 16; return float(n) / 4294967296.; }
ivec2 md(ivec2 i, ivec2 n) { return ((i % n) + n) % n; }
vec2 g2(ivec2 i, ivec2 n, int s) { float a = h1(md(i, n), s) * 6.2831853; return vec2(cos(a), sin(a)); }
// gradient noise that repeats after n cells
float G(vec2 u, ivec2 n, int s) { vec2 p = u * vec2(n), i = floor(p), f = p - i, w = f * f * f * (f * (f * 6. - 15.) + 10.); ivec2 a = ivec2(i); return 1.4 * mix(mix(dot(g2(a, n, s), f), dot(g2(a + ivec2(1, 0), n, s), f - vec2(1., 0.)), w.x), mix(dot(g2(a + ivec2(0, 1), n, s), f - vec2(0., 1.)), dot(g2(a + ivec2(1, 1), n, s), f - vec2(1., 1.)), w.x), w.y); }
float G(vec2 u, int n, int s) { return G(u, ivec2(n), s); }
// loose lumps, more of them in some places than in others
float clods(vec2 u, int n, int s, float cov, float rm) { vec2 p = u * float(n), i = floor(p); float h = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 c = ivec2(i) + ivec2(x, y), k = md(c, ivec2(n)); float cl = smoothstep(-.05, .42, G((vec2(k) + .5) / float(n), 4, 77) + .25 * G((vec2(k) + .5) / float(n), 9, 78)); if (h1(k, s) > cov * cl) continue;
  float R = rm * mix(.30, 1., pow(h1(k, s + 3), 2.2)); vec2 d = p - (vec2(c) + .5 + (vec2(h1(k, s + 1), h1(k, s + 2)) - .5) * .55); float a = atan(d.y, d.x) + h1(k, s + 4) * 6.28, q = length(d) * (1. + .16 * cos(a * 3.) + .10 * cos(a * 5. + 1.)) / R; if (q < 1.) h = max(h, R * sqrt(1. - q * q) * (.72 + .28 * cos(a + q * 2.))); } return h / float(n); }`;
const NEAR = GEN + /* glsl */`
void main(){ vec2 u = vUv, w = u + .030 * vec2(G(u, 4, 1), G(u, 4, 2)); float h = .017 * G(u, 3, 3) + .010 * G(w, 7, 4) + .0060 * G(w, 15, 5) + .0036 * G(u, 31, 6) + .0020 * G(u, 63, 7) + .0011 * G(u, 127, 8) + .0005 * G(u, 255, 9);
  // crust that the wind has cut: long low ridges, broken off steeply on one side
  float r = 1. - abs(G(w, ivec2(17, 6), 10)), g = smoothstep(-.1, .5, G(u, 3, 11)); h += (.011 * pow(r, 5.) + .006 * pow(1. - abs(G(w + .013, ivec2(37, 13), 12)), 4.)) * g;
  float c = max(clods(w, 30, 20, .62, .40) * 5., clods(u + .003 * G(u, 40, 30), 72, 40, .50, .42) * 5.); h += c * .62; gl_FragColor = vec4(h, 0., 0., 1.); }`;
const FAR = GEN + /* glsl */`
const float S = 44.;
void main(){ vec2 u = vUv, w = u + .012 * vec2(G(u, 5, 1), G(u, 5, 2)); float h = .085 * G(w, 6, 3) + .050 * G(w, 13, 4) + .026 * G(w, 27, 5) + .012 * G(w, 55, 6) + .0055 * G(u, 111, 7) + .0025 * G(u, 223, 8), sm = 0.;
  { float r = 1. - abs(G(w, ivec2(19, 8), 9)); h += .030 * pow(r, 4.) * smoothstep(-.1, .5, G(u, 4, 10)); }
  // turns somebody skidded: a wide shallow scrape with the snow pushed up on its outside
  for (int i = 0; i < 7; i++) { ivec2 k = ivec2(i, 3); float n = 1. + floor(h1(k, 1) * 3.), ph = h1(k, 2), A = (.8 + 2.6 * h1(k, 3)) / n / S * 1.6, a = 6.2831853 * (n * u.y + ph), x = h1(k, 4) + A * sin(a), sl = A * n * 6.2831853 * cos(a), d = (fract(u.x - x + .5) - .5) * S / sqrt(1. + sl * sl), o = d * sign(sin(a)), b = smoothstep(.35, .95, abs(sin(a))) * smoothstep(-.35, .15, G(vec2(u.y, h1(k, 5)), 9, 30 + i) + .25);
    float in_ = smoothstep(.62, .30, abs(d + .04 * G(u, 60, 60 + i))); h += b * (-.034 * in_ + .050 * exp(-pow((o - .66) / .15, 2.)) * (.75 + .5 * G(u, 90, 50 + i))); sm = max(sm, b * in_); }
  // tracks: two grooves each, deeper on the outside of a turn
  for (int i = 0; i < 24; i++) { ivec2 k = ivec2(i, 0); float n = floor(h1(k, 1) * 5.), ph = h1(k, 2), A = n < 1. ? 0. : (.4 + 2.4 * h1(k, 3)) / n / S * 1.5, a = 6.2831853 * (n * u.y + ph), x = (float((i * 7) % 24) + .5 + 1.3 * (h1(k, 4) - .5)) / 24. + A * sin(a) + .004 * sin(6.2831853 * (u.y * 2. + ph * 3.)), sl = A * n * 6.2831853 * cos(a), d = (fract(u.x - x + .5) - .5) * S / sqrt(1. + sl * sl), t = A > 0. ? sin(a) : 0., dp = .55 + .45 * h1(k, 5), gap = .13 + .05 * h1(k, 6);
    for (int j = -1; j <= 1; j += 2) { float e = abs(d - float(j) * gap), W = .050 + .035 * abs(t), D = dp * (.030 + .016 * float(j) * t); h += -D * smoothstep(W + .030, W - .025, e) + D * .42 * exp(-pow((e - W - .055) / .036, 2.)); } }
  gl_FragColor = vec4(h, sm, 0., 1.); }`;
// the same tile on a real mountain, where nobody has skied: crust in long low ridges with the wind (u runs with it), broken off steeply, ripples between them, slabs that have slid a little
const WILD = GEN + /* glsl */`
void main(){ vec2 u = vUv, w = u + .016 * vec2(G(u, 5, 1), G(u, 5, 2)); float h = .10 * G(w, 5, 3) + .055 * G(w, 12, 4) + .024 * G(w, 27, 5) + .010 * G(w, 57, 6) + .0050 * G(u, 111, 7) + .0025 * G(u, 223, 8);
  float g = smoothstep(-.25, .35, G(u, 3, 10)), a = 1. - abs(G(w, ivec2(6, 21), 9)), b = 1. - abs(G(w + .02 * G(u, 9, 12), ivec2(13, 44), 13)); h += g * (.075 * pow(a, 6.) + .030 * pow(b, 5.));
  float e = G(w + .02 * G(u, 17, 21), ivec2(7, 17), 20); h += .045 * smoothstep(.02, .07, e) * (1. - g * .5) + .03 * smoothstep(-.02, .02, G(w, ivec2(11, 25), 22)); h += .003 * sin(6.2831853 * (70. * u.x + 6. * G(u, 7, 31))) * smoothstep(.1, .5, G(u, 5, 32));
  gl_FragColor = vec4(h, 0., 0., 1.); }`;
/** width of the tiles in metres and how their bytes turn back into slope and height; the last: which part of the height range lies below zero */
export const TILE = { a: 5, b: 44, sa: 1.6, sb: .9, ha: .11, hb: .42 };
export function snowTiles(r, n = 1024) {
  const H = new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const fin = new Pass(`uniform sampler2D h; uniform vec4 k; void main(){ float q = 1. / ${n}.; vec4 c = texture2D(h, vUv); vec2 s = vec2(textureLod(h, vUv + vec2(q, 0.), 0.).r - textureLod(h, vUv - vec2(q, 0.), 0.).r, textureLod(h, vUv + vec2(0., q), 0.).r - textureLod(h, vUv - vec2(0., q), 0.).r) / (2. * q * k.x); float c0 = textureLod(h, vUv, 0.).r, up = c0 - (textureLod(h, vUv, 4.).r + textureLod(h, vUv, 5.5).r) * .5; gl_FragColor = vec4(s / k.y * .5 + .5, c0 / k.z + .4, k.w > .5 ? c.g : clamp(.5 + up * 22., 0., 1.)); }`, { h: { value: H.texture }, k: { value: new THREE.Vector4() } });
  const o = [[NEAR, TILE.a, TILE.sa, TILE.ha, 0], [PEAK ? WILD : FAR, TILE.b, TILE.sb, TILE.hb, 1]].map(([f, ...k]) => { const p = new Pass(f), t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); t.texture.anisotropy = 2; p.render(r, H); fin.u.k.value.set(...k); fin.render(r, t); p.m.dispose(); return t; });
  H.dispose(); fin.m.dispose(); r.setRenderTarget(null); U.uSnowA.value = o[0].texture; U.uSnowB.value = o[1].texture; return o;
}
