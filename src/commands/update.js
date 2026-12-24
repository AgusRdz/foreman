// foreman update [--check] [--force]: replaces this release with the latest one on GitHub, after checking that its
// SHA256SUMS is signed by the release key and that the archive matches it, and starts the server again if it was
// running. Only for the executable: a checkout updates with git.
import { execFile, spawn } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { startAgent, startUnit } from '../autostart.js';
import { foremanHome } from '../paths.js';
import { installDir, isBinary, packageManager, version } from '../runtime.js';
import { stopServer } from './stop.js';

export const LATEST = 'https://api.github.com/repos/AgusRdz/foreman/releases/latest';
const SUMS = 'SHA256SUMS';
const SIGNATURE = 'SHA256SUMS.sig';
const STAGING = '.update';

// The public halves of the keys that may sign SHA256SUMS, as 32 raw Ed25519 bytes in hex. More than one lets a new key
// take over: releases signed with it are accepted before the old one is dropped.
export const RELEASE_KEYS = ['9d36588e47bfbc29d166714d94ed6469c6647fb6dc14e460d52f04c46a227564'];
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex');

// Whether signature, in hex, is one of keys' Ed25519 signature of message.
export function signedBy(message, signature, keys = RELEASE_KEYS) {
  const sig = Buffer.from(String(signature).trim(), 'hex');
  return keys.some((hex) => {
    try {
      return verify(null, message, createPublicKey({ key: Buffer.concat([ED25519_SPKI, Buffer.from(hex, 'hex')]), format: 'der', type: 'spki' }), sig);
    } catch {
      return false;
    }
  });
}

export const assetName = (platform = process.platform, arch = process.arch) => `foreman-${platform}-${arch}.tar.gz`;
const exeName = (platform = process.platform) => (platform === 'win32' ? 'foreman.exe' : 'foreman');

const parts = (v) => String(v).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);

// Whether tag names a later x.y.z than current; a leading v is ignored.
export function isNewer(tag, current) {
  const [a, b] = [parts(tag), parts(current)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// The hash SHA256SUMS lists for a file, in the "<hash>  <name>" form sha256sum writes.
export function listedHash(sums, name) {
  const line = sums.split(/\r?\n/).map((l) => l.trim().split(/\s+\*?/)).find(([, file]) => file === name);
  return line?.[0]?.toLowerCase() ?? null;
}

async function download(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'user-agent': 'foreman-update' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`download failed (${res.status}): ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

const untar = promisify(execFile);
// tar ships with macOS, Linux and Windows 10 and later.
const extract = (archive, into) => untar('tar', ['-xzf', archive, '-C', into, '--strip-components=1']);

// Each top-level entry of the new release takes the place of the old one. A running executable can be renamed but not
// always deleted, so the old files are moved aside first and removed after, as far as the system allows.
function swap(from, into, aside) {
  fs.mkdirSync(aside, { recursive: true });
  const moved = [];
  try {
    for (const entry of fs.readdirSync(from)) {
      const target = path.join(into, entry);
      if (fs.existsSync(target)) {
        fs.renameSync(target, path.join(aside, entry));
        moved.push(entry);
      }
      fs.renameSync(path.join(from, entry), target);
    }
  } catch (err) {
    for (const entry of moved) {
      fs.rmSync(path.join(into, entry), { recursive: true, force: true });
      fs.renameSync(path.join(aside, entry), path.join(into, entry));
    }
    throw err;
  }
}

// The server comes back through its launch agent on macOS or its user service on Linux, so they go on restarting it
// after a failure; otherwise,
// or when launchd will not, detached, writing where autostart's would.
async function startServer(exe, home, { platform = process.platform, viaAgent = startAgent, viaUnit = startUnit } = {}) {
  if (platform === 'darwin' && (await viaAgent())) return;
  if (platform === 'linux' && (await viaUnit())) return;
  const out = fs.openSync(path.join(home, 'server.out.log'), 'a');
  const err = fs.openSync(path.join(home, 'server.err.log'), 'a');
  spawn(exe, ['start'], { detached: true, stdio: ['ignore', out, err], windowsHide: true }).unref();
}

export async function update(args, {
  binary = isBinary, manager = packageManager, current = version, dir = installDir, latest = LATEST, fetchImpl = fetch, platform = process.platform, arch = process.arch,
  stop = stopServer, start = startServer, home = foremanHome(), log = console.log, keys = RELEASE_KEYS,
} = {}) {
  if (!binary) {
    log('This foreman runs from a checkout under Node: update it with git pull and npm install.');
    return 1;
  }
  const res = await fetchImpl(latest, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'foreman-update' } });
  if (res.status === 404) throw new Error('no release of foreman has been published yet');
  if (!res.ok) throw new Error(`could not read the latest release (${res.status})`);
  const release = await res.json();
  const tag = String(release.tag_name ?? '');
  if (!isNewer(tag, current) && !args.includes('--force')) {
    log(`foreman ${current} is the latest version.`);
    return 0;
  }
  if (args.includes('--check')) {
    log(`foreman ${tag} is available (this is ${current}). Run ${manager ? manager.command : 'foreman update'} to install it.`);
    return 0;
  }
  if (manager) {
    log(`foreman was installed with ${manager.name}, which updates it: ${manager.command}`);
    return 1;
  }
  const name = assetName(platform, arch);
  const url = (file) => release.assets?.find((a) => a.name === file)?.browser_download_url;
  if (!url(name) || !url(SUMS) || !url(SIGNATURE)) throw new Error(`release ${tag} has no ${name} with its signed ${SUMS}`);

  log(`Downloading foreman ${tag}…`);
  const [archive, sums, signature] = await Promise.all([name, SUMS, SIGNATURE].map((file) => download(url(file), fetchImpl)));
  if (!signedBy(sums, signature.toString('utf8'), keys)) throw new Error(`${SUMS} of ${tag} is not signed by the foreman release key; nothing was changed`);
  const expected = listedHash(sums.toString('utf8'), name);
  const actual = createHash('sha256').update(archive).digest('hex');
  if (!expected || expected !== actual) throw new Error(`${name} does not match its SHA-256 in ${SUMS}; nothing was changed`);

  const staging = path.join(dir, STAGING);
  fs.rmSync(staging, { recursive: true, force: true });
  const fresh = path.join(staging, 'new');
  fs.mkdirSync(fresh, { recursive: true });
  const file = path.join(staging, name);
  fs.writeFileSync(file, archive);
  await extract(file, fresh);
  if (!fs.existsSync(path.join(fresh, exeName(platform)))) throw new Error(`${name} holds no ${exeName(platform)}; nothing was changed`);

  // A server stopped for the swap comes back whatever happens, on the new release or, when the swap failed, the old one.
  const wasRunning = await stop(home);
  try {
    swap(fresh, dir, path.join(staging, 'old'));
  } finally {
    if (wasRunning) await start(path.join(dir, exeName(platform)), home);
  }
  try {
    fs.rmSync(staging, { recursive: true, force: true });
  } catch {
    // a file still in use stays until the next update clears the folder
  }
  log(`foreman ${tag} is installed in ${dir}.`);
  if (wasRunning) log('The server was started again. The pty-host keeps the earlier version, and its sessions, until foreman stop --all.');
  return 0;
}

export { startServer };
export const run = (args) => update(args);
