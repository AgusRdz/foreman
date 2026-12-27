import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUsageReader, parseUsage } from '../src/server/usage.js';

const SAMPLE = 'Current session: 12% used\nResets 3pm\n\nCurrent week (all models): 34% used\nResets Mon\n';

test('the session and the weekly percentages are read from the /usage text', () => {
  assert.deepEqual(parseUsage(SAMPLE), { fiveHour: 12, sevenDay: 34, fiveHourResets: '3pm', sevenDayResets: 'Mon' });
});

test('when each window starts over is read from its own line too, without the time zone, and left out when not said', () => {
  const text = 'Current session: 67% used \u00b7 2h 15m of 5h \u00b7 resets Dec 26 at 3am (America/New_York)\nCurrent week (all models): 20% used \u00b7 day 5 of 7 \u00b7 resets Dec 28 at 9am (America/New_York)\n';
  assert.deepEqual(parseUsage(text), { fiveHour: 67, sevenDay: 20, fiveHourResets: 'Dec 26 at 3am', sevenDayResets: 'Dec 28 at 9am' });
  assert.deepEqual(parseUsage('Current session: 5% used\nCurrent week (all models): 8% used \u00b7 resets Mon'), { fiveHour: 5, sevenDay: 8, sevenDayResets: 'Mon' });
});

test('CRLF, colour codes, decimals and extra lines around the numbers do not matter', () => {
  const text = '\u001b[1mUsage\u001b[0m\r\n\r\nCurrent session: 7.5% used\r\nCurrent week (Opus): 90% used\r\nCurrent week (all models): 41% used\r\nextra\r\n';
  assert.deepEqual(parseUsage(text), { fiveHour: 7.5, sevenDay: 41 });
});

test('a label with its bar and percentage on the following lines is read too, up to the next label', () => {
  const stacked = 'Settings\r\n\r\n Current session\r\n \u2588\u2588\u2588\u2591\u2591\u2591 12% used\r\n Resets 3pm\r\n\r\n Current week (all models)\r\n \u2588\u2588\u2591\u2591\u2591\u2591 34% used\r\n Resets Mon\r\n\r\n Current week (Opus)\r\n 90% used\r\n';
  assert.deepEqual(parseUsage(stacked), { fiveHour: 12, sevenDay: 34, fiveHourResets: '3pm', sevenDayResets: 'Mon' });
  assert.deepEqual(parseUsage('Current session\nResets 3pm\nCurrent week (all models)\n 8% used'), { fiveHour: null, sevenDay: 8, fiveHourResets: '3pm' });
});

test('a window that is missing comes back null, and unrelated text is all null', () => {
  assert.deepEqual(parseUsage('Current session: 5% used'), { fiveHour: 5, sevenDay: null });
  assert.deepEqual(parseUsage('Status dialog dismissed'), { fiveHour: null, sevenDay: null });
  assert.deepEqual(parseUsage(''), { fiveHour: null, sevenDay: null });
  assert.deepEqual(parseUsage('Current session: 400% used'), { fiveHour: null, sevenDay: null });
});

function reader(outputs) {
  const calls = [];
  const state = { now: 1_000_000 };
  const usage = createUsageReader({
    run: async (name, args) => { calls.push([name, args]); const next = outputs.shift(); if (next instanceof Error) throw next; return next; },
    now: () => state.now,
    ttlMs: 5 * 60_000,
  });
  return { usage, calls, state };
}

test('a read runs claude -p /usage and answers with the numbers and when they were read', async () => {
  const { usage, calls } = reader([SAMPLE]);
  assert.deepEqual(await usage.read(), { fiveHour: 12, sevenDay: 34, fiveHourResets: '3pm', sevenDayResets: 'Mon', readAt: new Date(1_000_000).toISOString() });
  assert.deepEqual(calls, [['claude', ['-p', '/usage']]]);
});

test('the answer is cached for the ttl, and fresh reads again', async () => {
  const { usage, calls, state } = reader([SAMPLE, 'Current session: 50% used\nCurrent week (all models): 60% used', 'Current session: 70% used\nCurrent week (all models): 80% used']);
  await usage.read();
  state.now += 4 * 60_000;
  assert.equal((await usage.read()).fiveHour, 12);
  assert.equal(calls.length, 1);
  assert.equal((await usage.read({ fresh: true })).fiveHour, 50);
  state.now += 6 * 60_000;
  assert.equal((await usage.read()).fiveHour, 70);
  assert.equal(calls.length, 3);
});

test('a failing or unreadable run is an error answer with null numbers, and is cached like any other', async () => {
  const { usage, calls } = reader([new Error('claude failed: not logged in'), 'something else']);
  assert.deepEqual(await usage.read(), { fiveHour: null, sevenDay: null, error: 'claude failed: not logged in', readAt: new Date(1_000_000).toISOString() });
  assert.equal((await usage.read()).error, 'claude failed: not logged in');
  assert.equal(calls.length, 1);
  assert.match((await usage.read({ fresh: true })).error, /could not read/);
});

test('each answer claude gives is passed on with the folder of its account, and one from the cache is not', async () => {
  const seen = [];
  const usage = createUsageReader({
    run: async () => SAMPLE, envOf: (claudeDir) => (claudeDir ? { CLAUDE_CONFIG_DIR: claudeDir } : {}), onReading: (key, { fiveHour }) => seen.push([key, fiveHour]), now: () => 1_000_000,
  });
  await usage.read();
  await usage.read();
  await usage.read({ claudeDir: '/h/.claude-work' });
  assert.deepEqual(seen, [['', 12], ['/h/.claude-work', 12]]);
});

test('reads that overlap share one run', async () => {
  const { usage, calls } = reader([SAMPLE]);
  const [a, b] = await Promise.all([usage.read(), usage.read({ fresh: true })]);
  assert.equal(a, b);
  assert.equal(calls.length, 1);
});

test('each account is read with its own environment and cached apart, and the folder foreman was started with is not read twice', async () => {
  const calls = [];
  const usage = createUsageReader({
    run: async (name, args, { env }) => { calls.push(env.CLAUDE_CONFIG_DIR); return `Current session: ${calls.length}% used`; },
    envOf: (claudeDir) => ({ CLAUDE_CONFIG_DIR: claudeDir ?? '/h/.claude-started' }),
    now: () => 1_000_000,
  });
  const [own, work] = await Promise.all([usage.read(), usage.read({ claudeDir: '/h/.claude-work' })]);
  assert.deepEqual([own.fiveHour, work.fiveHour], [1, 2]);
  assert.equal(await usage.read({ claudeDir: '/h/.claude-started' }), own);
  assert.equal(await usage.read({ claudeDir: '/h/.claude-work' }), work);
  assert.equal((await usage.read({ claudeDir: '/h/.claude-work', fresh: true })).fiveHour, 3);
  assert.equal(await usage.read(), own);
  assert.deepEqual(calls, ['/h/.claude-started', '/h/.claude-work', '/h/.claude-work']);
});
