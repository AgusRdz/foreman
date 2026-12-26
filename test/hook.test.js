import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hookPayload } from '../hook/foreman-hook.js';

const script = fileURLToPath(new URL('../hook/foreman-hook.js', import.meta.url));
const SESSION = '11111111-2222-4333-8444-555555555555';

function runHook(stdin, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], { env: { PATH: process.env.PATH, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.on('error', () => {});
    child.stdin.end(stdin);
  });
}

function receiver() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { requests.push({ url: req.url, method: req.method, headers: req.headers, body }); res.end('ok'); });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, port: server.address().port })));
}

test('without FOREMAN_SESSION there is no payload', () => {
  assert.equal(hookPayload({ hook_event_name: 'Stop' }, {}), null);
});

test('the payload keeps the session, event and only the minimal fields', () => {
  const raw = {
    hook_event_name: 'Notification', session_id: 'other', notification_type: 'permission_prompt', message: 'Claude needs permission',
    tool_name: 'Bash', tool_input: { command: 'secret' }, cwd: '/w', prompt: 'private text',
  };
  assert.deepEqual(hookPayload(raw, { FOREMAN_SESSION: SESSION }), {
    session: SESSION, event: 'Notification', notificationType: 'permission_prompt', toolName: 'Bash', message: 'Claude needs permission', conversation: 'other',
  });
  assert.equal(hookPayload({ ...raw, message: 'x'.repeat(500) }, { FOREMAN_SESSION: SESSION }).message.length, 200);
  assert.equal('message' in hookPayload({ ...raw, hook_event_name: 'Stop' }, { FOREMAN_SESSION: SESSION }), false);
});

test('UserPromptSubmit carries the prompt cut to 300 characters, and nothing when it is not text', () => {
  const env = { FOREMAN_SESSION: SESSION };
  assert.deepEqual(hookPayload({ hook_event_name: 'UserPromptSubmit', prompt: 'fix the build' }, env), { session: SESSION, event: 'UserPromptSubmit', prompt: 'fix the build' });
  assert.equal(hookPayload({ hook_event_name: 'UserPromptSubmit', prompt: 'x'.repeat(500) }, env).prompt, 'x'.repeat(300));
  assert.deepEqual(hookPayload({ hook_event_name: 'UserPromptSubmit', prompt: { text: 'no' } }, env), { session: SESSION, event: 'UserPromptSubmit' });
  assert.deepEqual(hookPayload({ hook_event_name: 'Stop', prompt: 'ignored on other events' }, env), { session: SESSION, event: 'Stop' });
});

test('a plain Stop carries only the session and event', () => {
  assert.deepEqual(hookPayload({ hook_event_name: 'Stop' }, { FOREMAN_SESSION: SESSION }), { session: SESSION, event: 'Stop' });
});

test('SessionStart also carries where the session really runs and its transcript, when both are absolute paths', () => {
  const cwd = path.resolve('worktrees', 'review-1');
  const transcriptPath = path.resolve('projects', 'abc.jsonl');
  const raw = { hook_event_name: 'SessionStart', cwd, transcript_path: transcriptPath, source: 'startup', model: 'm' };
  assert.deepEqual(hookPayload(raw, { FOREMAN_SESSION: SESSION }), { session: SESSION, event: 'SessionStart', cwd, transcriptPath, source: 'startup' });
  assert.deepEqual(hookPayload({ hook_event_name: 'SessionStart', cwd: 'relative/dir', transcript_path: 42 }, { FOREMAN_SESSION: SESSION }), { session: SESSION, event: 'SessionStart' });
});

test('claude\'s own id of the conversation goes along, with why it started or ended when that is a word', () => {
  const env = { FOREMAN_SESSION: SESSION };
  assert.deepEqual(hookPayload({ hook_event_name: 'SessionEnd', session_id: 'c1', reason: 'clear' }, env), { session: SESSION, event: 'SessionEnd', conversation: 'c1', reason: 'clear' });
  assert.deepEqual(hookPayload({ hook_event_name: 'SessionStart', session_id: 'c2', source: 'Not a word' }, env), { session: SESSION, event: 'SessionStart', conversation: 'c2' });
  assert.deepEqual(hookPayload({ hook_event_name: 'Stop', session_id: 7, reason: 'clear' }, env), { session: SESSION, event: 'Stop' });
});

test('with no FOREMAN_SESSION the process exits 0, silent, and sends nothing', async () => {
  const { server, requests, port } = await receiver();
  const r = await runHook(JSON.stringify({ hook_event_name: 'Stop' }), { FOREMAN_PORT: String(port) });
  server.close();
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
  assert.equal(requests.length, 0);
});

test('with a session it posts JSON to /api/hook on the foreman port and prints nothing', async () => {
  const { server, requests, port } = await receiver();
  const r = await runHook(JSON.stringify({ hook_event_name: 'Stop', session_id: 'x' }), { FOREMAN_SESSION: SESSION, FOREMAN_PORT: String(port) });
  server.close();
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/api/hook');
  assert.equal(requests[0].headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(requests[0].body), { session: SESSION, event: 'Stop', conversation: 'x' });
});

test('a stopped server, bad input or a missing port still exit 0 and print nothing', async () => {
  const { server, port } = await receiver();
  await new Promise((r) => server.close(r));
  for (const [stdin, env] of [
    [JSON.stringify({ hook_event_name: 'Stop' }), { FOREMAN_SESSION: SESSION, FOREMAN_PORT: String(port) }],
    ['not json', { FOREMAN_SESSION: SESSION, FOREMAN_PORT: String(port) }],
    ['', { FOREMAN_SESSION: SESSION }],
  ]) {
    const r = await runHook(stdin, env);
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
  }
});

const tool = (event, toolName, input, env = { FOREMAN_SESSION: SESSION }) => {
  const { session, event: _event, toolName: _tool, conversation: _conversation, ...facts } = hookPayload({ hook_event_name: event, tool_name: toolName, tool_input: input, session_id: SESSION, cwd: path.resolve('/w') }, env);
  return facts;
};
const bash = (command, event = 'PostToolUse', more = {}) => tool(event, 'Bash', { command, ...more });

test('of a finished tool only a file path, a skill name, or that it was a commit or a test leaves the hook', () => {
  assert.deepEqual(tool('PostToolUse', 'Edit', { file_path: '/w/a.js', old_string: 'secret', new_string: 'x' }), { edit: '/w/a.js' });
  assert.deepEqual(tool('PostToolUse', 'NotebookEdit', { notebook_path: '/w/n.ipynb' }), { edit: '/w/n.ipynb' });
  assert.deepEqual(tool('PostToolUse', 'Skill', { skill: 'review', args: 'secret' }), { skill: 'review' });
  assert.deepEqual(tool('PostToolUseFailure', 'Edit', { file_path: '/w/a.js' }), {});
  assert.deepEqual(tool('PreToolUse', 'Edit', { file_path: '/w/a.js' }), {});
  assert.deepEqual(tool('PostToolUse', 'Read', { path: '/w/secret' }), {});
  assert.deepEqual(bash('curl -H "token: secret" x'), {});
});

test('commits and test runs are told from the command, and a result only when it is the runner\'s own', () => {
  assert.deepEqual(bash('git add . && git -c user.name=a commit -m "npm test"'), { commit: true });
  assert.deepEqual(bash('git commit -m x', 'PostToolUseFailure'), {});
  assert.deepEqual(bash('cd app && CI=1 npm test'), { test: 'passed' });
  assert.deepEqual(bash('node --test', 'PostToolUseFailure'), { test: 'failed' });
  for (const command of ['npm test | tail', 'npm test; echo done']) assert.deepEqual(bash(command), { test: 'unknown' }, command);
  assert.deepEqual(bash('npm test', 'PostToolUse', { run_in_background: true }), { test: 'unknown' });
  assert.deepEqual(bash('echo npm test'), {});
});

test('Stop carries how many subagents and shells still run, and nothing about them', () => {
  const background_tasks = [{ type: 'shell', command: 'secret' }, { type: 'subagent' }, { type: 'monitor' }];
  assert.deepEqual(hookPayload({ hook_event_name: 'Stop', background_tasks }, { FOREMAN_SESSION: SESSION }), { session: SESSION, event: 'Stop', background: 2 });
});

test('a session foreman did not start is marked as such, with its own id and folder', () => {
  const raw = { hook_event_name: 'Stop', session_id: 'abc', cwd: path.resolve('/w') };
  assert.deepEqual(hookPayload(raw, {}), { session: 'abc', event: 'Stop', external: true, cwd: path.resolve('/w') });
  assert.equal(hookPayload({ ...raw, cwd: 'relative' }, {}), null);
});

test('StopFailure carries the kind of error and never its text, and Interrupt only that it happened', () => {
  const env = { FOREMAN_SESSION: SESSION };
  const raw = { hook_event_name: 'StopFailure', error: 'rate_limit', error_details: 'secret', last_assistant_message: 'secret' };
  assert.deepEqual(hookPayload(raw, env), { session: SESSION, event: 'StopFailure', error: 'rate_limit' });
  for (const error of ['API Error: secret', 7]) assert.deepEqual(hookPayload({ ...raw, error }, env), { session: SESSION, event: 'StopFailure' });
  assert.deepEqual(hookPayload({ hook_event_name: 'Interrupt', source: 'user', reason: 'stop', via: 'terminal' }, env), { session: SESSION, event: 'Interrupt' });
});
