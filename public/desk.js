import { el } from './dom.js';
import { icon } from './icons.js';
import { cardTitle, repoName, shownState, stateLabel } from './model.js';
import { withKeys } from './keys.js';
import { createTerminal } from './terminal.js';

// How many sessions one desktop may hold is a setting; this is only the most a browser's kept desktops are read with.
export const DESK_CEILING = 16;
export const DESKS_MAX = 9;
const DESKS_KEY = 'foreman.desks';
const NAME_MAX = 40;
// How long a session just started may take to be listed.
const LISTED_WITHIN_MS = 5000;
// Of its own, so what is dragged is taken for text by no terminal or box.
const TILE_TYPE = 'application/x-foreman-tile';

const cleanName = (name) => (typeof name === 'string' ? name.trim().slice(0, NAME_MAX) : '');

// What this browser kept, made whole: one to nine desktops, each named, and one current. An empty desktop does not
// outlive the page unless it is the only one. "Desktop" was the first one's name before desktops were numbered from 1.
export function normalizeDesks(value) {
  const all = (Array.isArray(value?.desks) ? value.desks : [])
    .filter((d) => typeof d?.id === 'string')
    .slice(0, DESKS_MAX)
    .map((d) => {
      const ids = [...new Set(Array.isArray(d.ids) ? d.ids.filter((x) => typeof x === 'string') : [])].slice(0, DESK_CEILING);
      return { id: d.id, name: cleanName(d.name) || 'Desktop', ids, ...(ids.includes(d.large) && { large: d.large }) };
    });
  const filled = all.filter((d) => d.ids.length);
  const desks = filled.length ? filled : all.slice(0, 1);
  for (const desk of desks) if (desk.name === 'Desktop' && !desks.some((d) => d.name === 'Desktop 1')) desk.name = 'Desktop 1';
  if (!desks.length) desks.push({ id: 'd1', name: 'Desktop 1', ids: [] });
  return { desks, current: desks.some((d) => d.id === value?.current) ? value.current : desks[0].id };
}

// The desktops left after sessions were dismissed: one that lost its last session closes, and one desktop always stays.
export function withoutEmptied(desks, known) {
  const kept = desks.map((d) => ({ ...d, ids: d.ids.filter((id) => known.has(id)) })).filter((d, i) => d.ids.length || !desks[i].ids.length);
  return kept.length ? kept : [{ ...desks[0], ids: [] }];
}

// "Desktop 1" and on, the lowest number not taken.
export function nextDeskName(desks) {
  const taken = new Set(desks.map((d) => d.name));
  let n = 1;
  while (taken.has(`Desktop ${n}`)) n += 1;
  return `Desktop ${n}`;
}

// The place of the desktop after the current one, the first after the last; or of the one before, with step -1.
export const nextDeskIndex = (desks, step = 1) => (desks.findIndex((d) => d.current) + step + desks.length) % desks.length;

// What closing a desktop asks first, given how many sessions it shows; null when it is empty and there is no layout to lose.
export function closeQuestion(name, count) {
  if (!count) return null;
  return {
    title: `Close ${name}?`,
    text: count === 1 ? 'Its session goes on, in the list. Only this layout is lost.' : `Its ${count} sessions go on, in the list. Only this layout is lost.`,
  };
}

// The sessions in the order of their tiles: the large one goes first, and has its own place back when it stops being it.
export const tileOrder = (ids, large) => (ids.includes(large) ? [large, ...ids.filter((id) => id !== large)] : ids);

// The session after the one in focus, the first after the last and when none is; or the one before, with step -1, the
// last when none is.
export function nextTile(order, focused, step = 1) {
  const at = order.indexOf(focused);
  if (at < 0) return order.at(step < 0 ? -1 : 0) ?? null;
  return order[(at + step + order.length) % order.length];
}

// A desktop with two of its sessions in each other's place, the large one included; as it was when one is not there.
export function swapped(desk, a, b) {
  if (!desk.ids.includes(a) || !desk.ids.includes(b)) return desk;
  const other = (id) => (id === a ? b : id === b ? a : id);
  return { ...desk, ids: desk.ids.map(other), ...(desk.large && { large: other(desk.large) }) };
}

// Columns and rows for n tiles: one fills the desktop, two sit side by side, then as square a grid as fits. With a large
// one, which takes the whole of a first column twice as wide, they are those of the others.
export function gridOf(n, large = false) {
  if (large) {
    const columns = n <= 4 ? 1 : n <= 9 ? 2 : 3;
    return { columns, rows: Math.ceil((n - 1) / columns) };
  }
  const columns = n <= 1 ? 1 : n <= 4 ? 2 : Math.ceil(Math.sqrt(n));
  return { columns, rows: Math.max(1, Math.ceil(n / columns)) };
}

function load() {
  try {
    return normalizeDesks(JSON.parse(localStorage.getItem(DESKS_KEY) ?? 'null'));
  } catch {
    return normalizeDesks(null);
  }
}

// Desktops: each shows sessions side by side, each in its own terminal, up to the number limit() gives. Its terminals
// stay attached only while it is shown, and only the focused one takes the keyboard. Which desktops there are is kept in
// this browser.
export function createDesk(root, { send, onOpen, onFocus, onError, onConfirm, onChange, limit }) {
  let state = load();
  let focused = null;
  let shown = false;
  let font = null;
  let editing = null;
  let dragged = null;
  // The session to give the keyboard to once its tile is drawn, and those put here before the list had them.
  let arriving = null;
  const unlisted = new Set();
  let last = { sessions: [], actions: [] };
  const tiles = new Map();
  const tabs = new Map();
  const tabBar = el('div', { class: 'desk-tabs', role: 'toolbar', 'aria-label': 'Desktops' });
  const addTab = el('button', { type: 'button', class: 'btn ghost sm', title: 'New desktop', 'aria-label': 'New desktop', onclick: () => create() }, '+');
  const grid = el('div', { class: 'desk-grid' });
  const empty = el('p', { class: 'desk-empty' });
  root.replaceChildren(tabBar, grid, empty);

  // Told once whatever changed the desktops is done.
  const save = () => {
    localStorage.setItem(DESKS_KEY, JSON.stringify(state));
    queueMicrotask(onChange);
  };
  const current = () => state.desks.find((d) => d.id === state.current);

  function attach(tile) {
    tile.term.show(tile.id);
    send({ type: 'attach', id: tile.id });
    tile.term.refit();
    tile.term.repaint();
  }

  function mark() {
    for (const tile of tiles.values()) tile.node.classList.toggle('focused', tile.id === focused);
  }

  // The tile a drop would swap with. Told by dragover, which goes on while the pointer stays: a terminal that prints takes
  // away the text under the pointer, and leaving that is told to no one.
  function aim(target) {
    for (const { id, node } of tiles.values()) node.classList.toggle('drop-here', node === target && id !== dragged);
  }
  for (const event of ['dragenter', 'dragover']) addEventListener(event, (ev) => { if (dragged) aim(ev.target.closest?.('.tile') ?? null); });

  // A tile's parts are made once and only their text changes: replacing them under the pointer would swallow a click,
  // and moving the tile would take the focus from its terminal. Tabs are kept the same way.
  function tileFor(id) {
    if (tiles.has(id)) return tiles.get(id);
    const dot = el('span', { class: 'dot' });
    const name = el('span', { class: 'name' });
    const info = el('span', { class: 'muted state' });
    const sizer = el('button', { type: 'button', class: 'btn ghost sm icon', 'aria-label': 'Large', onclick: () => resize(id) }, icon('maximize', 13));
    const opener = el('button', { type: 'button', class: 'btn ghost sm', onclick: () => onOpen(id) }, 'Open');
    const head = el('div', {
      class: 'tile-head', draggable: true,
      ondragstart: (ev) => { dragged = id; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData(TILE_TYPE, id); node.classList.add('dragged'); },
      ondragend: () => { dragged = null; node.classList.remove('dragged'); aim(null); },
    }, dot, name, info, sizer, opener,
      el('button', { type: 'button', class: 'btn ghost sm', title: 'Take it off the desktop', 'aria-label': 'Remove from desktop', onclick: () => remove(id) }, '×'));
    const body = el('div', { class: 'tile-term' });
    const node = el('div', {
      class: 'tile', onfocusin: () => { if (focused === id) return; focused = id; mark(); onFocus(id); },
      ondragover: (ev) => { if (dragged && dragged !== id) ev.preventDefault(); },
      ondrop: (ev) => {
        if (!dragged || dragged === id) return;
        ev.preventDefault();
        swap(dragged, id);
      },
    }, head, el('div', { class: 'tile-host' }, body));
    const tile = { id, node, dot, name, info, sizer, opener, body, term: null };
    tiles.set(id, tile);
    return tile;
  }

  // A tile that changes its place in the page loses how far its terminal was scrolled, so it is put back.
  function place(nodes) {
    const tops = [...grid.querySelectorAll('.xterm-viewport')].map((v) => [v, v.scrollTop]);
    grid.replaceChildren(...nodes);
    for (const [viewport, top] of tops) viewport.scrollTop = top;
  }

  // xterm measures its characters when it opens, so a tile gets its terminal once it is in the page.
  function open(tile) {
    tile.term = createTerminal(tile.body, {
      onInput: (sid, data) => send({ type: 'input', id: sid, data }),
      onResize: (sid, cols, rows) => send({ type: 'resize', id: sid, cols, rows }),
      onError,
    });
    if (font) tile.term.setOptions(font);
  }

  function drop(id) {
    const tile = tiles.get(id);
    if (!tile) return;
    if (shown) send({ type: 'detach', id });
    tile.term?.dispose();
    tile.node.remove();
    tiles.delete(id);
    if (focused === id) focused = null;
    if (dragged === id) dragged = null;
  }

  function remove(id) {
    const desk = current();
    desk.ids = desk.ids.filter((x) => x !== id);
    if (desk.large === id) delete desk.large;
    save();
    drop(id);
    draw();
  }

  // The session moved keeps the keyboard, or gets it from the drag.
  function swap(a, b) {
    Object.assign(current(), swapped(current(), a, b));
    save();
    draw();
    tiles.get(a)?.term?.focus();
  }

  // Makes a session the large one, or as large as the others again. It keeps the keyboard, or gets it from the click.
  function resize(id) {
    const desk = current();
    if (desk.large === id) delete desk.large;
    else desk.large = id;
    save();
    draw();
    tiles.get(id)?.term?.focus();
  }

  // The tiles as they are on screen, without those of sessions not listed.
  const onScreen = () => tileOrder(current().ids, current().large).filter((x) => tiles.has(x));
  const beside = (id, step) => {
    const at = onScreen();
    return at.includes(id) ? at[at.indexOf(id) + step] ?? null : null;
  };

  function switchTo(id) {
    if (id === state.current || !state.desks.some((d) => d.id === id)) return;
    state.current = id;
    focused = null;
    save();
    draw();
  }

  function create() {
    if (state.desks.length >= DESKS_MAX) return onError(`There can be ${DESKS_MAX} desktops at most.`);
    const id = `d${Date.now().toString(36)}${state.desks.length}`;
    state.desks.push({ id, name: nextDeskName(state.desks), ids: [] });
    state.current = id;
    focused = null;
    save();
    draw();
  }

  // The last desktop stays. Closing one only forgets the layout; its sessions go on.
  function close(id) {
    if (state.desks.length < 2) return;
    state.desks = state.desks.filter((d) => d.id !== id);
    if (state.current === id) {
      state.current = state.desks[0].id;
      focused = null;
    }
    save();
    draw();
  }

  function askClose(id) {
    const desk = state.desks.find((d) => d.id === id);
    if (!desk || state.desks.length < 2) return;
    const known = new Set(last.sessions.map((s) => s.id));
    const question = closeQuestion(desk.name, desk.ids.filter((x) => known.has(x)).length);
    if (question) onConfirm(question, () => close(id));
    else close(id);
  }

  function startRename(id) {
    editing = id;
    const tab = tabs.get(id);
    const finish = (keep) => {
      if (editing !== id) return;
      editing = null;
      const name = cleanName(input.value);
      const desk = state.desks.find((d) => d.id === id);
      if (keep && name && desk) {
        desk.name = name;
        save();
      }
      input.replaceWith(tab.name);
      draw();
      tab.name.focus();
    };
    const input = el('input', {
      class: 'name-input', value: state.desks.find((d) => d.id === id)?.name ?? '', maxLength: NAME_MAX, 'aria-label': 'Desktop name',
      onblur: () => finish(false),
      onkeydown: (ev) => {
        if (ev.key === 'Enter') finish(true);
        if (ev.key === 'Escape') finish(false);
      },
    });
    tab.name.replaceWith(input);
    input.focus();
    input.select();
  }

  function tabFor(desk) {
    if (tabs.has(desk.id)) return tabs.get(desk.id);
    const label = el('span', { class: 'label' });
    const news = el('span', { class: 'dot waiting', title: 'A session here waits for you' });
    const name = el('button', {
      type: 'button', class: 'tab-name',
      onclick: () => switchTo(desk.id),
      ondblclick: () => startRename(desk.id),
      onkeydown: (ev) => { if (ev.key === 'F2') { ev.preventDefault(); startRename(desk.id); } },
    }, label, news);
    const closer = el('button', { type: 'button', class: 'tab-close', title: 'Close this desktop', 'aria-label': 'Close this desktop', onclick: () => askClose(desk.id) }, '×');
    const tab = { node: el('div', { class: 'desk-tab' }, name, closer), name, label, news, closer };
    tabs.set(desk.id, tab);
    return tab;
  }

  function drawTabs(byId) {
    for (const id of [...tabs.keys()]) if (!state.desks.some((d) => d.id === id)) tabs.delete(id);
    const nodes = state.desks.map((desk, i) => {
      const tab = tabFor(desk);
      const here = desk.id === state.current;
      tab.node.classList.toggle('on', here);
      if (here) tab.name.setAttribute('aria-current', 'true');
      else tab.name.removeAttribute('aria-current');
      tab.name.title = `${i < 9 ? `${withKeys(`Ctrl+Alt+${i + 1}`)}; ` : ''}F2 to rename`;
      tab.label.textContent = desk.name;
      tab.news.hidden = here || !desk.ids.some((id) => byId.get(id)?.state === 'waiting' && !byId.get(id)?.parked);
      tab.closer.hidden = state.desks.length < 2;
      return tab.node;
    });
    if (editing) return;
    if (nodes.some((node, i) => tabBar.children[i] !== node) || tabBar.children.length !== nodes.length + 1) tabBar.replaceChildren(...nodes, addTab);
  }

  // Drawn only while shown: a hidden desktop has no size for its terminals to take.
  function draw() {
    if (!shown) return;
    const { sessions, actions } = last;
    const byId = new Map(sessions.map((s) => [s.id, s]));
    drawTabs(byId);
    const on = tileOrder(current().ids, current().large).filter((id) => byId.has(id) && !byId.get(id).external);
    for (const id of [...tiles.keys()]) if (!on.includes(id)) drop(id);
    const large = on.length > 1 && on[0] === current().large ? on[0] : null;
    const { columns, rows } = gridOf(on.length, Boolean(large));
    grid.hidden = on.length === 0;
    grid.style.gridTemplateColumns = `${large ? 'minmax(0, 2fr) ' : ''}repeat(${columns}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    const nodes = on.map((id) => {
      const s = byId.get(id);
      const tile = tileFor(id);
      tile.node.classList.toggle('waiting', s.state === 'waiting');
      tile.node.classList.toggle('large', id === large);
      tile.sizer.hidden = on.length < 2;
      tile.sizer.setAttribute('aria-pressed', String(id === large));
      tile.sizer.title = withKeys(`${id === large ? 'Make it as large as the others' : 'Make it large, with the others beside it'} (Alt+Z)`);
      tile.opener.title = withKeys('Open this session on its own (Alt+Shift+Z)');
      tile.dot.className = `dot ${shownState(s)}`;
      tile.name.textContent = cardTitle(s, actions);
      tile.name.title = s.actualCwd ?? s.cwd;
      tile.info.textContent = `${repoName(s)}, ${s.state === 'waiting' && s.asks ? `asks: ${s.asks}` : stateLabel(s)}`;
      return tile.node;
    });
    if (nodes.some((node, i) => grid.children[i] !== node) || grid.children.length !== nodes.length) place(nodes);
    empty.hidden = on.length > 0;
    empty.textContent = withKeys('Nothing on this desktop yet. Open a session and choose Add to desktop, or find it in the palette (Alt+K).');
    mark();
    for (const tile of tiles.values()) {
      if (tile.term) continue;
      open(tile);
      attach(tile);
    }
    if (!tiles.has(arriving)) return;
    const { term } = tiles.get(arriving);
    arriving = null;
    term.focus();
  }

  return {
    get focused() { return focused; },
    get name() { return current().name; },
    has: (id) => current().ids.includes(id),
    // The desktop a session is on, the current one first; null when it is on none.
    deskOf: (id) => (current().ids.includes(id) ? state.current : state.desks.find((d) => d.ids.includes(id))?.id ?? null),
    list: () => state.desks.map((d, index) => ({ id: d.id, name: d.name, ids: d.ids, index, current: d.id === state.current })),

    // To the current desktop, or the one named; false when it is full.
    add(id, deskId = state.current) {
      const desk = state.desks.find((d) => d.id === deskId);
      if (!desk) return false;
      if (desk.ids.includes(id)) return true;
      if (desk.ids.length >= limit()) return false;
      desk.ids = [...desk.ids, id];
      save();
      draw();
      return true;
    },
    // A session just started or resumed, on a desktop with the keyboard in it; false when it is full. One resumed
    // in a tile still open runs in a new terminal, so the tile attaches again.
    bring(id, deskId) {
      const tile = tiles.get(id);
      if (!this.add(id, deskId)) return false;
      if (!last.sessions.some((s) => s.id === id)) {
        unlisted.add(id);
        // One that ended and was removed before this page heard of it is never listed, and leaves its place.
        setTimeout(() => { if (unlisted.delete(id)) this.keepOnly(last.sessions); }, LISTED_WITHIN_MS);
      }
      switchTo(deskId);
      if (shown && tile && tiles.get(id) === tile) attach(tile);
      arriving = id;
      draw();
      return true;
    },
    remove,
    switchTo,
    // Whether the tile in focus has another before it (-1) or after it (1), and the move that swaps the two.
    canMove: (step) => Boolean(shown && focused && beside(focused, step)),
    move(step) {
      const other = beside(focused, step);
      if (other) swap(focused, other);
    },
    // How many tiles there are to go through, and the move of the keyboard to the next one, or to the one before (-1).
    get count() { return shown ? tiles.size : 0; },
    next(step = 1) { tiles.get(nextTile(onScreen(), focused, step))?.term?.focus(); },
    // Whether the tile in focus is the large one; null with no tile in focus, or none beside it.
    get isLarge() { return shown && focused && tiles.size > 1 ? current().large === focused : null; },
    resize: () => resize(focused),
    create,
    close: askClose,
    rename: () => { if (shown) startRename(state.current); },
    // Sessions that were dismissed leave every desktop, and a desktop they leave empty closes.
    keepOnly(sessions) {
      for (const { id } of sessions) unlisted.delete(id);
      const known = new Set([...sessions.map((s) => s.id), ...unlisted]);
      if (!state.desks.some((d) => d.ids.some((id) => !known.has(id)))) return;
      state.desks = withoutEmptied(state.desks, known);
      if (!state.desks.some((d) => d.id === state.current)) {
        state.current = state.desks[0].id;
        focused = null;
      }
      save();
      draw();
    },

    // The tiles already open are attached here, the new ones when draw opens them.
    show() {
      shown = true;
      for (const tile of tiles.values()) attach(tile);
      draw();
    },
    hide() {
      shown = false;
      arriving = null;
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
    setOptions(next) {
      font = next;
      for (const tile of tiles.values()) tile.term?.setOptions(next);
    },
  };
}
