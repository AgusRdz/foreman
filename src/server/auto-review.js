import fs from 'node:fs';
import path from 'node:path';
import { launchAccount } from '../accounts.js';
import { withinActiveHours } from './active-hours.js';

const TICK_MS = 60_000;
const CI_WAIT_MS = 90 * 60_000;
const OUTSIDE_HOURS = 'outside active hours';

const keyOf = (item) => `${item.source}:${item.remote}#${item.key}`;
// A session that answered and is waiting for input has done its review, even though it is still open, and one I interrupted
// or moved to another conversation, with /clear for one, is mine to go on with. One an API error stopped is not finished:
// freeing its place would send the next pull request into the same error, a usage limit for one, and write each of them
// down as reviewed.
const isFinished = (session) => !session || session.state === 'ended' || (session.state === 'idle' && (Boolean(session.lastAnsweredAt) || session.stopped?.why === 'interrupted' || Boolean(session.conversations?.length)));
const isFailed = (session) => !isFinished(session) && session.state === 'idle' && Boolean(session.stopped);

function load(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).prs ?? {};
  } catch {
    return {};
  }
}

// Reviews the pull requests waiting on me, as far as the gates allow. The ledger is what a restart remembers: a head is
// written down before its session starts, so it is never launched twice.
export function createAutoReview({ getConfig, getItems, getSessions, launch, usage, toast, ledgerFile, now, onChange, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const ledger = load(ledgerFile);
  const failed = new Set();
  let paused = null;
  // Why each account is held back, so it is told once.
  const reasons = new Map();
  let timer = null;
  let evaluating = null;
  let again = false;

  // Rename is atomic on one volume, so a crash mid-write leaves the previous ledger intact.
  function save() {
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    const tmp = `${ledgerFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, prs: ledger }, null, 2));
    fs.renameSync(tmp, ledgerFile);
  }

  function count(test) {
    const byId = new Map(getSessions().map((s) => [s.id, s]));
    return Object.values(ledger).filter((e) => e.sessionId && test(byId.get(e.sessionId))).length;
  }
  const liveCount = () => count((s) => !isFinished(s));

  // Whether a pull request would be reviewed now, so the Inbox has to look for them.
  function isDue() {
    const { enabled, action, activeHours } = getConfig().autoReview;
    return enabled && Boolean(action) && withinActiveHours(activeHours, new Date(now()));
  }

  function status() {
    const { enabled, maxParallel } = getConfig().autoReview;
    const running = liveCount();
    const failures = running >= maxParallel ? count(isFailed) : 0;
    return { enabled, running, maxParallel, paused: paused ?? (failures ? `${failures === 1 ? 'a review' : `${failures} reviews`} stopped on an error` : null) };
  }

  // Gates 2 to 4. Seeing a head with running CI for the first time starts its wait.
  function isReady(item, cfg) {
    if (item.kind !== 'review' || !item.clone || item.draft || item.held || !item.headSha) return false;
    const entry = ledger[keyOf(item)];
    if (entry?.reviewedShas.includes(item.headSha)) return false;
    if (entry?.reviewedShas.length && (!cfg.rereviewOnPush || entry.rounds >= cfg.maxRoundsPerPr)) return false;
    if (item.ci !== 'running') return true;
    const pr = (ledger[keyOf(item)] ??= { reviewedShas: [], rounds: 0 });
    if (pr.pending?.sha !== item.headSha) {
      pr.pending = { sha: item.headSha, at: new Date(now()).toISOString() };
      save();
    }
    return now() - Date.parse(pr.pending.at) >= CI_WAIT_MS;
  }

  // The account a review of this pull request runs with: that of the action, or else of its repository.
  function accountOf(item, cfg) {
    const { actions = [], accounts } = getConfig();
    const action = actions.find((a) => a.id === cfg.action);
    return launchAccount(accounts, action?.account, action?.cwd ?? item.clone);
  }

  // Null when the usage of an account is below every limit that is set, else why not.
  async function usageBlock(cfg, account) {
    if (cfg.usageMax5h === null && cfg.usageMax7d === null) return null;
    const of = account ? ` of ${account.name}` : '';
    const reading = await usage.read({ fresh: true, claudeDir: account?.folder });
    const reached = [];
    for (const [label, value, limit] of [['5h', reading.fiveHour, cfg.usageMax5h], ['7d', reading.sevenDay, cfg.usageMax7d]]) {
      if (limit === null) continue;
      if (value === null || value === undefined) return { short: 'usage unreadable', detail: `usage${of} unreadable${reading.error ? `: ${reading.error}` : ''}` };
      if (value >= limit) reached.push({ short: `${label} usage ${value}%`, detail: `${label} usage${of} ${value}% (limit ${limit}%)` });
    }
    return reached.length ? { short: reached.map((r) => r.short).join(', '), detail: reached.map((r) => r.detail).join('; ') } : null;
  }

  async function launchOne(item, cfg) {
    const key = keyOf(item);
    const before = ledger[key] && structuredClone(ledger[key]);
    const entry = (ledger[key] ??= { reviewedShas: [], rounds: 0 });
    entry.reviewedShas.push(item.headSha);
    entry.rounds += 1;
    delete entry.pending;
    save();
    try {
      const session = await launch({ action: cfg.action, item: { key: item.key, url: item.url, repo: item.repo, title: item.title }, repo: item.clone });
      entry.sessionId = session.id;
      save();
      toast({ title: `Auto review started: ${item.title}`, body: item.repo, url: item.url });
      return true;
    } catch (err) {
      if (before) ledger[key] = before;
      else delete ledger[key];
      save();
      // A 409 means the checkout is busy, which the next evaluation retries without bothering anyone.
      const once = `${key}|${item.headSha}|${err.message}`;
      if (err.status !== 409 && !failed.has(once)) {
        failed.add(once);
        toast({ title: `Auto review failed: ${item.title}`, body: err.message });
      }
      return false;
    }
  }

  // Reading the usage takes a while, and the item can be put on hold meanwhile.
  const isHeldNow = (item) => getItems().some((i) => i.url === item.url && i.held);

  async function launchReady(cfg, inFlight) {
    const ready = getItems().filter((i) => i.kind === 'review').sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).filter((i) => isReady(i, cfg));
    if (!ready.length || inFlight >= cfg.maxParallel) return inFlight;
    // The usage is read once for each account the reviews run with, and one at its limit holds back only its own.
    const blocks = new Map();
    let running = inFlight;
    for (const item of ready) {
      if (running >= cfg.maxParallel) break;
      const account = accountOf(item, cfg);
      const key = account?.folder ?? '';
      if (!blocks.has(key)) {
        const block = await usageBlock(cfg, account);
        blocks.set(key, block);
        if (block && reasons.get(key) !== block.detail) toast({ title: 'Auto review paused', body: block.detail });
        if (block) reasons.set(key, block.detail);
        else reasons.delete(key);
      }
      if (!blocks.get(key) && !isHeldNow(item) && await launchOne(item, cfg)) running += 1;
    }
    paused = [...new Set([...blocks.values()].filter(Boolean).map((b) => b.short))].join('; ') || null;
    return running;
  }

  async function pass() {
    clearTimer(timer);
    timer = null;
    const cfg = getConfig().autoReview;
    let inFlight = liveCount();
    try {
      if (!cfg.enabled || !cfg.action) paused = null;
      else if (!withinActiveHours(cfg.activeHours, new Date(now()))) paused = OUTSIDE_HOURS;
      else {
        if (paused === OUTSIDE_HOURS) paused = null;
        inFlight = await launchReady(cfg, inFlight);
      }
    } finally {
      if (cfg.enabled && inFlight > 0) {
        timer = setTimer(() => evaluate().catch((err) => console.error(`foreman: auto-review failed: ${err.message}`)), TICK_MS);
        timer.unref?.();
      }
      onChange(status());
    }
  }

  // A request that arrives mid-pass is not lost: the pass runs once more when it ends.
  function evaluate() {
    if (evaluating) {
      again = true;
      return evaluating;
    }
    evaluating = (async () => {
      do {
        again = false;
        await pass();
      } while (again);
    })().finally(() => { evaluating = null; });
    return evaluating;
  }

  return { evaluate, isDue, status };
}
