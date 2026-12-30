import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTimeline, dayOf, stepsBetween } from '../src/server/timeline.js';
import { dayLabel, timelineAxis, timelineRows } from '../public/model.js';

const T0 = new Date(2026, 0, 10, 9, 0).getTime();
const MIN = 60_000;
const iso = (ms) => new Date(ms).toISOString();

function setup(start = T0) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-tl-')), 'timeline');
  const errors = [];
  const clock = { now: start };
  return { dir, errors, clock, timeline: createTimeline({ dir, now: () => clock.now, onError: (err) => errors.push(err) }) };
}
const sess = (state, more) => ({ id: 'a', title: 'Fix it', cwd: '/w/app', state, ...more });

test('a change of a session becomes the steps it took', () => {
  const kinds = (before, after) => stepsBetween(before, after).map(({ kind, ...rest }) => (Object.keys(rest).length ? [kind, ...Object.values(rest)] : kind));
  assert.deepEqual(kinds(null, sess('starting')), ['started']);
  assert.deepEqual(kinds(sess('starting'), sess('idle')), []);
  assert.deepEqual(kinds(sess('idle', { activity: { prompts: 1 } }), sess('working', { activity: { prompts: 2 } })), ['prompt']);
  assert.deepEqual(kinds(sess('working', { activity: { commits: 1, tests: 1 } }), sess('working', { activity: { commits: 2, tests: 2, lastTest: 'failed' } })), ['commit', ['tests', 'failed']]);
  assert.deepEqual(kinds(sess('working', { activity: { edits: 1 } }), sess('working', { activity: { edits: 2 } })), [], 'an edit is counted, not a step');
  assert.deepEqual(kinds(sess('working'), sess('waiting')), ['waiting']);
  assert.deepEqual(kinds(sess('waiting'), sess('working')), ['goes-on']);
  assert.deepEqual(kinds(sess('working', { lastAnsweredAt: '1' }), sess('idle', { lastAnsweredAt: '2' })), ['answered']);
  assert.deepEqual(kinds(sess('working'), sess('idle', { stopped: { why: 'rate_limit', at: '1' } })), [['stopped', 'rate_limit']]);
  assert.deepEqual(kinds(sess('working'), sess('idle')), ['rest']);
  assert.deepEqual(kinds(sess('idle'), sess('ended')), ['ended']);
  assert.deepEqual(kinds(sess('ended'), sess('starting')), ['resumed']);
  assert.deepEqual(kinds(sess('ended'), sess('ended', { exitCode: 0 })), []);
});

test('a day is kept with the name and the repository, and nothing of what was said or edited', () => {
  const { dir, timeline } = setup();
  timeline.record(null, sess('starting', { workspace: '/w/app', prompt: 'secret', lastPrompt: 'secret', activity: { edits: 3, files: [{ path: '/w/app/private.js' }] } }));
  timeline.record(sess('idle'), sess('idle', { name: 'renamed' }));
  assert.deepEqual(timeline.read().steps, [{ at: iso(T0), id: 'a', title: 'Fix it', repo: 'app', edits: 3, kind: 'started' }]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, `${dayOf(T0)}.jsonl`), 'utf8'), /secret|private/);
});

test('seven days are kept, and only one of those can be read', () => {
  const { dir, clock, timeline } = setup();
  assert.deepEqual(timeline.read(), { day: '2026-01-10', today: '2026-01-10', days: ['2026-01-10'], steps: [] });
  for (let i = 0; i < 9; i += 1) {
    clock.now = new Date(2026, 0, 10 + i, 9, 0).getTime();
    timeline.record(null, sess('starting'));
  }
  assert.deepEqual(fs.readdirSync(dir).length, 7);
  assert.deepEqual([timeline.read().days.at(-1), timeline.read().days.length], ['2026-01-12', 7]);
  assert.equal(timeline.read('2026-01-12').steps.length, 1);
  for (const day of ['2026-01-10', '../config', '']) assert.throws(() => timeline.read(day), { status: 404 });
  clock.now = new Date(2026, 1, 10, 9, 0).getTime();
  assert.deepEqual(timeline.read().days, ['2026-02-10'], 'what is too old is not offered, though nothing has cleared it yet');
});

test('a line cut short is skipped, and a disk that cannot be written does not stop the session', () => {
  const { dir, errors, timeline } = setup();
  timeline.record(null, sess('starting'));
  fs.appendFileSync(path.join(dir, `${dayOf(T0)}.jsonl`), '{"at":"20');
  assert.equal(timeline.read().steps.length, 1);
  fs.rmSync(dir, { recursive: true });
  fs.writeFileSync(dir, 'a file');
  timeline.record(null, sess('starting'));
  assert.equal(errors.length, 1);
});

const step = (min, kind, more) => ({ at: iso(T0 + min * MIN), id: 'a', title: 'Fix it', repo: 'app', edits: 0, kind, ...more });

test('a day reads as when it worked and waited, its marks, a summary and its steps', () => {
  const steps = [
    step(0, 'started'), step(1, 'prompt'), step(11, 'waiting', { edits: 2 }), step(16, 'goes-on', { edits: 2 }), step(20, 'tests', { result: 'failed', edits: 3 }),
    step(30, 'tests', { result: 'passed', edits: 4 }), step(31, 'commit', { edits: 4 }), step(36, 'answered', { edits: 4 }), step(50, 'ended', { edits: 4 }),
  ];
  const [row] = timelineRows(steps, [], { now: T0 + 90 * MIN, isToday: true });
  const minute = (ms) => (ms - T0) / MIN;
  assert.deepEqual(row.spans.map((s) => [s.kind, minute(s.from), minute(s.to)]), [['working', 1, 11], ['waiting', 11, 16], ['working', 16, 36]]);
  assert.deepEqual(row.marks.map((m) => [m.tone, minute(m.at)]), [['bad', 20], ['good', 30], ['diamond', 31]]);
  assert.equal(row.summary, 'worked 30m, 1 prompt, 4 edits, 1 commit, 2 test runs, the last passed');
  assert.deepEqual(row.steps.map((s) => s.text), ['Started', 'You sent a prompt', 'Waited for you', 'Ran tests: failed', 'Ran tests: passed', 'Made a commit', 'Finished its turn, with 4 edits', 'Ended']);
  assert.equal(row.listed, false);
});

test('what a session still does goes on until now only while it does, and never on a day gone', () => {
  const now = T0 + 30 * MIN;
  const end = (sessions, isToday) => (timelineRows([step(0, 'prompt'), step(10, 'commit')], sessions, { now, isToday })[0].spans[0].to - T0) / MIN;
  assert.equal(end([sess('working')], true), 30);
  assert.equal(end([sess('idle')], true), 10, 'foreman missed how it ended');
  assert.equal(end([], true), 10);
  assert.equal(end([sess('working')], false), 10);
});

test('the axis covers the day from its first hour, with few enough hours to read', () => {
  const rows = (from, to) => [{ first: from, last: to }];
  const names = (axis) => axis.hours.map((h) => new Date(h).getHours());
  const today = timelineAxis(rows(T0 + 5 * MIN, T0 + 6 * MIN), { now: T0 + 7 * MIN, isToday: true });
  assert.deepEqual([today.from, today.to, names(today)], [T0, T0 + 60 * MIN, [9]], 'an hour at least');
  assert.deepEqual(names(timelineAxis(rows(T0, T0 + 150 * MIN), { now: 0, isToday: false })), [9, 10, 11]);
  assert.ok(timelineAxis(rows(T0 - 9 * 60 * MIN, T0 + 14 * 60 * MIN), { now: 0, isToday: false }).hours.length <= 8);
});

test('days are named from today', () => {
  assert.deepEqual(['2026-03-01', '2026-02-28', '2026-02-27'].map((d) => dayLabel(d, '2026-03-01')), ['Today', 'Yesterday', new Date(2026, 1, 27).toLocaleDateString('en', { weekday: 'short', day: 'numeric' })]);
});
