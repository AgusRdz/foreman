import { execFile } from 'node:child_process';
import { resolveExecutable } from '../resolve.js';

const MAX_OUTPUT = 16 * 1024 * 1024;
const MESSAGE_MAX = 300;

const firstLine = (text) => String(text ?? '').split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, MESSAGE_MAX);

const BATCH_FILE = /\.(?:cmd|bat)$/i;

// FOREMAN_IGNORE keeps a claude started here from listing itself as a session. Runs a CLI with no shell. Every failure comes back as an Error whose message is fit to show on the page. Windows will
// not start a batch file such as npm's claude.cmd without one, so batchViaShell lets those through; only for fixed arguments.
// env is asked on each run, since it may depend on the settings.
export function createRunner({ resolve = resolveExecutable, timeoutMs = 30_000, batchViaShell = false, env = () => process.env } = {}) {
  return (name, args) => new Promise((resolvePromise, reject) => {
    const file = resolve(name);
    if (!file) return reject(new Error(`${name} was not found on PATH`));
    return execFile(file, args, {
      timeout: timeoutMs, maxBuffer: MAX_OUTPUT, windowsHide: true, encoding: 'utf8', shell: batchViaShell && BATCH_FILE.test(file),
      env: { ...env(), NO_COLOR: '1', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', FOREMAN_IGNORE: '1' },
    }, (err, stdout, stderr) => {
      if (!err) return resolvePromise(stdout);
      if (err.killed) return reject(new Error(`${name} timed out after ${timeoutMs / 1000}s`));
      const detail = firstLine(stderr);
      return reject(new Error(detail ? `${name} failed: ${detail}` : `${name} failed with exit code ${err.code}`));
    });
  });
}
