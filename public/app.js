import { api } from './api.js';
import { createChanges } from './changes.js';
import { createDetail } from './detail.js';
import { el } from './dom.js';
import { createInbox } from './inbox.js';
import { icon } from './icons.js';
import { clipboardActionOf, shortcutOf } from './keys.js';
import { cardTitle, hasNews, itemKey, keyOnlyActions, kindOf, needsKey, nextWaiting, sinceLooked, soundEvent, stateCounts } from './model.js';
import { busyButtons, openNewSession } from './new-session.js';
import { openPalette } from './palette.js';
import { createSeen } from './seen.js';
import { listedSessions, renderSessions } from './sessions-list.js';
import { createSettings } from './settings.js';
import { playSound } from './sounds.js';
import { applyTheme, pickTheme, readTermTheme } from './themes.js';
import { createToaster } from './toast.js';
import { startTour } from './tour.js';
import { startTokenMeter } from './tokens.js';
import { startUsageMeter } from './usage.js';

const $ = (id) => document.getElementById(id);
const COLLAPSED_KEY = 'foreman.sidebar-collapsed';
const REPAINT_MS = 150;
const STOP_WAIT_MS = 5000;

let sessions = [];
let tokens = {};
let selectedId = null;
let view = 'inbox';
let kind = 'all';
// The sessions whose Changes tab was left open.
const onChanges = new Set();
let socket = null;
let config = { actions: [], roots: [], schedules: [] };
let inboxSnapshot = { items: [], errors: {}, enabled: [], refreshedAt: null, refreshing: false };
let autoReviewStatus = null;
const seen = createSeen();
const toaster = createToaster($('toasts'));

function showError(message, buttons = []) {
  $('error').hidden = !message;
  $('error').replaceChildren(message ?? '', ...buttons);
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
  if (view === 'session') refit();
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
  // Links a program marks as such; the ones it only prints are found by the add-on.
  linkHandler: { activate: (_ev, uri) => openLink(uri) },
});
const DEFAULT_FONT = term.options.fontFamily;
function openLink(uri) {
  if (/^https?:\/\//i.test(uri)) window.open(uri, '_blank', 'noopener,noreferrer');
}
const paintTerminal = () => { term.options.theme = readTermTheme(); };
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
let theme = { mode: 'system', light: 'light', dark: 'dark' };
let ownThemes = [];
function setTheme(next) {
  theme = next;
  applyTheme(pickTheme(theme, ownThemes, prefersDark.matches));
  paintTerminal();
}
prefersDark.addEventListener('change', () => setTheme(theme));
// The colors of a changed file only arrive with a new copy of the stylesheet.
$('own-themes').onload = () => setTheme(theme);
function setOwnThemes(themes) {
  ownThemes = themes;
  $('own-themes').href = `/themes.css?${Date.now()}`;
  setTheme(theme);
}
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.loadAddon(new Unicode11Addon.Unicode11Addon());
term.loadAddon(new WebLinksAddon.WebLinksAddon((_ev, uri) => openLink(uri)));
term.unicode.activeVersion = '11';

// Claude's fullscreen mode copies by printing the text in an OSC 52. The replay of old output must not copy again, and
// a program asking to read the clipboard ("?") gets no answer.
let replaying = false;
term.parser.registerOscHandler(52, (data) => {
  const text = data.slice(data.indexOf(';') + 1);
  if (replaying || !document.hasFocus() || !/^[A-Za-z0-9+/]+=*$/.test(text) || text.length % 4 === 1) return true;
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  navigator.clipboard.writeText(new TextDecoder().decode(bytes)).catch((err) => showError(`Could not copy: ${err.message}`));
  return true;
});

function applyTerminal({ fontFamily, fontSize, lineHeight }) {
  Object.assign(term.options, { fontFamily: fontFamily || DEFAULT_FONT, fontSize, lineHeight });
  refit();
}
term.open($('terminal'));

const send = (msg) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(msg));

term.onData((data) => selectedId && send({ type: 'input', id: selectedId, data }));
term.onResize(({ cols, rows }) => selectedId && send({ type: 'resize', id: selectedId, cols, rows }));
// A hidden view collapses the pane to nothing, and fitting then would shrink the running pty to a sliver.
function refit() {
  if ($('terminal').offsetWidth > 0) fit.fit();
}
// Claude only prints what changes, and the kept output of a long session no longer has the parts that never do. It draws
// them again when its size changes, and misses a change that is undone at once.
function repaint(id) {
  send({ type: 'resize', id, cols: term.cols, rows: Math.max(1, term.rows - 1) });
  setTimeout(() => { if (selectedId === id) send({ type: 'resize', id, cols: term.cols, rows: term.rows }); }, REPAINT_MS);
}
new ResizeObserver(refit).observe($('terminal'));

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
  const was = [pane, $('term-host'), $('changes-view')].map((node) => [node, node.hidden]);
  pane.style.visibility = 'hidden';
  pane.hidden = false;
  $('term-host').hidden = false;
  $('changes-view').hidden = true;
  fit.fit();
  for (const [node, hidden] of was) node.hidden = hidden;
  pane.style.visibility = '';
  return { cols: term.cols, rows: term.rows };
}

// ---- views -------------------------------------------------------------------------------------------------------

const rename = guard((s, name) => api('POST', `/api/sessions/${s.id}/rename`, { name }));
const detail = createDetail($('detail-card'), {
  onRename: rename,
  onKill: guard((s) => api('POST', `/api/sessions/${s.id}/kill`, {})),
  onDismiss: guard(async (s) => {
    await api('POST', `/api/sessions/${s.id}/dismiss`, {});
    if (selectedId === s.id) showInbox();
  }),
  onPark: guard((s, reason) => api('POST', `/api/sessions/${s.id}/park`, { reason })),
  onUnpark: guard((s) => api('POST', `/api/sessions/${s.id}/unpark`, {})),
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
  onSnooze: guard((url, snoozed) => api('POST', '/api/inbox/snooze', { url, snoozed })),
  onLaunch: guard((action, { key, url, repo, title, clone }) => launchItem({ action: action.id, item: { key, url, repo, title }, repo: clone })),
});

const settings = createSettings($('settings-view'), {
  folderDialog: $('folder-dialog'),
  onSaved: (saved) => { config = saved; setTheme(saved.theme); applyTerminal(saved.terminal); renderAll(); },
  onTheme: setTheme,
  onThemesChanged: setOwnThemes,
  hasSession: (id) => sessions.some((s) => s.id === id),
  onSession: (id) => select(id),
});

function showView(name) {
  view = name;
  $('inbox-view').hidden = name !== 'inbox';
  $('detail-view').hidden = name !== 'session';
  $('settings-view').hidden = name !== 'settings';
  if (name === 'session') refit();
  renderAll();
}

// True when Settings can be left; with unsaved changes it asks first, and go runs again if they are dropped.
function leaving(go) {
  if (view !== 'settings' || !settings.isDirty()) return true;
  const dialog = $('leave-dialog');
  dialog.replaceChildren(el('div', { class: 'modal' },
    el('h3', { id: 'leave-title' }, 'Leave and discard your changes?'),
    el('p', {}, 'Settings has unsaved changes.'),
    el('footer', {},
      el('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => dialog.close() }, 'Stay'),
      el('button', { type: 'button', class: 'btn primary', onclick: () => { dialog.close(); settings.discard(); go(); } }, 'Discard and leave'))));
  dialog.showModal();
  return false;
}
addEventListener('beforeunload', (ev) => { if (settings.isDirty()) ev.preventDefault(); });

function select(id) {
  if (!leaving(() => select(id))) return;
  selectedId = id;
  layTabs();
  showView('session');
  term.reset();
  if (isOutside(id)) return;
  send({ type: 'attach', id });
  repaint(id);
  focusTab();
}

const TABS = [['terminal', 'Terminal'], ['changes', 'Changes']];
const isOutside = (id) => Boolean(sessions.find((s) => s.id === id)?.external);
const tabOf = (id) => (onChanges.has(id) ? 'changes' : 'terminal');

function layTabs() {
  const tab = tabOf(selectedId);
  const outside = isOutside(selectedId);
  $('detail-tabs').hidden = outside;
  $('term-host').hidden = outside || tab !== 'terminal';
  $('changes-view').hidden = outside || tab !== 'changes';
  $('detail-tabs').replaceChildren(...TABS.map(([id, label]) => el('button', {
    type: 'button', role: 'tab', class: `pill${id === tab ? ' on' : ''}`, 'aria-selected': String(id === tab), onclick: () => showTab(id),
  }, label)));
}

function focusTab() {
  if (tabOf(selectedId) === 'changes') changes.show({ id: selectedId });
  else term.focus();
}

function showTab(tab) {
  if (tab === 'changes') onChanges.add(selectedId);
  else onChanges.delete(selectedId);
  layTabs();
  focusTab();
}

const changes = createChanges($('changes-view'), { onClose: () => showTab('terminal') });

function showInbox() {
  if (!leaving(showInbox)) return;
  selectedId = null;
  showView('inbox');
}

function toggleSettings() {
  if (leaving(toggleSettings)) showView(view === 'settings' ? (selectedId ? 'session' : 'inbox') : 'settings');
}

$('open-inbox').onclick = showInbox;
$('open-settings').onclick = toggleSettings;

function renderAll() {
  seen.look(view === 'session' ? selectedId : null, sessions);
  renderPills();
  renderSessions({ kindsRoot: $('kinds'), cardsRoot: $('cards') }, {
    sessions, actions: config.actions, tokens, selectedId: view === 'session' ? selectedId : null, kind, hasNews: (s) => hasNews(s, seen.of(s.id)), onKind: (id) => { kind = id; renderAll(); }, onSelect: select, onRename: rename,
  });
  const session = sessions.find((s) => s.id === selectedId);
  if (view === 'session' && session) detail.render(session, config.actions, tokens, sinceLooked(session, seen.of(session.id)));
  inbox.update({ snapshot: inboxSnapshot, autoReview: autoReviewStatus, actions: config.actions, sessions });
}

setInterval(renderAll, 30_000);
addEventListener('pagehide', () => seen.look(null, sessions));

// ---- launching ---------------------------------------------------------------------------------------------------

async function launch(body) {
  const created = await api('POST', '/api/launch', { ...body, ...terminalSize() });
  select(created.id);
}

async function launchItem(body) {
  try {
    await launch(body);
  } catch (err) {
    if (!err.session) throw err;
    showError(err.message, busyButtons(err, { onShow: (id) => { showError(null); select(id); }, onWorktree: guard(() => launchItem({ ...body, worktree: true })) }));
  }
}

const openNew = guard(async (action) => {
  const repos = await api('GET', '/api/repos?refresh=1');
  openNewSession($('new-dialog'), {
    repos, roots: config.roots, actions: config.actions, sessions, action,
    onShow: select,
    onResume: guard(async (id) => {
      await api('POST', `/api/sessions/${id}/resume`, terminalSize());
      select(id);
    }),
    onFavorite: (path, favorite) => api('POST', '/api/repos/favorite', { path, favorite }),
    async onLaunch({ path, action, key, name, worktree }) {
      const created = action
        ? await api('POST', '/api/launch', { action: action.id, repo: path, worktree, ...(needsKey(action) && { key }), ...(name && { name }), ...terminalSize() })
        : await api('POST', '/api/sessions', { cwd: path, worktree, ...(name && { name }), ...terminalSize() });
      select(created.id);
    },
  });
});
$('new-session').onclick = () => openNew();

// ---- setup -------------------------------------------------------------------------------------------------------

const TOUR_KEY = 'foreman.toured';
let hooksMissing = false;

async function checkHooks() {
  const { missing = [], elsewhere = [], error } = await api('GET', '/api/hooks');
  hooksMissing = Boolean(error) || missing.length > 0;
  $('hooks-warning').hidden = !hooksMissing && !elsewhere.length;
  $('hooks-warning').textContent = hooksMissing ? 'Hooks not installed' : 'Hooks point at another foreman';
}
$('hooks-warning').onclick = () => { showView('settings'); settings.showTab('integrations'); };
addEventListener('focus', () => checkHooks().catch(() => {}));

function showTour() {
  localStorage.setItem(TOUR_KEY, '1');
  startTour($('tour-dialog'), [
    ...(hooksMissing ? [{ target: '#hooks-warning', title: 'First, the hooks', text: 'Foreman learns what each session does from Claude Code hooks. Run "npm run install-hooks" in the foreman folder; this warning goes away when they are in place.' }] : []),
    ...(config.roots.length ? [] : [{ target: '#open-settings', title: 'Your repositories', text: 'In Settings, Repositories, add the folder where you keep your clones. New session and the Inbox use it.' }]),
    { target: '#new-session', title: 'New session', text: 'Starts Claude Code in a repository, on its own or with one of your actions (Alt+N).' },
    { target: '.sessions', title: 'Sessions', text: 'Every session with its state. Alt+1 to Alt+9 open one by its place, and Alt+J goes to the next one waiting for you.' },
    { target: '#open-inbox', title: 'Inbox', text: 'Your pull and merge requests, with buttons that start an action on them. Turn GitHub or GitLab on in Settings, Integrations.' },
    { target: '#open-settings', title: 'Settings', text: 'Actions, schedules, notifications, themes and the health checklist (Alt+,).' },
    { target: '#brand', title: 'Everything else', text: 'Alt+K finds any session, item or command from a few letters, this tour included.' },
  ]);
}

// ---- palette -----------------------------------------------------------------------------------------------------

function goToWaiting() {
  const target = nextWaiting(sessions, selectedId);
  if (!target) return;
  if (kind !== 'all' && kindOf(target) !== kind) kind = 'all';
  select(target.id);
}

function paletteItems() {
  const here = view === 'session' && sessions.some((s) => s.id === selectedId);
  const other = tabOf(selectedId) === 'changes' ? TABS[0] : TABS[1];
  const listed = listedSessions(sessions, kind).all;
  return [
    ...(here ? [...(isOutside(selectedId) ? [] : [{ label: `Show ${other[0]}`, run: () => showTab(other[0]) }]), ...detail.commands()].map((c) => ({ group: 'This session', ...c })) : []),
    ...[...listed, ...sessions.filter((s) => !listed.includes(s))].filter((s) => !here || s.id !== selectedId).map((s) => {
      const at = listed.indexOf(s);
      return { group: 'Session', label: cardTitle(s, config.actions), detail: `${s.parked ? `parked: ${s.parked.reason}` : s.state} \u00b7 ${s.actualCwd ?? s.cwd}`, hint: at >= 0 && at < 9 && `Alt+${at + 1}`, run: () => select(s.id) };
    }),
    ...inboxSnapshot.items.map((item) => ({
      group: 'Inbox', typedOnly: true, label: `${itemKey(item)} ${item.title}`, detail: `${item.repo} \u00b7 ${item.kind === 'mine' ? 'mine' : 'review requested'}`,
      run: () => { showInbox(); inbox.reveal(item); },
    })),
    ...keyOnlyActions(config.actions).map((a) => ({ group: 'Launch', label: a.label || a.id, run: () => openNew(a) })),
    ...[
      ['New session', 'Alt+N', () => openNew()], ['Open the inbox', 'Alt+I', showInbox], ['Go to the next waiting session', 'Alt+J', goToWaiting],
      ['Open settings', 'Alt+,', () => showView('settings')], ['Show the tour', null, showTour], ['Collapse or expand the sidebar', 'Alt+S', () => $('sidebar-toggle').click()],
    ].map(([label, hint, run]) => ({ group: 'Command', label, hint, run })),
    ...config.schedules.map((s) => ({
      group: 'Command', label: `Run schedule: ${s.label}`, detail: s.enabled ? '' : 'disabled', run: guard(() => api('POST', `/api/schedules/${s.id}/run`, {})),
    })),
  ];
}

// ---- keyboard ----------------------------------------------------------------------------------------------------

const typing = (node) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName);

// Captured before the terminal sees the key, so Alt+digit never reaches claude as an escape sequence.
document.addEventListener('keydown', (ev) => {
  if (document.querySelector('dialog[open]')) return;
  const shortcut = shortcutOf(ev);
  if (shortcut) {
    ev.preventDefault();
    ev.stopPropagation();
    if (shortcut.action === 'sidebar') $('sidebar-toggle').click();
    else if (shortcut.action === 'inbox') showInbox();
    else if (shortcut.action === 'settings') toggleSettings();
    else if (shortcut.action === 'new') openNew();
    else if (shortcut.action === 'next-waiting') goToWaiting();
    else if (shortcut.action === 'palette') openPalette($('palette-dialog'), paletteItems());
    else {
      const target = listedSessions(sessions, kind).all[shortcut.index];
      if (target) select(target.id);
    }
  } else if (view === 'inbox' && !typing(ev.target) && inbox.key(ev)) {
    ev.preventDefault();
  } else if (view === 'session' && tabOf(selectedId) === 'changes' && !typing(ev.target) && changes.key(ev)) {
    ev.preventDefault();
  }
}, true);

// ---- live updates ------------------------------------------------------------------------------------------------

// A system notification opens the page at #session=<id>; the session may not be listed yet when the page loads.
function openFromLink() {
  const id = /^#session=([\w-]+)$/.exec(location.hash)?.[1];
  if (!id || !sessions.some((s) => s.id === id)) return;
  history.replaceState(null, '', location.pathname);
  select(id);
}
addEventListener('hashchange', openFromLink);

function connect() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.onopen = () => { if (selectedId) select(selectedId); };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'sessions') {
      const before = sessions;
      sessions = msg.sessions;
      seen.keepOnly(sessions);
      const heard = soundEvent(before, sessions);
      if (heard && config.notifications?.sound) playSound(config.notifications[`${heard}Sound`]);
      const was = before.find((s) => s.id === selectedId)?.state;
      if (view === 'session' && was === 'working' && tabOf(selectedId) === 'changes' && sessions.find((s) => s.id === selectedId)?.state !== 'working') changes.refresh();
      openFromLink();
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
    } else if (msg.type === 'scrollback') {
      replaying = true;
      term.write(msg.data, () => { replaying = false; });
    } else if (msg.type === 'data') {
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
const linked = location.hash.startsWith('#session=');
Promise.all([settings.load(), checkHooks().catch(() => {})]).then(([loaded]) => { config = loaded; setTheme(loaded.theme); applyTerminal(loaded.terminal); renderAll();
  if (!linked && !localStorage.getItem(TOUR_KEY)) showTour();
}).catch((err) => showError(err.message));
renderAll();
