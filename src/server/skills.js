import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ACCOUNT, folderOf } from '../accounts.js';

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const fail = (status, message) => Object.assign(new Error(message), { status });

// The editor the system gives text files; on Windows, what explorer opens a .md with.
const OPENERS = { darwin: (file) => ['open', ['-t', file]], win32: (file) => ['explorer.exe', [file]] };
const opener = (platform, file) => (OPENERS[platform] ?? ((f) => ['xdg-open', [f]]))(file);

function launch(command, args) {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

// The skills an action's prompt can call as /name, in the user's own folder, that of the account it runs with: only that
// folder, and only a plain name. getAccounts are those in Settings; dir is the folder of the default one.
export function createSkills({ dir, getAccounts = () => [], platform = process.platform, run = launch }) {
  function folderFor(account) {
    if (!account || account === DEFAULT_ACCOUNT) return dir;
    const folder = folderOf(getAccounts(), account);
    if (!folder) throw fail(400, `there is no account ${account} in the saved settings`);
    return path.join(folder, 'skills');
  }

  function fileOf(name, account) {
    if (typeof name !== 'string' || !NAME.test(name)) throw fail(400, 'a skill name is lowercase letters, digits and "-"');
    return path.join(folderFor(account), name, 'SKILL.md');
  }

  return {
    find(name, account) {
      const file = fileOf(name, account);
      return { name, file, exists: fs.existsSync(file) };
    },
    open(name, account) {
      const file = fileOf(name, account);
      if (!fs.existsSync(file)) throw fail(404, `there is no ${file}`);
      run(...opener(platform, file));
      return { name, file, exists: true };
    },
  };
}
