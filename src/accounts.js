import os from 'node:os';
import path from 'node:path';

// Claude Code keeps an account in a folder: its login, settings, conversations and running processes. The default one is
// used by leaving CLAUDE_CONFIG_DIR unset, never by setting it to ~/.claude: some of its files are outside that folder.
export const defaultClaudeDir = (home = os.homedir()) => path.join(home, '.claude');

// The environment of a claude that runs with an account: claudeDir is its folder, none for the default one. foreman may have
// been started from a session of another account, whose folder it then inherits, so with accounts in Settings that one is
// dropped. With none it is left as it was, for whoever exports the variable for every claude.
export function accountEnv(base, { claudeDir, accounts = [] } = {}) {
  if (claudeDir) return { ...base, CLAUDE_CONFIG_DIR: claudeDir };
  if (!accounts.length) return base;
  const { CLAUDE_CONFIG_DIR, ...rest } = base;
  return rest;
}

// The folder of an account by its name in Settings, none for the default one.
export const folderOf = (accounts = [], name) => accounts.find((a) => a.name === name)?.folder;

export const settingsFileOf = (dir) => path.join(dir, 'settings.json');

// Where claude writes a file for each of its processes: the default account, those in Settings, and those sessions still
// have although Settings no longer names them.
export const processDirs = ({ accounts = [], sessions = [] }, home = os.homedir()) => [
  ...new Set([defaultClaudeDir(home), ...accounts.map((a) => a.folder), ...sessions.map((s) => s.claudeDir).filter(Boolean)]),
].map((dir) => path.join(dir, 'sessions'));

// What to call the account of a folder, '' for the default one; null while there is only one, with nothing to tell apart.
export const accountName = (accounts, folder) => (accounts.length ? accounts.find((a) => a.folder === folder)?.name ?? (folder ? path.basename(folder) : 'Default') : null);
