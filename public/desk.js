import { el } from './dom.js';
import { cardTitle, repoName, stateLabel } from './model.js';
import { createTerminal } from './terminal.js';

export const DESK_MAX = 4;
const DESK_KEY = 'foreman.desk';

function load() {
  try {
    const ids = JSON.parse(localStorage.getItem(DESK_KEY) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(0, DESK_MAX) : [];
  } catch {
    return [];
  }
}

// The desktop: up to four sessions side by side, each in its own terminal. Its terminals stay attached only while it is
// shown, and only the focused one takes the keyboard. The sessions on it are kept in this browser.
export function createDesk(root, { send, onOpen, onFocus, onError }) {
  let ids = load();
  let focused = null;
  let shown = false;
  let font = null;
  let last = { sessions: [], actions: [] };
  const tiles = new Map();
  const grid = el('div', { class: 'desk-grid' });
  const empty = el('p', { class: 'desk-empty' }, 'Nothing on the desktop yet. Open a session and choose Add to desktop, or find it in the palette (Alt+K).');
  root.replaceChildren(grid, empty);

  const save = () => localStorage.setItem(DESK_KEY, JSON.stringify(ids));

  function attach(tile) {
    tile.term.show(tile.id);
    send({ type: 'attach', id: tile.id });
    tile.term.refit();
    tile.term.repaint();
  }

  function mark() {
    for (const tile of tiles.values()) tile.node.classList.toggle('focused', tile.id === focused);
  }

  // A tile's parts are made once and only their text changes: replacing them under the pointer would swallow a click,
  // and moving the tile would take the focus from its terminal.
  function tileFor(id) {
    if (tiles.has(id)) return tiles.get(id);
    const dot = el('span', { class: 'dot' });
    const name = el('span', { class: 'name' });
    const state = el('span', { class: 'muted state' });
    const head = el('div', { class: 'tile-head' }, dot, name, state,
      el('button', { type: 'button', class: 'btn ghost sm', title: 'Open this session on its own', onclick: () => onOpen(id) }, 'Open'),
      el('button', { type: 'button', class: 'btn ghost sm', title: 'Take it off the desktop', 'aria-label': 'Remove from desktop', onclick: () => remove(id) }, '×'));
    const body = el('div', { class: 'tile-term' });
    const node = el('div', { class: 'tile', onfocusin: () => { if (focused === id) return; focused = id; mark(); onFocus(id); } }, head, el('div', { class: 'tile-host' }, body));
    const tile = { id, node, dot, name, state, body, term: null };
    tiles.set(id, tile);
    return tile;
  }

  // xterm measures its characters when it opens, so a tile gets its terminal once it is in the page.
  function open(tile) {
    tile.term = createTerminal(tile.body, {
      onInput: (sid, data) => send({ type: 'input', id: sid, data }),
      onResize: (sid, cols, rows) => send({ type: 'resize', id: sid, cols, rows }),
      onError,
    });
    if (font) tile.term.setFont(font);
  }

  function drop(id) {
    const tile = tiles.get(id);
    if (!tile) return;
    if (shown) send({ type: 'detach', id });
    tile.term.dispose();
    tile.node.remove();
    tiles.delete(id);
    if (focused === id) focused = null;
  }

  function remove(id) {
    ids = ids.filter((x) => x !== id);
    save();
    drop(id);
    draw();
  }

  // Drawn only while shown: a hidden desktop has no size for its terminals to take.
  function draw() {
    if (!shown) return;
    const { sessions, actions } = last;
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const on = ids.filter((id) => byId.has(id) && !byId.get(id).external);
    for (const id of [...tiles.keys()]) if (!on.includes(id)) drop(id);
    grid.className = `desk-grid n${on.length}`;
    const nodes = on.map((id) => {
      const s = byId.get(id);
      const tile = tileFor(id);
      tile.node.classList.toggle('waiting', s.state === 'waiting');
      tile.dot.className = `dot ${s.state}`;
      tile.name.textContent = cardTitle(s, actions);
      tile.name.title = s.actualCwd ?? s.cwd;
      tile.state.textContent = `${repoName(s)} \u00b7 ${s.state === 'waiting' && s.asks ? `asks: ${s.asks}` : stateLabel(s)}`;
      return tile.node;
    });
    if (nodes.some((node, i) => grid.children[i] !== node) || grid.children.length !== nodes.length) grid.replaceChildren(...nodes);
    empty.hidden = on.length > 0;
    mark();
    for (const tile of tiles.values()) {
      if (tile.term) continue;
      open(tile);
      if (shown) attach(tile);
    }
  }

  return {
    get focused() { return focused; },
    has: (id) => ids.includes(id),
    get full() { return ids.length >= DESK_MAX; },

    // False when the desktop is full.
    add(id) {
      if (ids.includes(id)) return true;
      if (ids.length >= DESK_MAX) return false;
      ids = [...ids, id];
      save();
      draw();
      return true;
    },
    remove,
    // Sessions that were dismissed leave the desktop.
    keepOnly(sessions) {
      const known = new Set(sessions.map((s) => s.id));
      for (const id of ids.filter((x) => !known.has(x))) remove(id);
    },

    // The tiles already open are attached here, the new ones when draw opens them.
    show() {
      shown = true;
      for (const tile of tiles.values()) attach(tile);
      draw();
    },
    hide() {
      shown = false;
      for (const id of tiles.keys()) send({ type: 'detach', id });
    },
    receive(msg) {
      tiles.get(msg.id)?.term?.receive(msg);
    },
    focus(id) {
      tiles.get(id)?.term?.focus();
    },
    render(sessions, actions) {
      last = { sessions, actions };
      draw();
    },
    paint() {
      for (const tile of tiles.values()) tile.term?.paint();
    },
    setFont(next) {
      font = next;
      for (const tile of tiles.values()) tile.term?.setFont(next);
    },
  };
}
