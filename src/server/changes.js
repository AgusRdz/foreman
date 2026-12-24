import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveExecutable } from './resolve.js';

const TIMEOUT_MS = 10_000;
const MAX_OUTPUT = 16 * 1024 * 1024;
const DIFF_MAX = 512 * 1024;
const COUNT_MAX = 1024 * 1024;
const COMMITS_MAX = 50;
const FILES_MAX = 500;
// What a repository without commits is compared against; every git knows this tree.
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const BASES = ['origin/main', 'origin/master', 'main', 'master'];
// Taking no optional lock keeps a status here from failing the session's own commit, and a repository can configure
// core.fsmonitor to run a program.
const SAFE = ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false'];
const DIFF = ['diff', '--no-color', '--no-renames', '--no-ext-diff', '--no-textconv', '--submodule=short'];

const fail = (status, message) => Object.assign(new Error(message), { status });
const isLive = (s) => s.state !== 'ended';

export const folderOf = (s) => s.actualCwd ?? (s.worktree ? path.join(s.cwd, '.claude', 'worktrees', s.worktree) : s.cwd);

export function git(cwd, args, timeout = TIMEOUT_MS) {
  const file = resolveExecutable('git');
  if (!file) throw fail(400, 'git was not found on PATH');
  return new Promise((resolve, reject) => {
    execFile(file, [...SAFE, ...args], { cwd, timeout, maxBuffer: MAX_OUTPUT, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (!err || err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return resolve(stdout);
      if (err.killed) return reject(fail(504, `git ${args[0]} timed out after ${timeout / 1000}s`));
      return reject(fail(502, `git ${args[0]} failed: ${stderr.trim().split('\n')[0] || err.code}`));
    });
  });
}

// For questions where git answers "no" by failing.
export const ask = (cwd, args) => git(cwd, args).then((out) => out.trim() || null, () => null);

async function defaultBranch(root) {
  const recorded = await ask(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  for (const name of recorded ? [recorded, ...BASES] : BASES) {
    if (await ask(root, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`])) return name;
  }
  return null;
}

const fields = (text) => text.split('\0').filter(Boolean);

// A path git lists as untracked may have become a link to somewhere else since, so what is read must still be a plain
// file inside the repository.
async function readUntracked(root, file, max) {
  const full = path.join(root, file);
  const stat = await fs.lstat(full);
  if (stat.isSymbolicLink()) return { text: await fs.readlink(full), size: stat.size };
  const inside = path.relative(await fs.realpath(root), await fs.realpath(full));
  if (!stat.isFile() || inside.startsWith('..') || path.isAbsolute(inside)) throw fail(400, `not a file of this repository: ${file}`);
  const handle = await fs.open(full);
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(Math.min(stat.size, max)), 0, Math.min(stat.size, max), 0);
    const bytes = buffer.subarray(0, bytesRead);
    return { text: bytes.toString('utf8'), size: stat.size, binary: bytes.subarray(0, 8000).includes(0) };
  } finally {
    await handle.close();
  }
}

const linesOf = (text) => (text ? text.replace(/\n$/, '').split('\n') : []);

async function untrackedFile(root, file) {
  const entry = { path: file, state: 'untracked', added: null, removed: null };
  try {
    const { text, size, binary } = await readUntracked(root, file, COUNT_MAX);
    return size > COUNT_MAX || binary ? entry : { ...entry, added: linesOf(text).length, removed: 0 };
  } catch {
    return entry;
  }
}

export function createChanges({ getSessions }) {
  // A diff is only given for a file of the last listing, so a page cannot name any other path.
  const listed = new Map();

  function sessionOf(id) {
    const session = getSessions().find((s) => s.id === id);
    if (!session) throw fail(404, 'unknown session');
    return session;
  }

  async function list(id) {
    const session = sessionOf(id);
    const folder = folderOf(session);
    const root = await ask(folder, ['rev-parse', '--show-toplevel']);
    if (!root) {
      listed.delete(id);
      return { problem: 'This folder is not a git repository.' };
    }
    const [branch, base, head] = await Promise.all([
      ask(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']), defaultBranch(root), ask(root, ['rev-parse', '--verify', '--quiet', 'HEAD']),
    ]);
    const mergeBase = base && head && await ask(root, ['merge-base', base, 'HEAD']);
    const from = mergeBase || head || EMPTY_TREE;
    const [numstat, status, log, counts] = await Promise.all([
      git(root, [...DIFF, '--numstat', '-z', from, '--']),
      git(root, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all']),
      mergeBase ? git(root, ['log', `-${COMMITS_MAX}`, '--no-show-signature', '--no-color', '--format=%h%x1f%cI%x1f%s', `${from}..HEAD`]) : '',
      mergeBase ? git(root, ['rev-list', '--left-right', '--count', `${base}...HEAD`]) : '',
    ]);

    const states = new Map(fields(status).map((line) => [line.slice(3), line.slice(0, 2)]));
    const tracked = fields(numstat).map((line) => {
      const [added, removed, ...rest] = line.split('\t');
      const file = rest.join('\t');
      const count = (n) => (n === '-' ? null : Number(n));
      return { path: file, state: states.has(file) ? 'uncommitted' : 'committed', added: count(added), removed: count(removed) };
    });
    // A trailing slash is another repository inside this one, such as a worktree, and has no diff here.
    const untracked = [...states].filter(([file, state]) => state === '??' && !file.endsWith('/')).map(([file]) => file);
    const all = [...tracked, ...untracked.map((file) => ({ path: file, state: 'untracked' }))].sort((a, b) => a.path.localeCompare(b.path));
    const files = await Promise.all(all.slice(0, FILES_MAX).map((f) => (f.state === 'untracked' ? untrackedFile(root, f.path) : f)));
    listed.set(id, { root, from, files: new Map(files.map((f) => [f.path, f.state])) });

    const [behind, ahead] = counts.trim().split(/\s+/).map(Number);
    return {
      branch, base: mergeBase ? base : null, ahead: ahead ?? 0, behind: behind || 0,
      commits: linesOf(log).map((line) => {
        const [hash, at, ...subject] = line.split('\x1f');
        return { hash, at, subject: subject.join('\x1f') };
      }),
      files, fileCount: all.length,
      shared: getSessions().some((s) => s.id !== id && isLive(s) && folderOf(s) === folder),
    };
  }

  async function diff(id, file) {
    sessionOf(id);
    const listing = listed.get(id);
    const state = listing?.files.get(file);
    if (!state) throw fail(404, 'not a changed file; refresh the list');
    const { root, from } = listing;
    if (state !== 'untracked') {
      const text = await git(root, [...DIFF, from, '--', file]);
      return { text: text.slice(0, DIFF_MAX), cut: text.length > DIFF_MAX, binary: /^Binary files .* differ$/m.test(text.slice(0, 4000)) };
    }
    let read;
    try {
      read = await readUntracked(root, file, DIFF_MAX);
    } catch (err) {
      throw err.status ? err : fail(404, `cannot read ${file}: ${err.code}`);
    }
    return { text: read.binary ? '' : linesOf(read.text).map((line) => `+${line}`).join('\n'), cut: read.size > DIFF_MAX, binary: Boolean(read.binary) };
  }

  return { list, diff };
}
