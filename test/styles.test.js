// Checks on the stylesheet for looks that are easy to break without noticing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../horde/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../horde/index.html', import.meta.url), 'utf8');

test('a face-down card looks like the library\'s card back: no state filter dims or tints it', () => {
  // Every board state that sets a filter on the card's front (not the mulligan pick, in your own hand)...
  const states = [...css.matchAll(/(?:^|, )\.card\.([a-z-]+) \.face\.front\s*[,{][^}]*?filter:\s*(?!none)/gm)].map(m => m[1]);
  assert.ok(['tapped', 'sick', 'pacifist', 'blocked', 'fb'].every(k => states.includes(k)), `found ${states}`);
  // ...is undone for a face-down card, in a rule that comes after it.
  const rule = css.match(/([^{}]*\.card\.facedown\.tapped \.face\.front[^{}]*)\{([^}]*)\}/);
  assert.ok(rule, 'a rule for face-down cards');
  assert.match(rule[2], /filter:\s*none/);
  for (const k of states) {
    assert.ok(rule[1].includes(`.card.facedown.${k} .face.front`), `face-down ${k} cards are not dimmed`);
    assert.ok(css.indexOf(rule[0]) > css.indexOf(`.card.${k} .face.front`), `the face-down rule comes after .card.${k}`);
  }
});

test('Tokens open only from the side panel: no other Tokens buttons', () => {
  assert.doesNotMatch(html, /id="btn-tokens/);
  assert.doesNotMatch(html, /data-seat-act="tokens"/);
  assert.match(html, /<section class="sp-tab" data-tab="tokens">/);
});

test('the side panel handle is a gold tab, taller than before, with no constant animation', () => {
  const rule = css.match(/\n\.sp-handle \{([^}]*)\}/)[1];
  assert.match(rule, /var\(--gold/);
  assert.ok(parseInt(rule.match(/height:\s*(\d+)px/)[1]) > 76);
  assert.doesNotMatch(rule, /animation/);
  assert.match(rule, /width: var\(--sp-hw\)/);                         // thick enough to tap on touch screens
  assert.ok(parseInt(css.match(/--sp-hw: (\d+)px/)[1]) >= 28);
  assert.match(css, /\.board, \.dock \{ padding-right: calc\(var\(--sp-hw\)/); // and it never covers the board
});

test('a long pile scrolls in the viewer: its rows keep the cards\' full height instead of overlapping', () => {
  const rules = [...css.matchAll(/(?:^|\n)\s*\.viewer-grid \{([^}]*)\}/g)].map(m => m[1]).join(';');
  assert.match(rules, /grid-auto-rows:\s*max-content/);
});
