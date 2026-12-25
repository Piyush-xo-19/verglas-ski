// What makes the village look lived in: smoke over the chimneys, light around lanterns, strings of pennants and bulbs across the streets, its name on the gates, people who watch.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { U, AIR, matte, lerp } from './shared.js';
import { uLit } from './kit.js';
import { Arena } from './arena.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), dice = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// colour blends as usual; alpha keeps how much of the scene still shows through, which the anti-aliasing reads
const SOFT = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }, GLOW = { ...SOFT, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const quads = (n, attrs) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); for (const k in attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(attrs[k][0]), attrs[k][1])); g.instanceCount = n; return g; };

export class Life {
  /** v: the village, props: for its people and its boards */
  constructor(v, props) {
    this.v = v; this.w = v.w; const g = this.g = new THREE.Group(); props.s.add(g); const M = v.models, P = [], L = [], W = V(), R = dice(41); this.near = [];
    for (const o of v.H) { for (const p of M[o.type].smoke) if (R() < .72) P.push(W.set(...p).applyMatrix4(o.m).toArray()); }
    const far = []; for (const t in v.kit.T) for (const o of v.kit.T[t].L) for (const p of M[t].lamps) (o.r0 >= 0 ? far : L).push([...W.set(...p).applyMatrix4(o.m).toArray(), t === 'lamp' || t === 'gate' ? .85 : .6]);
    this.strings(R, L); this.smoke(P); this.g.add(this.glow(L)); const ob = v.obst; if (ob) { ob.g.add(ob.lights = this.glow(far)); ob.g.add(ob.plume = this.plume(ob.guns)); } this.names(props); this.watch(props, R);
  }
  /** a puff every second out of each chimney. It rises, spreads and drifts off with the wind; against the sun it glows */
  smoke(P) {
    const N = 11, S = [], A = []; P.forEach((p, i) => { for (let k = 0; k < N; k++) { S.push(...p, (i * .618) % 1); A.push(k / N); } });
    const m = this.sm = new THREE.Mesh(quads(A.length, { aS: [S, 4], aP: [A, 1] }), new THREE.ShaderMaterial({ ...SOFT, uniforms: U,
      vertexShader: `attribute vec4 aS; attribute float aP; varying vec2 q; varying vec4 vC; varying vec3 vB, vD; varying float vR; uniform float uTime; uniform vec2 uWind; uniform vec3 uSH[9]; uniform sampler2D uShade; ${AIR}
        void main(){ q = position.xy; float T = 9. + 4. * aS.w, t = fract(uTime / T + aP + aS.w * 7.), a = t * T, id = floor(uTime / T + aP + aS.w * 7.) + aP * 31.; vec3 P = aS.xyz + vec3(0., 1.35 * a * (1. - .22 * t), 0.); P.xz += uWind * .34 * a * (.35 + .65 * t) + vec2(sin(aS.w * 40. + uTime * .37 - a * .6), cos(aS.w * 73. + uTime * .31 - a * .5)) * .085 * a;
          float s = .26 + .22 * a, c = cos(id * 5.), n = sin(id * 5.); vec4 mv = viewMatrix * vec4(P, 1.); mv.xy += mat2(c, n, -n, c) * position.xy * s; gl_Position = projectionMatrix * mv; vR = id; vec3 vRel = P - cameraPosition; float L = length(vRel), mu = max(dot(vRel / max(L, .01), uSunDir), 0.), sn = texture2D(uShade, (P.xz + vec2(1024., 0.)) / vec2(2048., 4096.)).z;
          vec3 up = max(uSH[0] + .5 * uSH[1], 0.); vec3 k = up * .50, sun = uSunCol * sn * (.13 + .30 * pow(mu, 6.)); vC = vec4(applyAir(k, vRel), smoothstep(0., .04, t) * pow(1. - t, 1.2) * .85 * smoothstep(1.5, 6., L)); vB = applyAir(k + sun, vRel) - vC.rgb; vD = mat3(viewMatrix) * uSunDir; if (L > 1500. || vC.a < .004) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: `varying vec2 q; varying vec4 vC; varying vec3 vB, vD; varying float vR; uniform sampler2D uNoise; void main(){ float r = length(q); vec4 n = texture2D(uNoise, q * .11 + vR * .37); float a = smoothstep(.05, .75, 1. - r + (n.b - .5) * .9 + (n.a - .5) * .4) * smoothstep(1., .55, r) * vC.a; if (a < .004) discard; float l = clamp((dot(normalize(vec3(q + (n.rg - .5) * 1.2, sqrt(max(0., 1. - r * r)) + .2)), vD) + 1.3) / 2., .35, 1.15); gl_FragColor = vec4(vC.rgb + vB * l, a); }` })); m.frustumCulled = false; m.renderOrder = 4; this.g.add(m);
  }
  /** light that hangs in the cold air around every lamp */
  glow(L) {
    const m = new THREE.Mesh(quads(L.length, { aS: [L.flat(), 4] }), new THREE.ShaderMaterial({ ...GLOW, uniforms: { ...U, uLit }, vertexShader: 'attribute vec4 aS; varying vec2 q; varying float k; void main(){ q = position.xy; vec4 mv = viewMatrix * vec4(aS.xyz, 1.); float L = length(mv.xyz), s = aS.w * (1. + L * .006); mv.xyz *= 1. - min(.35, L * .1) / L; mv.xy += position.xy * s; k = smoothstep(420., 160., L) * smoothstep(.4, 2., L); gl_Position = k < .01 ? vec4(2., 2., 2., 1.) : projectionMatrix * mv; }',
      fragmentShader: 'varying vec2 q; varying float k; uniform float uLit; void main(){ float r = length(q); if (r > 1.) discard; float a = pow(1. - r, 2.6) * .55 + 2.2 * smoothstep(.16, .02, r); gl_FragColor = vec4(vec3(1., .58, .23) * a * k * uLit * uLit * .55, 0.); }' })); m.frustumCulled = false; m.renderOrder = 4; return m;
  }
  /** what a snow gun blows out: a fast white jet that opens, slows and drifts down */
  plume(P) {
    const N = 44, S = [], A = []; P.forEach((p, i) => { for (let k = 0; k < N; k++) { S.push(...p); A.push(k / N, i * .37 % 1); } }); const m = new THREE.Mesh(quads(A.length / 2, { aS: [S, 4], aP: [A, 2] }), new THREE.ShaderMaterial({ ...SOFT, uniforms: U,
      vertexShader: `attribute vec4 aS; attribute vec2 aP; varying vec2 q; varying vec4 vC; varying vec3 vB, vD; varying float vR; uniform float uTime; uniform vec2 uWind; uniform vec3 uSH[9]; uniform sampler2D uShade; ${AIR}
        void main(){ q = position.xy; float T = 3.4, n = uTime / T + aP.x + aP.y, r = fract(n), t = r * r, a = t * T, id = floor(n) + aP.x * 44.; vec3 j = fract(sin(vec3(id, id + 3.1, id + 7.7) * 12.9898) * 43758.5453) - .5, d = normalize(vec3(sin(aS.w), .30, cos(aS.w)) + j * .10); float g = 21. * (1. - exp(-a * 1.25)) / 1.25; vec3 P = aS.xyz + d * g + vec3(0., -.62 * a * a, 0.) + j * g * .12; P.xz += uWind * .10 * a * a;
          float s = .16 + g * .15, c = cos(id * 5.), k = sin(id * 5.); vec4 mv = viewMatrix * vec4(P, 1.); mv.xy += mat2(c, k, -k, c) * position.xy * s; gl_Position = projectionMatrix * mv; vR = id; vec3 vRel = P - cameraPosition; float L = length(vRel), mu = max(dot(vRel / max(L, .01), uSunDir), 0.), sn = texture2D(uShade, (P.xz + vec2(1024., 0.)) / vec2(2048., 4096.)).z;
          vec3 up = max(uSH[0] + .6 * uSH[1], 0.) * .85, sun = uSunCol * sn * (.34 + .4 * pow(mu, 5.)); vC = vec4(applyAir(up, vRel), smoothstep(0., .01, t) * mix(.62, .26, smoothstep(0., .35, t)) * pow(1. - t, 1.1) * smoothstep(1.5, 7., L)); vB = applyAir(up + sun, vRel) - vC.rgb; vD = mat3(viewMatrix) * uSunDir; if (L > 900. || vC.a < .004) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: this.sm.material.fragmentShader })); m.frustumCulled = false; m.renderOrder = 4; return m;
  }
  /** pennants on one rope, bulbs on the next, from mast to mast across the street */
  strings(R, L) {
    const w = this.w, v = this.v, G = [], col = [0xc23a1a, 0xf0e8d8, 0x1f4a36, 0xc99a2e, 0x16324f].map(c => new THREE.Color(c)), part = (g, c, tip) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3), t = new Float32Array(n); for (let i = 0; i < n; i++) { c.toArray(a, i * 3); t[i] = tip ? tip(g.attributes.position, i) : 0; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('aT', new THREE.BufferAttribute(t, 1)); g.deleteAttribute('uv'); G.push(g); }, wood = new THREE.Color(0x2a1c12), line = new THREE.Color(0x0e0d0c), Y = V(0, 1, 0);
    const rod = (a, b, r, c, n) => { const d = V().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), n, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); part(g, c); };
    const end = [3780, 3700, 3700]; for (let r = 0; r < 3; r++) { let k = r; for (let z = [3452, 3536, 3494][r]; z < end[r]; z += 52 + R() * 14, k++) {
      if (r === 0 && Math.abs(z - 3560) < 22) z = 3584; const x = v.X(r, z), t = (v.X(r, z + 4) - v.X(r, z - 4)) / 8, l = Math.hypot(1, t), nx = 1 / l, nz = -t / l; let ok = true; const E = [1, -1].map(s => { let d = 8; while (d < 16 && v.edge(x + nx * s * d, z + nz * s * d) < 0) d += .25; d += 1; if (d > 15) ok = false; const px = x + nx * s * d, pz = z + nz * s * d, y = w.solid.over(px, pz, w.height(px, pz)); return V(px, Math.max(y, w.height(px, pz)), pz); }); if (!ok) continue;
      const top = Math.max(E[0].y, E[1].y) + 5.2; for (const e of E) { rod(V(e.x, e.y - .6, e.z), V(e.x, top, e.z), .055, wood, 7); e.y = top - .1; }
      const D = E[0].distanceTo(E[1]), sag = D * .075, at = u => V().lerpVectors(E[0], E[1], u).add(V(0, -sag * 4 * u * (1 - u), 0)), n = 18; for (let i = 0; i < n; i++) rod(at(i / n), at((i + 1) / n), .011, line, 3); const bulbs = k % 2 === 1;
      if (bulbs) for (let i = 1, N = D / .95 | 0; i < N; i++) { const p = at(i / N); part(new THREE.SphereGeometry(.05, 6, 4).translate(p.x, p.y - .07, p.z), new THREE.Color(0xffc987)); L.push([p.x, p.y - .07, p.z, .26]); }
      else { const dx = (E[1].x - E[0].x) / D, dz = (E[1].z - E[0].z) / D; for (let i = 1, N = D / .46 | 0; i < N; i++) { const p = at(i / N), h = .19, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([p.x - dx * h, p.y, p.z - dz * h, p.x + dx * h, p.y, p.z + dz * h, p.x, p.y - .46, p.z], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([-dz, 0, dx, -dz, 0, dx, -dz, 0, dx], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(6, 2)); part(g, col[(i + k) % 5], (q, j) => j === 2 ? 1 : 0); } } } }
    const m = new THREE.Mesh(mergeGeometries(G), matte({ vertexColors: true, side: THREE.DoubleSide }, { key: 'pennant', gloss: 0, vertPars: 'attribute float aT; uniform float uTime; uniform vec2 uWind;', vertBegin: 'vec3 transformed = position; { float a = uTime * 5. + position.x * 1.7 + position.z * 2.3, k = aT * min(length(uWind), 9.) * .035; transformed += vec3(uWind.x, 1.2, uWind.y) * .018 * aT + vec3(sin(a), .3 * cos(a * 1.3), cos(a * .8)) * k; }' })); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; this.g.add(m);
  }
  /** the name over every gate, painted on old boards */
  names(props) {
    const c = document.createElement('canvas'), R = dice(5); c.width = 1536; c.height = 192; const x = c.getContext('2d'); x.fillStyle = '#2b1d13'; x.fillRect(0, 0, 1536, 192); for (let i = 0; i < 520; i++) { x.fillStyle = `rgba(${R() < .5 ? '12,7,4' : '96,66,42'},${.05 + R() * .16})`; x.fillRect(R() * 1536 - 200, R() * 192, 120 + R() * 700, 1 + R() * 2.4); } x.fillStyle = 'rgba(0,0,0,.6)'; for (const y of [63, 127]) x.fillRect(0, y, 1536, 3);
    x.font = '600 128px "Barlow Condensed", "Arial Narrow", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; try { x.letterSpacing = '16px'; } catch { /* older engines */ } x.fillStyle = 'rgba(0,0,0,.55)'; x.fillText('VERGLAS-LE-HAUT', 780, 106); x.fillStyle = '#e9dcc0'; x.fillText('VERGLAS-LE-HAUT', 776, 101); x.globalCompositeOperation = 'multiply'; for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(70,45,28,${R() * .35})`; x.fillRect(R() * 1536, R() * 192, 20 + R() * 160, 1 + R() * 2); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; for (const o of this.v.kit.T.gate.L) { const g = new THREE.Group(); g.position.set(o.x, o.y, o.z); g.rotation.y = o.ry; this.g.add(g); props.board(t, 8.8, 1.1, g, 0, 8.40, .93); g.children[1].position.z = -.93; }
  }
  /** people behind the fences and on the bridge, all looking up the street */
  watch(props, R) {
    const A = props.arena, v = this.v, w = this.w, put = (S, x, z) => { const g = new THREE.Group(); g.position.set(x, 0, z); this.g.add(g); const f = A.people(S, x, z, g); this.near.push({ g, x, z, f }); };
    for (const [r, z, s, n] of [[0, 3428, 1, 6], [0, 3474, -1, 8], [0, 3548, 1, 7], [0, 3626, -1, 8], [0, 3716, 1, 7], [1, 3530, -1, 7], [1, 3640, 1, 8], [2, 3478, 1, 7], [2, 3590, -1, 8]]) { const x = v.X(r, z), t = (v.X(r, z + 4) - v.X(r, z - 4)) / 8, l = Math.hypot(1, t), S = []; for (let i = 0; i < n; i++) { const q = z + (i - n / 2) * .85 + R() * .4, cx = v.X(r, q); let d = 7; while (d < 17 && v.edge(cx + s * d, q) < 0) d += .25; d += 1.5 + R() * 1.1; const px = cx + s * d / l, y = w.solid.over(px, q, w.height(px, q)); S.push([px, q, y - .04, s]); } put(S, x, z - 9); }
    const b = v.H.find(o => o.type === 'bridge'); if (b) { const S = []; for (let i = 0; i < 9; i++) { const u = -8.5 + i * 2.1 + R() * .7, p = V(u, 6.9, -1.05 - R() * .45).applyMatrix4(b.m); S.push([p.x, p.z, p.y, 1]); } put(S, b.x, b.z - 22); }
  }
  update(cam) { const p = cam.position, on = p.z > 2300; this.g.visible = on; if (on) for (const n of this.near) { n.g.visible = Math.hypot(n.x - p.x, n.z - p.z) < 260; if (n.g.visible) Arena.far(n.f, p, 62 * this.v.kit.q); } }
}
