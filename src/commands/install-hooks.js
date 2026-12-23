// foreman install-hooks [settings file]: adds foreman's hooks to a Claude Code settings file, keeping every other hook.
// Default: ~/.claude/settings.json.
import { homedir } from 'node:os';
import path from 'node:path';
import { hookCommand, installHooksFile } from '../hook-settings.js';
import { hookEntry } from '../runtime.js';

export function run(args) {
  const file = path.resolve(args[0] ?? path.join(homedir(), '.claude', 'settings.json'));
  try {
    const { changed } = installHooksFile(file, hookCommand(hookEntry));
    console.log(changed ? `foreman hooks installed in ${file} (previous file kept as ${file}.bak)` : `foreman hooks already up to date in ${file}`);
    return 0;
  } catch (err) {
    console.error(`install-hooks: ${err.message}`);
    return 1;
  }
}
