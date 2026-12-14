// The abilities list: recipes (specs) and reading abilities from card text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESTS, ABILITIES, abilityByKey, readAbilities, untilDig, topDig } from '../horde/js/abilities.js';
import { STOPS } from '../horde/js/library.js';

const spec = (key, n, horde = false) => abilityByKey(key).dig(n, horde);
const read = (text, card) => readAbilities(text, card);

test('DESTS has the seven destinations with their labels', () => {
  assert.deepEqual(DESTS, {
    top: 'Top of library', bottom: 'Bottom of library', random: 'Bottom, random order',
    hand: 'Hand', cast: 'Play it', graveyard: 'Graveyard', exile: 'Exile',
  });
});

test('the menu order is scry, surveil, cascade, discover, investigate, then the text-only ones', () => {
  assert.deepEqual(ABILITIES.map(a => a.key), ['scry', 'surveil', 'cascade', 'discover', 'investigate', 'look', 'reveal', 'until']);
  assert.deepEqual(ABILITIES.filter(a => a.inMenu).map(a => a.key), ['scry', 'surveil', 'cascade', 'discover', 'investigate']);
  assert.equal(new Set(ABILITIES.map(a => a.key)).size, ABILITIES.length);
  assert.equal(abilityByKey('cascade').name, 'Cascade');
  assert.equal(abilityByKey('nope'), undefined);
});

test('titles and menu labels are plain English', () => {
  const t = (k, n) => [abilityByKey(k).title(n), abilityByKey(k).menuLabel(n)];
  assert.deepEqual(t('scry', 2), ['Scry 2', 'Scry 2']);
  assert.deepEqual(t('surveil', 2), ['Surveil 2', 'Surveil 2']);
  assert.deepEqual(t('discover', 4), ['Discover 4', 'Discover 4']);
  assert.deepEqual(t('cascade', 4), ['Cascade', 'Cascade from mana value 4']);
  assert.deepEqual(t('investigate', 1), ['Investigate', 'Investigate']);
  assert.deepEqual(t('investigate', 2), ['Investigate', 'Investigate 2 times']);
  assert.deepEqual(t('scry', null), ['Scry', 'Scry']);
  assert.equal(abilityByKey('look').title(5), 'Look at the top 5 cards');
  assert.equal(abilityByKey('look').title(1), 'Look at the top 1 card');
  assert.equal(abilityByKey('reveal').title(3), 'Reveal the top 3 cards');
  assert.equal(abilityByKey('until').title('creature'), 'Reveal until: creature');
});

test('title lengths fit the log', () => {
  for (const a of ABILITIES) assert.ok(a.title(a.key === 'until' ? 'instant or sorcery' : 12).length <= 60);
});

test('scry: all cards start on top, the others go to the bottom, closed', () => {
  const s = spec('scry', 2);
  assert.deepEqual(s.stop, { by: 'count', n: 2 });
  assert.equal(s.open, false);
  assert.equal(s.start, 'all');
  assert.deepEqual(s.found, { label: 'Keep on top', to: 'top', options: ['top'] });
  assert.deepEqual(s.rest, { label: 'Put on the bottom', to: 'bottom', options: ['bottom'] });
  assert.match(s.hint, /Click a card/);
});

test('surveil: the rest goes to the graveyard', () => {
  const s = spec('surveil', 3);
  assert.deepEqual(s.stop, { by: 'count', n: 3 });
  assert.equal(s.open, false);
  assert.equal(s.start, 'all');
  assert.deepEqual(s.found, { label: 'Keep on top', to: 'top', options: ['top'] });
  assert.deepEqual(s.rest, { label: 'Put in the graveyard', to: 'graveyard', options: ['graveyard'] });
});

test('cascade: stops below its mana value, opens, starts with the hit, casts it', () => {
  const s = spec('cascade', 4);
  assert.deepEqual(s.stop, { by: 'mv', max: 3 });
  assert.equal(s.open, true);
  assert.equal(s.start, 'hit');
  assert.deepEqual(s.found, { label: 'Found', to: 'cast', options: ['cast', 'exile', 'hand', 'random'] });
  assert.deepEqual(s.rest, { label: 'The rest', to: 'random', options: ['random', 'exile', 'graveyard'] });
  assert.match(s.hint, /less than 4/);
  assert.match(s.hint, /Click a card/);
});

test('discover: stops at its number, found goes to cast or hand', () => {
  const s = spec('discover', 4);
  assert.deepEqual(s.stop, { by: 'mv', max: 4 });
  assert.equal(s.open, true);
  assert.equal(s.start, 'hit');
  assert.deepEqual(s.found, { label: 'Found', to: 'cast', options: ['cast', 'hand'] });
  assert.deepEqual(s.rest, { label: 'The rest', to: 'random', options: ['random', 'exile', 'graveyard'] });
  assert.match(s.hint, /4 or less/);
});

test('investigate creates Clues', () => {
  const a = abilityByKey('investigate');
  assert.equal(a.does, 'token');
  assert.deepEqual(a.token, { name: 'Clue' });
  assert.equal(a.dig, undefined);
});

test('look: nothing starts picked, the pick goes to the hand', () => {
  const s = spec('look', 5);
  assert.deepEqual(s.stop, { by: 'count', n: 5 });
  assert.equal(s.open, false);
  assert.equal(s.start, 'none');
  assert.deepEqual(s.found, { label: 'Picked', to: 'hand', options: ['hand', 'cast', 'top', 'graveyard', 'exile'] });
  assert.deepEqual(s.rest, { label: 'The rest', to: 'bottom', options: ['bottom', 'random', 'graveyard', 'top', 'exile'] });
});

test('reveal is topDig, and until is untilDig', () => {
  assert.deepEqual(spec('reveal', 4, true), topDig(4, true).spec);
  assert.deepEqual(spec('reveal', 4, false), topDig(4, false).spec);
  assert.deepEqual(spec('until', 'land', true), untilDig('land', true).spec);
  assert.deepEqual(abilityByKey('reveal').title(4), topDig(4).title);
});

test('topDig: open, nothing picked; a Survivor picks to the hand, the Horde casts', () => {
  const me = topDig(3, false), horde = topDig(3, true);
  assert.equal(me.title, 'Reveal the top 3 cards');
  assert.equal(topDig(1, false).title, 'Reveal the top 1 card');
  assert.deepEqual(me.spec.stop, { by: 'count', n: 3 });
  assert.equal(me.spec.open, true);
  assert.equal(me.spec.start, 'none');
  assert.equal(me.spec.found.label, 'Picked');
  assert.equal(me.spec.found.to, 'hand');
  assert.equal(horde.spec.found.to, 'cast');
  assert.deepEqual(me.spec.found.options, Object.keys(DESTS));
  assert.equal(me.spec.rest.label, 'The rest');
  assert.equal(me.spec.rest.to, 'bottom');
  assert.deepEqual(me.spec.rest.options, Object.keys(DESTS).filter(k => k !== 'cast'));
  assert.match(me.spec.hint, /Click a card/);
});

test('untilDig: stops at the type, starts with the hit, plain hint', () => {
  const me = untilDig('creature', false), horde = untilDig('creature', true);
  assert.equal(me.title, 'Reveal until: creature');
  assert.deepEqual(me.spec.stop, { by: 'type', type: 'creature' });
  assert.equal(me.spec.open, true);
  assert.equal(me.spec.start, 'hit');
  assert.equal(me.spec.found.label, 'Found');
  assert.equal(me.spec.found.to, 'hand');
  assert.equal(horde.spec.found.to, 'cast');
  assert.equal(me.spec.rest.to, 'bottom');
  assert.ok(!me.spec.rest.options.includes('cast'));
  assert.match(me.spec.hint, /until a creature card/);
  assert.match(untilDig('artifact').spec.hint, /until an artifact card/);
  assert.equal(untilDig('spell').title, 'Reveal until: instant or sorcery');
});

test('every destination used exists in DESTS, defaults are among the options, and the rest never casts', () => {
  const specs = [];
  for (const a of ABILITIES) if (a.does === 'dig') for (const horde of [false, true]) for (const n of a.key === 'until' ? STOPS.map(x => x.key) : [1, 3]) specs.push(a.dig(n, horde));
  assert.ok(specs.length > 20);
  for (const sp of specs) {
    assert.ok(['hit', 'all', 'none'].includes(sp.start));
    assert.equal(typeof sp.hint, 'string');
    assert.ok(sp.hint.length > 0 && sp.hint.length < 160);
    for (const g of [sp.found, sp.rest]) {
      assert.ok(g.label);
      assert.ok(g.options.length >= 1);
      assert.ok(g.options.includes(g.to), `${g.label}: ${g.to}`);
      assert.equal(new Set(g.options).size, g.options.length);
      for (const o of g.options) assert.ok(o in DESTS, o);
    }
    assert.ok(!sp.rest.options.includes('cast'));
  }
});

test('labels and hints read as sentences', () => {
  for (const a of ABILITIES) {
    if (a.does !== 'dig') continue;
    const sp = a.dig(a.key === 'until' ? 'land' : 2, false);
    assert.match(sp.hint, /^[A-Z].*[.]$/);
    assert.match(sp.found.label, /^[A-Z][a-z ]*$/);
  }
});

/* ---------- reading card text ---------- */
test('Goblin Ringleader: reveal the top four cards', () => {
  assert.deepEqual(read('Flying, haste\nWhen this creature enters, reveal the top four cards of your library. Put all Goblin cards revealed this way into your hand and the rest on the bottom of your library in any order.'),
    [{ key: 'reveal', n: 4 }]);
});

test('Blex: look at the top five cards', () => {
  assert.deepEqual(read('Look at the top five cards of your library. You may put any number of them into your hand and the rest into your graveyard.'),
    [{ key: 'look', n: 5 }]);
});

test('look and reveal at the top card', () => {
  assert.deepEqual(read('When this enters, look at the top card of your library.'), [{ key: 'look', n: 1 }]);
  assert.deepEqual(read('When this enters, reveal the top card of your library. If it is a land card, put it into your hand.'), [{ key: 'reveal', n: 1 }]);
});

test('only your own library counts for look, reveal and until', () => {
  assert.deepEqual(read("Look at the top four cards of target opponent's library."), []);
  assert.deepEqual(read("Reveal the top card of target player's library."), []);
  assert.deepEqual(read("Target opponent reveals cards from the top of their library until they reveal a land card."), []);
  assert.deepEqual(read("Each player reveals the top card of their library."), []);
});

test('Sylvan Anthem and friends say nothing about abilities', () => {
  assert.deepEqual(read('Creatures you control get +1/+1.\n(This is reminder text.)'), []);
  assert.deepEqual(read('Spells you cast have cascade.'), []);
  assert.deepEqual(read('Whenever you cast a spell with cascade, draw a card.'), []);
  assert.deepEqual(read('Whenever you scry, draw a card.'), []);
  assert.deepEqual(read('Whenever you investigate, put a +1/+1 counter on this creature.'), []);
  assert.deepEqual(read('Whenever you scry or surveil, draw a card.'), []);
  assert.deepEqual(read('If you would scry a number of cards, scry that many cards plus 1.'), []);
  assert.deepEqual(read('Creatures you control have "{T}: Scry 1."'), []);
});

test('Bloodbraid Elf: cascade from the keyword line, n is its mana value', () => {
  const text = 'Haste\nCascade (When you cast this spell, exile cards from the top of your library until you exile a nonland card that costs less. You may cast it without paying its mana cost. Put the exiled cards on the bottom of your library in a random order.)';
  assert.deepEqual(read(text, { cmc: 4 }), [{ key: 'cascade', n: 4 }]);
});

test('cascade on a keyword line with others, once only', () => {
  assert.deepEqual(read('Trample, cascade', { cmc: 5 }), [{ key: 'cascade', n: 5 }]);
  assert.deepEqual(read('Cascade, cascade', { cmc: 7 }), [{ key: 'cascade', n: 7 }]);
  assert.deepEqual(read('Flying\nCascade\nWhenever this attacks, scry 1.', { cmc: 3 }), [{ key: 'cascade', n: 3 }, { key: 'scry', n: 1 }]);
  assert.deepEqual(read('Equipped creature has trample, cascade', { cmc: 3 }), []);
  assert.deepEqual(read('When you cast this spell, cascade.', { cmc: 3 }), []);
});

test('scry and surveil: numbers as digits or words', () => {
  assert.deepEqual(read('Scry 2.'), [{ key: 'scry', n: 2 }]);
  assert.deepEqual(read('Draw a card. Scry two.'), [{ key: 'scry', n: 2 }]);
  assert.deepEqual(read('When this enters, surveil 3.'), [{ key: 'surveil', n: 3 }]);
  assert.deepEqual(read('Surveil one.'), [{ key: 'surveil', n: 1 }]);
  assert.deepEqual(read('Scry 1 (Look at the top card of your library. You may put it on the bottom.)'), [{ key: 'scry', n: 1 }]);
});

test('X is null, and reminder or quoted text is ignored', () => {
  assert.deepEqual(read('Scry X.'), [{ key: 'scry', n: null }]);
  assert.deepEqual(read('Discover X.'), [{ key: 'discover', n: null }]);
  assert.deepEqual(read('Investigate X times.'), [{ key: 'investigate', n: null }]);
  assert.deepEqual(read('Draw a card. (You may scry 2.)'), []);
  assert.deepEqual(read('Target creature gains "When this creature dies, surveil 2."'), []);
});

test('triggers that do the ability count', () => {
  assert.deepEqual(read('Whenever you attack, scry 1.'), [{ key: 'scry', n: 1 }]);
  assert.deepEqual(read('Whenever a green creature you control enters, scry 1.'), [{ key: 'scry', n: 1 }]);
  assert.deepEqual(read('At the beginning of your upkeep, surveil 2.'), [{ key: 'surveil', n: 2 }]);
  assert.deepEqual(read('{2}, {T}: Scry 1.'), [{ key: 'scry', n: 1 }]);
  assert.deepEqual(read('When this creature enters, discover 4.'), [{ key: 'discover', n: 4 }]);
  assert.deepEqual(read('Whenever you scry, scry 1.'), [{ key: 'scry', n: 1 }]);
});

test('investigate: once, twice, a number of times', () => {
  assert.deepEqual(read('When this creature enters, investigate.'), [{ key: 'investigate', n: 1 }]);
  assert.deepEqual(read('Investigate\nFlying'), [{ key: 'investigate', n: 1 }]);
  assert.deepEqual(read('When this creature enters, investigate twice.'), [{ key: 'investigate', n: 2 }]);
  assert.deepEqual(read('When this enters, investigate three times.'), [{ key: 'investigate', n: 3 }]);
  assert.deepEqual(read('Investigate 2 times.'), [{ key: 'investigate', n: 2 }]);
  assert.deepEqual(read('Investigate once.'), [{ key: 'investigate', n: 1 }]);
  assert.deepEqual(read('Investigate for each creature you control.'), []);
  assert.deepEqual(read('Investigate that many times.'), []);
  assert.deepEqual(read('Target player investigates.'), []);
});

test('reveal until a type', () => {
  const until = t => read(`Reveal cards from the top of your library until you reveal ${t}. Put that card into your hand and the rest on the bottom of your library in a random order.`);
  assert.deepEqual(until('a land card'), [{ key: 'until', n: 'land' }]);
  assert.deepEqual(until('a nonland card'), [{ key: 'until', n: 'nonland' }]);
  assert.deepEqual(until('a creature card'), [{ key: 'until', n: 'creature' }]);
  assert.deepEqual(until('an artifact card'), [{ key: 'until', n: 'artifact' }]);
  assert.deepEqual(until('an enchantment card'), [{ key: 'until', n: 'enchantment' }]);
  assert.deepEqual(until('a planeswalker card'), [{ key: 'until', n: 'planeswalker' }]);
  assert.deepEqual(until('an instant card'), [{ key: 'until', n: 'instant' }]);
  assert.deepEqual(until('a sorcery card'), [{ key: 'until', n: 'sorcery' }]);
  assert.deepEqual(until('an instant or sorcery card'), [{ key: 'until', n: 'spell' }]);
  assert.deepEqual(until('a permanent card'), [{ key: 'until', n: 'permanent' }]);
  assert.deepEqual(read('When this enters, reveal cards from the top of your library until you reveal a land card, then put it onto the battlefield.'), [{ key: 'until', n: 'land' }]);
});

test('reveal until with any further qualifier is skipped', () => {
  const until = t => read(`Reveal cards from the top of your library until you reveal ${t}. Put it into your hand.`);
  for (const t of ['a Goblin card', 'a nonland permanent card', 'a creature card with mana value 3 or less', 'two land cards', 'a land card with a different name',
    'a legendary creature card', 'a creature card or a land card', 'an X card']) assert.deepEqual(until(t), [], t);
});

test('abilities come once each, in text order', () => {
  assert.deepEqual(read('Surveil 1, then scry 2.\nWhen this dies, investigate.\nScry 3.'), [{ key: 'surveil', n: 1 }, { key: 'scry', n: 2 }, { key: 'investigate', n: 1 }]);
  assert.deepEqual(read('Whenever you attack, scry 1.\nCascade', { cmc: 2 }), [{ key: 'scry', n: 1 }, { key: 'cascade', n: 2 }]);
});

test('empty or missing text reads nothing', () => {
  assert.deepEqual(read(''), []);
  assert.deepEqual(read(undefined), []);
  assert.deepEqual(read('Flying, vigilance'), []);
});

test('curly apostrophes and capitals are fine; results are cached per text and mana value', () => {
  assert.deepEqual(read('Look at the top five cards of your library.'), [{ key: 'look', n: 5 }]);
  assert.deepEqual(read('Cascade', { cmc: 3 }), [{ key: 'cascade', n: 3 }]);
  assert.deepEqual(read('Cascade', { cmc: 6 }), [{ key: 'cascade', n: 6 }]);
  assert.equal(read('Cascade', { cmc: 3 }), read('Cascade', { cmc: 3 }));
});

test('a standing "look at the top card any time" offers nothing to do', () => {
  assert.deepEqual(readAbilities('You may look at the top card of your library any time.'), []);
});
