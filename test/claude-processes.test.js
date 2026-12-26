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
  assert.deepEqual(await runningSessions([dir]), new Set(['me']));
  assert.deepEqual(await runningFolders([dir]), ['/w/a']);
  assert.equal(await runningSessions([path.join(dir, 'none')]), null);
});

test('the processes of every account count, one with no folder yet runs nothing, and one that cannot be read leaves it unknown', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-proc-'));
  const account = (name) => {
    const dir = path.join(root, name, 'sessions');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify({ pid: process.pid, sessionId: name, cwd: `/w/${name}` }));
    return dir;
  };
  const [own, work] = ['own', 'work'].map(account);
  const unused = path.join(root, 'new', 'sessions');
  assert.deepEqual(await runningSessions([own, work, unused]), new Set(['own', 'work']));
  assert.deepEqual(await runningFolders([own, work, unused]), ['/w/own', '/w/work']);
  const unreadable = path.join(root, 'file');
  fs.writeFileSync(unreadable, '');
  assert.equal(await runningSessions([own, unreadable]), null);
  assert.deepEqual(await runningFolders([own, unreadable]), ['/w/own'], 'what is known still keeps its worktree');
});
