import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runningSessions } from '../src/server/claude-processes.js';

test('a session runs while the process in its file does, and an unreadable folder is unknown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-proc-'));
  fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify({ pid: process.pid, sessionId: 'me' }));
  fs.writeFileSync(path.join(dir, '2.json'), JSON.stringify({ pid: 2 ** 30, sessionId: 'gone' }));
  fs.writeFileSync(path.join(dir, '3.json'), '{');
  fs.writeFileSync(path.join(dir, '1.abc.key'), 'secret');
  assert.deepEqual(await runningSessions(dir), new Set(['me']));
  assert.equal(await runningSessions(path.join(dir, 'none')), null);
});
