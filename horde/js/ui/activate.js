// Activating an ability from a card's menu: it goes on the stack, then what the table can pay is paid, so what the costs set off
// resolves before it (602.2). Reading them: activated.js (pure).
import { db } from '../scryfall.js';
import { zoneOf } from '../game.js';
import { face, isFaceDown } from '../rules.js';
import { cantPay, costText, payment, readActivated, worthOffering } from '../activated.js';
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
  return group('Activate', `${c.name}: activate`, items);
}

async function activate(id, i) {
  const c = store.state?.cards[id], a = c && zoneOf(store.state, id) === 'battlefield' && abilitiesOf(c)[i];
  if (!a || store.busy) return;
  const why = cantPay(c, a.pay, (parseInt(face(db, c).loyalty) || 0) + (c.loy || 0));
  if (why) { toast(why); return; }
  const item = { ref: c.ref, name: c.name, ...(c.flipped && { flipped: true }), when: 'activated', i, ...(c.owner && { owner: c.owner }), srcs: [id] };
  const acts = [...(a.resolves ? [{ t: 'STACK_PUSH', items: [item] }] : []), ...payment(c, a.pay)];
  pauseAuto(true);                                        // it mustn't resolve before it's paid for
  try { for (const [k, x] of acts.entries()) if (!(await dispatch(x, !k)).before) return; } finally { pauseAuto(false); }
  const own = [a.pay.mana && costText(a.pay.mana) + ' mana', ...a.pay.other].filter(Boolean);
  if (own.length) toast(`Pay it yourself: ${own.join(', ')}.`);
}
