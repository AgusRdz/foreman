import { spawn } from 'node:child_process';
import { resolveExecutable } from './server/resolve.js';
import { isWsl } from './wsl.js';

// An opener that is still running by then has not failed: xdg-open can stay for as long as the browser does.
const FAILS_WITHIN_MS = 1500;

export function browserCommand(url, { platform = process.platform, wsl = isWsl() } = {}) {
  if (platform === 'darwin') return ['open', [url]];
  if (platform === 'win32' || wsl) return ['rundll32.exe', ['url.dll,FileProtocolHandler', url]];
  return ['xdg-open', [url]];
}

// Opens url in the browser of this computer's user; false when it could not.
export function openBrowser(url, { command = browserCommand(url), resolve = resolveExecutable, run = spawn } = {}) {
  const file = resolve(command[0]);
  if (!file) return Promise.resolve(false);
  return new Promise((done) => {
    const child = run(file, command[1], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => done(false));
    child.on('exit', (code) => done(code === 0));
    child.unref();
    setTimeout(() => done(true), FAILS_WITHIN_MS);
  });
}
