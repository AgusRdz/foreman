import fs from 'node:fs';
import path from 'node:path';
import { ask } from './changes.js';

// Claude Code copies into each worktree it makes the files git ignores that the repository's .worktreeinclude names, so a
// session in a worktree has the .env the main checkout has. foreman only offers the line: Claude does the copying.
const CANDIDATE = /^\.env(\..+)?$/;
const FILE = '.worktreeinclude';
const HEADER = '# Files git ignores that Claude Code copies into each new worktree.\n';

const fail = (status, message) => Object.assign(new Error(message), { status });

const globRegex = (line) => new RegExp(`^${line.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`);

function included(repo) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(repo, FILE), 'utf8');
  } catch {
    return { exists: false, lines: [] };
  }
  return { exists: true, lines: text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('!')) };
}

export function createWorktreeInclude({ getRepos, getSessions }) {
  // Only a repository foreman knows: one of the clones it found, or where a session runs.
  async function known(repo) {
    const paths = new Set([...(await getRepos()).map((r) => r.path), ...getSessions().map((s) => s.workspace ?? s.cwd)]);
    if (typeof repo !== 'string' || !paths.has(repo)) throw fail(404, 'not a repository foreman knows');
    return repo;
  }

  async function missing(repo) {
    const { exists, lines } = included(repo);
    const patterns = lines.map(globRegex);
    let names = [];
    try {
      names = fs.readdirSync(repo, { withFileTypes: true }).filter((d) => d.isFile() && CANDIDATE.test(d.name)).map((d) => d.name);
    } catch {
      return { exists, missing: [] };
    }
    const open = names.filter((name) => !patterns.some((p) => p.test(name)));
    if (!open.length) return { exists, missing: [] };
    // Only the ones git ignores: Claude copies nothing else, and a tracked file is in every worktree already.
    const ignored = new Set(((await ask(repo, ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...open])) ?? '').split('\n'));
    return { exists, missing: open.filter((name) => ignored.has(name)).sort() };
  }

  return {
    async check(repo) {
      return missing(await known(repo));
    },
    // Adds the missing names to .worktreeinclude, making it when there is none; every line already there stays.
    async add(repo) {
      const dir = await known(repo);
      const { exists, missing: names } = await missing(dir);
      if (!names.length) return { exists, missing: [] };
      const file = path.join(dir, FILE);
      const before = exists ? fs.readFileSync(file, 'utf8') : HEADER;
      fs.writeFileSync(file, `${before}${before.endsWith('\n') ? '' : '\n'}${names.join('\n')}\n`);
      return missing(dir);
    },
  };
}
