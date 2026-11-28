// Every card a game could show, for "Download all card images" (game-night prep). Pure: no DOM.

const SECTIONS = ['main', 'strong', 'tokens', 'weak', 'powerful'];

/** Scryfall ids in a parsed Horde list (parseDeck), and the entries that still need a lookup by name. */
export function deckRefs(sections) {
  const refs = new Set(), unnamed = [];
  for (const k of SECTIONS) for (const e of sections?.[k] || []) {
    if (e.ref) refs.add(e.ref); else unnamed.push(e);
  }
  return { refs: [...refs], unnamed };
}

/** Tokens these cards make (Scryfall's related cards) that aren't in the list yet. */
export function tokenParts(db, ids) {
  const have = new Set(ids), out = new Set();
  for (const id of ids) for (const p of db[id]?.parts || []) if (!have.has(p)) out.add(p);
  return [...out];
}

/**
 * The image addresses the table loads for these cards: each face's picture, plus the art crop
 * for tokens (the Tokens drawer) and for `artIds` (the Horde pictures on the start page).
 */
export function cardImageUrls(db, ids, artIds = []) {
  const out = new Set();
  for (const id of ids) {
    const d = db[id];
    if (!d) continue;
    if (d.img) out.add(d.img);
    if (d.back?.img) out.add(d.back.img);
    if (d.token && d.art) out.add(d.art);
  }
  for (const id of artIds) if (db[id]?.art) out.add(db[id].art);
  return [...out];
}

export const fmtNum = n => Number(n).toLocaleString('en-US');

/** "Downloading 312 / 1,204 images" */
export const progressText = (done, total) => `Downloading ${fmtNum(done)} / ${fmtNum(total)} images`;
