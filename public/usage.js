import { api } from './api.js';
import { el } from './dom.js';
import { usageLeft } from './model.js';

const REFRESH_MS = 5 * 60_000;

const gauge = ({ label, left, tone, resets }) => el('span', { class: `gauge ${tone}` },
  label,
  left !== null && el('span', { class: 'gauge-bar', 'aria-hidden': 'true' }, el('span', { style: `width: ${left}%` })),
  el('span', { class: 'left' }, left === null ? '?' : `${left}% left`),
  resets && el('span', { class: 'resets' }, `resets ${resets}`));

// The server caches the reading, so asking again is cheap; the page asks at most every five minutes.
export function startUsageMeter(node) {
  async function refresh() {
    try {
      const usage = await api('GET', '/api/usage');
      const windows = usageLeft(usage);
      node.replaceChildren(...(windows.length ? windows.map(gauge) : ['usage unavailable']));
      node.title = usage.error ?? ['Claude usage', ...windows.map((w) => w.detail), `Read ${new Date(usage.readAt).toLocaleTimeString()}`].join('\n');
    } catch {
      node.textContent = 'usage unavailable';
    }
  }
  refresh();
  setInterval(refresh, REFRESH_MS);
}
