// The card data of the tokens a step creates.
import { ownKeywords } from '../cardtext.js';
import { isKw } from './words.js';

// The Role card, of the card's related tokens, with a face of this name.
export const roleToken = (db, item, name) => (db[item.ref]?.parts || []).find(r => db[r]?.name?.toLowerCase().split(' // ').includes(name.toLowerCase())) || null;
/** The token a step creates, among the card's related ones (`db[ref].parts`): by name, power and toughness (and colors, when
 * both say). A token the Horde's deck or the board already has is preferred, so they stack. null: not found (not loaded). */
export function pickToken(s, db, item, step) {
  const kws = d => [...ownKeywords(d.text)].filter(isKw).sort().join(), asked = (step.kw || []).join();
  const has = d => (step.kw || []).every(k => ownKeywords(d.text).has(k));
  if (step.do === 'role') return roleToken(db, item, step.name);
  const want = (step.name || '').toLowerCase();
  if (!want) return null;
  const same = (a, b) => [...(a || [])].sort().join() === [...(b || [])].sort().join();
  // Among the card's own, an old printing may have fewer types: Wurmcoil Engine's "Phyrexian Wurm" was just Wurm.
  const types = d => (d.type?.split('—')[1] || '').toLowerCase().trim().split(/\s+/).sort().join();
  const called = d => d.name?.toLowerCase() === want || (/\bToken\b/.test(d.type || '') && types(d)) === want.split(' ').sort().join();
  const fits = (d, own) => d && (called(d) || (own && want.endsWith(' ' + d.name?.toLowerCase()))) && (step.p == null || (+d.power === step.p && +d.toughness === step.t))
    && (step.colors == null || !d.colors || same(d.colors, step.colors));
  const pool = [...(s.deck?.tokenRefs || []), ...(s.zones?.battlefield || []).map(id => s.cards[id]?.ref)].filter(r => db[r]);
  // With the keywords it says first: exactly those, then those and more, then any.
  const cands = (db[item.ref]?.parts || []).filter(r => fits(db[r], true)).map(r => [r, (kws(db[r]) === asked ? 0 : has(db[r]) ? 1 : 2) + (db[r].name.toLowerCase() === want ? 0 : .5)]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  if (!cands.length) return pool.find(r => fits(db[r]) && has(db[r])) || null;
  const twin = r => pool.find(d => db[d].name === db[r].name && db[d].power === db[r].power && db[d].toughness === db[r].toughness && db[d].type === db[r].type && kws(db[d]) === kws(db[r]));
  return twin(cands[0]) || cands[0];
}
