import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRegistry } from '../src/server/registry.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-reg-'));

test('sessions survive a reload from disk', () => {
  const file = path.join(tmp(), 'sessions.json');
  const a = createRegistry(file);
  a.put({ id: 'one', cwd: '/x', state: 'idle' });
  a.put({ id: 'two', cwd: '/y', state: 'ended' });
  const b = createRegistry(file);
  assert.deepEqual(b.all().map((s) => s.id).sort(), ['one', 'two']);
  assert.equal(b.get('one').cwd, '/x');
});

test('put on an existing id replaces its fields', () => {
  const file = path.join(tmp(), 'sessions.json');
  const r = createRegistry(file);
  r.put({ id: 'one', state: 'idle', cwd: '/x' });
  r.put({ id: 'one', state: 'ended', cwd: '/x' });
  assert.equal(createRegistry(file).get('one').state, 'ended');
  assert.equal(r.all().length, 1);
});

test('a write leaves no temp file behind and creates the directory', () => {
  const dir = path.join(tmp(), 'nested');
  const r = createRegistry(path.join(dir, 'sessions.json'));
  r.put({ id: 'one' });
  assert.deepEqual(fs.readdirSync(dir), ['sessions.json']);
});

test('a missing file is an empty registry and a corrupt one is kept aside, not overwritten silently', () => {
  const dir = tmp();
  assert.deepEqual(createRegistry(path.join(dir, 'none.json')).all(), []);
  const bad = path.join(dir, 'sessions.json');
  fs.writeFileSync(bad, '{not json');
  assert.deepEqual(createRegistry(bad).all(), []);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('sessions.json.corrupt-')));
});

test('remove drops a session from memory and from disk', () => {
  const file = path.join(tmp(), 'sessions.json');
  const r = createRegistry(file);
  r.put({ id: 'one' });
  r.put({ id: 'two' });
  r.remove('one');
  assert.deepEqual(createRegistry(file).all().map((s) => s.id), ['two']);
});
