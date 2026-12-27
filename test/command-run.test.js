import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShell } from '../src/server/command-run.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-cmd-'));
const node = (code) => `node -e "${code}"`;

test('the command goes through the shell, in the given folder, and stdout and stderr both come back with the exit code', async () => {
  const out = await runShell({ command: node("console.log(process.cwd()); console.error('warn'); process.exit(3)"), cwd: dir, timeoutMs: 20_000, maxBytes: 10_000 });
  assert.equal(out.code, 3);
  assert.equal(out.timedOut, false);
  assert.equal(out.truncated, false);
  assert.match(out.output, new RegExp(path.basename(dir)));
  assert.match(out.output, /warn/);
});

test('shell syntax works, because the user typed the command in their own settings', async () => {
  const out = await runShell({ command: `${node("console.log('one')")} && ${node("console.log('two')")}`, cwd: dir, timeoutMs: 20_000, maxBytes: 10_000 });
  assert.equal(out.code, 0);
  assert.match(out.output, /one[\s\S]*two/);
});

test('output past the cap is dropped and flagged, without stopping the command', async () => {
  const out = await runShell({ command: node("for (let i = 0; i < 2000; i++) console.log('line ' + i); process.exit(0)"), cwd: dir, timeoutMs: 20_000, maxBytes: 500 });
  assert.equal(out.code, 0);
  assert.equal(out.truncated, true);
  assert.equal(Buffer.byteLength(out.output) <= 500, true);
  assert.match(out.output, /^line 0/);
});

test('a command that outlives the timeout is killed and reported as timed out', async () => {
  const started = Date.now();
  const out = await runShell({ command: node('setTimeout(() => {}, 60000)'), cwd: dir, timeoutMs: 400, maxBytes: 1000 });
  assert.equal(out.timedOut, true);
  assert.equal(Date.now() - started < 15_000, true);
});

test('the command gets the environment it is given, without the API keys', async () => {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: 'work', ANTHROPIC_API_KEY: 'key' };
  const out = await runShell({ command: node('console.log(process.env.CLAUDE_CONFIG_DIR, process.env.ANTHROPIC_API_KEY)'), cwd: dir, timeoutMs: 20_000, maxBytes: 1000, env });
  assert.match(out.output, /^work undefined/);
});

test('a folder that does not exist rejects with the reason', async () => {
  await assert.rejects(runShell({ command: node('1'), cwd: path.join(dir, 'missing'), timeoutMs: 5000, maxBytes: 1000 }), /ENOENT|missing/);
});
