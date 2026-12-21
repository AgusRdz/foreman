import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createHost } from '../src/pty-host/host.js';
import { HostClient } from '../src/pty-host/client.js';

const TOKEN = 'secret-token';

function testPipe() {
  const name = `foreman-test-${randomBytes(6).toString('hex')}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-sock-')), `${name}.sock`);
}

function fakePtys() {
  const made = [];
  const spawnPty = (opts) => {
    const handlers = { data: [], exit: [] };
    const proc = {
      opts, pid: 1000 + made.length, written: [], resized: null, killed: false,
      onData: (cb) => handlers.data.push(cb),
      onExit: (cb) => handlers.exit.push(cb),
      write(d) { proc.written.push(d); },
      resize(cols, rows) { proc.resized = { cols, rows }; },
      kill() { proc.killed = true; handlers.exit.forEach((cb) => cb({ exitCode: 143 })); },
      emit: (d) => handlers.data.forEach((cb) => cb(d)),
      finish: (code) => handlers.exit.forEach((cb) => cb({ exitCode: code })),
    };
    made.push(proc);
    return proc;
  };
  return { made, spawnPty };
}

async function setup(opts = {}) {
  const fake = fakePtys();
  const host = createHost({ spawnPty: fake.spawnPty, token: TOKEN, ...opts });
  const pipe = testPipe();
  assert.equal(await host.listen(pipe), true);
  const clients = [];
  const connect = async (token = TOKEN) => {
    const c = await HostClient.connect({ pipe, token });
    clients.push(c);
    return c;
  };
  const close = async () => {
    clients.forEach((c) => c.close());
    await host.close();
  };
  return { fake, host, pipe, connect, close };
}

const spec = (id, extra) => ({ id, file: 'claude', args: ['--x'], cwd: '.', env: { A: '1' }, cols: 100, rows: 40, ...extra });
const nextEvent = (client, name) => new Promise((resolve) => client.once(name, resolve));

test('a client with the wrong token is refused and starts nothing', async () => {
  const { connect, close, fake } = await setup();
  await assert.rejects(connect('wrong'), /unauthorized/);
  await close();
  assert.equal(fake.made.length, 0);
});

test('a raw connection that skips the hello cannot spawn', async () => {
  const { pipe, close, fake } = await setup();
  const reply = await new Promise((resolve) => {
    const s = net.connect(pipe, () => s.write(`${JSON.stringify({ type: 'spawn', ...spec('a') })}\n`));
    let got = '';
    s.on('data', (d) => { got += d; });
    s.on('close', () => resolve(got));
  });
  await close();
  assert.match(reply, /unauthorized/);
  assert.equal(fake.made.length, 0);
});

test('spawn passes the command through and reports the pid', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  const { pid } = await c.spawn(spec('a'));
  assert.equal(pid, fake.made[0].pid);
  const { id, ...command } = spec('a');
  assert.deepEqual(fake.made[0].opts, command);
  await close();
});

test('an attached client gets the scrollback first, then live data and the exit code', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  await c.spawn(spec('a'));
  fake.made[0].emit('before ');
  const seen = [];
  c.on('scrollback', (m) => seen.push(['scrollback', m.id, m.data]));
  c.on('data', (m) => seen.push(['data', m.id, m.data]));
  const exited = nextEvent(c, 'exit');
  c.attach('a');
  await nextEvent(c, 'scrollback');
  fake.made[0].emit('after');
  fake.made[0].finish(7);
  assert.deepEqual(await exited, { id: 'a', code: 7 });
  assert.deepEqual(seen, [['scrollback', 'a', 'before '], ['data', 'a', 'after']]);
  await close();
});

test('scrollback is capped to the most recent output', async () => {
  const { connect, close, fake } = await setup({ scrollbackMax: 10 });
  const c = await connect();
  await c.spawn(spec('a'));
  fake.made[0].emit('0123456789');
  fake.made[0].emit('ABCDE');
  c.attach('a');
  assert.equal((await nextEvent(c, 'scrollback')).data, '56789ABCDE');
  await close();
});

test('attaching to a pty that already exited replays output and then the exit', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  await c.spawn(spec('a'));
  fake.made[0].emit('bye');
  fake.made[0].finish(0);
  const events = [];
  c.on('scrollback', (m) => events.push(`scrollback:${m.data}`));
  const exited = nextEvent(c, 'exit');
  c.attach('a');
  await exited;
  assert.deepEqual(events, ['scrollback:bye']);
  await close();
});

test('list reports each pty with its liveness and exit code', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  await c.spawn(spec('a'));
  await c.spawn(spec('b'));
  fake.made[1].finish(2);
  const list = (await c.list()).map(({ id, alive, exitCode }) => ({ id, alive, exitCode }));
  assert.deepEqual(list, [{ id: 'a', alive: true, exitCode: null }, { id: 'b', alive: false, exitCode: 2 }]);
  await close();
});

test('input, resize and kill reach the pty', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  await c.spawn(spec('a'));
  c.input('a', 'ls\r');
  c.resize('a', 90, 33);
  await c.list();
  assert.deepEqual(fake.made[0].written, ['ls\r']);
  assert.deepEqual(fake.made[0].resized, { cols: 90, rows: 33 });
  const exited = nextEvent(c, 'exit');
  c.attach('a');
  await nextEvent(c, 'scrollback');
  c.kill('a');
  assert.deepEqual(await exited, { id: 'a', code: 143 });
  await close();
});

test('a live id cannot be spawned twice but a finished one can be spawned again with fresh scrollback', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  await c.spawn(spec('a'));
  await assert.rejects(c.spawn(spec('a')), /already running/);
  fake.made[0].emit('old');
  fake.made[0].finish(0);
  await c.spawn(spec('a'));
  c.attach('a');
  assert.equal((await nextEvent(c, 'scrollback')).data, '');
  await close();
});

test('a watcher hears every exit without attaching', async () => {
  const { connect, close, fake } = await setup();
  const c = await connect();
  await c.spawn(spec('a'));
  await c.watch();
  const exited = nextEvent(c, 'exit');
  fake.made[0].finish(5);
  assert.deepEqual(await exited, { id: 'a', code: 5 });
  await close();
});

test('a second host on the same pipe backs off', async () => {
  const { pipe, close } = await setup();
  const second = createHost({ spawnPty: fakePtys().spawnPty, token: TOKEN });
  assert.equal(await second.listen(pipe), false);
  await close();
});
