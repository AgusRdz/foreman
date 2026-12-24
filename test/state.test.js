import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyHookEvent, applyExit } from '../src/server/state.js';

const T0 = Date.parse('2026-01-01T00:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const s = (state, extra) => ({ id: 'a', state, ...extra });
const apply = (session, event, extra, now = T0) => applyHookEvent(session, { event, ...extra }, now);

test('SessionStart takes a starting session to idle and leaves other states alone', () => {
  assert.equal(apply(s('starting'), 'SessionStart').state, 'idle');
  assert.equal(apply(s('working'), 'SessionStart'), null);
});

test('SessionStart records where the session runs and its transcript, and reports nothing when they are already known', () => {
  const where = { cwd: '/repo/.claude/worktrees/r', transcriptPath: '/home/u/projects/r/abc.jsonl' };
  assert.deepEqual(apply(s('starting'), 'SessionStart', where), { state: 'idle', actualCwd: where.cwd, transcript: where.transcriptPath });
  assert.deepEqual(apply(s('working'), 'SessionStart', where), { actualCwd: where.cwd, transcript: where.transcriptPath });
  const known = { ...s('working'), actualCwd: where.cwd, transcript: where.transcriptPath };
  assert.equal(apply(known, 'SessionStart', where), null);
});

test('SessionStart ignores a location that is not an absolute path or a transcript that is not a .jsonl file', () => {
  assert.deepEqual(apply(s('starting'), 'SessionStart', { cwd: 'rel', transcriptPath: '/home/u/notes.txt' }), { state: 'idle' });
  assert.deepEqual(apply(s('starting'), 'SessionStart', { cwd: 7, transcriptPath: null }), { state: 'idle' });
});

test('UserPromptSubmit and PreToolUse mean working', () => {
  assert.equal(apply(s('idle'), 'UserPromptSubmit').state, 'working');
  assert.equal(apply(s('idle'), 'PreToolUse').state, 'working');
  assert.equal(apply(s('starting'), 'UserPromptSubmit').state, 'working');
});

test('UserPromptSubmit records the prompt as the last one, also while already working, and not when it is unchanged or not text', () => {
  assert.deepEqual(apply(s('idle'), 'UserPromptSubmit', { prompt: 'fix it' }), { state: 'working', waitingSince: null, lastPrompt: 'fix it' });
  assert.deepEqual(apply(s('working', { lastPrompt: 'old' }), 'UserPromptSubmit', { prompt: 'new' }), { lastPrompt: 'new' });
  assert.equal(apply(s('working', { lastPrompt: 'same' }), 'UserPromptSubmit', { prompt: 'same' }), null);
  assert.deepEqual(apply(s('idle'), 'UserPromptSubmit', { prompt: 42 }), { state: 'working', waitingSince: null });
});

test('an event that does not change the state produces no patch', () => {
  assert.equal(apply(s('working'), 'PreToolUse'), null);
  assert.equal(apply(s('idle'), 'Stop', {}, T0).state, 'idle');
});

test('a permission prompt means waiting and records since when', () => {
  const p = apply(s('working'), 'Notification', { notificationType: 'permission_prompt' });
  assert.deepEqual(p, { state: 'waiting', waitingSince: iso(T0), asks: null });
});

test('a wait keeps what the session asks as one line of at most 200 characters', () => {
  const asks = (message) => apply(s('working'), 'Notification', { notificationType: 'permission_prompt', message }).asks;
  assert.equal(asks('Claude needs\n\u001b permission'), 'Claude needs permission');
  assert.equal(asks('x'.repeat(500)).length, 200);
  assert.equal(asks(42), null);
});

test('idle_prompt and auth notices do not change the state', () => {
  assert.equal(apply(s('idle'), 'Notification', { notificationType: 'idle_prompt' }), null);
  assert.equal(apply(s('working'), 'Notification', { notificationType: 'auth_success' }), null);
});

test('a tool finishing after the wait has settled means working again', () => {
  const waiting = s('waiting', { waitingSince: iso(T0) });
  const p = apply(waiting, 'PostToolUse', {}, T0 + 5000);
  assert.equal(p.state, 'working');
  assert.equal(p.waitingSince, null);
  assert.equal(apply(waiting, 'PostToolUseFailure', {}, T0 + 5000).state, 'working');
});

test('a sibling tool finishing right after the prompt appeared does not end the wait', () => {
  assert.equal(apply(s('waiting', { waitingSince: iso(T0) }), 'PostToolUse', {}, T0 + 500), null);
});

test('PreToolUse while waiting keeps waiting, a new prompt ends it', () => {
  const waiting = s('waiting', { waitingSince: iso(T0) });
  assert.equal(apply(waiting, 'PreToolUse', {}, T0 + 9000), null);
  assert.equal(apply(waiting, 'UserPromptSubmit', {}, T0 + 9000).state, 'working');
});

test('Stop means idle and records lastAnsweredAt', () => {
  assert.deepEqual(apply(s('working'), 'Stop'), { state: 'idle', waitingSince: null, background: 0, lastAnsweredAt: iso(T0) });
});

test('SessionEnd means ended and later events cannot revive the session', () => {
  assert.equal(apply(s('working'), 'SessionEnd').state, 'ended');
  assert.equal(apply(s('ended'), 'PostToolUse', {}, T0 + 9000), null);
  assert.equal(apply(s('ended'), 'Stop'), null);
});

test('unknown events change nothing', () => {
  assert.equal(apply(s('working'), 'PreCompact'), null);
});

test('a pty exit ends a live session with its exit code, adds the code to one SessionEnd already ended, and keeps a known one', () => {
  assert.deepEqual(applyExit(s('working'), 3, T0), { state: 'ended', waitingSince: null, endedAt: iso(T0), exitCode: 3 });
  assert.deepEqual(applyExit(s('ended'), 0, T0), { exitCode: 0 });
  assert.equal(applyExit(s('ended', { exitCode: 1 }), 0, T0), null);
  assert.equal(applyExit(s('ended'), null, T0), null);
});

test('a Stop that leaves background work running keeps working, with how many', () => {
  assert.deepEqual(apply(s('working'), 'Stop', { background: 2 }), { state: 'working', waitingSince: null, background: 2 });
});

test('a message Claude Code submits by itself is not my last prompt', () => {
  assert.deepEqual(apply(s('idle'), 'UserPromptSubmit', { prompt: '<task-notification>done</task-notification>' }), { state: 'working', waitingSince: null });
});

test('an interrupted turn is idle and says so, also from a permission prompt, and is not an answer', () => {
  const stopped = { state: 'idle', waitingSince: null, background: 0, stopped: { why: 'interrupted', at: iso(T0) } };
  assert.deepEqual(apply(s('working'), 'Interrupt'), stopped);
  assert.deepEqual(apply(s('waiting', { waitingSince: iso(T0) }), 'Interrupt'), stopped);
  assert.equal(apply(s('ended'), 'Interrupt'), null);
});

test('a turn an API error ended is idle with the kind of error, and one not known is unknown', () => {
  assert.deepEqual(apply(s('working'), 'StopFailure', { error: 'rate_limit' }).stopped, { why: 'rate_limit', at: iso(T0) });
  assert.equal(apply(s('working'), 'StopFailure', { error: 'rate_limit' }).state, 'idle');
  for (const error of ['made_up', 'interrupted', undefined, {}]) assert.equal(apply(s('working'), 'StopFailure', { error }).stopped.why, 'unknown');
});

test('why a turn stopped short is forgotten once the session works again, and not before', () => {
  const stopped = s('idle', { stopped: { why: 'interrupted', at: iso(T0) } });
  assert.deepEqual(apply(stopped, 'UserPromptSubmit', { prompt: 'go on' }), { state: 'working', waitingSince: null, lastPrompt: 'go on', stopped: null });
  assert.equal(apply(stopped, 'PreToolUse').stopped, null);
  assert.equal(apply(stopped, 'Notification', { notificationType: 'idle_prompt' }), null);
  assert.deepEqual(apply(stopped, 'SessionStart', { cwd: '/w' }), { actualCwd: '/w' });
});
