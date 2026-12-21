import { api } from './api.js';
import { usageLabel } from './model.js';

const REFRESH_MS = 5 * 60_000;

// The server caches the reading, so asking again is cheap; the page asks at most every five minutes.
export function startUsageMeter(node) {
  async function refresh() {
    try {
      const usage = await api('GET', '/api/usage');
      node.textContent = usageLabel(usage);
      node.title = usage.error ?? `Claude usage, read ${new Date(usage.readAt).toLocaleTimeString()}`;
    } catch {
      node.textContent = 'usage unavailable';
    }
  }
  refresh();
  setInterval(refresh, REFRESH_MS);
}
