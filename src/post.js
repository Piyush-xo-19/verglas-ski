// HDR pipeline: jittered scene -> temporal anti-aliasing and upscaling to the full screen -> optional motion blur / depth of field -> bloom + sun shafts -> sharpening and filmic grade.
import * as THREE from 'three';
import { Pass, U, lerp } from './shared.js';
const HF = THREE.HalfFloatType;

/** How far every pixel of the skier moved on screen since the last frame. His meshes are drawn once more with the bones of this frame and of the one before;
    with that the temporal pass can follow a swinging arm as exactly as it follows the mountain, so his outline is as clean as everything else. */
class Motion {
  constructor() {
    this.s = new THREE.Scene(); this.s.matrixWorldAutoUpdate = false; this.L = []; this.B = new Map(); this.cr = { value: new THREE.Matrix4() }; this.pr = { value: new THREE.Matrix4() }; this.cc = { value: new THREE.Vector3() }; this.pc = { value: new THREE.Vector3() }; this.jt = { value: new THREE.Vector2() };
    const vs = `uniform mat4 cr, pr, pm; uniform vec3 cc, pc, uThin; uniform vec2 jt; uniform float thin; varying vec3 a, b;
      #include <skinning_pars_vertex>
      #ifdef USE_SKINNING
      uniform highp sampler2D pt; mat4 pbone(const in float i) { int n = textureSize(pt, 0).x, j = int(i) * 4, x = j % n, y = j / n; return mat4(texelFetch(pt, ivec2(x, y), 0), texelFetch(pt, ivec2(x + 1, y), 0), texelFetch(pt, ivec2(x + 2, y), 0), texelFetch(pt, ivec2(x + 3, y), 0)); }
      #endif
      void main(){ vec4 p = vec4(position, 1.), q = p;
      #ifdef USE_SKINNING
        vec4 v = bindMatrix * p; p = bindMatrixInverse * (getBoneMatrix(skinIndex.x) * v * skinWeight.x + getBoneMatrix(skinIndex.y) * v * skinWeight.y + getBoneMatrix(skinIndex.z) * v * skinWeight.z + getBoneMatrix(skinIndex.w) * v * skinWeight.w);
        q = bindMatrixInverse * (pbone(skinIndex.x) * v * skinWeight.x + pbone(skinIndex.y) * v * skinWeight.y + pbone(skinIndex.z) * v * skinWeight.z + pbone(skinIndex.w) * v * skinWeight.w); p.w = q.w = 1.;
      #endif
        vec4 k = cr * vec4((modelMatrix * p).xyz - cc, 1.), o = pr * vec4((pm * q).xyz - pc, 1.); a = k.xyw; b = o.xyw; if (thin > 0.) { vec3 n = mat3(modelMatrix) * normal; k.xy += (cr * vec4(n / length(n), 0.)).xy * clamp(uThin.z * k.w - thin, 0., thin * 6.); } k.xy += jt * 2. * k.w; gl_Position = k; }`;
    this.mat = u => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: 'varying vec3 a, b; void main(){ gl_FragColor = vec4((a.xy / a.z - b.xy / max(b.z, .01)) * .5, 0., 1.); }', side: THREE.DoubleSide, uniforms: { cr: this.cr, pr: this.pr, cc: this.cc, pc: this.pc, jt: this.jt, uThin: U.uThin, thin: { value: 0 }, pm: { value: new THREE.Matrix4() }, ...u } });
  }
  /** one more skier whose limbs move on their own */
  add(rig) {
    const mat = this.mat, add = (o, m, up) => { m.frustumCulled = false; m.matrixAutoUpdate = false; this.s.add(m); this.L.push({ o, m, up, on: false }); };
    for (const o of rig.skinned) { const k = o.skeleton; if (!k.boneTexture) k.computeBoneTexture(); let t = this.B.get(k); if (!t) { const d = k.boneTexture; t = new THREE.DataTexture(new Float32Array(d.image.data), d.image.width, d.image.height, d.format, d.type); t.needsUpdate = true; this.B.set(k, t); } const m = new THREE.SkinnedMesh(o.geometry, mat({ pt: { value: t } })); m.bindMode = THREE.DetachedBindMode; m.bind(k, o.bindMatrix); m.bindMatrixInverse.copy(o.bindMatrixInverse); add(o, m, [rig.root]); }
    for (const g of [rig.ski.l, rig.ski.r, rig.pole.l, rig.pole.r]) for (const o of g.children) add(o, new THREE.Mesh(o.geometry, mat({ thin: { value: o.userData.thin || 0 } })), [g]);
  }
  render(r, rt, cr, pr, cc, pc, jx, jy) {
    this.cr.value.copy(cr); this.pr.value.copy(pr); this.cc.value.copy(cc); this.pc.value.copy(pc); this.jt.value.set(jx, jy); for (const l of this.L) { l.m.visible = l.o.visible && l.up.every(q => q.visible); l.m.matrixWorld.copy(l.o.matrixWorld); l.m.geometry = l.o.geometry; if (!l.on) l.m.material.uniforms.pm.value.copy(l.o.matrixWorld); l.on = l.m.visible; }
    const c = r.getClearColor(this._c ||= new THREE.Color()).getHex(), a = r.getClearAlpha(), n = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; r.setClearColor(0xffffff, 1); r.setRenderTarget(rt); r.clear(); r.render(this.s, this.cam ||= new THREE.Camera()); r.setClearColor(c, a); r.shadowMap.autoUpdate = n; this.keep();
  }
  /** what was drawn now is the past of the next frame */
  keep() { for (const l of this.L) l.m.material.uniforms.pm.value.copy(l.m.matrixWorld); for (const [k, t] of this.B) { t.image.data.set(k.boneMatrices); t.needsUpdate = true; } }
}
export class Post {
  constructor(r) {
    this.r = r; const T = v => ({ value: v }); this.levels = 5;
    this.down = new Pass(`uniform sampler2D t; uniform vec2 px; uniform float first; void main(){ vec3 a = vec3(0); 
      vec3 c0 = texture2D(t, vUv).rgb, c1 = texture2D(t, vUv + px * vec2(-1,-1)).rgb, c2 = texture2D(t, vUv + px * vec2(1,-1)).rgb, c3 = texture2D(t, vUv + px * vec2(-1,1)).rgb, c4 = texture2D(t, vUv + px).rgb;
      if (first > .5) { c0 = min(c0, 40.); c1 = min(c1, 40.); c2 = min(c2, 40.); c3 = min(c3, 40.); c4 = min(c4, 40.);
        #define W(c) (1. / (1. + max(c.r, max(c.g, c.b))))
        a = (c0 * W(c0) * 2. + c1 * W(c1) + c2 * W(c2) + c3 * W(c3) + c4 * W(c4)) / (W(c0) * 2. + W(c1) + W(c2) + W(c3) + W(c4)); }
      else a = c0 * .5 + (c1 + c2 + c3 + c4) * .125; gl_FragColor = vec4(a, 1.); }`, { t: T(null), px: T(new THREE.Vector2()), first: T(0) });
    this.up = new Pass(`uniform sampler2D t, b; uniform vec2 px; uniform float k; void main(){ vec3 s = vec3(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture2D(t, vUv + px * vec2(x, y)).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(mix(texture2D(b, vUv).rgb, s / 16., k), 1.); }`, { t: T(null), b: T(null), px: T(new THREE.Vector2()), k: T(.6) });
    this.shaft = new Pass(`uniform sampler2D t, d; uniform vec2 sun; uniform float k; void main(){ vec2 s = (sun - vUv) / 40. * .92; vec2 p = vUv + s * fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5); vec3 a = vec3(0); float w = 1.; for (int i = 0; i < 40; i++) { float z = texture2D(d, p).r; if (z > .99999 && p.x > 0. && p.x < 1. && p.y > 0. && p.y < 1.) a += min(texture2D(t, p).rgb, 24.) * w; w *= .962; p += s; } gl_FragColor = vec4(a / 40. * k, 1.); }`, { t: T(null), d: T(null), sun: T(new THREE.Vector2()), k: T(0) });
    // Temporal anti-aliasing. Every frame is drawn with a different sub-pixel offset and gathered into a full-resolution history,
    // so edges are as smooth as with many samples per pixel even when the scene itself is drawn smaller than the screen.
    // Scene alpha: 1 = still world, .5 = the skier (his history moves with him), less = spray and snowfall in front, which must not lag.
    this.taa = new Pass(`uniform sampler2D t, d, h, mo, od; uniform vec2 ir, or, jit; uniform vec3 vx, vy, vz, dc, df; uniform mat4 pv; uniform float nf, ff, ex, reset;
      vec3 enc(vec3 c) { c *= ex; c /= 1. + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
      vec3 dec(vec3 y) { vec3 c = max(vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z), 0.); return c / max(1. - max(c.r, max(c.g, c.b)), .004) / ex; }
      vec3 past(vec2 uv) { vec2 s = uv * or, c = floor(s - .5) + .5, f = s - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), wm = w1 + w2, a = (c - 1.) / or, b = (c + w2 / wm) / or, e = (c + 2.) / or;
        vec4 r = vec4(enc(texture2D(h, b).rgb), 1.) * wm.x * wm.y + vec4(enc(texture2D(h, vec2(b.x, a.y)).rgb), 1.) * wm.x * w0.y + vec4(enc(texture2D(h, vec2(a.x, b.y)).rgb), 1.) * w0.x * wm.y + vec4(enc(texture2D(h, vec2(e.x, b.y)).rgb), 1.) * w3.x * wm.y + vec4(enc(texture2D(h, vec2(b.x, e.y)).rgb), 1.) * wm.x * w3.y; vec3 C = enc(texture2D(h, uv).rgb); return mix(C, r.rgb / r.a, .85); }
      void main(){ vec2 p = (vUv + jit) * ir; ivec2 c = ivec2(floor(p)), hi = ivec2(ir) - 1; vec3 K[9]; vec2 O[9]; vec3 lo = vec3(9), hg = vec3(-9), m1 = vec3(0), m2 = vec3(0), acc = vec3(0); float W = 0., B = 0., zn = 1., fa = 1., re = 1., Z[9]; ivec2 zq = c;
        for (int i = 0; i < 9; i++) { ivec2 q = clamp(c + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), hi); vec4 s = texelFetch(t, q, 0); vec3 k = K[i] = enc(s.rgb); vec2 o = O[i] = vec2(q) + .5 - p; float e = dot(o, o), w = exp(-.9 * e); m1 += k * w; m2 += k * k * w; B += w; lo = min(lo, k); hg = max(hg, k); re = min(re, s.a); if (i == 4 || (i & 1) == 1) { float z = Z[i] = texelFetch(d, q, 0).r; if (e < 1.05 && z < zn) { zn = z; zq = q; fa = s.a; } } }
        // this frame's own guess at the pixel: a round filter on plain ground, one stretched along the edge where there is an edge, so that edges come out as lines and not as steps
        vec2 g = vec2(K[2].x + 2. * K[5].x + K[8].x - K[0].x - 2. * K[3].x - K[6].x, K[6].x + 2. * K[7].x + K[8].x - K[0].x - 2. * K[1].x - K[2].x) * .125; float ge = length(g), tv = 0.; for (int i = 0; i < 9; i++) tv += abs(K[i].x - K[4].x); float al = smoothstep(.9, 1.9, ge * 8. / (tv * .5 + .02)) * smoothstep(.01, .05, ge); vec2 ac = ge > 1e-5 ? g / ge : vec2(1., 0.);
        float k0 = mix(1.1, 3., ir.x / or.x);
        #define GUESS(k) { W = 0.; acc = vec3(0.); for (int i = 0; i < 9; i++) { vec2 o = O[i]; float u = dot(o, ac), v = dot(o, vec2(-ac.y, ac.x)), w = exp(-(k) * (mix(1., 1.8, al) * u * u + mix(1., .42, al) * v * v)); acc += K[i] * w; W += w; } acc /= W; }
        vec2 o = O[4] * or / ir; float cf = max(exp(-1.4 * dot(o, o)), .14); if (reset > .5) { GUESS(k0) gl_FragColor = vec4(dec(acc), cf); return; }
        bool him = abs(fa - .5) < .02; vec2 su = vUv;
        // the depth of exactly this point, on the plane through the samples around it. Snow that rushes past the lens moves so far between two frames that the depth of a neighbour would fetch the wrong bit of the past and smear it
        vec2 dz = vec2(abs(Z[5] - Z[4]) < abs(Z[4] - Z[3]) ? Z[5] - Z[4] : Z[4] - Z[3], abs(Z[7] - Z[4]) < abs(Z[4] - Z[1]) ? Z[7] - Z[4] : Z[4] - Z[1]); float zp = min(Z[4] - dot(O[4], dz), 1.), lp = nf * ff / (ff - zp * (ff - nf)), ln = nf * ff / (ff - zn * (ff - nf)); if (ln > lp * .94 && !him) ln = lp;
        vec3 P = (vx * (su.x * 2. - 1.) + vy * (su.y * 2. - 1.) + vz) * ln + dc; if (him) P -= df; vec4 q = pv * vec4(P, 1.); vec2 v = su - (q.xy / q.w * .5 + .5); if (him) { vec2 mv = texelFetch(mo, zq, 0).rg; if (mv.x < .9) v = mv; } vec2 hu = vUv - v; 
        if (hu.x < 0. || hu.y < 0. || hu.x > 1. || hu.y > 1. || q.w < 0.) { GUESS(k0) gl_FragColor = vec4(dec(acc), cf); return; }
        // alpha of the history: how much was gathered for this pixel. What was hidden a moment ago starts from nothing instead of from somebody else's colour
        float n = texelFetch(h, ivec2(hu * or), 0).a, oz = texelFetch(od, ivec2(hu * ir), 0).r, ol = nf * ff / (ff - oz * (ff - nf)); if (ol < q.w * .92 - .05) n = 0.;
        m1 /= B; vec3 sg = sqrt(max(m2 / B - m1 * m1, 0.)) * 1.25 + 1e-4, H = clamp(past(hu), lo, hg), dl = H - m1, r = abs(dl / sg); float mx = max(r.x, max(r.y, r.z)); if (mx > 1.) { H = m1 + dl / mx; n /= 1. + max(mx - 1.4, 0.) * .3; }
        float fx = re > .52 ? 1. - re : re > .48 ? 0. : 1. - re * 2.; n *= 1. - clamp(fx * 1.6, 0., .9); n = min(n, 9.); GUESS(mix(k0, 4.6, clamp(n * .5, 0., 1.)))   // the more there is to average, the finer each frame may be
        gl_FragColor = vec4(dec(mix(H, acc, cf / (n + cf))), n + cf); }`,
      { t: T(null), d: T(null), h: T(null), mo: T(null), od: T(null), ir: T(new THREE.Vector2()), or: T(new THREE.Vector2()), jit: T(new THREE.Vector2()), vx: T(new THREE.Vector3()), vy: T(new THREE.Vector3()), vz: T(new THREE.Vector3()), dc: T(new THREE.Vector3()), df: T(new THREE.Vector3()), pv: T(new THREE.Matrix4()), nf: T(.1), ff: T(1000), ex: T(1), reset: T(1) });
    this.pcam = new THREE.Vector3(); this.pfoc = new THREE.Vector3(); this.ppv = new THREE.Matrix4(); this.fi = 0;
    // camera motion blur; the skier rides with the camera, so pixels near him stay sharp
    this.blur = new Pass(`uniform sampler2D t, d; uniform mat4 inv, prev; uniform vec3 cam, foc; uniform float amt, dof, fd, rim, cap; uniform vec2 res; uniform float nf, ff;
      float lin(float z) { return nf * ff / (ff - z * (ff - nf)); }
      void main(){ vec4 c = texture2D(t, vUv); float z = texture2D(d, vUv).r; vec4 w = inv * vec4(vUv * 2. - 1., z * 2. - 1., 1.); w /= w.w;
        if (dof > .001) { float L = lin(z), coc = clamp(abs(1. / fd - 1. / L) * dof * fd * 14., 0., 14.); vec3 a = c.rgb; float n = 1.; for (int i = 1; i < 34; i++) { float r = sqrt(float(i) / 34.), th = float(i) * 2.39996; vec2 o = vec2(cos(th), sin(th)) * r * 14. / res.y * vec2(res.y / res.x, 1.) * (res.y / 900.); float L2 = lin(texture2D(d, vUv + o).r), c2 = clamp(abs(1. / fd - 1. / L2) * dof * fd * 14., 0., 14.); float k = smoothstep(r * 14. - 1.5, r * 14. + 1., L2 < L ? c2 : min(c2, max(coc, .0))); a += min(texture2D(t, vUv + o).rgb, 30.) * k; n += k; } gl_FragColor = vec4(a / n, 1.); return; }
        vec4 q = prev * vec4(w.xyz, 1.); vec2 v = (vUv - (q.xy / q.w * .5 + .5)) * amt; float nearP = smoothstep(1.2, 2.4, distance(w.xyz, foc)); float edge = smoothstep(.16, .62, length((vUv - .5) * vec2(res.x / res.y, 1.) * .7)); v *= nearP * mix(.6 + .9 * edge, 1.8 * edge, rim); float l = length(v); v *= min(1., cap * (.55 + .65 * edge) / max(l, 1e-5)); l = length(v);
        if (l * res.x < 1.) { gl_FragColor = c; return; }
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5; vec3 a = vec3(0); float n = 0.;
        for (int i = 0; i < 9; i++) { vec2 p = vUv + v * ((float(i) + j) / 8. - .5); float z2 = texture2D(d, p).r; vec4 w2 = inv * vec4(p * 2. - 1., z2 * 2. - 1., 1.); w2 /= w2.w; float k = smoothstep(1.0, 1.9, distance(w2.xyz, foc)) + .001; a += texture2D(t, p).rgb * k; n += k; } gl_FragColor = vec4(a / n, 1.); }`,
      { t: T(null), d: T(null), inv: T(new THREE.Matrix4()), prev: T(new THREE.Matrix4()), cam: T(new THREE.Vector3()), foc: T(new THREE.Vector3()), amt: T(.5), cap: T(.009), rim: T(0), dof: T(0), fd: T(4), res: T(new THREE.Vector2()), nf: T(.1), ff: T(1000) });
    this.final = new Pass(`uniform sampler2D t, bl, sh, lu; uniform float key, ex, bloom, vig, adapt, slope, scurve, pre, grain, time, sat, frost, fade, bars, sharp, gog, gt; uniform vec2 res; uniform vec3 lift, gain, wb; vec2 bend = vec2(0.);
      vec3 agx(vec3 c) { c = c * mat3(.842479062253094, .0784335999999992, .0792237451477643, .0423282422610123, .878468636469772, .0791661274605434, .0423756549057051, .0784336, .879142973793104); 
        c = (log2(max(c, 1e-10)) + 12.47393) / 16.5; c = clamp((c - .606) * slope + .606, 0., 1.); vec3 x2 = c * c, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232; }
      vec3 eot(vec3 c) { return c * mat3(1.19687900512017, -.0980208811401368, -.0990297440797205, -.0528968517574562, 1.15190312990417, -.0989611768448433, -.0529716355144438, -.0980434501171241, 1.15107367264116); }
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
      vec3 S(vec2 o) { vec3 c = texture2D(t, vUv + bend + o / res).rgb * ex; return c / (1. + max(c.r, max(c.g, c.b))); }
      // goggles: flakes that stick to the lens, melt to a drop and are blown off towards the rim. x, y: how the drop bends the picture, z: snow cover, w: glint
      vec4 lens(vec2 p, float n, float sd) { vec4 r = vec4(0.); vec2 q = p * n, i0 = floor(q); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 i = i0 + vec2(x, y); vec3 k = fract(sin(vec3(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)), dot(i, vec2(419.2, 371.9))) + sd) * 43758.5453); float T = 2.2 + 3.5 * k.z, a = fract(gt / T + k.x), born = floor(gt / T + k.x); float on = step(fract(sin(born * 91.7 + dot(k, vec3(17.1, 9.2, 5.7))) * 4375.85), gog); if (on < .5) continue;
          vec2 c = (i + .2 + .6 * k.xy) / n; vec2 out_ = normalize(c + 1e-4); float run = smoothstep(.62, 1., a); c += out_ * run * run * .5 / n; float R = (.07 + .17 * k.z * k.z) / n * (1. - .35 * run); vec2 d = p - c, e = vec2(dot(d, out_) / (1. + 1.6 * run), dot(d, vec2(-out_.y, out_.x))); float ang = atan(e.y, e.x), l = length(e) / R * (1. + .10 * sin(ang * 2. + k.x * 40.) + .07 * sin(ang * 5. + k.y * 40.)); float m = smoothstep(1.05, .35, l) * smoothstep(0., .02, a) * smoothstep(1., .93, a), ice = 1. - smoothstep(.10, .42, a); r.xy -= d * m * (1. - ice) * 1.7; r.z = max(r.z, m * ice * (.62 + .38 * k.y)); r.w += m * (1. - ice) * (smoothstep(.50, .0, length(e / R - vec2(-.2, .3))) * .16 - .10 * smoothstep(.3, .9, l)); } return r; }

      void main(){ vec2 c = vUv - .5; float r2 = dot(c * vec2(res.x / res.y, 1.) * .8, c * vec2(res.x / res.y, 1.) * .8); vec4 gz = vec4(0.); if (gog > .001) { vec2 p = c * vec2(res.x / res.y, 1.); mat2 M = mat2(.8, .6, -.6, .8); vec4 b = lens(p * M, 23., 3.7); b.xy = M * b.xy; gz = lens(p, 9., 0.) + b * vec4(1., 1., .8, .7); gz *= .35 + .65 * smoothstep(.02, .30, r2); bend = gz.xy / vec2(res.x / res.y, 1.); } vec3 col = S(vec2(0)); { vec3 n = S(vec2(0, 1)), s = S(vec2(0, -1)), e = S(vec2(1, 0)), w = S(vec2(-1, 0)), mn = min(col, min(min(n, s), min(e, w))), mx = max(col, max(max(n, s), max(e, w))); float k = -sqrt(clamp(min(mn.g, 1. - mx.g) / max(mx.g, 1e-4), 0., 1.)) * sharp; col = clamp((col + (n + s + e + w) * k) / (1. + 4. * k), mn, min(mx, .996)); } col /= (1. - max(col.r, max(col.g, col.b))) * ex;
        col = mix(col, texture2D(bl, vUv).rgb, bloom) + texture2D(sh, vUv).rgb; col *= wb * ex * clamp(exp((key - texture2D(lu, vec2(.5)).r) * adapt), .72, 2.1) * mix(1., smoothstep(1.35, .12, r2), vig);
        float l = dot(col, vec3(.2126, .7152, .0722)); col = max(vec3(0), mix(vec3(l), col, sat)); col = eot(agx(col * pre)); col = pow(max(col, 0.), vec3(2.2)); 
        l = dot(col, vec3(.2126, .7152, .0722)); col = col * mix(lift, gain, smoothstep(0., .55, l)); col = pow(clamp(col, 0., 1.), vec3(1. / 2.2)); col = mix(col, col * col * (3. - 2. * col), scurve);
        float g = (h(gl_FragCoord.xy) + h(gl_FragCoord.xy + 7.7) - 1.) * grain; col += g * (1. - .6 * l); col = mix(col, vec3(.86, .92, .98), min(1., gz.z) * .82); col += gz.w * (.25 + l); col = mix(col, vec3(.86, .92, .98), frost * smoothstep(.12, .85, r2)); 
        col *= 1. - fade; if (abs(c.y) > .5 - bars) col = vec3(0); gl_FragColor = vec4(col, 1.); }`,
      { t: T(null), bl: T(null), sh: T(null), lu: T(null), key: T(0), ex: T(1), bloom: T(.09), adapt: T(.33), slope: T(1.3), scurve: T(.30), pre: T(.62), vig: T(.55), grain: T(.012), time: T(0), sat: T(1.08), sharp: T(.105), gog: T(0), gt: T(0), frost: T(0), fade: T(0), bars: T(0), res: T(new THREE.Vector2()), wb: T(new THREE.Vector3(1, 1, 1)), lift: T(new THREE.Vector3(.98, 1.0, 1.05)), gain: T(new THREE.Vector3(1.012, 1.0, .985)) });
    // eye adaptation: a 1x1 running average of scene brightness
    this.lum = new Pass(`uniform sampler2D t, p; uniform float ex, k; void main(){ float s = 0., w = 0.; for (int y = 0; y < 7; y++) for (int x = 0; x < 11; x++) { vec2 u = (vec2(x, y) + .5) / vec2(11., 7.); float q = 1. - .75 * smoothstep(.2, .75, length(u - vec2(.5, .42))); s += log(max(dot(texture2D(t, u).rgb, vec3(.2126, .7152, .0722)) * ex, 1e-3)) * q; w += q; } gl_FragColor = vec4(mix(texture2D(p, vec2(.5)).r, s / w, k), 0., 0., 1.); }`, { t: T(null), p: T(null), ex: T(1), k: T(1) });
    this.lr = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: HF, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })); this.li = 0;
    this.vp = new THREE.Matrix4(); this.pvp = new THREE.Matrix4(); this.sunP = new THREE.Vector4(); this.exposure = 1; this.first = true;
  }
  track(rig) { (this.motion ||= new Motion()).add(rig); }
  /** w x h: the picture on screen; k: the share of it, per side, that the scene is drawn at */
  size(w, h, k = 1) {
    const iw = Math.max(16, Math.round(w * k)), ih = Math.max(16, Math.round(h * k)); if (this.w === w && this.h === h && this.iw === iw) return; const same = this.w === w && this.h === h; this.iw = iw; this.ih = ih; U.uPix.value = lerp(1, k, .7); this.jn = Math.min(32, Math.ceil(8 / (k * k)));
    for (const m of this.mains || []) { m.dispose(); m.depthTexture.dispose(); } this.vel?.dispose(); this.vel = new THREE.WebGLRenderTarget(iw, ih, { type: HF, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.mains = [0, 1].map(() => new THREE.WebGLRenderTarget(iw, ih, { type: HF, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(iw, ih, THREE.UnsignedIntType) })); this.main = this.mains[0]; this.anew = true; if (same) return;
    this.w = w; this.h = h; this.first = true; this.mid?.dispose(); this.his?.forEach(x => x.dispose()); this.ch?.forEach(c => c.forEach(x => x.dispose())); this.shR?.dispose(); const rt = (a, b) => new THREE.WebGLRenderTarget(a, b, { type: HF, depthBuffer: false }); this.his = [rt(w, h), rt(w, h)]; this.hi = 0; this.mid = rt(w, h);
    this.ch = [[], []]; for (let i = 1; i <= this.levels; i++) for (const k of [0, 1]) this.ch[k].push(rt(Math.max(2, w >> i), Math.max(2, h >> i))); this.shR = rt(Math.max(2, w >> 2), Math.max(2, h >> 2)); this.shOn = true;
  }
  render(scene, cam, o, out = null) {
    const r = this.r, b = this.blur.u, f = this.final.u, a = this.taa.u, E = cam.projectionMatrix.elements, W = cam.matrixWorld.elements, hal = (i, b) => { let f = 1, q = 0; while (i > 0) { f /= b; q += f * (i % b); i = Math.floor(i / b); } return q; }, cutL = this.first || !!o.cut; this.first = false;
    // the picture is shifted by part of a pixel, differently every frame
    this.fi = (this.fi + 1) % this.jn; U.uFrame.value = (U.uFrame.value + 1) % 64; const jx = (hal(this.fi + 1, 2) - .5) / this.iw, jy = (hal(this.fi + 1, 3) - .5) / this.ih, e8 = E[8], e9 = E[9]; this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); U.uThin.value.set(E[0], E[5], 1.25 / (this.ih * E[5])); E[8] -= jx * 2; E[9] -= jy * 2;
    const was = this.main; this.main = this.mains[was === this.mains[0] ? 1 : 0]; r.setRenderTarget(this.main); r.clear(); r.render(scene, cam); r.info.autoReset = false; E[8] = e8; E[9] = e9;
    const foc = o.body || o.focus, tx = 1 / E[0], ty = 1 / E[5]; a.vx.value.set(W[0], W[1], W[2]).multiplyScalar(tx); a.vy.value.set(W[4], W[5], W[6]).multiplyScalar(ty); a.vz.value.set(-W[8], -W[9], -W[10]); const cp = this._c ||= new THREE.Vector3(); cp.setFromMatrixPosition(cam.matrixWorld); a.dc.value.subVectors(cp, this.pcam); a.df.value.subVectors(foc, this.pfoc); a.pv.value.copy(this.ppv); a.nf.value = cam.near; a.ff.value = cam.far; a.ex.value = o.exposure; a.jit.value.set(jx, jy); a.ir.value.set(this.iw, this.ih); a.or.value.set(this.w, this.h); a.reset.value = cutL ? 1 : 0; a.t.value = this.main.texture; a.d.value = this.main.depthTexture; a.od.value = (this.anew ? this.main : was).depthTexture; this.anew = false; a.h.value = this.his[this.hi].texture; const R = this._r ||= new THREE.Matrix4(); R.copy(cam.matrixWorldInverse); R.elements[12] = R.elements[13] = R.elements[14] = 0; R.premultiply(cam.projectionMatrix); if (this.motion) this.motion.render(r, this.vel, R, cutL ? R : this.ppv, cp, cutL ? cp : this.pcam, jx, jy); a.mo.value = this.vel.texture;
    const now = this.his[this.hi ^= 1]; this.taa.render(r, now);
    this.pcam.copy(cp); this.pfoc.copy(foc); this.ppv.copy(R);
    let pic = now; const am = cutL ? 0 : o.blur; if (am > .01 || o.dof > .001) { b.inv.value.copy(this.vp).invert(); b.prev.value.copy(this.pvp); b.t.value = now.texture; b.d.value = this.main.depthTexture; b.foc.value.copy(o.focus); b.amt.value = am; b.cap.value = o.cap || .009; b.rim.value = o.rim || 0; b.dof.value = o.dof || 0; b.fd.value = o.fd || 4; b.res.value.set(this.w, this.h); b.nf.value = cam.near; b.ff.value = cam.far; this.blur.render(r, this.mid); pic = this.mid; } this.pvp.copy(this.vp);
    const D = this.ch[0], P = this.ch[1], d = this.down.u, u = this.up.u;
    for (let i = 0, s = pic; i < this.levels; s = D[i], i++) { d.t.value = s.texture; d.px.value.set(1 / s.width, 1 / s.height); d.first.value = i ? 0 : 1; this.down.render(r, D[i]); }
    let s = D[this.levels - 1]; for (let i = this.levels - 2; i >= 0; i--) { u.t.value = s.texture; u.b.value = D[i].texture; u.px.value.set(1 / s.width, 1 / s.height); u.k.value = .62; this.up.render(r, P[i]); s = P[i]; }
    const sp = this.sunP.set(U.uSunDir.value.x, U.uSunDir.value.y, U.uSunDir.value.z, 0).applyMatrix4(this.vp), front = sp.w > 0 ? 1 : 0, sx = sp.x / sp.w * .5 + .5, sy = sp.y / sp.w * .5 + .5, off = Math.max(Math.abs(sx - .5), Math.abs(sy - .5)); 
    const sk = front * Math.max(0, 1 - Math.max(0, off - .45) / .5) * (o.shafts ?? .05); if (sk > 1e-4 || this.shOn) { this.shOn = sk > 1e-4; this.shaft.u.k.value = sk; this.shaft.u.sun.value.set(sx, sy); this.shaft.u.t.value = D[0].texture; this.shaft.u.d.value = this.main.depthTexture; this.shaft.render(r, this.shR); }
    { const l = this.lum.u, a = this.lr[this.li], n = this.lr[this.li ^= 1]; l.t.value = D[this.levels - 1].texture; l.p.value = a.texture; l.ex.value = o.exposure; l.k.value = cutL ? 1 : 1 - Math.exp(-(o.dt ?? .016) * 1.7); this.lum.render(r, n); f.lu.value = n.texture; f.key.value = o.key ?? -.55; }
    f.t.value = pic.texture; f.bl.value = P[0].texture; f.sh.value = this.shR.texture; f.ex.value = o.exposure; if (o.wb) f.wb.value.fromArray(o.wb); f.time.value = (performance.now() / 1000) % 10; f.res.value.set(this.w, this.h); for (const k of ['pre', 'bloom', 'vig', 'gog', 'gt', 'frost', 'fade', 'bars', 'sat', 'sharp']) if (o[k] !== undefined) f[k].value = o[k];
    this.final.render(r, out); r.setRenderTarget(null);
  }
}
