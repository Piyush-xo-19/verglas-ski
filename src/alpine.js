// How the ground of the real mountains is drawn: wind-carved snow, blue ice, broken rock in the colour the satellite saw, and crevasses one can look down into.
// These pieces go into the terrain material (world.js) in place of the pistes at home.
import { PLAY } from './shared.js';
import { AMP, TILE } from './detail.js';
import { GAP } from './peaks.js';

const MID = PLAY.h / 2, HW = PLAY.w / 2, COMMON = /* glsl */`
uniform sampler2D uDet; uniform vec2 uGust; ${AMP}
vec2 gust(vec2 p) { return vec2(dot(p, uGust), p.y * uGust.x - p.x * uGust.y) / ${TILE}.; }
vec2 cellUV(vec2 p) { return (p + vec2(${HW + 1}., 1.)) / vec2(${PLAY.w}., ${PLAY.h}.); }`;

/** faces of the range around, with the rock where the satellite saw rock */
const CREST = /* glsl */`
uniform sampler2D uFarK, uTint; uniform vec3 uTone;
vec3 crest(vec3 p, vec4 f, out vec3 o) {
  vec3 n = normalize(vec3(f.x, sqrt(max(.02, 1. - dot(f.xy, f.xy))), f.y)); vec4 a = texture2D(uNoise, p.xz * .0011), b = texture2D(uNoise, mat2(.84, .54, -.54, .84) * p.xz * .0052), c = texture2D(uNoise, mat2(.48, .88, -.88, .48) * p.xz * .021); vec2 tw = pow(abs(n.xz) + .02, vec2(3.)); tw /= tw.x + tw.y;
  float yy = p.y + (b.b - .5) * 110. + (c.a - .5) * 40.; vec2 u = vec2(p.z, p.x) + (b.rg - .5) * 60. + (b.a - .5) * vec2(70., -80.) + yy * vec2(.38, -.31); vec4 r = texture2D(uNoise, vec2(u.x * .0113, yy * .0047 - u.x * .0021) + a.ba) * tw.x + texture2D(uNoise, vec2(u.y * .0113, yy * .0047 + u.y * .0023) + a.ba) * tw.y;
  float dq = length(vRel), near = 1. - smoothstep(1500., 6000., dq), st = 1. - n.y, K = texture2D(uFarK, ((p.xz + (b.rg - .5) * 90. - vec2(0., ${MID}.)) / 64. + 384.5) / 768.).r;
  float k = K + (f.w * .16 + (r.b - .5) * .34 + (b.b - .5) * .40 + (c.b - .5) * .34 * near) * (1. - abs(2. * K - 1.) * .55) + (st - .22) * .28, rk = smoothstep(.45, .53 + .07 * (1. - near), k);
  vec2 s = (b.rg - .5) * .34 + (c.rg - .5) * .34 * near; if (dq < 3500.) { vec2 fl = vec2(-n.z, n.x) / max(length(n.xz), .05), w = vec2(dot(p.xz, fl), dot(p.xz, vec2(fl.y, -fl.x))); vec4 e = texture2D(uNoise, p.xz * .0137 + a.rg * .3), g = texture2D(uNoise, p.xz * vec2(.071, .049)); s += ((e.rg - .5) * .42 + (g.rg - .5) * .34 * (1. - smoothstep(500., 1700., dq))) * (1. - smoothstep(1800., 3500., dq)); } vec3 q = vec3(tw.y * (r.r - .5), (r.g - .5) * .8, tw.x * (r.r - .5)); o = normalize(n - vec3(s.x, 0., s.y) * (.25 + .8 * st) - q * rk * .9);
  vec3 d = uTone * (.42 + .95 * smoothstep(.24, .78, r.a * .55 + b.a * .25 + c.a * .20)) * mix(vec3(1.), vec3(1.10, .97, .84), .5 * smoothstep(.50, .70, a.a * .5 + r.b * .5));
  float tr = smoothstep(2150., 1750., p.y + uAlt + (a.b - .5) * 700. + (b.b - .5) * 300.) * smoothstep(.46, .62, c.a * .30 + b.a * .40 + a.a * .30) * smoothstep(.62, .8, n.y);
  return mix(mix(vec3(.88, .91, .945), d, rk), vec3(.055, .075, .065), tr * .85);
}`;

export const ALP = {
  vert: `uniform sampler2D uMask, uShade; ${COMMON}`,
  lift: `{ vec4 am = amp(textureLod(uMask, cellUV(wp), 0.)); vec2 sn = textureLod(uShade, cellUV(wp), 0.).xy; am *= smoothstep(.30, .72, sqrt(max(0., 1. - dot(sn, sn)))); hy += dot(am, textureLod(uDet, gust(wp), max(log2(cs * (1. + mk) * 8.), 0.))); }`,
  far: CREST,
  pars: `${COMMON} ${CREST}
float gap(vec2 p) { return (textureLod(uMask, cellUV(p), 0.).a * 255. - 128.) / ${GAP}. + (textureLod(uNoise, p * .11, 0.).b - .5) * .8 + (textureLod(uNoise, p * .43, 0.).b - .5) * .3; }
float inIce_;
/** look down into a crevasse: follow the ray between its walls until it meets one of them, or the snow that has fallen to the bottom */
vec3 slot(vec3 p0, vec3 V, vec3 n0) {
  float hz = max(length(V.xz), .06), t = 0., g = 0., dp = 0., fl = 10. + 14. * texture2D(uNoise, p0.xz * .013).b; vec3 q = p0; vec2 sl = -n0.xz / n0.y; bool wall = false;
  for (int i = 0; i < 22; i++) { g = gap(q.xz); if (g > -.03 && i > 0) { wall = true; break; } t += clamp(-g / hz, .10, 2.6); q = p0 + V * t; dp = p0.y + dot(sl, q.xz - p0.xz) - q.y; if (dp > fl) break; }
  dp = clamp(p0.y + dot(sl, q.xz - p0.xz) - q.y, 0., fl); vec2 e = vec2(.45, 0.), gr = vec2(gap(q.xz + e) - gap(q.xz - e), gap(q.xz + e.yx) - gap(q.xz - e.yx)); vec3 nw = wall ? normalize(vec3(-gr.x, .10, -gr.y)) : normalize(vec3(0., 1., 0.) - vec3(gr.x, 0., gr.y) * .4), a = abs(nw); vec2 st = wall ? vec2(a.x > a.z ? q.z : q.x, q.y) : q.xz;
  vec4 m = texture2D(uNoise, st * vec2(.16, .055)), k = texture2D(uNoise, st * vec2(.62, .31)); float yr = q.y * 1.35 + (m.a - .5) * 2.6, layer = .5 + .5 * sin(yr * 6.2832 * .62) * sin(yr * 2.1 + m.b * 3.);
  vec3 ice = mix(vec3(.60, .79, .89), vec3(.09, .32, .50), smoothstep(.8, 8.5, dp + (m.b - .5) * 2.)), firn = vec3(.84, .895, .94) * (.90 + .14 * layer), c = mix(firn, ice * (.80 + .26 * layer + .3 * (k.b - .5)), smoothstep(.5, 3.4, dp + (m.a - .5) * 2.2)); if (!wall) c = vec3(.60, .72, .82);
  if (wall) nw = normalize(nw + (vec3(0., 1., 0.) * (m.g - .5) + cross(nw, vec3(0., 1., 0.)) * (m.r - .5)) * .9 + (k.r - .5) * .25);
  vec2 up = q.xz + uSunDir.xz / max(uSunDir.y, .12) * dp; sh_.z *= smoothstep(.15, -.25, gap(up)) * smoothstep(.15, -.25, gap(mix(q.xz, up, .5) - gr * .1)) * exp(-dp * .06); sh_.w = exp(-dp * .15); inIce_ = exp(-dp * .22); nW_ = nw; return c; }`,
  color: `{
        vec2 p = vW.xz, uv = cellUV(vec2(p.x, max(p.y, 7.))); float d = length(vRel); vec3 V = vRel / d; sh_ = texture2D(uShade, uv); mk_ = texture2D(uMask, uv); tr_ = trail(p, tg_); ts_ = 1.; cv_ = .5; rk_ = 0.; glint_ = 0.; inIce_ = 0.;
        vec3 n0 = normalize(vec3(sh_.x, sqrt(max(.02, 1. - dot(sh_.xy, sh_.xy))), sh_.y)); nW_ = n0; float gp = mk_.a > .82 ? 9. : gap(p);
        if (gp < 0.) { diffuseColor.rgb = slot(vW, V, n0); mk_.b = .35; tr_ = vec4(0.); }
        else {
        { vec2 e = abs(p - uTrailC.xy); float w = 1. - smoothstep(uTrailC.z * .32, uTrailC.z * .42, max(e.x, e.y)); if (w > 0.) { float l = max(length(uSunDir.xz), .05); vec2 L = uSunDir.xz / l; ts_ = mix(1., trailSun(p, L, uSunDir.y / l + dot(n0.xz, L) / n0.y), w); } }
        float near = 1. - smoothstep(6., 45., d), mid = 1. - smoothstep(60., 420., d); vec4 n1 = vec4(.5); if (d < 46.) n1 = texture2D(uNoise, p * vec2(.90, .55)); vec4 n2 = texture2D(uNoise, p * .173 + .3), n3 = texture2D(uNoise, p * mat2(.8, .6, -.6, .8) * vec2(.052, .021)), n4 = texture2D(uNoise, p * .0093);
        // the same tile that lifts the mesh and rocks the skis, read for its slopes; far away its mips are flat
        vec4 am = amp(mk_) * smoothstep(.30, .72, n0.y); vec2 gu = gust(p); const float E = .14 / ${TILE}.; vec4 t0 = texture2D(uDet, gu), t1 = texture2D(uDet, gu + vec2(E, 0.)), t2 = texture2D(uDet, gu + vec2(0., E)); vec2 gs = vec2(dot(am, t1 - t0), dot(am, t2 - t0)) / .14, G = gs.x * uGust + gs.y * vec2(-uGust.y, uGust.x); G *= mix(1.35, 1., near);
        float wa = smoothstep(.44, .56, n2.a * .5 + n3.b * .5), quiet = 1. - smoothstep(.0, .02, tr_.r + tr_.g), fa = 1. - smoothstep(34., 62., d); const mat2 Ma = mat2(.62, .7846, -.7846, .62), Mb = mat2(.966, .2588, -.2588, .966); float wb = smoothstep(.45, .55, n4.a);
        vec2 gw_ = gu * (${TILE}. / 44.); vec4 B1 = texture2D(uSnowB, gw_), B2 = texture2D(uSnowB, Mb * gw_ * .77 + .37); vec2 sb = mix((B2.rg - .5) * Mb, B1.rg - .5, wb) * 1.8, sa = vec2(0.); sb = sb.x * uGust + sb.y * vec2(-uGust.y, uGust.x);
        if (fa > 0.) { vec4 A1 = texture2D(uSnowA, p / 5.), A2 = texture2D(uSnowA, Ma * p / 6.7 + .21); sa = mix((A2.rg - .5) * Ma, A1.rg - .5, wa) * 3.2 * fa; cv_ = mix(.5, mix(A2.a, A1.a, wa), fa); }
        float ib = smoothstep(.30, .66, mk_.b + (n2.b - .5) * .42 + (n3.a - .5) * .40) * smoothstep(.0, .25, mk_.b), cliff = smoothstep(.66, .46, n0.y) * smoothstep(.15, .5, mk_.b);
        vec2 s = (sa * mix(.55, .95, mk_.r) + (n3.rg - .5) * .5 * mid) * mix(.35, 1., quiet) * (1. - .8 * ib) + sb * .8 * (1. - smoothstep(160., 700., d)) * (1. - .6 * ib) + (n2.rg - .5) * .34 * mid + (n4.rg - .5) * .30 + tg_ * 1.15, S = -n0.xz / n0.y + G + s; float tk = clamp(tr_.r * 9., 0., 1.);
        vec3 nd = normalize(vec3(-S.x, 1., -S.y));
        // on a wall the blocks are read from the side, not from above
        float wl = mk_.g > .05 ? smoothstep(.84, .62, n0.y) : 0.; if (wl > 0.) { vec2 an = abs(n0.xz) + (n3.rg - .5) * .1; bool ax = an.x > an.y; /* slabs: long and flat along the strata, bent, never the round cells of dried mud */ float al = ax ? vW.z : vW.x; vec2 c = vec2(al * .66 + vW.y * .26, vW.y * 1.75 + al * .30 + dot(p, vec2(.10, .16)) + (n4.a - .5) * 9.) / ${TILE}. * 1.15, c5 = c * vec2(2.7, 2.3) + .37; const float E2 = .28 / ${TILE}.; vec2 ux = vec2(E2 * .62, 0.), uy = vec2(0., E2 * 1.5); float a0 = texture2D(uDet, c).r * .62 + texture2D(uDet, c5).r * .38, a1 = texture2D(uDet, c + ux).r * .62 + texture2D(uDet, c5 + ux * 2.7).r * .38, a2 = texture2D(uDet, c + uy).r * .62 + texture2D(uDet, c5 + uy * 2.3).r * .38; vec2 gw = vec2(a1 - a0, a2 - a0) / .28 * 1.7; vec3 nw = normalize(n0 - (ax ? vec3(0., 0., 1.) : vec3(1., 0., 0.)) * gw.x - vec3(0., gw.y, 0.) + vec3(n2.r - .5, 0., n2.g - .5) * .5); wl *= smoothstep(.05, .4, mk_.g); nd = normalize(mix(nd, nw, wl)); t0.r = mix(t0.r, a0, wl); }
        // where rock shows: what the satellite saw, broken up by the shape of the blocks; snow stays on whatever is flat enough to hold it
        float m = mk_.g, edge = 1. - abs(2. * m - 1.) * .6, kr = m * 1.12 + ((t0.r - .55) * .55 + (n2.b - .5) * .55 + (n3.b - .5) * .40 + (n1.b - .5) * .18) * edge - .42 * smoothstep(mix(.80, .60, wl), mix(.95, .80, wl), nd.y + (n1.a - .5) * .1), stp = smoothstep(.58, .36, n0.y) * (1. - smoothstep(.1, .3, mk_.b)); kr += .5 * stp + .5 * stp * (n2.b + n3.b - 1.); rk_ = m < .06 && stp < .01 ? 0. : smoothstep(.44, .50 + .04 * (1. - near), kr);
        vec3 rc = vec3(.2); if (rk_ > .001) { float rh; vec3 r0 = rockCol(vW, n0, rh); vec4 tn = texture2D(uTint, uv); float lu = dot(r0, vec3(.333)) / .150; vec3 rock = uTone.g * vec3(tn.r * 2., 1., tn.g * 2.); float bed = vW.y * .55 + dot(p, vec2(.10, .16)) + (n3.a - .5) * 1.6, st = texture2D(uNoise, vec2(bed * .07, dot(p, vec2(.7, -.7)) * .004)).b;
          rock = mix(rock, vec3(.345, .262, .150) * (.80 + .5 * st), tn.b); rc = mix(r0, rock * lu, .82) * (.70 + .60 * st) * (mix(.45, .60, wl) + mix(.95, .72, wl) * clamp(t0.r, 0., 1.)) * mix(vec3(1.), vec3(1.16, 1.0, .80), smoothstep(.52, .72, n4.a * .6 + n3.r * .4) * .8); rc = mix(rc, vec3(.60, .66, .72), .30 * smoothstep(.55, .8, n2.a * .6 + n1.a * .4) * smoothstep(.3, .7, nd.y)); /* rime */ }
        // snow: old firn in the scoured hollows, fresh and white where the wind drops it; blue where only ice is left
        float fresh = clamp(.55 + (t0.b - .26) * 1.1 + (n4.b - .5) * .9 + (n3.b - .5) * .5, 0., 1.); vec3 sn = mix(vec3(.800, .845, .895), vec3(.915, .932, .952), fresh); sn *= (1. - .05 * (n2.b - .5) * mid) * mix(1., .82 + .36 * cv_, 1. - .5 * tk); sn = mix(sn, sn * vec3(.90, .94, .985), tk * .55);
        if (ib > .001) { float vein = smoothstep(.50, .30, abs(n2.g - n3.r) * 6.), bub = n1.b * .5 + n2.b * .5; sn = mix(sn, mix(vec3(.36, .58, .73), vec3(.62, .77, .86), bub) * (1. - .16 * vein), ib * .88); }
        if (cliff > .001) { vec4 c1 = tri(vW * vec3(1., .42, 1.), n0, .10), c2 = tri(vW * vec3(1., .22, 1.), n0, .37); float yr = vW.y * .62 + (c1.a - .5) * 2.4, la = .5 + .5 * sin(yr * 3.9) * sin(yr * 1.31 + 2.); vec3 ci = mix(vec3(.38, .62, .77), vec3(.80, .885, .935), smoothstep(.30, .70, c1.b * .55 + c2.b * .30 + la * .24)); sn = mix(sn, ci * (.80 + .30 * la), cliff * .92); nd = normalize(nd + vec3(c1.r - .5, (c2.g - .5) * .9, c1.g - .5) * 1.0 * cliff + vec3(c2.r - .5, 0., c2.b - .5) * .5 * cliff); if (d < 60.) { vec4 c3 = tri(vW * vec3(1., .3, 1.), n0, 1.35); nd = normalize(nd + vec3(c3.r - .5, (c3.g - .5) * .8, c3.b - .5) * .7 * cliff * (1. - smoothstep(25., 60., d))); } }
        { float rim = smoothstep(1.1, .0, gp); sn = mix(sn, vec3(.66, .82, .90), rim * .45); cv_ = mix(cv_, .28, rim * .6); }
        nW_ = nd; diffuseColor.rgb = mix(sn, rc, rk_);
        { float e = min(${HW}. - abs(p.x), min(p.y, ${PLAY.h}. - p.y)) + (n4.b - .5) * 80., bd = smoothstep(210., 60., e); if (bd > 0.) { vec4 rf = relief(p); vec3 wn, wc = crest(vW, rf, wn); sh_.z = mix(sh_.z, rf.z, bd); diffuseColor.rgb = mix(diffuseColor.rgb, wc, bd); nW_ = normalize(mix(nW_, wn, bd)); sh_.w = mix(sh_.w, 1., bd); rk_ = mix(rk_, 1., bd); ts_ = mix(ts_, 1., bd); glint_ *= 1. - bd; } }
        if (d < 38.) { vec3 Hv = normalize(uSunDir - V); float lv = clamp(log2(max(length(fwidth(p)) * .6, .0012) / .0012), 0., 5.); for (int k = 0; k < 2; k++) { float l = floor(lv) + float(k), c = .0055 * exp2(l); vec2 id = floor(p / c + float(k) * 17.); float a = h21(id), b = h21(id + 71.3); vec3 fn = normalize(nW_ + vec3(a - .5, 0., b - .5) * 1.5); vec2 pc = (fract(p / c + float(k) * 17.) - .5 - (vec2(b, a) - .5) * .5) * c; float g = pow(max(dot(fn, Hv), 0.), 700.) * smoothstep(.34, .10, length(pc) / max(c, .0001)) * min(1., .012 / c); glint_ += g * (k == 0 ? 1. - fract(lv) : fract(lv)); } glint_ *= (1. - smoothstep(14., 38., d)) * (1. - rk_) * (1. - ib); }
        } }`,
};
