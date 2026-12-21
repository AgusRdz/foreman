import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInbox } from '../src/server/inbox/index.js';
import { createProviderSet } from '../src/server/inbox/providers.js';

const item = (source, kind, key, over = {}) => ({ source, kind, key: String(key), title: `t${key}`, url: `https://x.example/${key}`, repo: 'octo/widgets', remote: 'example.com/octo/widgets', author: 'alice', draft: false, updatedAt: `2026-12-2${key}T00:00:00Z`, headSha: 's', ci: 'none', ...over });

function setup({ providers, config = { inbox: { pollMinutes: 5 } }, clones = { 'example.com/octo/widgets': '/code/widgets' } } = {}) {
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
  });
  return { inbox, timers, changes, refreshed, state };
}

test('a refresh gathers items from every provider, newest first, each mapped to its local clone or null', async () => {
  const gh = { source: 'github', list: async () => ({ items: [item('github', 'review', 1), item('github', 'mine', 3, { remote: 'example.com/other/repo' })] }) };
  const gl = { source: 'gitlab', list: async () => ({ items: [item('gitlab', 'review', 2)] }) };
  const { inbox, state } = setup({ providers: [gh, gl] });
  assert.deepEqual(inbox.snapshot(), { items: [], errors: {}, enabled: [], refreshedAt: null, refreshing: false });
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
