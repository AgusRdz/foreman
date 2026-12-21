import { api } from '/api.js';
import { renderInbox } from '/inbox.js';
import { ageLabel, clipboardActionOf } from '/keys.js';
import { keyOnlyActions, needsKey, tokenDetail, tokenLabel } from '/model.js';
import { createSettings } from '/settings.js';
import { applyTheme, readTermTheme } from '/themes.js';
import { createToaster } from '/toast.js';
import { startTokenMeter } from '/tokens.js';
import { startUsageMeter } from '/usage.js';

const $ = (id) => document.getElementById(id);
const LIVE = new Set(['starting', 'working', 'idle', 'waiting']);

let sessions = [];
let tokens = {};
let selectedId = null;
let socket = null;
let config = { actions: [], roots: [] };
let inboxSnapshot = { items: [], errors: {}, enabled: [], refreshedAt: null, refreshing: false };
let autoReviewStatus = null;
const toaster = createToaster($('toasts'));

function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message ?? '';
}

const guard = (fn) => async (...args) => {
  try {
    showError(null);
    await fn(...args);
  } catch (err) {
    showError(err.message);
  }
};

// ---- tabs --------------------------------------------------------------------------------------------------------

const TABS = ['sessions', 'inbox', 'settings'];

function showTab(name) {
  for (const tab of TABS) {
    $(`${tab}-view`).hidden = tab !== name;
    $(`tab-${tab}`).setAttribute('aria-selected', String(tab === name));
  }
  if (name === 'sessions') meter.refresh();
  if (name === 'sessions' && selectedId) fit.fit();
}

for (const tab of TABS) $(`tab-${tab}`).onclick = () => showTab(tab);

// ---- terminal ----------------------------------------------------------------------------------------------------

const term = new Terminal({
  cursorBlink: true, fontSize: 14, scrollback: 5000, allowProposedApi: true,
  theme: readTermTheme(),
});
const paintTerminal = () => { term.options.theme = readTermTheme(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintTerminal);
function setTheme(id) {
  applyTheme(id);
  paintTerminal();
}
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.loadAddon(new Unicode11Addon.Unicode11Addon());
term.unicode.activeVersion = '11';
term.open($('terminal'));

const send = (msg) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(msg));

term.onData((data) => selectedId && send({ type: 'input', id: selectedId, data }));
term.onResize(({ cols, rows }) => selectedId && send({ type: 'resize', id: selectedId, cols, rows }));
// A hidden tab collapses the pane to nothing, and fitting then would shrink the running pty to a sliver.
new ResizeObserver(() => { if (!$('terminal').hidden && $('terminal').offsetWidth > 0) fit.fit(); }).observe($('terminal'));

// Ctrl+C copies a selection; Ctrl+V is left to the browser so the paste event can see an image.
term.attachCustomKeyEventHandler((ev) => {
  const action = clipboardActionOf(ev, term.hasSelection());
  if (action === 'copy') navigator.clipboard.writeText(term.getSelection());
  return action === null;
});

$('terminal').addEventListener('paste', guard(async (ev) => {
  const image = [...(ev.clipboardData?.items ?? [])].find((item) => item.type.startsWith('image/'));
  if (!image) return;
  ev.preventDefault();
  ev.stopPropagation();
  const res = await fetch('/api/paste-image', { method: 'POST', headers: { 'content-type': image.type }, body: image.getAsFile() });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  term.paste(data.path);
}), true);

// The pane has no size while hidden, so it is shown before measuring.
function terminalSize() {
  $('empty').hidden = true;
  $('terminal').hidden = false;
  fit.fit();
  return { cols: term.cols, rows: term.rows };
}

function select(id) {
  selectedId = id;
  $('empty').hidden = true;
  $('terminal').hidden = false;
  fit.fit();
  term.reset();
  send({ type: 'attach', id });
  send({ type: 'resize', id, cols: term.cols, rows: term.rows });
  term.focus();
  render();
}

// ---- session list ------------------------------------------------------------------------------------------------

function sessionRow(s) {
  const row = document.createElement('div');
  row.className = `session${s.id === selectedId ? ' selected' : ''}`;
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.onclick = () => select(s.id);
  row.onkeydown = (ev) => { if (ev.key === 'Enter' && ev.target === row) select(s.id); };

  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = s.title;
  title.title = s.cwd;

  const pill = document.createElement('span');
  pill.className = `pill ${s.state}`;
  pill.textContent = s.state;
  const age = document.createElement('span');
  age.textContent = ageLabel(s.createdAt);
  const spacer = document.createElement('span');
  spacer.className = 'spacer';
  const button = document.createElement('button');
  button.type = 'button';
  const live = LIVE.has(s.state);
  button.textContent = live ? 'Kill' : 'Resume';
  button.onclick = guard(async (ev) => {
    ev.stopPropagation();
    await api('POST', `/api/sessions/${s.id}/${live ? 'kill' : 'resume'}`, live ? {} : terminalSize());
    if (!live) select(s.id);
  });

  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.append(pill, age);
  if (s.worktree) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = s.worktree;
    tag.title = 'runs in its own git worktree';
    meta.append(tag);
  }
  if (live && tokens[s.id]) {
    const used = document.createElement('span');
    used.className = 'tokens';
    used.textContent = tokenLabel(tokens[s.id]);
    used.title = tokenDetail(tokens[s.id]);
    meta.append(used);
  }
  meta.append(spacer, button);
  row.append(title, meta);
  return row;
}

function renderHeader() {
  const s = sessions.find((x) => x.id === selectedId);
  $('term-header').hidden = !s;
  if (!s) return;
  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = s.title;
  title.title = s.cwd;
  const pill = document.createElement('span');
  pill.className = `pill ${s.state}`;
  pill.textContent = s.state;
  const used = document.createElement('span');
  used.className = 'tokens muted';
  if (LIVE.has(s.state) && tokens[s.id]) {
    used.textContent = tokenLabel(tokens[s.id]);
    used.title = tokenDetail(tokens[s.id]);
  }
  $('term-header').replaceChildren(title, pill, used);
}

function render() {
  const byNewest = (a, b) => b.createdAt.localeCompare(a.createdAt);
  const nav = $('sessions');
  nav.replaceChildren();
  for (const [label, filter] of [['Live', (s) => LIVE.has(s.state)], ['Ended', (s) => !LIVE.has(s.state)]]) {
    const group = sessions.filter(filter).sort(byNewest);
    if (!group.length) continue;
    const heading = document.createElement('div');
    heading.className = 'group';
    heading.textContent = `${label} (${group.length})`;
    nav.append(heading, ...group.map(sessionRow));
  }
  renderHeader();
}

setInterval(render, 30_000);

// ---- inbox and settings ------------------------------------------------------------------------------------------

async function startAction(body) {
  showTab('sessions');
  const created = await api('POST', '/api/launch', { ...body, ...terminalSize() });
  select(created.id);
}

function drawInbox() {
  renderInbox($('inbox-view'), inboxSnapshot, {
    actions: config.actions,
    autoReview: autoReviewStatus,
    onRefresh: guard(() => api('POST', '/api/inbox/refresh')),
    onLaunch: guard((action, { key, url, repo, title, clone }) => startAction({ action: action.id, item: { key, url, repo, title }, repo: clone })),
  });
}

const settings = createSettings($('settings-view'), {
  onSaved: (saved) => { config = saved; setTheme(saved.theme); drawInbox(); },
  onTheme: setTheme,
});

// ---- new session -------------------------------------------------------------------------------------------------

const newActions = () => keyOnlyActions(config.actions).filter(needsKey);

function syncNewForm() {
  const action = $('new-action').value;
  $('new-key-label').hidden = !action;
  $('new-key').required = Boolean(action);
  $('new-prompt-label').hidden = Boolean(action);
}

$('new-action').onchange = syncNewForm;

$('new-session').onclick = guard(async () => {
  $('new-error').hidden = true;
  $('new-action').replaceChildren(new Option('None: write a prompt', ''), ...newActions().map((a) => new Option(a.label, a.id)));
  syncNewForm();
  $('repo-list').replaceChildren(...(await api('GET', '/api/repos?refresh=1')).map((r) => new Option(r.name, r.path)));
  $('new-dialog').showModal();
  $('new-cwd').focus();
});
$('new-cancel').onclick = () => $('new-dialog').close();
$('new-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const action = $('new-action').value;
    const created = action
      ? await api('POST', '/api/launch', { action, key: $('new-key').value.trim(), repo: $('new-cwd').value, ...terminalSize() })
      : await api('POST', '/api/sessions', { cwd: $('new-cwd').value, prompt: $('new-prompt').value, ...terminalSize() });
    $('new-prompt').value = '';
    $('new-key').value = '';
    $('new-dialog').close();
    select(created.id);
  } catch (err) {
    $('new-error').textContent = err.message;
    $('new-error').hidden = false;
  }
});

// ---- live updates ------------------------------------------------------------------------------------------------

function connect() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.onopen = () => { if (selectedId) select(selectedId); };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'sessions') {
      sessions = msg.sessions;
      render();
    } else if (msg.type === 'inbox') {
      inboxSnapshot = msg;
      drawInbox();
    } else if (msg.type === 'auto-review') {
      autoReviewStatus = msg;
      drawInbox();
    } else if (msg.type === 'schedules') {
      settings.refreshSchedules().catch((err) => showError(err.message));
    } else if (msg.type === 'toast') {
      toaster.show(msg);
    } else if (msg.id !== selectedId) {
      return;
    } else if (msg.type === 'scrollback' || msg.type === 'data') {
      term.write(msg.data);
    } else if (msg.type === 'exit') {
      term.write(`\r\n\x1b[2m[session ended${msg.code == null ? '' : `, exit code ${msg.code}`}]\x1b[0m\r\n`);
    } else if (msg.type === 'problem') {
      term.write(`\r\n\x1b[2m[${msg.message}]\x1b[0m\r\n`);
    }
  };
  socket.onclose = () => setTimeout(connect, 1000);
}

connect();
startUsageMeter($('usage'));
const meter = startTokenMeter({
  onTokens: (next) => {
    if (JSON.stringify(next) === JSON.stringify(tokens)) return;
    tokens = next;
    render();
  },
  isVisible: () => document.visibilityState === 'visible' && !$('sessions-view').hidden,
});
meter.refresh();
settings.load().then((loaded) => { config = loaded; setTheme(loaded.theme); drawInbox(); }).catch((err) => showError(err.message));
