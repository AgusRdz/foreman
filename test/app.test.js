import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { createAccess } from '../src/server/access.js';
import { createApp } from '../src/server/app.js';
import { createDevices } from '../src/server/devices.js';
import { createPermissions } from '../src/server/permissions.js';
import { createUnread } from '../src/server/unread.js';

const publicDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-pub-')));
fs.writeFileSync(path.join(publicDir, 'index.html'), '<h1>foreman</h1>');
fs.writeFileSync(path.join(publicDir, 'app.js'), 'export {};');
fs.writeFileSync(path.join(publicDir, 'secret.txt'), 'not served');

const KEY = 'k'.repeat(64);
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
    finish(id) { calls.push(['finish', id]); },
    isCurrent: (id, conversation) => id === 'abc' && conversation === 'c1',
    answered(id) { calls.push(['answered', id]); },
    async say(id, text) { calls.push(['say', id, text]); },
    async rename(id, name) { calls.push(['rename', id, name]); if (id === 'ghost') throw Object.assign(new Error('unknown session'), { status: 404 }); },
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
  shutdown() { this.sent.push(['shutdown']); }
  close() { this.closed = true; }
}

function fakeScheduler() {
  const calls = [];
  return {
    calls,
    list: () => [{ id: 'morning', nextRun: 'n', last: null }],
    runNow(id) { calls.push(['runNow', id]); if (id === 'ghost') throw Object.assign(new Error('unknown schedule'), { status: 404 }); return { finished: Promise.resolve() }; },
    logs: (id) => { calls.push(['logs', id]); return [{ file: '20261221-090000-000.log', size: 4 }]; },
    readLog(id, file) { calls.push(['readLog', id, file]); if (file === 'bad') throw Object.assign(new Error('not a log name'), { status: 400 }); return 'hello log\n'; },
  };
}

function fakeFavorites() {
  const sets = [];
  return { sets, list: () => ['/r/a', '/r/gone'], set: (...args) => sets.push(args) };
}

const fakeAutoReview = () => ({ status: () => ({ enabled: true, running: 1, maxParallel: 2, paused: null }) });
const fakeTokens = () => ({ read: async () => ({ abc: { input: 1, output: 2, cacheRead: 3, cacheCreation: 4, context: 8, window: 1000000, percent: 0, model: 'm' } }) });
const fakeDoctor = () => ({ check: async () => ({ checks: [{ id: 'node', label: 'Node.js 22 or newer', ok: true, required: true }], autostart: { supported: true, installed: false } }) });
const fakeUsage = () => ({ read: async () => ({ fiveHour: 12, sevenDay: 34, readAt: 'then' }) });

async function start(extra = {}) {
  const manager = fakeManager();
  const configStore = fakeConfigStore();
  const repos = fakeRepos();
  const inbox = fakeInbox();
  const scheduler = fakeScheduler();
  const hosts = [];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-home-'));
  const opened = [];
  const access = createAccess({ key: KEY, openBrowser: async (url) => { opened.push(url); return true; } });
  const app = createApp({ access, manager, favorites: fakeFavorites(), openHost: async () => { const h = new FakeHostClient(); hosts.push(h); return h; }, publicDir, vendor, home, configStore, repos, inbox, scheduler, autoReview: fakeAutoReview(), usage: fakeUsage(), tokens: fakeTokens(), doctor: fakeDoctor(), bodyLimit: 1000, imageLimit: 2000, ...extra });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  const call = (method, url, { headers = {}, body } = {}) => fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'content-type': 'application/json', 'x-foreman-key': KEY, ...headers }, body });
  return { app, access, opened, manager, configStore, repos, inbox, scheduler, hosts, home, port, call, stop: () => app.close() };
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
  const req = http.request({ host: '127.0.0.1', port, path: '/api/sessions', method: 'POST', headers: { 'content-type': 'application/json', 'x-foreman-key': KEY, ...headers } }, (res) => { res.resume(); resolve(res.statusCode); });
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

test('rename passes the name to the manager, and its refusals keep their status', async () => {
  const s = await start();
  assert.equal((await s.call('POST', '/api/sessions/abc/rename', { body: JSON.stringify({ name: 'Billing' }) })).status, 200);
  assert.deepEqual(s.manager.calls, [['rename', 'abc', 'Billing']]);
  assert.equal((await s.call('POST', '/api/sessions/abc/finish', { body: '{}' })).status, 200);
  assert.deepEqual(s.manager.calls.at(-1), ['finish', 'abc']);
  assert.equal((await s.call('POST', '/api/sessions/ghost/rename', { body: JSON.stringify({ name: 'x' }) })).status, 404);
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

test('a dropped file is saved under pastes with a clean name and the path is returned', async () => {
  const s = await start();
  const res = await s.call('POST', `/api/drop-file?${new URLSearchParams({ name: '../build log.txt' })}`, { headers: { 'content-type': 'application/octet-stream' }, body: 'ok' });
  assert.equal(res.status, 200);
  const { path: saved } = await res.json();
  assert.equal(path.dirname(saved), path.join(s.home, 'pastes'));
  assert.match(path.basename(saved), /^build-log-[0-9a-f]{8}\.txt$/);
  assert.equal(fs.readFileSync(saved, 'utf8'), 'ok');
  s.stop();
});

test('drop-file refuses other body types, an empty file, binaries and a body over the cap', async () => {
  const s = await start({ fileLimit: 2048 });
  const post = (body, type = 'application/octet-stream') => s.call('POST', '/api/drop-file?name=a.png', { headers: { 'content-type': type }, body });
  assert.equal((await post('x', 'text/plain')).status, 415);
  assert.equal((await post('')).status, 400);
  assert.equal((await post(Buffer.from([1, 0, 2]))).status, 415);
  assert.equal((await post(Buffer.alloc(3000, 'a'))).status, 413);
  assert.equal(fs.existsSync(path.join(s.home, 'pastes')), false);
  s.stop();
});

test('GET changes and diff ask for the session and the named file', async () => {
  const s = await start({ changes: { list: async (id) => ({ list: id }), diff: async (id, file) => ({ id, file }) } });
  assert.deepEqual(await (await s.call('GET', '/api/sessions/abc/changes')).json(), { list: 'abc' });
  assert.deepEqual(await (await s.call('GET', '/api/sessions/abc/diff?file=a%20b%2Fc')).json(), { id: 'abc', file: 'a b/c' });
  s.stop();
});

test('GET /api/folders lists the visible subfolders of a folder with its parent, and 400s on one it cannot open', async () => {
  const s = await start();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-folders-'));
  for (const name of ['b', 'a', '.hidden']) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'file.txt'), '');
  const get = (p) => s.call('GET', `/api/folders?path=${encodeURIComponent(p)}`);
  assert.deepEqual(await (await get(dir)).json(), {
    path: dir, parent: path.dirname(dir), folders: ['a', 'b'].map((name) => ({ name, path: path.join(dir, name) })),
  });
  assert.equal((await (await get(path.parse(dir).root)).json()).parent, null);
  assert.equal((await (await get('')).json()).path, os.homedir());
  assert.equal((await get('relative')).status, 400);
  const missing = await get(path.join(dir, 'nope'));
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /cannot open .*ENOENT/);
  s.stop();
});

test('GET /themes.css carries the usable themes under their names, and /api/themes says why another is not offered', async () => {
  const s = await start();
  const dir = path.join(s.home, 'themes');
  const css = async () => (await s.call('GET', '/themes.css')).text();
  const before = await css();
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'sea.css'), '/* :root { x } */ :root { color-scheme: dark; --bg: #012; }');
  fs.writeFileSync(path.join(dir, 'plain.css'), ':root { --bg: #012; }');
  fs.writeFileSync(path.join(dir, 'oled.css'), ':root { color-scheme: dark; }');
  const after = await css();
  const listed = await (await s.call('GET', '/api/themes')).json();
  s.stop();
  assert.equal(before, '');
  assert.equal(after, ':root[data-theme="sea"] { color-scheme: dark; --bg: #012; }\n');
  assert.equal(listed.folder, dir);
  assert.deepEqual(listed.themes.map((t) => [t.id, t.scheme ?? t.problem.slice(0, 20)]), [['oled', 'its name is that of '], ['plain', 'it needs "color-sche'], ['sea', 'dark']]);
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

test('GET /api/repos lists path, name, remote and favorite only, and ?refresh=1 rescans first', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/repos')).json(), [{ path: '/r/a', name: 'a', remote: 'h/o/a', favorite: true }]);
  assert.equal(s.repos.rescans, 0);
  await s.call('GET', '/api/repos?refresh=1');
  assert.equal(s.repos.rescans, 1);
  s.stop();
});

test('a favorite is set only for a repository foreman found', async () => {
  const favorites = fakeFavorites();
  const s = await start({ favorites });
  assert.equal((await s.call('POST', '/api/repos/favorite', { body: JSON.stringify({ path: '/r/a', favorite: false }) })).status, 200);
  assert.equal((await s.call('POST', '/api/repos/favorite', { body: JSON.stringify({ path: '/etc', favorite: true }) })).status, 404);
  assert.deepEqual(favorites.sets, [['/r/a', false]]);
  s.stop();
});

test('a launch refused by a live session names it, so the page can offer to show it', async () => {
  const manager = { ...fakeManager(), launchAction: async () => { throw Object.assign(new Error('busy'), { status: 409, session: 'abc', worktree: true }); } };
  const s = await start({ manager });
  const res = await s.call('POST', '/api/launch', {});
  assert.deepEqual([res.status, await res.json()], [409, { error: 'busy', session: 'abc', worktree: true }]);
  s.stop();
});

test('POST /api/inbox/snooze hides or shows one item by its link', async () => {
  const calls = [];
  const s = await start({ inbox: { ...fakeInbox(), snooze: (...args) => calls.push(args) } });
  await s.call('POST', '/api/inbox/snooze', { body: '{"url":"https://x.example/1","snoozed":true}' });
  await s.call('POST', '/api/inbox/snooze', { body: '{"url":"https://x.example/1"}' });
  assert.deepEqual(calls, [['https://x.example/1', true], ['https://x.example/1', false]]);
  s.stop();
});

test('POST /api/inbox/hold holds or releases the automatic review of one item by its link', async () => {
  const calls = [];
  const s = await start({ inbox: { ...fakeInbox(), hold: (...args) => calls.push(args) } });
  await s.call('POST', '/api/inbox/hold', { body: '{"url":"https://x.example/1","held":true}' });
  await s.call('POST', '/api/inbox/hold', { body: '{"url":"https://x.example/1"}' });
  assert.deepEqual(calls, [['https://x.example/1', true], ['https://x.example/1', false]]);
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

const openWs = (port, origin, key = KEY) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: origin ? { origin } : {} });
  const messages = [];
  ws.on('message', (d) => messages.push(JSON.parse(d)));
  ws.on('open', () => { ws.send(JSON.stringify({ type: 'key', key })); resolve({ ws, messages }); });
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
  await until(() => ['sessions', 'inbox', 'auto-review'].every((type) => messages.some((m) => m.type === type)));
  assert.deepEqual(messages.find((m) => m.type === 'auto-review'), { type: 'auto-review', enabled: true, running: 1, maxParallel: 2, paused: null });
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

test('a page attaches several terminals at once, attaching again replays, and a detached one is silent and takes no input', async () => {
  const s = await start();
  s.manager.list = () => [{ id: 'a' }, { id: 'b' }];
  const { ws, messages } = await openWs(s.port, `http://127.0.0.1:${s.port}`);
  ws.send(JSON.stringify({ type: 'attach', id: 'a' }));
  await until(() => messages.some((m) => m.type === 'scrollback' && m.id === 'a'));
  ws.send(JSON.stringify({ type: 'attach', id: 'b' }));
  await until(() => messages.some((m) => m.type === 'scrollback' && m.id === 'b'));
  s.hosts[0].emit('data', { id: 'a', data: 'from a' });
  s.hosts[0].emit('data', { id: 'b', data: 'from b' });
  await until(() => messages.filter((m) => m.type === 'data').length === 2);
  ws.send(JSON.stringify({ type: 'attach', id: 'a' }));
  ws.send(JSON.stringify({ type: 'detach', id: 'b' }));
  ws.send(JSON.stringify({ type: 'input', id: 'b', data: 'nope' }));
  ws.send(JSON.stringify({ type: 'detach', id: 'b' }));
  ws.send(JSON.stringify({ type: 'input', id: 'a', data: 'yes' }));
  await until(() => s.hosts[0].sent.some((c) => c[0] === 'input'));
  s.hosts[0].emit('data', { id: 'b', data: 'late b' });
  s.hosts[0].emit('data', { id: 'a', data: 'late a' });
  await until(() => messages.some((m) => m.data === 'late a'));
  assert.ok(!messages.some((m) => m.data === 'late b'));
  assert.deepEqual(s.hosts[0].sent, [['attach', 'a'], ['attach', 'b'], ['detach', 'a'], ['attach', 'a'], ['detach', 'b'], ['input', 'a', 'yes']]);
  ws.close();
  s.stop();
});

test('broadcastSessions pushes the current list to every connected page', async () => {
  const s = await start();
  const { ws, messages } = await openWs(s.port, `http://localhost:${s.port}`);
  await until(() => messages.length === 4);
  s.manager.list = () => [{ id: 'z' }];
  s.app.broadcastSessions();
  await until(() => messages.length === 5);
  assert.deepEqual(messages[4], { type: 'sessions', sessions: [{ id: 'z' }] });
  ws.close();
  s.stop();
});

test('broadcastInbox pushes the current snapshot to every connected page', async () => {
  const s = await start();
  const { ws, messages } = await openWs(s.port, `http://localhost:${s.port}`);
  await until(() => messages.length === 4);
  s.inbox.snapshot = () => ({ items: [{ key: '1' }], errors: {}, enabled: ['github'], refreshedAt: 'now', refreshing: false });
  s.app.broadcastInbox();
  await until(() => messages.length === 5);
  assert.deepEqual(messages[4], { type: 'inbox', items: [{ key: '1' }], errors: {}, enabled: ['github'], refreshedAt: 'now', refreshing: false });
  ws.close();
  s.stop();
});

test('broadcastToast, broadcastAutoReview and broadcastSchedules push their message to every connected page', async () => {
  const s = await start();
  const { ws, messages } = await openWs(s.port, `http://localhost:${s.port}`);
  await until(() => messages.length === 4);
  s.app.broadcastToast({ title: 'Auto review started: t', body: 'octo/widgets', url: 'https://github.com/octo/widgets/pull/1' });
  s.app.broadcastAutoReview({ enabled: false, running: 0, maxParallel: 2, paused: null });
  s.app.broadcastSchedules();
  await until(() => messages.length === 7);
  assert.deepEqual(messages.slice(4), [
    { type: 'toast', title: 'Auto review started: t', body: 'octo/widgets', url: 'https://github.com/octo/widgets/pull/1' },
    { type: 'auto-review', enabled: false, running: 0, maxParallel: 2, paused: null },
    { type: 'schedules' },
  ]);
  ws.close();
  s.stop();
});

test('GET /api/schedules lists the schedules, and preview answers the next five runs or a 400 naming the problem', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/schedules')).json(), [{ id: 'morning', nextRun: 'n', last: null }]);
  const ok = await s.call('POST', '/api/schedules/preview', { body: JSON.stringify({ cron: '0 9 * * *', timezone: 'UTC' }) });
  assert.equal(ok.status, 200);
  const { runs } = await ok.json();
  assert.equal(runs.length, 5);
  assert.match(runs[0], /T09:00:00\.000Z$/);
  const bad = await s.call('POST', '/api/schedules/preview', { body: JSON.stringify({ cron: 'nope' }) });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /five/);
  s.stop();
});

test('POST /api/schedules/:id/run starts the run and answers 202 without waiting; an unknown id is 404', async () => {
  const s = await start();
  const res = await s.call('POST', '/api/schedules/morning/run', { body: '{}' });
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { started: true });
  assert.equal((await s.call('POST', '/api/schedules/ghost/run', { body: '{}' })).status, 404);
  assert.deepEqual(s.scheduler.calls, [['runNow', 'morning'], ['runNow', 'ghost']]);
  s.stop();
});

test('the log list and a log file come from the scheduler, the file as plain text, and its refusals keep their status', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/schedules/morning/runs')).json(), [{ file: '20261221-090000-000.log', size: 4, href: s.access.sign('/api/schedules/morning/runs/20261221-090000-000.log') }]);
  const log = await s.call('GET', '/api/schedules/morning/runs/20261221-090000-000.log');
  assert.equal(log.status, 200);
  assert.match(log.headers.get('content-type'), /text\/plain/);
  assert.equal(await log.text(), 'hello log\n');
  assert.equal((await s.call('GET', '/api/schedules/morning/runs/bad')).status, 400);
  assert.equal((await s.call('GET', '/api/schedules/a%2Fb/runs')).status, 404);
  s.stop();
});

test('GET /api/usage and GET /api/auto-review answer what the reader and the runner say', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/usage')).json(), { fiveHour: 12, sevenDay: 34, readAt: 'then' });
  assert.deepEqual(await (await s.call('GET', '/api/auto-review')).json(), { enabled: true, running: 1, maxParallel: 2, paused: null });
  s.stop();
});

test('GET /api/search passes on what was typed, and a refusal comes back as one', async () => {
  const search = { find: async (q) => { if (!q) throw Object.assign(new Error('too short'), { status: 400 }); return [{ session: 'abc', count: 1, q }]; } };
  const s = await start({ search });
  assert.deepEqual(await (await s.call('GET', `/api/search?q=${encodeURIComponent('a b&c')}`)).json(), [{ session: 'abc', count: 1, q: 'a b&c' }]);
  assert.equal((await s.call('GET', '/api/search')).status, 400);
  assert.equal((await s.call('GET', '/api/search?q=x', { headers: { 'x-foreman-key': 'no' } })).status, 401);
  s.stop();
});

test('GET /api/usage with a session reads the account of that session, and refuses an unknown one', async () => {
  const manager = { ...fakeManager(), list: () => [{ id: 'a', claudeDir: '/h/.claude-work' }, { id: 'b' }] };
  const reads = [];
  const s = await start({ manager, usage: { read: async (options) => { reads.push(options?.claudeDir ?? null); return {}; } } });
  for (const query of ['?session=a', '?session=b', '']) assert.equal((await s.call('GET', `/api/usage${query}`)).status, 200);
  assert.deepEqual(reads, ['/h/.claude-work', null, null]);
  assert.equal((await s.call('GET', '/api/usage?session=gone')).status, 404);
  s.stop();
});

test('GET /api/tokens answers the per-session counts and GET /api/doctor answers the checklist', async () => {
  const s = await start();
  assert.deepEqual(await (await s.call('GET', '/api/tokens')).json(), { abc: { input: 1, output: 2, cacheRead: 3, cacheCreation: 4, context: 8, window: 1000000, percent: 0, model: 'm' } });
  assert.deepEqual(await (await s.call('GET', '/api/doctor')).json(), {
    checks: [{ id: 'node', label: 'Node.js 22 or newer', ok: true, required: true }], autostart: { supported: true, installed: false },
  });
  s.stop();
});

test('the scripts the page loads for the token meter, the health block, the themes, the views and the favicon are served', async () => {
  const s = await start();
  for (const name of ['tokens.js', 'health-settings.js', 'themes.js', 'icons.js', 'sessions-list.js', 'detail.js', 'new-session.js', 'style.css']) {
    fs.writeFileSync(path.join(publicDir, name), 'export {};');
    assert.equal((await s.call('GET', `/${name}`)).status, 200, name);
  }
  fs.writeFileSync(path.join(publicDir, 'favicon.svg'), '<svg/>');
  assert.equal((await s.call('GET', '/favicon.svg')).headers.get('content-type'), 'image/svg+xml');
  s.stop();
});

test('pasting an image removes the pasted ones older than a day, and no other file', async () => {
  const s = await start();
  const dir = path.join(s.home, 'pastes');
  fs.mkdirSync(dir);
  const old = new Date(Date.now() - 25 * 3600_000);
  for (const name of ['20260101-000000-000.png', 'mine.png']) {
    fs.writeFileSync(path.join(dir, name), 'x');
    fs.utimesSync(path.join(dir, name), old, old);
  }
  fs.writeFileSync(path.join(dir, '20260102-000000-000.png'), 'x');
  await s.call('POST', '/api/paste-image', { headers: { 'content-type': 'image/png' }, body: 'img' });
  const left = fs.readdirSync(dir);
  assert.deepEqual([left.length, left.includes('mine.png'), left.includes('20260101-000000-000.png')], [3, true, false]);
  s.stop();
});

test('the app manifest and its icons are served with their types, so the page installs as an app', async () => {
  const s = await start();
  fs.writeFileSync(path.join(publicDir, 'manifest.webmanifest'), '{}');
  assert.equal((await s.call('GET', '/manifest.webmanifest')).headers.get('content-type'), 'application/manifest+json');
  for (const name of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) {
    fs.writeFileSync(path.join(publicDir, name), 'png');
    assert.equal((await s.call('GET', `/${name}`)).headers.get('content-type'), 'image/png', name);
  }
  s.stop();
});

test('sounds of one\'s own are listed from the sounds folder and served with their audio type, and nothing else is', async () => {
  const s = await start();
  const sounds = path.join(s.home, 'sounds');
  fs.mkdirSync(sounds, { recursive: true });
  fs.writeFileSync(path.join(sounds, 'ping.mp3'), 'ID3');
  fs.writeFileSync(path.join(sounds, 'Bad.wav'), 'RIFF');
  const listed = await (await s.call('GET', '/api/sounds')).json();
  assert.equal(listed.folder, sounds);
  assert.deepEqual(listed.sounds.map((x) => [x.id, Boolean(x.problem)]), [['own:Bad', true], ['own:ping', false]]);
  const ping = await s.call('GET', '/sounds/ping');
  assert.equal(ping.headers.get('content-type'), 'audio/mpeg');
  assert.equal(await ping.text(), 'ID3');
  for (const bad of ['/sounds/gone', '/sounds/Bad', '/sounds/..%2Fconfig']) assert.equal((await s.call('GET', bad)).status, 404, bad);
  s.stop();
});

test('quit answers, then stops the server; with all it ends the pty-host and its sessions first', async () => {
  let quits = 0;
  const s = await start({ onQuit: () => { quits += 1; } });
  assert.equal((await s.call('POST', '/api/quit', { body: JSON.stringify({}) })).status, 202);
  await until(() => quits === 1);
  assert.equal(s.hosts.length, 0);
  assert.equal((await s.call('POST', '/api/quit', { body: JSON.stringify({ all: true }) })).status, 202);
  await until(() => quits === 2);
  assert.deepEqual(s.hosts[0].sent, [['shutdown']]);
  s.stop();
});

test('a waiting session is told by one page only, the one used last among those that can notify, else by no page', async () => {
  const s = await start();
  const session = { id: 'abc', title: 'Billing', asks: 'Allow?' };
  assert.equal(s.app.notifyInPage(session), false);
  const a = await openWs(s.port, `http://127.0.0.1:${s.port}`);
  const b = await openWs(s.port, `http://127.0.0.1:${s.port}`);
  const c = await openWs(s.port, `http://127.0.0.1:${s.port}`);
  a.ws.send(JSON.stringify({ type: 'page', canNotify: true, active: true }));
  await new Promise((r) => setTimeout(r, 30));
  b.ws.send(JSON.stringify({ type: 'page', canNotify: true, active: true }));
  c.ws.send(JSON.stringify({ type: 'page', canNotify: false, active: true }));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.app.notifyInPage(session), true);
  await until(() => b.messages.some((m) => m.type === 'notify'));
  assert.deepEqual(b.messages.find((m) => m.type === 'notify'), { type: 'notify', id: 'abc', title: 'Billing', asks: 'Allow?' });
  assert.ok(![...a.messages, ...c.messages].some((m) => m.type === 'notify'));
  assert.equal(s.app.noticeInPage({ title: '8% left', body: 'It resets 3pm.' }), true);
  const prs = [{ url: 'https://github.com/octo/widgets/pull/1' }];
  s.app.noticeInPage({ title: '#1 CI failed', body: 'Change', url: prs[0].url, prs });
  await until(() => b.messages.filter((m) => m.type === 'notice').length === 2);
  assert.deepEqual(b.messages.filter((m) => m.type === 'notice')[1], { type: 'notice', title: '#1 CI failed', body: 'Change', url: prs[0].url, prs });
  await until(() => b.messages.some((m) => m.type === 'notice'));
  assert.deepEqual(b.messages.find((m) => m.type === 'notice'), { type: 'notice', title: '8% left', body: 'It resets 3pm.' });
  b.ws.close();
  await new Promise((r) => setTimeout(r, 50));
  s.app.notifyInPage(session);
  await until(() => a.messages.some((m) => m.type === 'notify'));
  a.ws.close();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.app.notifyInPage(session), false);
  c.ws.close();
  s.stop();
});

test('worktrees are listed and removed by path, and a refusal says why', async () => {
  const removed = [];
  const worktrees = {
    list: async () => [{ path: '/r/.claude/worktrees/a', keep: null }],
    async remove(dir) { if (dir !== '/r/.claude/worktrees/a') throw Object.assign(new Error('a is kept: in use'), { status: 409 }); removed.push(dir); },
  };
  const s = await start({ worktrees });
  assert.deepEqual(await (await s.call('GET', '/api/worktrees')).json(), [{ path: '/r/.claude/worktrees/a', keep: null }]);
  assert.equal((await s.call('POST', '/api/worktrees/remove', { body: JSON.stringify({ path: '/r/.claude/worktrees/a' }) })).status, 200);
  const refused = await s.call('POST', '/api/worktrees/remove', { body: JSON.stringify({ path: '/other' }) });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, 'a is kept: in use');
  assert.deepEqual(removed, ['/r/.claude/worktrees/a']);
  s.stop();
});

test('Install hooks writes them as the command does and answers with their state, or why it could not', async () => {
  let installs = 0;
  const s = await start({ hooks: () => ({ missing: installs ? [] : ['Interrupt'] }), installHooks: () => { installs += 1; } });
  const done = await s.call('POST', '/api/hooks/install');
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { missing: [] });
  s.stop();
  const broken = await start({ hooks: () => ({}), installHooks: () => { throw new Error('settings.json is not valid JSON'); } });
  const refused = await broken.call('POST', '/api/hooks/install');
  assert.equal(refused.status, 500);
  assert.equal((await refused.json()).error, 'settings.json is not valid JSON');
  broken.stop();
});

test('the skill an action runs is looked up and opened through the server', async () => {
  const opened = [];
  const skills = { find: (name, account) => ({ name, file: `/h/.claude/skills/${name}/SKILL.md`, exists: name === 'deliver', ...(account && { account }) }), open: (name, account) => { opened.push([name, account]); return { name }; } };
  const s = await start({ skills });
  assert.deepEqual(await (await s.call('GET', '/api/skill?name=deliver')).json(), { name: 'deliver', file: '/h/.claude/skills/deliver/SKILL.md', exists: true });
  assert.equal((await s.call('POST', '/api/skill/open', { body: JSON.stringify({ name: 'deliver' }) })).status, 200);
  assert.equal((await (await s.call('GET', '/api/skill?name=deliver&account=Work')).json()).account, 'Work');
  await s.call('POST', '/api/skill/open', { body: JSON.stringify({ name: 'deliver', account: 'Work' }) });
  assert.deepEqual(opened, [['deliver', undefined], ['deliver', 'Work']]);
  s.stop();
});

test('a pasted image is served by its link, with its type, and a refused one answers why', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-img-app-'));
  const file = path.join(dir, '4.png');
  fs.writeFileSync(file, 'png bytes');
  const images = { find: (link) => { if (link !== 'file:///ok/images/4.png') throw Object.assign(new Error('not an image of a session foreman knows'), { status: 404 }); return { file, type: 'image/png', bytes: 9 }; } };
  const s = await start({ images });
  const ok = await s.call('GET', `/api/claude-image?url=${encodeURIComponent('file:///ok/images/4.png')}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.equal(await ok.text(), 'png bytes');
  const no = await s.call('GET', `/api/claude-image?url=${encodeURIComponent('file:///etc/passwd')}`);
  assert.equal(no.status, 404);
  s.stop();
});

test('without the key nothing of the API answers, while the page itself does, and no other site can show it inside its own', async () => {
  const s = await start();
  for (const headers of [{ 'x-foreman-key': '' }, { 'x-foreman-key': 'wrong' }]) {
    for (const [method, url] of [['GET', '/api/sessions'], ['GET', '/api/config'], ['PUT', '/api/config'], ['POST', '/api/sessions'], ['POST', '/api/schedules/morning/run'], ['POST', '/api/hook'], ['POST', '/api/quit'], ['POST', '/api/code'], ['POST', '/api/paste-image'], ['POST', '/api/drop-file'], ['GET', '/api/none']]) {
      const type = { '/api/paste-image': { 'content-type': 'image/png' }, '/api/drop-file': { 'content-type': 'application/octet-stream' } }[url] ?? {};
      assert.equal((await s.call(method, url, { headers: { ...headers, ...type }, body: method === 'GET' ? undefined : '{}' })).status, 401, `${method} ${url}`);
    }
  }
  assert.deepEqual([s.manager.calls, s.configStore.writes, s.scheduler.calls], [[], [], []]);
  const page = await s.call('GET', '/', { headers: { 'x-foreman-key': '' } });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('content-security-policy'), "frame-ancestors 'none'");
  s.stop();
});

test('a WebSocket without the key learns nothing and is closed, and one that waits gets no news', async () => {
  const s = await start();
  const origin = `http://127.0.0.1:${s.port}`;
  const wrong = await openWs(s.port, origin, 'wrong');
  const code = await new Promise((resolve) => { wrong.ws.on('close', resolve); });
  assert.equal(code, 4401);
  assert.deepEqual(wrong.messages.map((m) => m.type), ['hello']);
  const silent = new WebSocket(`ws://127.0.0.1:${s.port}/ws`, { headers: { origin } });
  const heard = [];
  silent.on('message', (d) => heard.push(JSON.parse(d).type));
  await until(() => heard.length === 1);
  s.app.broadcastSessions();
  const attach = await new Promise((resolve) => { silent.on('close', resolve); silent.send(JSON.stringify({ type: 'attach', id: 'abc' })); });
  assert.equal(attach, 4401);
  assert.deepEqual(heard, ['hello']);
  assert.equal(s.hosts.length, 0);
  s.stop();
});

test('a browser is let in by a one-time code, which only the key or the browser foreman opens can get', async () => {
  const s = await start();
  const none = { 'x-foreman-key': '' };
  const redeem = (code) => s.call('POST', '/api/unlock', { headers: none, body: JSON.stringify({ code }) });
  const { code } = await (await s.call('POST', '/api/code', { body: '{}' })).json();
  assert.deepEqual(await (await redeem(code)).json(), { key: KEY });
  assert.equal((await redeem(code)).status, 403);
  for (const bad of ['x', null, undefined, {}]) assert.equal((await redeem(bad)).status, 403);
  const res = await s.call('POST', '/api/open', { headers: none, body: '{}' });
  assert.deepEqual(await res.json(), { ok: true });
  assert.match(s.opened[0], new RegExp(`^http://127\\.0\\.0\\.1:${s.port}/#unlock=[0-9a-f]{32}$`));
  assert.equal((await s.call('POST', '/api/open', { headers: none, body: '{}' })).status, 429);
  s.stop();
});

test('an address the server signed answers without the key, and no other one does', async () => {
  const s = await start();
  const none = { headers: { 'x-foreman-key': '' } };
  const signed = s.access.sign('/api/schedules/morning/runs/a.log');
  assert.equal((await s.call('GET', signed, none)).status, 200);
  assert.equal((await s.call('GET', signed.replace('a.log', 'b.log'), none)).status, 401);
  assert.equal((await s.call('GET', `${signed}&x=1`, none)).status, 401);
  assert.equal((await s.call('POST', s.access.sign('/api/quit'), { ...none, body: '{}' })).status, 401);
  s.stop();
});

test('the phone page is served, reads conversations and sends messages', async () => {
  const asked = [];
  const conversations = { lastLines: async () => ({ abc: { mine: false, text: 'hi' } }), read: async (id, query) => { asked.push([id, query]); return { messages: [] }; } };
  const s = await start({ conversations });
  fs.writeFileSync(path.join(publicDir, 'phone.html'), '<h1>phone</h1>');
  assert.equal(await (await s.call('GET', '/phone')).text(), '<h1>phone</h1>');
  assert.deepEqual(await (await s.call('GET', '/api/last-lines')).json(), { abc: { mine: false, text: 'hi' } });
  assert.equal((await s.call('GET', '/api/sessions/abc/conversation?after=10&conversation=c')).status, 200);
  assert.deepEqual(asked, [['abc', { after: '10', conversation: 'c' }]]);
  assert.equal((await s.call('POST', '/api/sessions/abc/say', { body: JSON.stringify({ text: 'go on' }) })).status, 200);
  assert.deepEqual(s.manager.calls, [['say', 'abc', 'go on']]);
  s.stop();
});

test('a terminal only watched keeps its size, and is told it and every change of it', async () => {
  const s = await start();
  const origin = `http://127.0.0.1:${s.port}`;
  const [desk, phone] = [await openWs(s.port, origin), await openWs(s.port, origin)];
  phone.ws.send(JSON.stringify({ type: 'attach', id: 'abc', watch: true }));
  await until(() => phone.messages.some((m) => m.type === 'scrollback'));
  assert.deepEqual(phone.messages.filter((m) => m.id).map((m) => m.type), ['size', 'scrollback']);
  phone.ws.send(JSON.stringify({ type: 'resize', id: 'abc', cols: 40, rows: 20 }));
  desk.ws.send(JSON.stringify({ type: 'attach', id: 'abc' }));
  await until(() => desk.messages.some((m) => m.type === 'scrollback'));
  desk.ws.send(JSON.stringify({ type: 'resize', id: 'abc', cols: 150, rows: 50 }));
  await until(() => phone.messages.filter((m) => m.type === 'size').length === 2);
  assert.deepEqual(phone.messages.filter((m) => m.type === 'size'), [{ type: 'size', id: 'abc', cols: 120, rows: 30 }, { type: 'size', id: 'abc', cols: 150, rows: 50 }]);
  assert.ok(!s.hosts.flatMap((h) => h.sent).some((c) => c[1] === 'abc' && c[2] === 40));
  assert.ok(!desk.messages.some((m) => m.type === 'size'));
  for (const { ws } of [desk, phone]) ws.close();
  s.stop();
});

const ADDRESS = 'mac.tail1.ts.net';
// What Tailscale passes on: the Host as the phone asked for it, and the headers it adds.
const PROXIED = { host: ADDRESS, 'x-forwarded-host': ADDRESS, 'x-forwarded-proto': 'https' };

async function startWithPhone(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-remote-'));
  let on = true;
  const access = { isOn: () => on, hasTablet: () => false, address: () => (on ? ADDRESS : null), status: () => ({ on }), check: async () => {}, turnOff: async () => { on = false; }, turnOn: async () => { on = true; } };
  const phone = { access, permissions: createPermissions({ onChange: () => s.app.broadcastPermissions() }), devices: createDevices({ file: path.join(dir, 'devices.json') }), unread: createUnread(path.join(dir, 'read.json'), () => 0) };
  const paired = [];
  const s = await start({ phone, onPaired: (d) => paired.push(d.name), conversations: { read: async () => ({ messages: [] }), lastLines: async () => ({}) }, ...extra });
  const remote = (method, url, { key, body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, path: url, method, headers: { ...PROXIED, 'content-type': 'application/json', ...(key && { 'x-foreman-key': key }), ...headers } }, async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode, text });
    });
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
  const pair = async () => {
    const { code, url } = await (await s.call('POST', '/api/phone-access/pair', { body: JSON.stringify({ kind: 'phone' }) })).json();
    assert.equal(url, `https://${ADDRESS}/#pair=${code}`);
    return JSON.parse((await remote('POST', '/api/pair', { body: { code, name: 'iPhone' } })).text).key;
  };
  const socket = (key, headers = { ...PROXIED, origin: `https://${ADDRESS}` }) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`, { headers });
    const messages = [];
    let closed = null;
    ws.on('message', (d) => messages.push(JSON.parse(d)));
    ws.on('close', (code) => { closed = code; });
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'key', key })); resolve({ ws, messages, closed: () => closed }); });
    ws.on('unexpected-response', (_req, res) => reject(Object.assign(new Error('refused'), { status: res.statusCode })));
    ws.on('error', reject);
  });
  return { ...s, phone, remote, pair, socket, paired };
}

test('at the phone\'s address there is the phone page, and with a key of its own only what that page needs', async () => {
  const s = await startWithPhone();
  fs.writeFileSync(path.join(publicDir, 'phone.html'), '<h1>phone</h1>');
  fs.writeFileSync(path.join(publicDir, 'phone.js'), '');
  assert.equal((await s.remote('GET', '/')).text, '<h1>phone</h1>');
  assert.equal((await s.remote('GET', '/phone.js')).status, 200);
  for (const file of ['/app.js', '/index.html', '/secret.txt']) assert.notEqual((await s.remote('GET', file)).status, 200, file);
  for (const key of [undefined, KEY]) assert.equal((await s.remote('GET', '/api/sessions', { key })).status, 401);
  assert.equal((await s.remote('GET', new URL(s.access.sign('/api/config'), 'http://x').pathname + '?' + s.access.sign('/api/config').split('?')[1])).status, 401);
  assert.equal((await s.remote('POST', '/api/pair', { body: { code: 'WRONG' } })).status, 403);
  const key = await s.pair();
  assert.deepEqual(s.paired, ['iPhone']);
  assert.equal((await s.remote('GET', '/api/sessions', { key })).status, 200);
  assert.equal(JSON.parse((await s.remote('GET', '/api/phone', { key })).text).device.name, 'iPhone');
  assert.equal((await s.remote('POST', '/api/sessions/abc/say', { key, body: { text: 'hi' } })).status, 200);
  for (const [method, url] of [['GET', '/api/config'], ['PUT', '/api/config'], ['GET', '/api/phone-access'], ['POST', '/api/phone-access/pair'], ['POST', '/api/open'], ['POST', '/api/unlock'], ['POST', '/api/code'], ['POST', '/api/sessions'], ['POST', '/api/sessions/abc/kill'], ['POST', '/api/hook'], ['POST', '/api/quit'], ['GET', '/api/folders']]) {
    assert.equal((await s.remote(method, url, { key, ...(method !== 'GET' && { body: {} }) })).status, 404, url);
  }
  assert.equal((await s.call('GET', '/api/sessions', { headers: { 'x-foreman-key': key } })).status, 401);
  assert.deepEqual(s.opened, []);
  s.stop();
});

test('what comes from the internet, under a local name or from another page is refused, and with phone access off all of it', async () => {
  const s = await startWithPhone();
  const key = await s.pair();
  const status = async (headers) => (await s.remote('POST', '/api/sessions/abc/read', { key, headers })).status;
  assert.equal(await status({ origin: `https://${ADDRESS}` }), 200);
  assert.equal(await status({ 'tailscale-funnel-request': '?1' }), 403);
  assert.equal(await status({ host: `127.0.0.1:${s.port}` }), 403);
  for (const origin of ['https://evil.example', `http://${ADDRESS}`, `http://127.0.0.1:${s.port}`]) assert.equal(await status({ origin }), 403, origin);
  await assert.rejects(s.socket(key, PROXIED), { status: 403 });
  assert.equal((await s.call('POST', '/api/phone-access', { body: JSON.stringify({ on: false }) })).status, 200);
  assert.equal(await status({}), 403);
  await assert.rejects(s.socket(key), { status: 403 });
  s.stop();
});

test('a phone hears of its sessions only, never resizes a terminal nor takes the computer\'s notifications, and is cut off when removed', async () => {
  const s = await startWithPhone();
  const key = await s.pair();
  const phone = await s.socket(key);
  await until(() => phone.messages.some((m) => m.type === 'sessions'));
  phone.ws.send(JSON.stringify({ type: 'page', canNotify: true, active: true }));
  phone.ws.send(JSON.stringify({ type: 'attach', id: 'abc' }));
  await until(() => phone.messages.some((m) => m.type === 'scrollback'));
  phone.ws.send(JSON.stringify({ type: 'resize', id: 'abc', cols: 40, rows: 20 }));
  phone.ws.send(JSON.stringify({ type: 'input', id: 'abc', data: 'y' }));
  await until(() => s.hosts[0].sent.some((c) => c[0] === 'input'));
  assert.ok(!s.hosts[0].sent.some((c) => c[0] === 'resize'));
  assert.equal(s.app.notifyInPage({ id: 'abc', title: 't' }), false);
  s.app.broadcastInbox();
  s.app.broadcastToast({ title: 'x' });
  s.app.broadcastSessions();
  await until(() => phone.messages.filter((m) => m.type === 'sessions').length === 2);
  assert.deepEqual([...new Set(phone.messages.map((m) => m.type))].sort(), ['hello', 'permissions', 'scrollback', 'sessions', 'size']);
  for (const wrong of [KEY, 'x']) {
    const other = await s.socket(wrong);
    await until(() => other.closed() === 4401);
  }
  const [{ id }] = s.phone.devices.list();
  assert.equal((await s.call('POST', '/api/phone-access/remove', { body: JSON.stringify({ id }) })).status, 200);
  await until(() => phone.closed() === 4401);
  assert.equal((await s.remote('GET', '/api/sessions', { key })).status, 401);
  s.stop();
});

test('a turn read on the phone is read on the computer', async () => {
  const s = await startWithPhone();
  Object.assign(s.manager.list()[0], { lastAnsweredAt: '2026-12-27T10:00:00.000Z' });
  const key = await s.pair();
  const desk = await openWs(s.port, `http://127.0.0.1:${s.port}`);
  await until(() => desk.messages.some((m) => m.type === 'sessions'));
  assert.equal(desk.messages.find((m) => m.type === 'sessions').sessions[0].unread, true);
  await s.remote('POST', '/api/sessions/abc/read', { key });
  await until(() => desk.messages.filter((m) => m.type === 'sessions').length === 2);
  assert.equal(desk.messages.filter((m) => m.type === 'sessions')[1].sessions[0].unread, false);
  desk.ws.close();
  s.stop();
});

const hookEvent = (event, conversation = 'c1') => ({ body: JSON.stringify({ session: 'abc', conversation, event }) });

test('a permission waits for the phone, is answered once, and only when a device is paired is it asked for at all', async () => {
  const s = await startWithPhone();
  const tell = async (conversation) => (await s.call('POST', '/api/hook', hookEvent('PermissionRequest', conversation))).json();
  const ask = (more) => s.call('POST', '/api/permission', { body: JSON.stringify({ session: 'abc', conversation: 'c1', tool: 'Bash', input: { command: 'ls' }, ...more }) }).then((r) => r.json());
  assert.deepEqual(await tell(), { ok: true });
  assert.deepEqual(await ask(), {});
  const key = await s.pair();
  assert.deepEqual([await tell(), await tell('inner')], [{ ok: true, asks: true }, { ok: true }]);
  assert.deepEqual(await ask({ conversation: 'inner' }), {});
  const phone = await s.socket(key);
  const asks = () => phone.messages.filter((m) => m.type === 'permissions').at(-1)?.asks;
  const reply = (id, body) => s.remote('POST', `/api/permissions/${id}`, { key, body });

  const bash = ask();
  await until(() => asks()?.length === 1);
  const [{ id, tool, input, session }] = asks();
  assert.deepEqual([tool, input, session], ['Bash', { command: 'ls' }, 'abc']);
  assert.equal((await s.remote('POST', `/api/permissions/${id}`, { body: { behavior: 'allow' } })).status, 401);
  assert.equal((await reply(id, { behavior: 'maybe' })).status, 400);
  assert.equal((await reply(id, { behavior: 'allow' })).status, 200);
  assert.deepEqual(await bash, { behavior: 'allow' });
  assert.equal((await reply(id, { behavior: 'allow' })).status, 409);
  assert.deepEqual(s.manager.calls.filter(([c]) => c === 'answered'), [['answered', 'abc']]);

  const question = ask({ tool: 'AskUserQuestion', input: { questions: [{ question: 'A?' }, { question: 'B?' }] } });
  await until(() => asks()[0]?.tool === 'AskUserQuestion');
  assert.equal((await reply(asks()[0].id, { behavior: 'allow', answers: { 'A?': 'x' } })).status, 400);
  assert.equal((await reply(asks()[0].id, { behavior: 'allow', answers: { 'A?': 'x', 'B?': 'y', other: 'z' } })).status, 200);
  assert.deepEqual(await question, { behavior: 'allow', answers: { 'A?': 'x', 'B?': 'y' } });

  const long = ask({ cut: true });
  await until(() => asks()[0]?.cut);
  assert.equal((await reply(asks()[0].id, { behavior: 'allow' })).status, 409);
  assert.equal((await reply(asks()[0].id, { behavior: 'deny' })).status, 200);
  assert.deepEqual(await long, { behavior: 'deny' });
  phone.ws.close();
  s.stop();
});

test('a permission answered in the terminal, of a turn that ended or of a phone that is gone waits no more', async () => {
  const s = await startWithPhone();
  await s.pair();
  const open = () => s.phone.permissions.list().length;
  const body = JSON.stringify({ session: 'abc', conversation: 'c1', tool: 'Bash', input: {} });
  const ask = (signal) => fetch(`http://127.0.0.1:${s.port}/api/permission`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-foreman-key': KEY }, body, signal });
  const stopped = new AbortController();
  const killed = ask(stopped.signal).catch(() => 'killed');
  await until(() => open() === 1);
  stopped.abort();
  assert.equal(await killed, 'killed');
  await until(() => open() === 0);
  for (const end of [() => s.call('POST', '/api/hook', hookEvent('Stop')), () => s.call('POST', '/api/phone-access/remove', { body: JSON.stringify({ id: s.phone.devices.list()[0].id }) })]) {
    const waiting = ask();
    await until(() => open() === 1);
    await s.call('POST', '/api/hook', hookEvent('Stop', 'inner'));
    assert.equal(open(), 1);
    await end();
    assert.deepEqual(await (await waiting).json(), {});
  }
  s.stop();
});
