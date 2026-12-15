// The card data of the tokens a step creates.

// The Role card, of the card's related tokens, with a face of this name.
export const roleToken = (db, item, name) => (db[item.ref]?.parts || []).find(r => db[r]?.name?.toLowerCase().split(' // ').includes(name.toLowerCase())) || null;
/** The token a step creates, among the card's related ones (`db[ref].parts`): by name, power and toughness (and colors, when
 * both say). A token the Horde's deck or the board already has is preferred, so they stack. null: not found (not loaded). */
export function pickToken(s, db, item, step) {
  if (step.do === 'role') return roleToken(db, item, step.name);
  const want = (step.name || '').toLowerCase();
  if (!want) return null;
  const same = (a, b) => [...(a || [])].sort().join() === [...(b || [])].sort().join();
  const fits = d => d && d.name?.toLowerCase() === want && (step.p == null || (+d.power === step.p && +d.toughness === step.t))
    && (step.colors == null || !d.colors || same(d.colors, step.colors));
  const pool = [...(s.deck?.tokenRefs || []), ...(s.zones?.battlefield || []).map(id => s.cards[id]?.ref)].filter(r => db[r]);
  const cands = (db[item.ref]?.parts || []).filter(r => fits(db[r]));
  if (!cands.length) return pool.find(r => fits(db[r])) || null;
  const twin = r => pool.find(d => db[d].name === db[r].name && db[d].power === db[r].power && db[d].toughness === db[r].toughness && db[d].type === db[r].type);
  return twin(cands[0]) || cands[0];
}
