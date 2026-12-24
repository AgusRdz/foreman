import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWorktreeCleanup, parseWorktrees } from '../src/server/worktree-cleanup.js';

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };

function setup(config = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-wt-')));
  const gitIn = (cwd) => (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, env, stdio: 'pipe', encoding: 'utf8' });
  const git = gitIn(dir);
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n.claude/\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const at = (name) => path.join(dir, '.claude', 'worktrees', name);
  const add = (name, ...lock) => {
    git('worktree', 'add', '-q', '-b', `worktree-${name}`, at(name));
    if (lock.length) git('worktree', 'lock', '--reason', lock[0], at(name));
  };
  const commit = (name, file = 'new.txt') => {
    fs.writeFileSync(path.join(at(name), file), 'x\n');
    gitIn(at(name))('add', '.');
    gitIn(at(name))('commit', '-qm', `add ${file}`);
  };
  const state = { sessions: [], running: [], alive: [] };
  const cleanup = createWorktreeCleanup({ getRepos: async () => [{ path: dir }], getSessions: () => state.sessions, running: async () => state.running, isAlive: (pid) => state.alive.includes(pid), getConfig: () => config });
  const keep = async (name) => (await cleanup.list()).find((t) => t.name === name)?.keep;
  return { dir, git, at, add, commit, state, cleanup, keep };
}

test('a clean worktree is listed and removed, and its branch stays', async () => {
  const { dir, git, at, add, cleanup } = setup();
  add('review-1');
  assert.deepEqual(await cleanup.list(), [{ path: at('review-1'), repo: dir, name: 'review-1', branch: 'worktree-review-1', keep: null, ended: [] }]);
  await cleanup.remove(at('review-1'));
  assert.equal(fs.existsSync(at('review-1')), false);
  assert.match(git('branch'), /worktree-review-1/);
  assert.deepEqual(await cleanup.list(), []);
});

test('uncommitted and untracked files keep it, and it is not removed', async () => {
  const { at, add, cleanup, keep } = setup();
  add('a');
  fs.writeFileSync(path.join(at('a'), 'note.txt'), 'x');
  fs.appendFileSync(path.join(at('a'), '.gitignore'), 'y\n');
  assert.equal(await keep('a'), '2 uncommitted files');
  await assert.rejects(cleanup.remove(at('a')), { status: 409, message: 'a is kept: 2 uncommitted files' });
  assert.ok(fs.existsSync(path.join(at('a'), 'note.txt')));
});

test('commits on no other branch keep it, with a branch or without one, until another branch or a remote has them', async () => {
  const { git, add, at, commit, keep } = setup();
  add('a');
  commit('a');
  assert.equal(await keep('a'), '1 commit on no other branch');
  git('update-ref', 'refs/remotes/origin/a', 'worktree-a');
  assert.equal(await keep('a'), null);
  git('update-ref', '-d', 'refs/remotes/origin/a');
  git('branch', 'copy', 'worktree-a');
  assert.equal(await keep('a'), null);
  git('worktree', 'add', '-q', '--detach', at('loose'), 'main');
  commit('loose', 'loose.txt');
  assert.equal(await keep('loose'), '1 commit on no other branch');
});

test('a live session keeps it, listed by foreman or only known by its process, and an ended one is named', async () => {
  const { dir, at, add, state, cleanup, keep } = setup();
  add('a');
  const session = (over) => ({ id: 's', title: 'Review', cwd: dir, worktree: 'a', state: 'idle', ...over });
  state.sessions = [session()];
  assert.equal(await keep('a'), 'in use by Review');
  state.sessions = [session({ worktree: undefined, external: true, cwd: path.join(at('a'), 'src') })];
  assert.equal(await keep('a'), 'in use by Review');
  state.sessions = [session({ state: 'ended' })];
  assert.deepEqual((await cleanup.list()).map((t) => [t.keep, t.ended]), [[null, ['Review']]]);
  state.running = [at('a')];
  assert.equal(await keep('a'), 'a claude session is using it');
  await assert.rejects(cleanup.remove(at('a')), { status: 409 });
});

test('the lock of a claude that ended does not keep it; one that runs, or a lock of somebody else, does', async () => {
  const { at, add, state, cleanup, keep } = setup();
  add('a', 'claude session a (pid 4242 start Thu Dec 24 15:39:35 2026)');
  add('mine', 'on a USB disk');
  state.alive = [4242];
  assert.equal(await keep('a'), 'a claude session is using it');
  assert.equal(await keep('mine'), 'locked: on a USB disk');
  state.alive = [];
  assert.equal(await keep('a'), null);
  await cleanup.remove(at('a'));
  assert.equal(fs.existsSync(at('a')), false);
});

test('only a worktree in .claude/worktrees can be removed: not the checkout, one elsewhere, or any other path', async () => {
  const { dir, git, at, add, cleanup } = setup();
  add('a');
  const elsewhere = `${dir}-elsewhere`;
  git('worktree', 'add', '-q', '-b', 'other', elsewhere);
  for (const target of [dir, elsewhere, path.join(dir, '.claude', 'worktrees'), `${at('a')}/..`, undefined]) await assert.rejects(cleanup.remove(target), { status: 404 });
  assert.ok(fs.existsSync(elsewhere));
  assert.deepEqual((await cleanup.list()).map((t) => t.name), ['a']);
});

test('the listing of git is read with its branch, its lock and whether the folder is gone', () => {
  const text = ['worktree /r\0HEAD 1\0branch refs/heads/main\0', 'worktree /r/a b\0HEAD 2\0detached\0locked\0', 'worktree /r/c\0HEAD 3\0branch refs/heads/x/y\0locked by me\0prunable gone\0'].join('\0') + '\0';
  assert.deepEqual(parseWorktrees(text), [
    { path: path.resolve('/r'), branch: 'main', lock: null, gone: false },
    { path: path.resolve('/r/a b'), branch: null, lock: '', gone: false },
    { path: path.resolve('/r/c'), branch: 'x/y', lock: 'by me', gone: true },
  ]);
});

test('with Settings asking, a removed worktree takes its branch along, but never the default one', async () => {
  const { git, at, add, cleanup } = setup({ cleanup: { worktreeBranches: true } });
  add('review-2');
  assert.deepEqual(await cleanup.remove(at('review-2')), { branchDeleted: true });
  assert.doesNotMatch(git('branch'), /worktree-review-2/);
  git('checkout', '-q', '-b', 'side');
  git('worktree', 'add', '-q', at('on-main'), 'main');
  assert.deepEqual(await cleanup.remove(at('on-main')), { branchDeleted: false });
  assert.match(git('branch'), /\bmain\b/);
});

test('without it, the branch stays', async () => {
  const { git, at, add, cleanup } = setup();
  add('review-3');
  assert.deepEqual(await cleanup.remove(at('review-3')), { branchDeleted: false });
  assert.match(git('branch'), /worktree-review-3/);
});
