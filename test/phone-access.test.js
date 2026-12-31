import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createDevices } from '../src/server/devices.js';
import { createPhoneAccess } from '../src/server/phone-access.js';
import { createTailscale } from '../src/server/tailscale.js';
import { createUnread } from '../src/server/unread.js';
import { qrCode } from '../public/qr.js';
import { newsOf } from '../public/phone-model.js';

const fileIn = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-phone-')), name);
const T0 = Date.parse('2026-12-27T10:00:00Z');

function devices(file = fileIn('devices.json')) {
  let now = T0;
  return { file, all: createDevices({ file, now: () => now }), tick: (ms) => { now += ms; } };
}

test('a code gives a device a key of its own, once; the file keeps only its hash, and only this user reads it', () => {
  const { all, file } = devices();
  const { code } = all.newCode('phone');
  const { key, device, replaced } = all.redeem(` ${code.toLowerCase().slice(0, 4)}-${code.slice(4)}`, 'iPhone\n');
  assert.deepEqual([device.kind, device.name, replaced, device.keyHash], ['phone', 'iPhone', null, undefined]);
  assert.equal(all.find(key).id, device.id);
  for (const wrong of ['', undefined, 'x', key.slice(1)]) assert.equal(all.find(wrong), null);
  assert.throws(() => all.redeem(code), { status: 403 });
  assert.ok(!fs.readFileSync(file, 'utf8').includes(key));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(createDevices({ file }).find(key).id, device.id);
});

test('a code dies of age, of ten wrong tries and of a newer one', () => {
  const { all, tick } = devices();
  const old = all.newCode('phone').code;
  tick(5 * 60_000);
  assert.throws(() => all.redeem(old), { status: 403 });
  const tried = all.newCode('phone').code;
  for (let i = 0; i < 10; i++) assert.throws(() => all.redeem('WRONG'), { status: 403 });
  assert.throws(() => all.redeem(tried), { status: 403 });
  const first = all.newCode('phone').code;
  const second = all.newCode('phone').code;
  assert.throws(() => all.redeem(first), { status: 403 });
  assert.equal(all.redeem(second).device.kind, 'phone');
  assert.throws(() => all.newCode('watch'), { status: 400 });
});

test('there is one phone and one tablet: a new one takes the place of its kind, and a removed one is out', () => {
  const { all } = devices();
  const pair = (kind) => all.redeem(all.newCode(kind).code);
  const [first, tablet, second] = [pair('phone'), pair('tablet'), pair('phone')];
  assert.equal(second.replaced, first.device.id);
  assert.equal(all.find(first.key), null);
  assert.deepEqual(all.list().map((d) => d.kind).sort(), ['phone', 'tablet']);
  all.remove(tablet.device.id);
  assert.equal(all.find(tablet.key), null);
  assert.throws(() => all.remove(tablet.device.id), { status: 404 });
});

const NAME = 'mac.tail1.ts.net';
const RUNNING = { BackendState: 'Running', Self: { DNSName: `${NAME}.` }, CertDomains: [NAME] };
const TARGET = 'http://127.0.0.1:7430';
const webOf = (port, proxy) => ({ TCP: { [port]: { HTTPS: true } }, Web: { [`${NAME}:${port}`]: { Handlers: { '/': { Proxy: proxy } } } } });

// A tailscale that keeps what it is told to serve.
function setup({ status = RUNNING, config = {}, serve, held = [], file = fileIn('phone-access.json') } = {}) {
  const world = { status, config, serve, runs: [] };
  const exec = async (_file, args) => {
    world.runs.push(args.join(' '));
    if (args[0] === 'status') return { ok: true, stdout: JSON.stringify(world.status), stderr: '' };
    if (args[1] === 'status') return { ok: true, stdout: JSON.stringify(world.config), stderr: '' };
    if (world.serve) return world.serve;
    const port = /--https=(\d+)/.exec(args.join(' '))[1];
    world.config = args.at(-1) === 'off' ? {} : webOf(port, args.at(-1));
    return { ok: true, stdout: '', stderr: '' };
  };
  const changes = [];
  return { world, file, changes, access: createPhoneAccess({ file, port: 7430, tailscale: createTailscale({ find: () => '/bin/tailscale', exec }), isHeld: async (p) => held.includes(p), onChange: () => changes.push(1) }) };
}

test('turned on, foreman is served at the address of this computer, and still is after a restart; turned off, it is not', async () => {
  const { access, world, file } = setup();
  assert.deepEqual([access.isOn(), access.address()], [false, null]);
  await access.turnOn();
  assert.deepEqual(access.status(), { on: true, tablet: false, address: NAME, problem: null });
  assert.ok(world.runs.includes(`serve --bg --https=443 ${TARGET}`));
  const again = setup({ config: world.config, file });
  assert.equal(again.access.address(), NAME);
  await again.access.check();
  assert.ok(!again.world.runs.some((r) => r.startsWith('serve --bg')));
  await again.access.turnOff();
  assert.deepEqual([again.access.address(), again.world.config], [null, {}]);
});

test('a port that serves something else is left alone, one open to the internet too, and only what is foreman\'s is taken away', async () => {
  const other = setup({ config: webOf(443, 'http://127.0.0.1:3000') });
  await other.access.turnOn();
  assert.equal(other.access.address(), `${NAME}:8443`);
  const funnel = setup({ config: { ...webOf(443, TARGET), AllowFunnel: { [`${NAME}:443`]: true } } });
  await funnel.access.turnOn();
  assert.equal(funnel.access.address(), `${NAME}:8443`);
  other.world.config = webOf(8443, 'http://127.0.0.1:3000');
  await other.access.turnOff();
  assert.ok(!other.world.runs.some((r) => r.endsWith('off')));
  const full = setup({ config: { TCP: { 443: {}, 8443: {} }, Foreground: { x: { TCP: { 10000: {} } } } } });
  await full.access.turnOn();
  assert.match(full.access.status().problem.message, /already uses ports/);
});

test('a port another program holds is passed over, but an address foreman already has is kept', async () => {
  const taken = setup({ held: [443] });
  await taken.access.turnOn();
  assert.equal(taken.access.address(), `${NAME}:8443`);
  const ours = setup({ held: [443], config: webOf(443, TARGET) });
  await ours.access.turnOn();
  assert.equal(ours.access.address(), NAME);
  const full = setup({ held: [443, 8443, 10000] });
  await full.access.turnOn();
  assert.match(full.access.status().problem.message, /already uses ports/);
  assert.equal(full.access.isOn(), false);
});

test('what is missing is said, and it stays off', async () => {
  const consent = { ok: false, stdout: 'Serve is not enabled on your tailnet.\nTo enable, visit:\n\n  https://login.tailscale.com/f/serve?node=abc\n', stderr: '' };
  for (const [options, message, url] of [
    [{ status: { BackendState: 'Stopped' } }, /is off/],
    [{ status: { BackendState: 'NeedsLogin' } }, /Sign in/],
    [{ status: { ...RUNNING, CertDomains: null } }, /HTTPS Certificates/, 'https://login.tailscale.com/admin/dns'],
    [{ serve: consent }, /allow Serve/, 'https://login.tailscale.com/f/serve?node=abc'],
    [{ serve: { ok: false, stdout: '', stderr: 'Access denied: serve config denied' } }, /operator/],
    [{ serve: { ok: false, stdout: '', stderr: 'boom\nmore' } }, /boom$/],
  ]) {
    const { access } = setup(options);
    await access.turnOn();
    const { on, problem } = access.status();
    assert.equal(on, false);
    assert.match(problem.message, message);
    assert.equal(problem.url, url ?? null);
  }
  const none = createPhoneAccess({ file: fileIn('a.json'), port: 7430, tailscale: createTailscale({ find: () => null }) });
  await none.turnOn();
  assert.match(none.status().problem.message, /not installed/);
});

test('while it is on, Tailscale going away is told once, and coming back too', async () => {
  const { access, world, changes } = setup();
  await access.turnOn();
  world.status = { BackendState: 'Stopped' };
  await access.check();
  await access.check();
  assert.deepEqual([access.isOn(), access.address(), changes.length], [true, NAME, 1]);
  world.status = RUNNING;
  await access.check();
  assert.deepEqual([access.status().problem, changes.length], [null, 2]);
});

test('a finished turn is unread until it is read anywhere, a later one is unread again, and an old one never is', () => {
  const file = fileIn('phone-read.json');
  const at = (n) => new Date(T0 + n).toISOString();
  const unread = createUnread(file, () => T0);
  unread.start();
  const sessions = [{ id: 'old', state: 'idle', lastAnsweredAt: at(-1) }, { id: 'new', state: 'idle', lastAnsweredAt: at(1) }, { id: 'busy', state: 'working', lastAnsweredAt: at(1) }, { id: 'fresh', state: 'idle' }];
  const marks = (of = unread) => of.mark(sessions).map((s) => s.unread);
  assert.deepEqual(marks(), [false, true, false, undefined]);
  assert.deepEqual([unread.read('new', sessions), unread.read('new', sessions), unread.read('ghost', sessions)], [true, false, false]);
  assert.deepEqual(marks(createUnread(file)), [false, false, false, undefined]);
  sessions[1].lastAnsweredAt = at(2);
  assert.deepEqual(marks(), [false, true, false, undefined]);
});

test('the phone is told of what began to wait or finished while it looked at something else', () => {
  const s = (id, more) => ({ id, title: id, state: 'working', ...more });
  const before = [s('a'), s('b'), s('c'), s('d', { state: 'waiting' }), s('e', { state: 'idle', unread: true, lastAnsweredAt: '1' })];
  const after = [s('a', { state: 'waiting' }), s('b', { state: 'idle', unread: true, lastAnsweredAt: '2' }), s('c', { state: 'waiting' }), s('d', { state: 'waiting' }), s('e', { state: 'idle', unread: true, lastAnsweredAt: '1' }), s('new', { state: 'waiting' })];
  assert.deepEqual(newsOf(before, after, 'c').map((n) => n.text), ['a waits for your answer', 'b finished its turn']);
});

// Every length up to the longest was read back with a decoder (jsqr 1.4.0) when this was written; these are its codes since.
test('the QR codes are those that were checked with a decoder', () => {
  const hash = (text) => createHash('sha256').update(qrCode(text).map((row) => row.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);
  const url = 'https://mac.tail1234.ts.net/#pair=ABCDEFGH';
  assert.deepEqual([qrCode(url).length, hash(url), hash(url.padEnd(120, 'x')), hash(url.padEnd(213, 'x'))], [29, '3645b04da5ad1414', 'd752de5a94658b86', '722661e62550ef80']);
  assert.throws(() => qrCode('x'.repeat(214)), /too long/);
});
