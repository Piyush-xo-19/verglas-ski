// Modelled things in timber, stone and snow: houses, fences, lamps, obstacles. All share one trim sheet and one material, every kind is drawn as instances at three levels of detail.
import * as THREE from 'three';
import { U, matte } from './shared.js';

/** the file of tools/village.py: a JSON head, then corners and triangles of every model at every level */
export function unpackKit(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset), n = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + n))), base = 4 + n, cut = (o, b) => u8.slice(base + o, base + o + b).buffer;
  for (const k in head) { const h = head[k], S = new THREE.Sphere(new THREE.Vector3(...h.min.map((a, i) => (a + h.max[i]) / 2)), Math.hypot(...h.min.map((a, i) => h.max[i] - a)) / 2); h.r = S.radius; h.geo = h.lod.map(([o, v, t]) => {
    const g = new THREE.BufferGeometry(), q = new Int16Array(cut(o, v * 8)), p = new Float32Array(v * 3); for (let i = 0; i < v; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = q[i * 4 + c] / 256;
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(cut(o + v * 8, v * 4)), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(cut(o + v * 12, v * 4)), 2, true)); g.setAttribute('aK', new THREE.BufferAttribute(new Uint8Array(cut(o + v * 16, v * 4)), 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(cut(o + v * 20, t * 2)), 1)); g.boundingSphere = S; return g; }); }
  return head;
}

export const uLit = { value: .3 };   // how brightly lamps and windows burn at this hour
/** snow as seen from close up, for everything that is not the ground. n: normal, w: point in the world; gives back the bent normal, h: how high the grain stands */
export const CRUST = /* glsl */`
vec3 crust(vec3 w, vec3 n, float k, out float h) {
  vec3 b = pow(abs(n), vec3(3.)); b /= b.x + b.y + b.z; vec4 x = texture2D(uNoise, w.zy * .43), y = texture2D(uNoise, w.xz * .43), z = texture2D(uNoise, w.xy * .43), x2 = texture2D(uNoise, w.zy * 1.9), y2 = texture2D(uNoise, w.xz * 1.9), z2 = texture2D(uNoise, w.xy * 1.9);
  h = dot(b, vec3(x.b, y.b, z.b)) * .65 + dot(b, vec3(x2.b, y2.b, z2.b)) * .35; vec2 ax = x.rg + x2.rg - 1., ay = y.rg + y2.rg - 1., az = z.rg + z2.rg - 1.;
  return normalize(n - (vec3(0., ax.g, ax.r) * b.x + vec3(ay.r, 0., ay.g) * b.y + vec3(az.r, az.g, 0.) * b.z) * k);
}`;
/** light goes a little way into snow and comes out again next door: soft edges to the shade, a cool glow. sn: how much of the surface is snow */
export const GLOW = sn => `{ vec3 sl = directLight.color * sunK; float nl = dot(nW_, uSunDir); reflectedLight.directDiffuse += ${sn} * sl * diffuseColor.rgb * .318 * (max(0., (nl + .30) / 1.30) - max(0., nl)) * vec3(.38, .50, .64); }`;

/** loose: for pieces that move, which must not take their tint from where they are */
export function kitMaterial(col, nrm, loose = false) {
  for (const t of [col, nrm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; } col.colorSpace = THREE.SRGBColorSpace; col.repeat.set(65535 / 16384, 65535 / 16384);
  return matte({ map: col }, { key: loose ? 'kitl' : 'kit', gloss: 0, graze: 1, sun: 'bakedSun(wPos, 0.)', uniforms: { uTrimN: { value: nrm }, uLit },
    vertPars: 'attribute vec4 aK; varying vec4 vK; varying vec3 vNw; varying vec2 vL;', vertBegin: 'vec3 transformed = position; vK = aK; vNw = normalize(mat3(instanceMatrix) * normal); ' + (loose ? 'vL = vec2(-9., fract(sin(float(gl_InstanceID) * 12.9898) * 4375.85453));' : 'vL = vec2(position.y, fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 4375.85453));'),
    fragPars: 'varying vec4 vK; varying vec3 vNw; varying vec2 vL; uniform sampler2D uTrimN, uNoise; uniform float uLit; vec3 nW_; vec4 tq_; float sn_, wp_, ic_;',
    fragColor: `{ vec3 w = vRel + cameraPosition, N = normalize(vNw), dx = dFdx(vRel), dy = dFdy(vRel); vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv); tq_ = texture2D(uTrimN, vMapUv); vec4 q = texture2D(uNoise, w.xz * .31), g = texture2D(uNoise, vec2(w.x + w.z, w.y) * .23); float kd = vK.z * 4.; sn_ = step(.5, kd) * step(kd, 1.5); ic_ = step(1.5, kd);
      if (sn_ > .5) nW_ = normalize(N - vec3(q.r - .5, 0., q.g - .5) * .55 - vec3(0., g.g - .5, 0.) * .25);
      else { vec3 r1 = cross(dy, N), r2 = cross(N, dx), T = r1 * ux.x + r2 * uy.x, B = r1 * ux.y + r2 * uy.y; vec2 m = tq_.xy * 2. - 1.; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12)); nW_ = normalize((T * m.x - B * m.y) * k + N * sqrt(max(.05, 1. - dot(m, m)))); }
      // every house has weathered in its own way; snow settles on whatever faces the sky, and the wind packs it on the lower logs
      diffuseColor.rgb *= vK.y * 2. * mix(vec3(.82, .86, .92), vec3(1.16, 1.06, .94), vL.y); wp_ = smoothstep(.10, .17, tq_.b); float lie = smoothstep(.55, .85, nW_.y + (q.b - .5) * .4) * smoothstep(.40, .75, vK.x), stuck = smoothstep(.60, .72, g.b * .62 + q.a * .18 + .42 * exp(-max(vL.x, 0.) * 1.5)) * (1. - wp_) * step(-.5, vL.x) * vK.w; if (kd < .5) sn_ = max(lie, stuck * .85);
      if (ic_ > .5) { float th = w.x * .83 + w.z * .56; vec4 a = texture2D(uNoise, vec2(th * .42, w.y * .055)), b = texture2D(uNoise, vec2(th * 1.7 + 3., w.y * .16)), c = texture2D(uNoise, w.xy * .8 + w.z * .53); float run = a.b * .55 + b.b * .45, cl = smoothstep(.38, .66, run);
        nW_ = normalize(nW_ + vec3((a.r - .5) * .7 + (b.r - .5) * .55 + (c.r - .5) * .22, (c.g - .5) * .16, (a.g - .5) * .7 + (b.g - .5) * .55)); diffuseColor.rgb = mix(vec3(.43, .575, .665), vec3(.83, .88, .905), cl) * mix(vec3(.84, .94, 1.), vec3(1.), vK.x); sn_ = smoothstep(.60, .85, N.y + (q.b - .5) * .6) * smoothstep(.25, .55, vK.x); }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.885, .910, .945) - (q.b - .5) * .06, sn_); }`,
    fragNormal: 'normal = normalize(mat3(viewMatrix) * nW_);',
    fragLight: `{ float ao = vK.x; reflectedLight.indirectDiffuse *= mix(.20, 1., ao); reflectedLight.directDiffuse *= smoothstep(-.1, .45, ao); ${GLOW('sn_ * ao')}
      if (wp_ > .01) { vec3 V = normalize(vRel), R = reflect(V, nW_); float lit = smoothstep(.32, .95, tq_.b), f = .05 + .95 * pow(1. - max(dot(-V, nW_), 0.), 5.), pane = fract(sin(dot(floor(vec3(vMapUv * vec2(8., 16.), vL.y * 40.)), vec3(12.99, 78.23, 37.7))) * 437.585);
        reflectedLight.indirectSpecular += wp_ * (1. - sn_) * (textureLod(uSkyCube, vec3(R.x, max(R.y, .02), R.z), 1.5).rgb * f + directLight.color * sunK * .9 * pow(max(dot(R, uSunDir), 0.), 900.)); totalEmissiveRadiance += lit * (1. - sn_) * vec3(1., .56, .20) * uLit * (.45 + .9 * pane); }
      // ice: the sky and the sun lie on it, and what light comes from behind shines through, blue
      if (ic_ > .5) { vec3 V = normalize(vRel), R = reflect(V, nW_), sl = directLight.color * sunK; float f = .03 + .75 * pow(1. - max(dot(-V, nW_), 0.), 5.), k = 1. - sn_; reflectedLight.indirectSpecular += k * ao * textureLod(uSkyCube, vec3(R.x, max(R.y, .02), R.z), 2.5).rgb * f; reflectedLight.directSpecular += k * sl * (.9 * pow(max(dot(R, uSunDir), 0.), 220.) + .10 * pow(max(dot(R, uSunDir), 0.), 24.)); float mu = max(dot(V, uSunDir), 0.), thin = 1. - .6 * abs(dot(V, normalize(vNw))); reflectedLight.directDiffuse += k * uSunCol * sunK * .318 * vec3(.40, .50, .53) * (.16 + .95 * mu * mu) * thin * mix(.45, 1., ao) * (.6 + .4 * diffuseColor.g); } }` });
}

export class Kit {
  constructor(scene, models, mat) { this.scene = scene; this.M = models; this.mat = mat; this.q = 1; this.T = {}; this.ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); }
  /** o: { x, z, y, ry (turn), s (size), m (or the whole matrix), group } */
  put(type, o) { const t = this.T[type] ||= { L: [], M: null }; o.m ||= new THREE.Matrix4().makeRotationY(o.ry || 0).scale(new THREE.Vector3(1, 1, 1).multiplyScalar(o.s || 1)).setPosition(o.x, o.y, o.z); o.type = type; o.on ??= true; o.r = this.M[type].r * (o.s || 1); o.c = this.M[type].geo[0].boundingSphere.center.clone().applyMatrix4(o.m); t.L.push(o); return o; }
  build(far = {}) { for (const k in this.T) { const t = this.T[k], g = this.M[k].geo, n = t.L.length; if (t.M && t.n >= n) continue; if (t.M) for (const m of [...t.M, t.S]) { this.scene.remove(m); m.dispose(); } t.n = n; t.far = far[k] ?? t.far ?? Infinity; const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.visible = false; m.frustumCulled = false; this.scene.add(m); return m; }; t.M = g.map(q => { const m = mk(q, this.mat); m.receiveShadow = true; return m; }); t.S = mk(g[1], this.ghost); t.S.castShadow = true; t.id = ['', '', '', '']; } }
  /** fr: what the camera sees, f: centre of the sharp shadows */
  update(cam, fr, f) {
    const p = cam.position, D = U.uSunDir.value, h = Math.hypot(D.x, D.z), sx = D.x / h, sz = D.z / h, R = U.uShadowR.value, B = this._b ||= new THREE.Sphere();
    for (const k in this.T) { const t = this.T[k]; if (!t.M) continue; const r = this.M[k].r, d0 = (15 + r * 1.75) * this.q, d1 = (48 + r * 8.5) * this.q, L = [[], [], [], []]; t.L.forEach((o, i) => {
      if (!o.on) return; const d = o.c.distanceTo(p) - o.r * .6; if (d < t.far) { B.center.copy(o.c); B.radius = o.r; if (fr.intersectsSphere(B)) L[d < d0 ? 0 : d < d1 ? 1 : 2].push(i); }
      const dx = o.c.x - f.x, dz = o.c.z - f.z, u = Math.max(0, Math.min(dx * sx + dz * sz, o.r * 2 / Math.max(.12, D.y / h))); if ((dx - sx * u) ** 2 + (dz - sz * u) ** 2 < (R * 1.2 + o.r) ** 2) L[3].push(i); });
      for (let l = 0; l < 4; l++) { const m = l < 3 ? t.M[l] : t.S, id = L[l].join(); if (id !== t.id[l] || t.dirty) { t.id[l] = id; L[l].forEach((i, j) => m.setMatrixAt(j, t.L[i].m)); m.count = L[l].length; m.visible = m.count > 0; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; } } t.dirty = false; }
  }
}
