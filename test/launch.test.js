import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSessionArgs, resumeArgs, sessionEnv } from '../src/server/launch.js';

const id = '11111111-2222-4333-8444-555555555555';

test('a prompt is one argv element, whatever it contains', () => {
  const prompt = 'fix "the" bug; rm -rf / && echo $HOME\nsecond line';
  assert.deepEqual(newSessionArgs(id, prompt), ['--session-id', id, prompt]);
});

test('no prompt, or a blank one, leaves it out', () => {
  assert.deepEqual(newSessionArgs(id), ['--session-id', id]);
  assert.deepEqual(newSessionArgs(id, '  \n'), ['--session-id', id]);
});

test('a prompt that starts with a dash is refused because claude would read it as a flag', () => {
  assert.throws(() => newSessionArgs(id, '--dangerously-skip-permissions'), /start with "-"/);
});

test('resume is --resume with the session id', () => {
  assert.deepEqual(resumeArgs(id), ['--resume', id]);
});

test('the session env adds the id and port to the base env without touching it', () => {
  const base = { PATH: 'x' };
  assert.deepEqual(sessionEnv(base, id, 7430), { PATH: 'x', FOREMAN_SESSION: id, FOREMAN_PORT: '7430' });
  assert.deepEqual(base, { PATH: 'x' });
});

test('API keys never reach a session, so it uses the plan claude is logged in to', () => {
  const env = sessionEnv({ PATH: 'x', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 't' }, id, 7430);
  assert.deepEqual(env, { PATH: 'x', FOREMAN_SESSION: id, FOREMAN_PORT: '7430' });
});

test('a worktree goes in as one --worktree=name argument ahead of the prompt', () => {
  assert.deepEqual(newSessionArgs('id', 'do it', 'review-42'), ['--session-id', 'id', '--worktree=review-42', 'do it']);
  assert.deepEqual(newSessionArgs('id', '', 'review-42'), ['--session-id', 'id', '--worktree=review-42']);
});
