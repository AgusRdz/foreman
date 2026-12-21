// Adds foreman's hooks to a Claude Code settings file, keeping every other hook. Default: ~/.claude/settings.json.
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hookCommand, installHooksFile } from '../src/hook-settings.js';

const file = path.resolve(process.argv[2] ?? path.join(homedir(), '.claude', 'settings.json'));
const script = fileURLToPath(new URL('../hook/foreman-hook.js', import.meta.url));

try {
  const { changed } = installHooksFile(file, hookCommand({ node: process.execPath, script }));
  console.log(changed ? `foreman hooks installed in ${file} (previous file kept as ${file}.bak)` : `foreman hooks already up to date in ${file}`);
} catch (err) {
  console.error(`install-hooks: ${err.message}`);
  process.exit(1);
}
