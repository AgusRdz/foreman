import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSeen } from '../public/seen.js';

function setup() {
  const kept = {};
  const clock = { now: Date.parse('2026-01-01T00:00:00Z') };
  const storage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  return { clock, open: () => createSeen(storage, () => clock.now) };
}
const sessions = [{ id: 'a', activity: { prompts: 2, edits: 5 } }, { id: 'b' }];

test('leaving a session after looking at it for three seconds records what it had done, and passing by does not', () => {
  const { clock, open } = setup();
  const seen = open();
  seen.look('a', sessions);
  clock.now += 1000;
  seen.look('b', sessions);
  assert.equal(seen.of('a'), null);
  seen.look('a', sessions);
  clock.now += 3000;
  seen.look(null, sessions);
  assert.deepEqual(open().of('a'), { at: '2026-01-01T00:00:04.000Z', prompts: 2, edits: 5, commits: 0, tests: 0, subagents: 0 });
  seen.keepOnly([{ id: 'b' }]);
  assert.equal(open().of('a'), null);
});
