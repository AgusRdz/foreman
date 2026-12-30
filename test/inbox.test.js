import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInbox } from '../src/server/inbox/index.js';
import { createProviderSet } from '../src/server/inbox/providers.js';
import { createHeld } from '../src/server/inbox/held.js';
import { createRenamed } from '../src/server/inbox/renamed.js';
import { createSnoozed } from '../src/server/inbox/snoozed.js';
import { screenLocked } from '../src/server/screen.js';

const item = (source, kind, key, over = {}) => ({ source, kind, key: String(key), title: `t${key}`, url: `https://x.example/${key}`, repo: 'octo/widgets', remote: 'example.com/octo/widgets', author: 'alice', draft: false, updatedAt: `2026-12-2${key}T00:00:00Z`, headSha: 's', ci: 'none', ...over });

function setup({ providers, extra, config = { inbox: { pollMinutes: 5 } }, clones = { 'example.com/octo/widgets': '/code/widgets' } } = {}) {
  const timers = [];
  const changes = [];
  const refreshed = [];
  const state = { providers, config, now: Date.parse('2026-12-21T12:00:00Z') };
  const inbox = createInbox({
    getConfig: () => state.config,
    getProviders: () => state.providers,
    repos: { list: async () => [], byRemote: (remote) => clones[remote] ?? null },
    onChange: () => changes.push(inbox.snapshot().refreshing),
    onRefreshed: () => refreshed.push(inbox.snapshot().items.length),
    now: () => state.now,
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.cleared = true; },
    ...extra,
  });
  return { inbox, timers, changes, refreshed, state };
}

test('a refresh gathers items from every provider, newest first, each mapped to its local clone or null', async () => {
  const gh = { source: 'github', list: async () => ({ items: [item('github', 'review', 1), item('github', 'mine', 3, { remote: 'example.com/other/repo' })] }) };
  const gl = { source: 'gitlab', list: async () => ({ items: [item('gitlab', 'review', 2)] }) };
  const { inbox, state } = setup({ providers: [gh, gl] });
  // Before the first answer the sources are already known as on, with nothing loaded yet.
  assert.deepEqual(inbox.snapshot(), { items: [], errors: {}, enabled: ['github', 'gitlab'], pending: ['github', 'gitlab'], refreshedAt: null, refreshing: false });
  await inbox.refresh();
  const snap = inbox.snapshot();
  assert.deepEqual(snap.items.map((i) => [i.key, i.clone]), [['3', null], ['2', '/code/widgets'], ['1', '/code/widgets']]);
  assert.deepEqual(snap.enabled, ['github', 'gitlab']);
  assert.equal(snap.refreshedAt, new Date(state.now).toISOString());
  assert.equal(snap.refreshing, false);
});

test('a provider error is kept per source next to the items that did arrive, and a thrown error never escapes', async () => {
  const gh = { source: 'github', list: async () => ({ items: [item('github', 'mine', 1)], error: 'gh failed: not logged in' }) };
  const gl = { source: 'gitlab', list: async () => { throw new Error('boom'); } };
  const { inbox } = setup({ providers: [gh, gl] });
  await inbox.refresh();
  const snap = inbox.snapshot();
  assert.deepEqual(snap.errors, { github: 'gh failed: not logged in', gitlab: 'boom' });
  assert.deepEqual(snap.items.map((i) => i.key), ['1']);
});

test('overlapping refreshes join the running one and listeners hear the start and the end', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const gh = { source: 'github', list: async () => { calls += 1; await gate; return { items: [] }; } };
  const { inbox, changes } = setup({ providers: [gh] });
  const a = inbox.refresh();
  const b = inbox.refresh();
  assert.equal(a, b);
  assert.equal(inbox.snapshot().refreshing, true);
  release();
  await a;
  assert.equal(calls, 1);
  assert.deepEqual(changes, [true, false]);
  await inbox.refresh();
  assert.equal(calls, 2);
});

test('a disabled source leaves nothing behind: its old items and errors go when the providers change', async () => {
  const gh = { source: 'github', list: async () => ({ items: [item('github', 'review', 1)], error: 'e' }) };
  const gl = { source: 'gitlab', list: async () => ({ items: [item('gitlab', 'review', 2)] }) };
  const { inbox, state } = setup({ providers: [gh, gl] });
  await inbox.refresh();
  state.providers = [gl];
  await inbox.refresh();
  const snap = inbox.snapshot();
  assert.deepEqual(snap.items.map((i) => i.source), ['gitlab']);
  assert.deepEqual(snap.errors, {});
  assert.deepEqual(snap.enabled, ['gitlab']);
});

test('after start the next refresh is scheduled pollMinutes later, and every refresh re-arms the timer', async () => {
  const gh = { source: 'github', list: async () => ({ items: [] }) };
  const { inbox, timers, state } = setup({ providers: [gh] });
  await inbox.start();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 5 * 60_000);
  state.config = { inbox: { pollMinutes: 2 } };
  await inbox.refresh();
  assert.equal(timers[0].cleared, true);
  assert.equal(timers.at(-1).ms, 2 * 60_000);
});

test('a refresh before start does not start polling, and the timer firing refreshes again', async () => {
  let calls = 0;
  const gh = { source: 'github', list: async () => { calls += 1; return { items: [] }; } };
  const { inbox, timers } = setup({ providers: [gh] });
  await inbox.refresh();
  assert.equal(timers.length, 0);
  await inbox.start();
  timers.at(-1).fn();
  await inbox.refresh();
  assert.equal(calls, 3);
});

test('with nothing enabled a refresh is empty and still stamps the time', async () => {
  const { inbox } = setup({ providers: [] });
  await inbox.refresh();
  assert.equal(inbox.snapshot().refreshedAt !== null, true);
  assert.deepEqual(inbox.snapshot().enabled, []);
});

test('the provider set builds only the enabled sources and reuses a gitlab provider for the same host', () => {
  const set = createProviderSet({ run: async () => '[]' });
  assert.deepEqual(set.forConfig({ inbox: { github: { enabled: false }, gitlab: { enabled: false } } }), []);
  const both = set.forConfig({ inbox: { github: { enabled: true }, gitlab: { enabled: true, host: 'git.example.org' } } });
  assert.deepEqual(both.map((p) => p.source), ['github', 'gitlab']);
  const again = set.forConfig({ inbox: { github: { enabled: false }, gitlab: { enabled: true, host: 'git.example.org' } } });
  assert.equal(again[0], both[1]);
  assert.notEqual(set.forConfig({ inbox: { github: { enabled: false }, gitlab: { enabled: true, host: 'other.example.org' } } })[0], both[1]);
});

test('onRefreshed is called once per finished refresh, when the snapshot already holds the new items', async () => {
  const gh = { source: 'github', list: async () => ({ items: [item('github', 'review', 1)] }) };
  const { inbox, refreshed } = setup({ providers: [gh] });
  assert.deepEqual(refreshed, []);
  await inbox.refresh();
  await inbox.refresh();
  assert.deepEqual(refreshed, [1, 1]);
});

const tmpFile = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-inbox-')), 'home', name);

test('a snoozed review request is marked until it changes, survives a failed refresh, and only review requests can be snoozed', async () => {
  const file = tmpFile('snoozed.json');
  let answer = { items: [item('github', 'review', 1), item('github', 'mine', 2)] };
  const { inbox } = setup({ providers: [{ source: 'github', list: async () => answer }], extra: { snoozed: createSnoozed(file) } });
  const marked = () => inbox.snapshot().items.filter((i) => i.snoozed).map((i) => i.key);
  await inbox.refresh();
  assert.throws(() => inbox.snooze('https://x.example/2', true), { status: 404 });
  inbox.snooze('https://x.example/1', true);
  assert.deepEqual(marked(), ['1']);
  const before = answer;
  answer = { items: [], error: 'offline' };
  await inbox.refresh();
  answer = before;
  await inbox.refresh();
  assert.deepEqual(marked(), ['1']);
  answer = { items: [item('github', 'review', 1, { updatedAt: '2026-12-25T00:00:00Z' })] };
  await inbox.refresh();
  assert.deepEqual(marked(), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {});
  inbox.snooze('https://x.example/1', true);
  inbox.snooze('https://x.example/1', false);
  assert.deepEqual(marked(), []);
});

test('a review request on hold is marked through any change, its absence and a restart, until it is released, which refreshes', async () => {
  const file = tmpFile('held-reviews.json');
  let answer = { items: [item('github', 'review', 1), item('github', 'mine', 2)] };
  const start = () => setup({ providers: [{ source: 'github', list: async () => answer }], extra: { held: createHeld(file) } });
  const { inbox, refreshed } = start();
  const marked = (of) => of.snapshot().items.filter((i) => i.held).map((i) => i.key);
  await inbox.refresh();
  assert.throws(() => inbox.hold('https://x.example/2', true), { status: 404 });
  inbox.hold('https://x.example/1', true);
  assert.deepEqual([marked(inbox), refreshed.length], [['1'], 1]);
  answer = { items: [] };
  await inbox.refresh();
  answer = { items: [item('github', 'review', 1, { updatedAt: '2026-12-25T00:00:00Z', headSha: 'pushed' })] };
  await inbox.refresh();
  assert.deepEqual(marked(inbox), ['1']);
  const again = start();
  await again.inbox.refresh();
  assert.deepEqual(marked(again.inbox), ['1']);
  again.inbox.hold('https://x.example/1', false);
  await again.inbox.refresh();
  assert.deepEqual([marked(again.inbox), again.refreshed.length], [[], 2]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

test('a damaged file of holds holds nothing', async () => {
  for (const text of ['{ not json', '{"a":1}', '[5]']) {
    const file = tmpFile('held-reviews.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    assert.equal(createHeld(file).has(item('github', 'review', 1)), false, text);
  }
});

test('with hours set, a poll outside them or behind a locked screen is skipped and the next one still comes', async () => {
  let calls = 0;
  let locked = false;
  const config = { inbox: { pollMinutes: 5, activeHours: { days: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '18:00' } } };
  const { inbox, timers, state } = setup({ providers: [{ source: 'github', list: async () => { calls += 1; return { items: [] }; } }], config, extra: { isLocked: async () => locked } });
  const poll = async () => { await timers.at(-1).fn(); await new Promise((r) => { setTimeout(r, 5); }); };
  state.now = new Date(2026, 11, 21, 7, 0).getTime();
  await inbox.start();
  assert.equal(calls, 1);
  await poll();
  assert.deepEqual([calls, timers.length], [1, 2]);
  state.now = new Date(2026, 11, 21, 9, 0).getTime();
  locked = true;
  await poll();
  assert.deepEqual([calls, timers.length], [1, 3]);
  locked = false;
  await poll();
  assert.equal(calls, 2);
});

test('a poll goes ahead outside the hours and behind a locked screen while auto-review needs it', async () => {
  let calls = 0;
  let needed = true;
  const config = { inbox: { pollMinutes: 5, activeHours: { days: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '18:00' } } };
  const { inbox, timers, state } = setup({ providers: [{ source: 'github', list: async () => { calls += 1; return { items: [] }; } }], config, extra: { isLocked: async () => true, isNeeded: () => needed } });
  const poll = async () => { await timers.at(-1).fn(); await new Promise((r) => { setTimeout(r, 5); }); };
  state.now = new Date(2026, 11, 21, 3, 0).getTime();
  await inbox.start();
  await poll();
  assert.equal(calls, 2);
  needed = false;
  await poll();
  assert.equal(calls, 2);
});

test('a clone whose origin has the old path of a renamed project is found by its id, asked for once', async () => {
  const file = tmpFile('project-ids.json');
  const repos = [{ path: '/code/old', remote: 'example.com/octo/old-name' }, { path: '/code/far', remote: 'example.com/else/thing' }, { path: '/code/gone', remote: 'example.com/octo/gone' }];
  const asked = [];
  const lookups = { github: async (p) => { asked.push(p); if (p === 'octo/gone') throw new Error('404'); return 42; } };
  const items = [item('github', 'review', 1, { projectId: '42' })];
  const find = createRenamed(file);
  assert.deepEqual([...await find(items, repos, lookups)], [['example.com/octo/widgets', '/code/old']]);
  assert.deepEqual(asked.sort(), ['octo/gone', 'octo/old-name']);
  await find(items, repos, lookups);
  await createRenamed(file)(items, repos.slice(0, 1), lookups);
  assert.equal(asked.length, 2);
  assert.equal((await find([{ ...items[0], projectId: '43' }], repos, lookups)).size, 0);

  const { inbox } = setup({ clones: {}, providers: [{ source: 'github', projectId: lookups.github, list: async () => ({ items }) }], extra: { repos: { list: async () => repos, byRemote: () => null }, findRenamed: find } });
  await inbox.refresh();
  assert.deepEqual(inbox.snapshot().items.map((i) => [i.clone, i.oldOrigin]), [['/code/old', true]]);
});

test('the lock state is read from the system, and counts as unlocked when it cannot be', async () => {
  const says = (stdout, err = null) => (_file, _args, _options, done) => done(err, stdout);
  assert.equal(await screenLocked({ platform: 'darwin', run: says('"CGSSessionScreenIsLocked"=Yes') }), true);
  assert.equal(await screenLocked({ platform: 'darwin', run: says('"kCGSSessionOnConsoleKey"=Yes') }), false);
  assert.equal(await screenLocked({ platform: 'win32', run: says('LogonUI.exe   812 Console') }), true);
  assert.equal(await screenLocked({ platform: 'win32', run: says('', new Error('no')) }), false);
  assert.equal(await screenLocked({ platform: 'linux' }), false);
});
