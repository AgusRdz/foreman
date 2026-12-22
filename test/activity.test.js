import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyActivity } from '../src/server/activity.js';

const T0 = Date.parse('2026-01-01T00:00:00Z');
const run = (events) => events.reduce((a, e, i) => applyActivity(a, e, T0 + i) ?? a, undefined);

test('the totals count my prompts, edits with their files, commits, tests, subagents and the last skill', () => {
  const a = run([
    { event: 'UserPromptSubmit', prompt: 'go' }, { event: 'UserPromptSubmit', prompt: '<system-reminder>x' },
    { event: 'PostToolUse', toolName: 'Edit', edit: '/a' }, { event: 'PostToolUse', toolName: 'Edit', edit: '/b' }, { event: 'PostToolUse', toolName: 'Write', edit: '/a' },
    { event: 'PostToolUse', toolName: 'Bash', commit: true }, { event: 'PostToolUseFailure', toolName: 'Bash', test: 'failed' }, { event: 'PostToolUse', toolName: 'Agent' },
    { event: 'PostToolUse', toolName: 'Skill', skill: 'review' }, { event: 'PreToolUse', toolName: 'Agent' }, { event: 'PostToolUse', toolName: 'Bash', test: 'nonsense' },
  ]);
  assert.deepEqual([a.prompts, a.edits, a.files.map((f) => f.path), a.commits, a.tests, a.lastTest, a.subagents, a.skill.name], [1, 3, ['/b', '/a'], 1, 1, 'failed', 1, 'review']);
});

test('an event that adds nothing changes nothing, and at most 50 files are kept', () => {
  assert.equal(applyActivity(undefined, { event: 'PostToolUse', toolName: 'Read' }, T0), null);
  assert.equal(applyActivity(undefined, { event: 'Stop' }, T0), null);
  assert.equal(run(Array.from({ length: 60 }, (_, i) => ({ event: 'PostToolUse', edit: `/f${i}` }))).files.length, 50);
});
