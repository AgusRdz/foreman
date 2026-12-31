import { el } from './dom.js';
import { icon } from './icons.js';
import { readTermTheme } from './themes.js';

// What a phone's keyboard has no key for.
const KEYS = [['Esc', '\x1b'], ['Tab', '\t'], ['\u2191', '\x1b[A', 'Up'], ['\u2193', '\x1b[B', 'Down'], ['\u2190', '\x1b[D', 'Left'], ['\u2192', '\x1b[C', 'Right'], ['Enter', '\r'], ['Ctrl+C', '\x03'], ['\u21e7Tab', '\x1b[Z', 'Shift+Tab']];

// The terminal of a session in the size it has on the computer: it is moved around in, and never fitted to this screen,
// which would shrink it there too.
export function createPhoneTerminal({ id, title, send, onBack }) {
  const term = new Terminal({ cursorBlink: true, fontSize: 13, scrollback: 5000, allowProposedApi: true, theme: readTermTheme(), linkHandler: { activate: () => {} } });
  term.loadAddon(new Unicode11Addon.Unicode11Addon());
  term.unicode.activeVersion = '11';
  const host = el('div', { class: 'ph-term' });
  const room = el('div', { class: 'ph-term-room' }, host);
  const type = (data) => send({ type: 'input', id, data });
  // Pressed without taking the focus, so the keyboard stays as it is, up or down.
  const key = ([label, data, name]) => el('button', { type: 'button', class: 'btn', 'aria-label': name, onpointerdown: (ev) => ev.preventDefault(), onclick: () => type(data) }, label);
  const node = el('section', { class: 'ph-view' },
    el('header', { class: 'ph-top' },
      el('button', { type: 'button', class: 'btn ghost icon ph-back', 'aria-label': 'Back to the conversation', onclick: onBack }, icon('chevron', 22)),
      el('div', { class: 'ph-title' }, el('h1', {}, title), el('span', { class: 'muted' }, 'Terminal, as wide as on the computer')),
      el('button', { type: 'button', class: 'btn sm', onclick: () => term.focus() }, 'Keyboard')),
    room,
    el('div', { class: 'ph-keys', role: 'group', 'aria-label': 'Keys' }, KEYS.map(key)));

  let ended = false;
  term.onData((data) => { if (!ended) type(data); });
  // Copies a program makes stay on the computer.
  term.parser.registerOscHandler(52, () => true);

  return {
    node,
    // Opened once it is on the page, since it measures its letters there.
    open() {
      term.open(host);
      this.attach();
    },
    attach() {
      ended = false;
      term.reset();
      send({ type: 'attach', id, watch: true });
    },
    receive(msg) {
      if (msg.type === 'size') term.resize(msg.cols, msg.rows);
      else if (msg.type === 'scrollback') term.write(msg.data, () => { room.scrollTop = room.scrollHeight; });
      else if (msg.type === 'data') term.write(msg.data);
      else if (msg.type === 'exit' || msg.type === 'problem') {
        ended = true;
        term.write(`\r\n\x1b[2m[${msg.type === 'exit' ? 'session ended' : msg.message}]\x1b[0m\r\n`);
      }
    },
    dispose() {
      send({ type: 'detach', id });
      term.dispose();
    },
  };
}
