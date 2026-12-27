import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountName } from '../src/accounts.js';
import { createLowUsage } from '../src/server/low-usage.js';

function setup(limit = 10, accounts = []) {
  const state = { limit, told: [] };
  const lowUsage = createLowUsage({ getLimit: () => state.limit, nameOf: (folder) => accountName(accounts, folder), tell: (t) => state.told.push(t) });
  const used = (fiveHour, sevenDay = null, key = '', more = {}) => { lowUsage(key, { fiveHour, sevenDay, ...more }); return state.told.splice(0).map((t) => t.title); };
  return { state, used, lowUsage };
}

test('each window is told once when it is down to the limit, and says when it resets', () => {
  const { state, lowUsage, used } = setup();
  assert.deepEqual(used(89, 50), []);
  lowUsage('', { fiveHour: 90, sevenDay: 50, fiveHourResets: '3pm' });
  assert.deepEqual(state.told.splice(0), [{ title: '10% of the 5-hour window left', body: 'It resets 3pm.' }]);
  assert.deepEqual(used(95, 50), []);
  assert.deepEqual(used(100, 92), ['8% of the week left']);
  assert.deepEqual(used(100, 100), []);
});

test('a window that starts over is told again, also when it is low by the next reading, and a figure that wavers is not', () => {
  const { used } = setup();
  assert.equal(used(98).length, 1);
  assert.deepEqual(used(97), []);
  assert.deepEqual(used(99), []);
  assert.deepEqual(used(5), []);
  assert.equal(used(93).length, 1);
  assert.equal(setup().used(99).length, 1);
  const missed = setup();
  missed.used(99);
  assert.equal(missed.used(91).length, 1, 'it began again and went down between two readings');
});

test('a figure that wavers across the limit is told once, and a limit that was changed is told again', () => {
  const { state, used } = setup();
  assert.deepEqual([90, 89, 90, 89, 91].flatMap((u) => used(u)), ['10% of the 5-hour window left']);
  state.limit = 5;
  assert.deepEqual(used(92), []);
  assert.deepEqual(used(95), ['5% of the 5-hour window left']);
});

test('a window that began with no reading in between is told again, even as low as the last one', () => {
  const { used } = setup();
  const after = (hours) => ({ readAt: new Date(Date.UTC(2026, 11, 27) + hours * 3_600_000).toISOString() });
  assert.equal(used(94, 95, '', after(0)).length, 2);
  assert.deepEqual(used(95, 95, '', after(4.9)), []);
  assert.deepEqual(used(91, 95, '', after(20)), ['9% of the 5-hour window left']);
  assert.deepEqual(used(97, 95, '', after(21)), []);
  assert.deepEqual(used(50, 95, '', after(170)), ['5% of the week left']);
});

test('a reading without numbers says nothing and forgets nothing', () => {
  const { used } = setup();
  used(95);
  assert.deepEqual(used(null), []);
  assert.deepEqual(used(undefined), []);
  assert.deepEqual(used(95), []);
});

test('each account is told apart by its name, and with one alone no name is said', () => {
  const { used } = setup(10, [{ name: 'Work', folder: '/h/.claude-work' }]);
  assert.deepEqual(used(95, null, '/h/.claude-work'), ['Work: 5% of the 5-hour window left']);
  assert.deepEqual(used(95), ['Default: 5% of the 5-hour window left']);
  assert.deepEqual(used(95, null, '/h/.claude-old'), ['.claude-old: 5% of the 5-hour window left']);
  assert.deepEqual(setup().used(95, null, '/h/.claude-inherited'), ['5% of the 5-hour window left']);
});

test('off it says nothing, and turned on it tells what is low already', () => {
  const { state, used } = setup(null);
  assert.deepEqual(used(99), []);
  state.limit = 20;
  assert.equal(used(99).length, 1);
});
