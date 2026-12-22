// node-pty 1.1.0 ships its macOS spawn-helper without the execute bit, and every spawn then fails with "posix_spawnp failed".
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

if (process.platform === 'darwin') {
  fs.chmodSync(fileURLToPath(new URL(`../node_modules/node-pty/prebuilds/darwin-${process.arch}/spawn-helper`, import.meta.url)), 0o755);
}
