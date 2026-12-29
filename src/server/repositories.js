import fs from 'node:fs/promises';
import path from 'node:path';
import { ask, git } from './changes.js';
import { eachLimit } from './inbox/item.js';
import { parseWorktrees } from './worktree-cleanup.js';

const AT_ONCE = 4;
const BRANCHES_MAX = 10;
const BRANCH_FORMAT = ['%(refname:short)', '%(committerdate:iso-strict)', '%(upstream:short)', '%(upstream:track,nobracket)'].join('%00');

const realPath = (dir) => fs.realpath(dir).catch(() => path.resolve(dir));
const count = (track, word) => Number(new RegExp(`${word} (\\d+)`).exec(track)?.[1] ?? 0);

// The answer of `git for-each-ref`, one branch a line, the one with the latest commit first.
export function parseBranches(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [name, at, upstream, track] = line.split('\0');
    return { name, at, upstream: upstream || null, ahead: count(track, 'ahead'), behind: count(track, 'behind'), gone: track === 'gone' };
  });
}

// The folder that stands for a repository: that of its main checkout, whichever of its worktrees or folders is asked. With
// a bare repository, or as a submodule, git keeps the main one somewhere nobody works in, so the checkout itself is it.
async function checkoutOf(folder, trees) {
  const main = trees[0]?.path;
  if (main && await fs.stat(path.join(main, '.git')).catch(() => null)) return realPath(main);
  const top = await ask(folder, ['rev-parse', '--show-toplevel']);
  return realPath(top ?? folder);
}

// The repositories something is going on in: those of the sessions listed, the favorites, and the ones the Inbox has an
// item of. Each says its branches and worktrees, and the folders it was found by, so the page can put the rest under it.
// It only reads, and never fetches.
export function createRepositories({ getSessions, getFavorites, getItems }) {
  async function look(folder) {
    if (!(await fs.stat(folder).catch(() => null))?.isDirectory()) return { path: folder, git: false, gone: true };
    const listing = await ask(folder, ['worktree', 'list', '--porcelain', '-z']);
    if (!listing) return { path: await realPath(folder), git: false };
    const trees = parseWorktrees(listing);
    return { path: await checkoutOf(folder, trees), git: true, trees };
  }

  async function describe(root, trees) {
    const worktrees = await Promise.all(trees.filter((t) => !t.gone).map(async (t) => ({ path: await realPath(t.path), branch: t.branch })));
    const branches = parseBranches(await git(root, ['for-each-ref', '--sort=-committerdate', `--format=${BRANCH_FORMAT}`, 'refs/heads']));
    return {
      branch: await ask(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
      branches: branches.slice(0, BRANCHES_MAX), branchCount: branches.length,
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
          repo.problem = err.message;
        }
      });
      return list.map(({ trees, ...repo }) => ({ ...repo, folders: repo.folders.sort() })).sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
    },
  };
}
