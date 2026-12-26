import fs from 'node:fs/promises';
import path from 'node:path';

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

// What Claude Code's file per process says of each claude of one account that still runs. missing: it has no such folder;
// unreadable: there is no telling.
async function running(dir) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch (err) {
    return { [err.code === 'ENOENT' ? 'missing' : 'unreadable']: true, entries: [] };
  }
  const found = await Promise.all(names.filter((n) => /^\d+\.json$/.test(n)).map(async (name) => {
    try {
      const entry = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
      return isAlive(entry.pid) ? entry : null;
    } catch {
      return null;
    }
  }));
  return { entries: found.filter(Boolean) };
}

// The ids of the sessions whose claude process still runs, in the folders of every account; null when that cannot be told.
// An account nobody has used yet has no folder, and runs nothing; with none in any, this claude does not write the files.
export async function runningSessions(dirs) {
  const all = await Promise.all(dirs.map(running));
  if (all.some((r) => r.unreadable) || all.every((r) => r.missing)) return null;
  return new Set(all.flatMap((r) => r.entries).map((e) => e.sessionId).filter(Boolean));
}

// The folders they run in, as far as they can be read.
export async function runningFolders(dirs) {
  const all = await Promise.all(dirs.map(running));
  return all.flatMap((r) => r.entries).map((e) => e.cwd).filter((cwd) => typeof cwd === 'string' && path.isAbsolute(cwd));
}
