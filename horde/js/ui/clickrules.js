// What a left click does (Arena-style), as small pure helpers so tests can import them (no DOM at load).
// Right click, or a long press on touch, always opens the card's full menu; Undo fixes a misclick.
import { isArea } from '../game.js';

// A left click on a card: its main action. `zone` as zoneOf names it, `c` the card (the top of its pile),
// `phase` the game's phase. Returns 'tap', 'play', 'choose' (ask how to play it: playChoices), 'block' or
// 'menu' (open the full menu, as right click). `attack`: one of your creatures that can join or leave the attack now,
// in the combat step ('attack'). `blocks`: the Survivors have attacked, and the Horde may block.
export function clickAction(zone, c, phase, { attack = false, blocks = false } = {}) {
  if (!c) return null;
  if (zone === 'battlefield') {
    // An attacker: pick which creatures of the other side block it, or change them. Just marked as blocked: the menu (Unblock, Kill…).
    if (c.attacking && (c.owner ? blocks : phase === 'combat')) return c.blocked && c.blockedBy == null ? 'menu' : 'block';
    if (attack) return 'attack';
    return 'tap';
  }
  if (zone === 'hand') return 'play';
  // Any card in an area (on any board): ask how to play it (face up, transformed, face down), as P does.
  if (isArea(zone)) return 'choose';
  // A Survivor's commander: play it.
  if (zone === 'command') return c.owner ? 'play' : 'menu';
  // The reveal and the stack (Resolved / Countered are buttons on the card), graveyards, exile,
  // libraries seen in a viewer: no one obvious action, so the menu.
  return 'menu';
}

// How a card in an area can be played (owner's playtest, 2026-11-29): face up; then transformed if it has a
// back face, else face down (a nameless 2/2, the FLIP model: `flipped` means the back face on a double-faced
// card and face down on any other, so a double-faced card can't also go face down). `d` is the card's data.
// Each choice says which way up the card enters (`flipped`), the menu's label and a hint.
export function playChoices(d, c) {
  if (!c) return [];
  const out = [{ how: 'front', label: 'Play', flipped: false, kbd: 'P' }];
  if (d?.back) out.push({ how: 'back', label: 'Play transformed', flipped: true, hint: d.back.name });
  else out.push({ how: 'down', label: 'Play face down', flipped: true, hint: '2/2' });
  return out;
}
// Of `cards`, the ones to turn over (FLIP) before playing them `flipped` side up.
export const toTurn = (cards, flipped) => cards.filter(c => c && !!c.flipped !== flipped).map(c => c.id);

// A left click on a pile opens it: its menu or the pile viewer. The Horde's library opens its menu too
// (owner's playtest, 2026-11-29): milling stays on M, so a stray click never mills.
export function pileClickAction(pile) {
  return 'open';
}

// A press on touch held this long without moving opens the card's menu (as right click).
export const LONG_PRESS_MS = 500;
