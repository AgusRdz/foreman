import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { assetName, isNewer, listedHash, signedBy, update } from '../src/commands/update.js';

// A release key for these tests, and another that is not it.
const keyPair = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { privateKey, hex: publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('hex') };
};
const KEY = keyPair();
const OTHER = keyPair();
const signature = (text, key = KEY) => sign(null, Buffer.from(text), key.privateKey).toString('hex');

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `foreman-${name}-`));
const NAME = assetName('linux', 'x64');

test('a release is newer only by a later x.y.z, with or without a leading v', () => {
  assert.equal(isNewer('v0.2.0', '0.1.9'), true);
  assert.equal(isNewer('0.10.0', '0.9.0'), true);
  assert.equal(isNewer('v1.0.0', '1.0.0'), false);
  assert.equal(isNewer('v0.9.9', '1.0.0'), false);
  assert.equal(isNewer('v1.0.1-beta', '1.0.0'), true);
  assert.equal(isNewer('', '0.1.0'), false);
});

test('the hash of a file is read from SHA256SUMS in either of the forms sha256sum writes', () => {
  const sums = `AB12  ${NAME}\ncd34 *foreman-darwin-arm64.tar.gz\n`;
  assert.equal(listedHash(sums, NAME), 'ab12');
  assert.equal(listedHash(sums, 'foreman-darwin-arm64.tar.gz'), 'cd34');
  assert.equal(listedHash(sums, 'other.tar.gz'), null);
});

// A release as GitHub serves it: the latest one's JSON, its archive, its SHA256SUMS and their signature.
async function release({ tag = 'v0.2.0', files = { foreman: 'new binary', 'public/app.js': 'new page' }, sums, signedWith = KEY, unsigned = false } = {}) {
  const work = tmp('release');
  const top = path.join(work, 'foreman-linux-x64');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(top, file)), { recursive: true });
    fs.writeFileSync(path.join(top, file), text);
  }
  execFileSync('tar', ['-czf', path.join(work, NAME), '-C', work, 'foreman-linux-x64']);
  const archive = fs.readFileSync(path.join(work, NAME));
  const hash = createHash('sha256').update(archive).digest('hex');
  const listed = sums ?? `${hash}  ${NAME}\n`;
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === '/latest') return res.end(JSON.stringify({ tag_name: tag, assets: [{ name: NAME, browser_download_url: `${base}/a` }, { name: 'SHA256SUMS', browser_download_url: `${base}/s` }, ...(unsigned ? [] : [{ name: 'SHA256SUMS.sig', browser_download_url: `${base}/g` }])] }));
    if (req.url === '/a') return res.end(archive);
    if (req.url === '/s') return res.end(listed);
    if (req.url === '/g') return res.end(signature(listed, signedWith));
    res.statusCode = 404;
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { latest: `http://127.0.0.1:${server.address().port}/latest`, close: () => server.close() };
}

function installed() {
  const dir = tmp('install');
  fs.writeFileSync(path.join(dir, 'foreman'), 'old binary');
  fs.mkdirSync(path.join(dir, 'public'));
  fs.writeFileSync(path.join(dir, 'public', 'app.js'), 'old page');
  return dir;
}

function options(rel, dir, extra = {}) {
  const calls = [];
  const lines = [];
  return {
    calls, lines,
    opts: {
      binary: true, current: '0.1.0', dir, latest: rel.latest, platform: 'linux', arch: 'x64', home: dir, keys: [KEY.hex],
      stop: async () => { calls.push('stop'); return true; }, start: (exe) => calls.push(['start', exe]), log: (line) => lines.push(line), ...extra,
    },
  };
}

test('update replaces the release, clears its staging folder, and starts the server again when it was running', async () => {
  const rel = await release();
  const dir = installed();
  const { calls, lines, opts } = options(rel, dir);
  assert.equal(await update([], opts), 0);
  assert.equal(fs.readFileSync(path.join(dir, 'foreman'), 'utf8'), 'new binary');
  assert.equal(fs.readFileSync(path.join(dir, 'public', 'app.js'), 'utf8'), 'new page');
  assert.ok(!fs.existsSync(path.join(dir, '.update')));
  assert.deepEqual(calls, ['stop', ['start', path.join(dir, 'foreman')]]);
  assert.match(lines.join('\n'), /v0\.2\.0 is installed/);
  rel.close();
});

test('a server that was not running is not started', async () => {
  const rel = await release();
  const dir = installed();
  const { calls, opts } = options(rel, dir, { stop: async () => false });
  await update([], opts);
  assert.deepEqual(calls, []);
  rel.close();
});

test('nothing changes when the latest release is not newer, and --check only tells', async () => {
  const same = await release({ tag: 'v0.1.0' });
  const dir = installed();
  const a = options(same, dir);
  assert.equal(await update([], a.opts), 0);
  assert.match(a.lines[0], /0\.1\.0 is the latest/);
  same.close();
  const newer = await release();
  const b = options(newer, dir);
  assert.equal(await update(['--check'], b.opts), 0);
  assert.match(b.lines[0], /v0\.2\.0 is available/);
  assert.equal(fs.readFileSync(path.join(dir, 'foreman'), 'utf8'), 'old binary');
  assert.deepEqual([...a.calls, ...b.calls], []);
  newer.close();
});

test('an archive that does not match its SHA-256, or holds no executable, changes nothing and stops no server', async () => {
  const bad = await release({ sums: `${'0'.repeat(64)}  ${NAME}\n` });
  const dir = installed();
  const a = options(bad, dir);
  await assert.rejects(update([], a.opts), /does not match its SHA-256/);
  bad.close();
  const empty = await release({ files: { 'public/app.js': 'new page' } });
  const b = options(empty, dir);
  await assert.rejects(update([], b.opts), /holds no foreman/);
  empty.close();
  assert.equal(fs.readFileSync(path.join(dir, 'foreman'), 'utf8'), 'old binary');
  assert.equal(fs.readFileSync(path.join(dir, 'public', 'app.js'), 'utf8'), 'old page');
  assert.deepEqual([...a.calls, ...b.calls], []);
});

test('a release without this platform\'s archive is refused, a checkout is told to use git, and no release at all is said plainly', async () => {
  const rel = await release();
  const dir = installed();
  const a = options(rel, dir, { platform: 'darwin', arch: 'arm64' });
  await assert.rejects(update([], a.opts), /has no foreman-darwin-arm64\.tar\.gz/);
  const b = options(rel, dir, { binary: false });
  assert.equal(await update([], b.opts), 1);
  assert.match(b.lines[0], /git pull/);
  await assert.rejects(update([], options(rel, dir, { latest: rel.latest.replace('/latest', '/none') }).opts), /no release of foreman has been published yet/);
  rel.close();
});

test('a signature is accepted only from one of the release keys, over exactly the text it signed', () => {
  const text = `${'a'.repeat(64)}  ${NAME}\n`;
  assert.equal(signedBy(text, signature(text), [KEY.hex]), true);
  assert.equal(signedBy(Buffer.from(text), `${signature(text)}\n`, [OTHER.hex, KEY.hex]), true);
  assert.equal(signedBy(text, signature(text, OTHER), [KEY.hex]), false);
  assert.equal(signedBy(`${text} `, signature(text), [KEY.hex]), false);
  assert.equal(signedBy(text, 'not hex at all', [KEY.hex]), false);
  assert.equal(signedBy(text, signature(text), ['zz']), false);
  assert.equal(signedBy(text, signature(text), []), false);
});

test('a SHA256SUMS signed by another key, or not signed, changes nothing and stops no server', async () => {
  const forged = await release({ signedWith: OTHER });
  const dir = installed();
  const a = options(forged, dir);
  await assert.rejects(update([], a.opts), /not signed by the foreman release key; nothing was changed/);
  forged.close();
  const bare = await release({ unsigned: true });
  const b = options(bare, dir);
  await assert.rejects(update([], b.opts), /has no foreman-linux-x64\.tar\.gz with its signed SHA256SUMS/);
  bare.close();
  assert.equal(fs.readFileSync(path.join(dir, 'foreman'), 'utf8'), 'old binary');
  assert.deepEqual([...a.calls, ...b.calls], []);
});

test('on macOS the server comes back through launchd when the agent takes it, and detached otherwise', async () => {
  const { startServer } = await import('../src/commands/update.js');
  let asked = 0;
  await startServer('/nowhere/foreman', '/nowhere', { platform: 'darwin', viaAgent: async () => { asked += 1; return true; } });
  assert.equal(asked, 1);
});

test('an install by a package manager is left to it: update says how, and check names its command', async () => {
  const { update } = await import('../src/commands/update.js');
  const logs = [];
  const manager = { name: 'Homebrew', command: 'brew upgrade agusrdz/foreman/foreman' };
  const fetchImpl = async () => new Response(JSON.stringify({ tag_name: 'v9.9.9', assets: [] }));
  assert.equal(await update([], { binary: true, manager, current: '0.9.6', fetchImpl, log: (m) => logs.push(m) }), 1);
  assert.equal(await update(['--check'], { binary: true, manager, current: '0.9.6', fetchImpl, log: (m) => logs.push(m) }), 0);
  assert.deepEqual(logs, ['foreman was installed with Homebrew, which updates it: brew upgrade agusrdz/foreman/foreman', 'foreman v9.9.9 is available (this is 0.9.6). Run brew upgrade agusrdz/foreman/foreman to install it.']);
});
