// Show a card to the table: double click a card to see it full screen with
// everything else blurred. Any click or Esc closes it. Only on this screen: nothing goes to the room.
import { db } from '../scryfall.js';
import { zoneOf } from '../game.js';
import { isFaceDown, isWalker, levelShown, marksText, power } from '../rules.js';
import { esc } from '../view.js';
import { $ } from './dom.js';
import { store } from './store.js';
import { cardIdOf, hideZoom } from './zoom.js';
import { DOUBLE_CLICK_MS, isDoubleClick } from './keyrules.js';

const box = $('#showcard');
export const showingCard = () => box.classList.contains('on');

// Everything that can be shown: board, hand, stack and reveal cards, the viewer's cards, the big reveal, pile tops.
export const SHOWABLE = '.card:not(.ghost), .vcard, .rs-card, #pile-graveyard .pile-top.has, #pile-exile .pile-top.has, [data-pile] .pile-top';
export function showableId(el) {
  const t = el?.closest(SHOWABLE);
  if (!t) return undefined;
  if (t.classList.contains('rs-card')) return +t.dataset.id;
  return cardIdOf(t);
}

export function showCard(id) {
  const s = store.state, c = s?.cards[id];
  if (!c) return;
  const d = db[c.ref] || {};
  // Double-faced cards show both faces, the one face up first.
  let faces = d.back ? [{ ...d, name: d.name.split(' // ')[0] }, { ...d, ...d.back }] : [d];
  if (d.back && c.flipped) faces = faces.reverse();
  const zone = zoneOf(s, id);
  const tags = [];
  // A face-down card shows its real front here, as on hover (the table still shows the back).
  if (isFaceDown(db, c)) tags.push('<span class="sc-tag hot">Face down: plays as a 2/2</span>');
  if ((zone === 'reveal' || zone === 'stack') && c.castFromGy) tags.push('<span class="sc-tag fbt">Flashback</span>');
  const bf = zone === 'battlefield' || (c.owner && s.seats?.[c.owner]?.zones.battlefield.includes(id));
  if (bf && c.creature && !isWalker(db, c)) { const { p, t } = power(s, db, c); tags.push(`<span class="sc-tag hot">${p}/${t}</span>`); }
  if (bf && isWalker(db, c)) tags.push(`<span class="sc-tag hot">Loyalty ${(parseInt(faces[0].loyalty) || 0) + (c.loy || 0)}</span>`);
  if (c.counters) { const k = (c.counters > 0 ? '+' : '') + c.counters; tags.push(`<span class="sc-tag">${k}/${k} counters</span>`); }
  if (bf && levelShown(db, c)) tags.push(`<span class="sc-tag hot">${marksText(db, c)}</span>`);
  else if (c.marks) tags.push(`<span class="sc-tag">◆ ${c.marks} counter${c.marks > 1 ? 's' : ''}</span>`);
  if (bf && c.tapped) tags.push('<span class="sc-tag">Tapped</span>');
  if (c.token) tags.push('<span class="sc-tag">Token</span>');
  if (c.copy) tags.push(`<span class="sc-tag hot">Copy · really ${esc(c.copy.name)}</span>`);
  box.style.setProperty('--n', faces.length);
  box.classList.toggle('tagged', tags.length > 0);
  box.innerHTML = `<div class="sc-faces">${faces.map((f, i) => {
    const src = f.large || f.img, low = f.img && f.img !== src ? f.img : '';
    return `<div class="sc-face${i ? ' other' : ''}"${low ? ` style="background:center/cover url('${esc(low)}')"` : ''}>${src
      ? `<img alt="${esc(f.name || c.name)}" src="${esc(src)}" draggable="false">`
      : `<div class="sc-text"><b>${esc(f.name || c.name)}</b><i>${esc(f.type || '')}</i><p>${esc(f.text || '')}</p></div>`}</div>`;
  }).join('')}</div>${tags.length ? `<div class="sc-tags">${tags.join('')}</div>` : ''}`;
  hideZoom();
  box.classList.add('on');
}
export function hideCard() { box.classList.remove('on'); box.innerHTML = ''; }
box.addEventListener('click', e => { e.stopPropagation(); hideCard(); });

// A click on a card: its single-click action (tap, play, mill, menu…) waits out the double-click window,
// so a double click shows the card instead of also tapping or milling. With no single-click action
// (`single` null) nothing waits. Drags, buttons and keys don't go through here.
let last = null, timer = 0;
export function cardClick(id, x, y, single) {
  const now = { t: performance.now(), x, y, id };
  clearTimeout(timer);
  if (isDoubleClick(last, now)) { last = null; showCard(id); return; }
  last = now;
  if (single) timer = setTimeout(() => { last = null; single(); }, DOUBLE_CLICK_MS);
}
// The big revealed card has no single-click action: a double click shows it full screen.
$('#reveal-show').addEventListener('dblclick', e => { const id = showableId(e.target); if (id != null) showCard(id); });
