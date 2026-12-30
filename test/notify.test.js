import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNotifier, notifyCommand } from '../src/server/notify.js';

const session = { id: 'abc', title: 'Fix "it"; $(rm)', asks: 'x'.repeat(300) };

function setup({ on = true, platform = 'darwin', found = '/bin/tool' } = {}) {
  const runs = [];
  const notifier = createNotifier({ port: 7430, isOn: () => on, platform, wsl: false, resolve: () => found, run: (...args) => runs.push(args) });
  return { runs, notifier };
}

test('a waiting session is told with its title and what it asks, as arguments after the script', () => {
  const { runs, notifier } = setup();
  notifier.waiting(session);
  const [file, args] = runs[0];
  assert.equal(file, '/bin/tool');
  assert.deepEqual(args.slice(-3), ['--', 'Fix "it"; $(rm) needs you', 'x'.repeat(120)]);
});

test('on Windows the text and the link travel as variables, not in the script', () => {
  const { runs, notifier } = setup({ platform: 'win32' });
  notifier.waiting({ ...session, asks: null });
  const [, args, { env }] = runs[0];
  assert.ok(!Buffer.from(args.at(-1), 'base64').toString('utf16le').includes('Fix'));
  assert.equal(env.FOREMAN_TOAST_TITLE, 'Fix "it"; $(rm) needs you');
  assert.equal(env.FOREMAN_TOAST_BODY, 'It waits for your answer in the terminal.');
  assert.equal(env.FOREMAN_TOAST_URL, 'http://127.0.0.1:7430/#session=abc');
});

test('turned off, or with no program to show it, nothing runs', () => {
  for (const options of [{ on: false }, { found: null }]) {
    const { runs, notifier } = setup(options);
    notifier.waiting(session);
    assert.deepEqual(runs, []);
  }
  assert.equal(notifyCommand({ title: 't', body: 'b', url: 'u' }, 'linux').name, 'notify-send');
});

test('a notice about no session opens foreman, and is not shown with notifications off', () => {
  const { runs, notifier } = setup({ platform: 'win32' });
  notifier.tell({ title: 'Work: 8% of the week left', body: 'It resets Mon.' });
  const { env } = runs[0][2];
  assert.deepEqual([env.FOREMAN_TOAST_TITLE, env.FOREMAN_TOAST_BODY, env.FOREMAN_TOAST_URL], ['Work: 8% of the week left', 'It resets Mon.', 'http://127.0.0.1:7430/']);
  notifier.tell({ title: '#1 CI failed', body: 'Change', url: 'https://github.com/octo/widgets/pull/1' });
  assert.equal(runs[1][2].env.FOREMAN_TOAST_URL, 'https://github.com/octo/widgets/pull/1');
  const off = setup({ on: false });
  off.notifier.tell({ title: 't', body: 'b' });
  assert.equal(off.runs.length, 0);
});

test('under WSL the notification is a Windows one, and its variables are named so they cross over', () => {
  const { name, env } = notifyCommand({ title: 't', body: 'b', url: 'u' }, 'linux', true);
  assert.equal(name, 'powershell.exe');
  assert.match(env.WSLENV, /FOREMAN_TOAST_TITLE:FOREMAN_TOAST_BODY:FOREMAN_TOAST_URL$/);
});

test('on macOS a notification goes through foreman notifier, and through osascript when it cannot', async () => {
  const sent = [];
  const ran = [];
  const session = { id: 's1', title: 'web-app', asks: 'Allow?' };
  const ok = createNotifier({ port: 7430, isOn: () => true, platform: 'darwin', resolve: (n) => `/usr/bin/${n}`, run: (file) => ran.push(file), mac: { notify: async (m) => { sent.push(m); } } });
  ok.waiting(session);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent, [{ title: 'web-app needs you', body: 'Allow?', url: 'http://127.0.0.1:7430/#session=s1' }]);
  assert.deepEqual(ran, []);
  const broken = createNotifier({ port: 7430, isOn: () => true, platform: 'darwin', resolve: (n) => `/usr/bin/${n}`, run: (file) => ran.push(file), mac: { notify: async () => { throw new Error('no swiftc'); } } });
  broken.waiting(session);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(ran, ['/usr/bin/osascript']);
});
