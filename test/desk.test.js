import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridOf, nextDeskName, normalizeDesks } from '../public/desk.js';

test('what a browser kept is made whole: one desktop at least, named, sixteen sessions each at most, and a current one', () => {
  assert.deepEqual(normalizeDesks(null), { desks: [{ id: 'd1', name: 'Desktop 1', ids: [] }], current: 'd1' });
  assert.deepEqual(normalizeDesks({ desks: 'x' }), normalizeDesks(null));
  const many = Array.from({ length: 20 }, (_, i) => `s${i}`);
  const kept = normalizeDesks({
    current: 'gone',
    desks: [
      { id: 'a', name: '  Backend  ', ids: ['s1', 's1', 's2', 7] },
      { id: 'b', name: '', ids: 'nope' },
      { id: 'c', name: 'Big', ids: many },
      { name: 'no id' },
      null,
    ],
  });
  assert.deepEqual(kept.desks.map((d) => [d.id, d.name, d.ids.length]), [['a', 'Backend', 2], ['b', 'Desktop 1', 0], ['c', 'Big', 16]]);
  assert.equal(kept.current, 'a');
  assert.equal(normalizeDesks({ current: 'b', desks: kept.desks }).current, 'b');
  assert.equal(normalizeDesks({ desks: Array.from({ length: 12 }, (_, i) => ({ id: `d${i}` })) }).desks.length, 9);
  assert.equal(normalizeDesks({ desks: [{ id: 'a', name: 'x'.repeat(50) }] }).desks[0].name.length, 40);
});

test('the first desktop, once called "Desktop", is numbered like the others unless that name is taken', () => {
  assert.deepEqual(normalizeDesks({ desks: [{ id: 'a', name: 'Desktop' }, { id: 'b', name: 'Desktop 2' }] }).desks.map((d) => d.name), ['Desktop 1', 'Desktop 2']);
  assert.deepEqual(normalizeDesks({ desks: [{ id: 'a', name: 'Desktop' }, { id: 'b', name: 'Desktop 1' }] }).desks.map((d) => d.name), ['Desktop', 'Desktop 1']);
});

test('a new desktop takes the lowest "Desktop N" not in use, from 1', () => {
  assert.equal(nextDeskName([]), 'Desktop 1');
  assert.equal(nextDeskName([{ name: 'Desktop 1' }]), 'Desktop 2');
  assert.equal(nextDeskName([{ name: 'Desktop 1' }, { name: 'Desktop 2' }, { name: 'Desktop 4' }]), 'Desktop 3');
  assert.equal(nextDeskName([{ name: 'Backend' }]), 'Desktop 1');
});

test('tiles fill the desktop: one alone, two side by side, then as square a grid as fits', () => {
  const shape = (n) => { const { columns, rows } = gridOf(n); return `${columns}x${rows}`; };
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 16].map(shape), ['1x1', '1x1', '2x1', '2x2', '2x2', '3x2', '3x2', '3x3', '3x3', '4x3', '4x4']);
});
