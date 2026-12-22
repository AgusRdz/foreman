import { api } from './api.js';
import { createDetail } from './detail.js';
import { createInbox } from './inbox.js';
import { icon } from './icons.js';
import { clipboardActionOf, shortcutOf } from './keys.js';
import { kindOf, needsKey, nextWaiting, stateCounts } from './model.js';
import { openNewSession } from './new-session.js';
import { listedSessions, renderSessions } from './sessions-list.js';
import { createSettings } from './settings.js';
import { applyTheme, readTermTheme } from './themes.js';
import { createToaster } from './toast.js';
import { startTokenMeter } from './tokens.js';
import { startUsageMeter } from './usage.js';

const $ = (id) => document.getElementById(id);
const COLLAPSED_KEY = 'foreman.sidebar-collapsed';
const STOP_WAIT_MS = 5000;

let sessions = [];
let tokens = {};
let selectedId = null;
let view = 'inbox';
let kind = 'all';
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

// ---- header ------------------------------------------------------------------------------------------------------

$('sidebar-toggle').append(icon('panel-left'));
$('brand-mark').append(icon('brand', 26));
$('open-inbox').append(icon('inbox'));
$('open-settings').append(icon('settings'));
$('new-session').append(icon('plus'));

function setCollapsed(collapsed) {
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '');
  if (view === 'session') fit.fit();
}
setCollapsed(Boolean(localStorage.getItem(COLLAPSED_KEY)));
$('sidebar-toggle').onclick = () => setCollapsed(!document.body.classList.contains('sidebar-collapsed'));

function renderPills() {
  const { waiting, working } = stateCounts(sessions);
  for (const [id, count, label] of [['pill-waiting', waiting, 'waiting'], ['pill-working', working, 'working']]) {
    $(id).hidden = count === 0;
    $(id).textContent = `${count} ${label}`;
  }
}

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
// A hidden view collapses the pane to nothing, and fitting then would shrink the running pty to a sliver.
new ResizeObserver(() => { if ($('terminal').offsetWidth > 0) fit.fit(); }).observe($('terminal'));

// Ctrl+C copies a selection; Ctrl+V is left to the browser so the paste event can see an image.
term.attachCustomKeyEventHandler((ev) => {
  const action = clipboardActionOf(ev, term.hasSelection());
  if (action === 'copy') navigator.clipboard.writeText(term.getSelection());
  if (action === 'newline') {
    // Stops the keypress that follows, which xterm would send as Enter.
    ev.preventDefault();
    term.input('\n');
  }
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

// The pane has no size while its view is hidden, so the view is laid out invisibly for the moment of measuring.
function terminalSize() {
  const pane = $('detail-view');
  const wasHidden = pane.hidden;
  if (wasHidden) {
    pane.style.visibility = 'hidden';
    pane.hidden = false;
  }
  fit.fit();
  if (wasHidden) {
    pane.hidden = true;
    pane.style.visibility = '';
  }
  return { cols: term.cols, rows: term.rows };
}

// ---- views -------------------------------------------------------------------------------------------------------

const detail = createDetail($('detail-card'), {
  onRename: guard((s, name) => api('POST', `/api/sessions/${s.id}/rename`, { name })),
  onKill: guard((s) => api('POST', `/api/sessions/${s.id}/kill`, {})),
  onDismiss: guard(async (s) => {
    await api('POST', `/api/sessions/${s.id}/dismiss`, {});
    if (selectedId === s.id) showInbox();
  }),
  onRestart: guard(async (s) => {
    if (sessions.find((x) => x.id === s.id)?.state !== 'ended') {
      await api('POST', `/api/sessions/${s.id}/kill`, {});
      await untilEnded(s.id);
    }
    await api('POST', `/api/sessions/${s.id}/resume`, terminalSize());
    select(s.id);
  }),
});

// A kill is answered before the process is gone, and a session can only be resumed once it has ended.
async function untilEnded(id) {
  for (let waited = 0; waited < STOP_WAIT_MS; waited += 150) {
    if ((await api('GET', '/api/sessions')).find((x) => x.id === id)?.state === 'ended') return;
    await new Promise((resolve) => { setTimeout(resolve, 150); });
  }
  throw new Error('The session did not stop in time.');
}

const inbox = createInbox($('inbox-view'), {
  onRefresh: guard(() => api('POST', '/api/inbox/refresh')),
  onShow: (id) => select(id),
  onLaunch: guard((action, { key, url, repo, title, clone }) => launch({ action: action.id, item: { key, url, repo, title }, repo: clone })),
});

const settings = createSettings($('settings-view'), {
  folderDialog: $('folder-dialog'),
  onSaved: (saved) => { config = saved; setTheme(saved.theme); renderAll(); },
  onTheme: setTheme,
});

function showView(name) {
  view = name;
  $('inbox-view').hidden = name !== 'inbox';
  $('detail-view').hidden = name !== 'session';
  $('settings-view').hidden = name !== 'settings';
  if (name === 'session') fit.fit();
  renderAll();
}

function select(id) {
  selectedId = id;
  showView('session');
  term.reset();
  send({ type: 'attach', id });
  send({ type: 'resize', id, cols: term.cols, rows: term.rows });
  term.focus();
}

function showInbox() {
  selectedId = null;
  showView('inbox');
}

const toggleSettings = () => showView(view === 'settings' ? (selectedId ? 'session' : 'inbox') : 'settings');

$('open-inbox').onclick = showInbox;
$('open-settings').onclick = toggleSettings;

function renderAll() {
  renderPills();
  renderSessions({ kindsRoot: $('kinds'), cardsRoot: $('cards') }, {
    sessions, actions: config.actions, tokens, selectedId: view === 'session' ? selectedId : null, kind, onKind: (id) => { kind = id; renderAll(); }, onSelect: select,
  });
  const session = sessions.find((s) => s.id === selectedId);
  if (view === 'session' && session) detail.render(session, config.actions, tokens);
  inbox.update({ snapshot: inboxSnapshot, autoReview: autoReviewStatus, actions: config.actions, sessions });
}

setInterval(renderAll, 30_000);

// ---- launching ---------------------------------------------------------------------------------------------------

async function launch(body) {
  const created = await api('POST', '/api/launch', { ...body, ...terminalSize() });
  select(created.id);
}

const openNew = guard(async () => {
  const repos = await api('GET', '/api/repos?refresh=1');
  openNewSession($('new-dialog'), {
    repos, roots: config.roots, actions: config.actions,
    async onLaunch({ path, action, key, name, folder }) {
      const created = action && !folder
        ? await api('POST', '/api/launch', { action: action.id, repo: path, ...(needsKey(action) && { key }), ...(name && { name }), ...terminalSize() })
        : await api('POST', '/api/sessions', { cwd: path, ...(name && { name }), ...terminalSize() });
      select(created.id);
    },
  });
});
$('new-session').onclick = openNew;

// ---- keyboard ----------------------------------------------------------------------------------------------------

const typing = (node) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName);

// Captured before the terminal sees the key, so Alt+digit never reaches claude as an escape sequence.
document.addEventListener('keydown', (ev) => {
  if ($('new-dialog').open || $('folder-dialog').open) return;
  const shortcut = shortcutOf(ev);
  if (shortcut) {
    ev.preventDefault();
    ev.stopPropagation();
    if (shortcut.action === 'sidebar') $('sidebar-toggle').click();
    else if (shortcut.action === 'inbox') showInbox();
    else if (shortcut.action === 'settings') toggleSettings();
    else if (shortcut.action === 'new') openNew();
    else if (shortcut.action === 'next-waiting') {
      const target = nextWaiting(sessions, selectedId);
      if (!target) return;
      if (kind !== 'all' && kindOf(target) !== kind) kind = 'all';
      select(target.id);
    }
    else {
      const target = listedSessions(sessions, kind).all[shortcut.index];
      if (target) select(target.id);
    }
  } else if (ev.key === '/' && view === 'inbox' && !typing(ev.target)) {
    ev.preventDefault();
    inbox.focusFilter();
  }
}, true);

// ---- live updates ------------------------------------------------------------------------------------------------

function connect() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.onopen = () => { if (selectedId) select(selectedId); };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'sessions') {
      sessions = msg.sessions;
      if (kind !== 'all' && !sessions.some((s) => kindOf(s) === kind)) kind = 'all';
      renderAll();
    } else if (msg.type === 'inbox') {
      inboxSnapshot = msg;
      renderAll();
    } else if (msg.type === 'auto-review') {
      autoReviewStatus = msg;
      renderAll();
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
startTokenMeter({
  onTokens: (next) => {
    if (JSON.stringify(next) === JSON.stringify(tokens)) return;
    tokens = next;
    renderAll();
  },
  isVisible: () => document.visibilityState === 'visible',
}).refresh();
settings.load().then((loaded) => { config = loaded; setTheme(loaded.theme); renderAll(); }).catch((err) => showError(err.message));
renderAll();
