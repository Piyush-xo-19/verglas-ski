// The loading screen. Day breaks on the mountain while the game arrives: three lights of one picture lie over each other, and the sun runs along the ridge to the skier.
// Only opacity and transform ever change, so the light keeps moving while the game keeps the main thread busy.
const $ = s => document.querySelector(s), box = $('#load'), all = s => [...box.querySelectorAll(s)], still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ramp = (a, b, v) => Math.min(1, Math.max(0, (v - a) / (b - a))), wait = t => new Promise(z => setTimeout(z, t));
const run = $('#load .run'), hold = $('#load .hold'), seen = [0, 0, 0]; let at = 0, over = false;
const set = (e, k, v, t, d = 0) => { e.style.transition = `${k} ${t}ms cubic-bezier(.33, .4, .5, 1) ${d}ms`; e.style[k] = v; }, land = [0, 1].map(k => all(`.far.l${k}, .near.l${k}`));
const paint = t => {   // glow first, then the sun; a light that has not arrived yet waits and comes up softly
  for (const e of all('.l1')) set(e, 'opacity', seen[1] * ramp(0, .5, at), t); for (const e of all('.l2')) set(e, 'opacity', seen[2] * ramp(.42, .97, at), t);
  // a darker mountain under a full light only shows as a line around the edges, so it leaves as soon as it is covered
  if (over && !at) for (const e of land[0]) e.style = ''; else { if (seen[1] && at >= .5) for (const e of land[0]) set(e, 'opacity', 0, 200, t); if (seen[2] && at >= .97) for (const e of land[1]) set(e, 'opacity', 0, 200, t); }
  if (still) set(run, 'opacity', seen[2] * at, t); else { const x = 116 * (seen[2] ? at : 0) - 116; set(run, 'transform', `translateX(${x}%)`, t); set(hold, 'transform', `translateX(${-x}%)`, t); }
};
// After a long piece of work the browser first delivers a frame from before it, and a light that is told to move on in that one jumps back. This waits for a frame that starts on time.
const fresh = () => new Promise(z => { const t = setTimeout(z, 250), f = ts => { if (performance.now() - ts > 40) requestAnimationFrame(f); else { clearTimeout(t); z(); } }; requestAnimationFrame(f); });
// until the browser has shown the last change; hidden tabs draw nothing, so both have a limit
const shown = () => new Promise(z => { let d = 0; const f = () => { if (!d++) setTimeout(z, 0); }; requestAnimationFrame(f); setTimeout(f, 90); });
const lit = (k, q) => Promise.allSettled(all(q).map(i => i.decode())).then(() => { seen[k] = 1; if (k) paint(1100); else box.classList.add('on'); });

export const dawn = {
  /** p: share of the loading that will be done when this step ends, t: how long the step usually takes */
  to(p, t = 900) { if (p > at + .004 && !over) { at = p; paint(t); run.setAttribute('aria-valuenow', Math.round(p * 100)); } },
  /** the next step: say what is being done, send the light on and wait until the browser has shown it */
  async step(p, t, text) { await fresh(); this.say(text); this.to(p, t); await shown(); },
  say(text, more = '') { if (!over) { $('#load .st span').textContent = text; $('#load .st small').textContent = more; } },
  /** nothing may move while the game times its frames */
  async rest() { await fresh(); if (over) return; at = .97; paint(450); await wait(660); box.classList.add('rest'); },
  async done(fast) { if (over) return; over = true; if (!fast) { await fresh(); at = 1; paint(420); await wait(380); box.classList.add('out'); await wait(800); } box.hidden = true; box.classList.remove('rest'); },
  fail(h, p) {
    over = true; at = 0; box.hidden = false; box.classList.remove('out', 'rest'); box.classList.add('err', 'on'); paint(1400);
    const s = $('#load .say'), b = document.createElement('button'), t = (n, x) => { const e = document.createElement(n); e.textContent = x; return e; }; b.type = 'button'; b.textContent = 'Reload the page'; b.onclick = () => location.reload(); b.onkeydown = e => e.stopPropagation(); s.replaceChildren(t('h2', h), t('p', p), b); s.setAttribute('role', 'alert'); b.focus({ preventScroll: true });
  },
};

// something worth knowing while waiting, another one each time
const room = /^[a-z]{5}$/i.exec(new URLSearchParams(location.search).get('room') || ''), touch = matchMedia('(pointer: coarse)').matches;
const tips = touch ? ['Slide your left thumb to lean. The further you slide, the tighter the turn.', 'Hold Tuck on the straights and let go before the turn.', 'Hold Jump to load your legs and let go at the lip.', 'Brake is a snowplough when you are slow and a hockey stop when you are fast.']
  : ['Lean with A and D, or just move the mouse. More lean carves a tighter turn.', 'Hold W to tuck on the straights. A tucked skier turns less, so let go before the gate.', 'Hold Space to load your legs and let go at the lip to jump.', 'S is a snowplough when you are slow and a hockey stop when you are fast.', 'Press C to change the camera, and try the view from the helmet.', 'A controller works too. Connect it and press any button.', 'Deep snow slows you down. Stay on the groomed piste when the clock is running.'];
let n = 0; try { n = +localStorage.getItem('verglas.tip') || 0; localStorage.setItem('verglas.tip', n + 1); } catch { /* always the first one */ }
$('#load .tip').textContent = room ? `You are joining room ${room[0].toUpperCase()}.` : touch && innerHeight > innerWidth ? 'Turn the screen sideways to see more of the mountain.' : tips[n % tips.length];
lit(0, '.l0 img'); lit(1, '.l1 img'); lit(2, '.l2 img, .l3 img'); dawn.to(.05, 5000);
