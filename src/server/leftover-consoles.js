import { execFile } from 'node:child_process';

export const CONSOLE_CLEANUP_MS = 30 * 60_000;
// The console starts just before the program it is for.
const NEAR_MS = 5000;

// The pty-host is the parent of any session that is open. One look answers for all, so the two lists cannot disagree.
const childrenOfHostOf = (pid) => new Promise((resolve, reject) => {
  const script = `$ErrorActionPreference = 'Stop'
$ptyHost = (Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').ParentProcessId
if (-not $ptyHost) { throw 'the pty-host was not found' }
ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$ptyHost" | ForEach-Object {
  @{ pid = $_.ProcessId; name = $_.Name; headless = [string]$_.CommandLine -match ' --headless '; at = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }
})`;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30_000 }, (err, stdout, stderr) => {
    if (err) return reject(new Error(stderr.trim().split('\n')[0] || err.message));
    try {
      return resolve(JSON.parse(stdout));
    } catch (parseError) {
      return reject(parseError);
    }
  });
});

// node-pty never closes the console of a program that ends by itself, so one conhost.exe stays behind for each finished
// session. This closes those seen without a session twice in a row, which leaves a program Claude started time to end.
export function createConsoleCleanup({ livePids, childrenOfHost = childrenOfHostOf, kill = process.kill, platform = process.platform, report }) {
  const keyOf = (c) => `${c.pid}@${c.at}`;
  let seen = new Set();
  let told = null;

  async function leftovers() {
    const live = await livePids();
    if (!live.length) return [];
    const children = await childrenOfHost(live[0]);
    const consoles = children.filter((c) => c.name === 'conhost.exe' && c.headless);
    const programs = children.filter((c) => c.name !== 'conhost.exe');
    const near = (a, b) => Math.abs(a.at - b.at) < NEAR_MS;
    const known = live.every((pid) => programs.some((p) => p.pid === pid)) && programs.every((p) => consoles.some((c) => near(c, p)));
    return known ? consoles.filter((c) => !programs.some((p) => near(c, p))) : [];
  }

  return async function cleanup() {
    if (platform !== 'win32') return;
    let found = [];
    try {
      found = await leftovers();
      told = null;
    } catch (err) {
      if (told !== err.message) report(err);
      told = err.message;
    }
    for (const c of found.filter((one) => seen.has(keyOf(one)))) {
      try {
        kill(c.pid);
      } catch (err) {
        if (err.code !== 'ESRCH') report(err);
      }
    }
    seen = new Set(found.map(keyOf));
  };
}
