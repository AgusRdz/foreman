import fs from 'node:fs/promises';
import path from 'node:path';
import { ask, folderOf, git } from './changes.js';
import { eachLimit } from './inbox/item.js';

const AT_ONCE = 4;
// Removing deletes a whole checkout, node_modules and all.
const REMOVE_TIMEOUT_MS = 5 * 60_000;
// Claude Code locks a worktree while a session uses it, and a session that did not end cleanly leaves the lock behind.
const CLAUDE_LOCK = /^claude session .*\(pid (\d+)\b/;

const fail = (status, message) => Object.assign(new Error(message), { status });
const isInside = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};
const realPath = (dir) => fs.realpath(dir).catch(() => path.resolve(dir));
const some = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// The answer of `git worktree list --porcelain -z`: attributes end in a NUL, and a worktree in an empty one.
export function parseWorktrees(text) {
  return text.split('\0\0').filter(Boolean).map((block) => {
    const attributes = new Map(block.split('\0').filter(Boolean).map((line) => {
      const at = line.indexOf(' ');
      return at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)];
    }));
    return {
      path: path.resolve(attributes.get('worktree') ?? ''), branch: attributes.get('branch')?.replace(/^refs\/heads\//, '') ?? null,
      lock: attributes.get('locked') ?? null, gone: attributes.has('prunable'),
    };
  });
}

// The worktrees in .claude/worktrees of the repositories foreman knows, and the removal of those nothing would be lost
// with. running gives the folders of every claude on the computer, for the sessions foreman does not list.
export function createWorktreeCleanup({ getRepos, getSessions, running, isAlive, getConfig = () => ({}) }) {
  // Only commits no other branch and no remote has count: Claude Code starts the branch afresh when a worktree of the
  // same name is made again, so what only that branch holds would be lost.
  async function ownCommits(dir, branch) {
    const others = branch ? [`--exclude=${branch}`, '--branches'] : ['--branches'];
    return Number(await git(dir, ['rev-list', '--count', 'HEAD', '--not', '--remotes', ...others]));
  }

  async function reasonToKeep(tree, used) {
    if (used) return used;
    const holder = tree.lock === null ? null : CLAUDE_LOCK.exec(tree.lock);
    if (holder && isAlive(Number(holder[1]))) return 'a claude session is using it';
    if (tree.lock !== null && !holder) return `locked${tree.lock ? `: ${tree.lock}` : ''}`;
    try {
      const status = await git(tree.path, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all']);
      const changes = status.split('\0').filter(Boolean).length;
      const commits = await ownCommits(tree.path, tree.branch);
      return [changes && some(changes, 'uncommitted file'), commits && `${some(commits, 'commit')} on no other branch`].filter(Boolean).join(', ') || null;
    } catch (err) {
      return err.message;
    }
  }

  async function worktreesOf(repo) {
    if (!(await fs.stat(path.join(repo, '.claude', 'worktrees')).catch(() => null))?.isDirectory()) return [];
    const listing = await ask(repo, ['worktree', 'list', '--porcelain', '-z']);
    if (!listing) return [];
    // git lists the main checkout first.
    const [main, ...rest] = parseWorktrees(listing);
    const folder = path.join(main.path, '.claude', 'worktrees');
    return rest.filter((t) => !t.gone && t.path !== folder && isInside(folder, t.path)).map((t) => ({ ...t, repo: main.path, name: path.relative(folder, t.path) }));
  }

  async function find() {
    const sessions = getSessions();
    const repos = new Set([...(await getRepos()).map((r) => r.path), ...sessions.map((s) => s.workspace ?? s.cwd)]);
    const trees = new Map();
    await eachLimit([...repos], AT_ONCE, async (repo) => {
      for (const tree of await worktreesOf(repo)) trees.set(tree.path, tree);
    });
    const placed = await Promise.all(sessions.map(async (s) => ({ live: s.state !== 'ended', title: s.title, external: s.external, dir: await realPath(folderOf(s)) })));
    const others = await Promise.all(((await running()) ?? []).map(realPath));
    const found = [];
    await eachLimit([...trees.values()], AT_ONCE, async (tree) => {
      const here = placed.filter((s) => isInside(tree.path, s.dir));
      const live = here.find((s) => s.live);
      const used = live ? `in use by ${live.title}` : others.some((dir) => isInside(tree.path, dir)) ? 'a claude session is using it' : null;
      found.push({ ...tree, keep: await reasonToKeep(tree, used), ended: here.filter((s) => !s.live).map((s) => s.title) });
    });
    return found.sort((a, b) => a.repo.localeCompare(b.repo) || a.name.localeCompare(b.name));
  }

  // A removed worktree's branch, when Settings asks for it. Removal already needed its commits to be on another branch or
  // a remote, so nothing is lost; the default branch, main and master are never touched, and git refuses one checked out.
  async function deleteBranch({ repo, branch }) {
    if (!branch || ['main', 'master'].includes(branch)) return false;
    const recorded = await ask(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
    if (recorded && recorded.replace(/^origin\//, '') === branch) return false;
    return ask(repo, ['branch', '-D', '--', branch]).then((out) => out !== null);
  }

  return {
    list: async () => (await find()).map(({ path: dir, repo, name, branch, keep, ended }) => ({ path: dir, repo, name, branch, keep, ended })),

    // Looked at again, since a session may have started in it after the page listed it. Never forced: git has the last
    // word on whether the checkout is clean.
    async remove(dir) {
      const tree = (await find()).find((t) => t.path === dir);
      if (!tree) throw fail(404, 'not a worktree foreman lists; refresh the list');
      if (tree.keep) throw fail(409, `${tree.name} is kept: ${tree.keep}`);
      if (tree.lock !== null) await git(tree.repo, ['worktree', 'unlock', tree.path]);
      try {
        await git(tree.repo, ['worktree', 'remove', tree.path], REMOVE_TIMEOUT_MS);
      } catch (err) {
        if (tree.lock !== null) await ask(tree.repo, ['worktree', 'lock', '--reason', tree.lock, tree.path]);
        throw err;
      }
      return { branchDeleted: getConfig().cleanup?.worktreeBranches === true && await deleteBranch(tree) };
    },
  };
}
