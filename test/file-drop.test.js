import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathsText, pickFiles } from '../public/file-drop.js';

const MB = 1024 * 1024;
const entry = (name, more) => ({ name, size: 1, folder: false, file: name, ...more });

test('folders and files over 20 MB are left out and named, and the rest are taken', () => {
  const { files, problems } = pickFiles([entry('a.png'), entry('src', { folder: true }), entry('big.log', { size: 20 * MB + 1 }), entry('edge.log', { size: 20 * MB })]);
  assert.deepEqual(files, ['a.png', 'edge.log']);
  assert.deepEqual(problems, ['src: folders cannot be dropped', 'big.log: larger than 20 MB']);
});

test('over 20 files none is taken', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => entry(`${i}`));
  assert.equal(pickFiles(many(20)).files.length, 20);
  assert.deepEqual(pickFiles(many(21)), { files: [], problems: ['Drop up to 20 files at a time'] });
});

test('the paths go in one line with no Enter, quoted when they have spaces', () => {
  assert.equal(pathsText(['/h/a.png', '/h/b.png']), '/h/a.png /h/b.png');
  assert.equal(pathsText(['/my home/a.png']), '"/my home/a.png"');
});
