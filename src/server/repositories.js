import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ask, git } from './changes.js';
import { eachLimit } from './inbox/item.js';
import { parseWorktrees } from './worktree-cleanup.js';

const AT_ONCE = 4;
const BRANCHES_MAX = 10;
// Not the short names: with a tag of the same name, git makes them longer.
const BRANCH_FORMAT = ['%(refname:lstrip=2)', '%(committerdate:iso-strict)', '%(upstream:lstrip=2)', '%(upstream:track,nobracket)'].join('%00');

const realPath = (dir) => fs.realpath(dir).catch(() => path.resolve(dir));
const count = (track, word) => Number(new RegExp(`${word} (\\d+)`).exec(track)?.[1] ?? 0);

// The answer of `git for-each-ref`, one branch a line, the one with the latest commit first.
export function parseBranches(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [name, at, upstream, track] = line.split('\0');
    return { name, at, upstream: upstream || null, ahead: count(track, 'ahead'), behind: count(track, 'behind'), gone: track === 'gone' };
  });
}

const isCheckout = async (dir) => Boolean(await fs.stat(path.join(dir, '.git')).catch(() => null));

// The repositories something is going on in: those of the sessions listed, the favorites, and the ones the Inbox has an
// item of. Each says its branches and worktrees, and the folders it was found by, so the page can put the rest under it.
// It only reads, and never fetches.
export function createRepositories({ getSessions, getFavorites, getItems, home = os.homedir() }) {
  async function look(folder) {
    if (!(await fs.stat(folder).catch(() => null))?.isDirectory()) return { path: folder, git: false, gone: true };
    const here = await realPath(folder);
    let top;
    try {
      top = await realPath((await git(folder, ['rev-parse', '--show-toplevel'])).trim());
    } catch (err) {
      // Outside a repository git fails too, so its reason is told only when it did not answer, or in a checkout.
      return { path: here, git: false, ...((err.status !== 502 || await isCheckout(folder)) && { problem: err.message }) };
    }
    // A home folder kept in git, for its dotfiles, does not make every folder in it part of that repository.
    if (top === await realPath(home) && here !== top) return { path: here, git: false };
    let trees;
    try {
      trees = parseWorktrees(await git(folder, ['worktree', 'list', '--porcelain', '-z']));
    } catch (err) {
      return { path: top, git: true, trees: [], problem: err.message };
    }
    // The main checkout stands for the repository, whichever of its worktrees was asked. With a bare repository, or in a
    // submodule, git keeps the main one where nobody works, so it is no worktree and the checkout asked stands for itself.
    if (await isCheckout(trees[0].path)) return { path: await realPath(trees[0].path), git: true, trees };
    return { path: top, git: true, trees: trees.slice(1) };
  }

  async function describe(root, trees) {
    const worktrees = await Promise.all(trees.filter((t) => !t.gone).map(async (t) => ({ path: await realPath(t.path), branch: t.branch })));
    const branches = parseBranches(await git(root, ['for-each-ref', '--sort=-committerdate', `--format=${BRANCH_FORMAT}`, 'refs/heads']));
    // A branch pushed without -u has no upstream, and one made from origin/main has that of another, so a remote branch of
    // its own name is what tells it was pushed.
    const pushed = new Set((await git(root, ['for-each-ref', '--format=%(refname:lstrip=3)', 'refs/remotes'])).split('\n'));
    return {
      branch: (await ask(root, ['symbolic-ref', '--quiet', 'HEAD']))?.replace(/^refs\/heads\//, '') ?? null,
      branches: branches.slice(0, BRANCHES_MAX).map((b) => ({ ...b, pushed: pushed.has(b.name) })), branchCount: branches.length,
      worktrees: worktrees.filter((t) => t.path !== root).map((t) => ({ ...t, name: path.basename(t.path) })),
    };
  }

  return {
    async list() {
      const folders = new Set([...getSessions().map((s) => s.workspace ?? s.cwd), ...getFavorites(), ...getItems().map((i) => i.clone).filter(Boolean)]);
      const found = new Map();
      await eachLimit([...folders], AT_ONCE, async (folder) => {
        const { path: root, ...facts } = await look(folder);
        const known = found.get(root);
        if (known) known.folders.push(folder);
        else found.set(root, { path: root, name: path.basename(root), folders: [folder], ...facts });
      });
      const list = [...found.values()];
      await eachLimit(list.filter((r) => r.git), AT_ONCE, async (repo) => {
        try {
          Object.assign(repo, await describe(repo.path, repo.trees));
        } catch (err) {
          repo.problem ??= err.message;
        }
      });
      return list.map(({ trees, ...repo }) => ({ ...repo, folders: repo.folders.sort() })).sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
    },
  };
}
