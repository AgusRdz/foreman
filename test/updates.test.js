import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUpdateWatch } from '../src/server/updates.js';

const release = (tag, status = 200) => async () => new Response(JSON.stringify({ tag_name: tag, html_url: `https://example.test/releases/${tag}` }), { status });
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-updates-'));

test('a newer release is available, with its page, and the same or older is not', async () => {
  const watch = createUpdateWatch({ current: '0.9.1', binary: true, exe: '/x/foreman', home: home(), fetchImpl: release('v0.9.2') });
  const state = await watch.check();
  assert.equal(state.available, true);
  assert.equal(state.latest, '0.9.2');
  assert.equal(state.url, 'https://example.test/releases/v0.9.2');
  assert.ok(state.checkedAt);
  for (const tag of ['v0.9.1', 'v0.9.0']) {
    assert.equal((await createUpdateWatch({ current: '0.9.1', binary: true, home: home(), fetchImpl: release(tag) }).check()).available, false, tag);
  }
});

test('a failed check says why and keeps what it knew; no release yet is not a problem', async () => {
  const watch = createUpdateWatch({ current: '0.9.1', binary: true, home: home(), fetchImpl: release('v0.9.2') });
  await watch.check();
  const failing = createUpdateWatch({ current: '0.9.1', binary: true, home: home(), fetchImpl: async () => { throw new Error('offline'); } });
  assert.match((await failing.check()).problem, /could not check for updates: offline/);
  assert.match((await createUpdateWatch({ current: '0.9.1', binary: true, home: home(), fetchImpl: release('x', 500) }).check()).problem, /GitHub answered 500/);
  const none = await createUpdateWatch({ current: '0.9.1', binary: true, home: home(), fetchImpl: release('x', 404) }).check();
  assert.equal(none.problem, null);
  assert.equal(none.available, false);
});

test('installing starts foreman update on its own, once, with its output in update.log', async () => {
  const runs = [];
  const dir = home();
  const watch = createUpdateWatch({
    current: '0.9.1', binary: true, exe: '/x/foreman', home: dir, fetchImpl: release('v0.9.2'),
    run: (exe, args, opts) => { runs.push({ exe, args, detached: opts.detached }); return { unref() {} }; },
  });
  await watch.check();
  assert.equal(watch.install().installing, true);
  watch.install();
  assert.deepEqual(runs, [{ exe: '/x/foreman', args: ['update'], detached: true }]);
  assert.ok(fs.existsSync(path.join(dir, 'update.log')));
});

test('an update that ends while this server still runs failed: the page hears why and may try again', async () => {
  const dir = home();
  const children = [];
  const watch = createUpdateWatch({
    current: '0.9.1', binary: true, exe: '/x/foreman', home: dir, fetchImpl: release('v0.9.2'),
    run: () => { const child = new EventEmitter(); child.unref = () => {}; children.push(child); return child; },
  });
  await watch.check();
  watch.install();
  children[0].emit('exit', 1);
  assert.equal(watch.status().installing, false);
  assert.match(watch.status().problem, /The update failed \(exit code 1\); .*update\.log says why/);
  assert.equal(watch.install().problem, null);
  assert.equal(children.length, 2);
});

test('installing is refused from a checkout, and when up to date', async () => {
  const checkout = createUpdateWatch({ current: '0.9.1', binary: false, home: home(), fetchImpl: release('v0.9.2') });
  await checkout.check();
  assert.throws(() => checkout.install(), { status: 409, message: /git pull/ });
  const current = createUpdateWatch({ current: '0.9.2', binary: true, home: home(), fetchImpl: release('v0.9.2') });
  await current.check();
  assert.throws(() => current.install(), { status: 409, message: /up to date/ });
});

test('it checks after the first delay and again every interval, only while turned on', async () => {
  let calls = 0;
  let on = true;
  const watch = createUpdateWatch({ current: '0.9.1', binary: true, home: home(), enabled: () => on, fetchImpl: async () => { calls += 1; return release('v0.9.1')(); }, first: 5, every: 10 });
  watch.start();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(calls >= 2, String(calls));
  on = false;
  const seen = calls;
  await new Promise((r) => setTimeout(r, 40));
  watch.stop();
  assert.equal(calls, seen);
});

test('an install by a package manager is not updated from the page, which names its command instead', async () => {
  const manager = { name: 'Scoop', command: 'scoop update foreman' };
  const watch = createUpdateWatch({ current: '0.9.1', binary: true, manager, home: home(), fetchImpl: release('v0.9.2') });
  const state = await watch.check();
  assert.equal(state.canInstall, false);
  assert.deepEqual(state.manager, manager);
  assert.throws(() => watch.install(), { status: 409, message: /installed with Scoop: scoop update foreman/ });
});
