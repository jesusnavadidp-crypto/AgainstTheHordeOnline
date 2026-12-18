// Library and card menu items for abilities (scry, cascade, "reveal until…"), built from ABILITIES (abilities.js).
import { db, ensure, searchTokens } from '../scryfall.js';
import { pickToken } from '../effects.js';
import { ownKeywords } from '../cardtext.js';
import { face } from '../rules.js';
import { STOPS, libraryOf } from '../library.js';
import { ABILITIES, abilityByKey, readAbilities, topDig, untilDig } from '../abilities.js';
import { myDisplayName, mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { group } from './menurules.js';
import { openDig } from './dig.js';

const cards = k => (k > 1 ? `The top ${k} cards` : 'The top card');

/** "Reveal until ›" and "Abilities ›" for a library menu. */
export function libraryItems(seat) {
  const left = () => libraryOf(store.state, seat).length;
  return [
    { label: 'Reveal until', sub: k => ({ title: 'Reveal from the top', max: Math.max(1, left()), amt: k, all: false, amtLabel: 'Cards', items: [
      { label: cards, fn: n => { const d = topDig(n, !seat); openDig(seat, d.title, d.spec); } },
      { head: 'Until the first' },
      ...STOPS.map(st => ({ label: st.label, fn: () => { const d = untilDig(st.key, !seat); openDig(seat, d.title, d.spec); } })),
    ] }) },
    { label: 'Abilities', hint: 'scry, cascade…', sub: k => ({ title: 'Abilities', max: 20, amt: Math.min(k, 20), all: false, amtLabel: 'Number',
      items: ABILITIES.filter(a => a.inMenu).map(a => ({ label: a.menuLabel, fn: n => runAbility(a.key, n, seat) })) }) },
  ];
}

/** What a face-up card's own text offers, for its controller's library. */
export function cardAbilityItems(c, zone) {
  if (zone !== 'battlefield' && zone !== 'stack') return [];
  const seat = c.owner || undefined;
  if (store.online && seat && seat !== mySeat()) return [];
  const f = face(db, c);
  if (!f.text) return [];
  const items = readAbilities(f.text, db[c.ref] || {}).map(({ key, n }) => {
    const a = abilityByKey(key);
    if (!a) return null;
    // A direct item ignores the menu's "Apply to" amount: its fn gets that as an argument.
    if (n != null) return { label: a.title(n), fn: () => runAbility(key, n, seat) };
    return { label: a.name, sub: k => ({ title: a.name, max: 20, amt: Math.min(k, 20), all: false, amtLabel: 'Number',
      items: [{ label: a.menuLabel, fn: x => runAbility(key, x, seat) }] }) };
  }).filter(Boolean);
  return group('Use its ability', 'Use its ability', items);
}

/** The token card named `name` (and, when given, with power p, toughness t and, if there is one, keywords `kw`): from the loaded cards, else a Scryfall search; null if none. */
export async function findToken(name, p, t, kw = []) {
  const pt = x => (p == null || String(x.power) === String(p)) && (t == null || String(x.toughness) === String(t));
  const has = x => kw.every(k => ownKeywords(x.text).has(k)), is = x => (x.name === name && /Token/.test(x.type || '') || x.name === name + ' Token') && pt(x);
  const here = Object.values(db).filter(is), d = here.find(has);
  if (d) return d;
  const found = (await searchTokens(`!"${name}"`).catch(() => [])).filter(x => x.name === name && pt(x));
  return found.find(has) || here[0] || found[0] || null;
}

/** The token card step `st` of card `ref` makes, its data loaded: from the card's related tokens, else a search. null: not found. */
export async function tokenRef(ref, item, st) {
  await ensure(db[ref]?.parts || []).catch(() => {});
  return pickToken(store.state, db, item, st) || (await findToken(st.name, st.p, st.t, st.kw).catch(() => null))?.id || null;
}

/** Does ability `key`. Resolves when its dialog is closed, to whether it was done. `at` of `of`: which one in a row, for its title. `wrap`: see openDig. */
export async function runAbility(key, n, seat, at = 1, of = 1, wrap) {
  const a = abilityByKey(key);
  if (!a) return;
  if (a.does === 'dig') return openDig(seat, a.title(n) + (of > 1 ? ` (${at} of ${of})` : ''), a.dig(n, !seat), wrap);
  if (a.does !== 'token') return;
  const name = a.token.name;
  const d = await findToken(name);
  if (!d) { toast(`Couldn't load the ${name} token: check the connection.`); return; }
  const go = () => dispatch({ t: 'CREATE', ref: d.id, name: d.name.replace(/ Token$/, ''), creature: /Creature/.test(d.type), n, owner: seat || undefined });
  if (seat && !store.state.seats?.[seat]) await dispatch({ t: 'SEAT', seat, name: myDisplayName() }, false);
  await go();
}
