import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDeskName, normalizeDesks } from '../public/desk.js';

test('what a browser kept is made whole: one desktop at least, named, four sessions each at most, and a current one', () => {
  assert.deepEqual(normalizeDesks(null), { desks: [{ id: 'd1', name: 'Desktop', ids: [] }], current: 'd1' });
  assert.deepEqual(normalizeDesks({ desks: 'x' }), normalizeDesks(null));
  const kept = normalizeDesks({
    current: 'gone',
    desks: [
      { id: 'a', name: '  Backend  ', ids: ['s1', 's1', 's2', 7, 's3', 's4', 's5'] },
      { id: 'b', name: '', ids: 'nope' },
      { name: 'no id' },
      null,
    ],
  });
  assert.deepEqual(kept, { desks: [{ id: 'a', name: 'Backend', ids: ['s1', 's2', 's3', 's4'] }, { id: 'b', name: 'Desktop', ids: [] }], current: 'a' });
  assert.equal(normalizeDesks({ current: 'b', desks: kept.desks }).current, 'b');
  assert.equal(normalizeDesks({ desks: Array.from({ length: 12 }, (_, i) => ({ id: `d${i}` })) }).desks.length, 9);
  assert.equal(normalizeDesks({ desks: [{ id: 'a', name: 'x'.repeat(50) }] }).desks[0].name.length, 40);
});

test('a new desktop takes the lowest "Desktop N" not in use', () => {
  assert.equal(nextDeskName([{ name: 'Desktop' }]), 'Desktop 2');
  assert.equal(nextDeskName([{ name: 'Desktop' }, { name: 'Desktop 2' }, { name: 'Desktop 4' }]), 'Desktop 3');
  assert.equal(nextDeskName([{ name: 'Backend' }]), 'Desktop 2');
});
