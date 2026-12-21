import { api } from './api.js';

const REFRESH_MS = 10_000;

// The server reads only what a transcript gained since the last poll, so polling is cheap, but nobody sees the numbers
// while the page or the Sessions tab is hidden.
export function startTokenMeter({ onTokens, isVisible }) {
  async function refresh() {
    if (!isVisible()) return;
    try {
      onTokens(await api('GET', '/api/tokens'));
    } catch {
      onTokens({});
    }
  }
  setInterval(refresh, REFRESH_MS);
  document.addEventListener('visibilitychange', refresh);
  return { refresh };
}
