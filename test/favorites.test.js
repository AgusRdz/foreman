import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFavorites } from '../src/server/favorites.js';

test('favorites are kept in a file, once each, and an unreadable file counts as none', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-fav-')), 'home', 'favorite-repos.json');
  const favorites = createFavorites(file);
  assert.deepEqual(favorites.list(), []);
  favorites.set('/a', true);
  favorites.set('/b', true);
  favorites.set('/a', true);
  assert.deepEqual(createFavorites(file).list(), ['/b', '/a']);
  favorites.set('/b', false);
  assert.deepEqual(favorites.list(), ['/a']);
  fs.writeFileSync(file, '{');
  assert.deepEqual(favorites.list(), []);
});
