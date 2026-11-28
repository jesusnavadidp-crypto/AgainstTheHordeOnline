// What can be done with a card: its buttons, its menu, attaching, and the Horde's library and graveyard menus.
import { shuffle } from '../deck.js';
import { db } from '../scryfall.js';
import { seatOf, zoneOf } from '../game.js';
import { attackTaps, autoKw, autoLane, defender, face, hasKw, isWalker, kwOn } from '../rules.js';
import { $, wait } from './dom.js';
import { myDisplayName, mySeat, store } from './store.js';
import { dispatch, step } from './dispatch.js';
import { renderAll } from './render.js';
import { toast } from './fx.js';
import { enterMain } from './turn.js';
import { openMenu } from './menu.js';
import { openTokens, openViewer } from './panels.js';
import { chooseBlocker } from './dock.js';
import { afterContinue, revealAck } from './reveal.js';

/* =================== card actions =================== */
export function castIds(ids) {
  // The Horde's spells go on the stack; a Survivor's stay on their battlefield until they clear them.
  const spells = ids.filter(id => isSpell(store.state.cards[id]) && !store.state.cards[id].owner), perms = ids.filter(id => !spells.includes(id));
  const done = [];
  if (spells.length) done.push(dispatch({ t: 'MOVE', ids: spells, to: 'stack' }));
  if (perms.length) done.push(dispatch({ t: 'MOVE', ids: perms, to: 'battlefield' }));
  return Promise.all(done);
}

// An instant or sorcery, on the face it shows (the back of Agadeem's Awakening is a land).
const isSpell = c => db[c.ref]?.back ? /\b(Instant|Sorcery)\b/.test(face(db, c).type || '') : c.spell;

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
    case 'flip': dispatch({ t: 'FLIP', ids: [ids[0]] }, !store.busy); break;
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

export function itemsFor(ids, zone) {
  const c = store.state.cards[ids[0]];
  const I = (label, fn, extra = {}) => ({ label, fn, ...extra });
  const mv = (to, pos) => k => dispatch({ t: 'MOVE', ids: ids.slice(0, k), to, pos });
  const out = [];
  // Double-faced cards: turn to the other face, in any zone (a hand card is then played on that face).
  const d = db[c.ref];
  if (d?.back) out.push(I(`Transform to ${c.flipped ? d.name.split(' // ')[0] : d.back.name}`, () => dispatch({ t: 'FLIP', ids: [c.id] }, !store.busy), { kbd: 'F' }));
  if (!c.token && db[c.ref]?.parts?.length) out.push(I('Create its tokens…', () => openTokens(c.owner ? 'me' : 'horde')));
  if (c.commander && zone !== 'command') out.push(I('Return to command zone', mv('command')));
  if (zone === 'battlefield' && ids.length) {
    if (!c.owner && store.state.seats?.[mySeat()]) out.push(I(c.orig === mySeat() ? 'Take it back' : 'Gain control of it', k => dispatch({ t: 'TAKE', ids: ids.slice(0, k), seat: mySeat(), to: 'battlefield' })));
    else if (c.owner && c.orig !== undefined) out.push(I('Give it back', k => dispatch({ t: 'TAKE', ids: ids.slice(0, k), seat: c.orig || undefined, to: 'battlefield' })));
  }
  if (zone === 'battlefield' && c.owner) {
    const cur = c.lane || autoLane(db, c);
    for (const [ln, label] of [['cre', 'Creatures'], ['land', 'Lands'], ['oth', 'Other permanents']])
      if (ln !== cur) out.push(I(`Move to the ${label} lane`, k => dispatch({ t: 'LANE', ids: ids.slice(0, k), lane: ln === autoLane(db, c) ? null : ln })));
  }
  if (zone === 'battlefield' && ids.length === 1) {
    if (c.attachedTo) out.push(I(`Unattach from ${store.state.cards[c.attachedTo]?.name || 'it'}`, () => dispatch({ t: 'ATTACH', id: c.id, host: null })));
    else if (!c.creature || isAttachable(c)) out.push(I('Attach to…', () => chooseHost(c.id), { hint: 'Aura, Equipment' }));
  }
  if (zone === 'battlefield') {
    out.push(I(c.tapped ? 'Untap' : 'Tap', k => dispatch({ t: 'TAP', ids: ids.slice(0, k), v: !c.tapped }), { kbd: 'T' }));
    if (c.creature) {
      out.push(I('Add +1/+1 counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: 1 })));
      if (c.counters) out.push(I(c.counters > 0 ? 'Remove +1/+1 counter' : 'Remove −1/−1 counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: c.counters > 0 ? -1 : 1 })));
      else out.push(I('Add −1/−1 counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: -1 })));
    }
    if (isWalker(db, c)) {
      out.push(I('+1 loyalty', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: 1, kind: 'loyalty' }), { kbd: '+' }));
      out.push(I('−1 loyalty', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: -1, kind: 'loyalty' }), { kbd: '−' }));
    }
    out.push(I('Add a counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: 1, kind: 'generic' }), { hint: c.marks ? '◆ ' + c.marks : 'any kind' }));
    if (c.marks) out.push(I('Remove a counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: -1, kind: 'generic' })));
    if (c.owner && c.creature && store.state.phase === 'survivors' && (c.attacking || !defender(store.state, db, c)))
      out.push(I(c.attacking ? 'Stop attacking' : 'Attack the Horde', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: !c.attacking }, false)));
    if (store.state.phase === 'combat' && c.creature && !c.owner) {
      out.push(c.attacking
        ? I('Remove from combat', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: false }))
        : I('Add to the attack', k => dispatch({ t: 'ATTACK', ids: ids.slice(0, k), v: true, tap: attackTaps(store.state, db, ids.slice(0, k)) })));
      if (c.attacking) out.push(I(c.blocked ? 'Unblock' : 'Block', k => dispatch({ t: 'BLOCK', ids: ids.slice(0, k), v: !c.blocked })));
    }
    if (c.creature) {
      out.push({ head: 'Abilities' });
      for (const kw of ['vigilance', 'defender']) out.push(I(KW_NAME[kw], k => abilityMenu(ids.slice(0, k), kw), { hint: kwState(c, kw) }));
    }
    out.push('sep');
    out.push(I(c.creature ? 'Destroy' : 'Destroy / sacrifice', mv('graveyard'), { danger: true, kbd: 'D' }));
    out.push(I('Exile', mv('exile'), { kbd: 'E' }));
    out.push(c.owner ? I('Return to hand', mv('hand')) : I('Return to Horde hand', mv('hand'), { hint: 'recast next turn' }));
    out.push(I('Put on top of library', mv('library', 'top')));
    out.push(I('Put on bottom of library', mv('library', 'bottom')));
    if (c.token) { out.push('sep'); out.push(I('Create more of this token', k => dispatch({ t: 'CREATE', ref: c.ref, name: c.name, creature: c.creature, n: k, owner: c.owner }))); }
  } else if (zone === 'stack') {
    out.push(I('Resolved', () => { dispatch({ t: 'RESOLVE_STACK', id: c.id }).then(afterResolve); }));
    out.push(I('Countered', () => { dispatch({ t: 'RESOLVE_STACK', id: c.id, countered: true }).then(afterResolve); }));
    out.push(I('Exile it', () => { dispatch({ t: 'MOVE', ids: [c.id], to: 'exile' }).then(afterResolve); }));
  } else if (zone === 'reveal') {
    return out.filter(it => it.kbd === 'F');
  } else {
    // hand, graveyard, exile, library
    out.push(I(c.owner ? (isSpell(c) ? 'Cast it' : zone === 'hand' || zone === 'command' ? 'Play it' : 'Put onto the battlefield')
      : isSpell(c) ? 'Cast it now' : 'Put onto the battlefield', k => castIds(ids.slice(0, k))));
    if (zone !== 'hand') out.push(I(c.owner ? 'Put into hand' : "Put into Horde's hand", mv('hand')));
    if (zone !== 'graveyard') out.push(I(zone === 'hand' ? 'Discard' : 'Put into graveyard', mv('graveyard'), { danger: zone === 'hand' }));
    if (zone !== 'exile') out.push(I('Exile', mv('exile')));
    if (zone === 'exile') {        // suspend, time counters, adventures…
      out.push(I('Add a counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: 1, kind: 'generic' }), { hint: c.marks ? '◆ ' + c.marks : '' }));
      if (c.marks) out.push(I('Remove a counter', k => dispatch({ t: 'COUNTER', ids: ids.slice(0, k), d: -1, kind: 'generic' })));
    }
    out.push(I('Put on top of library', mv('library', 'top')));
    out.push(I('Put on bottom of library', mv('library', 'bottom')));
  }
  return out;
}

// Keyword abilities on a card: automatic (from its text, if its side applies them), or forced on or off.
const KW_NAME = { vigilance: 'Vigilance', defender: 'Defender' };
function kwState(c, kw) {
  const f = c.kw?.[kw];
  if (typeof f === 'boolean') return f ? 'On · set by hand' : 'Off · set by hand';
  return `Auto · ${kwOn(store.state, db, c, kw) ? 'on' : 'off'}`;
}
function abilityMenu(ids, kw) {
  const c = store.state.cards[ids[0]];
  if (!c) return;
  const f = c.kw?.[kw], side = autoKw(store.state, c.owner);
  const set = on => dispatch({ t: 'KW', ids, kw, on });
  openMenu(store.lastMenuAt[0], store.lastMenuAt[1], { title: `${KW_NAME[kw]} · ${c.name}${ids.length > 1 ? ` ×${ids.length}` : ''}`, items: [
    { label: 'Automatic', check: typeof f !== 'boolean', fn: () => set(null),
      hint: !side ? 'off for this side' : hasKw(db, c, kw) ? 'card has it' : "card doesn't have it" },
    { label: 'Always on', check: f === true, fn: () => set(true) },
    { label: 'Always off', check: f === false, fn: () => set(false) },
  ] });
}

// A side's settings: whether keyword abilities (vigilance, defender) apply from card text.
export function sideSettings(x, y, seat) {
  const on = autoKw(store.state, seat);
  openMenu(x, y, { title: seat ? 'Your settings' : 'Horde settings', items: [
    { head: 'Abilities' },
    { label: 'Apply automatically', hint: 'vigilance, defender', check: on,
      fn: () => dispatch({ t: 'AUTO_KW', ...(seat ? { seat } : {}), on: !on }) },
    { note: on ? 'Read from the card text. Change one card from its menu.' : 'Off: handle them by hand. Cards set by hand still count.' },
  ] });
}

// Auras and Equipment can be attached to a permanent: from the card menu, or by dropping them on it.
export function isAttachable(c) { return /\b(Aura|Equipment|Fortification)\b/.test(db[c.ref]?.type || ''); }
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
  const ids = card._ids;
  const c = store.state.cards[ids[0]];
  const zone = zoneOf(store.state, ids[0]);
  openMenu(x, y, { title: c.name, max: ids.length, items: itemsFor(ids, zone) });
}

/* piles */
$('#pile-library').addEventListener('click', e => {
  if (!store.state || store.busy) return;
  const n = store.state.zones.library.length;
  if (!n) return;
  openMenu(e.clientX, e.clientY, {
    title: 'Horde library', max: n, items: [
      { label: 'Mill', fn: k => dispatch({ t: 'MILL', n: k }), kbd: 'M' },
      { label: 'Exile from the top', fn: k => dispatch({ t: 'MOVE', ids: store.state.zones.library.slice(0, k), to: 'exile' }) },
      { label: 'Exile from the top for me', hint: 'I may play it', fn: k => {
        const me = mySeat(), go = () => dispatch({ t: 'TAKE', ids: store.state.zones.library.slice(0, k), seat: me, to: 'stolen' });
        if (!store.state.seats?.[me]) dispatch({ t: 'SEAT', seat: me, name: myDisplayName() }, false).then(go); else go();
      } },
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
      { label: 'Search the library', fn: () => openViewer('library') },
      { label: 'Shuffle', fn: () => dispatch({ t: 'SHUFFLE', order: shuffle(store.state.zones.library) }) },
    ],
  });
});
// Graveyard menu: look, or shuffle X random cards back into the library.
function pickRandom(list, k) { return shuffle(list).slice(0, k); }
export function graveyardMenu(e, seatId) {
  const zs = seatId ? store.state.seats?.[seatId]?.zones : store.state.zones;
  if (!zs) return;
  const n = zs.graveyard.length;
  const items = [{ label: 'Look at the graveyard', fn: () => openViewer(seatId ? { seat: seatId, zone: 'graveyard' } : 'graveyard') }];
  if (n) items.push({ label: 'Shuffle at random into the library', hint: 'X cards', fn: k => {
    const z = seatId ? store.state.seats[seatId].zones : store.state.zones;          // read again: it may have changed
    const ids = pickRandom(z.graveyard, Math.min(k, z.graveyard.length));
    dispatch({ t: 'GY_TO_LIBRARY', ids, order: shuffle([...z.library, ...ids]) });
  } });
  openMenu(e.clientX, e.clientY, { title: seatId ? `${store.state.seats[seatId].name}'s graveyard` : 'Horde graveyard', max: Math.max(1, n), items });
}
$('#pile-graveyard').addEventListener('click', e => { if (store.state && !store.busy) graveyardMenu(e, null); });
$('#pile-exile').addEventListener('click', () => store.state && openViewer('exile'));
