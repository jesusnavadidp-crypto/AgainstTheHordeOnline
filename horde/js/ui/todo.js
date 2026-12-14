// The To do tab: what cards' triggered abilities and spells ask for, with a button to apply the part the table
// understands (docs/ABILITIES.md). What to show and when to open: todorules.js (pure). Reading and planning: triggers.js, effects.js.
import { db, ensure } from '../scryfall.js';
import { esc } from '../view.js';
import { zoneOf } from '../game.js';
import { face } from '../rules.js';
import { WHENS, newTriggers, triggerOf } from '../triggers.js';
import { pickToken, planStep, readEffects, splitHands, stepsOf } from '../effects.js';
import { stackKey } from '../copies.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { editNumber } from './numedit.js';
import { closeAutoPanel, openPanel, panelInfo, panelOpen, roomBeside } from './sidepanel.js';
import { findToken, runAbility } from './abilitymenu.js';
import { afterResolve } from './cards.js';
import { badgeText, emptied, groupPool, mustWait, newHordeLines, normPrefs, numKey, pruneKept, shouldAutoOpen, togglePick, visible } from './todorules.js';

/* =================== finding what an action set off =================== */
const QUIET = new Set(['TRIGGER', 'TRIGGER_DONE', 'NOTE']);   // these never set anything off
const CHUNK = 60;

/** From settle (dispatch.js): the steps it took, [{ before, after, a }]. Adds what they set off to the list, in TRIGGER actions.
 *  A failure here must never break the action that caused it. */
export async function noteTriggers(steps) {
  try {
    const items = [];
    for (const { before, after, a } of steps) if (before && after && a && !QUIET.has(a.t)) items.push(...splitHands(after, db, newTriggers(before, after, db, a)));
    for (let i = 0; i < items.length; i += CHUNK) await dispatch({ t: 'TRIGGER', items: items.slice(i, i + CHUNK) }, false);
  } catch (err) { console.error('Reading triggers failed:', err); }
}

/* =================== reminder switches (the Abilities tab) =================== */
const PREFS = 'horde.remind';
let prefs = normPrefs((() => { try { return JSON.parse(localStorage.getItem(PREFS)); } catch { return null; } })());
function paintPrefs() {
  for (const g of $$('#td-remind [data-pref]')) {
    const on = prefs[g.dataset.pref];
    g.style.setProperty('--i', on ? 0 : 1);
    for (const b of g.querySelectorAll('button')) { const sel = (b.dataset.v === '1') === on; b.classList.toggle('on', sel); b.setAttribute('aria-checked', sel); }
  }
}
$('#td-remind').addEventListener('click', e => {
  const b = e.target.closest('[data-v]'), g = b?.closest('[data-pref]');
  if (!g) return;
  prefs = { ...prefs, [g.dataset.pref]: b.dataset.v === '1' };
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch {}
  paintPrefs(); refresh();
});
paintPrefs();

/* =================== the list =================== */
const lines = s => visible(s?.todo, mySeat(), !!store.online, prefs);
/** How many lines wait for this player (the badge). */
export const todoCount = () => lines(store.state).length;

let kept = {};            // numbers typed by the player: numKey(line id, step) → number
let picks = {};           // cards chosen for a step: numKey(line id, step) → [card ids]
let working = false;      // applying a line: the buttons wait
let lastHtml = '';
const seen = new Set();   // lines already shown once: only new ones slide in
const effects = new Map();

// What a line says and what each of its steps would do now.
function planLine(item) {
  const trig = triggerOf(db, item);
  if (!trig) return { trig: null, steps: [], plans: [], check: true };
  const key = `${item.name}\n${trig.effect}`;
  if (!effects.has(key)) effects.set(key, readEffects(trig.effect, item.name));
  const { steps: all, check } = effects.get(key), steps = stepsOf(item, all);
  return { trig, steps, check: check && !item.part, plans: steps.map((st, i) => plan(item, st, i)) };
}
const plan = (item, st, i) => planStep(store.state, db, item, st, kept[numKey(item.id, i)], picks[numKey(item.id, i)]);
const actionable = (st, p) => st.do === 'ability' || p.missing || p.actions?.length > 0 || p.pick?.pool.length > 0;
// A choice still to make: Apply waits for it.
const undecided = p => !!p.pick && !p.pick.upTo && p.pick.chosen.length < p.pick.need;

// The cards to choose from, as small cards to click; nothing to click when all of them go.
const pickGroups = p => groupPool(p.pick.pool, id => { const c = store.state.cards[id]; return zoneOf(store.state, id) === 'battlefield' ? stackKey(db, c, c.owner, store.state) : `${c.ref}|${+!!c.flipped}`; });
function pickHtml(p, off) {
  const { pool, need, upTo, chosen } = p.pick, fixed = !upTo && need === pool.length;
  const cards = pickGroups(p).map((g, k) => {
    const c = store.state.cards[g[0]], d = face(db, c), n = g.filter(id => chosen.includes(id)).length, img = d.img || d.art;
    return `<button class="vcard td-c${n ? ' on' : ''}${img ? '' : ' noimg'}" data-id="${g[0]}" data-g="${k}" aria-pressed="${!!n}" aria-label="${esc(d.name || c.name)}"${off || fixed ? ' disabled' : ''}>${img ? `<img src="${esc(img)}" alt="" draggable="false">` : `<span>${esc(d.name || c.name)}</span>`}${g.length > 1 ? `<b class="td-cn">${n && n < g.length ? `${n}/` : '×'}${g.length}</b>` : ''}</button>`;
  }).join('');
  const says = fixed ? '' : `${chosen.length} of ${need} chosen${upTo ? ' (or fewer)' : ''}`;
  return `<div class="td-pick">${says ? `<small class="td-hint">${says}</small>` : ''}<div class="td-cards">${cards}</div></div>`;
}

function lineHtml(item, off) {
  const s = store.state;
  let pl;
  try { pl = planLine(item); } catch (err) { console.error(err); pl = { trig: null, steps: [], plans: [], check: true }; }
  const { trig, steps, plans, check } = pl;
  const d = face(db, { ref: item.ref, flipped: item.flipped });
  const art = d.art || d.img, card = item.srcs.find(id => s.cards[id]);
  const who = item.owner && !store.online ? s.seats?.[item.owner]?.name : '';
  const rows = steps.map((st, i) => {
    const p = plans[i], todo = actionable(st, p), n = p.n;
    const guess = p.guess && kept[numKey(item.id, i)] === undefined;
    const stepper = p.edit && n != null ? `<span class="td-num"><button class="step sm" data-d="-1" aria-label="Less"${off ? ' disabled' : ''}>−</button><b class="td-n num-edit${guess ? ' guess' : ''}" title="Click to type a number">${Math.abs(n)}</b><button class="step sm" data-d="1" aria-label="More"${off ? ' disabled' : ''}>+</button></span>` : '';
    return `<div class="td-step${todo ? '' : ' none'}" data-i="${i}"><span class="td-lbl">${esc(p.label || '')}</span>${stepper}${guess ? '<small class="td-hint">Set the number</small>' : ''}${todo ? '' : `<small class="td-hint">${p.pick ? 'No such cards here' : 'Nothing to do'}</small>`}${p.pick?.pool.length && p.pick.need ? pickHtml(p, off) : ''}</div>`;
  }).join('');
  const go = plans.some((p, i) => actionable(steps[i], p));
  const btns = steps.length
    ? `${go ? `<button class="primary td-apply" data-act="apply"${off || plans.some(undecided) ? ' disabled' : ''}>Apply</button>` : ''}<button class="ghost-btn td-skip" data-act="skip"${off ? ' disabled' : ''}>Skip</button>`
    : `<button class="ghost-btn td-skip" data-act="skip"${off ? ' disabled' : ''}>Done</button>`;
  const cls = `td-line${seen.has(item.id) ? '' : ' new'}`;
  return `<article class="${cls}" data-id="${item.id}">
    <header class="td-head"><span class="vcard td-art" data-id="${card ?? ''}">${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}</span>
      <div class="td-title"><b class="td-name">${esc(item.name)}${item.srcs.length > 1 ? ` <span class="td-x">×${item.srcs.length}</span>` : ''}</b>
        <span class="td-tags"><span class="td-when">${esc(WHENS[item.when] || item.when)}</span>${who ? `<span class="td-who">${esc(who)}</span>` : ''}</span></div></header>
    ${trig?.line ? `<p class="td-text">${esc(trig.line)}</p>` : ''}
    ${rows ? `<div class="td-steps">${rows}</div>` : ''}
    ${!steps.length ? '<p class="td-check">This one is up to you.</p>' : check ? '<p class="td-check">Check the card: the table can\'t tell if this applies, or part of it is up to you.</p>' : ''}
    <div class="td-btns">${btns}</div></article>`;
}

const stackN = s => (s.phase === 'resolve' ? s.zones.stack.length : 0);
// A Horde spell still on the stack: what it does, and the same two buttons as under the card. Resolved, it becomes a line.
function spellHtml(id) {
  const c = store.state.cards[id], d = face(db, c), art = d.art || d.img, off = store.busy ? ' disabled' : '';
  return `<article class="td-line td-spell" data-spell="${id}">
    <header class="td-head"><span class="vcard td-art" data-id="${id}">${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}</span>
      <div class="td-title"><b class="td-name">${esc(c.name)}</b><span class="td-tags"><span class="td-when">On the stack</span></span></div></header>
    ${d.text ? `<p class="td-text">${esc(d.text)}</p>` : ''}
    <div class="td-btns"><button class="primary td-apply" data-spell-act="resolve"${off}>Resolved</button><button class="ghost-btn" data-spell-act="counter"${off}>Countered</button></div></article>`;
}

export function renderTodo() {
  const s = store.state;
  if (!s) return;
  kept = pruneKept(kept, s.todo); picks = pruneKept(picks, s.todo);
  const list = lines(s), off = store.busy || working || s.phase === 'horde';
  $('#td-skipall').hidden = list.length < 2;
  $('#td-skipall').disabled = off;
  $('#td-sub').textContent = list.length || stackN(s) ? '' : 'Triggered abilities and spells will show here when they happen, with a button to apply what they do.';
  const stack = s.phase === 'resolve' ? s.zones.stack : [];
  const html = stack.map(id => spellHtml(id)).join('') + list.map(x => lineHtml(x, off)).join('');
  if (html !== lastHtml) $('#td-list').innerHTML = lastHtml = html;
  for (const x of list) seen.add(x.id);
}
// A change to the list or the switches: redraw what shows.
function refresh() {
  updateBadges();
  if (store.state && panelOpen('todo')) renderTodo();
}

function updateBadges() {
  const t = badgeText(store.state ? todoCount() : 0);
  for (const b of [$('#td-badge'), $('#sp-tabs [data-tab="todo"] .td-badge')]) if (b) { if (b.textContent === t) continue; if (t) b.classList.remove('pop'); b.textContent = t; b.hidden = !t; if (t) { void b.offsetWidth; b.classList.add('pop'); } }
}

let held = false;   // Horde lines arrived while the tab had to wait (mustWait)
/** After each render: the badges, opening the tab when a spell went on the stack or a Horde line arrived, closing it when
 *  the list is empty again. On a screen too narrow for it to sit beside the board it waits while it would cover the spells
 *  or the attackers (mustWait), and on a small one only the badge tells. */
export function watchTodo(prev) {
  const s = store.state;
  if (!s) return;
  updateBadges();
  const beside = roomBeside(), room = beside || matchMedia('(min-width: 900px)').matches;
  const open = room && shouldAutoOpen(prev, s, mySeat(), !!store.online, prefs, panelInfo(), held, beside);
  held = mustWait(s, beside) && (held || newHordeLines(prev, s, mySeat(), !!store.online, prefs).length > 0) && lines(s).some(x => !x.owner);
  if (open) openPanel('todo', 'auto');
  else if (prev && !s.zones.stack.length && (emptied(lines(prev).length, todoCount()) || (prev.zones.stack.length && !todoCount())) && panelOpen('todo')) closeAutoPanel();
}

/* =================== skipping and applying =================== */
const find = id => store.state?.todo.find(x => x.id === id);

async function skip(ids) {
  if (working || !ids.length) return;
  working = true; renderTodo();
  try { await dispatch({ t: 'TRIGGER_DONE', ids }); } finally { working = false; renderTodo(); }
}

// The token's card data, loaded: from the card's related tokens, else a search.
async function tokenRef(item, st) {
  await ensure(db[item.ref]?.parts || []).catch(() => {});
  return pickToken(store.state, db, item, st) || (await findToken(st.name, st.p, st.t))?.id || null;
}

async function apply(id) {
  if (working || store.busy || store.state.phase === 'horde') return;
  const item = find(id);
  if (!item) return;
  working = true; renderTodo();
  try {
    const { steps: found, plans } = planLine(item);
    if (plans.some(undecided)) return;
    const steps = [], mine = plans.map(p => p.pick?.chosen);       // (the choices go with the line)
    for (let i = 0; i < found.length; i++) {
      let st = found[i];
      if (plan(item, st, i).missing) {
        const ref = await tokenRef(item, st).catch(() => null);
        if (!ref) { toast(`Couldn't load the ${st.name || 'token'}: check the connection.`); return; }
        st = { ...st, ref };
      }
      steps.push(st);
    }
    const r = await dispatch({ t: 'TRIGGER_DONE', ids: [id] });          // first, so two players pressing at once apply it once
    if (!r.before?.todo?.some(x => x.id === id)) return;
    const later = [];
    for (let i = 0; i < steps.length; i++) {
      const p = planStep(store.state, db, item, steps[i], kept[numKey(id, i)], mine[i]);
      if (steps[i].do === 'ability') { later.push([steps[i].key, p.n ?? steps[i].n]); continue; }
      for (const a of p.actions || []) if (!(await dispatch(a, false)).before) return;
    }
    for (const [key, n] of later) runAbility(key, n, item.owner);        // the reveal dialog, last
  } finally { working = false; renderTodo(); }
}

$('#td-skipall').addEventListener('click', () => skip(lines(store.state).map(x => x.id)));
$('#td-list').addEventListener('click', e => {
  const sp = e.target.closest('[data-spell-act]');
  if (sp) { dispatch({ t: 'RESOLVE_STACK', id: +sp.closest('[data-spell]').dataset.spell, ...(sp.dataset.spellAct === 'counter' ? { countered: true } : {}) }).then(afterResolve); return; }
  const el = e.target.closest('[data-act], .step, .td-n, .td-c'), line = el?.closest('.td-line');
  if (!line || el.disabled) return;
  const id = +line.dataset.id;
  if (el.dataset.act === 'apply') { apply(id); return; }
  if (el.dataset.act === 'skip') { skip([id]); return; }
  const item = find(id), i = +el.closest('.td-step')?.dataset.i;
  if (!item || Number.isNaN(i)) return;
  const p = planLine(item).plans[i];
  if (el.classList.contains('td-c')) {
    const g = pickGroups(p)[+el.dataset.g];
    if (g?.includes(+el.dataset.id)) { picks[numKey(id, i)] = togglePick(p.pick.chosen, g, p.pick.need); renderTodo(); }
    return;
  }
  if (p?.n == null) return;
  const sign = p.n < 0 ? -1 : 1, set = v => { kept[numKey(id, i)] = sign * v; renderTodo(); };
  if (el.classList.contains('td-n')) editNumber(el, { get: () => Math.abs(p.n), set, min: 0, max: 999 });
  else set(Math.max(0, Math.min(999, Math.abs(p.n) + +el.dataset.d)));
});
