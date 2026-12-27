import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Cron } from 'croner';
import { cronProblem, createScheduler, nextRuns } from '../src/server/schedules.js';

test('a cron needs exactly five fields that croner can parse, and a timezone it knows', () => {
  assert.equal(cronProblem('0 9 * * 1-5', undefined), null);
  assert.equal(cronProblem('*/5 * * * *', 'Europe/Madrid'), null);
  assert.match(cronProblem('* * * * * *'), /five/);
  assert.match(cronProblem('@daily'), /five/);
  assert.match(cronProblem('61 * * * *'), /minute/);
  assert.match(cronProblem('0 9 * * *', 'Nope/Zone'), /time zone/i);
  assert.match(cronProblem(7), /five/);
});

test('the next runs are the following occurrences in the given timezone, as ISO times', () => {
  const from = new Date('2026-12-21T00:00:00Z');
  assert.deepEqual(nextRuns('0 9 * * *', 'UTC', 3, from), ['2026-12-21T09:00:00.000Z', '2026-12-22T09:00:00.000Z', '2026-12-23T09:00:00.000Z']);
  assert.equal(nextRuns('0 9 * * *', 'America/New_York', 1, from)[0], '2026-12-21T14:00:00.000Z');
  assert.throws(() => nextRuns('nope', undefined, 5, from), (err) => err.status === 400 && /five/.test(err.message));
});

const T0 = Date.parse('2026-12-21T09:30:00Z');
const schedule = (over = {}) => ({ id: 'morning', label: 'Morning', cron: '0 9 * * *', timezone: 'UTC', enabled: true, catchUp: false, run: { type: 'action', action: 'digest', repo: '/code/widgets' }, ...over });
const command = (over = {}) => schedule({ id: 'sync', label: 'Sync', run: { type: 'command', command: 'npm run sync', cwd: '/code/widgets', timeoutMinutes: 45 }, ...over });

function setup({ schedules = [schedule()], history } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-sched-'));
  const historyFile = path.join(dir, 'schedules.json');
  if (history) fs.writeFileSync(historyFile, JSON.stringify({ version: 1, schedules: history }));
  const state = { schedules, now: T0, launches: [], commands: [], toasts: [], changes: 0, fires: [], stopped: 0, launchError: null, commandResult: { code: 0, output: 'done', timedOut: false, truncated: false } };
  const build = () => createScheduler({
    getConfig: () => ({ schedules: state.schedules }),
    launch: async (req) => { state.launches.push(req); if (state.launchError) throw state.launchError; return { id: `s${state.launches.length}` }; },
    runCommand: async (req) => { state.commands.push(req); if (state.commandResult instanceof Error) throw state.commandResult; return state.commandResult; },
    historyFile, logsDir: path.join(dir, 'schedule-runs'), now: () => state.now,
    toast: (t) => state.toasts.push(t), onChange: () => { state.changes += 1; },
    createJob: (cron, options, fn) => { state.fires.push(fn); const job = new Cron(cron, { ...options, paused: true }); const stop = job.stop.bind(job); job.stop = () => { state.stopped += 1; stop(); }; return job; },
  });
  return { state, dir, historyFile, scheduler: build(), build };
}

test('only enabled schedules get a job, and the list shows each schedule with its next run and last result', () => {
  const { scheduler, state } = setup({ schedules: [schedule(), schedule({ id: 'off', enabled: false })] });
  scheduler.start();
  assert.equal(state.fires.length, 1);
  assert.deepEqual(scheduler.list().map((s) => [s.id, s.nextRun, s.last, s.running]), [['morning', '2026-12-22T09:00:00.000Z', null, false], ['off', null, null, false]]);
});

test('a firing action schedule launches the action in its repo and records the session', async () => {
  const { scheduler, state } = setup();
  scheduler.start();
  await state.fires[0]();
  assert.deepEqual(state.launches, [{ action: 'digest', repo: '/code/widgets' }]);
  assert.deepEqual(scheduler.list()[0].last, { at: new Date(T0).toISOString(), result: 'started a session', session: 's1' });
  assert.equal(state.toasts.length, 0);
});

test('a launch that fails is recorded as an error and raises a toast', async () => {
  const { scheduler, state } = setup();
  state.launchError = new Error('already has a live session');
  scheduler.start();
  await state.fires[0]();
  assert.equal(scheduler.list()[0].last.result, 'error already has a live session');
  assert.deepEqual(state.toasts, [{ title: 'Schedule failed: Morning', body: 'already has a live session' }]);
});

test('a command schedule writes its output to a log file and records the exit code', async () => {
  const { scheduler, state, dir } = setup({ schedules: [command()] });
  scheduler.start();
  await state.fires[0]();
  assert.deepEqual(state.commands, [{ command: 'npm run sync', cwd: '/code/widgets', timeoutMs: 45 * 60_000 }]);
  assert.equal(scheduler.list()[0].last.result, 'exit 0');
  const [log] = scheduler.logs('sync');
  assert.match(log.file, /^\d{8}-\d{6}-\d{3}\.log$/);
  assert.equal(fs.existsSync(path.join(dir, 'schedule-runs', 'sync', log.file)), true);
  assert.match(scheduler.readLog('sync', log.file), /^done\n\[exit 0\]/);
  assert.equal(state.toasts.length, 0);
});

test('a non-zero exit, a timeout and a command that could not start are all recorded, with a toast', async () => {
  const { scheduler, state } = setup({ schedules: [command()] });
  scheduler.start();
  state.commandResult = { code: 2, output: 'bad', timedOut: false, truncated: false };
  await state.fires[0]();
  assert.equal(scheduler.list()[0].last.result, 'exit 2');
  state.commandResult = { code: null, output: 'slow', timedOut: true, truncated: false };
  await state.fires[0]();
  assert.equal(scheduler.list()[0].last.result, 'error timed out after 45 min');
  state.commandResult = new Error('spawn failed');
  await state.fires[0]();
  assert.equal(scheduler.list()[0].last.result, 'error spawn failed');
  assert.deepEqual(state.toasts.map((t) => t.title), ['Schedule failed: Sync', 'Schedule failed: Sync', 'Schedule failed: Sync']);
});

test('a truncated log says so, and only the last 20 logs of a schedule are kept', async () => {
  const { scheduler, state, dir } = setup({ schedules: [command()] });
  const logs = path.join(dir, 'schedule-runs', 'sync');
  fs.mkdirSync(logs, { recursive: true });
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(logs, `20260101-0000${String(i).padStart(2, '0')}-000.log`), 'old');
  scheduler.start();
  state.commandResult = { code: 0, output: 'partial', timedOut: false, truncated: true };
  await state.fires[0]();
  const files = scheduler.logs('sync').map((l) => l.file);
  assert.equal(files.length, 20);
  assert.equal(files.includes('20260101-000000-000.log'), false);
  assert.match(scheduler.readLog('sync', files[0]), /output truncated/);
});

test('run now answers at once, refuses an unknown schedule with 404 and a running one with 409, and finishes by itself', async () => {
  const { scheduler, state } = setup({ schedules: [command()] });
  scheduler.start();
  assert.throws(() => scheduler.runNow('ghost'), { status: 404 });
  let release;
  state.commandResult = new Promise((r) => { release = r; });
  const { finished } = scheduler.runNow('sync');
  assert.equal(scheduler.list()[0].running, true);
  assert.throws(() => scheduler.runNow('sync'), { status: 409 });
  release({ code: 0, output: '', timedOut: false, truncated: false });
  await finished;
  assert.equal(scheduler.list()[0].running, false);
  assert.equal(scheduler.list()[0].last.result, 'exit 0');
});

test('a job that fires while its previous run is still going is skipped', async () => {
  const { scheduler, state } = setup({ schedules: [command()] });
  scheduler.start();
  let release;
  state.commandResult = new Promise((r) => { release = r; });
  const first = state.fires[0]();
  await state.fires[0]();
  assert.equal(state.commands.length, 1);
  release({ code: 0, output: '', timedOut: false, truncated: false });
  await first;
});

test('rebuilding after a config change replaces the jobs: the old ones stop, disabled and deleted schedules get none', () => {
  const { scheduler, state } = setup({ schedules: [schedule(), command()] });
  scheduler.start();
  assert.equal(state.fires.length, 2);
  state.schedules = [schedule({ enabled: false }), command()];
  scheduler.rebuild();
  assert.equal(state.stopped >= 2, true);
  assert.equal(state.fires.length, 3);
  scheduler.stop();
});

test('the last run survives a restart', async () => {
  const { scheduler, state, build } = setup();
  scheduler.start();
  await state.fires[0]();
  const again = build();
  again.start();
  assert.deepEqual(again.list()[0].last, { at: new Date(T0).toISOString(), result: 'started a session', session: 's1' });
});

const ago = (ms) => new Date(T0 - ms).toISOString();
const HOUR = 3_600_000;

test('catch-up runs once at start when a run was missed in the last 12 hours and the schedule asks for it', async () => {
  const { scheduler, state } = setup({ schedules: [schedule({ catchUp: true })], history: { morning: { seenAt: ago(48 * HOUR), lastRun: { at: ago(24 * HOUR), result: 'launched x' } } } });
  scheduler.start();
  await scheduler.settled();
  assert.equal(state.launches.length, 1);
});

test('no catch-up without the flag, when the last run is newer than the miss, when the miss is older than 12 hours, or for a schedule first seen after it', async () => {
  const stale = { morning: { seenAt: ago(48 * HOUR), lastRun: { at: ago(24 * HOUR), result: 'x' } } };
  const cases = [
    [schedule({ catchUp: false }), stale],
    [schedule({ catchUp: true }), { morning: { seenAt: ago(48 * HOUR), lastRun: { at: ago(10 * 60_000), result: 'x' } } }],
    [schedule({ catchUp: true, cron: '0 20 * * *' }), stale],
    [schedule({ catchUp: true }), { morning: { seenAt: ago(5 * 60_000) } }],
    [schedule({ catchUp: true }), undefined],
    [schedule({ catchUp: true, enabled: false }), stale],
  ];
  for (const [s, history] of cases) {
    const { scheduler, state } = setup({ schedules: [s], history });
    scheduler.start();
    await scheduler.settled();
    assert.equal(state.launches.length, 0, JSON.stringify([s.cron, history]));
  }
});

test('a schedule is first seen when the scheduler starts, so a brand new one never catches up', async () => {
  const { scheduler, state, historyFile } = setup({ schedules: [schedule({ catchUp: true })] });
  scheduler.start();
  await scheduler.settled();
  assert.equal(state.launches.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(historyFile, 'utf8')).schedules.morning.seenAt, new Date(T0).toISOString());
});

test('log names are checked strictly: only a timestamp name inside the schedule folder is served', async () => {
  const { scheduler, state, dir } = setup({ schedules: [command()] });
  scheduler.start();
  await state.fires[0]();
  fs.writeFileSync(path.join(dir, 'secret.log'), 'nope');
  for (const file of ['../../secret.log', '..\\..\\secret.log', 'secret.log', '20260101-000000-000.log/..', '20260101-000000-000.txt', '']) {
    assert.throws(() => scheduler.readLog('sync', file), { status: 400 }, file);
  }
  for (const id of ['../x', 'a/b', '']) assert.throws(() => scheduler.readLog(id, '20260101-000000-000.log'), { status: 400 }, id);
  assert.throws(() => scheduler.readLog('sync', '20250101-000000-000.log'), { status: 404 });
  assert.deepEqual(scheduler.logs('nothing-yet'), []);
});

test('a command drops the account foreman was started from once Settings has accounts, and can still set its own', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-sched-env-'));
  const print = 'node -e "console.log(String(process.env.CLAUDE_CONFIG_DIR))"';
  async function output(accounts, script = print) {
    const logsDir = fs.mkdtempSync(path.join(dir, 'runs-'));
    const schedules = [command({ run: { type: 'command', command: script, cwd: dir, timeoutMinutes: 1 } })];
    const scheduler = createScheduler({ getConfig: () => ({ schedules, accounts }), env: { ...process.env, CLAUDE_CONFIG_DIR: 'inherited' }, historyFile: path.join(logsDir, 'h.json'), logsDir, now: () => T0, toast: () => {}, onChange: () => {} });
    await scheduler.runNow('sync').finished;
    return scheduler.readLog('sync', scheduler.logs('sync')[0].file).split(/\r?\n/)[0].trim();
  }
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  assert.equal(await output([]), 'inherited');
  assert.equal(await output(accounts), 'undefined');
  const set = process.platform === 'win32' ? 'set "CLAUDE_CONFIG_DIR=own"&& ' : 'CLAUDE_CONFIG_DIR=own ';
  assert.equal(await output(accounts, `${set}${print}`), 'own');
});
