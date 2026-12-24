import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LATEST, isNewer } from '../commands/update.js';

const EVERY_MS = 12 * 60 * 60 * 1000;
const FIRST_MS = 60 * 1000;

// Asks GitHub for the latest release a minute after the server starts and every 12 hours, while Settings leaves it on.
// The request is a plain read of the public release, with no account and nothing about this machine. Installing is
// foreman update itself, started on its own: it stops this server, swaps the release and starts the new one.
export function createUpdateWatch({
  current, binary, exe, home, manager = null, enabled = () => true, fetchImpl = fetch, run = spawn, now = Date.now, every = EVERY_MS, first = FIRST_MS,
}) {
  let state = {
    current, latest: null, available: false, url: null, checkedAt: null, problem: null, canInstall: binary && !manager, manager, installing: false,
  };
  let timer = null;

  async function check() {
    try {
      const res = await fetchImpl(LATEST, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'foreman-update' }, signal: AbortSignal.timeout(15000) });
      if (res.status === 404) {
        state = { ...state, latest: null, available: false, problem: null, checkedAt: new Date(now()).toISOString() };
        return state;
      }
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const release = await res.json();
      const tag = String(release.tag_name ?? '');
      state = { ...state, latest: tag.replace(/^v/, ''), available: isNewer(tag, current), url: release.html_url ?? null, problem: null, checkedAt: new Date(now()).toISOString() };
    } catch (err) {
      state = { ...state, problem: `could not check for updates: ${err.message}`, checkedAt: new Date(now()).toISOString() };
    }
    return state;
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (enabled()) await check();
      schedule(every);
    }, delay);
    timer.unref?.();
  }

  return {
    status: () => state,
    check,
    start: () => schedule(first),
    stop: () => clearTimeout(timer),
    install() {
      if (!binary) throw Object.assign(new Error('this foreman runs from a checkout: update it with git pull and npm install'), { status: 409 });
      if (manager) throw Object.assign(new Error(`foreman was installed with ${manager.name}: ${manager.command}`), { status: 409 });
      if (!state.available) throw Object.assign(new Error('foreman is up to date'), { status: 409 });
      if (state.installing) return state;
      const log = fs.openSync(path.join(home, 'update.log'), 'a');
      const child = run(exe, ['update'], { detached: true, stdio: ['ignore', log, log], windowsHide: true });
      child.unref();
      // A good update stops this server before it ends; one that ends while this server still runs has failed.
      const failed = (why) => { state = { ...state, installing: false, problem: `The update failed (${why}); ${path.join(home, 'update.log')} says why.` }; };
      child.on?.('exit', (code) => { if (code !== 0) failed(`exit code ${code}`); });
      child.on?.('error', (err) => failed(err.message));
      state = { ...state, installing: true, problem: null };
      return state;
    },
  };
}
