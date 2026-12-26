// foreman install-hooks [settings file]: adds foreman's hooks to a Claude Code settings file, keeping every other hook.
// Default: ~/.claude/settings.json, and that of each account in Settings.
import path from 'node:path';
import { defaultClaudeDir, settingsFileOf } from '../accounts.js';
import { hookCommand, installHooksFile } from '../hook-settings.js';
import { foremanHome } from '../paths.js';
import { hookEntry } from '../runtime.js';
import { createConfigStore } from '../server/config.js';

function everyAccount() {
  const { config, problem } = createConfigStore(path.join(foremanHome(), 'config.json')).read();
  if (problem) console.error(`install-hooks: only the default account: ${problem}`);
  return [defaultClaudeDir(), ...config.accounts.map((a) => a.folder)].map(settingsFileOf);
}

export function run(args) {
  let code = 0;
  for (const file of args[0] ? [path.resolve(args[0])] : everyAccount()) {
    try {
      const { changed } = installHooksFile(file, hookCommand(hookEntry));
      console.log(changed ? `foreman hooks installed in ${file} (previous file kept as ${file}.bak)` : `foreman hooks already up to date in ${file}`);
    } catch (err) {
      console.error(`install-hooks: ${err.message}`);
      code = 1;
    }
  }
  return code;
}
