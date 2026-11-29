// Checks on the stylesheet for looks that are easy to break without noticing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../horde/styles.css', import.meta.url), 'utf8');

test('a face-down card looks like the library\'s card back: no tapped or summoning-sick dimming', () => {
  const rule = css.match(/([^{}]*\.card\.facedown\.tapped \.face\.front[^{}]*)\{([^}]*)\}/);
  assert.ok(rule, 'a rule for tapped face-down cards');
  assert.match(rule[1], /\.card\.facedown\.sick \.face\.front/);
  assert.match(rule[2], /filter:\s*none/);
  // It must come after the dimming rules it undoes.
  assert.ok(css.indexOf(rule[0]) > css.indexOf('.card.tapped .face.front {') && css.indexOf(rule[0]) > css.indexOf('.card.sick .face.front {'));
});
