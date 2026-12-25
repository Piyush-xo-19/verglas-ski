import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { World, gz } from './world.js';
import { Life } from './life.js';
import { Village } from './village.js';
import { Obstacles } from './obstacles.js';
import { Slab } from './slab.js';
import { Sky, TIMES } from './sky.js';
import { Forest } from './forest.js';
import { Props } from './props.js';
import { Post } from './post.js';
import { Rig } from './rig.js';
import { Fx } from './fx.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { Coop, SUITS } from './coop.js';
import { U, clamp } from './shared.js';
import { dawn } from './dawn.js';

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search), canvas = $('#c');
// px: the most pixels the picture is shown at; scale: share per side the scene is drawn at before the temporal pass rebuilds the full picture
const TIERS = { low: { px: 2.1e6, scale: .67, shadow: 1024, shadowR: 26, terrain: .72, an: 1, d0: 30, d1: 140, kit: .6, snow: .5 }, medium: { px: 2.8e6, scale: .8, shadow: 2048, shadowR: 36, terrain: .9, an: 2, d0: 46, d1: 190, kit: .8, snow: .75 }, high: { px: 3.7e6, scale: 1, shadow: 3072, shadowR: 44, terrain: 1, an: 2, d0: 55, d1: 230, kit: 1, snow: 1 }, ultra: { px: 8.3e6, scale: 1, shadow: 4096, shadowR: 50, terrain: 1.25, an: 4, d0: 80, d1: 320, kit: 1.5, snow: 1.15 } };
// What each setting may fall back to when the graphics card cannot keep the game smooth. A quality chosen by hand keeps all its details and only draws fewer pixels;
// Auto gives up details as well. It ends where the picture would start to look soft.
const LADDER = { auto: [['high', 1], ['high', .84], ['high', .72], ['medium', .72], ['low', .67], ['low', .58]], low: [.67, .58, .5].map(k => ['low', k]), medium: [.8, .7, .62, .56].map(k => ['medium', k]), high: [1, .84, .72, .64, .58].map(k => ['high', k]), ultra: [1, .84, .72, .62].map(k => ['ultra', k]) };
// ---- storage (may be unavailable in private windows or sandboxed frames)
const store = (() => { let s = {}; try { s = JSON.parse(localStorage.getItem('verglas') || '{}'); } catch { /* fresh start */ } s.set = { q: 'auto', blur: false, dof: true, vol: .8, mus: .5, rumble: true, assist: true, mph: false, mouse: true, sens: 1, ...(s.set || {}) }; if (s.v !== 4) { s.v = 4; s.set.blur = false; delete s.auto; delete s.lv; } return s; })(), save = () => { try { localStorage.setItem('verglas', JSON.stringify(store)); } catch { /* play on without saving */ } };

async function boot() {
  const input = new Input(), audio = new Audio(); audio.vol = store.set.vol; audio.mus = store.set.mus; input.rumbleOn = store.set.rumble; input.mouseOn = store.set.mouse; input.sens = store.set.sens; const ui = new UI(store, input, audio, save);
  let r; try { r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); } catch { return dawn.fail('This browser could not start WebGL 2.', 'Turn on hardware acceleration in the browser settings, or open the game in a current Chrome, Edge, Firefox or Safari.'); }
  r.debug.checkShaderErrors = Q.has('debug'); r.debug.onShaderError = (gl, p, v, f) => console.error('SHADER', gl.getProgramInfoLog(p), gl.getShaderInfoLog(v), gl.getShaderInfoLog(f)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); dawn.fail('The graphics driver restarted.', 'Reload the page to carry on. If it happens again, choose Low graphics in Settings.'); });
  // ---- assets, either beside the page or packed into it
  const names = ['world.json', 'play.bin', 'far.bin', 'mask.bin', 'objects.bin', 'nature.glb', 'skier.glb', 'skier.json', 'crowd.glb', ...['jacket', 'pants', 'head'].flatMap(k => ['c', 'n', 'o'].map(q => `${k}_${q}.webp`)), 'ski_c.webp', 'bough.webp', 'village.bin', 'trim_c.webp', 'trim_n.webp'], cache = new Map(), base = new URL('.', document.baseURI).href;
  // each step of the loading says where the light on the ridge will be when it ends, and about how long it takes
  const idle = () => new Promise(z => setTimeout(z, 0)), ALL = 14.8e6, t0 = performance.now(); let got = 0;
  const more = c => { got += c.byteLength; dawn.to(.06 + .36 * Math.min(1, got / ALL), 700); if (performance.now() - t0 > 1500) dawn.say('Fetching the mountain', `${Math.min(ALL, got) / 1e6 | 0} of ${Math.round(ALL / 1e6)} MB`); };
  const get = async n => { const p = window.__pack?.[n]; if (p) return Uint8Array.from(atob(p), c => c.charCodeAt(0)).buffer; for (let k = 0; ; k++) { try { const q = await fetch(`${base}assets/${n}`); if (!q.ok) throw new Error(`${n}: ${q.status}`); return await (q.body && window.TransformStream ? new Response(q.body.pipeThrough(new TransformStream({ transform(c, k) { more(c); k.enqueue(c); } }))) : q).arrayBuffer(); } catch (e) { if (k > 1) throw e; await new Promise(z => setTimeout(z, 500 * (k + 1))); } } }; for (const n of names) cache.set(n, get(n));
  const buf = n => cache.get(n), load = u => buf(u.replace(/^.*assets\//, '')), json = async n => JSON.parse(new TextDecoder().decode(await buf(n))), tex = async (n, flip) => { const bm = await createImageBitmap(new Blob([await buf(n)], { type: 'image/webp' }), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new THREE.Texture(bm); t.flipY = false; t.needsUpdate = true; return t; }, glb = async n => new GLTFLoader().parseAsync(await buf(n), '');
  await Promise.all(cache.values()); await dawn.step(.50, 1200, 'Raising the mountain');
  const scene = new THREE.Scene(), world = new World(r, scene, load), village = new Village(world, await gz('assets/village.bin', load)), obst = village.obst = new Obstacles(village); world.keep = t => !Props.clear(t.x, t.z) && !village.clear(t.x, t.z) && !obst.clear(t.x, t.z); world.sculpt = () => village.sculpt(); await world.init(); await idle(); const sky = new Sky(r, scene), post = new Post(r);
  const sun = new THREE.DirectionalLight(0xffffff, 1); scene.add(sun, sun.target); sun.castShadow = true; Object.assign(sun.shadow.camera, { near: 1, far: 420 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  await dawn.step(.57, 900, 'Planting the forest'); const forest = new Forest(r, scene, world, await glb('nature.glb'), await tex('bough.webp', true)); await dawn.step(.66, 1500, 'Waxing the skis'); const T = {}; for (const k of ['jacket_c', 'jacket_n', 'jacket_o', 'pants_c', 'pants_n', 'pants_o', 'head_c', 'head_n', 'head_o', 'ski_c']) T[k] = await tex(k + '.webp', false); const meta = await json('skier.json'), sk0 = await glb('skier.glb'), rig = await new Rig(scene, sk0, meta, T, world).lods(sk0.parser); rig.main = true; post.track(rig); try { await Promise.all([document.fonts.load('600 40px "Barlow Condensed"'), document.fonts.load('500 40px "Barlow Condensed"')]); } catch { /* fallback font */ }
  const crowd = []; (await glb('crowd.glb')).scene.traverse(o => { if (o.isMesh) crowd.push(Props.dyed(o)); }); await village.build(scene, await tex('trim_c.webp', false), await tex('trim_n.webp', false)); obst.build(scene, forest); const props = new Props(scene, world, crowd, village); village.life = new Life(village, props); const fx = new Fx(scene, world), slab = new Slab(world, scene); await dawn.step(.77, 2200, 'First light');
  const game = window.__game = new Game({ r, scene, world, forest, village, obst, sky, post, sun, rig, props, fx, slab, audio, input, ui: Object.assign(ui, { g: null }), store, quality: TIERS.high, onsave: save, show: null }); 
  { let n = ''; try { const gl = r.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); n = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* hidden by the browser */ } const a = /^ANGLE \((.*)\)$/.exec(n); if (a) n = a[1].split(', ')[1] || a[1]; game.gpu = n.replace(/ANGLE Metal Renderer: |\s*(\(0x[0-9a-f]+\)|Direct3D.*|OpenGL.*|vs_\d.*|\/PCIe.*)/gi, '').replace(/\((R|TM)\)/gi, '').trim(); game.shared = /intel(?!.*arc)|radeon graphics|radeon vega|swiftshader|basic render|llvmpipe/i.test(game.gpu); }
  // a friend's body: the same mesh and textures once more, with bones and colours of its own
  const body = async () => { const b = new Rig(scene, await glb('skier.glb'), meta, T, world).share(rig); post.track(b); return b; };
  game.coop = new Coop(game, body); rig.suit(SUITS[store.me.col & 7][1]); ui.g = game; game.ui = ui; game.sk.assist = store.set.assist ? 1 : 0;
  // ---- resolution and quality
  let level = 0, scale = 1, lad = LADDER.auto, lname = 'auto', stale = true, asp = 0; const mobile = matchMedia('(pointer: coarse)').matches, size = () => { stale = true; };
  game.fit = () => { if (!stale) return; stale = false; const w = innerWidth || 1280, h = innerHeight || 720, k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(game.quality.px / (w * h))), W = Math.max(320, Math.round(w * k)), H = Math.max(180, Math.round(h * k)); if (canvas.width !== W || canvas.height !== H) { r.setPixelRatio(1); r.setSize(W, H, false); } post.size(W, H, scale); if (asp !== w / h) { asp = w / h; post.first = true; game.cam.aspect = asp; game.cam.updateProjectionMatrix(); } };
  const setTier = (n, k) => { game.quality = { ...TIERS[n], name: n }; scale = k ?? TIERS[n].scale; const s = game.quality.shadow; if (sun.shadow.mapSize.x !== s) { sun.shadow.mapSize.set(s, s); sun.shadow.map?.dispose(); sun.shadow.map = null; } world.quality = game.quality.terrain; fx.much = game.quality.snow; world.aniso(game.quality.an); forest.D0 = game.quality.d0; forest.D1 = game.quality.d1; village.quality = game.quality.kit; forest.last.set(1e9, 0, 0); size(); }, first = () => mobile && lname === 'auto' ? 3 : 0, setLevel = l => { level = clamp(l, 0, lad.length - 1); setTier(...lad[level]); (store.lv ||= {})[lname] = level; }; game.applyQuality = n => { if (Q.has('q')) return setTier(Q.get('q'), +Q.get('s') || undefined); lad = LADDER[lname = LADDER[n] ? n : 'auto']; setLevel(store.lv?.[lname] ?? first()); cool = 1; ups = 0; }; let cool = 3, ups = 0;
  game.applyQuality(store.set.q); addEventListener('resize', size); document.addEventListener('visibilitychange', () => { if (document.hidden && ['run', 'count'].includes(game.state)) game.pause(); if (audio.on) document.hidden ? audio.c.suspend() : audio.c.resume(); });
  touch(input, game, audio); addEventListener('pointerdown', () => audio.start(), { once: true }); addEventListener('keydown', () => audio.start(), { once: true }); input.onlost = () => { if (['run', 'count'].includes(game.state)) game.pause(); }; input.onpad = () => { ui.pads(); if (game.state !== 'menu') ui.msg('', 'Controller connected'); };
  await dawn.step(.95, 6000, 'Clipping in'); game.frame(1 / 60); await idle(); if (r.compileAsync && !Q.has('test')) { try { await Promise.race([r.compileAsync(scene, game.cam), new Promise(z => setTimeout(z, 8000))]); } catch { /* compiled on demand */ } } 
  // ---- the true cost of a frame, whatever rate the browser shows them at: wait for the graphics card before and after
  const gl = r.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), cost = f => { wait(); const t = performance.now(); r.info.reset(); f(); wait(); return performance.now() - t; }, bench = n => { let b = 1e9; for (let i = 0; i < n; i++) b = Math.min(b, cost(() => { game.fit(); game.bench(); })); return b; }, live = !Q.has('q');
  // find what this machine can hold while the loading screen still covers the picture
  if (live && !Q.has('test')) { dawn.say('Tuning the picture to this device'); await dawn.rest(); setLevel(first()); bench(3); const t1 = performance.now(); while (performance.now() - t1 < 5000) { const ms = bench(3); await idle(); if (ms < 13 || level === lad.length - 1) break; setLevel(level + (ms > 30 ? 2 : 1)); } save(); game.frame(1 / 60); }
  dawn.done(Q.has('test')); ui.show('title'); { const c = /^[a-z]{5}$/i.exec(Q.get('room') || ''); if (c) { ui.show('coop'); game.coop.enter(c[0].toUpperCase()); } } window.__ready = 1; if (Q.has('test')) return;
  // ---- loop. Slow frames only cost quality if drawing is really what takes the time: a browser that is capped at 30 a second must not blur the game
  let last = performance.now(), tf = last, nf = 0, avg = 16, bad = 0, good = 0; cool = 3; const loop = now => {
    requestAnimationFrame(loop); const ms = Math.min(now - last, 250); last = now; if (ms <= 0) return; const s = ms / 1000, on = live && game.state !== 'pause'; cool -= s; avg += (Math.min(ms, 60) - avg) * .05; nf++; if (now - tf > 700) { game.fps = nf * 1000 / (now - tf); nf = 0; tf = now; }
    if (on && cool <= 0 && avg > 21.5) bad += s; else bad = 0; if (bad > 1.2 && level < lad.length - 1) { bad = 0; const c = cost(() => game.frame(s)); if (c > 14.5) { cool = 2.5; setLevel(level + (c > 32 ? 2 : 1)); save(); } else cool = 15; return; }
    if (on && cool <= 0 && avg < 18 && level > first() && ups < 2 && game.state === 'menu') good += s; else good = 0; if (good > 6) { good = 0; ups++; cool = 3; const k = lad[level - 1][1] / lad[level][1]; if (bench(2) * Math.max(1.25, k * k) < 11) { setLevel(level - 1); save(); } }
    r.info.reset(); game.frame(s);
  }; requestAnimationFrame(loop);
}
function touch(input, game, audio) {
  const T = { x: 0, y: 0, tuck: 0, brake: 0, jump: false, grab: false }, st = $('#stick'), nub = $('#stick i'); let id = null, ox = 0, oy = 0; const root = $('#touch'); addEventListener('touchstart', () => { if (input.device !== 'touch') { input.set('touch'); input.touch = T; if (game.state === 'run' || game.state === 'count') root.hidden = false; } }, { passive: true }); input.touch = T;
  const zone = $('#zone'); zone.addEventListener('pointerdown', e => { id = e.pointerId; ox = e.clientX; oy = e.clientY; st.style.left = ox + 'px'; st.style.top = oy + 'px'; st.classList.add('on'); zone.setPointerCapture(id); }); zone.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const R = 58; T.x = clamp((e.clientX - ox) / R, -1, 1); T.y = clamp(-(e.clientY - oy) / R, -1, 1); nub.style.transform = `translate(${T.x * 34}px,${-T.y * 34}px)`; }); const up = e => { if (e.pointerId !== id) return; id = null; T.x = T.y = 0; st.classList.remove('on'); nub.style.transform = ''; }; zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  for (const b of root.querySelectorAll('button')) { const k = b.dataset.t, on = v => { b.classList.toggle('on', !!v); if (k === 'pause') { if (v) game.pause(); return; } if (k === 'cam') { if (v) input.press.cam = 1; return; } T[k] = k === 'tuck' || k === 'brake' ? (v ? 1 : 0) : v; if (k === 'jump' && v) input.press.ok = 1; }; b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); on(true); }); b.addEventListener('pointerup', () => on(false)); b.addEventListener('pointercancel', () => on(false)); }
  $('#rep').addEventListener('click', e => { if (e.target.closest('[data-r]')) input.press[e.target.closest('[data-r]').dataset.r] = 1; });
}
boot().catch(e => { console.error(e); dawn.fail('The mountain did not load.', location.protocol === 'file:' ? 'Opened from disk, the browser blocks the game files. Use the single-file version, or start a small web server in this folder.' : 'Check the connection and reload the page.'); });
