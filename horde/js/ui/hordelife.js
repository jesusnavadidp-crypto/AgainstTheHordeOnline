// The Horde's life, big on its library pile: the cards left in its library, how much of the starting
// library that is, and Horde life when that option is on (the stepper under it). It counts down and
// flashes when the Horde loses cards, like the Survivors' life box reacts to damage.
import { $ } from './dom.js';
import { floatNum } from './fx.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let shown = null, target = null, raf = 0, most = 0, out = 0;   // shown: the number on screen, target: where it's going

function show(n) {
  const el = $('#hp-num');
  shown = n;
  el.textContent = n;
  el.classList.toggle('long', String(n).length > 2);       // three digits: a little smaller to fit the card
}

// Count from what's shown to `to`, one card at a time (quicker steps for big changes; big jumps skip).
function countTo(to) {
  clearTimeout(raf);
  const steps = Math.abs(to - shown), every = Math.max(16, Math.min(90, 900 / steps)), by = Math.ceil(steps * every / 900);
  const tick = () => {
    show(to > shown ? Math.min(to, shown + by) : Math.max(to, shown - by));
    if (shown !== to) raf = setTimeout(tick, every);
  };
  raf = setTimeout(tick, 0);
}

function hit(lost) {
  const pile = $('#pile-library');
  pile.classList.remove('hp-hit', 'hp-gain'); void pile.offsetWidth;
  pile.classList.add(lost ? 'hp-hit' : 'hp-gain');
  if (lost) { pile.classList.remove('shake'); void pile.offsetWidth; pile.classList.add('shake'); }
}

// `animate`: the change came from an action (not a reload or a resize), so show it happening.
export function renderHordeLife(s, animate) {
  const n = s.zones.library.length;
  most = Math.max(most, n);
  const start = Math.max(s.startSize || 0, n) || most || 1;
  $('#hp-of').textContent = `of ${start}`;
  const bar = $('#hp-bar');
  bar.querySelector('i').style.width = (100 * n / start).toFixed(1) + '%';
  bar.classList.toggle('low', n <= start * 0.25);
  $('#horde-hp').classList.toggle('low', n <= start * 0.25);
  const out0 = out;
  out = s.zones.graveyard.length + s.zones.exile.length;
  if (n === target) return;
  const was = target;
  target = n;
  if (!animate || was === null || reduced) { clearTimeout(raf); show(n); return; }
  countTo(n);
  floatNum($('#hp-num'), n - was, true);                       // good news for the Survivors: green
  // Milled or dealt damage (cards went to the graveyard or exile) is a hit; the Horde revealing its
  // cards just counts down.
  if (n > was) hit(false);
  else if (out > out0) hit(true);
}
