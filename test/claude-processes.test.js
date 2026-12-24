import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runningFolders, runningSessions } from '../src/server/claude-processes.js';

test('a session runs while the process in its file does, and an unreadable folder is unknown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-proc-'));
  fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify({ pid: process.pid, sessionId: 'me', cwd: '/w/a' }));
  fs.writeFileSync(path.join(dir, '2.json'), JSON.stringify({ pid: 2 ** 30, sessionId: 'gone', cwd: '/w/b' }));
  fs.writeFileSync(path.join(dir, '3.json'), '{');
  fs.writeFileSync(path.join(dir, '1.abc.key'), 'secret');
  assert.deepEqual(await runningSessions(dir), new Set(['me']));
  assert.deepEqual(await runningFolders(dir), ['/w/a']);
  assert.equal(await runningSessions(path.join(dir, 'none')), null);
});
