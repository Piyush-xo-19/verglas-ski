import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { World } from './world.js';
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
import { U, clamp } from './shared.js';

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search), canvas = $('#c');
// px: the most pixels the picture is shown at; scale: share per side the scene is drawn at before the temporal pass rebuilds the full picture
const TIERS = { low: { px: 2.1e6, scale: .67, shadow: 1024, shadowR: 26, terrain: .72, d0: 30, d1: 140 }, medium: { px: 2.8e6, scale: .8, shadow: 2048, shadowR: 36, terrain: .9, d0: 46, d1: 190 }, high: { px: 3.7e6, scale: 1, shadow: 3072, shadowR: 44, terrain: 1, d0: 55, d1: 230 }, ultra: { px: 8.3e6, scale: 1, shadow: 4096, shadowR: 50, terrain: 1.25, d0: 80, d1: 320 } };
// Auto walks down this list. It stops where the picture would start to look soft: details go first, resolution last.
const AUTO = [['high', 1], ['high', .84], ['high', .72], ['medium', .72], ['low', .67], ['low', .58]];
// ---- storage (may be unavailable in private windows or sandboxed frames)
const store = (() => { let s = {}; try { s = JSON.parse(localStorage.getItem('verglas') || '{}'); } catch { /* fresh start */ } s.set = { q: 'auto', blur: false, dof: true, vol: .8, mus: .5, rumble: true, assist: true, mph: false, mouse: true, sens: 1, ...(s.set || {}) }; if (s.v !== 3) { s.v = 3; s.set.blur = false; delete s.auto; } return s; })(), save = () => { try { localStorage.setItem('verglas', JSON.stringify(store)); } catch { /* play on without saving */ } };
const fail = (h, p) => { const l = $('#load'); l.hidden = false; l.classList.add('err'); l.innerHTML = `<div><h1 class="logo">VERGLAS</h1><p>${h}</p><p class="note">${p}</p></div>`; };

async function boot() {
  const input = new Input(), audio = new Audio(); audio.vol = store.set.vol; audio.mus = store.set.mus; input.rumbleOn = store.set.rumble; input.mouseOn = store.set.mouse; input.sens = store.set.sens; const ui = new UI(store, input, audio, save);
  let r; try { r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); } catch { return fail('This browser could not start WebGL 2.', 'Turn on hardware acceleration in the browser settings, or open the game in a current Chrome, Edge, Firefox or Safari.'); }
  r.debug.checkShaderErrors = Q.has('debug'); r.debug.onShaderError = (gl, p, v, f) => console.error('SHADER', gl.getProgramInfoLog(p), gl.getShaderInfoLog(v), gl.getShaderInfoLog(f)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics driver restarted.', 'Reload the page to carry on. If it happens again, choose Low graphics in Settings.'); });
  // ---- assets, either beside the page or packed into it
  const names = ['world.json', 'play.bin', 'far.bin', 'mask.bin', 'objects.bin', 'nature.glb', 'skier.glb', 'skier.json', 'crowd.glb', ...['jacket', 'pants', 'head'].flatMap(k => ['c', 'n', 'o'].map(q => `${k}_${q}.webp`)), 'ski_c.webp', 'bough.webp'], bar = $('#load .bar i'); let done = 0; const tick = (k, t) => { done += k; bar.style.width = `${Math.min(100, done / (names.length + 6) * 100)}%`; if (t) $('#load .st').textContent = t; }, cache = new Map(), base = new URL('.', document.baseURI).href;
  const get = async n => { const p = window.__pack?.[n]; if (p) return Uint8Array.from(atob(p), c => c.charCodeAt(0)).buffer; for (let k = 0; ; k++) { try { const q = await fetch(`${base}assets/${n}`); if (!q.ok) throw new Error(`${n}: ${q.status}`); return await q.arrayBuffer(); } catch (e) { if (k > 1) throw e; await new Promise(z => setTimeout(z, 500 * (k + 1))); } } }; for (const n of names) cache.set(n, get(n).then(b => { tick(1); return b; }));
  const buf = n => cache.get(n), load = u => buf(u.replace(/^.*assets\//, '')), json = async n => JSON.parse(new TextDecoder().decode(await buf(n))), tex = async (n, flip) => { const bm = await createImageBitmap(new Blob([await buf(n)], { type: 'image/webp' }), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new THREE.Texture(bm); t.flipY = false; t.needsUpdate = true; return t; }, glb = async n => new GLTFLoader().parseAsync(await buf(n), '');
  await Promise.all(cache.values()); const idle = () => new Promise(z => setTimeout(z, 0)); tick(0, 'Raising the mountain'); await idle();
  const scene = new THREE.Scene(), world = new World(r, scene, load); world.keep = t => !Props.clear(t.x, t.z); await world.init(); tick(1); await idle(); const sky = new Sky(r, scene), post = new Post(r);
  const sun = new THREE.DirectionalLight(0xffffff, 1); scene.add(sun, sun.target); sun.castShadow = true; Object.assign(sun.shadow.camera, { near: 1, far: 420 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  tick(1, 'Planting the forest'); await idle(); const forest = new Forest(r, scene, world, await glb('nature.glb'), await tex('bough.webp', true)); tick(1, 'Waxing the skis'); await idle(); const T = {}; for (const k of ['jacket_c', 'jacket_n', 'jacket_o', 'pants_c', 'pants_n', 'pants_o', 'head_c', 'head_n', 'head_o', 'ski_c']) T[k] = await tex(k + '.webp', false); const rig = new Rig(scene, await glb('skier.glb'), await json('skier.json'), T, world); post.track(rig); try { await Promise.all([document.fonts.load('600 40px "Barlow Condensed"'), document.fonts.load('500 40px "Barlow Condensed"')]); } catch { /* fallback font */ }
  const crowd = []; (await glb('crowd.glb')).scene.traverse(o => { if (o.isMesh) crowd.push(Props.dyed(o)); }); const props = new Props(scene, world, crowd), fx = new Fx(scene, world); tick(1, 'First light'); await idle();
  const game = window.__game = new Game({ r, scene, world, forest, sky, post, sun, rig, props, fx, audio, input, ui: Object.assign(ui, { g: null }), store, quality: TIERS.high, onsave: save, show: null }); 
  ui.g = game; game.ui = ui; game.sk.assist = store.set.assist ? 1 : 0;
  // ---- resolution and quality
  let level = 0, scale = 1, stale = true, asp = 0; const mobile = matchMedia('(pointer: coarse)').matches, size = () => { stale = true; };
  game.fit = () => { if (!stale) return; stale = false; const w = innerWidth || 1280, h = innerHeight || 720, k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(game.quality.px / (w * h))), W = Math.max(320, Math.round(w * k)), H = Math.max(180, Math.round(h * k)); if (canvas.width !== W || canvas.height !== H) { r.setPixelRatio(1); r.setSize(W, H, false); } post.size(W, H, scale); if (asp !== w / h) { asp = w / h; post.first = true; game.cam.aspect = asp; game.cam.updateProjectionMatrix(); } };
  const setTier = (n, k) => { game.quality = { ...TIERS[n], name: n }; scale = k ?? TIERS[n].scale; const s = game.quality.shadow; if (sun.shadow.mapSize.x !== s) { sun.shadow.mapSize.set(s, s); sun.shadow.map?.dispose(); sun.shadow.map = null; } world.quality = game.quality.terrain; forest.D0 = game.quality.d0; forest.D1 = game.quality.d1; forest.last.set(1e9, 0, 0); size(); }, setLevel = l => { level = clamp(l, 0, AUTO.length - 1); setTier(...AUTO[level]); store.auto = level; }; game.applyQuality = n => n === 'auto' ? setLevel(store.auto ?? (mobile ? 3 : 0)) : setTier(n, +Q.get('s') || undefined);
  game.applyQuality(Q.get('q') || store.set.q); addEventListener('resize', size); document.addEventListener('visibilitychange', () => { if (document.hidden && ['run', 'count'].includes(game.state)) game.pause(); if (audio.on) document.hidden ? audio.c.suspend() : audio.c.resume(); });
  touch(input, game, audio); addEventListener('pointerdown', () => audio.start(), { once: true }); addEventListener('keydown', () => audio.start(), { once: true }); input.onlost = () => { if (['run', 'count'].includes(game.state)) game.pause(); }; input.onpad = () => { ui.pads(); if (game.state !== 'menu') ui.msg('', 'Controller connected'); };
  tick(1, 'Clipping in'); await idle(); game.frame(1 / 60); await idle(); if (r.compileAsync && !Q.has('test')) { try { await Promise.race([r.compileAsync(scene, game.cam), new Promise(z => setTimeout(z, 8000))]); } catch { /* compiled on demand */ } } 
  // ---- the true cost of a frame, whatever rate the browser shows them at: wait for the graphics card before and after
  const gl = r.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), cost = f => { wait(); const t = performance.now(); r.info.reset(); f(); wait(); return performance.now() - t; }, bench = n => { let b = 1e9; for (let i = 0; i < n; i++) b = Math.min(b, cost(() => { game.fit(); game.bench(); })); return b; }, auto = () => store.set.q === 'auto' && !Q.has('q');
  // on Auto, find what this machine can hold while the loading screen still covers the picture
  if (auto() && !Q.has('test')) { tick(0, 'Checking the light'); await idle(); setLevel(mobile ? 3 : 0); bench(3); const t0 = performance.now(); while (performance.now() - t0 < 5000) { const ms = bench(3); await idle(); if (ms < 13 || level === AUTO.length - 1) break; setLevel(level + (ms > 30 ? 2 : 1)); } save(); game.frame(1 / 60); }
  $('#load').classList.add('out'); setTimeout(() => { $('#load').hidden = true; }, 700); ui.show('title'); window.__ready = 1; if (Q.has('test')) return;
  // ---- loop. Slow frames only cost quality if drawing is really what takes the time: a browser that is capped at 30 a second must not blur the game
  let last = performance.now(), avg = 16, cool = 3, bad = 0, good = 0, ups = 0; const loop = now => {
    requestAnimationFrame(loop); const ms = Math.min(now - last, 250); last = now; if (ms <= 0) return; const s = ms / 1000, on = auto() && game.state !== 'pause'; cool -= s; avg += (Math.min(ms, 60) - avg) * .05;
    if (on && cool <= 0 && avg > 21.5) bad += s; else bad = 0; if (bad > 1.2 && level < AUTO.length - 1) { bad = 0; const c = cost(() => game.frame(s)); if (c > 14.5) { cool = 3; setLevel(level + 1); save(); } else cool = 15; return; }
    if (on && cool <= 0 && avg < 18 && level > (mobile ? 3 : 0) && ups < 2 && game.state === 'menu') good += s; else good = 0; if (good > 6) { good = 0; ups++; cool = 3; const k = AUTO[level - 1][1] / AUTO[level][1]; if (bench(2) * Math.max(1.25, k * k) < 11) { setLevel(level - 1); save(); } }
    r.info.reset(); game.frame(s);
  }; requestAnimationFrame(loop);
}
function touch(input, game, audio) {
  const T = { x: 0, y: 0, tuck: 0, brake: 0, jump: false, grab: false }, st = $('#stick'), nub = $('#stick i'); let id = null, ox = 0, oy = 0; const root = $('#touch'); addEventListener('touchstart', () => { if (input.device !== 'touch') { input.set('touch'); input.touch = T; if (game.state === 'run' || game.state === 'count') root.hidden = false; } }, { passive: true }); input.touch = T;
  const zone = $('#zone'); zone.addEventListener('pointerdown', e => { id = e.pointerId; ox = e.clientX; oy = e.clientY; st.style.left = ox + 'px'; st.style.top = oy + 'px'; st.classList.add('on'); zone.setPointerCapture(id); }); zone.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const R = 58; T.x = clamp((e.clientX - ox) / R, -1, 1); T.y = clamp(-(e.clientY - oy) / R, -1, 1); nub.style.transform = `translate(${T.x * 34}px,${-T.y * 34}px)`; }); const up = e => { if (e.pointerId !== id) return; id = null; T.x = T.y = 0; st.classList.remove('on'); nub.style.transform = ''; }; zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  for (const b of root.querySelectorAll('button')) { const k = b.dataset.t, on = v => { b.classList.toggle('on', !!v); if (k === 'pause') { if (v) game.pause(); return; } if (k === 'cam') { if (v) input.press.cam = 1; return; } T[k] = k === 'tuck' || k === 'brake' ? (v ? 1 : 0) : v; if (k === 'jump' && v) input.press.ok = 1; }; b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); on(true); }); b.addEventListener('pointerup', () => on(false)); b.addEventListener('pointercancel', () => on(false)); }
  $('#rep').addEventListener('click', e => { if (e.target.closest('[data-r]')) input.press[e.target.closest('[data-r]').dataset.r] = 1; });
}
boot().catch(e => { console.error(e); fail('The mountain did not load.', location.protocol === 'file:' ? 'Opened from disk, the browser blocks the game files. Use the single-file version, or start a small web server in this folder.' : 'Check the connection and reload the page.'); });
