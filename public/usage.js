import { api } from './api.js';
import { el } from './dom.js';
import { usageLeft } from './model.js';

const REFRESH_MS = 5 * 60_000;

// Shown while its part of the meter is hovered or focused: the title of an element takes a second to come, and never does
// by keyboard.
const withPopup = (id, props, content, lines) => el('span', { ...props, tabIndex: 0, role: 'group', 'aria-describedby': id },
  content, el('span', { class: 'usage-popup', role: 'tooltip', id }, lines.map((line) => el('span', {}, line))));

const gauge = ({ label, left, tone, detail }, about) => withPopup(`usage-${label}`, { class: `gauge ${tone}` }, [
  label,
  left !== null && el('span', { class: 'gauge-bar', 'aria-hidden': 'true' }, el('span', { style: `width: ${left}%` })),
  el('span', { class: 'left' }, left === null ? '?' : [`${left}%`, el('span', { class: 'word' }, ' left')]),
], [detail, ...about]);

// With little room only the short text shows; why it is so is in the popup.
const unavailable = (lines) => withPopup('usage-error', { class: 'gauge', 'aria-label': 'Claude usage unavailable' }, [
  el('span', { class: 'long' }, 'usage unavailable'), el('span', { class: 'short' }, 'usage ?'),
], lines.filter(Boolean));

// Puts the new parts in place of the old ones, and the focus back on the one that had it, so its popup stays open.
function redraw(node, parts) {
  const active = node.contains(document.activeElement) ? document.activeElement.getAttribute('aria-describedby') : null;
  node.replaceChildren(...parts);
  if (active) (parts.find((part) => part.getAttribute('aria-describedby') === active) ?? parts.at(-1)).focus({ preventScroll: true });
}

const reading = () => el('span', {}, el('span', { class: 'long' }, 'reading usage'), el('span', { class: 'short' }, '\u2026'));

// The server caches the reading of each account, so asking again is cheap; the page asks every five minutes, and when the
// session on screen is of another account.
export function createUsageMeter(node) {
  let shown = { session: null, key: '', label: null };
  let started = false;
  const last = new Map();

  function draw() {
    const { key, label } = shown;
    const answer = last.get(key);
    const name = label && el('span', { class: 'usage-account', title: 'Claude account' }, label);
    if (!answer) return redraw(node, [name, name && reading()].filter(Boolean));
    const about = [label && `Account: ${label}`, answer.readAt && `Read at ${new Date(answer.readAt).toLocaleTimeString()}`].filter(Boolean);
    const windows = usageLeft(answer);
    return redraw(node, [name, ...(windows.length ? windows.map((w) => gauge(w, about)) : [unavailable([answer.error, ...about])])].filter(Boolean));
  }

  // An answer that comes once another account is on screen is kept for when its own is back.
  async function refresh() {
    const { session, key } = shown;
    const answer = await api('GET', `/api/usage${session ? `?session=${encodeURIComponent(session)}` : ''}`).catch((error) => ({ fiveHour: null, sevenDay: null, error: error.message }));
    last.set(key, answer);
    if (shown.key === key) draw();
  }

  return {
    start() {
      started = true;
      refresh();
      setInterval(refresh, REFRESH_MS);
    },
    show(next) {
      const { key, label } = shown;
      shown = next;
      if (next.key === key && next.label === label) return;
      draw();
      if (started && next.key !== key) refresh();
    },
  };
}
