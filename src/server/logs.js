import fs from 'node:fs';
import path from 'node:path';

// The server's logs, which launchd, systemd or cmd append to: past the limit each one is copied to .1 and emptied, since
// the writer keeps the file open and moving it would only move where it writes.
export const LOG_MAX = 5 * 1024 * 1024;
export const LOG_FILES = ['server.out.log', 'server.err.log'];

export function rotateLogs(home, max = LOG_MAX) {
  const rotated = [];
  for (const name of LOG_FILES) {
    const file = path.join(home, name);
    const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    if (size <= max) continue;
    fs.copyFileSync(file, `${file}.1`);
    fs.truncateSync(file, 0);
    rotated.push(name);
  }
  return rotated;
}
