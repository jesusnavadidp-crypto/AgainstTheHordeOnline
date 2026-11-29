// "Download all card images": collecting every card and image a game could need.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECKS, parseDeck } from '../horde/js/deck.js';
import { cardImageUrls, deckRefs, progressText, tokenParts } from '../horde/js/cardrefs.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '../horde');

test('deckRefs: ids from every section, once each, and the entries that need a name lookup', () => {
  const s = parseDeck(`## Horde Deck ##
2 ISD creature NO Rotting Fensnake be22faba-07e0-4036-b700-82769989250b c21cbb10-9157-4887-a752-29b9e94fc77a
1 ISD creature NO Rotting Fensnake be22faba-07e0-4036-b700-82769989250b c21cbb10-9157-4887-a752-29b9e94fc77a
## Too Strong ##
1 SLD creature NO Grave Titan f3abd4d1-a975-4e85-8684-aa0fce029670 8f1a018f-ce08-428b-9be2-937204dd25c2
## Available Tokens ##
12 Zombie token`);
  const { refs, unnamed } = deckRefs(s);
  assert.deepEqual(refs, ['c21cbb10-9157-4887-a752-29b9e94fc77a', '8f1a018f-ce08-428b-9be2-937204dd25c2']);
  assert.deepEqual(unnamed.map(e => e.name), ['Zombie']);
});

test('every built-in and community Horde file gives card ids to download', () => {
  for (const d of DECKS) {
    const { refs } = deckRefs(parseDeck(fs.readFileSync(path.join(WEB, d.file), 'utf8')));
    assert.ok(refs.length > 5, d.name);
  }
});

test('tokenParts: tokens the cards make, not already listed', () => {
  const db = { a: { parts: ['t1', 'b'] }, b: { parts: ['t1', 't2'] } };
  assert.deepEqual(tokenParts(db, ['a', 'b', 'missing']), ['t1', 't2']);
});

test('cardImageUrls: both faces, token art and start-page art, each once', () => {
  const db = {
    a: { img: 'A.jpg', art: 'A-art.jpg' },
    dfc: { img: 'D1.jpg', back: { img: 'D2.jpg' } },
    tok: { img: 'T.jpg', art: 'T-art.jpg', token: true },
    same: { img: 'A.jpg' },
  };
  assert.deepEqual(cardImageUrls(db, ['a', 'dfc', 'tok', 'same', 'missing'], ['a']),
    ['A.jpg', 'D1.jpg', 'D2.jpg', 'T.jpg', 'T-art.jpg', 'A-art.jpg']);
});

test('progressText', () => {
  assert.equal(progressText(312, 1204), 'Downloading 312 / 1,204 images');
});
