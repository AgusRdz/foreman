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

function setup(start = T0, keep = { days: 7 }) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-tl-')), 'timeline');
  const errors = [];
  const clock = { now: start };
  return { dir, errors, clock, timeline: createTimeline({ dir, getDays: () => keep.days, now: () => clock.now, onError: (err) => errors.push(err) }) };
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
  assert.deepEqual(kinds(sess('idle'), sess('working')), ['goes-on'], 'by itself');
  assert.deepEqual(kinds(sess('working', { lastAnsweredAt: '1' }), sess('idle', { lastAnsweredAt: '2' })), ['answered']);
  assert.deepEqual(kinds(sess('working'), sess('idle', { stopped: { why: 'rate_limit', at: '1' } })), [['stopped', 'rate_limit']]);
  assert.deepEqual(kinds(sess('working'), sess('idle')), ['rest']);
  assert.deepEqual(kinds(sess('idle'), sess('ended')), ['ended']);
  assert.deepEqual(kinds(sess('ended'), sess('starting')), ['resumed']);
  assert.deepEqual(kinds(sess('ended'), sess('ended', { exitCode: 0 })), []);
});

test('a day is kept with the name and the repository, and nothing of what was said or edited', () => {
  const { dir, timeline } = setup();
  timeline.record(null, sess('starting', { title: 'app: secret', workspace: '/w/app', prompt: 'secret', lastPrompt: 'secret', activity: { edits: 3, files: [{ path: '/w/app/private.js' }] } }));
  timeline.record(sess('idle'), sess('idle', { name: 'renamed' }));
  assert.deepEqual(timeline.read().steps, [{ at: iso(T0), id: 'a', title: 'app', repo: 'app', edits: 3, kind: 'started' }]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, `${dayOf(T0)}.jsonl`), 'utf8'), /secret|private/);
});

test('a session is kept under its name, its action or the title Claude gave it', () => {
  const { timeline } = setup();
  for (const more of [{ name: 'Mine', aiTitle: 'x' }, { action: 'review', key: '4', repo: 'a/b' }, { aiTitle: 'Fix the login' }]) timeline.record(null, sess('starting', more));
  assert.deepEqual(timeline.read().steps.map((s) => s.title), ['Mine', 'review #4: a/b', 'Fix the login']);
});

test('seven days are kept, and only one of those can be read', () => {
  const { dir, clock, timeline } = setup();
  assert.deepEqual(timeline.read(), { day: '2026-01-10', today: '2026-01-10', days: ['2026-01-10'], steps: [], carried: [], off: false });
  for (let i = 0; i < 9; i += 1) {
    clock.now = new Date(2026, 0, 10 + i, 9, 0).getTime();
    timeline.record(null, sess('starting'));
  }
  timeline.beat();
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== 'alive').length, 7);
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
const DAY = '2026-01-10';
const today = (steps, more) => ({ day: DAY, today: DAY, steps, ...more });
const minute = (ms) => (ms - T0) / MIN;
const spansOf = (row) => row.spans.map((s) => [s.kind, minute(s.from), minute(s.to)]);

test('a day reads as when it worked and waited, its marks, a summary and its steps', () => {
  const steps = [
    step(0, 'started'), step(1, 'prompt'), step(11, 'waiting', { edits: 2 }), step(16, 'goes-on', { edits: 2 }), step(20, 'tests', { result: 'failed', edits: 3 }),
    step(30, 'tests', { result: 'passed', edits: 4 }), step(31, 'commit', { edits: 4 }), step(36, 'answered', { edits: 4 }), step(50, 'ended', { edits: 4 }),
  ];
  const [row] = timelineRows(today(steps), [], T0 + 90 * MIN);
  assert.deepEqual(spansOf(row), [['working', 1, 11], ['waiting', 11, 16], ['working', 16, 36]]);
  assert.deepEqual(row.marks.map((m) => [m.tone, minute(m.at)]), [['bad', 20], ['good', 30], ['diamond', 31]]);
  assert.equal(row.summary, 'worked 30m, 1 prompt, 4 edits, 1 commit, 2 test runs, the last passed');
  assert.deepEqual(row.steps.map((s) => s.text), ['Started', 'You sent a prompt', 'Waited for you', 'Went on', 'Ran tests: failed', 'Ran tests: passed', 'Made a commit', 'Finished its turn, with 4 edits', 'Ended']);
  assert.equal(row.listed, false);
});

test('the edits of a turn cut short are not told again with the next one', () => {
  const steps = [step(0, 'prompt'), step(1, 'stopped', { why: 'interrupted', edits: 5 }), step(2, 'prompt', { edits: 5 }), step(3, 'answered', { edits: 6 })];
  assert.equal(timelineRows(today(steps), [], T0)[0].steps.at(-1).text, 'Finished its turn, with 1 edit');
});

test('what a session still does goes on until now only while it does, and until midnight on a day gone', () => {
  const steps = [step(0, 'prompt'), step(10, 'commit')];
  const end = (sessions, more) => spansOf(timelineRows(today(steps, more), sessions, T0 + 30 * MIN)[0])[0][2];
  assert.equal(end([sess('working')]), 30);
  assert.equal(end([sess('idle')]), 10, 'foreman missed how it ended');
  assert.equal(end([]), 10);
  assert.equal(end([], { today: '2026-01-11' }), 15 * 60);
});

test('one still at something from the day before starts at midnight, whatever its first step is', () => {
  const carried = [{ id: 'a', title: 'Fix it', repo: 'app', edits: 2, doing: 'working' }, { id: 'b', title: 'Wait', repo: 'app', edits: 0, doing: 'waiting' }];
  const [a, b] = timelineRows(today([step(0, 'answered', { edits: 6 })], { carried }), [sess('waiting', { id: 'b' })], T0 + MIN);
  assert.deepEqual([spansOf(a), a.summary, a.steps[0].text], [[['working', -540, 0]], 'worked 9h 0m, 4 edits', 'Finished its turn, with 4 edits']);
  assert.deepEqual([spansOf(b), b.summary], [[['waiting', -540, 1]], 'Waited for you']);
  for (const kind of ['goes-on', 'rest', 'something newer']) assert.ok(timelineRows(today([step(0, kind)]), [], T0)[0].summary, kind);
});

test('the time foreman was off belongs to nobody', () => {
  const gap = [{ at: iso(T0 + 10 * MIN), kind: 'off' }, { at: iso(T0 + 60 * MIN), kind: 'on' }];
  assert.deepEqual(spansOf(timelineRows(today([step(0, 'prompt'), ...gap, step(60, 'ended')]), [], T0)[0]), [['working', 0, 10]]);
  assert.deepEqual(spansOf(timelineRows(today([step(0, 'prompt'), ...gap]), [sess('working')], T0 + 70 * MIN)[0]), [['working', 0, 10], ['working', 60, 70]], 'the session went on without it');
  const carried = [{ id: 'a', title: 'x', repo: 'x', edits: 0, doing: 'working' }];
  assert.deepEqual(spansOf(timelineRows(today([gap[1]], { carried, off: true }), [sess('working')], T0 + 70 * MIN)[0]), [['working', 60, 70]]);
});

test('foreman writes down when it was off, and what goes on into the next day', () => {
  const { clock, timeline } = setup();
  timeline.beat();
  timeline.record(sess('idle'), sess('working', { activity: { prompts: 1, edits: 2 } }));
  clock.now += 2 * MIN;
  timeline.beat();
  assert.equal(timeline.read().steps.length, 1, 'no gap');
  clock.now = new Date(2026, 0, 11, 8, 0).getTime();
  assert.deepEqual([timeline.read().carried, timeline.read().off], [[{ id: 'a', title: 'app', repo: 'app', edits: 2, doing: 'working' }], false]);
  timeline.beat();
  assert.deepEqual(timeline.read().steps, [{ at: iso(clock.now), kind: 'on' }]);
  assert.equal(timeline.read().off, true);
  assert.deepEqual(timeline.read('2026-01-10').steps.at(-1), { at: iso(T0 + 2 * MIN), kind: 'off' });
  timeline.record(sess('working'), sess('ended'));
  clock.now = new Date(2026, 0, 12, 8, 0).getTime();
  assert.deepEqual(timeline.read().carried, []);
});

test('a session that waits for longer than the days kept is still there, and a quiet foreman clears the old ones', () => {
  const { dir, clock, timeline } = setup();
  timeline.record(sess('working'), sess('waiting'));
  timeline.record(null, sess('starting', { id: 'b' }));
  const waits = [{ id: 'a', title: 'app', repo: 'app', edits: 0, doing: 'waiting' }];
  for (let i = 0; i < 12; i += 1) {
    clock.now = new Date(2026, 0, 10 + i, 9, 0).getTime();
    for (let m = 0; m < 3; m += 1) {
      timeline.beat();
      clock.now += MIN;
    }
    if (i) assert.deepEqual(timeline.read().carried, waits, `day ${i}`);
  }
  assert.deepEqual([timeline.read().days.length, timeline.read().days.at(-1), fs.existsSync(path.join(dir, '2026-01-10.jsonl'))], [7, '2026-01-15', false]);
  assert.deepEqual(timeline.read('2026-01-15').carried, waits, 'the oldest day needs none before it');
  assert.ok(timeline.read().steps.every((s) => s.kind !== 'day'));
  timeline.record(sess('waiting'), sess('ended'));
  clock.now += 24 * 60 * MIN;
  timeline.beat();
  assert.deepEqual(timeline.read().carried, []);
});

test('a night asleep is not work when a session does something before the first beat of the morning', () => {
  for (const doing of ['working', 'waiting']) {
    for (const beatFirst of [false, true]) {
      const { clock, timeline } = setup(new Date(2026, 0, 10, 23, 50).getTime());
      timeline.beat();
      timeline.record(sess('idle'), sess(doing, { activity: { prompts: 1 } }));
      clock.now += 5 * MIN;
      timeline.beat();
      const morning = new Date(2026, 0, 11, 8, 0).getTime();
      clock.now = morning;
      if (beatFirst) timeline.beat();
      clock.now += 15_000;
      timeline.record(sess(doing), sess('idle', { lastAnsweredAt: iso(clock.now) }));
      clock.now += 25_000;
      timeline.beat();
      const [row] = timelineRows(timeline.read(), [sess('idle')], clock.now);
      assert.ok(row.spans.every((s) => s.from >= morning), `${doing}, ${beatFirst ? 'beat' : 'step'} first: ${JSON.stringify(row.spans)}`);
      assert.deepEqual(timeline.read().steps.map((s) => s.kind), ['on', 'answered']);
      assert.equal(timeline.read('2026-01-10').steps.at(-1).kind, 'off');
    }
  }
});

test('a computer that sleeps right after midnight did not work all night', () => {
  const { clock, timeline } = setup(new Date(2026, 0, 10, 23, 50).getTime());
  timeline.record(sess('idle'), sess('working', { activity: { prompts: 1 } }));
  for (let i = 0; i < 10; i += 1) {
    clock.now = new Date(2026, 0, 10, 23, 50 + i, 30).getTime();
    timeline.beat();
  }
  clock.now = new Date(2026, 0, 11, 0, 0, 10).getTime();
  timeline.record(sess('working'), sess('working', { activity: { commits: 1 } }));
  clock.now = new Date(2026, 0, 11, 8, 0).getTime();
  timeline.beat();
  timeline.record(sess('working'), sess('idle', { lastAnsweredAt: iso(clock.now) }));
  assert.equal(timelineRows(timeline.read(), [sess('idle')], clock.now)[0].summary, '1 commit');
});

test('fewer days in the settings delete the others, none deletes all, and settings that cannot be read change neither', () => {
  const keep = { days: 30 };
  const { dir, clock, timeline } = setup(T0, keep);
  for (let i = 0; i < 12; i += 1) {
    clock.now = new Date(2026, 0, 10 + i, 9, 0).getTime();
    timeline.beat();
    timeline.record(null, sess('starting'));
  }
  const files = () => fs.readdirSync(dir).filter((f) => f !== 'alive').length;
  assert.equal(files(), 12);
  keep.days = undefined;
  timeline.beat();
  timeline.record(null, sess('starting'));
  assert.deepEqual([files(), timeline.read().days.length, timeline.read().steps.filter((s) => s.kind === 'started').length], [12, 12, 2]);
  keep.days = 3;
  timeline.beat();
  assert.deepEqual([files(), timeline.read().days.length], [3, 3]);
  keep.days = null;
  timeline.beat();
  timeline.record(null, sess('starting'));
  assert.equal(fs.existsSync(dir), false);
  keep.days = undefined;
  timeline.beat();
  timeline.record(null, sess('starting'));
  assert.equal(fs.existsSync(dir), false, 'it was off');
  keep.days = null;
  assert.throws(() => timeline.read(), { status: 404, message: /the timeline is off/ });
  keep.days = 7;
  timeline.beat();
  timeline.record(null, sess('starting'));
  assert.deepEqual(timeline.read().steps.map((s) => s.kind), ['started']);
});

test('a session that ends while the settings cannot be read has ended', () => {
  const keep = { days: 7 };
  const { clock, timeline } = setup(T0, keep);
  const minute = (n) => {
    clock.now = T0 + n * MIN;
    timeline.beat();
  };
  minute(0);
  timeline.record(sess('idle'), sess('working', { activity: { prompts: 1 } }));
  for (let n = 1; n <= 10; n += 1) {
    if (n === 5) keep.days = undefined;
    minute(n);
    if (n === 6) timeline.record(sess('working'), sess('ended', { lastAnsweredAt: iso(clock.now) }));
  }
  keep.days = 7;
  minute(11);
  assert.match(timelineRows(timeline.read(), [], clock.now)[0].summary, /^worked 6m/);
  clock.now += 24 * 60 * MIN;
  timeline.beat();
  assert.deepEqual(timeline.read().carried, []);
});

test('the axis covers the day from its first hour, with few enough hours to read', () => {
  const rows = (first, end) => [{ first, end }];
  const names = (axis) => axis.hours.map((h) => new Date(h).getHours());
  const now = timelineAxis(rows(T0 + 5 * MIN, T0 + 6 * MIN), T0 + 7 * MIN);
  assert.deepEqual([now.from, now.to, names(now)], [T0, T0 + 60 * MIN, [9]], 'an hour at least');
  assert.deepEqual(names(timelineAxis(rows(T0, T0 + 150 * MIN), null)), [9, 10, 11]);
  assert.equal(minute(timelineAxis(rows(T0, T0 + 15 * 60 * MIN), null).to), 15 * 60, 'midnight is where it ends');
  assert.ok(timelineAxis(rows(T0 - 9 * 60 * MIN, T0 + 14 * 60 * MIN), null).hours.length <= 8);
});

test('days are named from today', () => {
  assert.deepEqual(['2026-03-01', '2026-02-28', '2026-02-27'].map((d) => dayLabel(d, '2026-03-01')), ['Today', 'Yesterday', new Date(2026, 1, 27).toLocaleDateString('en', { weekday: 'short', day: 'numeric' })]);
});
