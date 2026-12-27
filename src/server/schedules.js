import fs from 'node:fs';
import path from 'node:path';
import { Cron } from 'croner';
import { accountEnv } from '../accounts.js';
import { stamp } from '../stamp.js';
import { OUTPUT_MAX_BYTES, runShell } from './command-run.js';

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LOG_NAME = /^\d{8}-\d{6}-\d{3}\.log$/;
const KEEP_LOGS = 20;
const CATCH_UP_MS = 12 * 3_600_000;

const fail = (status, message) => Object.assign(new Error(message), { status });

// Null when croner can run it, else the reason. Five fields only: croner's optional seconds and nicknames are not offered.
export function cronProblem(cron, timezone) {
  if (typeof cron !== 'string' || cron.trim().split(/\s+/).length !== 5) return 'must have exactly five fields: minute, hour, day of month, month, day of week';
  try {
    const job = new Cron(cron.trim(), { timezone: timezone || undefined, paused: true });
    const next = job.nextRun();
    job.stop();
    return next ? null : 'never runs';
  } catch (err) {
    return err.message;
  }
}

export function nextRuns(cron, timezone, count, from) {
  const problem = cronProblem(cron, timezone);
  if (problem) throw fail(400, `cron ${problem}`);
  const job = new Cron(cron.trim(), { timezone: timezone || undefined, paused: true });
  const runs = job.nextRuns(count, from).map((d) => d.toISOString());
  job.stop();
  return runs;
}

const defaultJob = (cron, options, fn) => new Cron(cron, options, fn);

// A command runs with the default account, unless it sets CLAUDE_CONFIG_DIR itself.
export function createScheduler({
  getConfig, launch, env = process.env,
  runCommand = ({ command, cwd, timeoutMs }) => runShell({ command, cwd, timeoutMs, maxBytes: OUTPUT_MAX_BYTES, env: accountEnv(env, { accounts: getConfig().accounts }) }),
  historyFile, logsDir, now, toast, onChange, createJob = defaultJob,
}) {
  const jobs = new Map();
  const running = new Set();
  const inflight = new Set();
  const history = load(historyFile);

  function load(file) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')).schedules ?? {};
    } catch {
      return {};
    }
  }

  // Rename is atomic on one volume, so a crash mid-write leaves the previous history intact.
  function save() {
    fs.mkdirSync(path.dirname(historyFile), { recursive: true });
    const tmp = `${historyFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, schedules: history }, null, 2));
    fs.renameSync(tmp, historyFile);
  }

  const find = (id) => getConfig().schedules.find((s) => s.id === id);
  const logDir = (id) => {
    if (!SLUG.test(id)) throw fail(400, 'not a schedule id');
    return path.join(logsDir, id);
  };

  function writeLog(id, out) {
    const dir = logDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const end = out.output && !out.output.endsWith('\n') ? '\n' : '';
    const outcome = out.timedOut ? 'timed out' : `exit ${out.code}`;
    fs.writeFileSync(path.join(dir, `${stamp(new Date(now()))}.log`), `${out.output}${end}${out.truncated ? '[output truncated]\n' : ''}[${outcome}]\n`);
    for (const old of fs.readdirSync(dir).filter((f) => LOG_NAME.test(f)).sort().reverse().slice(KEEP_LOGS)) fs.rmSync(path.join(dir, old), { force: true });
  }

  // The outcome to record, and what to tell the user when it went wrong.
  async function execute({ id, run }) {
    if (run.type === 'action') {
      const session = await launch({ action: run.action, repo: run.repo });
      return { result: 'started a session', session: session.id };
    }
    const out = await runCommand({ command: run.command, cwd: run.cwd, timeoutMs: run.timeoutMinutes * 60_000 });
    writeLog(id, out);
    if (out.timedOut) return { result: `error timed out after ${run.timeoutMinutes} min`, failure: `timed out after ${run.timeoutMinutes} min` };
    return { result: `exit ${out.code}`, ...(out.code !== 0 && { failure: `exit ${out.code}` }) };
  }

  async function run(schedule) {
    running.add(schedule.id);
    onChange();
    const at = new Date(now()).toISOString();
    let outcome;
    try {
      outcome = await execute(schedule);
    } catch (err) {
      outcome = { result: `error ${err.message}`, failure: err.message };
    }
    try {
      history[schedule.id] = { ...history[schedule.id], lastRun: { at, result: outcome.result, ...(outcome.session && { session: outcome.session }) } };
      save();
    } finally {
      running.delete(schedule.id);
      onChange();
    }
    if (outcome.failure) toast({ title: `Schedule failed: ${schedule.label}`, body: outcome.failure });
  }

  function track(promise) {
    inflight.add(promise);
    const forget = () => inflight.delete(promise);
    promise.then(forget, forget);
    return promise;
  }

  function fire(id) {
    const schedule = find(id);
    if (!schedule?.enabled || running.has(id)) return undefined;
    return track(run(schedule));
  }

  // A schedule is first seen now, so catch-up never replays the time before it existed.
  function seen(id) {
    history[id] ??= {};
    if (history[id].seenAt) return false;
    history[id].seenAt = new Date(now()).toISOString();
    return true;
  }

  function rebuild() {
    for (const job of jobs.values()) job.stop();
    jobs.clear();
    let added = false;
    for (const schedule of getConfig().schedules) {
      added = seen(schedule.id) || added;
      if (schedule.enabled) jobs.set(schedule.id, createJob(schedule.cron, { timezone: schedule.timezone, unref: true }, () => fire(schedule.id)));
    }
    if (added) save();
  }

  function missedRun({ id, cron, timezone }) {
    const entry = history[id] ?? {};
    const since = Math.max(now() - CATCH_UP_MS, Date.parse(entry.seenAt) || 0, Date.parse(entry.lastRun?.at) || 0);
    const job = new Cron(cron, { timezone, paused: true });
    let missed = null;
    for (let t = job.nextRun(new Date(since)); t && t.getTime() <= now(); t = job.nextRun(t)) missed = t;
    job.stop();
    return missed;
  }

  return {
    start() {
      rebuild();
      for (const schedule of getConfig().schedules) {
        if (schedule.enabled && schedule.catchUp && missedRun(schedule)) fire(schedule.id);
      }
    },

    rebuild,

    stop() {
      for (const job of jobs.values()) job.stop();
      jobs.clear();
    },

    list: () => getConfig().schedules.map((s) => ({
      ...s,
      nextRun: s.enabled ? nextRuns(s.cron, s.timezone, 1, new Date(now()))[0] : null,
      last: history[s.id]?.lastRun ?? null,
      running: running.has(s.id),
    })),

    // Answers at once: a command can run for half an hour, and its outcome arrives through onChange.
    runNow(id) {
      const schedule = find(id);
      if (!schedule) throw fail(404, 'unknown schedule');
      if (running.has(id)) throw fail(409, 'schedule is already running');
      return { finished: track(run(schedule)) };
    },

    settled: () => Promise.all([...inflight]),

    logs(id) {
      const dir = logDir(id);
      let files;
      try {
        files = fs.readdirSync(dir);
      } catch {
        return [];
      }
      return files.filter((f) => LOG_NAME.test(f)).sort().reverse().map((file) => ({ file, size: fs.statSync(path.join(dir, file)).size }));
    },

    readLog(id, file) {
      const dir = logDir(id);
      if (!LOG_NAME.test(file)) throw fail(400, 'not a log file name');
      try {
        return fs.readFileSync(path.join(dir, file), 'utf8');
      } catch {
        throw fail(404, 'no such log');
      }
    },
  };
}
