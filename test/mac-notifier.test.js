import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NOTIFIER_SWIFT, createMacNotifier, notifierPlist } from '../src/server/mac-notifier.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-notifier-'));

// Stands in for the tools: swiftc leaves an executable, plutil answers each app's address from a table.
function tools(addresses = {}) {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === 'xcrun') fs.writeFileSync(args[args.indexOf('-o') + 1], '');
    if (cmd === 'plutil') {
      const plist = args[args.length - 1];
      const app = path.dirname(path.dirname(plist));
      if (!(app in addresses)) throw new Error('no such key');
      return { stdout: `${addresses[app]}\n` };
    }
    return { stdout: '' };
  };
  return { calls, run };
}

test('the notifier is an app named foreman, kept out of the Dock, and the Swift asks permission and opens the link', () => {
  const plist = notifierPlist();
  for (const line of ['<key>CFBundleIdentifier</key><string>dev.foreman.notifier</string>', '<key>CFBundleName</key><string>foreman</string>', '<key>LSUIElement</key><true/>']) assert.ok(plist.includes(line), line);
  for (const piece of ['requestAuthorization', 'didReceive response', 'withApplicationAt', 'NSWorkspace.shared.open(url)']) assert.ok(NOTIFIER_SWIFT.includes(piece), piece);
});

test('the first notification builds, signs and registers the notifier once, then each one opens it with its text', async () => {
  const home = tmp();
  const { calls, run } = tools();
  const mac = createMacNotifier({ home, origin: 'http://127.0.0.1:7430/', appsDir: path.join(home, 'none'), run });
  await Promise.all([mac.notify({ title: 'web-app needs you', body: 'Allow\nthis?', url: 'http://127.0.0.1:7430/#session=1' }), mac.notify({ title: 't', body: 'b', url: 'u' })]);
  const tool = (name) => calls.filter((c) => c[0] === name || c[0].endsWith(`/${name}`));
  assert.equal(tool('xcrun').length, 1, 'built once for both');
  assert.equal(tool('codesign').length, 1);
  assert.equal(tool('lsregister').length, 1);
  assert.deepEqual(tool('open')[0], ['open', '-n', '-g', mac.app, '--args', 'web-app needs you', 'Allow this?', 'http://127.0.0.1:7430/#session=1', '']);
  assert.ok(fs.existsSync(path.join(mac.app, 'Contents', 'Info.plist')));
  calls.length = 0;
  await mac.notify({ title: 't', body: 'b', url: 'u' });
  assert.equal(tool('xcrun').length, 0, 'not built again');
});

test('a click goes to the foreman app installed from the browser, found by its address', async () => {
  const home = tmp();
  const apps = path.join(home, 'Applications');
  const mine = path.join(apps, 'Edge Apps.localized', 'foreman.app');
  const other = path.join(apps, 'Chrome Apps.localized', 'Mail.app');
  for (const app of [mine, other]) fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  const { calls, run } = tools({ [mine]: 'http://127.0.0.1:7430/', [other]: 'https://mail.example.test/' });
  const mac = createMacNotifier({ home, origin: 'http://127.0.0.1:7430/', appsDir: apps, run });
  assert.equal(await mac.installedApp(), mine);
  for (const url of ['http://127.0.0.1:7430/', 'https://github.com/octo/widgets/pull/1']) await mac.notify({ title: 't', body: 'b', url });
  assert.deepEqual(calls.filter((c) => c[0] === 'open').map((c) => c.at(-1)), [mine, ''], 'a link to elsewhere opens in the browser');
  const elsewhere = createMacNotifier({ home, origin: 'http://127.0.0.1:7999/', appsDir: apps, run });
  assert.equal(await elsewhere.installedApp(), '');
});

test('a failed build is not remembered as built, so the next notification tries again', async () => {
  const home = tmp();
  let fail = true;
  const run = async (cmd, args) => {
    if (cmd === 'xcrun') {
      if (fail) throw new Error('xcrun: error: invalid active developer path');
      fs.writeFileSync(args[args.indexOf('-o') + 1], '');
    }
    return { stdout: '' };
  };
  const mac = createMacNotifier({ home, origin: 'http://127.0.0.1:7430/', appsDir: path.join(home, 'none'), run });
  await assert.rejects(mac.notify({ title: 't', body: 'b', url: 'u' }), /developer path/);
  fail = false;
  await mac.notify({ title: 't', body: 'b', url: 'u' });
  assert.equal(fs.readFileSync(path.join(home, 'notifier', 'version'), 'utf8'), '2');
});
