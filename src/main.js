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
const TIERS = { low: { px: 1.0e6, samples: 0, shadow: 1024, shadowR: 26, terrain: .72, d0: 34, d1: 150 }, medium: { px: 1.7e6, samples: 2, shadow: 2048, shadowR: 36, terrain: .9, d0: 46, d1: 190 }, high: { px: 2.4e6, samples: 4, shadow: 3072, shadowR: 44, terrain: 1, d0: 55, d1: 230 }, ultra: { px: 8.3e6, samples: 4, shadow: 4096, shadowR: 50, terrain: 1.25, d0: 80, d1: 320 } }, ORDER = ['low', 'medium', 'high', 'ultra'];
// ---- storage (may be unavailable in private windows or sandboxed frames)
const store = (() => { let s = {}; try { s = JSON.parse(localStorage.getItem('verglas') || '{}'); } catch { /* fresh start */ } s.set = { q: 'auto', blur: true, dof: true, vol: .8, mus: .5, rumble: true, assist: true, mph: false, ...(s.set || {}) }; return s; })(), save = () => { try { localStorage.setItem('verglas', JSON.stringify(store)); } catch { /* play on without saving */ } };
const fail = (h, p) => { const l = $('#load'); l.hidden = false; l.classList.add('err'); l.innerHTML = `<div><h1 class="logo">VERGLAS</h1><p>${h}</p><p class="note">${p}</p></div>`; };

async function boot() {
  const input = new Input(), audio = new Audio(); audio.vol = store.set.vol; audio.mus = store.set.mus; input.rumbleOn = store.set.rumble; const ui = new UI(store, input, audio, save);
  let r; try { r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); } catch { return fail('This browser could not start WebGL 2.', 'Turn on hardware acceleration in the browser settings, or open the game in a current Chrome, Edge, Firefox or Safari.'); }
  r.debug.checkShaderErrors = Q.has('debug'); r.debug.onShaderError = (gl, p, v, f) => console.error('SHADER', gl.getProgramInfoLog(p), gl.getShaderInfoLog(v), gl.getShaderInfoLog(f)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics driver restarted.', 'Reload the page to carry on. If it happens again, choose Low graphics in Settings.'); });
  // ---- assets, either beside the page or packed into it
  const names = ['world.json', 'play.bin', 'far.bin', 'mask.bin', 'objects.bin', 'nature.glb', 'skier.glb', 'skier.json', ...['jacket', 'pants', 'head'].flatMap(k => ['c', 'n', 'o'].map(q => `${k}_${q}.webp`)), 'ski_c.webp', 'bough.webp'], bar = $('#load .bar i'); let done = 0; const tick = (k, t) => { done += k; bar.style.width = `${Math.min(100, done / (names.length + 6) * 100)}%`; if (t) $('#load .st').textContent = t; }, cache = new Map(), base = new URL('.', document.baseURI).href;
  const get = async n => { const p = window.__pack?.[n]; if (p) return Uint8Array.from(atob(p), c => c.charCodeAt(0)).buffer; for (let k = 0; ; k++) { try { const q = await fetch(`${base}assets/${n}`); if (!q.ok) throw new Error(`${n}: ${q.status}`); return await q.arrayBuffer(); } catch (e) { if (k > 1) throw e; await new Promise(z => setTimeout(z, 500 * (k + 1))); } } }; for (const n of names) cache.set(n, get(n).then(b => { tick(1); return b; }));
  const buf = n => cache.get(n), load = u => buf(u.replace(/^.*assets\//, '')), json = async n => JSON.parse(new TextDecoder().decode(await buf(n))), tex = async (n, flip) => { const bm = await createImageBitmap(new Blob([await buf(n)], { type: 'image/webp' }), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new THREE.Texture(bm); t.flipY = false; t.needsUpdate = true; return t; }, glb = async n => new GLTFLoader().parseAsync(await buf(n), '');
  await Promise.all(cache.values()); const idle = () => new Promise(z => setTimeout(z, 0)); tick(0, 'Raising the mountain'); await idle();
  const scene = new THREE.Scene(), world = new World(r, scene, load); await world.init(); tick(1); await idle(); const sky = new Sky(r, scene), post = new Post(r); world.trees = world.trees.filter(t => !Props.clear(t.x, t.z)); world.rocks = world.rocks.filter(t => !Props.clear(t.x, t.z));
  const sun = new THREE.DirectionalLight(0xffffff, 1); scene.add(sun, sun.target); sun.castShadow = true; Object.assign(sun.shadow.camera, { near: 1, far: 420 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  tick(1, 'Planting the forest'); await idle(); const forest = new Forest(r, scene, world, await glb('nature.glb'), await tex('bough.webp', true)); tick(1, 'Waxing the skis'); await idle(); const T = {}; for (const k of ['jacket_c', 'jacket_n', 'jacket_o', 'pants_c', 'pants_n', 'pants_o', 'head_c', 'head_n', 'head_o', 'ski_c']) T[k] = await tex(k + '.webp', false); const rig = new Rig(scene, await glb('skier.glb'), await json('skier.json'), T, world); try { await Promise.all([document.fonts.load('600 40px "Barlow Condensed"'), document.fonts.load('500 40px "Barlow Condensed"')]); } catch { /* fallback font */ }
  const props = new Props(scene, world), fx = new Fx(scene, world); tick(1, 'First light'); await idle();
  const game = window.__game = new Game({ r, scene, world, forest, sky, post, sun, rig, props, fx, audio, input, ui: Object.assign(ui, { g: null }), store, quality: TIERS.high, onsave: save, show: null }); 
  ui.g = game; game.ui = ui; game.sk.assist = store.set.assist ? 1 : 0;
  // ---- resolution and quality
  let tier = 'high', scale = 1, ups = 0; const mobile = matchMedia('(pointer: coarse)').matches; const size = () => { const w = innerWidth || 1280, h = innerHeight || 720, dpr = Math.min(devicePixelRatio || 1, 2), q = game.quality, k = Math.min(dpr, Math.sqrt(q.px / (w * h))) * scale, W = Math.max(320, Math.round(w * k)), H = Math.max(180, Math.round(h * k)); r.setPixelRatio(1); r.setSize(W, H, false); post.size(W, H, q.samples); post.first = true; game.cam.aspect = w / h; game.cam.updateProjectionMatrix(); };
  const setTier = n => { tier = n; game.quality = { ...TIERS[n], name: n }; const s = game.quality.shadow; if (sun.shadow.mapSize.x !== s) { sun.shadow.mapSize.set(s, s); sun.shadow.map?.dispose(); sun.shadow.map = null; } world.quality = game.quality.terrain; forest.D0 = game.quality.d0; forest.D1 = game.quality.d1; forest.last.set(1e9, 0, 0); size(); }; game.applyQuality = n => { scale = 1; ups = 0; setTier(n === 'auto' ? (mobile ? 'low' : 'high') : n); };
  game.applyQuality(Q.get('q') || store.set.q); addEventListener('resize', size); document.addEventListener('visibilitychange', () => { if (document.hidden && ['run', 'count'].includes(game.state)) game.pause(); if (audio.on) document.hidden ? audio.c.suspend() : audio.c.resume(); });
  touch(input, game, audio); addEventListener('pointerdown', () => audio.start(), { once: true }); addEventListener('keydown', () => audio.start(), { once: true }); input.onpad = () => { ui.pads(); if (game.state !== 'menu') ui.msg('', 'Controller connected'); };
  tick(1, 'Clipping in'); await idle(); game.frame(1 / 60); await idle(); if (r.compileAsync && !Q.has('test')) { try { await Promise.race([r.compileAsync(scene, game.cam), new Promise(z => setTimeout(z, 8000))]); } catch { /* compiled on demand */ } } 
  $('#load').classList.add('out'); setTimeout(() => { $('#load').hidden = true; }, 700); ui.show('title'); window.__ready = 1; if (Q.has('test')) return;
  // ---- loop with adaptive resolution
  let last = performance.now(), avg = 16, cool = 3, good = 0; const loop = now => { requestAnimationFrame(loop); const ms = Math.min(now - last, 250); last = now; if (ms <= 0) return; r.info.reset(); game.frame(ms / 1000); avg += (Math.min(ms, 100) - avg) * .05; const s = ms / 1000; cool -= s; if (store.set.q !== 'auto' || cool > 0 || game.state === 'pause') return;
    if (avg > 21) { cool = 1.6; good = 0; if (scale > .72) scale *= .86; else if (tier !== 'low') { scale = .92; return setTier(ORDER[ORDER.indexOf(tier) - 1]); } else if (scale > .5) scale *= .88; else return; size(); } else if (avg < 17.4 && scale < 1 && ups < 3) { good += s; if (good > 9) { good = 0; ups++; cool = 2; scale = Math.min(1, scale * 1.12); size(); } } else good = 0; }; requestAnimationFrame(loop);
}
function touch(input, game, audio) {
  const T = { x: 0, y: 0, tuck: 0, brake: 0, jump: false, grab: false }, st = $('#stick'), nub = $('#stick i'); let id = null, ox = 0, oy = 0; const root = $('#touch'); addEventListener('touchstart', () => { if (input.device !== 'touch') { input.set('touch'); input.touch = T; if (game.state === 'run' || game.state === 'count') root.hidden = false; } }, { passive: true }); input.touch = T;
  const zone = $('#zone'); zone.addEventListener('pointerdown', e => { id = e.pointerId; ox = e.clientX; oy = e.clientY; st.style.left = ox + 'px'; st.style.top = oy + 'px'; st.classList.add('on'); zone.setPointerCapture(id); }); zone.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const R = 58; T.x = clamp((e.clientX - ox) / R, -1, 1); T.y = clamp(-(e.clientY - oy) / R, -1, 1); nub.style.transform = `translate(${T.x * 34}px,${-T.y * 34}px)`; }); const up = e => { if (e.pointerId !== id) return; id = null; T.x = T.y = 0; st.classList.remove('on'); nub.style.transform = ''; }; zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  for (const b of root.querySelectorAll('button')) { const k = b.dataset.t, on = v => { b.classList.toggle('on', !!v); if (k === 'pause') { if (v) game.pause(); return; } if (k === 'cam') { if (v) input.press.cam = 1; return; } T[k] = k === 'tuck' || k === 'brake' ? (v ? 1 : 0) : v; if (k === 'jump' && v) input.press.ok = 1; }; b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); on(true); }); b.addEventListener('pointerup', () => on(false)); b.addEventListener('pointercancel', () => on(false)); }
  $('#rep').addEventListener('click', e => { if (e.target.closest('[data-r]')) input.press[e.target.closest('[data-r]').dataset.r] = 1; });
}
boot().catch(e => { console.error(e); fail('The mountain did not load.', location.protocol === 'file:' ? 'Opened from disk, the browser blocks the game files. Use the single-file version, or start a small web server in this folder.' : 'Check the connection and reload the page.'); });
