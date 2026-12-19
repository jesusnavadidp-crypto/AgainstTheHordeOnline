// The zoomed card preview shown on hover.
import { db } from '../scryfall.js';
import { KW_TOGGLES, kwForSide, kwName, zoneOf, signedPT } from '../game.js';
import { esc } from '../view.js';
import { bonusParts, defender, face, givenBy, hasKw, isFaceDown, isWalker, kwState, levelShown, marksText, peekFace, power, showsSick } from '../rules.js';
import { describeBoost } from '../cardtext.js';
import { kwSource } from './cardmenu.js';
import { $ } from './dom.js';
import { store } from './store.js';

/* =================== zoom preview =================== */
let zoomFor = null, zoomTimer = 0;
export function cardIdOf(t) {
  if (t.classList.contains('card')) return t._ids?.[0];
  if (t.classList.contains('vcard')) return +t.dataset.id;
  const pile = t.closest('.pile');
  if (pile?.dataset.pile && store.state) {
    const [, seat, zone] = pile.dataset.pile.split(':'), st = store.state.seats?.[seat];
    if (zone === 'library') return st?.topUp ? st.zones.library[0] : undefined;      // only a revealed top card, never a hidden one
    return ['graveyard', 'exile', 'command'].includes(zone) ? st?.zones[zone].at(-1) : undefined;
  }
  if (pile && store.state) { const z = store.state.zones[pile.id.replace('pile-', '')]; return z.at(-1); }
}
export function showZoom(t) {
  const id = cardIdOf(t);
  const c = store.state?.cards[id];
  if (!c) return;
  const d = face(db, c), down = isFaceDown(db, c);
  const p = peekFace(db, c);                                   // face down: its real front, only to look at
  const z = $('#zoom');
  const img = z.querySelector('img');
  if (p.large || p.img) img.src = p.large || p.img; else img.removeAttribute('src');
  const tags = [];
  const n = t._ids?.length || 1;
  if (n > 1) tags.push(`<span class="tag hot">${n} in this stack</span>`);
  if (c.token) tags.push('<span class="tag">Token</span>');
  if (c.copy) tags.push(`<span class="tag hot">Copy · really ${esc(c.copy.name)}</span>`);
  const zone = zoneOf(store.state, id);
  if (c.castFromGy && (zone === 'reveal' || zone === 'stack')) tags.push(`<span class="tag">Flashback: cast from the graveyard${c.flashbackExile ? ', exiled after' : ''}</span>`);
  if (c.creature && zone === 'battlefield') {
    const { p, t: tt } = power(store.state, db, c);
    tags.push(`<span class="tag hot">${p}/${tt}</span>`);
    for (const b of bonusParts(store.state, db, c)) tags.push(`<span class="tag">${signedPT(b.p, b.t)} ${esc(b.label)}</span>`);
    if (showsSick(store.state, db, c)) tags.push('<span class="tag">Summoning sick: can\'t attack this turn</span>');
    else if (!c.owner && defender(store.state, db, c)) tags.push('<span class="tag">Doesn\'t attack</span>');
  }
  if (c.creature && zone === 'battlefield') {
    // Switchable keyword abilities the card has now, and where each comes from; or that it lacks one its text gives.
    for (const kw of KW_TOGGLES.filter(k => kwForSide(k, c.owner, store.state))) {
      const { on, from, by } = kwState(store.state, db, c, kw);
      if (on) tags.push(`<span class="tag kw">${kwName(kw)} · ${esc(kwSource(store.state, c, from, by))}</span>`);
      else if (from !== 'text' && hasKw(db, c, kw)) tags.push(`<span class="tag kw off">No ${kw} · ${esc(kwSource(store.state, c, from))}</span>`);
    }
  }
  if (zone === 'battlefield') for (const b of givenBy(db, c)) tags.push(`<span class="tag">Gives ${esc(describeBoost(b))}</span>`);
  if (c.flashback) tags.push('<span class="tag">Recast from graveyard</span>');
  if (db[c.ref]?.back) tags.push(`<span class="tag hot">Double-faced · F to transform${c.flipped ? ' back' : ''}</span>`);
  else if (down) tags.push('<span class="tag hot">Face down: plays as a 2/2 with no name or abilities · F to turn face up</span>');
  if (isWalker(db, c) && zone === 'battlefield') tags.push(`<span class="tag hot">Loyalty ${(parseInt(d.loyalty) || 0) + (c.loy || 0)}</span>`);
  if (zone === 'battlefield' && levelShown(db, c)) tags.push(`<span class="tag hot">${marksText(db, c)}</span>`);
  else if (c.marks) tags.push(`<span class="tag">${c.marks} counter${c.marks > 1 ? 's' : ''}</span>`);
  if (c.commander && c.deaths) tags.push(`<span class="tag">Died ${c.deaths}×</span>`);
  z.querySelector('.zoom-info').innerHTML = `<h4>${esc(p.name || c.name)} <span class="t">${esc(p.cost || '')}</span></h4><div class="t">${esc(p.type || '')}</div>${p.text ? `<div class="o">${esc(p.whole || p.text)}</div>` : ''}<div class="tags">${tags.join('')}</div>`;
  const r = t.getBoundingClientRect();
  z.classList.toggle('left', r.left + r.width / 2 > innerWidth * 0.58);
  z.classList.add('on');
}
// After a change (a card transformed, tapped, got counters), the preview shows the card as it is now.
export function refreshZoom() {
  if (!zoomFor || !$('#zoom').classList.contains('on')) return;
  if (zoomFor.isConnected && store.state?.cards[cardIdOf(zoomFor)]) showZoom(zoomFor); else hideZoom();
}
export function hideZoom() { $('#zoom').classList.remove('on'); zoomFor = null; clearTimeout(zoomTimer); }
const ZOOMABLE = '.card:not(.ghost), .vcard, #pile-graveyard .pile-top.has, #pile-exile .pile-top.has, [data-pile] .pile-top.has';
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  const t = e.target.closest(ZOOMABLE);
  if (!t || t === zoomFor || store.drag?.started || $('#menu').classList.contains('on')) return;
  if (t.parentElement?.id === 'seat-hand') { hideZoom(); return; }
  zoomFor = t;
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => zoomFor === t && showZoom(t), 140);
});
document.addEventListener('pointerout', e => {
  const t = e.target.closest(ZOOMABLE);
  if (t && !t.contains(e.relatedTarget)) hideZoom();
});
