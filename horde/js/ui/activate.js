// Activating an ability from a card's menu: it goes on the stack, then what the table can pay is paid, so what the costs set off
// resolves before it (602.2). Reading them: activated.js (pure).
import { db } from '../scryfall.js';
import { homeOf, zoneOf } from '../game.js';
import { face, isFaceDown, levelShown, power, printed } from '../rules.js';
import { crewOf, crews, levelMark } from '../levels.js';
import { cantPay, costText, payment, readActivated, worthOffering } from '../activated.js';
import { cyclings } from '../cycling.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { group } from './menurules.js';
import { pauseAuto } from './stack.js';

const abilitiesOf = c => { const f = face(db, c); return isFaceDown(db, c) ? [] : readActivated(f.text, f.type, f.name || c.name); };
const short = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t);

/** The card menu's lines: what it does, with its cost beside it. Yours, or the Horde's. */
export function activateItems(c) {
  if (store.online && c.owner && c.owner !== mySeat()) return [];
  const items = abilitiesOf(c).map((a, i) => ({ a, i })).filter(x => worthOffering(x.a))
    .map(({ a, i }) => ({ label: short(a.effect.split('\n')[0], 44), hint: short(costText(a.cost), 26), fn: () => activate(c.id, i) }));
  return [...group('Activate', `${c.name}: activate`, items), ...tapItems(c)];
}
// "Station" and "Crew 3": other creatures of that side are tapped for it. Each choice is a line.
function tapItems(c) {
  if (isFaceDown(db, c)) return [];
  const s = store.state, f = printed(db, c), n = crewOf(f), station = levelShown(db, c)?.kind === 'station';
  if (n === null && !station) return [];
  const list = homeOf(s, c).battlefield.map(id => s.cards[id]).filter(x => x.id !== c.id && x.creature && !x.tapped).map(x => ({ id: x.id, name: x.name, p: Math.max(0, power(s, db, x).p) }));
  if (station) {
    const items = crews(list, 1).filter(x => x.ids.length === 1).sort((a, b) => b.p - a.p)
      .map(x => ({ label: `Tap ${x.names[0]}`, hint: `◆ +${x.p}`, fn: () => tapFor(c.id, x.ids, `Put ${x.p} charge counters on ~.`) }));
    return [{ label: 'Station', hint: 'tap a creature', sub: () => ({ title: `${c.name}: station`, items: items.length ? items : [{ note: 'No untapped creature with power.' }] }) }];
  }
  if (c.creature) return [];
  const crew = 'This Vehicle becomes an artifact creature until end of turn.';
  return [{ label: `Crew ${n}`, hint: 'tap creatures', sub: () => ({ title: `${c.name}: crew ${n}`, items: [
    ...crews(list, n).map(x => ({ label: short(`Tap ${x.names.join(' + ')}`, 44), hint: `power ${x.p}`, fn: () => tapFor(c.id, x.ids, crew) })),
    { label: 'Crew without tapping', hint: 'by hand', fn: () => tapFor(c.id, [], crew) }] }) }];
}
async function tapFor(id, ids, text) {
  const c = store.state?.cards[id];
  if (!c || store.busy || zoneOf(store.state, id) !== 'battlefield' || ids.some(x => !store.state.cards[x] || store.state.cards[x].tapped)) return;
  const item = { ref: c.ref, name: c.name, ...(c.flipped && { flipped: true }), when: 'activated', i: 0, text, ...(c.owner && { owner: c.owner }), srcs: [id] };
  pauseAuto(true);
  try {
    if ((await dispatch({ t: 'STACK_PUSH', items: [item] })).before && ids.length) await dispatch({ t: 'TAP', ids, v: true }, false);
  } finally { pauseAuto(false); }
}

// Cycling, from your hand (cycling.js): the card is discarded and paid for once its ability is on the stack, so what cycling it sets
// off resolves first. `cost`: what it costs now, as the cards in play make it.
const cycleHint = x => (x.by ? `free · ${short(x.by, 20)}` : short(x.cost, 26));
export const cycleItems = c => cyclings(store.state, db, mySeat(), c).map((x, k) => ({ label: x.name.replace(/cycling$/i, m => (x.name === m ? 'Cycle' : m)), hint: cycleHint(x), ...(!k && { kbd: 'C' }), fn: () => cycle(c.id, k) }));
export async function cycle(id, k = 0) {
  const c = store.state?.cards[id], x = c && cyclings(store.state, db, mySeat(), c)[k];
  if (!x || store.busy) return false;
  const acts = [{ t: 'STACK_PUSH', items: [{ ref: c.ref, name: c.name, when: 'activated', i: 0, text: x.effect, owner: c.owner, srcs: [id] }] },
    { t: 'MOVE', ids: [id], to: 'graveyard', cycle: true }, ...(x.life ? [{ t: 'LIFE', d: -x.life, seat: c.owner }] : [])];
  pauseAuto(true);
  try { for (const [n, a] of acts.entries()) if (!(await dispatch(a, !n)).before) return true; } finally { pauseAuto(false); }
  const own = [x.mana && costText(x.mana) + ' mana', ...x.other].filter(Boolean);
  toast(x.by ? `Cycled for free: ${x.by}.` : own.length ? `Pay it yourself: ${own.join(', ')}.` : `${c.name} is cycled.`);
  return true;
}

async function activate(id, i) {
  const c = store.state?.cards[id], a = c && zoneOf(store.state, id) === 'battlefield' && abilitiesOf(c)[i];
  if (!a || store.busy) return;
  const why = cantPay(c, a.pay, (parseInt(face(db, c).loyalty) || 0) + (c.loy || 0));
  if (why) { toast(why); return; }
  const item = { ref: c.ref, name: c.name, ...(c.flipped && { flipped: true }), when: 'activated', i, ...(c.owner && { owner: c.owner }), srcs: [id], ...levelMark(printed(db, c), c) };
  const acts = [...(a.resolves ? [{ t: 'STACK_PUSH', items: [item] }] : []), ...payment(c, a.pay)];
  pauseAuto(true);                                        // it mustn't resolve before it's paid for
  try { for (const [k, x] of acts.entries()) if (!(await dispatch(x, !k)).before) return; } finally { pauseAuto(false); }
  const own = [a.pay.mana && costText(a.pay.mana) + ' mana', ...a.pay.other].filter(Boolean);
  if (own.length) toast(`Pay it yourself: ${own.join(', ')}.`);
}
