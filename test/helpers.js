// Small builders shared by the tests: a Horde game, a Survivor seat, and a run of actions.
import { initState, reduce, zoneOf } from '../horde/js/game.js';

export const DECK = { key: 'test', name: 'Test', haste: 'all', rules: 'Test rules.' };

/** A Horde card entry, as deck.js builds them. */
export const card = (name, extra = {}) => ({ ref: name.toLowerCase(), name, type: 'card', ...extra });
export const token = (name, extra = {}) => ({ ref: name.toLowerCase(), name, type: 'token', creature: true, ...extra });

/** A new game whose Horde library is `entries`, top card first. */
export function game(entries, opts = {}, deck = {}) {
  return initState({ deck: { ...DECK, ...deck }, entries, opts: { life: 20, hordeLife: false, ...opts } });
}

/** Apply actions in order. */
export const run = (s, ...actions) => actions.reduce(reduce, s);

/** Finish the three setup turns, so the Horde is ready to take turn 1. */
export const skipSetup = s => run(s, ...[3, 2, 1].map(n => ({ t: 'END_SURVIVOR_TURN', setupLeft: n })));

/** Put the top `n` cards of the Horde library onto the battlefield (or the stack, for spells). */
export const castTop = (s, n = 1) => run(s, ...Array(n).fill({ t: 'REVEAL' }), { t: 'CAST_REVEALED' });

/** Resolve what is on the top of the stack as it is (or `how`: 'countered', 'skipped'). */
export const pop = (s, how) => run(s, { t: 'STACK_POP', ids: [s.stack.at(-1).id], ...(how && { how }) });
/** Triggers of the same ability as one entry, with a source for each: what the tests count. `of` and `amt` add up. */
export function tally(items) {
  const by = new Map();
  for (const x of items) {
    const k = [x.name, x.when, x.i, x.owner, x.part].join('|'), y = by.get(k);
    if (!y) { by.set(k, { ...x }); continue; }
    y.srcs = [...y.srcs, ...x.srcs];
    if (x.of) y.of = [...new Set([...y.of || [], ...x.of])];
    if (x.amt) y.amt = (y.amt || 0) + x.amt;
  }
  return [...by.values()];
}

/** Ids of the cards with this name, in id order. */
export const idsOf = (s, name) => Object.values(s.cards).filter(c => c.name === name).map(c => c.id);
export const idOf = (s, name) => idsOf(s, name)[0];

export { zoneOf };
