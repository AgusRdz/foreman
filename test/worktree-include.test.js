import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWorktreeInclude } from '../src/server/worktree-include.js';

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };

function setup() {
  const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-wi-')));
  execFileSync('git', ['init', '-q'], { cwd: repo, env });
  fs.writeFileSync(path.join(repo, '.gitignore'), '.env\n.env.local\n');
  for (const f of ['.env', '.env.local', '.env.example']) fs.writeFileSync(path.join(repo, f), 'X=1\n');
  const include = createWorktreeInclude({ getRepos: async () => [{ path: repo }], getSessions: () => [] });
  return { repo, include };
}

test('the .env files git ignores are offered, and the tracked example is not', async () => {
  const { repo, include } = setup();
  assert.deepEqual(await include.check(repo), { exists: false, missing: ['.env', '.env.local'] });
});

test('adding writes them to .worktreeinclude, keeps every line already there, and then offers nothing', async () => {
  const { repo, include } = setup();
  fs.writeFileSync(path.join(repo, '.worktreeinclude'), 'config/master.key\n');
  assert.deepEqual(await include.add(repo), { exists: true, missing: [] });
  assert.equal(fs.readFileSync(path.join(repo, '.worktreeinclude'), 'utf8'), 'config/master.key\n.env\n.env.local\n');
  assert.deepEqual(await include.check(repo), { exists: true, missing: [] });
});

test('a pattern already covers a file, a fresh file starts with what it is for, and an unknown folder is refused', async () => {
  const { repo, include } = setup();
  fs.writeFileSync(path.join(repo, '.worktreeinclude'), '.env*\n');
  assert.deepEqual(await include.check(repo), { exists: true, missing: [] });
  fs.rmSync(path.join(repo, '.worktreeinclude'));
  await include.add(repo);
  assert.match(fs.readFileSync(path.join(repo, '.worktreeinclude'), 'utf8'), /^# Files git ignores that Claude Code copies into each new worktree\.\n\.env\n\.env\.local\n$/);
  await assert.rejects(include.check(os.tmpdir()), { status: 404 });
  await assert.rejects(include.add('/etc'), { status: 404 });
});
