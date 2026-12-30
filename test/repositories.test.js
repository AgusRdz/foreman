import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRepositories, parseBranches } from '../src/server/repositories.js';
import { branchTags, repositoryBlocks } from '../public/model.js';

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };
const tmp = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-repos-')));
const gitIn = (cwd) => (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, env, stdio: 'pipe', encoding: 'utf8' });

function makeRepo(dir = path.join(tmp(), 'app')) {
  fs.mkdirSync(dir, { recursive: true });
  const git = gitIn(dir);
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  return { dir, git };
}
const reader = ({ sessions = [], favorites = [], items = [] }) => createRepositories({ getSessions: () => sessions, getFavorites: () => favorites, getItems: () => items });

test('a repository is listed once, by its main checkout, with every folder it was found by', async () => {
  const { dir, git } = makeRepo();
  const tree = path.join(path.dirname(dir), 'app-fix');
  git('worktree', 'add', '-q', '-b', 'fix', tree);
  const sub = path.join(dir, 'docs');
  fs.mkdirSync(sub);
  const list = await reader({ sessions: [{ workspace: tree }, { workspace: sub }], favorites: [dir], items: [{ clone: dir }, { clone: null }] }).list();
  assert.equal(list.length, 1);
  const [repo] = list;
  assert.deepEqual([repo.path, repo.name, repo.branch, repo.folders], [dir, 'app', 'main', [tree, dir, sub].sort()]);
  assert.deepEqual(repo.worktrees, [{ path: tree, branch: 'fix', name: 'app-fix' }]);
  assert.deepEqual(repo.branches.map((b) => b.name).sort(), ['fix', 'main']);
  assert.equal(repo.trees, undefined);
});

test('branches say how far they are from their remote one, and the latest are told apart from the rest', async () => {
  const { dir, git } = makeRepo();
  const remote = path.join(tmp(), 'remote.git');
  git('init', '-q', '--bare', remote);
  git('remote', 'add', 'origin', remote);
  git('push', '-q', '-u', 'origin', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'mine');
  git('checkout', '-q', '-b', 'old');
  git('push', '-q', '-u', 'origin', 'old');
  git('update-ref', '-d', 'refs/remotes/origin/old');
  for (let i = 0; i < 10; i += 1) git('branch', `b${i}`);
  const [repo] = await reader({ favorites: [dir] }).list();
  assert.deepEqual([repo.branchCount, repo.branches.length], [12, 10]);
  assert.ok(repo.branches.filter((b) => b.name.startsWith('b')).every((b) => b.pushed === false));
  const all = parseBranches(git('for-each-ref', '--format=%(refname:short)%00%(committerdate:iso-strict)%00%(upstream:short)%00%(upstream:track,nobracket)', 'refs/heads'));
  const { at, ...main } = all.find((b) => b.name === 'main');
  assert.ok(Date.parse(at));
  assert.deepEqual(main, { name: 'main', upstream: 'origin/main', ahead: 1, behind: 0, gone: false });
  assert.equal(all.find((b) => b.name === 'old').gone, true);
  assert.equal(all.find((b) => b.name === 'b1').upstream, null);
});

test('a folder that is no repository, one that is gone and a repository with no commit are listed too', async () => {
  const plain = tmp();
  const empty = tmp();
  gitIn(empty)('init', '-q', '-b', 'main');
  const gone = path.join(plain, 'gone');
  const byPath = new Map((await reader({ sessions: [{ workspace: plain }, { workspace: empty }, { cwd: gone }] }).list()).map((r) => [r.path, r]));
  assert.deepEqual([byPath.get(plain).git, byPath.get(gone).gone, byPath.get(empty).branch, byPath.get(empty).branches, byPath.get(empty).problem], [false, true, 'main', [], undefined]);
});

test('the checkouts of a bare repository stay on their own', async () => {
  const { dir, git } = makeRepo();
  const bare = path.join(tmp(), 'store.git');
  git('clone', '-q', '--bare', dir, bare);
  const tree = path.join(path.dirname(bare), 'work');
  gitIn(bare)('worktree', 'add', '-q', tree, 'main');
  const [repo] = await reader({ sessions: [{ workspace: tree }] }).list();
  assert.deepEqual([repo.path, repo.branch, repo.worktrees], [tree, 'main', []], 'the bare one is no place to work in');
});

test('a home folder kept in git does not take in the folders inside it', async () => {
  const { dir } = makeRepo();
  const notes = path.join(dir, 'notes');
  fs.mkdirSync(notes);
  const repositories = createRepositories({ getSessions: () => [{ workspace: notes }, { workspace: dir }], getFavorites: () => [], getItems: () => [], home: dir });
  assert.deepEqual((await repositories.list()).map((r) => [r.path, r.git]).sort(), [[dir, true], [notes, false]].sort());
});

test('a checkout git cannot read says why', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '.git'), 'gitdir: /nowhere\n');
  const [repo] = await reader({ sessions: [{ workspace: dir }] }).list();
  assert.equal(repo.git, false);
  assert.match(repo.problem, /^git rev-parse failed/);
});

test('a branch with a remote one of its name was pushed, whatever it follows', async () => {
  const { dir, git } = makeRepo();
  git('update-ref', 'refs/remotes/origin/feat/a', 'main');
  for (const name of ['feat/a', 'feat/b']) git('branch', name);
  const [repo] = await reader({ favorites: [dir] }).list();
  assert.deepEqual(Object.fromEntries(repo.branches.map((b) => [b.name, b.pushed])), { main: false, 'feat/a': true, 'feat/b': false });
});

test('a tag with the name of a branch does not change what the branch says', async () => {
  const { dir, git } = makeRepo();
  const tree = path.join(path.dirname(dir), 'app-v1');
  git('worktree', 'add', '-q', '-b', 'v1', tree);
  git('update-ref', 'refs/remotes/origin/v1', 'v1');
  for (const tag of ['v1', 'main']) git('tag', tag);
  const [repo] = await reader({ favorites: [dir] }).list();
  assert.deepEqual([repo.branch, repo.branches.map((b) => [b.name, b.pushed]).sort(), repo.worktrees[0].branch], ['main', [['main', false], ['v1', true]], 'v1']);
});

test('the page puts sessions and items under the repository their folder belongs to, the ones with a live session first', () => {
  const at = '2026-01-01T00:00:00Z';
  const repos = [{ path: '/a', folders: ['/a'] }, { path: '/b', folders: ['/b', '/b-fix'] }];
  const sessions = [{ id: 'x', state: 'ended', cwd: '/a', createdAt: at }, { id: 'y', state: 'idle', cwd: '/b/deep', workspace: '/b-fix', createdAt: at }, { id: 'z', state: 'idle', cwd: '/new', createdAt: at }];
  const items = [{ url: '1', clone: '/b' }, { url: '2', clone: '/b', snoozed: true }, { url: '3', clone: null }];
  assert.deepEqual(repositoryBlocks(repos, sessions, items).map((b) => [b.repo.path, b.sessions.map((s) => s.id), b.items.map((i) => i.url)]), [['/b', ['y'], ['1']], ['/a', ['x'], []]]);
});

test('a branch says where it is checked out and what its remote lacks', () => {
  const branch = (more) => ({ name: 'fix', pushed: true, upstream: 'origin/fix', ahead: 0, behind: 0, gone: false, ...more });
  const tags = (b, repo = { branch: 'main' }) => branchTags(b, repo).map(([text]) => text);
  assert.deepEqual(tags(branch()), []);
  assert.deepEqual(tags(branch({ ahead: 2, behind: 1 }), { branch: 'fix' }), ['checked out', '2 to push', '1 behind']);
  assert.deepEqual(tags(branch({ upstream: null })), [], 'pushed without -u');
  assert.deepEqual(tags(branch({ upstream: 'origin/main', pushed: false, ahead: 2, behind: 3 })), ['only here', '2 ahead of origin/main', '3 behind origin/main']);
  assert.deepEqual(tags(branch({ upstream: null, pushed: false }), { branch: 'main', worktrees: [{ branch: 'fix' }] }), ['in a worktree', 'only here']);
  assert.deepEqual(tags(branch({ gone: true })), ['its remote branch is gone']);
});
