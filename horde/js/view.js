// Board renderer. Cards are keyed DOM elements that persist between renders;
// every move between zones is animated with FLIP (First-Last-Invert-Play).
import { PILES, areasOf, boardZones, survivorsTurn } from './game.js';
import { defender, face, autoLane, isFaceDown, isWalker, kwOn, marksText, power, ptBonus, showsSick, survivorCanAttack } from './rules.js';
import { chunks } from './stacks.js';
import { topOf } from './stack.js';
import { cyclings } from './cycling.js';
import { familyKey, inPlace, stackKey } from './copies.js';

const els = new Map();          // entity key -> element
let prevZone = {};              // card id -> zone at last render
let prevRef = {};               // card id -> scryfall id at last render
let fromHand = new Set();       // Horde cards cast from its hand, while they're revealed or on the stack
const EASE = 'cubic-bezier(.2,.9,.25,1)';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DUR = reduced ? 0 : 520;
let view = { me: null, seat: null };   // whose board is shown in the Survivor dock, and who "I" am

const LANE_CONT = { cre: 'seat-creatures', oth: 'seat-other', land: 'seat-lands' };
const onBattlefield = (s, c) => (c.owner ? s.seats?.[c.owner]?.zones.battlefield : s.zones.battlefield)?.includes(c.id);
const isLib = z => z === 'library' || /:library$/.test(z || '');
// An area with up to this many cards shows them side by side; more collapse into a pile tile (ui/areas.js).
export const AREA_SPREAD = 3;

// Every spell on the stack, the next to resolve first.
const stackCards = s => [...s.stack].reverse().filter(x => x.kind === 'spell').map(x => x.card);

function entities(s, db) {
  const out = { 'bf-creatures': [], 'bf-other': [], 'attack-lane': [], 'reveal-lane': [], 'stack-lane': [], 'hand-row': [],
    'seat-creatures': [], 'seat-lands': [], 'seat-other': [], 'seat-hand': [] };
  const groups = new Map();
  // Attached cards (Auras, Equipment) are drawn tucked behind their host, so they and their
  // hosts never merge into a token or land stack.
  const bfIds = [...s.zones.battlefield];
  for (const k in s.seats || {}) bfIds.push(...s.seats[k].zones.battlefield);
  const onBf = new Set(bfIds), attachedTo = new Map();      // host id -> [attached ids]
  for (const id of bfIds) {
    const h = s.cards[id].attachedTo;
    if (h && onBf.has(h)) { if (!attachedTo.has(h)) attachedTo.set(h, []); attachedTo.get(h).push(id); }
  }
  const attached = new Set([...attachedTo.values()].flat());
  // The Survivor board shown in the dock (yours, or another player's).
  const seat = s.seats?.[view.seat];
  if (seat) {
    for (const id of seat.zones.battlefield) {
      if (attached.has(id)) continue;
      const c = s.cards[id];
      const ln = c.lane || autoLane(db, c);
      const cont = LANE_CONT[ln];
      const sk = stackKey(db, c, seat.id, s);                       // identical tokens and lands stack (Forest ×5)
      if (sk && !attachedTo.has(id)) {
        const key = 'g:' + sk;
        let g = groups.get(key);
        if (!g) { g = { key, ids: [], cont, group: true, family: familyKey(db, c, seat.id, s) }; groups.set(key, g); out[cont].push(g); }
        g.ids.push(id);
      } else out[cont].push({ key: 'c:' + id, ids: [id], cont });
    }
    if (view.seat === view.me) for (const id of seat.zones.hand) out['seat-hand'].push({ key: 'c:' + id, ids: [id], cont: 'seat-hand' });
  }
  for (const id of s.zones.battlefield) {
    if (attached.has(id)) continue;
    const c = s.cards[id];
    const cont = c.attacking ? 'attack-lane' : c.creature ? 'bf-creatures' : 'bf-other';
    const sk = stackKey(db, c, null, s);
    if (sk && !attachedTo.has(id)) {
      const key = 'g:' + sk;
      let g = groups.get(key);
      if (!g) { g = { key, ids: [], cont, group: true, family: familyKey(db, c, null, s) }; groups.set(key, g); out[cont].push(g); }
      g.ids.push(id);
    } else out[cont].push({ key: 'c:' + id, ids: [id], cont });
  }
  for (const [list, cont] of [[s.zones.reveal, 'reveal-lane'], [stackCards(s), 'stack-lane'], [s.zones.hand, 'hand-row']])
    for (const id of list) out[cont].push({ key: 'c:' + id, ids: [id], cont });
  // Small areas of the Horde and of the board shown: their cards, in the area's row (#area-<id>, made by ui/areas.js).
  for (const side of [null, ...(seat ? [seat.id] : [])]) for (const a of areasOf(s, side)) {
    const ids = boardZones(s, side)?.[a.key] || [], cont = 'area-' + a.id;
    if (!document.getElementById(cont)) continue;
    out[cont] = ids.length <= AREA_SPREAD ? ids.map(id => ({ key: 'c:' + id, ids: [id], cont })) : [];
  }
  // Put each host's attached cards just before it, in the host's lane.
  if (attachedTo.size) for (const cont in out) {
    const list = [];
    for (const e of out[cont]) {
      for (const aid of attachedTo.get(e.ids[0]) || []) list.push({ key: 'c:' + aid, ids: [aid], cont, attached: true });
      list.push(e);
    }
    out[cont] = list;
  }
  return out;
}

// Stacks become `piles.get(key)` piles (sub-stacks, or single cards). Pile i keeps the key `<stack>#i`,
// so pile 0 stays the same element while a stack spreads out or gathers up, and new piles fly out of it.
function spread(ents, piles, s) {
  const list = [...s.zones.battlefield, ...s.seats?.[view.seat]?.zones.battlefield || []];
  for (const cont in ents) ents[cont] = inPlace(ents[cont].flatMap(e => !e.group ? [e]
    : chunks(e.ids, piles?.get(e.key) || 1).map((ids, i) => ({ ...e, key: e.key + '#' + i, ids }))), list);
}

const differs = (a, b) => [...new Set([...a.keys(), ...b.keys()])].some(k => (a.get(k) || 1) !== (b.get(k) || 1));
let last = null;                 // the last render: its state and how its stacks were split
// After the page settles (fonts, a hand row taking its height), would the stacks split differently?
export function stalePlan() {
  if (!last?.plan) return false;
  view = { me: last.opts.me ?? null, seat: last.opts.seat ?? last.opts.me ?? null };
  return differs(last.plan, last.opts.plan(entities(last.s, last.db), last.s));
}

function cardShell() {
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `<div class="tilt"><div class="inner"><div class="face front"><img alt="" draggable="false"><div class="fallback"></div></div><div class="face back"></div></div></div>
    <div class="origin"></div><div class="badge count"></div><div class="badge ctr"></div><div class="badge pt"></div><div class="badge loy"></div><div class="badge mk"></div><div class="acts"></div>`;
  return el;
}

function setFace(el, d, name) {
  const img = el.querySelector('img');
  const src = d?.img || '';
  if (img.dataset.src !== src) { img.dataset.src = src; if (src) img.src = src; else img.removeAttribute('src'); }
  el.querySelector('.front').classList.toggle('noimg', !src);
  el.querySelector('.fallback').innerHTML = `<b>${esc(name)}</b><span>${esc(d?.type || '')}</span>`;
}

export const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function update(el, e, s, db) {
  const c = s.cards[e.ids[0]];
  const d = face(db, c);
  const dfc = !!db[c.ref]?.back, down = isFaceDown(db, c);
  setFace(el, d, d.back ? d.name : down ? 'Face down' : c.name);
  el.classList.toggle('dfc', dfc);
  // Turning a card face down or up: a quick half turn as the picture changes.
  if (el._down !== undefined && el._down !== down && DUR && !el._isNew) el.querySelector('.inner').animate([{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 280, easing: EASE });
  el._down = down;
  el.classList.toggle('facedown', down);
  // A face-down hand card shows its real front while it's hovered (hand cards grow instead of a preview).
  const peek = down && db[c.ref]?.img ? `url("${db[c.ref].img}")` : '';
  if (el.style.getPropertyValue('--peek') !== peek) { if (peek) el.style.setProperty('--peek', peek); else el.style.removeProperty('--peek'); }
  const n = e.ids.length;
  el.classList.toggle('tapped', c.tapped);
  el.classList.toggle('attacking', c.attacking);
  el.classList.toggle('blocked', c.blocked);
  el.classList.toggle('token', c.token);
  el.classList.toggle('stacked', n > 1);
  el.classList.toggle('stacked3', n > 2);
  el.classList.toggle('attached', !!e.attached);
  el.classList.toggle('borrowed', c.orig !== undefined);          // someone else owns it
  const seatBoard = ['seat-creatures', 'seat-other', 'seat-lands'].includes(e.cont);
  el.classList.toggle('in-area', e.cont.startsWith('area-'));
  el.classList.toggle('sick', (c.owner ? seatBoard && !e.attached : e.cont === 'bf-creatures') && showsSick(s, db, c));
  el.classList.toggle('blocking', !!c.blocking);
  el.classList.toggle('mine', !!c.owner && c.owner === view.me);
  el.classList.toggle('pacifist', !c.owner && c.creature && defender(s, db, c));   // stays home: greyed
  // Where a revealed card or spell came from: flashback (the graveyard) or the Horde's hand.
  const casting = e.cont === 'reveal-lane' || e.cont === 'stack-lane';
  const fb = casting && !!c.castFromGy, hand = casting && !fb && fromHand.has(c.id);
  el.classList.toggle('fb', fb);
  el.classList.toggle('from-hand', hand);
  const origin = el.querySelector('.origin'), otext = fb ? 'Flashback' : hand ? 'From hand' : '';
  if (origin.textContent !== otext) { origin.textContent = otext; origin.title = fb ? 'Cast from the graveyard' : hand ? "Cast from the Horde's hand" : ''; }
  el.querySelector('.count').textContent = n > 1 ? '×' + n : '';
  el.querySelector('.ctr').textContent = c.counters ? (c.counters > 0 ? '+' : '') + c.counters + '/' + (c.counters > 0 ? '+' : '') + c.counters : '';
  const pt = el.querySelector('.pt');
  if ((c.creature || down) && !isWalker(db, c) && onBattlefield(s, c)) {
    const { p, t } = power(s, db, c);
    pt.textContent = `${p}/${t}`;
    const b = ptBonus(s, db, c), bn = b.p + b.t;     // counters, Horde bonus or the player's modifier, other cards' text
    pt.classList.toggle('buffed', bn > 0);
    pt.classList.toggle('debuffed', bn < 0);
  } else pt.textContent = '';
  // Loyalty (planeswalkers on the battlefield) and any other counters a card tracks.
  const loy = el.querySelector('.loy');
  const base = parseInt(d?.loyalty);
  loy.textContent = isWalker(db, c) && onBattlefield(s, c) ? String((isNaN(base) ? 0 : base) + (c.loy || 0)) : '';
  el.querySelector('.mk').textContent = onBattlefield(s, c) ? marksText(db, c) : c.marks ? '◆ ' + c.marks : '';

  // contextual action buttons on the card
  let acts = '';
  if (e.attached) acts = '';
  else if (e.cont === 'attack-lane' || (seatBoard && c.attacking && survivorsTurn(s) && s.step === 'blocks')) {       // attackers the other side may block
    acts = c.blocked
      ? `<button class="act" data-act="unblock">Unblock</button>`
      : `<button class="act" data-act="block">${n > 1 ? 'Block 1' : 'Block'}${kwOn(s, db, c, 'menace') ? ' with 2' : ''}</button>`;
    if (!c.owner) acts += `<button class="act danger" data-act="kill">${n > 1 ? 'Kill 1' : 'Kill'}</button>`;
  } else if (e.cont === 'stack-lane') {
    acts = `${topOf(s)?.card === c.id ? '<button class="act primary" data-act="resolve">Resolve</button>' : ''}<button class="act" data-act="counter">Countered</button>`;
  } else if (seatBoard && c.creature && c.owner === view.me && survivorsTurn(s) && s.step === 'combat') {
    const ready = survivorCanAttack(s, db, c);
    if (c.attacking) acts = `<button class="act danger" data-act="s-attack">Attacking ✕</button>`;
    else if (ready) acts = `<button class="act" data-act="s-attack">${n > 1 ? 'Attack 1' : 'Attack'}</button>`;
  } else if (e.cont === 'seat-hand') {                     // shown on the enlarged card
    const x = cyclings(s, db, view.me, c)[0];
    if (x) acts = `<button class="act" data-act="cycle" title="Discard it: ${esc(x.effect)}">${x.name === 'Cycling' ? 'Cycle' : x.name} · ${esc(x.cost)}</button>`;
  } else if (c.blocking && (seatBoard || e.cont === 'bf-creatures')) {
    acts = `<span class="act tag">Blocking ${esc(s.cards[c.blocking]?.name || '')}</span>`;
  }
  const box = el.querySelector('.acts');
  if (box.innerHTML !== acts) box.innerHTML = acts;
  el.title = '';
}

function rect(el) { return el.getBoundingClientRect(); }
// Where each visible pile is. Horde piles are 'library' etc.; Survivor piles are 'S:<seat>:<zone>'.
function pileRects() {
  const r = {};
  for (const p of PILES) r[p] = rect(document.querySelector(`#pile-${p} .pile-top`));
  for (const el of document.querySelectorAll('[data-pile]')) {
    const box = rect(el.querySelector('.pile-top') || el);
    if (box.width) r[el.dataset.pile] = box;
  }
  return r;
}

function flip(el, from, to, faceFlip) {
  if (!DUR) return;
  const dx = from.left - to.left, dy = from.top - to.top, sx = from.width / to.width || 1;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) return;
  el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${sx})` }, { transform: 'none' }],
    { duration: DUR, easing: EASE });
  if (faceFlip) el.querySelector('.inner').animate(
    [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.35 }, { transform: 'rotateY(0)' }],
    { duration: DUR + 150, easing: EASE });
}

function spawn(el) {
  if (!DUR) return;
  el.animate([{ transform: 'scale(.4)', opacity: 0, filter: 'brightness(3)' }, { transform: 'scale(1.06)', opacity: 1, offset: 0.6 }, { transform: 'none', filter: 'none' }],
    { duration: DUR, easing: EASE });
}

// A card entering the spotlight while it fades in would be invisible for most of its flight,
// so a copy flies above everything from the pile, and the real card appears where it lands.
function flyIn(el, from, to, faceFlip) {
  if (!DUR) return null;
  const copy = el.cloneNode(true);
  copy.style.setProperty('--cw', to.width + 'px');
  ghost({ from, to, el: copy, faceDown: faceFlip, flipToFront: faceFlip });
  el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.98 }, { opacity: 1 }], { duration: DUR + 80 });
  return copy;
}

// Flashback: the graveyard flares as a card rises out of it, and the card arrives glowing.
function rise(el, pile) {
  if (!DUR) return;
  el.querySelector('.face.front').animate([{ filter: 'brightness(2.4) saturate(0)', opacity: 0.4 }, { filter: 'brightness(1.4) saturate(.5)', opacity: 0.9, offset: 0.6 }, { }],
    { duration: DUR + 500, easing: 'ease-out' });
  pile?.animate([{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: '0 0 0 3px var(--shield), 0 0 34px 8px color-mix(in srgb, var(--shield) 70%, transparent)' }, { boxShadow: '0 0 0 0 transparent' }],
    { duration: DUR + 300, easing: 'ease-out' });
}

// A temporary flying card in the fx layer.
function ghost({ from, to, img, faceDown, flipToFront, mode, delay = 0, el: src }) {
  if (!DUR) return;
  const fx = document.getElementById('fx');
  const g = src || cardShell();
  if (!src && img) { g.querySelector('img').src = img; }
  if (!src && !img) g.querySelector('.front').classList.add('noimg');
  g.classList.add('ghost');
  Object.assign(g.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
  if (faceDown) g.querySelector('.inner').style.transform = 'rotateY(180deg)';
  fx.appendChild(g);
  let anim;
  if (mode === 'poof') {
    anim = g.animate([{ transform: 'none', opacity: 1, filter: 'none' },
      { transform: 'scale(1.15) translateY(-10px)', opacity: 0, filter: 'blur(6px) brightness(2)' }],
      { duration: 520, easing: 'ease-out', delay, fill: 'both' });
  } else {
    const dx = to.left - from.left, dy = to.top - from.top, sx = to.width / from.width || 1;
    anim = g.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy - 30}px) scale(${(1 + sx) / 2}) rotate(-6deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px,${dy}px) scale(${sx})`, opacity: mode === 'vanishAtEnd' ? 0 : 1 }],
      { duration: DUR + 80, easing: EASE, delay, fill: 'both' });
    if (flipToFront) g.querySelector('.inner').animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0)' }],
      { duration: DUR, easing: EASE, delay, fill: 'both' });
  }
  anim.onfinish = () => g.remove();
}

function zoneMap(s) {
  const m = {};
  for (const zn in s.zones) for (const id of s.zones[zn]) m[id] = zn;
  for (const k in s.seats || {}) for (const zn in s.seats[k].zones) for (const id of s.seats[k].zones[zn]) m[id] = `S:${k}:${zn}`;
  return m;
}

function updatePiles(s, db) {
  for (const p of PILES) {
    const pile = document.getElementById('pile-' + p);
    const ids = s.zones[p];
    const cnt = pile.querySelector('.pile-count');          // the library has none: its count is the Horde's life (hordelife.js)
    const before = +pile.dataset.n || 0;
    if (cnt) cnt.textContent = ids.length;
    pile.dataset.n = ids.length;
    pile.classList.toggle('empty', !ids.length);
    pile.style.setProperty('--depth', Math.min(10, Math.ceil(ids.length / 8)));
    if (p !== 'library') {
      const top = ids.length ? s.cards[ids[ids.length - 1]] : null;
      const img = pile.querySelector('.pile-top img');
      const src = top ? db[top.ref]?.img || '' : '';
      if (img.dataset.src !== src) { img.dataset.src = src; src ? (img.src = src) : img.removeAttribute('src'); }
      pile.querySelector('.pile-top').classList.toggle('has', !!top);
    }
    if (before !== ids.length && DUR) pile.querySelector('.pile-top').animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 300, delay: 250 });
  }
}

// Where a drag dropped cards (drag.js): when they change zone in the next renders, they fly from there
// instead of from where they were. Kept for a moment, since a room sends the move back a little later.
let landing = null;
export function landAt(ids, rect) { landing = { ids: new Set(ids), rect, t: performance.now() }; }
function landRect(ids, moved) {
  if (!landing || performance.now() - landing.t > 3000) { landing = null; return null; }
  return ids.some(id => landing.ids.has(id) && moved(id)) ? landing.rect : null;
}

export function resetView() {
  for (const el of els.values()) el.remove();
  els.clear();
  prevZone = {};
  prevRef = {};
  fromHand = new Set();
}

export function render(s, db, opts = {}) {
  view = { me: opts.me ?? null, seat: opts.seat ?? opts.me ?? null };
  // FIRST: where is everything right now?
  const prevKeyRect = new Map(), prevIdRect = new Map();
  for (const [key, el] of els) {
    const r = rect(el);
    prevKeyRect.set(key, r);
    for (const id of el._ids) prevIdRect.set(id, r);
  }
  const pilesBefore = pileRects();
  const spotWasOn = document.body.classList.contains('show-spotlight');
  const newZone = zoneMap(s);
  const casting = new Set([...s.zones.reveal, ...stackCards(s)]);
  for (const id of casting) if (prevZone[id] === 'hand') fromHand.add(id);
  for (const id of fromHand) if (!casting.has(id)) fromHand.delete(id);
  for (const el of els.values()) { el.style.transform = ''; el.style.opacity = ''; } // drop offsets set by drag & drop

  // Classes that change the free space come first, so stacks are split to fit the final space.
  const raw = entities(s, db);
  for (const cont in raw) document.getElementById(cont).classList.toggle('has-cards', raw[cont].length > 0);
  document.body.classList.toggle('show-spotlight', s.zones.reveal.length + stackCards(s).length > 0);
  // A Survivor's own spell doesn't cover the board: its player may have to choose something there.
  document.body.classList.toggle('spot-aside', !s.zones.reveal.length && stackCards(s).every(id => s.cards[id].owner));
  // With no card being revealed, what is on the stack is shown by the deck on a wide screen (ui/deck.js).
  document.body.classList.toggle('spot-deck', !s.zones.reveal.length);
  document.body.classList.toggle('show-attack', s.zones.battlefield.some(id => s.cards[id].attacking));

  // Build / reuse elements
  const fresh = new Set();          // keys whose element was made during this render
  let seen;
  const build = ents => {
    seen = new Set();
    for (const cont in ents) {
      const host = document.getElementById(cont);
      let i = 0;
      for (const e of ents[cont]) {
        seen.add(e.key);
        let el = els.get(e.key);
        if (!el) { el = cardShell(); el._key = e.key; els.set(e.key, el); fresh.add(e.key); }
        el._ids = e.ids; el._ent = e; el._isNew = fresh.has(e.key);
        update(el, e, s, db);
        if (host.children[i] !== el) host.insertBefore(el, host.children[i] || null);
        i++;
      }
      host.classList.toggle('has-cards', i > 0);
    }
  };
  // Stacks split into as many piles as the space takes. The space is only certain once every card is
  // in place (a hand row, say, takes its height then), so check the split once more and redo it if needed.
  const plan = opts.plan?.(raw, s);
  const ents = { ...raw };
  spread(ents, plan, s);
  build(ents);
  last = { s, db, opts, plan };
  if (plan) {
    const again = opts.plan(raw, s);
    if (differs(plan, again)) {
      const ents2 = { ...raw };
      spread(ents2, again, s);
      build(ents2);
      last.plan = again;
    }
  }
  const removed = [];
  for (const [key, el] of els) if (!seen.has(key)) { els.delete(key); el.remove(); if (!fresh.has(key)) removed.push(el); }
  updatePiles(s, db);

  opts.beforeMeasure?.();          // e.g. resize cards to fit the space, before measuring where they land
  // LAST + INVERT + PLAY
  const pilesAfter = pileRects();
  const moved = id => prevZone[id] !== newZone[id];
  let landed = false;
  const dropped = ids => { const r = landRect(ids, moved); if (r) landed = true; return r; };
  for (const [key, el] of els) {
    const to = rect(el);
    // From where its first card was, not its element: when a card leaves a spread stack, the piles after it are renumbered.
    if (!el._isNew) { flip(el, dropped(el._ids) || prevIdRect.get(el._ids[0]) || prevKeyRect.get(key), to, false); continue; }
    const id = el._ids[0];
    const pz = prevZone[id];
    const from = dropped(el._ids) || prevIdRect.get(id) || pilesBefore[pz] || null;
    const spot = el._ent.cont === 'reveal-lane' || el._ent.cont === 'stack-lane';
    let copy = null;
    if (from && spot && !spotWasOn) copy = flyIn(el, from, to, isLib(pz));
    else if (from) flip(el, from, to, isLib(pz));
    else spawn(el);
    if (pz === 'graveyard' && s.cards[id]?.castFromGy) { rise(el, document.querySelector('#pile-graveyard .pile-top')); if (copy) rise(copy); }
  }
  const takenIds = new Set();
  for (const el of removed) {
    const id = el._ids[0];
    const from = dropped(el._ids) || prevKeyRect.get(el._key);
    const zn = newZone[id];
    for (const i of el._ids) takenIds.add(i);
    if (!s.cards[id]) { ghost({ from, mode: 'poof', el }); continue; }
    if (pilesAfter[zn]) { ghost({ from, to: pilesAfter[zn], el }); continue; }
    const tgt = [...els.values()].find(x => x._ids.includes(id));
    if (!tgt || tgt._isNew) continue;
    const to = rect(tgt);          // still in the same place (its pile was only renumbered): nothing to show
    if (!from || Math.hypot(to.left - from.left, to.top - from.top) > 2) ghost({ from, to, el, mode: 'vanishAtEnd' });
  }
  // Pile-to-pile movement (mill, library → exile, etc.) never has a DOM card; fly a few ghosts.
  let k = 0;
  for (const id in prevZone) {
    if (takenIds.has(+id)) continue;
    const a = prevZone[id], b = newZone[id];
    if (!pilesBefore[a] || a === b) continue;
    if (b && !pilesAfter[b]) continue;
    if (k >= 14) break;
    const ref = prevRef[id] || s.cards[id]?.ref;       // what it showed (a copy leaving shows the copy)
    const from = dropped([+id]) || pilesBefore[a];
    // Cards going into someone else's hidden hand stay face down.
    const hidden = /:hand$/.test(b || '') || /:hand$/.test(a || '');
    if (!b) { ghost({ from, to: pilesAfter.graveyard, img: db[ref]?.img, faceDown: isLib(a), flipToFront: isLib(a), mode: 'vanishAtEnd', delay: k * 70 }); }
    else ghost({ from, to: pilesAfter[b], img: db[ref]?.img, faceDown: isLib(a) || hidden, flipToFront: isLib(a) && !isLib(b) && !hidden, delay: k * 70 });
    k++;
  }
  if (landed) landing = null;
  prevZone = newZone;
  prevRef = {};
  for (const id in s.cards) prevRef[id] = s.cards[id].ref;
}
