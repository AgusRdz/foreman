// foreman on a phone, or in a narrow window of the computer: the sessions as chats, each with its terminal one tap away.
import { api } from './api.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { saveKey, savedKey } from './key.js';
import { createAsk } from './phone-asks.js';
import { createChat } from './phone-chat.js';
import { chatRows, newsOf, timeOf } from './phone-model.js';
import { createPhoneTerminal } from './phone-terminal.js';
import { applyTheme, pickTheme } from './themes.js';

const $ = (id) => document.getElementById(id);
const PROBLEM_MS = 6000;
const LOST_AFTER_MS = 1500;
const ASLEEP_MS = 5000;
// How the server closes a page whose key it does not take.
const LOCKED = 4401;

let sessions = [];
let lines = {};
let asks = [];
let socket = null;
let shown = null;
const drafts = new Map();

const fading = {};
function banner(id, text) {
  $(id).textContent = text;
  $(id).hidden = false;
  clearTimeout(fading[id]);
  fading[id] = setTimeout(() => { $(id).hidden = true; }, PROBLEM_MS);
}
const problem = (text) => banner('problem', text);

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
      const rows = chatRows(sessions, lines, asks);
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
  $('news').hidden = true;
  if (shown?.id === id && shown.view === view) return update();
  shown?.part.dispose();
  const session = sessions.find((s) => s.id === id);
  const part = view === 'list' ? createList()
    : view === 'terminal' ? createPhoneTerminal({ id, title: session?.title ?? 'Session', send, onBack: () => go(`#session=${id}`) })
      : createChat({ id, onBack: () => go(''), onTerminal: () => go(`#session=${id}/terminal`), onProblem: problem, onShown: readShown, asks: (ask) => createAsk(ask, { onProblem: problem, onTerminal: () => go(`#session=${id}/terminal`) }), draft: drafts.get(id), onDraft: (text) => drafts.set(id, text) });
  shown = { id, view, part };
  $('screen').replaceChildren(part.node);
  part.open?.();
  return update();
}

function update() {
  if (!shown) return;
  shown.part.update?.(sessions.find((s) => s.id === shown.id), asks.find((a) => a.session === shown.id));
}

// The answer on screen is read, here and on the computer.
function readShown() {
  const session = shown?.id && sessions.find((s) => s.id === shown.id);
  if (!session?.unread || document.visibilityState !== 'visible') return;
  session.unread = false;
  api('POST', `/api/sessions/${session.id}/read`).catch(() => {});
}

// A session with a permission open waits, some seconds before Claude Code says so.
const withAsks = () => sessions.map((s) => (asks.some((a) => a.session === s.id) ? { ...s, state: 'waiting' } : s));

// Told only while the page is open: there is no push, and what I miss is in the list when I come back.
function tellNews(before) {
  const news = newsOf(before, withAsks(), shown?.id);
  if (!news.length) return;
  navigator.vibrate?.(200);
  if (shown?.view === 'list') return;
  $('news').href = news.length > 1 ? '#' : `#session=${news[0].id}`;
  banner('news', news.length > 1 ? `${news.length} sessions need you` : news[0].text);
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
let retry = null;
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
      const before = withAsks();
      sessions = msg.sessions;
      readLines();
      if (shown) update();
      else show();
      tellNews(before);
      // A chat says itself when what it reads is on screen.
      if (shown.view === 'terminal') readShown();
      shown.part.refresh?.();
    } else if (msg.type === 'permissions') {
      const before = withAsks();
      asks = msg.asks;
      update();
      tellNews(before);
    } else if (msg.id && msg.id === shown?.id && shown.view === 'terminal') shown.part.receive(msg);
  };
  socket.onclose = ({ code }) => {
    if (code === LOCKED) return location.reload();
    lost ??= setTimeout(() => { $('lost').hidden = false; }, LOST_AFTER_MS);
    retry = setTimeout(connect, 1000);
    return undefined;
  };
}

// A phone keeps a page asleep in the background, and its connection may be dead without the page knowing.
let hiddenAt = null;
function woke() {
  if (document.visibilityState !== 'visible') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt !== null && Date.now() - hiddenAt > ASLEEP_MS) {
    socket.onclose = null;
    socket.close();
    clearTimeout(retry);
    connect();
  }
  readLines();
  shown?.part.refresh?.();
}

const isHere = ['127.0.0.1', 'localhost'].includes(location.hostname);
// Safari on an iPad says it is a Mac.
const isIpad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const deviceName = () => (isIpad ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Browser')
  + (matchMedia('(display-mode: standalone)').matches ? ', from its Home Screen' : '');

// The code comes in the link of the QR, and is typed in an app on the Home Screen, which shares nothing with the browser.
function askToPair() {
  const [, code = ''] = /^#pair=([A-Z0-9]+)$/.exec(location.hash) ?? [];
  const input = el('input', { value: code, 'aria-label': 'Code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true, maxLength: 20 });
  const button = el('button', { type: 'submit', class: 'btn primary' }, 'Pair');
  const wantsHome = (isIpad || /iPhone/.test(navigator.userAgent)) && !matchMedia('(display-mode: standalone)').matches;
  async function pair(ev) {
    ev.preventDefault();
    button.disabled = true;
    try {
      const res = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: input.value, name: deviceName() }) });
      const { key, error } = await res.json();
      if (!key) throw new Error(error);
      saveKey(key);
      history.replaceState(null, '', '/');
      location.reload();
    } catch (err) {
      problem(err.message);
      button.disabled = false;
    }
  }
  $('screen').replaceChildren(el('form', { class: 'ph-locked', onsubmit: pair },
    el('h1', {}, 'Pair this device with foreman'),
    el('p', {}, code ? 'Press Pair to use your sessions from here.' : 'On the computer, open Settings, Phone access, and press Pair. Type its code here.'),
    input, button,
    wantsHome && el('p', { class: 'muted' }, 'To have foreman on your Home Screen, add this page to it first, open it from there and type the code: Safari and that app are two devices.')));
}

async function start() {
  const res = await fetch('/api/phone', { headers: { 'x-foreman-key': savedKey() } });
  if (res.status === 401) {
    if (!isHere) return askToPair();
    return $('screen').replaceChildren(el('section', { class: 'ph-locked' }, el('h1', {}, 'Connect this browser first'), el('p', {}, el('a', { href: '/' }, 'Open foreman'), ' and press Connect, then come back.')));
  }
  const { theme, themes } = await res.json();
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const paint = () => applyTheme(pickTheme(theme, themes, dark.matches));
  dark.addEventListener('change', paint);
  paint();
  addEventListener('hashchange', show);
  document.addEventListener('visibilitychange', woke);
  return connect();
}
start().catch(() => { $('lost').hidden = false; setTimeout(() => location.reload(), 3000); });
