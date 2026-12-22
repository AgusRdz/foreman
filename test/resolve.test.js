import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveExecutable } from '../src/server/resolve.js';

const w = path.win32;
const winEnv = { Path: 'C:\\a;C:\\b', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
// Windows paths are case-insensitive, and PATHEXT is conventionally upper case.
const files = (...list) => (p) => list.some((f) => f.toLowerCase() === p.toLowerCase());
const same = (actual, expected) => assert.equal(actual?.toLowerCase(), expected?.toLowerCase());

test('on Windows the first PATH directory and PATHEXT extension that exists wins', () => {
  const exists = files(w.join('C:\\b', 'claude.exe'), w.join('C:\\b', 'claude.cmd'), w.join('C:\\a', 'claude.cmd'));
  same(resolveExecutable('claude', { env: winEnv, platform: 'win32', exists }), w.join('C:\\a', 'claude.cmd'));
});

test('on Windows the extension order decides between .exe and .cmd in one directory', () => {
  const exists = files(w.join('C:\\a', 'claude.cmd'), w.join('C:\\a', 'claude.exe'));
  same(resolveExecutable('claude', { env: winEnv, platform: 'win32', exists }), w.join('C:\\a', 'claude.exe'));
});

test('on Windows an extensionless shim is not an executable', () => {
  const exists = files(w.join('C:\\a', 'claude'));
  same(resolveExecutable('claude', { env: winEnv, platform: 'win32', exists }), null);
});

test('without PATHEXT the Windows default extensions apply and Path is found in any casing', () => {
  const exists = files(w.join('C:\\b', 'claude.exe'));
  same(resolveExecutable('claude', { env: { PATH: 'C:\\a;C:\\b' }, platform: 'win32', exists }), w.join('C:\\b', 'claude.exe'));
});

test('on unix the bare name is looked up in each PATH directory', () => {
  const exists = files('/usr/bin/claude');
  assert.equal(resolveExecutable('claude', { env: { PATH: '/opt/x:/usr/bin' }, platform: 'linux', exists }), '/usr/bin/claude');
});

test('a missing command resolves to null', () => {
  assert.equal(resolveExecutable('claude', { env: winEnv, platform: 'win32', exists: () => false }), null);
});

test('under WSL the Windows folders of PATH are skipped, except for a Windows program', () => {
  const exists = files('/mnt/c/npm/claude', '/usr/bin/claude', '/mnt/c/ps/powershell.exe');
  const find = (name, wsl) => resolveExecutable(name, { env: { PATH: '/mnt/c/npm:/mnt/c/ps:/usr/bin' }, platform: 'linux', wsl, exists });
  assert.equal(find('claude', true), '/usr/bin/claude');
  assert.equal(find('powershell.exe', true), '/mnt/c/ps/powershell.exe');
  assert.equal(find('claude', false), '/mnt/c/npm/claude');
});
