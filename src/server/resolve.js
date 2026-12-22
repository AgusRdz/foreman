import fs from 'node:fs';
import path from 'node:path';
import { isWindowsDir, isWsl } from '../wsl.js';

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

// Windows keeps the variable as Path, and an extensionless shim such as npm's cannot be started, so only PATHEXT
// matches count there; unix looks the bare name up.
export function resolveExecutable(name, { env = process.env, platform = process.platform, wsl = isWsl(), exists = isFile } = {}) {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const get = (key) => env[Object.keys(env).find((k) => k.toLowerCase() === key.toLowerCase())];
  const dirs = (get('PATH') ?? '').split(win ? ';' : ':').filter((dir) => dir && (!wsl || name.endsWith('.exe') || !isWindowsDir(dir)));
  const exts = win ? (get('PATHEXT') || DEFAULT_PATHEXT).split(';').filter(Boolean) : [''];
  const named = win && exts.some((e) => name.toLowerCase().endsWith(e.toLowerCase()));
  for (const dir of dirs) {
    for (const ext of named ? [''] : exts) {
      const candidate = p.join(dir, name + ext);
      if (exists(candidate)) return candidate;
    }
  }
  return null;
}
