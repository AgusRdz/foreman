import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { resolveExecutable } from './resolve.js';

const TIMEOUT_MS = 20_000;
const MESSAGE_MAX = 300;
// Where it is when it is not on PATH, which a server started at logon may have a short one of.
const PLACES = {
  darwin: ['/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'],
  linux: ['/usr/bin/tailscale', '/usr/local/bin/tailscale'],
  win32: ['C:\\Program Files\\Tailscale\\tailscale.exe'],
};

const problem = (message, url) => Object.assign(new Error(message), { url });
const firstLine = (text) => text.split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, MESSAGE_MAX);

const findTailscale = () => resolveExecutable('tailscale') ?? (PLACES[process.platform] ?? []).find((file) => fs.existsSync(file)) ?? null;

// What it printed comes back also when it was stopped for taking too long: with Serve not allowed yet, it prints the
// address to allow it at and waits. The app of the Mac opens its window unless it is told it is the command.
const execute = (file, args) => new Promise((resolve) => {
  execFile(file, args, { timeout: TIMEOUT_MS, windowsHide: true, encoding: 'utf8', env: { ...process.env, TAILSCALE_BE_CLI: '1' } }, (err, stdout, stderr) => resolve({ ok: !err, stdout, stderr }));
});

export function createTailscale({ find = findTailscale, exec = execute } = {}) {
  async function run(...args) {
    const file = find();
    if (!file) throw problem('Tailscale is not installed on this computer. Install it, sign in, and try again.', 'https://tailscale.com/download');
    const { ok, stdout, stderr } = await exec(file, args);
    if (ok) return stdout;
    const printed = `${stdout}\n${stderr}`;
    const consent = /https:\/\/login\.tailscale\.com\/\S+/.exec(printed)?.[0];
    if (consent) throw problem('Tailscale asks you to allow Serve in your network first. Allow it, and try again.', consent);
    if (/access denied|operator/i.test(printed)) throw problem('Tailscale does not let your user change this. Run sudo tailscale set --operator=$USER once, and try again.');
    throw problem(`Tailscale says: ${firstLine(stderr) ?? firstLine(stdout) ?? 'nothing, and did not finish'}`);
  }
  const json = async (...args) => JSON.parse(await run(...args)) ?? {};

  return {
    // The name of this computer in the private network, or what keeps it from having an address there.
    async name() {
      const { BackendState: state, Self: self, CertDomains: domains } = await json('status', '--json');
      if (state === 'NeedsLogin') throw problem('Sign in to Tailscale on this computer, and try again.');
      if (state === 'NeedsMachineAuth') throw problem('This computer waits for approval in your Tailscale network.', 'https://login.tailscale.com/admin/machines');
      if (state !== 'Running') throw problem('Tailscale is off on this computer. Connect it, and try again.');
      const name = (self?.DNSName ?? '').replace(/\.$/, '').toLowerCase();
      if (!name || !domains?.includes(name)) throw problem('Turn on MagicDNS and HTTPS Certificates in your Tailscale network, and try again.', 'https://login.tailscale.com/admin/dns');
      return name;
    },
    serving: () => json('serve', 'status', '--json'),
    serve: (port, target) => run('serve', '--bg', `--https=${port}`, target),
    stop: (port) => run('serve', `--https=${port}`, 'off'),
  };
}
