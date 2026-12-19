// A card's menu: every option for a card (or a selection) in each zone, and its submenus.
import { db } from '../scryfall.js';
import { KW_TOGGLES, blockersOf, isArea, kwForSide, kwName, seatOf, signedPT, survivorsTurn, zoneOf } from '../game.js';
import { asksFor, attackTaps, autoLane, boostValues, canTurnOver, defender, isFaceDown, isWalker, kindsIn, kwOn, kwState, levelShown, readBoosts } from '../rules.js';
import { COLOR_LETTER, describeBoost } from '../cardtext.js';
import { allCopies } from '../copies.js';
import { myDisplayName, mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { openMenu } from './menu.js';
import { group, tidy } from './menurules.js';
import { showCard } from './showcard.js';
import { chooseBlocker } from './blocking.js';
import { playChoices } from './clickrules.js';
import { cardAbilityItems } from './abilitymenu.js';
import { activateItems, cycleItems } from './activate.js';
import { areaTargets } from './droprules.js';
import { runPlan } from './drag.js';
import { selIds } from './select.js';
import { topOf } from '../stack.js';
import { counterSpell, resolveSpell } from './stack.js';
import { afterResolve, attachTo, castIds, flipCard, isAttachable, isSpell, playAs } from './cards.js';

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
    const blocks = survivorsTurn(store.state) && store.state.step === 'blocks';
    if (c.owner && c.creature && survivorsTurn(store.state) && store.state.step === 'combat' && (c.attacking || !defender(store.state, db, c)))
      out.push(I(c.attacking ? 'Stop attacking' : 'Attack the Horde', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: !c.attacking }, false)));
    if (c.creature && (c.owner ? blocks && c.attacking : store.state.phase === 'combat')) {
      out.push(c.attacking
        ? I('Remove from combat', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: false }))
        : I('Add to the attack', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: true, tap: attackTaps(store.state, db, ids.slice(0, k)) })));
      if (c.attacking) out.push(I(c.blocked ? 'Unblock' : 'Block', k => dispatch({ t: 'BLOCK', ids: ids.slice(0, k), v: !c.blocked })));
      if (c.attacking && c.blockedBy != null && !many) out.push(I('Choose its blockers', () => chooseBlocker(c.id, { add: true }), { hint: blockersOf(c).length + ' now' }));
    }
    out.push(I(c.tapped ? 'Untap' : 'Tap', k => dispatch({ t: 'TAP', ids: ids.slice(0, k), v: !c.tapped }), { kbd: 'T' }));
    if (isWalker(db, c)) {
      out.push(counter('+1 loyalty', 1, 'loyalty', { kbd: '+' }));
      out.push(counter('−1 loyalty', -1, 'loyalty', { kbd: '−' }));
    }
    if (!many) out.push(...activateItems(c), ...cardAbilityItems(c, zone));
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
    const lv = levelShown(db, c);
    if (lv?.kind === 'class') out.push(...group('Set level', `${c.name}: level`, Array.from({ length: lv.max }, (_, k) => ({ label: `Level ${k + 1}`, check: lv.now === k + 1, fn: () => dispatch({ t: 'LEVEL', ids: [...ids], n: k + 1 }) })), { hint: `now ${lv.now}` }));
    const abilities = [];
    if (c.creature) for (const kw of KW_TOGGLES) if (kwForSide(kw, c.owner, store.state)) abilities.push(abilityItem(ids, kw));
    if (!many) abilities.push(boostItem(ids));
    if (!many && asksFor(db, c)) out.push(chooseItem(ids));
    out.push(...group('Abilities and bonus', 'Abilities and bonus', abilities));
    out.push('sep');
    out.push(I('Destroy', mv('graveyard'), { danger: true, kbd: 'D' }));
    out.push(I('Sacrifice', k => dispatch({ t: 'MOVE', ids: ids.slice(0, k), to: 'graveyard', sac: true }), { danger: true, kbd: 'S' }));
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
    if (!many) out.push(...cardAbilityItems(c, zone));
    if (toCommand) out.push(toCommand);
    if (topOf(store.state)?.card === c.id) out.push(I('Resolve it', () => { resolveSpell(c.id); }));
    out.push(I('Countered', () => { counterSpell(c.id); }));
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
    if (zone === 'hand' && !many) out.push(...cycleItems(c));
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
// A menu of the permanents on every battlefield (yours first, then the Horde's, then the other Survivors'), one line
// per kind of token, or of card for which `alike` says so. `ok` filters them, `first` puts some ahead.
function choosePermanent({ title, none, max, ok, alike = h => h.token, first = null, pick }) {
  const s = store.state, me = mySeat(), seats = Object.values(s.seats || {});
  const bf = [...(s.seats?.[me]?.zones.battlefield || []), ...s.zones.battlefield, ...seats.filter(st => st.id !== me).flatMap(st => st.zones.battlefield)];
  const list = bf.map(i => s.cards[i]).filter(ok);
  if (first) list.sort((a, b) => first(b) - first(a));
  const seen = new Set(), items = [];
  for (const h of list) {
    const k = alike(h) ? h.ref + '|' + (h.owner || '') : h.id;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ label: h.name, hint: !h.owner ? 'Horde' : h.owner === me ? 'yours' : seatOf(s, h.owner)?.name || '', fn: () => pick(h) });
  }
  if (!items.length) { toast(none); return; }
  openMenu(store.lastMenuAt[0], store.lastMenuAt[1], { title, items: items.slice(0, max) });
}
function chooseCopy(id) {
  choosePermanent({ title: `${store.state.cards[id].name} becomes a copy of…`, none: 'Nothing on the battlefield to copy.', max: 40,
    ok: h => h.id !== id && !isFaceDown(db, h), pick: h => dispatch({ t: 'COPY', id, of: h.id, dfc: !!db[h.ref]?.back }) });
}
function chooseHost(id) {
  choosePermanent({ title: `Attach ${store.state.cards[id].name} to…`, none: 'Nothing on the battlefield to attach it to.', max: 30,
    ok: h => h.id !== id && !h.attachedTo && (h.creature || !isAttachable(h)), first: h => +!!h.creature,
    alike: h => h.token || (!h.creature && /\bLand\b/.test(db[h.ref]?.type || '')), pick: h => attachTo(id, h.id) });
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
// "Chosen type ›": for a card that asks for a creature type or a color as it enters (CHOOSE, c.chosen).
function chooseItem(ids) {
  const c = store.state.cards[ids[0]], what = asksFor(db, c), name = w => w[0].toUpperCase() + w.slice(1);
  const kinds = what === 'color' ? Object.keys(COLOR_LETTER) : [...new Set([...c.chosen ? [c.chosen] : [], ...kindsIn(store.state, db, c.owner, 'type')])].slice(0, 12);
  return { label: what === 'color' ? 'Chosen color' : 'Chosen type', hint: c.chosen ? name(c.chosen) : 'none', sub: k => ({ title: `${c.name}: choose a ${what === 'color' ? 'color' : 'creature type'}`,
    items: [...kinds.map(w => ({ label: name(w), check: w === c.chosen, fn: () => dispatch({ t: 'CHOOSE', ids: ids.slice(0, k), word: w }) })),
      { label: 'None', check: !c.chosen, fn: () => dispatch({ t: 'CHOOSE', ids: ids.slice(0, k), word: null }) }] }) };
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

// The ways to play `c` from an area, as menu items; `ids(k)` the cards each one plays.
export function playItems(c, ids) {
  return playChoices(db[c.ref], c).map(ch => ({ label: ch.label, hint: ch.hint, kbd: ch.kbd, fn: k => playAs(ids(k), ch.flipped) }));
}
