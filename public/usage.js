import { api } from './api.js';
import { el } from './dom.js';
import { usageLeft } from './model.js';

const REFRESH_MS = 5 * 60_000;

const gauge = ({ label, left, tone }) => el('span', { class: `gauge ${tone}` },
  label,
  left !== null && el('span', { class: 'gauge-bar', 'aria-hidden': 'true' }, el('span', { style: `width: ${left}%` })),
  el('span', { class: 'left' }, left === null ? '?' : [`${left}%`, el('span', { class: 'word' }, ' left')]));

// Shown while the meter is hovered or focused: the title of an element takes a second to come, and never does by keyboard.
const popup = (lines) => el('span', { class: 'usage-popup', role: 'tooltip', id: 'usage-popup' }, lines.map((line) => el('span', {}, line)));

// The server caches the reading, so asking again is cheap; the page asks at most every five minutes.
export function startUsageMeter(node) {
  async function refresh() {
    try {
      const usage = await api('GET', '/api/usage');
      const windows = usageLeft(usage);
      const details = usage.error ? [usage.error] : [...windows.map((w) => w.detail), `Read at ${new Date(usage.readAt).toLocaleTimeString()}`];
      node.replaceChildren(...(windows.length ? windows.map(gauge) : ['usage unavailable']), popup(details));
    } catch {
      node.textContent = 'usage unavailable';
    }
  }
  refresh();
  setInterval(refresh, REFRESH_MS);
}
