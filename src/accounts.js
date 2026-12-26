import os from 'node:os';
import path from 'node:path';

// Claude Code keeps an account in a folder: its login, settings, conversations and running processes. The default one is
// used by leaving CLAUDE_CONFIG_DIR unset, never by setting it to ~/.claude: some of its files are outside that folder.
export const defaultClaudeDir = (home = os.homedir()) => path.join(home, '.claude');

export const settingsFileOf = (dir) => path.join(dir, 'settings.json');

// Where claude writes a file for each of its processes: the default account, those in Settings, and those sessions still
// have although Settings no longer names them.
export const processDirs = ({ accounts = [], sessions = [] }, home = os.homedir()) => [
  ...new Set([defaultClaudeDir(home), ...accounts.map((a) => a.folder), ...sessions.map((s) => s.claudeDir).filter(Boolean)]),
].map((dir) => path.join(dir, 'sessions'));
