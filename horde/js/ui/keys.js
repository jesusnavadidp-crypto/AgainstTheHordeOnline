// Keyboard shortcuts.
import { db } from '../scryfall.js';
import { zoneOf } from '../game.js';
import { isWalker } from '../rules.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch, undo } from './dispatch.js';
import { primary } from './turn.js';
import { afterResolve, castIds } from './cards.js';
import { closeMenu } from './menu.js';
import { toggleDrawer } from './panels.js';
import { chooseBlocker } from './dock.js';
import { hideZoom } from './zoom.js';

/* =================== keyboard =================== */
function hoveredCard() { const l = document.querySelectorAll('.card:hover'); return l[l.length - 1] || null; }
function toggleKeys() { $('#keys-help').classList.toggle('on'); }
$('#btn-keys').addEventListener('click', toggleKeys);

// Letter keys: the open menu's item with that letter, else an action on the card under the mouse.
function letterKey(k, e) {
  if (store.menuState) {
    const i = store.menuState.items.findIndex(it => it !== 'sep' && it.kbd === k.toUpperCase());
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
      case 'e': if (['battlefield', 'hand', 'graveyard'].includes(zone)) { mv('exile').then(afterResolve); return true; } break;
      case 'h': if (['battlefield', 'graveyard', 'exile'].includes(zone)) { mv('hand'); return true; } break;
      case 'p': if (c.owner && (zone === 'hand' || zone === 'command')) { castIds([id]); return true; } break;
      case 'a': if (c.owner && c.creature && zone === 'battlefield' && store.state.phase === 'survivors') { dispatch({ t: 'ATTACK', ids: [id], v: !c.attacking }, false); return true; } break;
      case 'b': if (!c.owner && c.attacking && store.state.phase === 'combat') { const r = el.getBoundingClientRect(); chooseBlocker(id, r.left + r.width / 2, r.top + r.height / 2); return true; } break;
      case 'f': if (db[c.ref]?.back) { dispatch({ t: 'FLIP', ids: [id] }); return true; } break;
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
  if (e.target.matches('input, textarea, select')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (e.key === 'Escape') { closeMenu(); hideZoom(); $$('.drawer.on, #viewer.on, #keys-help.on, #view-menu.on').forEach(x => x.classList.remove('on')); return; }
  if ((e.key === '?' || (e.key === '/' && e.shiftKey)) && $('#setup').classList.contains('off')) { toggleKeys(); return; }
  // While a panel or dialog is open, or a key is held down, game keys do nothing (menus still take their letters).
  if (e.repeat) return;
  if (!store.menuState && document.querySelector('.modal.on, .drawer.on, #viewer.on, #result.on, #view-menu.on')) return;
  if (!e.metaKey && !e.ctrlKey && !e.altKey && store.state && $('#setup').classList.contains('off') && /^[a-z+=-]$/i.test(e.key)) {
    if (letterKey(e.key.toLowerCase(), e)) { e.preventDefault(); return; }
  }
  if ((e.key === ' ' || e.key === 'Enter') && store.state && $('#setup').classList.contains('off') && !$('#result').classList.contains('on')) {
    e.preventDefault(); primary();
  }
});
