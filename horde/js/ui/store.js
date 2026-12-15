// The browser's shared mutable state, in one object so every module reads and writes the same values
// (an importer can't reassign an exported `let`). Plus who "I" am at this table.
import { $ } from './dom.js';

export const SAVE = 'horde.save.v1';

export const store = {
  state: null,
  history: [],                // our undo stack (offline)
  busy: false,
  dismissed: {},
  viewSeat: null,             // whose Survivor board the dock shows
  net: null,
  online: null,
  createWith: null,           // state to open a new room with, once connected
  lastActAt: 0,               // when the last action arrived (to tell a stalled Horde turn from a running one)
  counting: null,             // the Horde's strikes being counted down: { base state, life, poison, done } (see fx.js)
  struck: null,               // the action (END_COMBAT or SURVIVOR_ATTACK) whose hits fx.js animated with sound (see sound.js cueState)
  striking: false,            // combat damage is being dealt, hit by hit (see fx.js)
  lastMenuAt: [200, 200],
  menuState: null,
  mullPick: null,             // cards chosen to go to the bottom, while keeping
  drag: null,
  sel: { side: null, ids: [] }, // the box selection, on this screen only (see select.js)
};

export function mySeat() { return store.online ? store.online.me.id : 'local'; }
export function myDisplayName() { return store.online ? store.online.me.name : (($('#net-name').value || '').trim() || 'You'); }
