import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeQuestion, gridOf, nextDeskIndex, nextDeskName, nextTile, normalizeDesks, swapped, tileOrder, withoutEmptied } from '../public/desk.js';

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
  assert.deepEqual(kept.desks.map((d) => [d.id, d.name, d.ids.length]), [['a', 'Backend', 2], ['c', 'Big', 16]], 'the empty one is dropped');
  assert.equal(kept.current, 'a');
  assert.equal(normalizeDesks({ current: 'c', desks: kept.desks }).current, 'c');
  assert.equal(normalizeDesks({ desks: Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, ids: [`s${i}`] })) }).desks.length, 9);
  assert.deepEqual(normalizeDesks({ current: 'y', desks: [{ id: 'x', name: 'Desktop 1' }, { id: 'y', name: 'Desktop 2' }] }), { desks: [{ id: 'x', name: 'Desktop 1', ids: [] }], current: 'x' }, 'all empty: the first stays');
  assert.equal(normalizeDesks({ desks: [{ id: 'a', name: 'x'.repeat(50) }] }).desks[0].name.length, 40);
});

test('the first desktop, once called "Desktop", is numbered like the others unless that name is taken', () => {
  assert.deepEqual(normalizeDesks({ desks: [{ id: 'a', name: 'Desktop', ids: ['s'] }, { id: 'b', name: 'Desktop 2', ids: ['t'] }] }).desks.map((d) => d.name), ['Desktop 1', 'Desktop 2']);
  assert.deepEqual(normalizeDesks({ desks: [{ id: 'a', name: 'Desktop', ids: ['s'] }, { id: 'b', name: 'Desktop 1', ids: ['t'] }] }).desks.map((d) => d.name), ['Desktop', 'Desktop 1']);
});

test('a new desktop takes the lowest "Desktop N" not in use, from 1', () => {
  assert.equal(nextDeskName([]), 'Desktop 1');
  assert.equal(nextDeskName([{ name: 'Desktop 1' }]), 'Desktop 2');
  assert.equal(nextDeskName([{ name: 'Desktop 1' }, { name: 'Desktop 2' }, { name: 'Desktop 4' }]), 'Desktop 3');
  assert.equal(nextDeskName([{ name: 'Backend' }]), 'Desktop 1');
});

test('the next desktop is the one after the current, the first after the last, and itself when alone', () => {
  const at = (n, current) => Array.from({ length: n }, (_, i) => ({ current: i === current }));
  assert.deepEqual([at(3, 0), at(3, 1), at(3, 2), at(1, 0)].map((d) => nextDeskIndex(d)), [1, 2, 0, 0]);
  assert.deepEqual([at(3, 0), at(3, 1), at(3, 2), at(1, 0)].map((d) => nextDeskIndex(d, -1)), [2, 0, 1, 0], 'and back');
});

test('two sessions of a desktop swap places and the others stay, and one that is not there changes nothing', () => {
  const swap = (ids, a, b) => swapped({ ids }, a, b);
  assert.deepEqual(swap(['a', 'b', 'c', 'd'], 'a', 'c'), { ids: ['c', 'b', 'a', 'd'] });
  assert.deepEqual(swap(['a', 'b'], 'b', 'b'), { ids: ['a', 'b'] });
  assert.deepEqual(swap(['a', 'b'], 'a', 'gone'), { ids: ['a', 'b'] });
});

test('the large session goes first, and swapping with it exchanges the two on screen and nothing else', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(tileOrder(ids, 'c'), ['c', 'a', 'b', 'd']);
  assert.deepEqual([tileOrder(ids, undefined), tileOrder(ids, 'gone')], [ids, ids]);
  for (const large of ids) for (const a of ids) for (const b of ids) {
    const after = swapped({ ids, large }, a, b);
    assert.deepEqual(tileOrder(after.ids, after.large), swapped({ ids: tileOrder(ids, large) }, a, b).ids, `${a} and ${b}, ${large} large`);
  }
});

test('the next session of a desktop is the one after that in focus, the first after the last or with none in focus', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(['a', 'b', 'c', null, 'gone'].map((id) => nextTile(ids, id)), ['b', 'c', 'a', 'a', 'a']);
  assert.deepEqual(['a', 'b', 'c', null, 'gone'].map((id) => nextTile(ids, id, -1)), ['c', 'a', 'b', 'c', 'c'], 'and back');
  for (const step of [1, -1]) assert.deepEqual([nextTile(['a'], 'a', step), nextTile([], null, step)], ['a', null]);
});

test('the browser keeps which session is large while it is on that desktop', () => {
  const large = (value) => normalizeDesks({ desks: [{ id: 'a', name: 'One', ids: ['s', 't'], large: value }] }).desks[0].large;
  assert.deepEqual([large('t'), large('gone'), large(7), large(undefined)], ['t', undefined, undefined, undefined]);
});

test('beside a large tile the others stack in one column, then two, then three', () => {
  const shape = (n) => { const { columns, rows } = gridOf(n, true); return `${columns}x${rows}`; };
  assert.deepEqual([2, 3, 4, 5, 6, 9, 10, 16].map(shape), ['1x1', '1x2', '1x3', '2x2', '2x3', '2x4', '3x3', '3x5']);
});

test('tiles fill the desktop: one alone, two side by side, then as square a grid as fits', () => {
  const shape = (n) => { const { columns, rows } = gridOf(n); return `${columns}x${rows}`; };
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 16].map(shape), ['1x1', '1x1', '2x1', '2x2', '2x2', '3x2', '3x2', '3x3', '3x3', '4x3', '4x4']);
});

test('a desktop whose last session was dismissed closes, one created empty stays, and one desktop always does', () => {
  const desks = [{ id: 'a', name: 'One', ids: ['s1'] }, { id: 'b', name: 'Two', ids: ['s2', 's3'] }, { id: 'c', name: 'New', ids: [] }];
  assert.deepEqual(withoutEmptied(desks, new Set(['s2', 's3'])).map((d) => [d.id, d.ids]), [['b', ['s2', 's3']], ['c', []]]);
  assert.deepEqual(withoutEmptied(desks, new Set(['s1', 's3'])).map((d) => [d.id, d.ids]), [['a', ['s1']], ['b', ['s3']], ['c', []]]);
  assert.deepEqual(withoutEmptied(desks.slice(0, 2), new Set()), [{ id: 'a', name: 'One', ids: [] }]);
});

test('closing a desktop asks first when it shows sessions, says they go on, and an empty one closes at once', () => {
  assert.equal(closeQuestion('Desktop 2', 0), null);
  assert.deepEqual(closeQuestion('Reviews', 1), { title: 'Close Reviews?', text: 'Its session goes on, in the list. Only this layout is lost.' });
  assert.match(closeQuestion('Reviews', 3).text, /^Its 3 sessions go on/);
});
