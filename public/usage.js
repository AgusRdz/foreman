import { api } from './api.js';
import { el } from './dom.js';
import { usageLeft } from './model.js';

const REFRESH_MS = 5 * 60_000;

// Shown while its part of the meter is hovered or focused: the title of an element takes a second to come, and never does
// by keyboard.
const withPopup = (id, props, content, lines) => el('span', { ...props, tabIndex: 0, role: 'group', 'aria-describedby': id },
  content, el('span', { class: 'usage-popup', role: 'tooltip', id }, lines.map((line) => el('span', {}, line))));

const gauge = ({ label, left, tone, detail }, readAt) => withPopup(`usage-${label}`, { class: `gauge ${tone}` }, [
  label,
  left !== null && el('span', { class: 'gauge-bar', 'aria-hidden': 'true' }, el('span', { style: `width: ${left}%` })),
  el('span', { class: 'left' }, left === null ? '?' : [`${left}%`, el('span', { class: 'word' }, ' left')]),
], [detail, readAt]);

// With little room only the short text shows; why it is so is in the popup.
const unavailable = (lines) => withPopup('usage-error', { class: 'gauge', 'aria-label': 'Claude usage unavailable' }, [
  el('span', { class: 'long' }, 'usage unavailable'), el('span', { class: 'short' }, 'usage ?'),
], lines.filter(Boolean));

// Puts the new parts in place of the old ones, and the focus back on the one that had it, so its popup stays open.
function redraw(node, parts) {
  const active = node.contains(document.activeElement) ? document.activeElement.getAttribute('aria-describedby') : null;
  node.replaceChildren(...parts);
  if (active) (parts.find((part) => part.getAttribute('aria-describedby') === active) ?? parts[0]).focus({ preventScroll: true });
}

// The server caches the reading, so asking again is cheap; the page asks at most every five minutes.
export function startUsageMeter(node) {
  async function refresh() {
    try {
      const usage = await api('GET', '/api/usage');
      const windows = usageLeft(usage);
      const readAt = `Read at ${new Date(usage.readAt).toLocaleTimeString()}`;
      redraw(node, windows.length ? windows.map((w) => gauge(w, readAt)) : [unavailable([usage.error, readAt])]);
    } catch (error) {
      redraw(node, [unavailable([error.message])]);
    }
  }
  refresh();
  setInterval(refresh, REFRESH_MS);
}
