import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLaunchOptions, newSessionArgs, resumeArgs, sessionEnv } from '../src/server/launch.js';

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

test('a session is not told it runs in the terminal foreman was started from, and keeps what that one says of colors', () => {
  const env = sessionEnv({ PATH: 'x', COLORTERM: 'truecolor', TERM_PROGRAM: 'Apple_Terminal', TERM_PROGRAM_VERSION: '470.2' }, id, 7430);
  assert.deepEqual(env, { PATH: 'x', COLORTERM: 'truecolor', FOREMAN_SESSION: id, FOREMAN_PORT: '7430' });
});

test('a worktree goes in as one --worktree=name argument ahead of the prompt', () => {
  assert.deepEqual(newSessionArgs('id', 'do it', 'review-42'), ['--session-id', 'id', '--worktree=review-42', 'do it']);
  assert.deepEqual(newSessionArgs('id', '', 'review-42'), ['--session-id', 'id', '--worktree=review-42']);
});

test('model, effort and permission mode go in as one argument each ahead of the prompt, and again on resume', () => {
  const options = { model: 'opus', effort: 'low', permissionMode: 'plan' };
  const flags = ['--model=opus', '--effort=low', '--permission-mode=plan'];
  assert.deepEqual(newSessionArgs('id', 'do it', 'review-42', options), ['--session-id', 'id', '--worktree=review-42', ...flags, 'do it']);
  assert.deepEqual(newSessionArgs('id', '', undefined, { effort: 'max' }), ['--session-id', 'id', '--effort=max']);
  assert.deepEqual(resumeArgs('id', options), ['--resume', 'id', ...flags]);
});

test('launch options keep only what is set, and an empty one is the default', () => {
  assert.deepEqual(cleanLaunchOptions({}), {});
  assert.deepEqual(cleanLaunchOptions({ model: ' ', effort: '', permissionMode: null, stray: 1 }), {});
  assert.deepEqual(cleanLaunchOptions({ model: ' opus ', effort: 'xhigh', permissionMode: 'dontAsk' }), { model: 'opus', effort: 'xhigh', permissionMode: 'dontAsk' });
  for (const model of ['claude-opus-5-6', 'opus[1m]', 'us.anthropic.claude-sonnet-v1:0', 'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc123']) {
    assert.deepEqual(cleanLaunchOptions({ model }), { model });
  }
});

test('a launch option claude would misread, or that skips every permission, is refused', () => {
  const bad = (raw, message) => assert.throws(() => cleanLaunchOptions(raw, 'at.'), (err) => err.status === 400 && message.test(err.message), JSON.stringify(raw));
  for (const model of ['-p', '--dangerously-skip-permissions', 'a b', 'a"b', 'a&b', 'a%b', 'a\nb', 'x'.repeat(129), 7, ['opus']]) bad({ model }, /^at\.model/);
  for (const effort of ['ultra', 1, ['low']]) bad({ effort }, /^at\.effort/);
  for (const permissionMode of ['bypassPermissions', 'default', ['plan']]) bad({ permissionMode }, /^at\.permissionMode/);
});

test('an account travels with the options, adds no flag, and reaches claude as the folder of its configuration', () => {
  assert.deepEqual(cleanLaunchOptions({ account: ' Work ' }), { account: 'Work' });
  assert.deepEqual(cleanLaunchOptions({ account: '' }), {});
  for (const account of [7, 'x'.repeat(41)]) assert.throws(() => cleanLaunchOptions({ account }, 'at.'), (err) => err.status === 400 && /^at\.account/.test(err.message));
  assert.deepEqual(newSessionArgs('id', '', undefined, { account: 'Work', claudeDir: '/h/.claude-work' }), ['--session-id', 'id']);
  assert.equal(sessionEnv({ PATH: 'x' }, id, 7430, { claudeDir: '/h/.claude-work' }).CLAUDE_CONFIG_DIR, '/h/.claude-work');
  assert.equal('CLAUDE_CONFIG_DIR' in sessionEnv({ PATH: 'x' }, id, 7430), false, 'the default account leaves it unset');
});
