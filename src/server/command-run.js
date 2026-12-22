import { execFile, spawn as nodeSpawn } from 'node:child_process';
import { withoutApiKeys } from './launch.js';

export const COMMAND_TIMEOUT_MS = 30 * 60_000;
export const OUTPUT_MAX_BYTES = 256 * 1024;

// The shell would leave its children running, so the whole tree goes: taskkill on Windows, the process group elsewhere.
function killTree(child) {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

// The command is typed by the user in their own settings, so it goes through their shell. Output past maxBytes is dropped.
export function runShell({ command, cwd, timeoutMs, maxBytes, spawn = nodeSpawn }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { cwd, env: withoutApiKeys(process.env), shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let size = 0;
    let truncated = false;
    let timedOut = false;
    const take = (data) => {
      const room = maxBytes - size;
      if (data.length > room) truncated = true;
      const kept = data.subarray(0, Math.max(room, 0));
      chunks.push(kept);
      size += kept.length;
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, truncated, output: Buffer.concat(chunks).toString('utf8') });
    });
  });
}
