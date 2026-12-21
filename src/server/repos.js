import fs from 'node:fs/promises';
import path from 'node:path';

const MAX_DEPTH = 3;

const REMOTE_URL = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^@/]+@)?([^/:@]+)(?::\d+)?\/(.+)$/i;
const SCP_LIKE = /^(?:[^@/\s]+@)?([^/:\s]{2,}):\/?([^\s\\]+)$/;

// "host/group/project" lowercased: the one spelling every clone URL form and every provider item can agree on.
export function normalizeRemote(url) {
  if (typeof url !== 'string') return null;
  const match = REMOTE_URL.exec(url.trim()) ?? SCP_LIKE.exec(url.trim());
  if (!match) return null;
  const repoPath = match[2].replace(/\/+$/, '').replace(/\.git$/i, '');
  return repoPath ? `${match[1]}/${repoPath}`.toLowerCase() : null;
}

// Reads .git/config without spawning git: the url of the "origin" remote, or null.
export function originOf(configText) {
  let inOrigin = false;
  for (const raw of configText.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inOrigin = /^\[remote\s+"origin"\]$/i.test(line);
    } else if (inOrigin) {
      const match = /^url\s*=\s*(.+)$/i.exec(line);
      if (match) return match[1].trim();
    }
  }
  return null;
}

async function isRepo(dir) {
  try {
    return (await fs.stat(path.join(dir, '.git'))).isDirectory();
  } catch {
    return false;
  }
}

async function remoteOf(dir) {
  try {
    return normalizeRemote(originOf(await fs.readFile(path.join(dir, '.git', 'config'), 'utf8')));
  } catch {
    return null;
  }
}

async function walk(dir, depth, found) {
  if (await isRepo(dir)) {
    found.set(dir, { path: dir, name: path.basename(dir), remote: await remoteOf(dir) });
    return;
  }
  if (depth >= MAX_DEPTH) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) await walk(path.join(dir, entry.name), depth + 1, found);
  }
}

export async function scanRepos(roots) {
  const found = new Map();
  for (const root of roots) await walk(path.resolve(root), 0, found);
  return [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function createRepoIndex({ getRoots }) {
  let repos = null;
  let byRemote = new Map();
  let pending = null;
  // A scan that was running when the roots changed must not repopulate the cache with its stale answer.
  let generation = 0;

  function rescan() {
    if (pending) return pending;
    const mine = generation;
    const run = scanRepos(getRoots()).then((found) => {
      if (mine !== generation) return found;
      repos = found;
      byRemote = new Map();
      for (const repo of found) {
        const known = byRemote.get(repo.remote);
        if (repo.remote && (!known || repo.path.length < known.length)) byRemote.set(repo.remote, repo.path);
      }
      return found;
    }).finally(() => { if (pending === run) pending = null; });
    pending = run;
    return run;
  }

  return {
    list: () => (repos ? Promise.resolve(repos) : rescan()),
    rescan,
    invalidate() {
      generation += 1;
      repos = null;
      byRemote = new Map();
      pending = null;
    },
    byRemote: (remote) => byRemote.get(remote) ?? null,
  };
}
