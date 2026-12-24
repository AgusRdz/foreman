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

// What Claude Code's file per process says of each claude that still runs; null when the files cannot be read.
async function running(dir) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return null;
  }
  const found = await Promise.all(names.filter((n) => /^\d+\.json$/.test(n)).map(async (name) => {
    try {
      const entry = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
      return isAlive(entry.pid) ? entry : null;
    } catch {
      return null;
    }
  }));
  return found.filter(Boolean);
}

// The ids of the sessions whose claude process still runs.
export async function runningSessions(dir) {
  const entries = await running(dir);
  return entries && new Set(entries.map((e) => e.sessionId).filter(Boolean));
}

// The folders they run in.
export async function runningFolders(dir) {
  const entries = await running(dir);
  return entries && entries.map((e) => e.cwd).filter((cwd) => typeof cwd === 'string' && path.isAbsolute(cwd));
}
