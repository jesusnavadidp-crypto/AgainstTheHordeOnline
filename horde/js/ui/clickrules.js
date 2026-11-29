// What a left click does (Arena-style), as small pure helpers so tests can import them (no DOM at load).
// Right click, or a long press on touch, always opens the card's full menu; Undo fixes a misclick.
import { isArea } from '../game.js';

// A left click on a card: its main action. `zone` as zoneOf names it, `c` the card (the top of its pile),
// `phase` the game's phase. Returns 'tap', 'play', 'block' or 'menu' (open the full menu, as right click).
export function clickAction(zone, c, phase) {
  if (!c) return null;
  if (zone === 'battlefield') {
    // A Horde attacker: pick which of your creatures blocks it. Once blocked, the menu (Unblock, Kill…).
    if (!c.owner && c.attacking && phase === 'combat') return c.blocked ? 'menu' : 'block';
    return 'tap';
  }
  if (zone === 'hand') return 'play';
  // A Survivor's commander, and any card in an area (on any board): play, as P does.
  if (isArea(zone)) return 'play';
  if (zone === 'command') return c.owner ? 'play' : 'menu';
  // The reveal and the stack (Resolved / Countered are buttons on the card), graveyards, exile,
  // libraries seen in a viewer: no one obvious action, so the menu.
  return 'menu';
}

// A left click on a pile opens it: its menu or the pile viewer. The Horde's library opens its menu too
// (owner's playtest, 2026-11-29): milling stays on M, so a stray click never mills.
export function pileClickAction(pile) {
  return 'open';
}

// A press on touch held this long without moving opens the card's menu (as right click).
export const LONG_PRESS_MS = 500;
