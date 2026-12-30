import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConsoleCleanup } from '../src/server/leftover-consoles.js';

const T = 1_767_000_000_000;
const consoleAt = (pid, at) => ({ pid, name: 'conhost.exe', headless: true, at });
const claude = (pid, at) => ({ pid, name: 'claude.exe', headless: false, at });

function setup(children, { live = [100], ...over } = {}) {
  const killed = [];
  const logged = [];
  const world = { children, live };
  const cleanup = createConsoleCleanup({
    platform: 'win32', livePids: async () => world.live, childrenOfHost: async () => world.children, kill: (pid) => killed.push(pid), report: (err) => logged.push(err.message), ...over,
  });
  return { cleanup, killed, logged, world };
}

test('a console whose session ended is closed at the second look, and those of open sessions stay', async () => {
  const { cleanup, killed } = setup([consoleAt(1, T), consoleAt(2, T + 60_000), claude(100, T + 60_100)]);
  await cleanup();
  assert.deepEqual(killed, []);
  await cleanup();
  assert.deepEqual(killed, [1]);
});

test('a console that got the number of an earlier one is not taken for it', async () => {
  const { cleanup, killed, world } = setup([consoleAt(1, T), consoleAt(2, T + 60_000), claude(100, T + 60_100)]);
  await cleanup();
  world.children = [consoleAt(1, T + 90_000), consoleAt(2, T + 60_000), claude(100, T + 60_100)];
  await cleanup();
  assert.deepEqual(killed, []);
});

test('consoles that started next to an open session all stay, since which one it uses is not known', async () => {
  const { cleanup, killed } = setup([consoleAt(1, T), consoleAt(2, T + 250), claude(100, T + 300)]);
  await cleanup();
  await cleanup();
  assert.deepEqual(killed, []);
});

test('nothing is closed when an open session has no console near its start or is not in the list', async () => {
  for (const children of [[consoleAt(1, T), claude(100, T + 60_000)], [consoleAt(1, T), consoleAt(2, T + 60_000)]]) {
    const { cleanup, killed } = setup(children);
    await cleanup();
    await cleanup();
    assert.deepEqual(killed, []);
  }
});

test('other programs of the host, and consoles with a window, are left alone', async () => {
  const { cleanup, killed } = setup([{ ...consoleAt(1, T), headless: false }, claude(3, T), consoleAt(4, T + 100), consoleAt(2, T + 60_000), claude(100, T + 60_100)]);
  await cleanup();
  await cleanup();
  assert.deepEqual(killed, []);
});

test('nothing is asked outside Windows or with no session open, which leaves the host unknown', async () => {
  for (const over of [{ platform: 'linux' }, { live: [] }]) {
    const { cleanup } = setup([], { ...over, childrenOfHost: async () => assert.fail('asked') });
    await cleanup();
  }
});

test('a failed look is told once and forgets what it had seen', async () => {
  const children = [consoleAt(1, T), consoleAt(2, T + 60_000), claude(100, T + 60_100)];
  let fail = false;
  const { cleanup, killed, logged } = setup(children, { childrenOfHost: async () => { if (fail) throw new Error('blocked'); return children; } });
  await cleanup();
  fail = true;
  await cleanup();
  await cleanup();
  fail = false;
  await cleanup();
  assert.deepEqual([killed, logged], [[], ['blocked']]);
  await cleanup();
  assert.deepEqual(killed, [1]);
});

test('a console that is already gone does not keep the others open', async () => {
  const killed = [];
  const { cleanup } = setup([consoleAt(1, T), consoleAt(5, T + 9000), consoleAt(2, T + 60_000), claude(100, T + 60_100)], {
    kill: (pid) => { if (pid === 1) throw Object.assign(new Error('gone'), { code: 'ESRCH' }); killed.push(pid); },
  });
  await cleanup();
  await cleanup();
  assert.deepEqual(killed, [5]);
});
