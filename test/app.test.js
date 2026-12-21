import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { createApp } from '../src/server/app.js';

const publicDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-pub-')));
fs.writeFileSync(path.join(publicDir, 'index.html'), '<h1>foreman</h1>');
fs.writeFileSync(path.join(publicDir, 'app.js'), 'export {};');
fs.writeFileSync(path.join(publicDir, 'secret.txt'), 'not served');

const vendor = { '/vendor/lib.js': path.join(publicDir, 'app.js') };

function fakeManager() {
  const calls = [];
  const sessions = [{ id: 'abc', title: 't', state: 'idle', cwd: '/x' }];
  return {
    calls,
    list: () => sessions,
    async create(body) { calls.push(['create', body]); return { id: 'new', state: 'starting' }; },
    async resume(id) { calls.push(['resume', id]); return { id, state: 'starting' }; },
    async kill(id) { calls.push(['kill', id]); },
    hook(event) { calls.push(['hook', event]); return event.session === 'abc'; },
    async launchAction(body) { calls.push(['launchAction', body]); return { id: 'launched', state: 'starting' }; },
  };
}

function fakeConfigStore() {
  const writes = [];
  return {
    writes,
    read: () => ({ config: { roots: [], actions: [] }, version: 'v1' }),
    write(input) {
      writes.push(input);
      if (input.version === 'stale') throw Object.assign(new Error('settings changed elsewhere, reload'), { status: 409 });
      return { config: { roots: ['/r'], actions: [] }, version: 'v2' };
    },
  };
}

function fakeRepos() {
  const repos = { rescans: 0, list: async () => [{ path: '/r/a', name: 'a', remote: 'h/o/a', extra: 'dropped' }], rescan: async () => { repos.rescans += 1; return repos.list(); } };
  return repos;
}

function fakeInbox() {
  const inbox = { refreshes: 0, snapshot: () => ({ items: [], errors: {}, enabled: [], refreshedAt: null, refreshing: false }), refresh: async () => { inbox.refreshes += 1; } };
  return inbox;
}

class FakeHostClient extends EventEmitter {
  constructor() { super(); this.sent = []; }
  attach(id) { this.sent.push(['attach', id]); this.emit('scrollback', { id, data: 'old' }); }
  detach(id) { this.sent.push(['detach', id]); }
  input(id, data) { this.sent.push(['input', id, data]); }
  resize(id, cols, rows) { this.sent.push(['resize', id, cols, rows]); }
  close() { this.closed = true; }
}

async function start(extra = {}) {
  const manager = fakeManager();
  const configStore = fakeConfigStore();
  const repos = fakeRepos();
  const inbox = fakeInbox();
  const hosts = [];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-home-'));
  const app = createApp({ manager, openHost: async () => { const h = new FakeHostClient(); hosts.push(h); return h; }, publicDir, vendor, home, configStore, repos, inbox, bodyLimit: 1000, imageLimit: 2000, ...extra });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  const call = (method, url, { headers = {}, body } = {}) => fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'content-type': 'application/json', ...headers }, body });
  return { app, manager, configStore, repos, inbox, hosts, home, port, call, stop: () => app.close() };
}

test('the index and a script are served, other files in the public folder are not', async () => {
  const s = await start();
  const index = await s.call('GET', '/');
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type'), /text\/html/);
  assert.equal(await index.text(), '<h1>foreman</h1>');
  assert.match((await s.call('GET', '/app.js')).headers.get('content-type'), /javascript/);
  assert.equal((await s.call('GET', '/secret.txt')).status, 404);
  for (const name of fs.readdirSync(new URL('../public', import.meta.url)).filter((f) => f.endsWith('.js'))) fs.writeFileSync(path.join(publicDir, name), 'export {};');
  for (const name of fs.readdirSync(new URL('../public', import.meta.url)).filter((f) => f.endsWith('.js'))) assert.equal((await s.call('GET', `/${name}`)).status, 200, name);
  assert.equal((await s.call('GET', '/vendor/lib.js')).status, 200);
  assert.equal((await s.call('GET', '/vendor/other.js')).status, 404);
  s.stop();
});

test('the session list is JSON', async () => {
  const s = await start();
  const res = await s.call('GET', '/api/sessions');
  assert.deepEqual(await res.json(), [{ id: 'abc', title: 't', state: 'idle', cwd: '/x' }]);
  s.stop();
});

// fetch controls Host and Origin itself, so these two tests speak raw HTTP.
const raw = (port, headers) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: '/api/sessions', method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, (res) => { res.resume(); resolve(res.statusCode); });
  req.on('error', reject);
  req.end('{"cwd":"/x"}');
});

test('a wrong Host or a cross-origin Origin gets 403 and never reaches the manager', async () => {
  const s = await start();
  assert.equal(await raw(s.port, { host: `127.0.0.1:${s.port}`, origin: 'https://evil.example' }), 403);
  assert.equal(await raw(s.port, { host: 'evil.example' }), 403);
  assert.equal(await raw(s.port, { host: `127.0.0.1:${s.port}` }), 201);
  assert.deepEqual(s.manager.calls, [['create', { cwd: '/x' }]]);
  s.stop();
});

test('a POST without application/json gets 415', async () => {
  const s = await start();
  const res = await s.call('POST', '/api/sessions', { headers: { 'content-type': 'text/plain' }, body: '{"cwd":"/x"}' });
  assert.equal(res.status, 415);
  assert.deepEqual(s.manager.calls, []);
  s.stop();
});

test('create, resume and kill pass their input to the manager', async () => {
  const s = await start();
  const created = await s.call('POST', '/api/sessions', { body: JSON.stringify({ cwd: '/x', prompt: 'p' }) });
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { id: 'new', state: 'starting' });
  assert.equal((await s.call('POST', '/api/sessions/abc/resume', { body: '{}' })).status, 200);
  assert.equal((await s.call('POST', '/api/sessions/abc/kill', { body: '{}' })).status, 200);
  assert.deepEqual(s.manager.calls, [['create', { cwd: '/x', prompt: 'p' }], ['resume', 'abc'], ['kill', 'abc']]);
  s.stop();
});

test('an error carrying a status from the manager is returned with that status and its message', async () => {
  const s = await start();
  s.manager.create = async () => { throw Object.assign(new Error('cwd is required'), { status: 400 }); };
  const res = await s.call('POST', '/api/sessions', { body: '{}' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'cwd is required' });
  s.stop();
});

test('invalid JSON is a 400 and an oversized body is a 413', async () => {
  const s = await start();
  assert.equal((await s.call('POST', '/api/sessions', { body: '{oops' })).status, 400);
  assert.equal((await s.call('POST', '/api/sessions', { body: JSON.stringify({ cwd: 'x'.repeat(2000) }) })).status, 413);
  s.stop();
});

test('a hook for a known session is accepted and an unknown one is 404', async () => {
  const s = await start();
  assert.equal((await s.call('POST', '/api/hook', { body: JSON.stringify({ session: 'abc', event: 'Stop' }) })).status, 200);
  assert.equal((await s.call('POST', '/api/hook', { body: JSON.stringify({ session: 'zzz', event: 'Stop' }) })).status, 404);
  assert.equal((await s.call('POST', '/api/hook', { body: JSON.stringify({ event: 'Stop' }) })).status, 400);
  s.stop();
});

test('a pasted image is saved under pastes with its extension and the path is returned', async () => {
  const s = await start();
  const bytes = Buffer.from([137, 80, 78, 71, 1, 2, 3]);
  const res = await s.call('POST', '/api/paste-image', { headers: { 'content-type': 'image/png' }, body: bytes });
  assert.equal(res.status, 200);
  const { path: saved } = await res.json();
  assert.equal(path.dirname(saved), path.join(s.home, 'pastes'));
  assert.match(path.basename(saved), /^\d{8}-\d{6}-\d{3}\.png$/);
  assert.deepEqual(fs.readFileSync(saved), bytes);
  s.stop();
});

test('paste-image refuses other types, an empty body and a body over the cap', async () => {
  const s = await start();
  const post = (type, body) => s.call('POST', '/api/paste-image', { headers: { 'content-type': type }, body });
  assert.equal((await post('application/json', '{}')).status, 415);
  assert.equal((await post('image/svg+xml', '<svg/>')).status, 415);
  assert.equal((await post('image/png', Buffer.alloc(0))).status, 400);
  assert.equal((await post('image/png', Buffer.alloc(3000))).status, 413);
  assert.equal(fs.existsSync(path.join(s.home, 'pastes')), false);
  s.stop();
});

test('GET /api/config returns the config with its version, and a problem when the file was unusable', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/config')).json(), { roots: [], actions: [], version: 'v1' });
  s.configStore.read = () => ({ config: { roots: [] }, version: 'v1', problem: 'bad file' });
  assert.deepEqual(await (await s.call('GET', '/api/config')).json(), { roots: [], version: 'v1', problem: 'bad file' });
  s.stop();
});

test('PUT /api/config hands the body to the store and returns the saved config with the new version; a stale version is 409', async () => {
  const s = await start();
  const ok = await s.call('PUT', '/api/config', { body: JSON.stringify({ roots: ['/r'], version: 'v1' }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { roots: ['/r'], actions: [], version: 'v2' });
  assert.deepEqual(s.configStore.writes, [{ roots: ['/r'], version: 'v1' }]);
  const stale = await s.call('PUT', '/api/config', { body: JSON.stringify({ version: 'stale' }) });
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: 'settings changed elsewhere, reload' });
  assert.equal((await s.call('PUT', '/api/config', { headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  s.stop();
});

test('GET /api/repos lists path, name and remote only, and ?refresh=1 rescans first', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/repos')).json(), [{ path: '/r/a', name: 'a', remote: 'h/o/a' }]);
  assert.equal(s.repos.rescans, 0);
  await s.call('GET', '/api/repos?refresh=1');
  assert.equal(s.repos.rescans, 1);
  s.stop();
});

test('GET /api/inbox returns the snapshot and POST /api/inbox/refresh refreshes, then returns it', async () => {
  const s = await start();
  assert.equal((await (await s.call('GET', '/api/inbox')).json()).refreshing, false);
  assert.equal(s.inbox.refreshes, 0);
  const res = await s.call('POST', '/api/inbox/refresh', { body: '{}' });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).items, []);
  assert.equal(s.inbox.refreshes, 1);
  s.stop();
});

test('POST /api/launch passes the body to the manager and answers 201 with the session', async () => {
  const s = await start();
  const res = await s.call('POST', '/api/launch', { body: JSON.stringify({ action: 'review', key: '4', repo: '/r/a' }) });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { id: 'launched', state: 'starting' });
  assert.deepEqual(s.manager.calls, [['launchAction', { action: 'review', key: '4', repo: '/r/a' }]]);
  s.stop();
});

const openWs = (port, origin) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: origin ? { origin } : {} });
  const messages = [];
  ws.on('message', (d) => messages.push(JSON.parse(d)));
  ws.on('open', () => resolve({ ws, messages }));
  ws.on('unexpected-response', (_req, res) => reject(Object.assign(new Error('refused'), { status: res.statusCode })));
  ws.on('error', reject);
});
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('timed out'); };

test('a WebSocket from another origin, or with none, is refused', async () => {
  const s = await start();
  await assert.rejects(openWs(s.port, 'https://evil.example'), { status: 403 });
  await assert.rejects(openWs(s.port), { status: 403 });
  s.stop();
});

test('a WebSocket gets the session list, attaches a terminal, relays its output and forwards input and resize', async () => {
  const s = await start();
  const { ws, messages } = await openWs(s.port, `http://127.0.0.1:${s.port}`);
  await until(() => messages.some((m) => m.type === 'sessions') && messages.some((m) => m.type === 'inbox'));
  assert.deepEqual(messages.find((m) => m.type === 'inbox'), { type: 'inbox', items: [], errors: {}, enabled: [], refreshedAt: null, refreshing: false });
  assert.deepEqual(messages.find((m) => m.type === 'sessions').sessions, [{ id: 'abc', title: 't', state: 'idle', cwd: '/x' }]);
  ws.send(JSON.stringify({ type: 'attach', id: 'abc' }));
  await until(() => messages.some((m) => m.type === 'scrollback'));
  assert.deepEqual(messages.find((m) => m.type === 'scrollback'), { type: 'scrollback', id: 'abc', data: 'old' });
  s.hosts[0].emit('data', { id: 'abc', data: 'live' });
  s.hosts[0].emit('exit', { id: 'abc', code: 1 });
  await until(() => messages.some((m) => m.type === 'exit'));
  assert.deepEqual(messages.filter((m) => m.type === 'data'), [{ type: 'data', id: 'abc', data: 'live' }]);
  ws.send(JSON.stringify({ type: 'input', id: 'abc', data: 'ls\r' }));
  ws.send(JSON.stringify({ type: 'resize', id: 'abc', cols: 90, rows: 30 }));
  ws.send(JSON.stringify({ type: 'input', id: 'other', data: 'nope' }));
  await until(() => s.hosts[0].sent.some((c) => c[0] === 'resize'));
  assert.deepEqual(s.hosts[0].sent, [['attach', 'abc'], ['input', 'abc', 'ls\r'], ['resize', 'abc', 90, 30]]);
  ws.close();
  await until(() => s.hosts[0].closed);
  s.stop();
});

test('broadcastSessions pushes the current list to every connected page', async () => {
  const s = await start();
  const { ws, messages } = await openWs(s.port, `http://localhost:${s.port}`);
  await until(() => messages.length === 2);
  s.manager.list = () => [{ id: 'z' }];
  s.app.broadcastSessions();
  await until(() => messages.length === 3);
  assert.deepEqual(messages[2], { type: 'sessions', sessions: [{ id: 'z' }] });
  ws.close();
  s.stop();
});

test('broadcastInbox pushes the current snapshot to every connected page', async () => {
  const s = await start();
  const { ws, messages } = await openWs(s.port, `http://localhost:${s.port}`);
  await until(() => messages.length === 2);
  s.inbox.snapshot = () => ({ items: [{ key: '1' }], errors: {}, enabled: ['github'], refreshedAt: 'now', refreshing: false });
  s.app.broadcastInbox();
  await until(() => messages.length === 3);
  assert.deepEqual(messages[2], { type: 'inbox', items: [{ key: '1' }], errors: {}, enabled: ['github'], refreshedAt: 'now', refreshing: false });
  ws.close();
  s.stop();
});
