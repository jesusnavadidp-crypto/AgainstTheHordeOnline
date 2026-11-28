// The Horde's life, big on its library pile: one number, the cards in its library right now, with a bar
// for how much of the starting library is left (Horde life, when that option is on, is the stepper under it).
// Whatever changes the library (damage, mills, reveals, cards put back, shuffles, undo, another player's
// action), the number counts there: down with a flash when the Horde loses cards, up when it gains them.
import { $ } from './dom.js';
import { floatNum } from './fx.js';
import { countSteps, lifeChange } from '../counts.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let shown = null, target = null, timer = 0, most = 0, out = 0;   // shown: the number on screen, target: where it's going
let counting = false;

function show(n) {
  const el = $('#hp-num');
  shown = n;
  el.textContent = n;
  el.classList.toggle('long', String(n).length > 2);       // three digits: a little smaller to fit the card
}

// Count from what's shown to `to` (a newer change takes over from wherever the count is).
function countTo(to) {
  clearTimeout(timer);
  counting = true;
  const { every, by } = countSteps(shown, to);
  const tick = () => {
    show(to > shown ? Math.min(to, shown + by) : Math.max(to, shown - by));
    if (shown !== to) timer = setTimeout(tick, every);
    else counting = false;
  };
  timer = setTimeout(tick, 0);
}

function flash(kind) {
  const pile = $('#pile-library');
  pile.classList.remove('hp-hit', 'hp-gain'); void pile.offsetWidth;
  pile.classList.add(kind === 'gain' ? 'hp-gain' : 'hp-hit');
  if (kind === 'hit') { pile.classList.remove('shake'); void pile.offsetWidth; pile.classList.add('shake'); }
}

// `animate`: the change came from an action (not a reload or a resize), so show it happening.
export function renderHordeLife(s, animate) {
  const n = s.zones.library.length;
  most = Math.max(most, n);
  const start = Math.max(s.startSize || 0, n) || most || 1;
  const bar = $('#hp-bar');
  bar.querySelector('i').style.width = (100 * n / start).toFixed(1) + '%';
  bar.classList.toggle('low', n <= start * 0.25);
  $('#horde-hp').classList.toggle('low', n <= start * 0.25);
  $('#pile-library').title = `The Horde's library: ${n} card${n === 1 ? '' : 's'}, its life. Click for library actions.`;
  const out0 = out;
  out = s.zones.graveyard.length + s.zones.exile.length;
  const was = target;
  target = n;
  const kind = animate && !reduced ? lifeChange(was, n, out0, out) : null;
  if (!kind) {
    // Nothing to animate, but the number must still be right (unless it's counting there already).
    if (shown !== n && !(counting && was === n)) { clearTimeout(timer); counting = false; show(n); }
    return;
  }
  countTo(n);
  floatNum($('#hp-num'), n - was, true);                       // good news for the Survivors: green
  if (kind !== 'count') flash(kind);
}
