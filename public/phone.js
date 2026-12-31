// foreman on a phone, or in a narrow window of the computer: the sessions as chats, each with its terminal one tap away.
import { api } from './api.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { savedKey } from './key.js';
import { createChat } from './phone-chat.js';
import { chatRows, timeOf } from './phone-model.js';
import { createPhoneTerminal } from './phone-terminal.js';
import { applyTheme, pickTheme } from './themes.js';

const $ = (id) => document.getElementById(id);
const PROBLEM_MS = 6000;
const LOST_AFTER_MS = 1500;
// How the server closes a page whose key it does not take.
const LOCKED = 4401;

let sessions = [];
let lines = {};
let socket = null;
let shown = null;
const drafts = new Map();

let fading = null;
function problem(text) {
  $('problem').textContent = text;
  $('problem').hidden = false;
  clearTimeout(fading);
  fading = setTimeout(() => { $('problem').hidden = true; }, PROBLEM_MS);
}

const send = (msg) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(msg));

// The address says what is on screen, so the phone's own Back goes back.
const place = () => {
  const [, id, terminal] = /^#session=([\w-]+)(\/terminal)?$/.exec(location.hash) ?? [];
  return { id: id ?? null, view: !id ? 'list' : terminal ? 'terminal' : 'chat' };
};
const go = (hash) => { location.hash = hash; };

function createList() {
  const cards = el('nav', { class: 'ph-chats', 'aria-label': 'Sessions' });
  const node = el('section', { class: 'ph-view' }, el('header', { class: 'ph-top' }, el('h1', { class: 'brand' }, icon('brand', 24), 'foreman')), cards);
  return {
    node,
    update() {
      const rows = chatRows(sessions, lines);
      cards.replaceChildren(...rows.map((row) => el('a', { class: `ph-chat ${row.rank}`, href: `#session=${row.id}` },
        el('span', { class: `dot ${row.state}`, 'aria-hidden': 'true' }),
        el('span', { class: 'ph-name' }, row.title),
        el('time', { class: 'muted' }, timeOf(row.at)),
        el('span', { class: 'ph-line muted' }, el('span', { class: 'sr-only' }, `${row.state}. `), row.line))));
      if (!rows.length) cards.append(el('p', { class: 'muted ph-empty' }, 'No session is running. Start one on the computer.'));
    },
    dispose() {},
  };
}

function show() {
  const { id, view } = place();
  if (shown?.id === id && shown.view === view) return update();
  shown?.part.dispose();
  const session = sessions.find((s) => s.id === id);
  const part = view === 'list' ? createList()
    : view === 'terminal' ? createPhoneTerminal({ id, title: session?.title ?? 'Session', send, onBack: () => go(`#session=${id}`) })
      : createChat({ id, onBack: () => go(''), onTerminal: () => go(`#session=${id}/terminal`), onProblem: problem, draft: drafts.get(id), onDraft: (text) => drafts.set(id, text) });
  shown = { id, view, part };
  $('screen').replaceChildren(part.node);
  part.open?.();
  return update();
}

function update() {
  if (!shown) return;
  shown.part.update?.(sessions.find((s) => s.id === shown.id));
}

// The last lines are asked for once however many events come in a burst.
let asked = null;
function readLines() {
  asked ??= setTimeout(async () => {
    asked = null;
    if (document.visibilityState !== 'visible') return;
    lines = await api('GET', '/api/last-lines').catch(() => lines);
    if (shown?.view === 'list') update();
  }, 200);
}

let lost = null;
function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket.onopen = () => {
    clearTimeout(lost);
    lost = null;
    $('lost').hidden = true;
    send({ type: 'key', key: savedKey() });
    shown?.part.attach?.();
  };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'sessions') {
      sessions = msg.sessions;
      readLines();
      if (shown) update();
      else show();
      shown.part.refresh?.();
    } else if (msg.id && msg.id === shown?.id && shown.view === 'terminal') shown.part.receive(msg);
  };
  socket.onclose = ({ code }) => {
    if (code === LOCKED) return location.reload();
    lost ??= setTimeout(() => { $('lost').hidden = false; }, LOST_AFTER_MS);
    return setTimeout(connect, 1000);
  };
}

async function start() {
  const res = await fetch('/api/phone', { headers: { 'x-foreman-key': savedKey() } });
  if (res.status === 401) {
    $('screen').replaceChildren(el('section', { class: 'ph-locked' }, el('h1', {}, 'Connect this browser first'), el('p', {}, el('a', { href: '/' }, 'Open foreman'), ' and press Connect, then come back.')));
    return;
  }
  const { theme, themes } = await res.json();
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const paint = () => applyTheme(pickTheme(theme, themes, dark.matches));
  dark.addEventListener('change', paint);
  paint();
  addEventListener('hashchange', show);
  document.addEventListener('visibilitychange', () => { readLines(); shown?.part.refresh?.(); });
  connect();
}
start().catch(() => { $('lost').hidden = false; setTimeout(() => location.reload(), 3000); });
