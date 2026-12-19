// Keyboard shortcuts.
import { db } from '../scryfall.js';
import { survivorsTurn, zoneOf } from '../game.js';
import { canTurnOver, isWalker, survivorCanAttack } from '../rules.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch, undo } from './dispatch.js';
import { primary } from './turn.js';
import { afterResolve, attackWith, castIds, flipCard, playChooser } from './cards.js';
import { closeMenu, menuBack } from './menu.js';
import { closePanel, togglePanel } from './sidepanel.js';
import { choosingBlock, chooseBlocker, stopBlocking } from './blocking.js';
import { hideZoom } from './zoom.js';
import { cardKeyWorks, closesShownCard, isFlipKey, isTextEntry, keyStaysOnControl, menuItemFor, panelKeyTab, pileKeyAction, shortcutKey, worksWhileHordePlays } from './keyrules.js';
import { shuffleMine } from './mydeck.js';
import { hideCard, showingCard } from './showcard.js';
import { canBlock } from './blockrules.js';
import { cycle, cycleItems } from './activate.js';
import { clearSel, selIds } from './select.js';
import { clickAction } from './clickrules.js';
import { handCardFor } from './handhover.js';

/* =================== keyboard =================== */
// The card under the mouse, found from where the pointer last was rather than from :hover.
// :hover goes stale when a render replaces or moves the card under a still mouse (tapping a
// token or land stack re-keys it, so a second T found nothing until the mouse moved).
let pointer = null;
document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') pointer = [e.clientX, e.clientY]; }, { passive: true, capture: true });
document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
function hoveredCard() {
  if (pointer) {
    const under = document.elementFromPoint(pointer[0], pointer[1]);
    const card = handCardFor(under) || under?.closest('.card');
    return card && !card.classList.contains('ghost') && card._ids ? card : null;
  }
  const l = document.querySelectorAll('.card:hover'); return l[l.length - 1] || null;
}
// The Horde pile under the mouse ('library', 'graveyard', 'exile'), if any.
function hoveredPile() {
  const el = pointer ? document.elementFromPoint(pointer[0], pointer[1]) : document.querySelector('.pile:hover');
  const id = el?.closest('.pile')?.id || '';
  return id.startsWith('pile-') ? id.slice(5) : null;
}
// The big reveal's card and a pile viewer's cards aren't table cards, so they're found by their data-id.
function hoveredFlipId() {
  const card = hoveredCard();
  if (card) return card._ids[0];
  const el = pointer ? document.elementFromPoint(pointer[0], pointer[1]) : document.querySelector('.rs-card:hover, .vcard:hover');
  const shown = el?.closest('#reveal-show.on .rs-card[data-id], #viewer.on .vcard[data-id], #dig.on .vcard[data-id]');
  return shown ? +shown.dataset.id : null;
}
// F (or R): turn over the card under the mouse: a double-faced card transforms in any zone of the table
// (your hand, the reveal, the big reveal, a pile viewer and the stack too); any other card turns face down
// or up, on the battlefield or in a hand. It works while the Horde plays its turn (a card it reveals may need its other face).
function flipHovered() {
  const id = hoveredFlipId(), c = store.state?.cards[id];
  if (!c || !canTurnOver(db, c, zoneOf(store.state, id))) return false;
  flipCard(id);
  return true;
}
// How the focus last moved: a click, or the keyboard (Tab). See keyStaysOnControl.
let focusByPointer = true;
document.addEventListener('pointerdown', () => { focusByPointer = true; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Tab') focusByPointer = false; }, true);
// ? opens the side panel's Shortcuts tab (the top bar has no Keys button: the panel has the tab).
const toggleKeys = () => togglePanel('keys');

// Letter keys: the open menu's item with that letter, else an action on the card under the mouse.
function letterKey(k) {
  if (store.menuState) {
    const i = menuItemFor(store.menuState.items, k);
    if (i >= 0) { $(`#menu [data-i="${i}"]`)?.click(); return true; }
    return false;
  }
  if (!store.busy && pileKeyAction(k, hoveredPile()) === 'mill') {
    if (store.state.zones.library.length) dispatch({ t: 'MILL', n: 1 });
    return true;
  }
  const el = hoveredCard();
  if (el?._ids && !store.busy) {
    // Over a selected card, the key reaches the whole selection (all on one battlefield), led by this card.
    const sel = selIds(el._ids), ids = sel === el._ids ? [el._ids[0]] : sel;
    const id = ids[0], c = store.state.cards[id];
    if (!c) return false;
    const zone = zoneOf(store.state, id);
    const mv = to => dispatch({ t: 'MOVE', ids, to });
    const ok = cardKeyWorks(k, zone, c.owner);
    switch (k) {
      case 't': if (ok) { dispatch({ t: 'TAP', ids, v: !c.tapped }); return true; } break;
      case 'd': if (ok) { mv('graveyard').then(afterResolve); return true; } break;
      case 's': if (ok) { dispatch({ t: 'MOVE', ids, to: 'graveyard', sac: true }); return true; } break;
      case 'e': if (ok) { mv('exile').then(afterResolve); return true; } break;
      case 'c': if (ok && cycleItems(c).length) { cycle(id); return true; } break;
      case 'h': if (ok) { mv('hand'); return true; } break;
      case 'p': if (!ok) break;
        // From an area, P asks how (face up, transformed, face down), as a click does; P again plays it face up.
        if (clickAction(zone, c, store.state.phase) === 'choose') { const r = el.getBoundingClientRect(); playChooser(id, r.left + r.width / 2, r.top + r.height / 2); }
        else castIds([id]);
        return true;
      case 'a': if (c.owner && c.creature && zone === 'battlefield' && survivorsTurn(store.state) && store.state.step !== 'blocks' && (c.attacking || survivorCanAttack(store.state, db, c))) {
        // The selected creatures that can join (or leave) the attack as this one does.
        dispatch({ t: 'ATTACK', ids: attackWith(ids, c), v: !c.attacking }, false); return true;
      } break;
      case 'b': if (zone === 'battlefield' && canBlock(store.state, c)) { chooseBlocker(id); return true; } break;
      case '+': case '=': case '-': {
        if (!ok) break;
        const d = k === '-' ? -1 : 1;
        // Each card its own kind of counter (a selection may mix creatures, planeswalkers and others): one undo step.
        const kindOf = x => zone !== 'battlefield' ? 'generic' : isWalker(db, x) ? 'loyalty' : x.creature ? '' : 'generic';
        const kinds = new Map();
        for (const i of ids) { const kd = kindOf(store.state.cards[i]); kinds.set(kd, [...kinds.get(kd) || [], i]); }
        [...kinds].forEach(([kind, of], i) => dispatch({ t: 'COUNTER', ids: of, d, ...(kind ? { kind } : {}) }, i === 0));
        return true;
      }
    }
  }
  if (panelKeyTab(k)) { togglePanel(panelKeyTab(k)); return true; }
  const me = mySeat();
  if (store.busy && !worksWhileHordePlays(k)) return false;
  switch (k) {
    case 'n': if (store.state.seats?.[me]?.deckName) { dispatch({ t: 'SEAT_DRAW', seat: me, n: 1 }); return true; } break;
    case 's': return zoneOf(store.state, hoveredCard()?._ids[0]) !== 'battlefield' && shuffleMine();        // (there S is Sacrifice)
    case 'u': if (store.state.seats?.[me]?.deckName) { dispatch({ t: 'UNTAP_ALL', seat: me }); return true; } break;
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
  if (e.key === 'Escape' && $('#dig.on')) return;      // dig.js closes it (capture phase)
  if (e.key === 'Escape' && !store.menuState && choosingBlock()) { stopBlocking(); return; }
  if (e.key === 'Escape') { if (!store.menuState) clearSel(); closeMenu(); hideZoom(); closePanel(); $$('.drawer.on, #viewer.on, #view-menu.on').forEach(x => x.classList.remove('on')); return; }
  // Backspace or ← in a submenu goes back to the menu it came from.
  if ((e.key === 'Backspace' || e.key === 'ArrowLeft') && store.menuState && menuBack()) { e.preventDefault(); return; }
  const inGame = store.state && $('#setup').classList.contains('off');
  if ((e.key === '?' || (e.key === '/' && e.shiftKey)) && inGame) { toggleKeys(); return; }
  // While a dialog is open, or a key is held down, game keys do nothing (menus still take their letters).
  // The side panel and the deck drawer don't block them: the panel opens by itself in the Horde's main phase.
  if (e.repeat || !inGame) return;
  // F (or R) transforms the card under the mouse, even while the Horde is playing its turn.
  // With a menu open, the menu's Transform item takes it instead (below).
  if (!store.menuState && !e.metaKey && !e.ctrlKey && !e.altKey && isFlipKey(shortcutKey(e.key)) && flipHovered()) { e.preventDefault(); return; }
  if (!store.menuState && document.querySelector('.modal.on')) return;
  const k = !e.metaKey && !e.ctrlKey && !e.altKey ? shortcutKey(e.key) : null;
  if (k && letterKey(k)) { e.preventDefault(); return; }
  if (e.key === ' ' || e.key === 'Enter') {
    // A button keeps focus after a mouse click, so Space/Enter would press it again instead of
    // the main button. Only a control reached with the keyboard (Tab) keeps its own Space/Enter.
    if (keyStaysOnControl(target?.matches('button, a[href], summary, input, select, [tabindex]'), focusByPointer)) return;
    e.preventDefault();
    if (target && target !== document.body) target.blur?.();
    if (!store.menuState && !$('#result').classList.contains('on')) primary();
  }
});
