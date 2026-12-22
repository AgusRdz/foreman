import { execFile } from 'node:child_process';
import { isWsl } from '../wsl.js';

const CHECKS = {
  darwin: { file: '/usr/sbin/ioreg', args: ['-n', 'Root', '-d1'], locked: /"CGSSessionScreenIsLocked"\s*=\s*Yes/ },
  win32: { file: 'tasklist.exe', args: ['/FI', 'IMAGENAME eq LogonUI.exe', '/NH'], locked: /LogonUI\.exe/i },
};

// Whether the screen is locked. A system that cannot tell counts as unlocked.
export function screenLocked({ platform = isWsl() ? 'win32' : process.platform, run = execFile } = {}) {
  const check = CHECKS[platform];
  if (!check) return Promise.resolve(false);
  return new Promise((resolve) => {
    run(check.file, check.args, { windowsHide: true, timeout: 5000 }, (err, stdout) => resolve(!err && check.locked.test(stdout)));
  });
}
