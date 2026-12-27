const HOUR_MS = 3_600_000;
const WINDOWS = [['fiveHour', '5-hour window', 5 * HOUR_MS], ['sevenDay', 'week', 7 * 24 * HOUR_MS]];
// Usage only grows inside a window, so this much more left means that another one began. So does the length of a window
// since it was told, for the ones that went by with no reading.
const NEW_WINDOW = 5;

// Tells once per account and window that little usage is left, from the readings the meter and auto-review take: it never
// asks for one. limit is the percentage left to tell at, null when off. In memory, so a restart may tell it again.
export function createLowUsage({ getLimit, nameOf, tell }) {
  const told = new Map();
  return (key, reading) => {
    const limit = getLimit();
    if (limit === null) return void told.clear();
    const at = Date.parse(reading.readAt);
    for (const [window, label, length] of WINDOWS) {
      if (reading[window] === null || reading[window] === undefined) continue;
      const id = `${window}:${key}`;
      const left = Math.max(0, 100 - Math.round(reading[window]));
      const last = told.get(id);
      if (left > limit) {
        // A point above the limit may be a figure that wavers, not another window.
        if (last && (left > last.left + NEW_WINDOW || last.limit !== limit)) told.delete(id);
      } else if (last && left <= last.left + NEW_WINDOW && !(at - last.at >= length)) last.left = Math.min(last.left, left);
      else {
        told.set(id, { left, at, limit });
        const account = nameOf(key);
        const resets = reading[`${window}Resets`];
        tell({ title: `${account ? `${account}: ` : ''}${left}% of the ${label} left`, body: resets ? `It resets ${resets}.` : 'Claude did not say when it resets.' });
      }
    }
    return undefined;
  };
}
