// The Horde's life, big on its library pile: one number, the cards in its library right now
// (Horde life, when that option is on, is the stepper under it). It turns red below a quarter of the start.
// Whatever changes the library (damage, mills, reveals, cards put back, shuffles, undo, another player's
// action), the number counts there: down with a flash when the Horde loses cards, up when it gains them.
import { $ } from './dom.js';
import { store } from './store.js';
import { floatNum } from './fx.js';
import { hordeHp } from '../game.js';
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

// The Survivors' attack lands hit by hit (fx.js) before the state changes: the number follows, and the change that
// comes after doesn't count the same damage again.
let struck = { cards: 0, life: 0 };
export const strikeStart = () => { struck = { cards: 0, life: 0 }; };
export function strikeLibrary(n) {
  const left = (target ?? 0) - struck.cards;          // it may go below zero
  if (n <= 0) return;
  struck.cards += n;
  countTo(left - n);
  floatNum($('#hp-num'), -n, 'signed', '', true);
  flash('hit');
}
export const strikeLife = n => { struck.life += n; };
/** Whether the Horde life lost between these states was already shown, hit by hit. */
export function lifeStruck(prev, s) { const was = struck.life; if (!store.striking) struck.life = 0; return was > 0 && prev.hordeLife - s.hordeLife === was; }

// `animate`: the change came from an action (not a reload or a resize), so show it happening.
export function renderHordeLife(s, animate) {
  if (store.striking) return;                       // the hits are moving it
  const n = hordeHp(s), lib = s.zones.library.length;
  most = Math.max(most, n);
  const start = Math.max(s.startSize || 0, n) || most || 1;
  $('#horde-hp').classList.toggle('low', n <= start * 0.25);
  $('#pile-library').title = `The Horde's library: ${lib} card${lib === 1 ? '' : 's'}, its life. Click for library actions, M to mill one.`;
  const out0 = out;
  out = s.zones.graveyard.length + s.zones.exile.length;
  const was = target;
  target = n;
  const hit = struck.cards;
  struck.cards = 0;
  if (hit && was - n === hit) { countTo(n); return; }           // all of it was shown as it landed
  const kind = animate && !reduced ? lifeChange(was, n, out0, out) : null;
  if (!kind) {
    // Nothing to animate, but the number must still be right (unless it's counting there already).
    if (shown !== n && !(counting && was === n)) { clearTimeout(timer); counting = false; show(n); }
    return;
  }
  countTo(n);
  floatNum($('#hp-num'), n - was, 'signed');                   // milled or hit: red like damage; cards put back: green
  if (kind !== 'count' || n < 0) flash(kind === 'gain' ? 'gain' : 'hit');
}
