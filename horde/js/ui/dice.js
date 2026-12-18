// Dice: the button's menu, and the roll everyone sees. A roll is in the game state (s.roll, numbered), so every player's table
// plays the same one; an undo or a reload plays nothing.
import { esc } from '../view.js';
import { DICE, DICE_MAX, sideOf, totalOf } from '../dice.js';
import { $, wait } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { openMenu } from './menu.js';

const TUMBLE = 750, STAY = 1500, SHOWN = 10;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const any = die => 1 + Math.floor(Math.random() * die);
/** A ROLL of `n` dice. `seat`: who rolls (left out: the Horde). */
export const rollAction = (die, n, seat, coin) => ({ t: 'ROLL', die, rolls: Array.from({ length: n }, () => any(die)), ...(seat && { seat }), ...(coin && { coin: true }) });
/** Long enough for a roll to be read, before what it does. */
export const rollShown = () => wait(still() ? 900 : TUMBLE + 700);

$('#btn-dice').addEventListener('click', e => {
  if (!store.state) return;
  const r = e.currentTarget.getBoundingClientRect(), roll = (die, coin) => n => dispatch(rollAction(die, n, mySeat(), coin), false);
  openMenu(r.left, r.bottom + 6, { title: 'Roll dice', max: DICE_MAX, all: false, amtLabel: 'How many', items: [
    ...DICE.map(die => ({ label: n => `${n > 1 ? n : ''}d${die}`, fn: roll(die) })), 'sep', { label: n => (n > 1 ? `Flip ${n} coins` : 'Flip a coin'), fn: roll(2, true) }] });
});

// Each die's outline, in a 100 × 100 box.
const SHAPE = { 4: '50,8 95,88 5,88', 6: '12,12 88,12 88,88 12,88', 8: '50,4 92,50 50,96 8,50', 10: '50,4 94,42 84,66 50,96 16,66 6,42', 12: '50,4 95,38 78,92 22,92 5,38', 20: '50,3 92,27 92,73 50,97 8,73 8,27' };
const dieHtml = (die, v, coin) => `<span class="die d${die}">${SHAPE[die] ? `<svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${SHAPE[die]}"/></svg>` : '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45"/></svg>'}<b>${esc(sideOf(v, coin))}</b></span>`;

let timers = [];
/** After every render: plays a roll that is new since `prev`. */
export function watchRoll(prev) {
  const r = store.state?.roll;
  if (!prev || !r || r.n <= (prev.roll?.n || 0)) return;
  timers.forEach(clearTimeout); timers = [];
  const box = $('#dice'), later = (f, ms) => timers.push(setTimeout(f, ms)), slow = still(), shown = r.rolls.slice(0, SHOWN), more = r.rolls.length - shown.length;
  const who = r.seat ? store.state.seats?.[r.seat]?.name || 'A Survivor' : 'The Horde', what = r.coin ? (r.rolls.length > 1 ? `${r.rolls.length} coins` : 'coin') : `${r.rolls.length > 1 ? r.rolls.length : ''}d${r.die}`;
  box.innerHTML = `<div class="dice-in"><small>${esc(who)} · ${what}</small><div class="dice-row">${shown.map(v => dieHtml(r.die, v, r.coin)).join('')}${more ? `<span class="dice-more">+${more}</span>` : ''}</div>${r.rolls.length > 1 && !r.coin ? `<strong>${totalOf(r)}</strong>` : ''}</div>`;
  box.className = 'on';
  const els = [...box.querySelectorAll('.die')];
  const land = () => {
    box.classList.add('landed');
    els.forEach((el, i) => { el.querySelector('b').textContent = sideOf(shown[i], r.coin); if (r.die > 2) el.classList.add(...(shown[i] === r.die ? ['best'] : shown[i] === 1 ? ['worst'] : [])); });
  };
  if (slow) land();
  else {
    for (let t = 0; t < TUMBLE; t += 70) later(() => els.forEach(el => { el.querySelector('b').textContent = sideOf(any(r.die), r.coin); }), t);
    later(land, TUMBLE);
  }
  later(() => box.classList.remove('on'), (slow ? 0 : TUMBLE) + STAY);
}
