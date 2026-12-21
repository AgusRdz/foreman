import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureToken, hostPipe, resolvePort, serverPort } from '../src/paths.js';

test('the Windows pipe name is stable per user and does not spell the user name', () => {
  const a = hostPipe({ platform: 'win32', username: 'someone', env: {}, home: 'H' });
  assert.equal(a, hostPipe({ platform: 'win32', username: 'someone', env: {}, home: 'H' }));
  assert.match(a, /^\\\\\.\\pipe\\foreman-pty-host-[0-9a-f]{12}$/);
  assert.ok(!a.includes('someone'));
  assert.notEqual(a, hostPipe({ platform: 'win32', username: 'other', env: {}, home: 'H' }));
});

test('elsewhere the host listens on a socket in the foreman home, and FOREMAN_PIPE overrides both', () => {
  assert.equal(hostPipe({ platform: 'linux', username: 'u', env: {}, home: '/h/.foreman' }), path.join('/h/.foreman', 'pty-host.sock'));
  assert.equal(hostPipe({ platform: 'win32', username: 'u', env: { FOREMAN_PIPE: 'custom' }, home: 'H' }), 'custom');
});

test('the environment port wins over the config file', () => {
  assert.equal(resolvePort({ FOREMAN_PORT: '7431' }, { port: 8000 }), 7431);
});

test('the config port is used when the environment has none', () => {
  assert.equal(resolvePort({}, { port: 8000 }), 8000);
});

test('missing or invalid values fall back to the next source and finally to 7430', () => {
  assert.equal(resolvePort({}, null), 7430);
  assert.equal(resolvePort({}, {}), 7430);
  assert.equal(resolvePort({ FOREMAN_PORT: 'abc' }, { port: 8000 }), 8000);
  assert.equal(resolvePort({ FOREMAN_PORT: '80' }, { port: 70000 }), 7430);
  assert.equal(resolvePort({}, { port: '8000' }), 7430);
  assert.equal(resolvePort({}, { port: 8000.5 }), 7430);
  assert.equal(resolvePort({}, 'text'), 7430);
});

test('serverPort reads config.json from the home, and an absent or malformed file falls back without throwing', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-cfg-'));
  assert.equal(serverPort({}, home), 7430);
  fs.writeFileSync(path.join(home, 'config.json'), '{"port": 8123}');
  assert.equal(serverPort({}, home), 8123);
  assert.equal(serverPort({ FOREMAN_PORT: '7431' }, home), 7431);
  fs.writeFileSync(path.join(home, 'config.json'), '{oops');
  assert.equal(serverPort({}, home), 7430);
  fs.writeFileSync(path.join(home, 'config.json'), 'null');
  assert.equal(serverPort({}, home), 7430);
  fs.rmSync(path.join(home, 'config.json'));
  fs.mkdirSync(path.join(home, 'config.json'));
  assert.equal(serverPort({}, home), 7430);
});

test('the token is created once and every later call returns the same value', () => {
  const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-tok-')), 'nested');
  const first = ensureToken(home);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(ensureToken(home), first);
  assert.equal(fs.readFileSync(path.join(home, 'host.token'), 'utf8'), first);
});
