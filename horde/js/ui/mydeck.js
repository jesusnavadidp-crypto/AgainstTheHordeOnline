// Your deck: loading and saving decks, choosing commanders, commander deaths and the opening hand.
import { shuffle } from '../deck.js';
import { survivorsTurn } from '../game.js';
import { db, resolveDeck } from '../scryfall.js';
import { parseDecklist } from '../decklist.js';
import { esc } from '../view.js';
import { $, $$ } from './dom.js';
import { myDisplayName, mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { editNumber } from './numedit.js';
import { closePanel } from './sidepanel.js';
import { handsOver, maxHand } from '../rules.js';
import { endTurn } from './turn.js';
import { toast } from './fx.js';

/* ----- your deck: links, pasted lists, saved decks ----- */
const MYDECKS = 'horde.myDecks';
let myDecks = [];
try { myDecks = JSON.parse(localStorage.getItem(MYDECKS)) || []; } catch {}
function storeMyDecks() { try { localStorage.setItem(MYDECKS, JSON.stringify(myDecks)); } catch {} }

export function openDeckDrawer() {
  $$('.drawer').forEach(x => x.classList.remove('on'));
  closePanel();   // the side panel sits in the same place
  $('#drawer-deck').classList.add('on');
  renderDeckDrawer();
}
function renderDeckDrawer() {
  const seat = store.state?.seats?.[mySeat()];
  $('#deck-tools').hidden = !seat?.deckName;
  $('#deck-saved').innerHTML = myDecks.length ? `<div class="tok-section">Your saved decks</div>` + myDecks.map((d, i) =>
    `<div class="saved-deck"><b>${esc(d.name)}</b><span>${esc(/^https?:/.test(d.input) ? new URL(d.input).hostname.replace('www.', '') : 'pasted list')}</span>
      <button class="chip gold" data-load="${i}">Load</button><button class="chip" data-del="${i}" title="Forget">✕</button></div>`).join('') : '';
}
$('#deck-saved').addEventListener('click', e => {
  const l = e.target.closest('[data-load]'), d = e.target.closest('[data-del]');
  if (l) { const deck = myDecks[+l.dataset.load]; $('#deck-input').value = deck.input; $('#deck-save-name').value = deck.name; loadMyDeck(deck.input, deck.name); }
  if (d) { myDecks.splice(+d.dataset.del, 1); storeMyDecks(); renderDeckDrawer(); }
});
$('#deck-load').addEventListener('click', () => loadMyDeck($('#deck-input').value, $('#deck-save-name').value));
$('#btn-deck').addEventListener('click', () => store.state && ($('#drawer-deck').classList.contains('on') ? $('#drawer-deck').classList.remove('on') : openDeckDrawer()));

async function loadMyDeck(input, saveAs = '') {
  input = input.trim(); saveAs = saveAs.trim();
  if (!input || !store.state) return;
  const st = $('#deck-status');
  $('#deck-load').disabled = true;
  st.textContent = 'Loading…';
  try {
    let deck;
    if (/^https?:\/\//i.test(input)) {
      const r = await fetch('/api/deck?url=' + encodeURIComponent(input)).catch(() => null);
      if (!r) throw new Error('Could not reach the server.');
      const j = await r.json().catch(() => null);
      if (!j) throw new Error('Importing links needs the online server. Paste the deck list as text instead.');
      if (!r.ok) throw new Error(j.error || 'That link could not be imported.');
      deck = j;
    } else deck = { name: '', ...parseDecklist(input) };
    const cards = deck.cards.filter(c => c.section === 'main' || c.section === 'commander');
    if (!cards.length) throw new Error('No cards found. Paste one card per line, like "1 Sol Ring".');
    st.textContent = `Looking up ${cards.length} cards on Scryfall…`;
    const missing = await resolveDeck(cards);
    // Commander lists pasted without a "Commander" heading usually start with it (Moxfield, Archidekt
    // text exports): in a ~100-card singleton list with no commander, a legendary creature (or a card
    // that says it can be your commander) on the first line is the commander, plus a Partner on the second.
    const canLead = c => { const d = c?.ref && db[c.ref]; return !!d && (/Legendary.*\b(Creature|Planeswalker)\b|\bBackground\b/.test(d.type) || /can be your commander/i.test(d.text || '')); };
    const mainCards = cards.filter(c => c.section === 'main');
    const total = cards.reduce((n, c) => n + (c.count || 1), 0);
    if (!cards.some(c => c.section === 'commander') && total >= 98 && total <= 101 && canLead(mainCards[0]) && (mainCards[0].count || 1) === 1) {
      mainCards[0].section = 'commander';
      const d0 = db[mainCards[0].ref];
      if (/\bPartner\b|Choose a Background/i.test(d0?.text || '') && canLead(mainCards[1]) && (mainCards[1].count || 1) === 1) mainCards[1].section = 'commander';
    }
    // Commander decks: let the player confirm or change which cards are their commanders.
    const isCommanderDeck = cards.some(c => c.section === 'commander') || (total >= 98 && total <= 101);
    if (isCommanderDeck) {
      st.textContent = 'Choose your commander…';
      const cands = cards.filter(c => c.ref && db[c.ref] && (c.section === 'commander' || canLead(c)));
      const chosen = await pickCommanders(cands);
      for (const c of cards) if (c.section === 'commander' || chosen.has(c)) c.section = chosen.has(c) ? 'commander' : 'main';
    }
    const entries = [];
    for (const c of cards) {
      const d = c.ref && db[c.ref];
      if (!d) continue;
      const creature = /Creature/.test(d.type);
      const n = c.section === 'commander' ? 1 : Math.min(c.count || 1, 99);
      for (let i = 0; i < n; i++) entries.push({ ref: c.ref, name: d.name, type: d.token ? 'token' : 'card', creature,
        spell: /\b(Instant|Sorcery)\b/.test(d.type) && !creature, section: c.section === 'commander' ? 'commander' : 'main' });
    }
    if (!entries.length) throw new Error('None of those cards were found on Scryfall.');
    if (entries.length > 400) throw new Error('That deck is too big (400 cards max).');
    const main = entries.filter(e => e.section === 'main').length;
    const deckName = saveAs || deck.name || 'My deck';
    const freeMull = entries.some(e => e.section === 'commander') || entries.length >= 98;   // multiplayer: first mulligan is free
    const r = await dispatch({ t: 'SEAT_DECK', seat: mySeat(), name: myDisplayName(), deckName, entries, order: shuffle([...Array(main).keys()]), hand: 7, freeMull });
    if (!r.before) throw new Error('The deck did not reach the room. Try again.');
    if (saveAs) {
      const old = myDecks.find(d => d.name === saveAs);
      if (old) old.input = input; else myDecks.push({ name: saveAs, input });
      storeMyDecks();
    }
    store.viewSeat = mySeat();
    st.textContent = `Loaded ${deckName}: ${entries.length} cards, 7 drawn.` + (missing.length ? ` Not found: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}` : '');
    renderAll(store.state); renderDeckDrawer();
    $('#drawer-deck').classList.remove('on');                     // done: the opening hand waits on the board
    toast(st.textContent);
  } catch (err) {
    console.warn(err);
    st.textContent = err.message || 'Something went wrong loading the deck.';
  } finally { $('#deck-load').disabled = false; }
}

// Dialog: which of these cards are your commanders (one or more). Resolves to the chosen deck lines.
function pickCommanders(cands) {
  return new Promise(resolve => {
    const pick = new Set(cands.filter(c => c.section === 'commander'));
    const list = [...cands].sort((a, b) => pick.has(b) - pick.has(a));
    const draw = () => {
      $('#cmd-grid').innerHTML = list.length ? list.map((c, i) => { const d = db[c.ref];
        return `<button class="cmd-opt ${pick.has(c) ? 'on' : ''}" data-i="${i}"><img src="${d.img || ''}" alt=""><span>${esc(d.name)}</span></button>`; }).join('')
        : '<p class="drawer-sub">No legendary creatures found in this list.</p>';
      $('#cmd-ok').textContent = pick.size ? `Confirm ${pick.size} commander${pick.size > 1 ? 's' : ''}` : 'Play without a commander';
    };
    const close = v => { $('#cmd-pick').classList.remove('on'); $('#cmd-pick').onclick = null; resolve(v); };
    $('#cmd-pick').onclick = e => {
      const o = e.target.closest('.cmd-opt');
      if (o) { const c = list[+o.dataset.i]; pick.has(c) ? pick.delete(c) : pick.add(c); draw(); }
      else if (e.target.closest('#cmd-ok')) close(pick);
      else if (e.target.closest('#cmd-none')) close(new Set());
    };
    draw();
    $('#cmd-pick').classList.add('on');
  });
}

/* ----- commander deaths, shown next to the board title ----- */
export function renderCmdDeaths(s, seatId, mine) {
  const cmds = Object.values(s.cards).filter(c => c.commander && c.owner === seatId);
  const html = cmds.map(c => `<span class="cd" title="Times ${esc(c.name)} has died">
      <span class="nm">${esc(c.name.split(',')[0])}</span><span class="sk">☠</span><b${mine ? ` class="num-edit" data-cd-edit="${c.id}" title="Click to type a number"` : ''}>${c.deaths || 0}</b>
      ${mine ? `<button class="step sm" data-cd="${c.id}" data-d="-1">−</button><button class="step sm" data-cd="${c.id}" data-d="1">+</button>` : ''}</span>`).join('');
  if ($('#cmd-deaths').innerHTML !== html) $('#cmd-deaths').innerHTML = html;
}
$('#cmd-deaths').addEventListener('click', e => {
  const n = e.target.closest('[data-cd-edit]');
  if (n && store.state) {
    const id = +n.dataset.cdEdit, deaths = () => store.state?.cards[id]?.deaths || 0;
    editNumber(n, { get: () => store.state?.cards[id] ? deaths() : null, min: 0, max: 99, set: v => {
      // CMD_DEATH moves at most 10 at a time (the server's check), so a big jump goes in steps.
      for (let d = v - deaths(); d; d -= Math.sign(d) * Math.min(10, Math.abs(d))) dispatch({ t: 'CMD_DEATH', id, d: Math.sign(d) * Math.min(10, Math.abs(d)) });
    } });
    return;
  }
  const b = e.target.closest('[data-cd]');
  if (b && store.state) dispatch({ t: 'CMD_DEATH', id: +b.dataset.cd, d: +b.dataset.d });
});

/* ----- opening hand: keep, or mulligan (London: draw 7, put one on the bottom per mulligan) ----- */
export function mullBottom(seat) { return Math.min(7, Math.max(0, (seat.mull || 0) - (seat.freeMull ? 1 : 0))); }
/* The end of the turn: a player with more cards than their hand limit chooses what to discard, in the same bar. */
/** How many cards this player must discard now (the turn is ending), or 0. */
export const myDiscard = s => (s.step === 'end' && survivorsTurn(s) && handsOver(s, db).find(x => x.seat === mySeat())?.n) || 0;
/** How many hand cards are being chosen: for the bottom of the library, or to discard. */
export const pickCount = s => myDiscard(s) || mullBottom(s.seats[mySeat()]);
/** The chosen cards are enough: discard them, and end the turn once nobody else has to. */
export async function discardDown() {
  const s = store.state, n = myDiscard(s), ids = [...store.mullPick || []];
  if (!n || ids.length !== n) return;
  store.mullPick = null;
  const r = await dispatch({ t: 'MOVE', ids, to: 'graveyard' });
  if (r.before && store.state.step === 'end' && !handsOver(store.state, db).length) await endTurn();
}
function renderDiscard(s, n) {
  const hand = s.seats[mySeat()].zones.hand, max = maxHand(s, db, mySeat());
  store.mullPick = new Set([...store.mullPick || []].filter(id => hand.includes(id)).slice(0, n));
  const html = `<span><b>End of turn.</b> Your hand limit is ${max}: click ${n} card${n > 1 ? 's' : ''} to discard <b>${store.mullPick.size}/${n}</b></span>
    <button class="chip gold" data-mull="discard" ${store.mullPick.size === n ? '' : 'disabled'}>Discard</button>
    <button class="chip" data-mull="nolimit" title="An emblem or a spell lets you keep them: no limit for the rest of the game (back on in the Abilities tab)">I have no hand limit</button>`;
  if ($('#mull-bar').innerHTML !== html) $('#mull-bar').innerHTML = html;
}
export function renderMull(s) {
  const seat = s.seats?.[mySeat()], drop = store.viewSeat === mySeat() ? myDiscard(s) : 0;
  if (drop) { $('#mull-bar').hidden = false; renderDiscard(s, drop); return; }
  const show = store.viewSeat === mySeat() && !!seat?.deckName && seat.kept === false;
  if (!show) store.mullPick = null;
  $('#mull-bar').hidden = !show;
  if (!show) return;
  const n = mullBottom(seat);
  const html = store.mullPick
    ? `<span>Click ${n} card${n > 1 ? 's' : ''} in your hand to put on the bottom <b>${store.mullPick.size}/${n}</b></span>
       <button class="chip gold" data-mull="confirm" ${store.mullPick.size === n ? '' : 'disabled'}>Put on the bottom and keep</button><button class="chip" data-mull="back">Back</button>`
    : `<span><b>Opening hand.</b> ${seat.mull ? `Mulligans: ${seat.mull}${seat.freeMull ? ' (the first is free)' : ''}. Keeping puts ${n} card${n === 1 ? '' : 's'} on the bottom.` : 'Keep these 7, or mulligan for a new 7.'}</span>
       <button class="chip gold" data-mull="keep">Keep</button><button class="chip" data-mull="mull">Mulligan</button>`;
  if ($('#mull-bar').innerHTML !== html) $('#mull-bar').innerHTML = html;
}
/** Shuffles this player's library. */
export function shuffleMine() {
  const me = mySeat(), lib = store.state?.seats?.[me]?.zones.library;
  if (!lib?.length) return false;
  dispatch({ t: 'SEAT_SHUFFLE', seat: me, order: shuffle(lib) }).then(r => r.before && toast('You shuffled your library.'));
  return true;
}
export function mulligan() {
  const me = mySeat(), seat = store.state.seats?.[me];
  if (!seat?.deckName) return;
  store.mullPick = null;
  dispatch({ t: 'SEAT_MULLIGAN', seat: me, order: shuffle([...seat.zones.library, ...seat.zones.hand]), n: 7 });
}
$('#mull-bar').addEventListener('click', e => {
  const b = e.target.closest('[data-mull]');
  if (!b || !store.state) return;
  const me = mySeat(), seat = store.state.seats?.[me];
  if (!seat) return;
  const a = b.dataset.mull;
  if (a === 'discard') discardDown();
  else if (a === 'nolimit') dispatch({ t: 'HAND_LIMIT', seat: me, on: true }).then(r => r.before && endTurn());
  else if (a === 'mull') mulligan();
  else if (a === 'keep') { if (mullBottom(seat)) { store.mullPick = new Set(); renderAll(store.state); } else dispatch({ t: 'SEAT_KEEP', seat: me, ids: [] }); }
  else if (a === 'back') { store.mullPick = null; renderAll(store.state); }
  else if (a === 'confirm' && store.mullPick) { const ids = [...store.mullPick]; store.mullPick = null; dispatch({ t: 'SEAT_KEEP', seat: me, ids }); }
});
