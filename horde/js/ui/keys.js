// Keyboard shortcuts.
import { db } from '../scryfall.js';
import { zoneOf } from '../game.js';
import { isWalker, survivorCanAttack } from '../rules.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch, undo } from './dispatch.js';
import { primary } from './turn.js';
import { afterResolve, castIds } from './cards.js';
import { closeMenu } from './menu.js';
import { toggleDrawer } from './panels.js';
import { chooseBlocker } from './dock.js';
import { hideZoom } from './zoom.js';
import { closesShownCard, isTextEntry, shortcutKey } from './keyrules.js';
import { hideCard, showableId, showCard, showingCard } from './showcard.js';

/* =================== keyboard =================== */
// The card under the mouse, found from where the pointer last was rather than from :hover.
// :hover goes stale when a render replaces or moves the card under a still mouse (tapping a
// token or land stack re-keys it, so a second T found nothing until the mouse moved).
let pointer = null;
document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') pointer = [e.clientX, e.clientY]; }, { passive: true, capture: true });
document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
function hoveredCard() {
  if (pointer) {
    const card = document.elementFromPoint(pointer[0], pointer[1])?.closest('.card');
    return card && !card.classList.contains('ghost') && card._ids ? card : null;
  }
  const l = document.querySelectorAll('.card:hover'); return l[l.length - 1] || null;
}
// F: whatever card is under the mouse, in any zone (the viewer's cards and the big reveal too).
function showHovered() {
  const id = pointer ? showableId(document.elementFromPoint(pointer[0], pointer[1])) : showableId([...document.querySelectorAll(':hover')].at(-1));
  if (id == null || !store.state?.cards[id]) return false;
  showCard(id);
  return true;
}
function toggleKeys() { $('#keys-help').classList.toggle('on'); }
$('#btn-keys').addEventListener('click', toggleKeys);

// Letter keys: the open menu's item with that letter, else an action on the card under the mouse.
function letterKey(k) {
  if (store.menuState) {
    const i = store.menuState.items.findIndex(it => it !== 'sep' && it.kbd && shortcutKey(it.kbd) === k);
    if (i >= 0) { $(`#menu [data-i="${i}"]`)?.click(); return true; }
    return false;
  }
  const el = hoveredCard();
  if (el?._ids && !store.busy) {
    const id = el._ids[0], c = store.state.cards[id];
    if (!c) return false;
    const zone = zoneOf(store.state, id);
    const mv = to => dispatch({ t: 'MOVE', ids: [id], to });
    switch (k) {
      case 't': if (zone === 'battlefield') { dispatch({ t: 'TAP', ids: [id], v: !c.tapped }); return true; } break;
      case 'd': if (['battlefield', 'hand'].includes(zone)) { mv('graveyard').then(afterResolve); return true; } break;
      case 'e': if (['battlefield', 'hand', 'graveyard', 'stack'].includes(zone)) { mv('exile').then(afterResolve); return true; } break;
      case 'h': if (['battlefield', 'graveyard', 'exile'].includes(zone)) { mv('hand'); return true; } break;
      case 'p': if (zone === 'hand' || (c.owner && zone === 'command')) { castIds([id]); return true; } break;
      case 'a': if (c.owner && c.creature && zone === 'battlefield' && store.state.phase === 'survivors' && (c.attacking || survivorCanAttack(store.state, db, c))) { dispatch({ t: 'ATTACK', ids: [id], v: !c.attacking }, false); return true; } break;
      case 'b': if (!c.owner && c.attacking && store.state.phase === 'combat') { const r = el.getBoundingClientRect(); chooseBlocker(id, r.left + r.width / 2, r.top + r.height / 2); return true; } break;
      // R transforms (F is kept for "show the card full screen", see docs/BACKLOG.md).
      case 'r': if (db[c.ref]?.back) { dispatch({ t: 'FLIP', ids: [id] }); return true; } break;
      case '+': case '=': case '-': {
        if (!['battlefield', 'exile'].includes(zone)) break;
        const d = k === '-' ? -1 : 1;
        const kind = zone !== 'battlefield' ? 'generic' : isWalker(db, c) ? 'loyalty' : c.creature ? undefined : 'generic';
        dispatch({ t: 'COUNTER', ids: [id], d, ...(kind ? { kind } : {}) });
        return true;
      }
    }
  }
  const me = mySeat();
  if (store.busy) return false;
  switch (k) {
    case 'n': if (store.state.seats?.[me]?.deckName) { dispatch({ t: 'SEAT_DRAW', seat: me, n: 1 }); return true; } break;
    case 'u': if (store.state.seats?.[me]?.deckName) { dispatch({ t: 'UNTAP_ALL', seat: me }); return true; } break;
    case 'k': toggleDrawer('#drawer-tokens'); return true;
    case 'l': toggleDrawer('#drawer-log'); return true;
  }
  return false;
}

document.addEventListener('keydown', e => {
  const target = e.target instanceof Element ? e.target : null;
  // A text field in a drawer that has since closed can keep focus (opening one drawer closes the other):
  // it no longer takes typing, so it shouldn't swallow shortcuts either.
  if (isTextEntry(target)) {
    if (!target.closest('.drawer:not(.on), .modal:not(.on)')) return;
    target.blur();
  }
  if (showingCard()) { if (closesShownCard(e.key)) { e.preventDefault(); hideCard(); } return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (e.key === 'Escape') { closeMenu(); hideZoom(); $$('.drawer.on, #viewer.on, #keys-help.on, #view-menu.on').forEach(x => x.classList.remove('on')); return; }
  const inGame = store.state && $('#setup').classList.contains('off');
  if ((e.key === '?' || (e.key === '/' && e.shiftKey)) && inGame) { toggleKeys(); return; }
  // While a dialog is open, or a key is held down, game keys do nothing (menus still take their letters).
  // Side drawers (tokens, log, deck) don't block them: the Tokens drawer opens by itself in the Horde's main phase.
  if (e.repeat || !inGame) return;
  // F shows the card under the mouse full screen, even over the viewer or while the Horde is playing.
  if (!store.menuState && !e.metaKey && !e.ctrlKey && !e.altKey && shortcutKey(e.key) === 'f' && showHovered()) { e.preventDefault(); return; }
  if (!store.menuState && document.querySelector('.modal.on')) return;
  const k = !e.metaKey && !e.ctrlKey && !e.altKey ? shortcutKey(e.key) : null;
  if (k && letterKey(k)) { e.preventDefault(); return; }
  if (e.key === ' ' || e.key === 'Enter') {
    // A button keeps focus after a mouse click, so Space/Enter would press it again instead of
    // the main button. Only a control reached with the keyboard (Tab) keeps its own Space/Enter.
    if (target?.matches('button, a[href], summary, input, [tabindex]') && target.matches(':focus-visible')) return;
    e.preventDefault();
    if (target && target !== document.body) target.blur?.();
    if (!store.menuState && !$('#result').classList.contains('on')) primary();
  }
});
