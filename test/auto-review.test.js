import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withinActiveHours } from '../src/server/active-hours.js';
import { createAutoReview } from '../src/server/auto-review.js';

// 2026-12-21 is a Monday.
const T0 = Date.parse('2026-12-21T12:00:00');
const MIN = 60_000;
const KEY = 'github:github.com/octo/widgets#1';

const item = (key, over = {}) => ({
  source: 'github', kind: 'review', key: String(key), title: `t${key}`, url: `https://github.com/octo/widgets/pull/${key}`, repo: 'octo/widgets', remote: 'github.com/octo/widgets',
  author: 'alice', draft: false, updatedAt: `2026-12-1${key}T00:00:00Z`, headSha: `sha${key}`, ci: 'success', clone: '/code/widgets', ...over,
});
const OK_USAGE = { fiveHour: 10, sevenDay: 20, readAt: 'x' };

function setup({ config = {}, items = [item(1)], sessions = [], usage = OK_USAGE, ledger } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-auto-'));
  const ledgerFile = path.join(dir, 'auto-review.json');
  if (ledger) fs.writeFileSync(ledgerFile, JSON.stringify({ version: 1, prs: ledger }));
  const state = { items, sessions, usage, now: T0, launches: [], toasts: [], usageReads: 0, statuses: [], timers: [], launchError: null };
  state.config = { autoReview: { enabled: true, action: 'review', maxParallel: 2, maxRoundsPerPr: 3, rereviewOnPush: false, usageMax5h: null, usageMax7d: null, activeHours: null, ...config } };
  const build = () => createAutoReview({
    getConfig: () => state.config,
    getItems: () => state.items,
    getSessions: () => state.sessions,
    launch: async (req) => { state.launches.push(req); if (state.launchError) throw state.launchError; return { id: `s${state.launches.length}` }; },
    usage: { read: async ({ fresh, claudeDir } = {}) => { state.usageReads += fresh ? 1 : 0; state.usageDir = claudeDir; return state.usageOf?.(claudeDir) ?? state.usage; } },
    toast: (t) => state.toasts.push(t),
    ledgerFile, now: () => state.now,
    onChange: (status) => state.statuses.push(status),
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false, unref() {} }; state.timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.cleared = true; },
  });
  const ledgerNow = () => JSON.parse(fs.readFileSync(ledgerFile, 'utf8')).prs;
  return { state, build, auto: build(), ledgerNow, ledgerFile };
}

test('a review request with a clone is launched through the action with its item and clone, then recorded and announced', async () => {
  const { auto, state, ledgerNow } = setup();
  await auto.evaluate();
  assert.deepEqual(state.launches, [{ action: 'review', item: { key: '1', url: 'https://github.com/octo/widgets/pull/1', repo: 'octo/widgets', title: 't1' }, repo: '/code/widgets' }]);
  assert.deepEqual(ledgerNow()[KEY], { reviewedShas: ['sha1'], rounds: 1, sessionId: 's1' });
  assert.deepEqual(state.toasts, [{ title: 'Auto review started: t1', body: 'octo/widgets', url: 'https://github.com/octo/widgets/pull/1' }]);
});

test('nothing launches while it is off or has no action, or outside the active hours', async () => {
  for (const config of [{ enabled: false }, { action: null }, { activeHours: { days: [2], start: '08:00', end: '18:00' } }, { activeHours: { days: [1], start: '13:00', end: '18:00' } }]) {
    const { auto, state } = setup({ config });
    await auto.evaluate();
    assert.equal(state.launches.length, 0, JSON.stringify(config));
  }
  const inside = setup({ config: { activeHours: { days: [1], start: '08:00', end: '18:00' } } });
  await inside.auto.evaluate();
  assert.equal(inside.state.launches.length, 1);
});

test('drafts, your own PRs, PRs with no local clone and PRs without a head are skipped', async () => {
  const { auto, state } = setup({ items: [item(1, { draft: true }), item(2, { kind: 'mine' }), item(3, { clone: null }), item(4, { headSha: undefined }), item(5)] });
  await auto.evaluate();
  assert.deepEqual(state.launches.map((l) => l.item.key), ['5']);
});

test('a PR that is only assigned to me is reviewed like one that asks for my review', async () => {
  const { auto, state } = setup({ items: [item(1, { assigned: true })] });
  await auto.evaluate();
  assert.deepEqual(state.launches.map((l) => l.item.key), ['1']);
});

test('the oldest update goes first, and no more than maxParallel run at once', async () => {
  const { auto, state } = setup({ config: { maxParallel: 2 }, items: [item(3), item(1), item(2)] });
  await auto.evaluate();
  assert.deepEqual(state.launches.map((l) => l.item.key), ['1', '2']);
});

test('a head that was already reviewed is never launched again, even after a restart', async () => {
  const { auto, state, build } = setup();
  await auto.evaluate();
  await auto.evaluate();
  assert.equal(state.launches.length, 1);
  const restarted = build();
  await restarted.evaluate();
  assert.equal(state.launches.length, 1);
});

test('a new head on a reviewed PR needs rereviewOnPush and a round to spare', async () => {
  const ledger = { [KEY]: { reviewedShas: ['old'], rounds: 1 } };
  const off = setup({ ledger, items: [item(1, { headSha: 'new' })] });
  await off.auto.evaluate();
  assert.equal(off.state.launches.length, 0);
  const on = setup({ ledger, config: { rereviewOnPush: true }, items: [item(1, { headSha: 'new' })] });
  await on.auto.evaluate();
  assert.equal(on.state.launches.length, 1);
  assert.deepEqual(on.ledgerNow()[KEY], { reviewedShas: ['old', 'new'], rounds: 2, sessionId: 's1' });
  const spent = setup({ ledger: { [KEY]: { reviewedShas: ['a', 'b', 'c'], rounds: 3 } }, config: { rereviewOnPush: true, maxRoundsPerPr: 3 }, items: [item(1, { headSha: 'new' })] });
  await spent.auto.evaluate();
  assert.equal(spent.state.launches.length, 0);
});

test('a head with CI settled launches, one whose CI is still running waits', async () => {
  for (const ci of ['success', 'failed', 'none']) {
    const { auto, state } = setup({ items: [item(1, { ci })] });
    await auto.evaluate();
    assert.equal(state.launches.length, 1, ci);
  }
  const { auto, state } = setup({ items: [item(1, { ci: 'running' })] });
  await auto.evaluate();
  assert.equal(state.launches.length, 0);
});

test('running CI is waited on for 90 minutes from first seen, counted per head and kept across a restart', async () => {
  const { auto, state, build, ledgerNow } = setup({ items: [item(1, { ci: 'running' })] });
  await auto.evaluate();
  assert.deepEqual(ledgerNow()[KEY].pending, { sha: 'sha1', at: new Date(T0).toISOString() });
  state.now += 89 * MIN;
  await build().evaluate();
  assert.equal(state.launches.length, 0);
  state.now += 2 * MIN;
  await build().evaluate();
  assert.equal(state.launches.length, 1);
  assert.equal(ledgerNow()[KEY].pending, undefined);
});

test('a new head starts its own CI wait', async () => {
  const { auto, state } = setup({ items: [item(1, { ci: 'running', headSha: 'a' })] });
  await auto.evaluate();
  state.now += 80 * MIN;
  state.items = [item(1, { ci: 'running', headSha: 'b' })];
  state.now += 20 * MIN;
  await auto.evaluate();
  assert.equal(state.launches.length, 0);
});

const live = (id, over = {}) => ({ id, state: 'working', ...over });

test('sessions that are still live count against maxParallel; ended ones and idle ones that already answered do not', async () => {
  const ledger = { 'github:github.com/octo/widgets#7': { reviewedShas: ['x'], rounds: 1, sessionId: 'a' }, 'github:github.com/octo/widgets#8': { reviewedShas: ['x'], rounds: 1, sessionId: 'b' } };
  const full = setup({ ledger, config: { maxParallel: 2 }, sessions: [live('a'), live('b', { state: 'waiting' })] });
  await full.auto.evaluate();
  assert.equal(full.state.launches.length, 0);
  const idleNoAnswer = setup({ ledger, config: { maxParallel: 2 }, sessions: [live('a'), live('b', { state: 'idle' })] });
  await idleNoAnswer.auto.evaluate();
  assert.equal(idleNoAnswer.state.launches.length, 0);
  const freed = setup({ ledger, config: { maxParallel: 2 }, sessions: [live('a', { state: 'ended' }), live('b', { state: 'idle', lastAnsweredAt: 'then' })] });
  await freed.auto.evaluate();
  assert.equal(freed.state.launches.length, 1);
  const one = setup({ ledger, config: { maxParallel: 2 }, items: [item(1), item(2)], sessions: [live('a'), live('b', { state: 'ended' })] });
  await one.auto.evaluate();
  assert.equal(one.state.launches.length, 1);
});

test('the usage is not read when no limit is set, nor when nothing is ready to launch', async () => {
  const noLimit = setup();
  await noLimit.auto.evaluate();
  assert.equal(noLimit.state.usageReads, 0);
  const idle = setup({ config: { usageMax5h: 80 }, items: [item(1, { draft: true })] });
  await idle.auto.evaluate();
  assert.equal(idle.state.usageReads, 0);
});

test('with limits set, usage is read fresh once per evaluation and launches go ahead while under the limits', async () => {
  const { auto, state } = setup({ config: { usageMax5h: 80, usageMax7d: 90 }, items: [item(1), item(2)] });
  await auto.evaluate();
  assert.equal(state.usageReads, 1);
  assert.equal(state.launches.length, 2);
});

test('a limit that is reached blocks every launch and raises one toast per distinct reason until it clears', async () => {
  const { auto, state } = setup({ config: { usageMax5h: 80, usageMax7d: 90 }, usage: { fiveHour: 82, sevenDay: 20 } });
  await auto.evaluate();
  await auto.evaluate();
  assert.equal(state.launches.length, 0);
  assert.deepEqual(state.toasts, [{ title: 'Auto review paused', body: '5h usage 82% (limit 80%)' }]);
  assert.equal(auto.status().paused, '5h usage 82%');
  state.usage = { fiveHour: 50, sevenDay: 95 };
  await auto.evaluate();
  assert.deepEqual(state.toasts.map((t) => t.body), ['5h usage 82% (limit 80%)', '7d usage 95% (limit 90%)']);
  state.usage = { fiveHour: 50, sevenDay: 50 };
  await auto.evaluate();
  assert.equal(state.launches.length, 1);
  assert.equal(auto.status().paused, null);
  state.usage = { fiveHour: 90, sevenDay: 50 };
  state.items = [item(2)];
  await auto.evaluate();
  assert.equal(state.toasts.filter((t) => t.title === 'Auto review paused').length, 3);
});

test('the limits look at the usage of the account the action runs with, and say which it is', async () => {
  const { auto, state } = setup({ config: { usageMax5h: 80 }, usage: { fiveHour: 82, sevenDay: 20 } });
  state.config.accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  state.config.actions = [{ id: 'review', account: 'Work' }];
  await auto.evaluate();
  assert.equal(state.usageDir, '/h/.claude-work');
  assert.equal(state.launches.length, 0);
  state.config.actions = [{ id: 'review' }];
  await auto.evaluate();
  assert.equal(state.usageDir, undefined);
  assert.deepEqual(state.toasts.map((t) => t.body), ['5h usage of Work 82% (limit 80%)', '5h usage 82% (limit 80%)']);
});

test('when the repository chooses the account, one at its limit holds back only its own reviews, and is told once', async () => {
  const { auto, state } = setup({ config: { usageMax5h: 80, maxParallel: 5 }, items: [item(1, { clone: '/work/a' }), item(2, { clone: '/own/b' }), item(3, { clone: '/work/c' })] });
  state.config.accounts = [{ name: 'Work', folder: '/h/.claude-work', repos: ['/work'] }];
  state.config.actions = [{ id: 'review' }];
  const used = { '/h/.claude-work': 90, undefined: 10 };
  const read = [];
  state.usage = null;
  state.usageOf = (dir) => { read.push(dir); return { fiveHour: used[dir], sevenDay: 0 }; };
  await auto.evaluate();
  assert.deepEqual(read, ['/h/.claude-work', undefined], 'once for each');
  assert.deepEqual(state.launches.map((l) => l.repo), ['/own/b']);
  assert.equal(auto.status().paused, '5h usage 90%');
  await auto.evaluate();
  assert.deepEqual(state.toasts.filter((t) => t.title === 'Auto review paused').map((t) => t.body), ['5h usage of Work 90% (limit 80%)']);
  used['/h/.claude-work'] = 20;
  await auto.evaluate();
  assert.deepEqual(state.launches.map((l) => l.repo), ['/own/b', '/work/a', '/work/c']);
  assert.equal(auto.status().paused, null);
});

test('unreadable usage launches nothing and says so once; a window with no limit does not need to be readable', async () => {
  const { auto, state } = setup({ config: { usageMax5h: 80 }, usage: { fiveHour: null, sevenDay: null, error: 'claude failed' } });
  await auto.evaluate();
  await auto.evaluate();
  assert.equal(state.launches.length, 0);
  assert.deepEqual(state.toasts, [{ title: 'Auto review paused', body: 'usage unreadable: claude failed' }]);
  assert.equal(auto.status().paused, 'usage unreadable');
  const weeklyMissing = setup({ config: { usageMax5h: 80 }, usage: { fiveHour: 10, sevenDay: null } });
  await weeklyMissing.auto.evaluate();
  assert.equal(weeklyMissing.state.launches.length, 1);
  const fiveMissing = setup({ config: { usageMax7d: 80 }, usage: { fiveHour: null, sevenDay: 10 } });
  await fiveMissing.auto.evaluate();
  assert.equal(fiveMissing.state.launches.length, 1);
  const bothSetOneMissing = setup({ config: { usageMax5h: 80, usageMax7d: 80 }, usage: { fiveHour: 10, sevenDay: null } });
  await bothSetOneMissing.auto.evaluate();
  assert.equal(bothSetOneMissing.state.launches.length, 0);
});

test('a refused launch (409) is quietly retried on the next evaluation and leaves no trace in the ledger', async () => {
  const { auto, state, ledgerNow } = setup();
  state.launchError = Object.assign(new Error('already has a live session'), { status: 409 });
  await auto.evaluate();
  assert.deepEqual(state.toasts, []);
  assert.deepEqual(ledgerNow()[KEY] ?? null, null);
  state.launchError = null;
  await auto.evaluate();
  assert.equal(state.launches.length, 2);
  assert.equal(ledgerNow()[KEY].rounds, 1);
});

test('any other launch failure raises one toast, rolls the ledger back, and does not stop the next item', async () => {
  const { auto, state, ledgerNow } = setup({ items: [item(1), item(2)] });
  state.launchError = Object.assign(new Error('claude was not found on PATH'), { status: 400 });
  await auto.evaluate();
  await auto.evaluate();
  assert.deepEqual(state.toasts.map((t) => [t.title, t.body]), [['Auto review failed: t1', 'claude was not found on PATH'], ['Auto review failed: t2', 'claude was not found on PATH']]);
  assert.deepEqual(ledgerNow()[KEY] ?? null, null);
});

test('the status reports on, how many reviews run, the limit, and why it is paused', async () => {
  const { auto, state } = setup({ ledger: { [KEY]: { reviewedShas: ['x'], rounds: 1, sessionId: 'a' } }, sessions: [live('a')], items: [], config: { maxParallel: 3 } });
  await auto.evaluate();
  assert.deepEqual(auto.status(), { enabled: true, running: 1, maxParallel: 3, paused: null });
  state.config.autoReview.activeHours = { days: [2], start: '08:00', end: '18:00' };
  await auto.evaluate();
  assert.equal(auto.status().paused, 'outside active hours');
  state.config.autoReview.enabled = false;
  await auto.evaluate();
  assert.deepEqual(auto.status(), { enabled: false, running: 1, maxParallel: 3, paused: null });
  assert.equal(state.statuses.at(-1).enabled, false);
});

test('a one-minute tick is armed while a review is in flight, re-evaluates when it fires, and is not armed otherwise', async () => {
  const idle = setup({ items: [] });
  await idle.auto.evaluate();
  assert.equal(idle.state.timers.length, 0);
  const { auto, state } = setup({ ledger: { [KEY]: { reviewedShas: ['x'], rounds: 1, sessionId: 'a' } }, sessions: [live('a')], items: [] });
  await auto.evaluate();
  assert.deepEqual(state.timers.map((t) => t.ms), [MIN]);
  state.sessions = [live('a', { state: 'ended' })];
  await state.timers[0].fn();
  assert.equal(auto.status().running, 0);
  assert.equal(state.timers.length, 1);
});

test('active hours: listed days only, the window may wrap midnight, and none means always', () => {
  const at = (iso) => new Date(`${iso}`);
  const hours = { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' };
  assert.equal(withinActiveHours(null, at('2026-12-26T03:00:00')), true);
  assert.equal(withinActiveHours(hours, at('2026-12-21T08:00:00')), true);
  assert.equal(withinActiveHours(hours, at('2026-12-21T17:59:00')), true);
  assert.equal(withinActiveHours(hours, at('2026-12-21T18:00:00')), false);
  assert.equal(withinActiveHours(hours, at('2026-12-21T07:59:00')), false);
  assert.equal(withinActiveHours(hours, at('2026-12-26T10:00:00')), false);
  const night = { days: [5], start: '22:00', end: '06:00' };
  assert.equal(withinActiveHours(night, at('2026-12-25T23:00:00')), true);
  assert.equal(withinActiveHours(night, at('2026-12-26T05:00:00')), true);
  assert.equal(withinActiveHours(night, at('2026-12-26T07:00:00')), false);
  assert.equal(withinActiveHours(night, at('2026-12-25T05:00:00')), false);
  assert.equal(withinActiveHours({ days: [7], start: '00:00', end: '23:59' }, at('2026-12-27T12:00:00')), true);
});

test('an interrupted review gives its place to the next one; one an API error stopped keeps it, and the status says why', async () => {
  const ledger = { x: { reviewedShas: ['a'], rounds: 1, sessionId: 'a' } };
  const stopped = (why) => [{ id: 'a', state: 'idle', stopped: { why, at: 'then' } }];
  const interrupted = setup({ ledger, config: { maxParallel: 1 }, sessions: stopped('interrupted') });
  await interrupted.auto.evaluate();
  assert.equal(interrupted.state.launches.length, 1);
  const cleared = setup({ ledger, config: { maxParallel: 1 }, sessions: [{ id: 'a', state: 'idle', stopped: null, conversation: 'b', conversations: ['b'] }] });
  assert.equal(cleared.auto.status().running, 0, 'nor does one I cleared');
  const failed = setup({ ledger, config: { maxParallel: 1 }, sessions: stopped('rate_limit') });
  await failed.auto.evaluate();
  assert.equal(failed.state.launches.length, 0);
  assert.deepEqual(failed.auto.status(), { enabled: true, running: 1, maxParallel: 1, paused: 'a review stopped on an error' });
});

test('it is due while it is on, has an action and is within its hours, which are always when none are set', () => {
  const due = (config) => setup({ config }).auto.isDue();
  assert.equal(due({}), true);
  assert.equal(due({ activeHours: { days: [1], start: '08:00', end: '18:00' } }), true);
  assert.equal(due({ activeHours: { days: [2], start: '08:00', end: '18:00' } }), false);
  assert.equal(due({ enabled: false }), false);
  assert.equal(due({ action: null }), false);
});

test('a PR on hold is not reviewed whatever is pushed, takes nobody else\'s turn, and is reviewed once released', async () => {
  const { auto, state, ledgerNow } = setup({ config: { rereviewOnPush: true, maxParallel: 1 }, items: [item(1, { held: true }), item(2)] });
  await auto.evaluate();
  state.items = [item(1, { held: true, headSha: 'pushed' })];
  state.sessions = [{ id: 's1', state: 'ended' }];
  await auto.evaluate();
  assert.deepEqual([state.launches.map((l) => l.item.key), KEY in ledgerNow()], [['2'], false]);
  state.items = [item(1, { headSha: 'pushed' })];
  await auto.evaluate();
  assert.deepEqual([state.launches.map((l) => l.item.key), ledgerNow()[KEY].reviewedShas], [['2', '1'], ['pushed']]);
});

test('a hold set while the usage is read still stops the review', async () => {
  const { auto, state } = setup({ config: { usageMax5h: 80 } });
  state.usageOf = () => { state.items = [item(1, { held: true })]; return OK_USAGE; };
  await auto.evaluate();
  assert.deepEqual([state.usageReads, state.launches], [1, []]);
});
