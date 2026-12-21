import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTerms, findTerms } from '../src/clean.js';

test('terms are one per line, trimmed and lowercased; blank lines and # comments are skipped', () => {
  assert.deepEqual(parseTerms('# private names\nAcme\n\n  widget-co  \r\n# end\n'), ['acme', 'widget-co']);
});

test('a term is found regardless of case, with the file and line it is on', () => {
  const files = [
    { path: 'README.md', text: 'intro\nBuilt at ACME labs\n' },
    { path: 'src/a.js', text: 'const x = 1;\n' },
  ];
  assert.deepEqual(findTerms(files, ['acme']), [{ path: 'README.md', line: 2, term: 'acme', text: 'Built at ACME labs' }]);
});

test('every term on a line is reported', () => {
  const hits = findTerms([{ path: 'a.txt', text: 'acme and widget-co' }], ['acme', 'widget-co']);
  assert.deepEqual(hits.map((h) => h.term), ['acme', 'widget-co']);
});

test('a binary file is skipped', () => {
  assert.deepEqual(findTerms([{ path: 'icon.png', text: 'acme\u0000\u0001' }], ['acme']), []);
});

test('a clean tree reports nothing', () => {
  assert.deepEqual(findTerms([{ path: 'a.js', text: 'nothing here' }], ['acme']), []);
});
