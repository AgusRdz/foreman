import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRepoIndex, normalizeRemote, originOf, scanRepos } from '../src/server/repos.js';

test('every spelling of a remote normalizes to host/path, lowercased, without .git', () => {
  for (const url of [
    'git@example.com:Octo/Widgets.git', 'ssh://git@example.com/Octo/Widgets', 'ssh://git@example.com:2222/octo/widgets.git',
    'https://example.com/Octo/Widgets.git', 'https://alice:token@example.com/octo/widgets/', 'git://example.com/octo/widgets.git',
  ]) assert.equal(normalizeRemote(url), 'example.com/octo/widgets', url);
  assert.equal(normalizeRemote('git@git.example.org:acme/team/api.git'), 'git.example.org/acme/team/api');
});

test('a local path or junk is not a remote', () => {
  for (const url of ['', 'C:\\work\\repo', 'C:/work/repo', '/srv/git/repo', '../repo', 'not a url', undefined]) assert.equal(normalizeRemote(url), null, String(url));
});

test('originOf reads the origin url from git config text and ignores other remotes and sections', () => {
  const text = [
    '[core]', '\turl = https://wrong.example/a/b', '[remote "upstream"]', '\turl = https://example.com/up/stream.git',
    '[remote "origin"]', '\tfetch = +refs/heads/*:refs/remotes/origin/*', '\turl = git@example.com:octo/widgets.git', '[branch "main"]', '\turl = nope',
  ].join('\r\n');
  assert.equal(originOf(text), 'git@example.com:octo/widgets.git');
  assert.equal(originOf('[remote "upstream"]\n\turl = x'), null);
  assert.equal(originOf('[REMOTE "origin"]\n  URL=https://example.com/a/b'), 'https://example.com/a/b');
});

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-repos-'));
  const repo = (rel, origin) => {
    const dir = path.join(root, rel);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    if (origin) fs.writeFileSync(path.join(dir, '.git', 'config'), `[remote "origin"]\n\turl = ${origin}\n`);
    return dir;
  };
  return { root, repo };
}

test('repos are found by their .git folder, with name and normalized remote, sorted by path', async () => {
  const { root, repo } = tree();
  const a = repo('widgets', 'git@example.com:octo/widgets.git');
  const b = repo('nested/deeper/api', 'https://example.com/acme/api');
  const local = repo('scratch');
  assert.deepEqual(await scanRepos([root]), [
    { path: local, name: 'scratch', remote: null },
    { path: b, name: 'api', remote: 'example.com/acme/api' },
    { path: a, name: 'widgets', remote: 'example.com/octo/widgets' },
  ].sort((x, y) => x.path.localeCompare(y.path)));
});

test('the walk stops at depth 3, skips node_modules and dot folders, and does not look inside a repo', async () => {
  const { root, repo } = tree();
  repo('one/two/ok', 'https://example.com/a/ok');
  repo('one/two/three/too-deep');
  repo('node_modules/pkg');
  repo('.hidden/repo');
  repo('outer');
  repo('outer/inner');
  const found = (await scanRepos([root])).map((r) => path.relative(root, r.path).replaceAll('\\', '/'));
  assert.deepEqual(found.sort(), ['one/two/ok', 'outer']);
});

test('a root that is itself a repo is found, a missing root is skipped, a .git file (a worktree) is not a repo', async () => {
  const { root, repo } = tree();
  const self = repo('', 'https://example.com/a/self');
  fs.mkdirSync(path.join(root, 'wt'));
  fs.writeFileSync(path.join(root, 'wt', '.git'), 'gitdir: elsewhere');
  const found = await scanRepos([root, path.join(root, 'missing'), root]);
  assert.deepEqual(found.map((r) => r.path), [self]);
});

test('the index scans once, serves the cache, finds a clone by remote, and rescans on demand or when invalidated', async () => {
  const { root, repo } = tree();
  const first = repo('widgets', 'https://example.com/octo/widgets');
  let roots = [root];
  const index = createRepoIndex({ getRoots: () => roots });
  assert.equal(index.byRemote('example.com/octo/widgets'), null);
  assert.deepEqual((await index.list()).map((r) => r.path), [first]);
  assert.equal(index.byRemote('example.com/octo/widgets'), first);
  assert.equal(index.byRemote('EXAMPLE.com/octo/widgets'), null);
  const second = repo('fork', 'https://example.com/other/fork');
  assert.equal((await index.list()).length, 1);
  assert.equal((await index.rescan()).length, 2);
  assert.equal(index.byRemote('example.com/other/fork'), second);
  roots = [];
  index.invalidate();
  assert.deepEqual(await index.list(), []);
});

test('two clones of one remote map to the shorter path', async () => {
  const { root, repo } = tree();
  repo('deep/er/widgets-copy', 'https://example.com/octo/widgets');
  const near = repo('widgets', 'https://example.com/octo/widgets');
  const index = createRepoIndex({ getRoots: () => [root] });
  await index.list();
  assert.equal(index.byRemote('example.com/octo/widgets'), near);
});
