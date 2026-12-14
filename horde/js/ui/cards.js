// What can be done with a card: its buttons, its menu, attaching, and the Horde's library and graveyard menus.
import { shuffle } from '../deck.js';
import { db } from '../scryfall.js';
import { KW_TOGGLES, blockersOf, isArea, kwForSide, kwName, seatOf, survivorsTurn, zoneOf } from '../game.js';
import { attackTaps, autoLane, boostValues, canTurnOver, defender, describeBoost, face, isFaceDown, isWalker, kwOn, kwState, readBoosts, signedPT } from '../rules.js';
import { $, wait } from './dom.js';
import { myDisplayName, mySeat, store } from './store.js';
import { dispatch, step } from './dispatch.js';
import { renderAll } from './render.js';
import { toast } from './fx.js';
import { enterMain } from './turn.js';
import { openMenu } from './menu.js';
import { lookAtTop, openViewer } from './panels.js';
import { cardClick, showCard } from './showcard.js';
import { chooseBlocker } from './dock.js';
import { afterContinue, revealAck } from './reveal.js';
import { clickAction, pileClickAction, playChoices, toTurn } from './clickrules.js';
import { allCopies } from '../copies.js';
import { areaTargets, attachable } from './droprules.js';
import { runPlan } from './drag.js';
import { selIds } from './select.js';
import { handCardFor } from './handhover.js';
import { group, tidy } from './menurules.js';

/* =================== card actions =================== */
// `undoable` false: part of an undo step already begun (a drag's later steps).
export function castIds(ids, undoable = true) {
  // The Horde's spells go on the stack; a Survivor's stay on their battlefield until they clear them.
  const spells = ids.filter(id => isSpell(store.state.cards[id]) && !store.state.cards[id].owner), perms = ids.filter(id => !spells.includes(id));
  const done = [];
  if (spells.length) done.push(dispatch({ t: 'MOVE', ids: spells, to: 'stack' }, undoable));
  if (perms.length) done.push(dispatch({ t: 'MOVE', ids: perms, to: 'battlefield' }, undoable && !spells.length));
  return Promise.all(done);
}

// An instant or sorcery, on the face it shows (the back of Agadeem's Awakening is a land). Face down, it's a permanent.
const isSpell = c => isFaceDown(db, c) ? false : db[c.ref]?.back ? /\b(Instant|Sorcery)\b/.test(face(db, c).type || '') : c.spell;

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
// The ways to play `c` from an area, as menu items; `ids(k)` the cards each one plays.
function playItems(c, ids) {
  return playChoices(db[c.ref], c).map(ch => ({ label: ch.label, hint: ch.hint, kbd: ch.kbd, fn: k => playAs(ids(k), ch.flipped) }));
}

export function afterResolve() {
  if (store.state.phase === 'resolve' && !store.state.zones.stack.length) setTimeout(() => { if (store.state.phase === 'resolve' && !store.state.zones.stack.length) enterMain('resolve'); }, 450);
}

document.addEventListener('click', e => {
  const b = e.target.closest('.act');
  if (!b || !store.state) return;
  e.stopPropagation();
  const card = b.closest('.card');
  const ids = card._ids;
  const c = store.state.cards[ids[0]];
  switch (b.dataset.act) {
    case 'block': chooseBlocker(ids[0], e.clientX, e.clientY); break;
    case 's-attack': {
      const id = c.attacking ? ids.find(i => store.state.cards[i].attacking) : ids.find(i => !store.state.cards[i].attacking);
      if (id != null) dispatch({ t: 'ATTACK', ids: [id], v: !c.attacking }, false);
      break;
    }
    case 'unblock': dispatch({ t: 'BLOCK', ids: [ids[0]], v: false }); break;
    case 'kill': dispatch({ t: 'MOVE', ids: [ids[0]], to: 'graveyard' }); break;
    case 'resolve': dispatch({ t: 'RESOLVE_STACK', id: c.id }).then(afterResolve); break;
    case 'counter': dispatch({ t: 'RESOLVE_STACK', id: c.id, countered: true }).then(afterResolve); break;
  }
});

// `pile`: how many of `ids` are the clicked pile; the rest are its other copies ("Apply to all").
// `many`: `ids` are a box selection (several different cards), so items for one card only are left out.
export function itemsFor(ids, zone, pile = ids.length, many = false) { return tidy(buildItems(ids, zone, pile, many)); }
function buildItems(ids, zone, pile, many) {
  const c = store.state.cards[ids[0]];
  const I = (label, fn, extra = {}) => ({ label, fn, ...extra });
  const mv = (to, pos) => k => dispatch({ t: 'MOVE', ids: ids.slice(0, k), to, pos });
  const out = [];
  // Double-faced cards: turn to the other face, in any zone (a hand card is then played on that face).
  // Any other card can be turned face down on the battlefield or in a hand (and played face down).
  const d = db[c.ref];
  if (many) { /* one card's face: F on it, or its own menu */ }
  else if (d?.back) out.push(I(`Transform to ${c.flipped ? d.name.split(' // ')[0] : d.back.name}`, () => flipCard(c.id), { kbd: 'F' }));
  else if (canTurnOver(db, c, zone)) out.push(I(c.flipped ? 'Turn face up' : 'Turn face down', () => flipCard(c.id), { kbd: 'F' }));
  const toCommand = c.commander && zone !== 'command' && !many ? I('Return to command zone', mv('command')) : null;
  const counter = (label, d, kind, extra) => I(label, k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d, kind }), extra);
  if (zone === 'battlefield') {
    if (c.owner && c.creature && survivorsTurn(store.state) && (c.attacking || !defender(store.state, db, c)))
      out.push(I(c.attacking ? 'Stop attacking' : 'Attack the Horde', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: !c.attacking }, false)));
    if (store.state.phase === 'combat' && c.creature && !c.owner) {
      out.push(c.attacking
        ? I('Remove from combat', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: false }))
        : I('Add to the attack', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: true, tap: attackTaps(store.state, db, ids.slice(0, k)) })));
      if (c.attacking) out.push(I(c.blocked ? 'Unblock' : 'Block', k => dispatch({ t: 'BLOCK', ids: ids.slice(0, k), v: !c.blocked })));
      if (c.attacking && c.blockedBy != null && !many) out.push(I('Add a blocker…', () => chooseBlocker(c.id, ...store.lastMenuAt, { add: true }), { hint: blockersOf(c).length + ' now' }));
    }
    out.push(I(c.tapped ? 'Untap' : 'Tap', k => dispatch({ t: 'TAP', ids: ids.slice(0, k), v: !c.tapped }), { kbd: 'T' }));
    if (isWalker(db, c)) {
      out.push(counter('+1 loyalty', 1, 'loyalty', { kbd: '+' }));
      out.push(counter('−1 loyalty', -1, 'loyalty', { kbd: '−' }));
    }
    if (pile === 1) {
      if (c.attachedTo) out.push(I(`Unattach from ${store.state.cards[c.attachedTo]?.name || 'it'}`, () => dispatch({ t: 'ATTACH', id: c.id, host: null })));
      else if (!c.creature || isAttachable(c)) out.push(I('Attach to…', () => chooseHost(c.id), { hint: 'Aura, Equipment' }));
    }
    if (toCommand) out.push(toCommand);
    const counters = [];
    if (c.creature) {
      counters.push(I('Add a +1/+1 counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: 1 })));
      if (c.counters) counters.push(I(c.counters > 0 ? 'Remove a +1/+1 counter' : 'Remove a −1/−1 counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: c.counters > 0 ? -1 : 1 })));
      else counters.push(I('Add a −1/−1 counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: -1 })));
    }
    counters.push(counter('Add a counter', 1, 'generic', { hint: 'any kind' }));
    if (c.marks) counters.push(counter('Remove a counter', -1, 'generic'));
    out.push(...group('Counters', 'Counters', counters, { hint: countersHint(c) }));
    const abilities = [];
    if (c.creature) for (const kw of KW_TOGGLES) if (kwForSide(kw, c.owner)) abilities.push(abilityItem(ids, kw));
    if (!many) abilities.push(boostItem(ids));
    out.push(...group('Abilities and bonus', 'Abilities and bonus', abilities));
    out.push('sep');
    out.push(I(c.creature ? 'Destroy' : 'Destroy / sacrifice', mv('graveyard'), { danger: true, kbd: 'D' }));
    out.push(I('Exile', mv('exile'), { kbd: 'E' }));
    const move = [c.owner ? I('Return to hand', mv('hand')) : I('Return to Horde hand', mv('hand'), { hint: 'recast next turn' }),
      I('Top of library', mv('library', 'top')), I('Bottom of library', mv('library', 'bottom')), 'sep'];
    if (c.owner) {
      const cur = c.lane || autoLane(db, c);
      for (const [ln, label] of [['cre', 'Creatures'], ['land', 'Lands'], ['oth', 'Other permanents']])
        if (ln !== cur) move.push(I(`${label} lane`, k => dispatch({ t: 'LANE', ids: ids.slice(0, k), lane: ln === autoLane(db, c) ? null : ln })));
    }
    move.push(areaItem(ids));
    if (!c.owner && store.state.seats?.[mySeat()]) move.push(I(c.orig === mySeat() ? 'Take it back' : 'Gain control of it', k => dispatch({ t: 'TAKE', ids: ids.slice(0, k), seat: mySeat(), to: 'battlefield' })));
    else if (c.owner && c.orig !== undefined) move.push(I('Give it back', k => dispatch({ t: 'TAKE', ids: ids.slice(0, k), seat: c.orig || undefined, to: 'battlefield' })));
    out.push(...group('Move to', 'Move to', move));
    // Token and copy options live in the Clone submenu; without it (face down) they stand alone.
    const more = [];
    if (c.token && !many) more.push(I('Create more of this token', n => dispatch({ t: 'CREATE', ref: c.ref, name: c.name, creature: c.creature, n, owner: c.owner })));
    const unCopy = c.copy && !many ? I(`Stop being a copy (${c.copy.name})`, () => dispatch({ t: 'COPY', id: c.id, of: null })) : null;
    out.push('sep');
    if (!many && !isFaceDown(db, c)) out.push(cloneItem(c, more, unCopy));
    else { out.push(...more); if (unCopy) out.push(unCopy); }
  } else if (zone === 'stack') {
    if (toCommand) out.push(toCommand);
    out.push(I('Resolved', () => { dispatch({ t: 'RESOLVE_STACK', id: c.id }).then(afterResolve); }));
    out.push(I('Countered', () => { dispatch({ t: 'RESOLVE_STACK', id: c.id, countered: true }).then(afterResolve); }));
    out.push(I('Exile it', () => { dispatch({ t: 'MOVE', ids: [c.id], to: 'exile' }).then(afterResolve); }));
  } else if (zone === 'reveal') {
    return out.filter(it => it.kbd === 'F');
  } else {
    // hand, graveyard, exile, library, an area (any card in an area can be played from it, face up,
    // transformed or face down: playChoices)
    if (toCommand) out.push(toCommand);
    if (isArea(zone)) out.push(...playItems(c, k => ids.slice(0, k)));
    else out.push(I(c.owner ? (isSpell(c) ? 'Cast it' : ['hand', 'command', 'library'].includes(zone) ? 'Play it' : 'Put onto the battlefield')
      : isSpell(c) ? 'Cast it now' : 'Put onto the battlefield', k => castIds(ids.slice(0, k))));
    if (zone !== 'hand') out.push(I(c.owner ? 'Put into hand' : "Put into Horde's hand", mv('hand')));
    if (zone !== 'graveyard') out.push(I(zone === 'hand' ? 'Discard' : 'Put into graveyard', mv('graveyard'), { danger: zone === 'hand' }));
    if (zone !== 'exile') out.push(I('Exile', mv('exile')));
    if (zone === 'exile' || isArea(zone)) {        // suspend, time counters, adventures…
      const counters = [counter('Add a counter', 1, 'generic', { hint: 'any kind' })];
      if (c.marks) counters.push(counter('Remove a counter', -1, 'generic'));
      out.push(...group('Counters', 'Counters', counters, { hint: countersHint(c) }));
    }
    out.push(...group('Move to', 'Move to', [I('Top of library', mv('library', 'top')), I('Bottom of library', mv('library', 'bottom')), areaItem(ids)]));
  }
  if (!many && !isFaceDown(db, c)) { out.push('sep'); out.push(I('Show full screen', () => showCard(c.id), { hint: 'double click' })); }
  return out;
}
// What a card has now, for the "Counters ›" line: its +1/+1 or −1/−1 total, then any-kind counters ("+2 ◆ 3").
function countersHint(c) {
  return [c.counters ? (c.counters > 0 ? '+' : '−') + Math.abs(c.counters) : '', c.marks ? '◆ ' + c.marks : ''].filter(Boolean).join(' ');
}

// "Clone ›": token copies of a card on your board or the Horde's (its own amount, starting at the menu's), or the card
// becoming a copy of another one.
function cloneItem(c, more = [], unCopy = null) {
  const dfc = !!db[c.ref]?.back;
  const make = (n, owner) => {
    const go = () => dispatch({ t: 'CLONE', id: c.id, n, owner, dfc });
    if (owner && !store.state.seats?.[owner]) dispatch({ t: 'SEAT', seat: owner, name: myDisplayName() }, false).then(go); else go();
  };
  return { label: 'Clone', sub: k => ({ title: `Clone ${c.name}`, max: 100, amt: Math.min(k, 100), all: false, items: [
    { label: 'Token copy on my board', fn: n => make(n, mySeat()) },
    { label: "Token copy on the Horde's board", fn: n => make(n, undefined) },
    ...more,                                    // "Create more of this token": this submenu's amount
    'sep',
    { label: 'Become a copy of…', fn: () => chooseCopy(c.id) },
    ...(unCopy ? [unCopy] : []),
  ] }) };
}
// The card becomes a copy of another card on a battlefield: pick it from a list grouped like "Attach to…".
function chooseCopy(id) {
  const s = store.state, c = s.cards[id];
  const bf = [...(s.seats?.[mySeat()]?.zones.battlefield || []), ...s.zones.battlefield,
    ...Object.values(s.seats || {}).filter(st => st.id !== mySeat()).flatMap(st => st.zones.battlefield)];
  const whose = h => h.owner ? (h.owner === mySeat() ? 'yours' : seatOf(s, h.owner)?.name || '') : 'Horde';
  const seen = new Set(), items = [];
  for (const i of bf) {
    const h = s.cards[i];
    if (h.id === id || isFaceDown(db, h)) continue;
    const k = h.token ? h.ref + '|' + (h.owner || '') : h.id;          // one line per kind of token
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ label: h.name, hint: whose(h), fn: () => dispatch({ t: 'COPY', id, of: h.id, dfc: !!db[h.ref]?.back }) });
  }
  if (!items.length) { toast('Nothing on the battlefield to copy.'); return; }
  openMenu(store.lastMenuAt[0], store.lastMenuAt[1], { title: `${c.name} becomes a copy of…`, items: items.slice(0, 40) });
}

// "Move to area ›": a submenu of the areas on each board you may change (yours, the Horde's; offline every
// seat's), each board's areas then "New area" (droprules.js areaTargets: the drops they'd be).
function areaItem(ids) {
  return { label: 'Move to area', sub: k => {
    const c = store.state?.cards[ids[0]];
    return c && { title: k > 1 ? `Move ${k} cards to…` : `Move ${c.name} to…`, items: areaItems(() => ids.slice(0, k)) };
  } };
}
// The grouped area lines as menu items. `ids()` is read when one is picked (a library's top may have changed),
// and the drop is planned again then.
export function areaItems(ids) {
  const s = store.state, me = mySeat(), items = [];
  for (const g of areaTargets(s, db, ids(), me, !!store.online)) {
    items.push({ head: g.head });
    for (const ln of g.lines) items.push({ label: ln.label, hint: ln.n == null ? '+' : `${ln.n} card${ln.n === 1 ? '' : 's'}`, fn: () => {
      const now = areaTargets(store.state, db, ids(), me, !!store.online).find(x => x.side === g.side)?.lines.find(x => x.zone === ln.zone);
      if (now) runPlan(now.plan);
    } });
  }
  return items;
}

// Keyword abilities on a card, as switches in its menu: checked when the card has it now, with where that
// comes from. A click flips it for this card; landing back on what its side and text give unsets it.
function abilityItem(ids, kw) {
  const c = store.state.cards[ids[0]];
  const { on, from, by } = kwState(store.state, db, c, kw), auto = kwOn(store.state, db, { ...c, kw: undefined }, kw);
  return { label: kwName(kw), toggle: true, check: on, hint: `${on ? 'On' : 'Off'} · ${kwSource(store.state, c, from, by)}`,
    fn: k => dispatch({ t: 'KW', ids: ids.slice(0, k), kw, on: !on === auto ? null : !on }) };
}
// "Gives a bonus ›": what this card adds to creatures' power and toughness. Its text is read automatically (the
// hint says what was understood); the other choices fix a misread or an unparsed card (BOOST, c.boost).
function boostItem(ids) {
  const c = store.state.cards[ids[0]], cur = c.boost || null;
  const read = readBoosts(db, c).map(describeBoost).join(', ') || 'none';
  const v = boostValues(db, c), pt = signedPT(v.p, v.t) + (v.per ? ' per counter' : '');
  return { label: 'Gives a bonus', hint: cur ? { all: 'all', other: 'others', none: 'nothing' }[cur] : read === 'none' ? '' : 'text', sub: k => {
    const pick = mode => () => dispatch({ t: 'BOOST', ids: ids.slice(0, k), mode });        // k: the menu's amount
    return { title: `${c.name}: gives a bonus`, items: [
    { label: 'From its text', hint: read, check: !cur, fn: pick(null) },
    { label: c.owner ? `${pt} to all your creatures` : `${pt} to all Horde creatures`, check: cur === 'all', fn: pick('all') },
    { label: c.owner ? `${pt} to your other creatures` : `${pt} to other Horde creatures`, check: cur === 'other', fn: pick('other') },
    { label: 'Nothing', check: cur === 'none', fn: pick('none') },
    ] };
  } };
}
/** Where a card's ability comes from, for the card menu and the hover preview. */
export function kwSource(s, c, from, by) {
  if (from === 'card') return 'set by hand';
  if (from === 'text') return 'card text';
  if (from === 'rule') return "this Horde's rule";
  if (from === 'other') return `from ${by}`;
  const seat = c.owner && seatOf(s, c.owner);
  return !c.owner ? "the Horde's setting" : seat?.name ? `${seat.name}'s setting` : "their side's setting";
}

// Auras and Equipment can be attached to a permanent: from the card menu, or by dropping them on it.
export function isAttachable(c) { return attachable(db, c); }
export function attachTo(id, host) {
  return dispatch({ t: 'ATTACH', id, host, aura: /\bAura\b/.test(db[store.state.cards[id].ref]?.type || '') });
}
function chooseHost(id) {
  const c = store.state.cards[id];
  const bf = [...(store.state.seats?.[mySeat()]?.zones.battlefield || []), ...store.state.zones.battlefield,
    ...Object.values(store.state.seats || {}).filter(st => st.id !== mySeat()).flatMap(st => st.zones.battlefield)];
  const hosts = bf.map(i => store.state.cards[i]).filter(h => h.id !== id && !h.attachedTo && (h.creature || !isAttachable(h)));
  hosts.sort((a, b) => b.creature - a.creature);
  const whose = h => h.owner ? (h.owner === mySeat() ? 'yours' : seatOf(store.state, h.owner)?.name || '') : 'Horde';
  const seen = new Set(), items = [];
  for (const h of hosts) {                       // one line per kind of token, not one per copy
    const k = h.token || !h.creature && /\bLand\b/.test(db[h.ref]?.type || '') ? h.ref + '|' + (h.owner || '') : h.id;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ label: h.name, hint: whose(h), fn: () => attachTo(id, h.id) });
  }
  if (!items.length) { toast('Nothing on the battlefield to attach it to.'); return; }
  openMenu(store.lastMenuAt[0], store.lastMenuAt[1], { title: `Attach ${c.name} to…`, items: items.slice(0, 30) });
}

export function openCardMenu(card, x, y) {
  if (store.busy) return;
  const pile = card._ids;
  const c = store.state.cards[pile[0]];
  if (!c) return;
  const zone = zoneOf(store.state, pile[0]);
  // A selected card: the menu acts on the whole selection, all of it to start with.
  const sel = selIds(pile);
  if (sel !== pile && sel.length > 1) {
    openMenu(x, y, { title: 'Selected cards', max: sel.length, amt: sel.length, items: itemsFor(sel, zone, sel.length, true) });
    return;
  }
  // A stack drawn as several piles: the clicked pile first, then every other copy, so "Apply to" can
  // go past this pile up to all of them.
  const ids = [...pile, ...allCopies(store.state, db, pile[0]).filter(id => !pile.includes(id))];
  openMenu(x, y, { title: c.name, max: ids.length, pile: pile.length, items: itemsFor(ids, zone, pile.length) });
}

// A left click on a card (after the double-click window): its main action (see clickAction).
// On a selected card, tapping reaches the whole selection (the clicked card says tap or untap).
export function cardMainAction(card, x, y) {
  if (!card.isConnected || store.busy || !store.state) return;
  const sel = selIds(card._ids), id = sel[0], c = store.state.cards[id];
  if (!c) return;
  switch (clickAction(zoneOf(store.state, id), c, store.state.phase)) {
    case 'tap': dispatch({ t: 'TAP', ids: sel === card._ids ? [id] : sel, v: !c.tapped }); break;
    case 'play': castIds([id]); break;
    case 'choose': playChooser(id, x, y); break;
    case 'block': chooseBlocker(id, x, y); break;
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

/* piles */
// The Horde's library: a click, right click or long press (drag.js) opens its menu (M over it mills one).
// Pressing and dragging any pile drags its top cards instead (drag.js).
const libPile = $('#pile-library');
libPile.addEventListener('click', e => {
  if (!store.state || store.busy) return;
  if (pileClickAction('library') === 'open') libraryMenu(e.clientX, e.clientY);
});
libPile.addEventListener('contextmenu', e => { e.preventDefault(); libraryMenu(e.clientX, e.clientY); });
function libraryMenu(x, y) {
  if (!store.state || store.busy) return;
  const n = store.state.zones.library.length;
  if (!n) return;
  // It starts at the top bar's number (next to Deal / Mill), as dragging the library does.
  const amt = Math.max(1, Math.min(n, Math.floor(+$('#dmg-num').value) || 1));
  openMenu(x, y, {
    title: 'Horde library', max: n, amt, items: [
      { label: 'Mill', fn: k => dispatch({ t: 'MILL', n: k }), kbd: 'M' },
      { label: 'Exile from the top', fn: k => dispatch({ t: 'MOVE', ids: store.state.zones.library.slice(0, k), to: 'exile' }) },
      // Into an area on a board you may change (yours, the Horde's; offline any seat's): a submenu by board.
      { label: k => `Exile the top ${k > 1 ? k : 'card'} to`, sub: k => ({ title: `Exile the top ${k > 1 ? `${k} cards` : 'card'} to…`,
        items: areaItems(() => store.state.zones.library.slice(0, k)) }) },
      { label: 'Draw into Horde hand', fn: k => dispatch({ t: 'DRAW', n: k }), hint: 'cast next turn' },
      { label: 'Reveal and cast now', fn: async k => {
        store.busy = true;
        try {
          // Each card is shown big until someone presses Continue (see reveal.js).
          for (let i = 0; i < k; i++) {
            if (!(await dispatch({ t: 'REVEAL' }, i === 0)).before || !await revealAck()) return;
            await afterContinue();
          }
          await wait(400); await step({ t: 'CAST_REVEALED' });
        } finally { store.busy = false; renderAll(store.state); }
      } },
      'sep',
      { label: k => `Look at the top ${k > 1 ? k + ' cards' : 'card'}`, fn: k => lookAtTop(null, k) },
      { label: 'Search the library', fn: () => openViewer('library', { search: true }) },
      { label: 'Shuffle', fn: () => dispatch({ t: 'SHUFFLE', order: shuffle(store.state.zones.library) }) },
    ],
  });
}
// Graveyard menu: look, exile the top X, or shuffle X random cards back into the library.
function pickRandom(list, k) { return shuffle(list).slice(0, k); }
export function graveyardMenu(e, seatId) {
  const zs = seatId ? store.state.seats?.[seatId]?.zones : store.state.zones;
  if (!zs) return;
  const n = zs.graveyard.length;
  const items = [{ label: 'Look at the graveyard', fn: () => openViewer(seatId ? { seat: seatId, zone: 'graveyard' } : 'graveyard') }];
  // The top cards are the last ones in (any other card: look at the graveyard, then its own menu).
  if (n) items.push({ label: k => (k >= n && n > 1 ? `Exile all ${n} cards` : `Exile the top ${k > 1 ? k + ' cards' : 'card'}`), fn: k => {
    const z = seatId ? store.state.seats[seatId].zones : store.state.zones;
    dispatch({ t: 'MOVE', ids: z.graveyard.slice(-k), to: 'exile' });
  } });
  if (n) items.push({ label: 'Shuffle at random into the library', hint: 'X cards', fn: k => {
    const z = seatId ? store.state.seats[seatId].zones : store.state.zones;          // read again: it may have changed
    const ids = pickRandom(z.graveyard, Math.min(k, z.graveyard.length));
    dispatch({ t: 'GY_TO_LIBRARY', ids, order: shuffle([...z.library, ...ids]) });
  } });
  openMenu(e.clientX, e.clientY, { title: seatId ? `${store.state.seats[seatId].name}'s graveyard` : 'Horde graveyard', max: Math.max(1, n), items });
}
// The graveyard's and exile's click waits out the double-click window, so a double click shows the top card instead.
const pileClick = (zone, go) => e => {
  if (!store.state || store.busy) return;
  const id = store.state.zones[zone].at(-1), x = e.clientX, y = e.clientY;
  if (id != null) cardClick(id, x, y, () => store.state && !store.busy && go({ clientX: x, clientY: y })); else go(e);
};
$('#pile-graveyard').addEventListener('click', pileClick('graveyard', e => graveyardMenu(e, null)));
$('#pile-exile').addEventListener('click', pileClick('exile', () => openViewer('exile')));
