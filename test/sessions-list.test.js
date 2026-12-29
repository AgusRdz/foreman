import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listedSessions } from '../public/sessions-list.js';
import { deskSections } from '../public/model.js';

const sess = (id, state, createdAt, action) => ({ id, state, createdAt, cwd: '/w', ...(action && { action }) });

test('the listed order, which Alt+1 to 9 count in, is live in opening order then ended, narrowed by the chosen kind', () => {
  const list = [
    sess('a', 'ended', '2026-01-04T00:00:00Z'), sess('b', 'idle', '2026-01-01T00:00:00Z', 'review'),
    sess('c', 'working', '2026-01-03T00:00:00Z'), sess('d', 'waiting', '2026-01-02T00:00:00Z', 'review'),
  ];
  assert.deepEqual(listedSessions(list, 'all').all.map((s) => s.id), ['b', 'd', 'c', 'a']);
  assert.deepEqual(listedSessions(list, 'review').all.map((s) => s.id), ['b', 'd']);
  assert.deepEqual(listedSessions(list, 'plain').live.map((s) => s.id), ['c']);
});

test('with a desktop on screen its sessions go first, then the other desktops that have any, and those on none', () => {
  const list = [...'abcdef'].map((id) => sess(id, id === 'f' || id === 'c' ? 'ended' : 'idle', '2026-01-01T00:00:00Z'));
  const desk = (id, ids, current = false) => ({ id, name: id.toUpperCase(), ids, current });
  const shape = (desks) => deskSections(list, desks).map((s) => [s.label, s.sessions.map((x) => x.id).join(''), s.current]);
  assert.deepEqual(shape([desk('one', ['a', 'b']), desk('two', ['c', 'b'], true), desk('new', []), desk('three', ['gone', 'd'])]), [
    ['TWO', 'bc', true], ['ONE', 'a', false], ['THREE', 'd', false], ['Not on a desktop', 'e', false], ['Ended', 'f', false],
  ], 'one on two desktops goes under the current one, and one that ended stays with its desktop');
  assert.deepEqual(shape([desk('new', [], true)])[0], ['NEW', '', true], 'the current one is there while empty');
});
