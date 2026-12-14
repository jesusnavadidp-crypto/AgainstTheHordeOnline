// The pop-up menu (with its "apply to" amount) used by cards and piles.
import { esc } from '../view.js';
import { $ } from './dom.js';
import { store } from './store.js';
import { editNumber } from './numedit.js';

/* =================== menus =================== */
// `max`: how many cards the items can reach. `pile`: how many of them are the clicked pile, when a stack
// is drawn as several piles; then "This pile" picks the pile and "All N" every copy. `amt`: the starting amount.
// `amtLabel`: the text before the stepper when it isn't "Apply to" (then the "×N" by the title is left out: N is a limit).
// `all: false`: no "All" button (the amount is how many to make, not how many there are).
// An item with `sub: k => ({ title, items })` opens a submenu in its place (with ‹ back to this one); `back`
// is the menu a submenu came from.
export function openMenu(x, y, opts) {
  const { title, max = 1, pile = max, amt = 1, items, back = null, amtLabel = 'Apply to' } = opts;
  if (!items.length) return;
  store.lastMenuAt = [x, y];
  const m = $('#menu');
  store.menuState = { amt, max, pile, items, opts, back };
  const draw = () => {
    const on = n => store.menuState.amt === n ? ' gold' : '';
    const chips = pile < max
      ? (pile > 1 ? `<button class="chip${on(pile)}" data-amt="pile" title="Only the cards in the pile you clicked">This pile</button>` : '') +
        `<button class="chip${on(max)}" data-amt="all" title="Every copy on this battlefield">All ${max}</button>`
      : opts.all === false ? '' : '<button class="chip" data-amt="all">All</button>';
    m.innerHTML = `<h5>${back ? '<button class="mback" data-back title="Back" aria-label="Back">‹</button>' : ''}<span>${esc(title)}</span>${max > 1 && !opts.amtLabel ? `<span>×${pile < max ? `${pile} of ${max}` : max}</span>` : ''}</h5>` +
      (max > 1 ? `<div class="amt">${esc(amtLabel)} <button class="step sm" data-amt="-1">−</button><b class="num-edit" data-amt-edit title="Click to type a number">${store.menuState.amt}</b><button class="step sm" data-amt="1">+</button>${chips}</div>` : '') +
      items.map((it, i) => it === 'sep' ? '<div class="sep"></div>'
        : typeof it.label === 'function' ? item({ ...it, label: it.label(store.menuState.amt) }, i)     // a label that names the amount
        : it.head ? `<div class="mh">${esc(it.head)}</div>`          // a section title
        : it.note ? `<div class="mnote">${esc(it.note)}</div>`
        : it.toggle ? `<button class="mi tgl ${it.check ? 'checked' : ''}" data-i="${i}" role="menuitemcheckbox" aria-checked="${!!it.check}"><span>${esc(it.label)}</span><span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}<i class="tg"></i></span></button>`   // an on/off switch
        : item(it, i)).join('');
  };
  const item = (it, i) => `<button class="mi ${it.danger ? 'danger' : ''} ${it.check ? 'checked' : ''}" data-i="${i}"><span>${it.check !== undefined ? '<i class="ck"></i>' : ''}${esc(it.label)}</span>${it.hint ? `<kbd>${esc(it.hint)}</kbd>` : it.kbd ? `<kbd>${it.kbd}</kbd>` : ''}${it.sub ? '<i class="msub">›</i>' : ''}</button>`;
  draw();
  m._draw = draw;
  // A submenu slides in where its menu was (restarting the animation of a menu already open).
  m.classList.remove('sub-in');
  if (opts.slide) { void m.offsetWidth; m.classList.add('sub-in'); }
  m.classList.add('on');
  // Layout size, not getBoundingClientRect: the opening animation scales the menu down, which made
  // a long menu look shorter than it is and run off the bottom of the screen.
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}
export function closeMenu() { $('#menu').classList.remove('on'); store.menuState = null; }
/** Back from a submenu to the menu it came from (its amount as it was left). Returns whether there was one. */
export function menuBack() {
  const back = store.menuState?.back;
  if (!back) return false;
  openMenu(store.lastMenuAt[0], store.lastMenuAt[1], { ...back, slide: true });
  return true;
}
$('#menu').addEventListener('click', e => {
  if (e.target.closest('[data-back]')) { menuBack(); return; }
  const n = e.target.closest('[data-amt-edit]');
  if (n) {
    editNumber(n, { get: () => store.menuState?.amt, min: 1, max: store.menuState.max,
      set: v => { if (store.menuState) { store.menuState.amt = v; $('#menu')._draw(); } } });
    return;
  }
  const a = e.target.closest('[data-amt]');
  if (a) {
    const v = a.dataset.amt;
    store.menuState.amt = v === 'all' ? store.menuState.max : v === 'pile' ? store.menuState.pile : Math.max(1, Math.min(store.menuState.max, store.menuState.amt + +v * (e.shiftKey ? 5 : 1)));
    $('#menu')._draw();
    return;
  }
  const b = e.target.closest('.mi');
  if (!b) return;
  const it = store.menuState.items[+b.dataset.i];
  const k = store.menuState.amt;
  if (it.sub) {
    const next = it.sub(k);
    if (next?.items.length) { openMenu(store.lastMenuAt[0], store.lastMenuAt[1], { ...next, slide: true, back: { ...store.menuState.opts, amt: k, slide: false } }); return; }
  }
  closeMenu();
  it.fn?.(k);
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu, .num-input')) closeMenu(); }, true);
