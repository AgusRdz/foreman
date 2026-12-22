import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChanges } from '../src/server/changes.js';

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };
const id = 's1';

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-git-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, env, stdio: 'pipe' });
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  git('init', '-q', '-b', 'main');
  return { dir, git, write };
}

function withFeature() {
  const r = repo();
  r.write('a.txt', 'one\ntwo\n');
  r.write('b.txt', 'b\n');
  r.git('add', '.');
  r.git('commit', '-qm', 'base');
  r.git('checkout', '-qb', 'feat');
  r.write('a.txt', 'one\n2\nthree\n');
  r.git('commit', '-qam', 'feat: change a');
  r.write('b.txt', 'b\nmore\n');
  r.write('new file.txt', 'x\ny\n');
  return r;
}

const reader = (sessions) => createChanges({ getSessions: () => sessions });
const session = (dir, over = {}) => ({ id, cwd: dir, state: 'working', ...over });

test('lists the branch, its commits, and committed, uncommitted and untracked files together', async () => {
  const { dir } = withFeature();
  const found = await reader([session(dir)]).list(id);
  assert.deepEqual([found.branch, found.base, found.ahead, found.behind, found.shared, found.fileCount], ['feat', 'main', 1, 0, false, 3]);
  assert.deepEqual(found.commits.map((c) => c.subject), ['feat: change a']);
  assert.deepEqual(found.files, [
    { path: 'a.txt', state: 'committed', added: 2, removed: 1 },
    { path: 'b.txt', state: 'uncommitted', added: 1, removed: 0 },
    { path: 'new file.txt', state: 'untracked', added: 2, removed: 0 },
  ]);
});

test('a diff covers tracked and untracked files, and only files of the last listing', async () => {
  const { dir, write } = withFeature();
  const changes = reader([session(dir)]);
  await assert.rejects(changes.diff(id, 'a.txt'), { status: 404 });
  write('bin', Buffer.from([1, 0, 2]));
  await changes.list(id);
  assert.match((await changes.diff(id, 'a.txt')).text, /^-two\n\+2\n\+three$/m);
  assert.deepEqual(await changes.diff(id, 'new file.txt'), { text: '+x\n+y', cut: false, binary: false });
  assert.equal((await changes.diff(id, 'bin')).binary, true);
  await assert.rejects(changes.diff(id, '../secret'), { status: 404 });
});

test('a listed file replaced by a link is shown as the link, never as what it points to', { skip: process.platform === 'win32' }, async () => {
  const { dir } = withFeature();
  const secret = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-out-')), 'secret');
  fs.writeFileSync(secret, 'hidden');
  const changes = reader([session(dir)]);
  await changes.list(id);
  fs.rmSync(path.join(dir, 'new file.txt'));
  fs.symlinkSync(secret, path.join(dir, 'new file.txt'));
  assert.equal((await changes.diff(id, 'new file.txt')).text, `+${secret}`);
});

test('a repository with no commit, and a branch with no default one, still list their files', async () => {
  const empty = repo();
  empty.write('a', '1\n');
  empty.git('add', 'a');
  const first = await reader([session(empty.dir)]).list(id);
  assert.deepEqual([first.base, first.files], [null, [{ path: 'a', state: 'uncommitted', added: 1, removed: 0 }]]);

  const { dir, git } = withFeature();
  git('branch', '-qD', 'main');
  const found = await reader([session(dir)]).list(id);
  assert.deepEqual([found.base, found.commits, found.files.map((f) => f.path)], [null, [], ['b.txt', 'new file.txt']]);
});

test('reads the worktree a session runs in, and warns only when a live session shares the folder', async () => {
  const { dir, git } = withFeature();
  const worktree = path.join(dir, '.claude', 'worktrees', 'w1');
  git('worktree', 'add', '-q', '-b', 'w1', worktree, 'main');
  const mine = session(dir, { worktree: 'w1' });
  const other = { id: 's2', cwd: dir, state: 'idle' };
  assert.equal((await reader([mine, other]).list(id)).branch, 'w1');
  assert.equal((await reader([mine, other]).list(id)).shared, false);
  const main = await reader([session(dir), other]).list(id);
  assert.equal(main.shared, true);
  assert.ok(main.files.every((f) => !f.path.startsWith('.claude')));
  assert.equal((await reader([session(dir), { ...other, state: 'ended' }]).list(id)).shared, false);
});

test('a folder that is gone or is no repository says so, and an unknown session is a 404', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-plain-'));
  assert.match((await reader([session(dir)]).list(id)).problem, /not a git repository/);
  assert.match((await reader([session(path.join(dir, 'gone'))]).list(id)).problem, /not a git repository/);
  await assert.rejects(reader([]).list(id), { status: 404 });
});
