// Game sounds, synthesized with Web Audio (no audio files). Each sound is a small recipe in SOUNDS; `render` is the
// one place that turns a recipe into audio, so a recipe can later be swapped for a recorded clip.
// The AudioContext is made on the first click or key press (browsers refuse it before), and nothing is queued
// before that: a sound asked for while locked, or while the tab is hidden, is simply dropped.
import { $ } from './dom.js';
import { store } from './store.js';
import { MAX_SOUNDS, normalizeSound, soundsFor } from '../soundrules.js';

const KEY = 'horde.sound';
let prefs = normalizeSound(null);
try { prefs = normalizeSound(localStorage.getItem(KEY)); } catch {}

// Layers: tone { f: Hz (to f2), type, at, dur, vol, lp } and noise { type: filter, f (to f2), q, at, dur, vol }.
// gap: the least ms between two plays of the name. Volumes are light: they add up through the compressor.
const T = (f, f2, dur, vol, type = 'sine', at = 0, lp) => ({ k: 'tone', f, f2: f2 || f, dur, vol, type, at, lp });
const N = (type, f, f2, dur, vol, at = 0, q = 1) => ({ k: 'noise', type, f, f2: f2 || f, dur, vol, at, q });
const SOUNDS = {
  enter:     { gap: 70, layers: [T(220, 110, .16, .5, 'triangle'), N('lowpass', 1800, 300, .1, .35), T(660, 880, .12, .08, 'sine', .02)] },
  enterMass: { gap: 150, layers: [T(150, 60, .3, .6, 'triangle'), N('lowpass', 2200, 200, .28, .45), T(330, 110, .22, .25, 'sawtooth', 0, 900), T(880, 1320, .25, .07, 'sine', .04)] },
  token:     { gap: 70, layers: [T(520, 780, .12, .22, 'sine'), T(780, 1040, .14, .12, 'sine', .05), N('highpass', 5000, 5000, .06, .08)] },
  tokenMass: { gap: 150, layers: [T(440, 900, .22, .22, 'sine'), T(660, 1320, .26, .14, 'sine', .06), T(990, 1760, .3, .08, 'sine', .12), N('highpass', 4000, 6000, .18, .1)] },
  draw:      { gap: 60, layers: [N('bandpass', 2500, 5000, .09, .25, 0, 1.2), T(1200, 900, .06, .05, 'sine', .01)] },
  reveal:    { gap: 150, layers: [N('bandpass', 900, 4200, .22, .22, 0, 1), T(196, 294, .4, .28, 'triangle', .05), T(588, 588, .5, .09, 'sine', .12)] },
  tap:       { gap: 45, layers: [T(1500, 1100, .03, .09, 'square', 0, 2500)] },
  die:       { gap: 80, layers: [T(300, 70, .28, .4, 'sawtooth', 0, 700), N('lowpass', 900, 150, .2, .25)] },
  dieMass:   { gap: 160, layers: [T(200, 45, .5, .5, 'sawtooth', 0, 600), N('lowpass', 1200, 100, .45, .4), T(120, 40, .4, .35, 'sine')] },
  mill:      { gap: 90, layers: [N('bandpass', 1600, 400, .14, .3, 0, .8), T(260, 140, .1, .15, 'triangle')] },
  exile:     { gap: 100, layers: [T(900, 200, .5, .18, 'sine'), N('bandpass', 3000, 600, .45, .15, 0, 2)] },
  shuffle:   { gap: 200, layers: [N('bandpass', 3200, 1800, .09, .22, 0, 1), N('bandpass', 2800, 2200, .09, .22, .1, 1), N('bandpass', 3400, 2000, .09, .22, .2, 1), N('bandpass', 3000, 1600, .1, .2, .3, 1)] },
  counter:   { gap: 80, layers: [T(880, 1320, .09, .18, 'triangle'), T(1320, 1760, .1, .12, 'sine', .05)] },
  hit:       { gap: 50, layers: [T(170, 55, .2, .7, 'sine'), N('lowpass', 2500, 250, .12, .5), T(90, 50, .24, .3, 'triangle')] },
  hitBig:    { gap: 90, layers: [T(130, 35, .4, .9, 'sine'), N('lowpass', 3000, 150, .3, .7), T(70, 35, .45, .5, 'triangle'), N('bandpass', 700, 300, .4, .2, .02, .5)] },
  clash:     { gap: 50, layers: [N('bandpass', 3800, 2400, .12, .35, 0, 3), T(1250, 900, .14, .1, 'square', 0, 4000), T(190, 80, .12, .35, 'triangle')] },
  heal:      { gap: 120, layers: [T(523, 523, .3, .2, 'sine'), T(659, 659, .3, .18, 'sine', .08), T(784, 784, .4, .16, 'sine', .16)] },
  poison:    { gap: 120, layers: [T(300, 140, .4, .22, 'sawtooth', 0, 600), T(305, 150, .4, .18, 'sawtooth', 0, 600), N('bandpass', 700, 300, .3, .15, 0, 4)] },
  turn:      { gap: 300, layers: [T(392, 392, .5, .3, 'sine'), T(587, 587, .6, .22, 'sine', .12), N('highpass', 6000, 6000, .1, .05, .12)] },
  attack:    { gap: 300, layers: [T(110, 70, .7, .5, 'sawtooth', 0, 500), N('lowpass', 600, 150, .6, .35), T(55, 45, .7, .5, 'sine')] },
  win:       { gap: 800, layers: [T(523, 523, .4, .3, 'triangle'), T(659, 659, .4, .28, 'triangle', .14), T(784, 784, .4, .26, 'triangle', .28), T(1047, 1047, .9, .3, 'triangle', .42)] },
  lose:      { gap: 800, layers: [T(262, 196, .8, .35, 'triangle'), T(196, 130, 1, .35, 'triangle', .3), T(65, 50, 1.2, .4, 'sine', .3)] },
};
// A name stays quiet for a while after others: entry counters follow an entering card, and shouldn't ring on top of it.
const QUIET_AFTER = { counter: ['enter', 'enterMass', 'token', 'tokenMass', 'die', 'dieMass'] };
const QUIET_MS = 450, MAX_VOICES = 10, STAGGER = 0.07;

let ctx = null, master = null, noiseBuf = null, voices = 0;
const lastAt = {};

const gain = () => 0.55 * prefs.volume * prefs.volume;      // quadratic: the slider feels even, and the top stays modest
function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = gain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.15;
  master.connect(comp); comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
// Only a real user gesture may start audio. Until then there is no context, and play() does nothing.
function unlock() {
  try {
    if (!ctx) build();
    if (ctx && ctx.state !== 'running')   // 'interrupted' on iOS, after a call
      ctx.resume().catch(() => {});
  } catch { ctx = null; }
}
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, unlock, { capture: true, passive: true });

function render(name, t0) {
  const rec = SOUNDS[name];
  const end = Math.max(...rec.layers.map(l => l.at + l.dur)) + 0.05;
  voices++;
  const out = ctx.createGain();
  out.connect(master);
  for (const l of rec.layers) {
    const t = t0 + l.at, g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(l.vol, t + Math.min(0.012, l.dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
    let src;
    if (l.k === 'tone') {
      src = ctx.createOscillator();
      src.type = l.type;
      src.frequency.setValueAtTime(l.f, t);
      src.frequency.exponentialRampToValueAtTime(l.f2, t + l.dur);
    } else {
      src = ctx.createBufferSource();
      src.buffer = noiseBuf;
    }
    const f = l.k === 'noise' ? l : l.lp ? { type: 'lowpass', f: l.lp, f2: l.lp, q: 0.7 } : null;
    let node = src;
    if (f) {
      const bq = ctx.createBiquadFilter();
      bq.type = f.type; bq.Q.value = f.q;
      bq.frequency.setValueAtTime(f.f, t);
      bq.frequency.exponentialRampToValueAtTime(f.f2, t + l.dur);
      node.connect(bq); node = bq;
    }
    node.connect(g); g.connect(out);
    src.start(t); src.stop(t + l.dur + 0.02);
  }
  setTimeout(() => { voices--; try { out.disconnect(); } catch {} }, (end + 0.1) * 1000);
}

/** Play one sound by name, after `delay` seconds. Never throws; does nothing when locked, muted, hidden or busy. */
export function play(name, delay = 0) {
  try {
    if (!ctx || ctx.state !== 'running' || !SOUNDS[name] || prefs.muted || prefs.volume <= 0 || document.hidden) return;
    const now = performance.now(), rec = SOUNDS[name];
    if (now - (lastAt[name] || -1e9) < rec.gap || voices >= MAX_VOICES) return;
    if (QUIET_AFTER[name]?.some(n => now - (lastAt[n] || -1e9) < QUIET_MS)) return;
    lastAt[name] = now;
    render(name, ctx.currentTime + 0.005 + delay);
  } catch {}
}
const playAll = names => names.slice(0, MAX_SOUNDS).forEach((n, i) => play(n, i * STAGGER));

/**
 * Sounds for an action that was just applied (offline, or arrived from the room), `prev` → store.state.
 * fx.js sets store.struck when it animated this action's combat hits (they sound as each lands), so its
 * life, poison and mill results aren't heard a second time. With reduced motion or no hits that flag
 * stays unset and the state change makes the one hit sound instead. The flag is read once either way.
 */
export function cueState(prev, next, a) {
  try {
    const animated = !!a && store.struck === a.t;
    store.struck = null;
    playAll(soundsFor(prev, next, a, { animated }));
  } catch {}
}

/* =================== settings (View menu) =================== */
export const soundPrefs = () => ({ ...prefs });
function setPrefs(p, sample) {
  prefs = normalizeSound({ ...prefs, ...p });
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {}
  if (master) master.gain.value = gain();
  paint();
  if (sample) play('enter');
}
function paint() {
  for (const b of document.querySelectorAll('#view-menu [data-snd] button')) b.classList.toggle('on', (b.dataset.sv === 'off') === prefs.muted);
  const r = $('#snd-vol');
  if (r) r.value = Math.round(prefs.volume * 100);
}
$('#view-menu').addEventListener('click', e => {
  const b = e.target.closest('[data-snd] button');
  if (b) setPrefs({ muted: b.dataset.sv === 'off' }, b.dataset.sv === 'on');
});
$('#snd-vol').addEventListener('input', e => {
  setPrefs({ muted: false, volume: e.target.value / 100 });
});
$('#snd-vol').addEventListener('change', () => play('enter'));
paint();
