import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardColumns } from '../public/model.js';

const at = (h) => `2026-01-01T${String(h).padStart(2, '0')}:00:00Z`;
const sess = (id, state, more) => ({ id, state, cwd: '/w', createdAt: at(1), ...more });
const shape = (list) => Object.fromEntries(boardColumns(list).map((c) => [c.id, c.sessions.map((s) => s.id).join('')]));

test('the board has each live session in the column of its state, and none that ended', () => {
  assert.deepEqual(shape([
    sess('a', 'waiting', { waitingSince: at(3) }), sess('b', 'working'), sess('c', 'starting', { createdAt: at(2) }), sess('d', 'idle', { done: true }), sess('e', 'idle'), sess('f', 'ended'),
  ]), { waiting: 'a', working: 'cb', done: 'd', idle: 'e' });
  assert.deepEqual(boardColumns([]).map((c) => c.sessions), [[], [], [], []], 'an empty column is still there');
});

test('the one waiting longest goes first, and elsewhere the one that did something last', () => {
  assert.deepEqual(shape([
    sess('a', 'waiting', { waitingSince: at(5) }), sess('b', 'waiting', { waitingSince: at(3) }),
    sess('c', 'idle', { lastAnsweredAt: at(3) }), sess('d', 'idle', { lastAnsweredAt: at(6) }),
  ]), { waiting: 'ba', working: '', done: '', idle: 'dc' });
});

test('a parked session is idle, after the rest, whatever it waits for', () => {
  const parked = { reason: 'later', at: at(9) };
  assert.deepEqual(shape([sess('a', 'waiting', { parked, waitingSince: at(8) }), sess('b', 'working', { parked }), sess('c', 'idle')]), { waiting: '', working: '', done: '', idle: 'cab' });
});
