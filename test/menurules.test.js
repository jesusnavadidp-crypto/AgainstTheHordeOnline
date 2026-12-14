import { test } from 'node:test';
import assert from 'node:assert/strict';
import { group, tidy } from '../horde/js/ui/menurules.js';

test('no items: nothing to spread', () => {
  assert.deepEqual(group('More', 'More', []), []);
  assert.deepEqual(group('More', 'More', ['sep', { head: 'X' }, { note: 'n' }]), []);
});

test('one real item is inlined, not hidden in a submenu', () => {
  const a = { label: 'A', fn() {} };
  assert.deepEqual(group('More', 'More', [a]), [a]);
});

test('several items become one submenu item', () => {
  const g = group('Counters', 'Counters on it', [{ label: 'A' }, { label: 'B' }], { hint: '+2' });
  assert.equal(g.length, 1);
  assert.equal(g[0].label, 'Counters');
  assert.equal(g[0].hint, '+2');
  assert.equal(g[0].sub(1).title, 'Counters on it');
  assert.equal(g[0].sub(1).items.length, 2);
});

test('the parent amount reaches fn, sub and function labels', () => {
  const seen = [];
  const g = group('G', 'G', [
    { label: 'A', fn: k => seen.push(['fn', k]), kbd: 'T' },
    { label: k => `B ${k}`, fn: k => seen.push(['fn2', k]) },
    { label: 'C', sub: k => { seen.push(['sub', k]); return { title: 'C', items: [] }; } },
  ]);
  const { items } = g[0].sub(4);
  items[0].fn(1); items[1].fn(1); items[2].sub(1);
  assert.deepEqual(seen, [['fn', 4], ['fn2', 4], ['sub', 4]]);
  assert.equal(items[1].label, 'B 4');
  assert.equal(items[0].kbd, 'T');
});

test('separators, headings and notes pass through', () => {
  const items = [{ label: 'A', fn() {} }, 'sep', { head: 'H' }, { note: 'N' }, { label: 'B', fn() {} }];
  const out = group('G', 'G', items)[0].sub(2).items;
  assert.equal(out[1], 'sep');
  assert.deepEqual(out[2], { head: 'H' });
  assert.deepEqual(out[3], { note: 'N' });
});

test('a nested submenu keeps its own max and amount', () => {
  const clone = { label: 'Clone', sub: k => ({ title: 'Clone', max: 100, amt: k, items: [{ label: 'X', fn: n => n }] }) };
  const g = group('G', 'G', [{ label: 'A', fn() {} }, clone]);
  const inner = g[0].sub(3).items[1].sub(1);
  assert.equal(inner.max, 100);
  assert.equal(inner.amt, 3);
  assert.equal(inner.items[0].fn(7), 7);        // not bound: it takes the inner amount
});

test('tidy drops leading, trailing and doubled separators', () => {
  const a = { label: 'A' }, b = { label: 'B' };
  assert.deepEqual(tidy(['sep', a, 'sep', 'sep', b, 'sep']), [a, 'sep', b]);
  assert.deepEqual(tidy(['sep', 'sep']), []);
  assert.deepEqual(tidy([]), []);
});
