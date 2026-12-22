import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listedSessions } from '../public/sessions-list.js';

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
