import { withinActiveHours } from '../active-hours.js';

// Polls the enabled providers and keeps the last answer, so a page opening later sees it without waiting on a CLI.
export function createInbox({ getConfig, getProviders, repos, snoozed, held, findRenamed = async () => new Map(), isLocked = async () => false, isNeeded = () => false, onChange, onRefreshed = () => {}, now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let results = {};
  let renamed = new Map();
  let refreshedAt = null;
  let refreshing = false;
  let running = null;
  let started = false;
  let timer = null;

  function snapshot() {
    const items = Object.values(results).flatMap((r) => r.items)
      .map((item) => {
        const clone = repos.byRemote(item.remote);
        const old = clone ? null : renamed.get(item.remote);
        return { ...item, clone: clone ?? old ?? null, ...(old && { oldOrigin: true }), ...(snoozed?.has(item) && { snoozed: true }), ...(held?.has(item) && { held: true }) };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const errors = Object.fromEntries(Object.entries(results).filter(([, r]) => r.error).map(([source, r]) => [source, r.error]));
    // The sources turned on, answered or not: before the first answer the Inbox is loading, not empty.
    const enabled = [...new Set([...getProviders().map((p) => p.source), ...Object.keys(results)])];
    return { items, errors, enabled, pending: enabled.filter((source) => !(source in results)), refreshedAt, refreshing };
  }

  function schedule() {
    if (!started) return;
    clearTimer(timer);
    timer = setTimer(tick, getConfig().inbox.pollMinutes * 60_000);
    timer.unref?.();
  }

  // With hours set, a poll outside them or behind a locked screen is skipped, unless something else needs the answer, and
  // the next one looks again.
  async function tick() {
    const { activeHours } = getConfig().inbox;
    if (activeHours && !isNeeded() && (!withinActiveHours(activeHours, new Date(now())) || await isLocked())) schedule();
    else refresh();
  }

  async function run() {
    refreshing = true;
    onChange();
    const clones = await repos.list().catch(() => []);
    const next = {};
    const providers = getProviders();
    await Promise.all(providers.map(async (provider) => {
      try {
        next[provider.source] = await provider.list();
      } catch (err) {
        next[provider.source] = { items: [], error: err.message };
      }
    }));
    const items = Object.values(next).flatMap((r) => r.items);
    renamed = await findRenamed(items, clones, Object.fromEntries(providers.map((p) => [p.source, p.projectId])));
    // An item missing because its source failed may still be there, so its snooze stays.
    if (!Object.values(next).some((r) => r.error)) snoozed?.keepOnly(items);
    results = next;
    refreshedAt = new Date(now()).toISOString();
    refreshing = false;
  }

  function refresh() {
    running ??= run().finally(() => {
      running = null;
      schedule();
      onChange();
      onRefreshed();
    });
    return running;
  }

  function reviewAt(url) {
    const item = snapshot().items.find((i) => i.url === url && i.kind === 'review');
    if (!item) throw Object.assign(new Error('not a review request in the inbox'), { status: 404 });
    return item;
  }

  return {
    snapshot,
    refresh,
    snooze(url, on) {
      snoozed.set(reviewAt(url), on);
      onChange();
    },
    hold(url, on) {
      held.set(reviewAt(url), on);
      onChange();
      // Auto-review starts from a refresh, so this starts the review that waited.
      if (!on) refresh();
    },
    start() {
      started = true;
      return refresh();
    },
  };
}
