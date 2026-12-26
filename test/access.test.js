import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browserCommand } from '../src/browser.js';
import { run } from '../src/commands/open.js';
import { ensurePageKey, keepPrivate, keyHeader } from '../src/paths.js';
import { createAccess } from '../src/server/access.js';

test('a code is too old after two minutes, and signing an address with a query keeps the query', () => {
  let now = 0;
  const access = createAccess({ key: 'k', openBrowser: async () => true, now: () => now });
  const [kept, late] = [access.newCode(), access.newCode()];
  now = 119_000;
  assert.equal(access.redeem(kept), 'k');
  now = 120_000;
  assert.throws(() => access.redeem(late), { status: 403 });
  assert.match(access.sign('/a?b=c'), /^\/a\?b=c&sig=[0-9a-f]{64}$/);
  assert.equal(access.isSigned(access.sign('/a?b=c')), true);
  assert.equal(access.isSigned('/a?b=c'), false);
});

test('a browser that does not open is said so', async () => {
  const access = createAccess({ key: 'k', openBrowser: async () => false });
  await assert.rejects(access.open('127.0.0.1:1'), { status: 502 });
});

test('the page key and the folder it is in are for this user only, also a folder that was open to others', { skip: process.platform === 'win32' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-key-'));
  assert.deepEqual(keyHeader(home), {});
  fs.chmodSync(home, 0o755);
  keepPrivate(home);
  const key = ensurePageKey(home);
  assert.equal(fs.statSync(home).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(home, 'page.key')).mode & 0o777, 0o600);
  assert.deepEqual(keyHeader(home), { 'x-foreman-key': key });
});

test('the link opens with what each system has', () => {
  const url = 'http://127.0.0.1:7430/#unlock=a';
  assert.deepEqual(browserCommand(url, { platform: 'darwin', wsl: false }), ['open', [url]]);
  assert.deepEqual(browserCommand(url, { platform: 'win32', wsl: false }), ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]);
  assert.deepEqual(browserCommand(url, { platform: 'linux', wsl: true })[0], 'rundll32.exe');
  assert.deepEqual(browserCommand(url, { platform: 'linux', wsl: false }), ['xdg-open', [url]]);
});

test('foreman open says that foreman is not running', async () => {
  const said = [];
  assert.equal(await run([], { port: 1, headers: {}, log: (line) => said.push(line) }), 1);
  assert.match(said[0], /not running/);
});
