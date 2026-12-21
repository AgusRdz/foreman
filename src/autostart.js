import fs from 'node:fs';
import path from 'node:path';

const FILE_NAME = 'foreman.vbs';

export const startupDir = (env = process.env) => (env.APPDATA ? path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup') : null);

export const autostartFile = (dir) => path.join(dir, FILE_NAME);

// A VBScript string doubles its quotes. The command is wrapped in one more pair because cmd /c strips the outer quotes of a
// line that starts with one, which would otherwise break a quoted path with a space.
export function vbsScript({ node, script, home }) {
  const command = `cmd /c ""${node}" "${script}" >>"${path.win32.join(home, 'server.out.log')}" 2>>"${path.win32.join(home, 'server.err.log')}""`;
  return ['Set shell = CreateObject("WScript.Shell")', `shell.Run "${command.replaceAll('"', '""')}", 0, False`, ''].join('\r\n');
}

// UTF-16 with a byte-order mark is how wscript reads a script whose paths hold characters outside the ANSI page.
const encode = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

export function installAutostart({ dir, node, script, home }) {
  const file = autostartFile(dir);
  const bytes = encode(vbsScript({ node, script, home }));
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  let current = null;
  try {
    current = fs.readFileSync(file);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (current?.equals(bytes)) return { changed: false, file };
  fs.writeFileSync(file, bytes);
  return { changed: true, file };
}

export function uninstallAutostart({ dir }) {
  const file = autostartFile(dir);
  const present = fs.existsSync(file);
  fs.rmSync(file, { force: true });
  return { removed: present, file };
}

export const autostartInstalled = (dir) => fs.existsSync(autostartFile(dir));
