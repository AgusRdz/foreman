// Polls the enabled providers and keeps the last answer, so a page opening later sees it without waiting on a CLI.
export function createInbox({ getConfig, getProviders, repos, onChange, onRefreshed = () => {}, now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let results = {};
  let refreshedAt = null;
  let refreshing = false;
  let running = null;
  let started = false;
  let timer = null;

  function snapshot() {
    const items = Object.values(results).flatMap((r) => r.items)
      .map((item) => ({ ...item, clone: repos.byRemote(item.remote) }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const errors = Object.fromEntries(Object.entries(results).filter(([, r]) => r.error).map(([source, r]) => [source, r.error]));
    return { items, errors, enabled: Object.keys(results), refreshedAt, refreshing };
  }

  function schedule() {
    if (!started) return;
    clearTimer(timer);
    timer = setTimer(() => { refresh(); }, getConfig().inbox.pollMinutes * 60_000);
    timer.unref?.();
  }

  async function run() {
    refreshing = true;
    onChange();
    await repos.list().catch(() => {});
    const next = {};
    await Promise.all(getProviders().map(async (provider) => {
      try {
        next[provider.source] = await provider.list();
      } catch (err) {
        next[provider.source] = { items: [], error: err.message };
      }
    }));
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

  return {
    snapshot,
    refresh,
    start() {
      started = true;
      return refresh();
    },
  };
}
