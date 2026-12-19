// What can be done with a card: playing it, turning it over, attaching it, its buttons, and what a click on it does.
// Its menu: cardmenu.js. The piles' menus: pilemenus.js.
import { db } from '../scryfall.js';
import { isArea, zoneOf } from '../game.js';
import { isSpellCard } from '../rules.js';
import { store } from './store.js';
import { dispatch } from './dispatch.js';
import { enterMain } from './turn.js';
import { openMenu } from './menu.js';
import { openCardMenu, playItems } from './cardmenu.js';
import { attackClicks, blockClick, chooseBlocker } from './blocking.js';
import { pickClick } from './deck.js';
import { cycle } from './activate.js';
import { survivorCanAttack } from '../rules.js';
import { clickAction, toTurn } from './clickrules.js';
import { attachable } from './droprules.js';
import { selIds } from './select.js';
import { handCardFor } from './handhover.js';
import { counterSpell, resolveSpell } from './stack.js';

/* =================== card actions =================== */
// `undoable` false: part of an undo step already begun (a drag's later steps).
export function castIds(ids, undoable = true) {
  // Spells go on the stack until they resolve.
  const spells = ids.filter(id => isSpell(store.state.cards[id])), perms = ids.filter(id => !spells.includes(id));
  const done = [];
  if (spells.length) done.push(dispatch({ t: 'MOVE', ids: spells, to: 'stack' }, undoable));
  if (perms.length) done.push(dispatch({ t: 'MOVE', ids: perms, to: 'battlefield' }, undoable && !spells.length));
  return Promise.all(done);
}

// An instant or sorcery, on the face it shows (the back of Agadeem's Awakening is a land). Face down, it's a permanent.
export const isSpell = c => isSpellCard(db, c);

// Turn a card over (button, menu, F): a double-faced card transforms, any other turns face down or up.
// It works while the Horde plays its turn, without an undo step then, so Undo still takes back the whole turn.
export function flipCard(id) {
  const c = store.state?.cards[id];
  if (!c) return;
  dispatch({ t: 'FLIP', ids: [id], dfc: !!db[c.ref]?.back }, !store.busy);
}

// Play cards from an area `flipped` side up (playChoices): turn over the ones that aren't (FLIP), then play
// them as P does, in one undo step. The FLIP goes first and the play waits for it, so in a room the play
// sees the face it enters on (a transformed card may be a land, a face-down card is a 2/2 permanent).
export function playAs(ids, flipped) {
  const s = store.state, turn = toTurn(ids.map(id => s.cards[id]), flipped);
  if (!turn.length) return castIds(ids);
  return dispatch({ t: 'FLIP', ids: turn, dfc: !!db[s.cards[turn[0]].ref]?.back }).then(r => {
    const left = ids.filter(id => store.state?.cards[id] && isArea(zoneOf(store.state, id)));
    if (r.before && left.length) return castIds(left, false);
  });
}
// A click or P on a card in an area: a small menu at the card asks how to play it (Esc or a click away cancels).
export function playChooser(id, x, y) {
  const c = store.state?.cards[id];
  if (!c) return;
  openMenu(x, y, { title: c.name, items: playItems(c, () => [id]) });
}

export function afterResolve() {
  const over = () => store.state?.phase === 'resolve' && !store.state.stack.length && !store.state.pending.length;
  if (over()) setTimeout(() => { if (over()) enterMain('resolve'); }, 450);
}

document.addEventListener('click', e => {
  const b = e.target.closest('.act');
  if (!b || !store.state) return;
  e.stopPropagation();
  const card = b.closest('.card');
  const ids = card._ids;
  const c = store.state.cards[ids[0]];
  switch (b.dataset.act) {
    case 'block': chooseBlocker(ids[0]); break;
    case 's-attack': {
      const id = c.attacking ? ids.find(i => store.state.cards[i].attacking) : ids.find(i => !store.state.cards[i].attacking);
      if (id != null) dispatch({ t: 'ATTACK', ids: [id], v: !c.attacking }, false);
      break;
    }
    case 'unblock': dispatch({ t: 'BLOCK', ids: [ids[0]], v: false }); break;
    case 'kill': dispatch({ t: 'MOVE', ids: [ids[0]], to: 'graveyard' }); break;
    case 'resolve': resolveSpell(c.id); break;
    case 'counter': counterSpell(c.id); break;
    case 'cycle': cycle(c.id); break;
  }
});

/** Of the cards `ids`, the creatures that can join the attack (or leave it) as `c` does. */
export const attackWith = (ids, c) => ids.filter(i => {
  const x = store.state.cards[i];
  return x.creature && !x.attacking === !c.attacking && (c.attacking || survivorCanAttack(store.state, db, x));
});

// A left click on a card (after the double-click window): its main action (see clickAction).
// On a selected card, tapping reaches the whole selection (the clicked card says tap or untap).
export function cardMainAction(card, x, y) {
  if (!card.isConnected || store.busy || !store.state) return;
  const sel = selIds(card._ids), id = sel[0], c = store.state.cards[id];
  if (!c) return;
  if (pickClick(card._ids) || blockClick(card._ids)) return;
  switch (clickAction(zoneOf(store.state, id), c, store.state.phase, { attack: attackClicks(c), blocks: store.state.step === 'blocks' })) {
    case 'tap': dispatch({ t: 'TAP', ids: sel === card._ids ? [id] : sel, v: !c.tapped }); break;
    case 'play': castIds([id]); break;
    case 'choose': playChooser(id, x, y); break;
    case 'block': chooseBlocker(id); break;
    case 'attack': dispatch({ t: 'ATTACK', ids: sel === card._ids ? [id] : attackWith(sel, c), v: !c.attacking }, false); break;
    case 'menu': openCardMenu(card, x, y); break;
  }
}

// Right click (a long press on touch: drag.js): the card's full menu, at once.
document.addEventListener('contextmenu', e => {
  const card = e.target instanceof Element ? handCardFor(e.target) || e.target.closest('.card') : null;
  if (!card || card.classList.contains('ghost') || !card._ids || !store.state) return;
  e.preventDefault();
  // A Mac's Ctrl click also fires this as the button goes down: drag.js handles it when the button comes up.
  if (store.drag?.menu && !store.drag.started && store.drag.el === card) return;
  openCardMenu(card, e.clientX, e.clientY);
});

// Auras and Equipment can be attached to a permanent: from the card menu, or by dropping them on it.
export function isAttachable(c) { return attachable(db, c); }
export function attachTo(id, host) {
  return dispatch({ t: 'ATTACH', id, host, aura: /\bAura\b/.test(db[store.state.cards[id].ref]?.type || '') });
}
