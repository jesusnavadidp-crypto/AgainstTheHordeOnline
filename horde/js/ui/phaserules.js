// The phase bar's rules (pure, tested): which steps a turn has, where the marker walks, what a player can click.
import { survivorsTurn } from '../game.js';
const HORDE = [['untap', 'Untap'], ['reveal', 'Reveal'], ['spells', 'Spells'], ['main', 'Main'], ['combat', 'Combat'], ['end', 'End']];
const SURVIVORS = [['untap', 'Untap'], ['draw', 'Draw'], ['main1', 'Main 1'], ['combat', 'Combat'], ['main2', 'Main 2'], ['end', 'End']];
const KINDS = { horde: HORDE, survivors: SURVIVORS, setup: SURVIVORS };     // setup turns are full turns
const SETUP_STOPS = 3 * SURVIVORS.length;
const mk = kind => KINDS[kind].map(([id, label]) => ({ id, label }));
export const stepsOf = mk;
export const titleOf = (kind, turn) => kind === 'setup' ? `Setup turn ${turn} of 3` : kind === 'horde' ? `Horde turn ${turn}` : `Survivors turn ${turn}`;
const HORDE_AT = { 'horde-ready': 'untap', horde: 'reveal', resolve: 'spells', main: 'main', combat: 'combat' };

// Once the Survivors have attacked ('blocks') they are still in combat.
const stepAt = s => (s.step === 'blocks' ? 'combat' : s.step || 'main1');
/** The bar for a state: { kind: 'horde'|'survivors'|'setup', side: 'horde'|'survivors', turn, title, steps, at }. */
export function track(s) {
  if (s.phase === 'setup') {
    const n = 4 - s.setupLeft;
    return { kind: 'setup', side: 'survivors', turn: n, title: titleOf('setup', n), steps: mk('setup'), at: stepAt(s) };
  }
  if (s.phase === 'survivors') {
    return { kind: 'survivors', side: 'survivors', turn: s.turn, title: titleOf('survivors', s.turn), steps: mk('survivors'), at: stepAt(s) };
  }
  const turn = s.phase === 'horde-ready' ? s.turn + 1 : s.turn;
  return { kind: 'horde', side: 'horde', turn, title: titleOf('horde', turn), steps: mk('horde'), at: HORDE_AT[s.phase] || 'untap' };
}

/** Combat's own steps, shown under Combat while it lasts; null outside it. `striking`: the damage is being dealt (the
 * animation). The Horde's attackers are declared at once, so its combat waits on blockers; the Survivors' waits on the Horde's once they have attacked. */
export const COMBAT_STEPS = [['attackers', 'Attackers'], ['blockers', 'Blockers'], ['damage', 'Damage']];
export function combatStep(s, striking = false) {
  if (s.phase === 'combat') return striking ? 'damage' : 'blockers';
  return survivorsTurn(s) && (striking || s.step === 'combat') ? (striking ? 'damage' : 'attackers') : survivorsTurn(s) && s.step === 'blocks' ? 'blockers' : null;
}

// One straight line through the whole game: setup turns, then Horde turn 1, Survivors turn 1, Horde turn 2…
const pos = t => {
  const i = KINDS[t.kind].findIndex(([id]) => id === t.at);
  return t.kind === 'setup' ? (t.turn - 1) * 6 + i : SETUP_STOPS + (t.turn - 1) * 12 + (t.kind === 'horde' ? 0 : 6) + i;
};
const stopAt = p => {
  if (p < SETUP_STOPS) return { kind: 'setup', side: 'survivors', turn: Math.floor(p / 6) + 1, at: SURVIVORS[p % 6][0] };
  const q = p - SETUP_STOPS, r = q % 12, kind = r < 6 ? 'horde' : 'survivors';
  return { kind, side: kind, turn: Math.floor(q / 12) + 1, at: KINDS[kind][r % 6][0] };
};
const MAX_WALK = 8;

/** The stops ({ kind, side, turn, at }) the marker walks through to get from one bar to the next, the last being the new one.
 * A small move (forward or back) goes stop by stop; a big jump (new game, rejoin, a long undo) goes straight there. */
export function path(prev, next) {
  const to = { kind: next.kind, side: next.side, turn: next.turn, at: next.at };
  if (!prev) return [to];
  const a = pos(prev), b = pos(next);
  if (a === b || Math.abs(b - a) > MAX_WALK) return a === b ? [] : [to];
  const out = [];
  for (let p = a + Math.sign(b - a); p !== b; p += Math.sign(b - a)) out.push(stopAt(p));
  out.push(to);
  return out;
}

/** The step ids a player can click now. `busy`: the Horde is playing; `reveal`: a revealed card waits for Continue. */
export function clickable(s, busy = false, reveal = false) {
  const out = new Set();
  if (busy || reveal || !s) return out;
  if (survivorsTurn(s) && s.step === 'blocks') out.add('main2');                   // deals the damage
  else if (survivorsTurn(s)) for (const id of ['main1', 'combat', 'main2', 'end']) { if (id !== (s.step || 'main1')) out.add(id); }
  else if (s.phase === 'horde-ready') out.add('reveal');
  else if (s.phase === 'resolve') { if (!s.stack.length) out.add('main'); }
  else if (s.phase === 'main') out.add('combat');
  else if (s.phase === 'combat') out.add('end');
  return out;
}

/** What the primary button does on the Survivors' turn: 'attack' (attackers are marked: from any step), 'damage' (they
 * have attacked, the Horde may block), 'end',
 * 'combat', 'main2'. `creatures`: any Survivor has a creature on the battlefield; with none (paper cards
 * and no deck here) the steps are pointless, so it just ends the turn. */
export function survivorPrimary(step, attackers, creatures) {
  if (step === 'blocks') return 'damage';
  if (attackers > 0) return 'attack';
  if (!creatures) return 'end';
  return { main1: 'combat', combat: 'main2', main2: 'end' }[step || 'main1'] || 'end';
}
export const SURVIVOR_PRIMARY_TEXT = { combat: 'To combat ⚔', main2: 'To main phase 2', end: 'End turn — the Horde moves' };
