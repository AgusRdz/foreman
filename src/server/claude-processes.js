import fs from 'node:fs/promises';
import path from 'node:path';

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

// The ids of the sessions whose claude process still runs, from the files Claude Code keeps per process; null when they
// cannot be read.
export async function runningSessions(dir) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return null;
  }
  const ids = await Promise.all(names.filter((n) => /^\d+\.json$/.test(n)).map(async (name) => {
    try {
      const { pid, sessionId } = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
      return isAlive(pid) ? sessionId : null;
    } catch {
      return null;
    }
  }));
  return new Set(ids.filter(Boolean));
}
