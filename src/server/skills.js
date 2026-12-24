import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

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

// The skills an action's prompt can call as /name, in the user's own folder: only that folder, and only a plain name.
export function createSkills({ dir, platform = process.platform, run = launch }) {
  function fileOf(name) {
    if (typeof name !== 'string' || !NAME.test(name)) throw fail(400, 'a skill name is lowercase letters, digits and "-"');
    return path.join(dir, name, 'SKILL.md');
  }

  return {
    find(name) {
      const file = fileOf(name);
      return { name, file, exists: fs.existsSync(file) };
    },
    open(name) {
      const file = fileOf(name);
      if (!fs.existsSync(file)) throw fail(404, `there is no ${file}`);
      run(...opener(platform, file));
      return { name, file, exists: true };
    },
  };
}
