import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FONTS, fontFolders, installedFamilies, installFont } from '../src/server/fonts.js';

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `foreman-${name}-`));
const sha = (text) => createHash('sha256').update(text).digest('hex');

test('every font in the catalog is pinned to a commit and a SHA-256', () => {
  for (const font of FONTS) {
    assert.ok(font.files.length > 0, font.id);
    for (const [file, sum] of font.files) assert.match(`${file} ${sum}`, /^ofl\/[a-z]+\/\S+\.ttf [0-9a-f]{64}$/, font.id);
  }
});

test('fonts go where each system takes them without an administrator', () => {
  assert.equal(fontFolders({ platform: 'darwin', home: '/Users/me' }).install, '/Users/me/Library/Fonts');
  assert.equal(fontFolders({ platform: 'linux', home: '/home/me', env: {} }).install, '/home/me/.local/share/fonts');
  assert.equal(fontFolders({ platform: 'linux', home: '/home/me', env: { XDG_DATA_HOME: '/data' } }).install, '/data/fonts');
  assert.equal(fontFolders({ platform: 'win32', home: 'C:\\Users\\me', env: { LOCALAPPDATA: '/local' } }).install, path.join('/local', 'Microsoft', 'Windows', 'Fonts'));
});

test('a family counts as installed when a file of it is in a fonts folder, however it was named', () => {
  const own = tmp('fonts-own');
  const system = tmp('fonts-system');
  fs.writeFileSync(path.join(own, 'FiraCode-Regular.ttf'), '');
  fs.mkdirSync(path.join(system, 'truetype', 'jetbrains'), { recursive: true });
  fs.writeFileSync(path.join(system, 'truetype', 'jetbrains', 'JetBrains_Mono-Bold.ttf'), '');
  fs.writeFileSync(path.join(own, 'Victor.ttf'), '');
  assert.deepEqual([...installedFamilies({ install: own, look: [own, system, path.join(own, 'gone')] })].sort(), ['fira-code', 'jetbrains-mono']);
});

const CATALOG = [{ id: 'test-mono', family: 'Test Mono', files: [['ofl/testmono/TestMono[wght].ttf', sha('regular')], ['ofl/testmono/TestMono-Italic[wght].ttf', sha('italic')]] }];
const serve = (bodies) => async (url) => {
  const name = decodeURIComponent(url).split('/').pop();
  return name in bodies ? new Response(bodies[name]) : new Response('', { status: 404 });
};

test('installing downloads every file, checks each SHA-256, writes them for the user and refreshes the font cache on Linux', async () => {
  const install = tmp('fonts-install');
  const calls = [];
  const written = await installFont('test-mono', {
    catalog: CATALOG, folders: { install, look: [install] }, platform: 'linux',
    fetchImpl: serve({ 'TestMono[wght].ttf': 'regular', 'TestMono-Italic[wght].ttf': 'italic' }), exec: async (...args) => calls.push(args),
  });
  assert.deepEqual(written, ['TestMono-Variable.ttf', 'TestMono-Italic-Variable.ttf']);
  assert.equal(fs.readFileSync(path.join(install, 'TestMono-Variable.ttf'), 'utf8'), 'regular');
  assert.deepEqual(calls, [['fc-cache', ['-f', install]]]);
});

test('on Windows each file is also registered for the user, regular and italic', async () => {
  const install = tmp('fonts-win');
  const calls = [];
  await installFont('test-mono', {
    catalog: CATALOG, folders: { install, look: [install] }, platform: 'win32',
    fetchImpl: serve({ 'TestMono[wght].ttf': 'regular', 'TestMono-Italic[wght].ttf': 'italic' }), exec: async (...args) => calls.push(args),
  });
  assert.deepEqual(calls.map(([, args]) => args[3]), ['Test Mono (TrueType)', 'Test Mono Italic (TrueType)']);
});

test('a file that does not match its SHA-256, or cannot be downloaded, installs nothing at all, and an unknown font is refused', async () => {
  const install = tmp('fonts-bad');
  const opts = { catalog: CATALOG, folders: { install, look: [install] }, platform: 'darwin', exec: async () => {} };
  await assert.rejects(installFont('test-mono', { ...opts, fetchImpl: serve({ 'TestMono[wght].ttf': 'regular', 'TestMono-Italic[wght].ttf': 'changed' }) }), /does not match its SHA-256; nothing was installed/);
  await assert.rejects(installFont('test-mono', { ...opts, fetchImpl: serve({ 'TestMono[wght].ttf': 'regular' }) }), /could not be downloaded \(404\)/);
  assert.deepEqual(fs.readdirSync(install), []);
  await assert.rejects(installFont('nope', opts), { status: 404 });
});
