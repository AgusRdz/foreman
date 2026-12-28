import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dropName, kindOf, saveDrop } from '../src/server/pastes.js';

test('the kind of a file comes from its content', () => {
  const kinds = {
    png: '\x89PNG\r\n\x1a\n\0', jpg: '\xff\xd8\xff\xe0\0', gif: 'GIF89a\0', webp: 'RIFF\0\0\0\0WEBPVP8 ', bmp: 'BM\x46\0\0\0\0\0\0\0', pdf: '%PDF-1.7\n\0',
  };
  for (const [kind, text] of Object.entries(kinds)) assert.equal(kindOf(Buffer.from(text, 'latin1')), kind);
  assert.equal(kindOf(Buffer.from('BMW is a car, año 2026')), 'text');
  assert.equal(kindOf(Buffer.from('\ufeffhola', 'utf16le')), 'text');
  assert.equal(kindOf(Buffer.from('PK\x03\x04\0\0', 'latin1')), null);
});

test('a dropped name is kept clean, and its extension is that of the content', () => {
  const cases = [
    ['build log.txt', 'text', 'build-log-x.txt'], ['Presentación (1).PDF', 'pdf', 'Presentacion-1-x.pdf'], ['app.test.js', 'text', 'app-test-x.js'],
    ['photo.png', 'jpg', 'photo-x.jpg'], ['fake.png', 'text', 'fake-x.txt'], ['Makefile', 'text', 'Makefile-x.txt'],
    ['$(rm)`;\x1b[2J.sh', 'text', 'rm-2J-x.sh'], ['日本.md', 'text', 'file-x.md'], ['', 'text', 'file-x.txt'],
  ];
  for (const [name, kind, expected] of cases) assert.equal(dropName(name, kind, 'x'), expected);
  assert.equal(dropName(`${'a'.repeat(300)}.md`, 'text', 'x').length, 65);
});

test('dropping a file removes the copies older than a day, and no other file', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-pastes-'));
  const dir = path.join(home, 'pastes');
  fs.mkdirSync(dir);
  const old = new Date(Date.now() - 25 * 3600_000);
  for (const name of ['20260101-000000-000.png', 'log-0123abcd.txt', 'mine.png']) {
    fs.writeFileSync(path.join(dir, name), 'x');
    fs.utimesSync(path.join(dir, name), old, old);
  }
  const saved = saveDrop(home, 'new.txt', Buffer.from('x'));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['mine.png', path.basename(saved)].sort());
});
