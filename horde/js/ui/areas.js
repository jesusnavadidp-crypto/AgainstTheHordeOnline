// Drop areas (game.js areasOf): named piles of cards on a board. The Horde's sit at the right of its hand
// row, a Survivor's in the Lands / Other permanents row of the board the dock shows. Each board has a
// "+ New area" strip: dropping cards on it makes an area (drag.js, droprules.js). An area of up to
// AREA_SPREAD cards shows them side by side (view.js draws them into its row); more collapse into a pile
// tile that opens the viewer. Its name is renamed by clicking it.
import { db } from '../scryfall.js';
import { AREA_NAME_MAX, areasOf, boardZones, cleanAreaName, seatOf } from '../game.js';
import { AREA_SPREAD } from '../view.js';
import { $ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { openViewer } from './panels.js';
import { editText } from './numedit.js';

const BOARDS = [{ host: '#horde-areas', pre: '' }, { host: '#seat-areas', pre: 's:' }];
const pileKey = (side, key) => (side ? `S:${side}:${key}` : key);
// Anyone manages the Horde's areas; a Survivor only their own.
export const mayChange = side => !side || side === mySeat();

/** Draw every board's areas (before view.js renders cards into their rows). Areas that went stay until
 * pruneAreas(), after the render has measured where their cards were. */
export function renderAreas(s) {
  const sides = [null, store.viewSeat || mySeat()];
  BOARDS.forEach(({ host, pre }, i) => {
    const box = $(host), side = sides[i], seat = side && seatOf(s, side);
    box.dataset.side = side || '';
    let strip = box.querySelector('.area-new');
    if (!strip) {
      strip = document.createElement('div');
      strip.className = 'area-new';
      strip.innerHTML = '<span class="an-idle">+ New area</span><span class="an-drag">New area</span>';
      box.prepend(strip);
    }
    strip.dataset.drop = pre + 'newarea';
    strip.title = mayChange(side) ? 'Drop cards here to make a new area' : `Only ${seat?.name || 'that player'} can make areas on their board`;
    const zs = side && !seat ? null : boardZones(s, side), list = zs ? areasOf(s, side) : [];
    const keep = new Set();
    for (const a of list) {
      const ids = zs[a.key] || [];
      let el = box.querySelector(`.area[data-area="${a.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'area entering';
        el.dataset.area = a.id;
        el.innerHTML = `<div class="area-head"><span class="area-name"></span><b class="area-n"></b></div><div class="row area-row" id="area-${a.id}"></div>
          <div class="pile area-tile"><div class="pile-top has"><img alt="" draggable="false"></div></div>`;
        el.addEventListener('animationend', () => el.classList.remove('entering'), { once: true });
        box.appendChild(el);
      }
      el.classList.remove('leaving');
      keep.add(el);
      el.dataset.drop = pre + a.key;
      const tile = el.querySelector('.area-tile');
      tile.dataset.drop = pre + a.key;
      tile.dataset.pile = pileKey(side, a.key);
      const big = ids.length > AREA_SPREAD;
      el.classList.toggle('collapsed', big);
      const name = el.querySelector('.area-name');
      if (name.textContent !== a.name) name.textContent = a.name;
      name.classList.toggle('editable', mayChange(side));
      name.title = mayChange(side) ? 'Click to rename' : `${a.name} (only ${seat?.name || 'its player'} can rename it)`;
      el.querySelector('.area-n').textContent = big ? ids.length : '';
      tile.title = `${a.name}: ${ids.length} cards. Click to look through them.`;
      const top = ids.length ? s.cards[ids.at(-1)] : null, img = tile.querySelector('img'), src = big && top ? db[top.ref]?.img || '' : '';
      if (img.dataset.src !== src) { img.dataset.src = src; src ? (img.src = src) : img.removeAttribute('src'); }
    }
    for (const el of box.querySelectorAll('.area')) if (!keep.has(el)) el.classList.add('leaving');
  });
}
/** Take away the areas that went (called once the render has measured the cards that were in them). */
export function pruneAreas() {
  for (const el of document.querySelectorAll('.areas .area.leaving')) el.remove();
}

const sideOf = box => box?.dataset.side || null;
document.addEventListener('click', e => {
  if (!store.state || !(e.target instanceof Element)) return;
  const name = e.target.closest('.area-name');
  const box = e.target.closest('.areas');
  if (name && box) {
    const side = sideOf(box), id = +name.closest('.area').dataset.area;
    if (!mayChange(side)) { toast(`Only ${seatOf(store.state, side)?.name || 'that player'} can rename their areas.`); return; }
    editText(name, { max: AREA_NAME_MAX, clean: cleanAreaName,
      get: () => store.state?.areas?.[id]?.name ?? null,
      set: v => dispatch({ t: 'AREA_NAME', area: id, name: v }) });
    return;
  }
  const tile = e.target.closest('.area-tile');
  if (tile && box) {
    const side = sideOf(box), key = 'area:' + tile.closest('.area').dataset.area;
    openViewer(side ? { seat: side, zone: key } : key);
    return;
  }
  if (e.target.closest('.area-new') && box) toast('Drag cards onto "New area" to make one, or use a card\'s menu: Move to area.');
});
