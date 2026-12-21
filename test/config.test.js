import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigStore, defaultConfig, validateConfig } from '../src/server/config.js';

const abs = path.resolve(os.tmpdir(), 'projects');
const action = (over = {}) => ({ id: 'review', label: 'Review', prompt: 'Review {url}', appliesTo: ['github-review'], isolated: true, ...over });
const bad = (input, message) => assert.throws(() => validateConfig(input), (err) => err.status === 400 && message.test(err.message), String(message));

test('an empty input becomes the defaults: no actions, no roots, nothing enabled, five-minute poll', () => {
  assert.deepEqual(validateConfig({}), defaultConfig());
  assert.deepEqual(defaultConfig().actions, []);
  assert.equal(defaultConfig().inbox.pollMinutes, 5);
});

test('a full config round trips and unknown fields are dropped from the output', () => {
  const input = {
    port: 7500, roots: [abs, abs], actions: [action({ appliesTo: ['github-review', 'github-review'] })],
    inbox: { github: { enabled: true, extra: 1 }, gitlab: { enabled: true, host: 'git.example.org' }, pollMinutes: 10 }, stray: true,
  };
  assert.deepEqual(validateConfig(input), {
    port: 7500, roots: [abs], actions: [action()],
    inbox: { github: { enabled: true }, gitlab: { enabled: true, host: 'git.example.org' }, pollMinutes: 10 },
  });
});

test('every field is checked with a message that names it', () => {
  bad({ port: 80 }, /port/);
  bad({ port: '7500' }, /port/);
  bad({ roots: 'x' }, /roots/);
  bad({ roots: ['relative/dir'] }, /roots\[0\].*absolute/);
  bad({ roots: [abs, 5] }, /roots\[1\]/);
  bad({ actions: [action({ id: 'Bad Id' })] }, /actions\[0\]\.id/);
  bad({ actions: [action({ id: '' })] }, /actions\[0\]\.id/);
  bad({ actions: [action(), action()] }, /actions\[1\]\.id.*duplicate/);
  bad({ actions: [action({ label: '  ' })] }, /actions\[0\]\.label/);
  bad({ actions: [action({ prompt: '' })] }, /actions\[0\]\.prompt/);
  bad({ actions: [action({ prompt: '--flag {key}' })] }, /actions\[0\]\.prompt.*"-"/);
  bad({ actions: [action({ prompt: 'x'.repeat(2001) })] }, /actions\[0\]\.prompt/);
  bad({ actions: [action({ appliesTo: ['jira-mine'] })] }, /actions\[0\]\.appliesTo/);
  bad({ actions: [action({ appliesTo: 'github-review' })] }, /actions\[0\]\.appliesTo/);
  bad({ actions: [action({ isolated: 'yes' })] }, /actions\[0\]\.isolated/);
  bad({ actions: 'x' }, /actions/);
  bad({ inbox: { pollMinutes: 0 } }, /pollMinutes/);
  bad({ inbox: { pollMinutes: 1.5 } }, /pollMinutes/);
  bad({ inbox: { github: { enabled: 'yes' } } }, /inbox\.github\.enabled/);
  bad({ inbox: { gitlab: { host: '-x' } } }, /inbox\.gitlab\.host/);
  bad({ inbox: { gitlab: { host: 'a b' } } }, /inbox\.gitlab\.host/);
  bad(null, /object/);
});

test('an unknown placeholder in a prompt is a validation error naming it, known ones pass', () => {
  bad({ actions: [action({ prompt: 'Review {url} for {owner}' })] }, /actions\[0\]\.prompt.*\{owner\}/);
  assert.doesNotThrow(() => validateConfig({ actions: [action({ prompt: '{key} {url} {repo} {title} and {key}' })] }));
});

test('an empty gitlab host means the default host', () => {
  assert.deepEqual(validateConfig({ inbox: { gitlab: { enabled: false, host: '' } } }).inbox.gitlab, { enabled: false });
});

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-config-')), 'config.json');

test('without a file the store serves the defaults, and a version that changes with the content', () => {
  const store = createConfigStore(tmp());
  const first = store.read();
  assert.deepEqual(first.config, defaultConfig());
  assert.match(first.version, /^[0-9a-f]{16}$/);
  const saved = store.write({ ...defaultConfig(), roots: [abs], version: first.version });
  assert.notEqual(saved.version, first.version);
  assert.deepEqual(store.read(), { config: { ...defaultConfig(), roots: [abs] }, version: saved.version });
});

test('a write against a stale version is 409 and leaves the file alone; a missing version is 400', () => {
  const file = tmp();
  const store = createConfigStore(file);
  const { version } = store.read();
  store.write({ ...defaultConfig(), roots: [abs], version });
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => store.write({ ...defaultConfig(), version }), (err) => err.status === 409);
  assert.throws(() => store.write({ ...defaultConfig() }), (err) => err.status === 400 && /version/.test(err.message));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('an invalid write is 400, nothing is written, and the write leaves no temp file', () => {
  const file = tmp();
  const store = createConfigStore(file);
  const { version } = store.read();
  assert.throws(() => store.write({ port: 1, version }), (err) => err.status === 400);
  assert.equal(fs.existsSync(file), false);
  store.write({ ...defaultConfig(), version });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['config.json']);
});

test('a file edited by hand is picked up, an unreadable one yields the defaults with a problem', () => {
  const file = tmp();
  const store = createConfigStore(file);
  fs.writeFileSync(file, JSON.stringify({ port: 7600, roots: [abs] }));
  assert.equal(store.read().config.port, 7600);
  fs.writeFileSync(file, '{oops');
  const broken = store.read();
  assert.deepEqual(broken.config, defaultConfig());
  assert.match(broken.problem, /config\.json/);
  fs.writeFileSync(file, JSON.stringify({ roots: ['relative'] }));
  assert.match(store.read().problem, /roots/);
});

test('subscribers hear about each successful write with the new config', () => {
  const store = createConfigStore(tmp());
  const seen = [];
  store.subscribe((config) => seen.push(config.roots));
  const { version } = store.read();
  store.write({ ...defaultConfig(), roots: [abs], version });
  assert.deepEqual(seen, [[abs]]);
});

test('a write keeps the port the file had, because the config is whole and the port is part of it', () => {
  const file = tmp();
  fs.writeFileSync(file, JSON.stringify({ port: 7600 }));
  const store = createConfigStore(file);
  const { config, version } = store.read();
  store.write({ ...config, roots: [abs], version });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).port, 7600);
});
