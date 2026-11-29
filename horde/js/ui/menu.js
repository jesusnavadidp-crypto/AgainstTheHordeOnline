// The pop-up menu (with its "apply to" amount) used by cards and piles.
import { esc } from '../view.js';
import { $ } from './dom.js';
import { store } from './store.js';
import { editNumber } from './numedit.js';

/* =================== menus =================== */
export function openMenu(x, y, { title, max = 1, items }) {
  if (!items.length) return;
  store.lastMenuAt = [x, y];
  const m = $('#menu');
  store.menuState = { amt: 1, max, items };
  const draw = () => {
    m.innerHTML = `<h5><span>${esc(title)}</span>${max > 1 ? `<span>×${max}</span>` : ''}</h5>` +
      (max > 1 ? `<div class="amt">Apply to <button class="step sm" data-amt="-1">−</button><b class="num-edit" data-amt-edit title="Click to type a number">${store.menuState.amt}</b><button class="step sm" data-amt="1">+</button><button class="chip" data-amt="all">All</button></div>` : '') +
      items.map((it, i) => it === 'sep' ? '<div class="sep"></div>'
        : it.head ? `<div class="mh">${esc(it.head)}</div>`          // a section title
        : it.note ? `<div class="mnote">${esc(it.note)}</div>`
        : it.toggle ? `<button class="mi tgl ${it.check ? 'checked' : ''}" data-i="${i}" role="menuitemcheckbox" aria-checked="${!!it.check}"><span>${esc(it.label)}</span><span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}<i class="tg"></i></span></button>`   // an on/off switch
        : `<button class="mi ${it.danger ? 'danger' : ''} ${it.check ? 'checked' : ''}" data-i="${i}"><span>${it.check !== undefined ? '<i class="ck"></i>' : ''}${esc(it.label)}</span>${it.hint ? `<kbd>${esc(it.hint)}</kbd>` : it.kbd ? `<kbd>${it.kbd}</kbd>` : ''}</button>`).join('');
  };
  draw();
  m._draw = draw;
  m.classList.add('on');
  // Layout size, not getBoundingClientRect: the opening animation scales the menu down, which made
  // a long menu look shorter than it is and run off the bottom of the screen.
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}
export function closeMenu() { $('#menu').classList.remove('on'); store.menuState = null; }
$('#menu').addEventListener('click', e => {
  const n = e.target.closest('[data-amt-edit]');
  if (n) {
    editNumber(n, { get: () => store.menuState?.amt, min: 1, max: store.menuState.max,
      set: v => { if (store.menuState) { store.menuState.amt = v; $('#menu')._draw(); } } });
    return;
  }
  const a = e.target.closest('[data-amt]');
  if (a) {
    const v = a.dataset.amt;
    store.menuState.amt = v === 'all' ? store.menuState.max : Math.max(1, Math.min(store.menuState.max, store.menuState.amt + +v * (e.shiftKey ? 5 : 1)));
    $('#menu')._draw();
    return;
  }
  const b = e.target.closest('.mi');
  if (!b) return;
  const it = store.menuState.items[+b.dataset.i];
  const k = store.menuState.amt;
  closeMenu();
  it.fn(k);
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu, .num-input')) closeMenu(); }, true);
