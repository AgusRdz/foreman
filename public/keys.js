// xterm sends Ctrl+C and Ctrl+V to the session as ^C and ^V. Ctrl+C copies only while text is selected, so it still
// interrupts otherwise. Shift+Enter reaches xterm as a plain Enter, so it is told apart here. 'ignore' keeps Ctrl+Shift+C from opening the browser inspector when nothing is selected.
export function clipboardActionOf(ev, hasSelection) {
  if (ev.type !== 'keydown' || ev.altKey || ev.metaKey) return null;
  if (ev.shiftKey && !ev.ctrlKey && ev.code === 'Enter') return 'newline';
  if (ev.ctrlKey && ev.code === 'KeyC') return hasSelection ? 'copy' : ev.shiftKey ? 'ignore' : null;
  if ((ev.ctrlKey && ev.code === 'KeyV') || (ev.shiftKey && !ev.ctrlKey && ev.code === 'Insert')) return 'paste';
  return null;
}

export function ageLabel(iso, now = Date.now()) {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const ALT_ACTIONS = { KeyS: 'sidebar', KeyI: 'inbox', KeyM: 'desk', Comma: 'settings', KeyN: 'new', KeyJ: 'next-waiting', KeyK: 'palette' };
const DIGIT = /^Digit([1-9])$/;

// Alt alone, or Ctrl+Alt with a digit for a desktop: every other modifier mix is left to the page or the terminal. AltGr
// reaches the page as Ctrl+Alt on Windows and types @ or # on many layouts, so it is left to the terminal too.
export function shortcutOf(ev) {
  if (ev.type === 'keydown' && ev.ctrlKey && ev.altKey && !ev.shiftKey && !ev.metaKey && !ev.getModifierState?.('AltGraph')) {
    const digit = DIGIT.exec(ev.code);
    return digit ? { action: 'desktop', index: Number(digit[1]) - 1 } : null;
  }
  if (ev.type !== 'keydown' || !ev.altKey || ev.ctrlKey || ev.shiftKey || ev.metaKey) return null;
  if (ALT_ACTIONS[ev.code]) return { action: ALT_ACTIONS[ev.code] };
  const digit = DIGIT.exec(ev.code);
  return digit ? { action: 'session', index: Number(digit[1]) - 1 } : null;
}
