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

// The name that means the default account where leaving it out means that of the repository; no account in Settings has it.
export const DEFAULT_ACCOUNT = 'Default';

const holds = (dir, inner) => {
  const rel = path.relative(dir, inner);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

// The account whose folders of repositories hold dir, the closest one when several do; none for the default one. The page
// has the same rule in model.js, which a test compares.
export function accountFor(accounts = [], dir) {
  const found = accounts.flatMap((account) => (account.repos ?? []).filter((r) => holds(r, dir)).map((r) => ({ account, length: r.length })));
  return found.sort((a, b) => b.length - a.length)[0]?.account;
}

// The account a launch in dir runs with: the one it names, or that of the repository when it names none.
export const launchAccount = (accounts = [], name, dir) => (name ? accounts.find((a) => a.name === name) : accountFor(accounts, dir));

export const settingsFileOf = (dir) => path.join(dir, 'settings.json');

// Where claude writes a file for each of its processes: the default account, those in Settings, and those sessions still
// have although Settings no longer names them.
export const processDirs = ({ accounts = [], sessions = [] }, home = os.homedir()) => [
  ...new Set([defaultClaudeDir(home), ...accounts.map((a) => a.folder), ...sessions.map((s) => s.claudeDir).filter(Boolean)]),
].map((dir) => path.join(dir, 'sessions'));

// What to call the account of a folder, '' for the default one; null while there is only one, with nothing to tell apart.
export const accountName = (accounts, folder) => (accounts.length ? accounts.find((a) => a.folder === folder)?.name ?? (folder ? path.basename(folder) : 'Default') : null);
