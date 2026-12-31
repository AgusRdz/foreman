import { api } from './api.js';
import { createBoard } from './board.js';
import { createChanges } from './changes.js';
import { createDesk, nextDeskIndex } from './desk.js';
import { createDetail } from './detail.js';
import { createImagesView, paneTabsOf } from './images.js';
import { el } from './dom.js';
import { listenForFiles } from './file-drop.js';
import { createInbox } from './inbox.js';
import { icon } from './icons.js';
import { savedKey } from './key.js';
import { isMac, setShortcutStyle, shortcutOf, withKeys } from './keys.js';
import { accountFilters, accountLabel, cardTitle, deskSections, hasNews, isDone, isLive, itemKey, keyOnlyActions, kindOf, needsKey, neighbor, nextWaiting, sinceLooked, soundEvent, stateCounts, filterByAccount, usageAccount } from './model.js';
import { busyButtons, openNewSession } from './new-session.js';
import { createOwnNews } from './own-news.js';
import { openPalette } from './palette.js';
import { openSearch } from './search.js';
import { createRepositories } from './repositories.js';
import { createSeen } from './seen.js';
import { listedSessions, renderSessions } from './sessions-list.js';
import { createSettings } from './settings.js';
import { DEFAULT_SOUNDS, playSound } from './sounds.js';
import { createTimeline } from './timeline.js';
import { createTerminal } from './terminal.js';
import { applyTheme, pickTheme } from './themes.js';
import { createToaster } from './toast.js';
import { startTour } from './tour.js';
import { startTokenMeter } from './tokens.js';
import { createUsageMeter } from './usage.js';

const $ = (id) => document.getElementById(id);
const COLLAPSED_KEY = 'foreman.sidebar-collapsed';
// The view foreman opens on, the Inbox, the board, the repositories or the timeline: the one of them opened last, which
// is also where a dismissed session leaves me.
const HOME_KEY = 'foreman.home-view';
const STOP_WAIT_MS = 5000;

let sessions = [];
let tokens = {};
let selectedId = null;
// The session whose terminal is on screen and gets its output: null once it ended, as one resumed elsewhere is a new one.
let attachedId = null;
let view = 'inbox';
// The view Settings was opened from, which closing it goes back to.
let beforeSettings = 'inbox';
let kind = 'all';
// The account whose sessions are listed, or null for all of them.
let account = null;
// The tab each session was left on, when it is not the first one.
const openTabs = new Map();
let socket = null;
let config = { actions: [], roots: [], schedules: [] };
// Null until the server sends the first one: until then the Inbox does not know, rather than knowing there is nothing.
let inboxSnapshot = null;
let autoReviewStatus = null;
const seen = createSeen();
const toaster = createToaster($('toasts'));
const ownNews = createOwnNews($('toasts'));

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
$('open-desk').append(icon('layout-grid'));
$('open-views').append(icon('columns'));
$('open-board').prepend(icon('columns'));
$('open-repositories').prepend(icon('repo'));
$('open-timeline').prepend(icon('clock'));

// Below 640 px wide, a window or a wide one zoomed in, the list shows as the rail whatever was chosen, which is kept
// for when the window is wide again; the toggle still opens it.
const narrow = matchMedia('(max-width: 640px)');
const showCollapsed = (collapsed) => {
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  if (view === 'session') refit();
};
function setCollapsed(collapsed) {
  localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '');
  showCollapsed(collapsed);
}
showCollapsed(narrow.matches || Boolean(localStorage.getItem(COLLAPSED_KEY)));
narrow.addEventListener('change', () => showCollapsed(narrow.matches || Boolean(localStorage.getItem(COLLAPSED_KEY))));
$('sidebar-toggle').onclick = () => {
  // Asked for with its key or from the palette while focus hides it, the list comes back, open.
  if (inFocus()) {
    setFocus(false);
    if (narrow.matches) showCollapsed(false);
    else setCollapsed(false);
    return;
  }
  const collapse = !document.body.classList.contains('sidebar-collapsed');
  if (narrow.matches) showCollapsed(collapse);
  else setCollapsed(collapse);
};

// Focus hides the header and the list around a session or a desktop, and only there: every other view needs them. It is
// kept while the page is open, so going to the Inbox and back to a session finds it on.
let focusOn = false;
const canFocus = () => view === 'session' || view === 'desk';
const inFocus = () => focusOn && canFocus();
function setFocus(on) {
  $('views-menu').hidePopover();
  focusOn = on;
  renderAll();
  // Hidden with the header or the list, or gone with the button that left, what had the keyboard gives it to the session.
  if (!document.activeElement?.closest('.pane')) keepWorking();
}
$('focus-leave').onclick = () => setFocus(false);
// Only to one of those the button counts: the next one waiting may be a tile I already see.
$('focus-waiting').onclick = () => goToWaiting((s) => !onScreen().includes(s.id));

// The session on screen, or those of the desktop on screen.
const onScreen = () => (view === 'desk' ? desk.list().find((d) => d.current)?.ids ?? [] : [selectedId]);

// Says how many wait where I cannot see them.
function renderFocus() {
  const was = document.body.classList.contains('focus');
  document.body.classList.toggle('focus', inFocus());
  if (was !== inFocus() && view === 'session') refit();
  const seeing = onScreen();
  const count = sessions.filter((s) => s.state === 'waiting' && !s.parked && !seeing.includes(s.id)).length;
  $('focus-waiting').hidden = !count;
  $('focus-waiting').textContent = `${count === 1 ? 'Another session waits' : `${count} other sessions wait`} for you`;
}

let badge = null;
// After a restart of the computer or the pty-host, the sessions it ended can all come back at once.
function renderCut() {
  const cut = sessions.filter((s) => s.state === 'ended' && s.cutShort).length;
  $('cut-short').hidden = cut === 0;
  if (!cut) return;
  $('cut-short').replaceChildren(
    el('p', {}, `A restart ended ${cut === 1 ? 'a session' : `${cut} sessions`}.`),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn sm primary', onclick: resumeCut }, cut === 1 ? 'Resume it' : 'Resume them'),
      el('button', { type: 'button', class: 'btn sm ghost', onclick: guard(() => api('POST', '/api/sessions/forget-cut', {})) }, 'Not now')));
}

const resumeCut = guard(async () => {
  $('cut-short').querySelectorAll('button').forEach((b) => { b.disabled = true; });
  const results = await api('POST', '/api/sessions/resume-cut', terminalSize());
  const failed = results.filter((r) => !r.resumed);
  if (failed.length) showError(`${failed.length === 1 ? 'A session' : `${failed.length} sessions`} could not be resumed: ${failed[0].error}`);
  else toaster.show({ title: `${results.length === 1 ? 'The session is' : `${results.length} sessions are`} running again` });
});

// The session on screen: the one open, or the tile in focus on a desktop.
const viewingId = () => ({ session: selectedId, desk: desk.focused }[view] ?? null);

// The sessions as drawn: one that finished a turn I have not seen is done.
const withDone = () => sessions.map((s) => (isDone(s, seen.of(s.id), viewingId()) ? { ...s, done: true } : s));

function renderPills() {
  const { waiting, done, working } = stateCounts(withDone());
  for (const [id, count, label] of [['pill-waiting', waiting, 'waiting'], ['pill-done', done, 'done'], ['pill-working', working, 'working']]) {
    $(id).hidden = count === 0;
    $(id).textContent = `${count} ${label}`;
  }
  // Asked only while it is undecided, and only when notifications are on in Settings.
  $('notify-allow').hidden = !(config.notifications?.system && 'Notification' in window && Notification.permission === 'default');
  $('update-available').hidden = !update?.available || update.installing;
  if (update?.available) $('update-available').textContent = `foreman ${update.latest} is out`;
  $('install-app').hidden = !canInstallApp();
  // Installed as an app, its icon in the Dock or the taskbar shows how many wait for you; a browser tab has no badge.
  if (waiting !== badge) {
    badge = waiting;
    (waiting ? navigator.setAppBadge?.(waiting) : navigator.clearAppBadge?.())?.catch(() => {});
  }
}

// ---- terminal ----------------------------------------------------------------------------------------------------

const send = (msg) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(msg));

const term = createTerminal($('terminal'), {
  onInput: (id, data) => send({ type: 'input', id, data }),
  onResize: (id, cols, rows) => send({ type: 'resize', id, cols, rows }),
  onError: showError,
});
listenForFiles();
function refit() {
  term.refit();
}
const deskLimit = () => config.desktopSessions ?? 4;
const desk = createDesk($('desk-view'), { send, onOpen: (id) => select(id), onFocus: () => renderAll(), onError: showError, onConfirm: confirmDeskClose, onChange: () => renderAll(), limit: deskLimit });

const prefersDark = matchMedia('(prefers-color-scheme: dark)');
let theme = { mode: 'system', light: 'light', dark: 'dark' };
let ownThemes = [];
function setTheme(next) {
  theme = next;
  applyTheme(pickTheme(theme, ownThemes, prefersDark.matches));
  term.paint();
  desk.paint();
  // Installed as an app, its window's title bar takes this color, so it follows the header's.
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.querySelector('header.top')).backgroundColor;
}
prefersDark.addEventListener('change', () => setTheme(theme));
// The colors of a changed file only arrive with a new copy of the stylesheet.
$('own-themes').onload = () => setTheme(theme);
function setOwnThemes(themes) {
  ownThemes = themes;
  $('own-themes').href = `/themes.css?${Date.now()}`;
  setTheme(theme);
}

// The shortcuts Settings chose, and every title that names one.
const KEY_TITLES = { 'sidebar-toggle': 'Toggle sidebar (Alt+S)', 'open-desk': 'Desktop (Alt+M)', 'open-inbox': 'Inbox (Alt+I)', 'open-settings': 'Settings (Alt+,)', 'new-session': 'New session (Alt+N)', 'focus-leave': 'Bring the header and the sidebar back (Alt+Shift+S)' };
function applyShortcuts(shortcuts) {
  setShortcutStyle(isMac() && shortcuts?.controlOption === true);
  for (const [id, title] of Object.entries(KEY_TITLES)) $(id).title = withKeys(title);
}

function applyTerminal(font) {
  term.setOptions(font);
  desk.setOptions(font);
}

// The pane has no size while its view is hidden, so the view is laid out invisibly for the moment of measuring.
function terminalSize() {
  const pane = $('detail-view');
  // A session has the list beside it, which some views hide.
  const whole = document.body.classList.contains('whole-pane');
  document.body.classList.remove('whole-pane');
  // In focus it has all the window, also when it starts from a view that shows the header.
  document.body.classList.toggle('focus', focusOn);
  const was = [pane, $('term-host'), $('changes-view'), $('images-view')].map((node) => [node, node.hidden]);
  pane.style.visibility = 'hidden';
  pane.hidden = false;
  $('term-host').hidden = false;
  $('changes-view').hidden = true;
  $('images-view').hidden = true;
  const size = term.measure();
  for (const [node, hidden] of was) node.hidden = hidden;
  pane.style.visibility = '';
  document.body.classList.toggle('whole-pane', whole);
  document.body.classList.toggle('focus', inFocus());
  return size;
}

// ---- views -------------------------------------------------------------------------------------------------------

// After a name or a reason is typed, the keyboard goes back to the terminal on screen.
function backToWork() {
  if (view === 'session') focusTab();
  else if (view === 'desk' && desk.focused) desk.focus(desk.focused);
}
// The same, but a tab open on something else than the terminal keeps what it shows.
function keepWorking() {
  if (view === 'session') focusOpen();
  else if (view === 'desk' && desk.focused) desk.focus(desk.focused);
}
const rename = guard((s, name) => api('POST', `/api/sessions/${s.id}/rename`, { name }));
const usageMeter = createUsageMeter($('usage'));
const detail = createDetail($('detail-card'), {
  onRename: rename,
  onEditEnd: backToWork,
  isOnDesk: (id) => desk.has(id),
  deskName: () => desk.name,
  desks: () => desk.list(),
  onDeskAdd: (s, deskId) => {
    if (!desk.add(s.id, deskId)) {
      const name = desk.list().find((d) => d.id === deskId)?.name ?? 'That desktop';
      return showError(`${name} holds ${deskLimit()} sessions: take one off it, or raise the number in Settings, Sessions.`);
    }
    renderAll();
  },
  onDeskRemove: (s) => {
    desk.remove(s.id);
    renderAll();
  },
  onKill: guard((s) => api('POST', `/api/sessions/${s.id}/kill`, {})),
  onDismiss: guard(async (s) => {
    await api('POST', `/api/sessions/${s.id}/dismiss`, {});
    if (selectedId === s.id) showHome();
  }),
  onPark: guard((s, reason) => api('POST', `/api/sessions/${s.id}/park`, { reason })),
  onUnpark: guard((s) => api('POST', `/api/sessions/${s.id}/unpark`, {})),
  onRestart: guard(async (s) => {
    if (sessions.find((x) => x.id === s.id)?.state !== 'ended') {
      await api('POST', `/api/sessions/${s.id}/kill`, { restart: true });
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
  onHold: guard((url, held) => api('POST', '/api/inbox/hold', { url, held })),
  onLaunch: guard((action, { key, url, repo, title, clone }) => launchItem({ action: action.id, item: { key, url, repo, title }, repo: clone })),
  onLaunchMany: guard(launchMany),
});

// One action on several items, each in its own session, one after the other; none is opened, and the list shows them.
async function launchMany(action, items) {
  const failed = [];
  let started = 0;
  for (const item of items) {
    const { key, url, repo, title, clone } = item;
    try {
      await api('POST', '/api/launch', { action: action.id, item: { key, url, repo, title }, repo: clone, ...terminalSize() });
      started += 1;
    } catch (err) {
      failed.push(`${itemKey(item)}: ${err.message}`);
    }
  }
  if (started) toaster.show({ title: `${action.label || action.id}: ${started === 1 ? 'a session started' : `${started} sessions started`}` });
  if (failed.length) showError(`${failed.length === 1 ? 'One did not start' : `${failed.length} did not start`}: ${failed.join('; ')}`);
}

const settings = createSettings($('settings-view'), {
  folderDialog: $('folder-dialog'),
  onSaved: (saved) => { config = saved; setTheme(saved.theme); applyTerminal(saved.terminal); applyShortcuts(saved.shortcuts); applyTimeline(); renderAll(); checkHooks().catch(() => {}); },
  onTheme: setTheme,
  onThemesChanged: setOwnThemes,
  hasSession: (id) => sessions.some((s) => s.id === id),
  onSession: (id) => select(id),
  onQuit: (all) => quitForeman(all),
  onPermission: () => { renderPills(); reportPage(true); },
  onUpdate: (next) => { update = next; renderPills(); offerUpdate(); },
  onHooks: () => checkHooks(),
});

// The views that take the whole window, without the list.
const WHOLE = new Set(['board', 'repositories', 'timeline']);

function showView(name) {
  $('views-menu').hidePopover();
  const was = view;
  // An error is about what was on screen when it happened, so it goes when the view does.
  if (name !== was) showError(null);
  if (name === 'settings' && was !== 'settings') beforeSettings = was;
  view = name;
  $('inbox-view').hidden = name !== 'inbox';
  $('detail-view').hidden = name !== 'session';
  $('desk-view').hidden = name !== 'desk';
  $('settings-view').hidden = name !== 'settings';
  $('board-view').hidden = name !== 'board';
  $('repositories-view').hidden = name !== 'repositories';
  $('timeline-view').hidden = name !== 'timeline';
  document.body.classList.toggle('whole-pane', WHOLE.has(name));
  // What a restart ended is offered above the list, which these hide.
  (WHOLE.has(name) ? $(`${name}-view`) : document.querySelector('.sessions')).prepend($('cut-short'));
  // A session is shown in one place at a time: the desktop lets its terminals go, and the single view its own.
  if (was === 'desk' && name !== 'desk') desk.hide();
  if (name === 'desk' && was !== 'desk') {
    if (term.id) send({ type: 'detach', id: term.id });
    term.show(null);
    attachedId = null;
    desk.show();
  }
  if (name === 'session') refit();
  if (name === 'repositories') repositories.load();
  renderAll();
  // After it has the sessions, whose states go with the steps it reads.
  if (name === 'timeline') timeline.load();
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

// Quits foreman from here; the page then shows that it is not running. Ending the sessions too asks first and says how
// many: each conversation stays, and Resume brings it back later.
function quitForeman(all) {
  const quit = guard(() => api('POST', '/api/quit', { all }));
  const live = sessions.filter((s) => isLive(s) && !s.external).length;
  if (!all || !live) return quit();
  const dialog = $('leave-dialog');
  dialog.replaceChildren(el('div', { class: 'modal' },
    el('h3', { id: 'leave-title' }, `Quit foreman and end ${live === 1 ? 'its live session' : `its ${live} live sessions`}?`),
    el('p', {}, 'Their conversations are kept: Resume brings each one back later. Sessions started outside foreman go on.'),
    el('footer', {},
      el('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => dialog.close() }, 'Cancel'),
      el('button', { type: 'button', class: 'btn danger', onclick: () => { dialog.close(); quit(); } }, live === 1 ? 'End it and quit' : 'End them and quit'))));
  return dialog.showModal();
}

// ---- updates and installing as an app ----------------------------------------------------------------------------

// What the server found on GitHub; it checks by itself, and this reads its answer now and then.
let update = null;
const UPDATED_KEY = 'foreman.updating-to';
async function readUpdate() {
  update = await api('GET', '/api/update').catch(() => update);
  renderPills();
  settings.setUpdate(update);
  // The page an update reloaded says that it worked.
  const wanted = sessionStorage.getItem(UPDATED_KEY);
  if (wanted && update?.current === wanted) toaster.show({ title: `foreman ${wanted} is running` });
  if (wanted && update) sessionStorage.removeItem(UPDATED_KEY);
}
setInterval(readUpdate, 30 * 60 * 1000);

// Installing runs foreman update beside the server, which it stops and starts again on the new release; the page then
// shows that foreman is not running, and loads again on its own when the new one answers.
function offerUpdate() {
  if (!update?.available) return;
  const dialog = $('leave-dialog');
  const install = guard(async () => {
    update = await api('POST', '/api/update/install');
    renderPills();
    settings.setUpdate(update);
    showUpdating(dialog, update.latest);
  });
  dialog.replaceChildren(el('div', { class: 'modal' },
    el('h3', { id: 'leave-title' }, `Update foreman to ${update.latest}?`),
    el('p', {}, update.canInstall
      ? `This is ${update.current}. foreman downloads the new release, checks it against its signature, and starts again with it, which takes a few seconds. Your sessions keep running.`
      : update.manager ? `This is ${update.current}, installed with ${update.manager.name}, which updates it: ${update.manager.command}`
        : `This is ${update.current}, run from a checkout: update it with git pull and npm install.`),
    el('footer', {},
      update.url && el('a', { class: 'btn', href: update.url, target: '_blank', rel: 'noopener' }, 'What is new'),
      el('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => dialog.close() }, 'Later'),
      update.canInstall && el('button', { type: 'button', class: 'btn primary', onclick: install }, 'Update now'))));
  dialog.showModal();
}
$('update-available').onclick = offerUpdate;

// While foreman update runs: what it does now, until the new server's hello reloads the page, or why it failed.
function showUpdating(dialog, latest) {
  sessionStorage.setItem(UPDATED_KEY, latest);
  const status = el('p', { role: 'status' }, 'Downloading the release and checking its signature\u2026');
  dialog.replaceChildren(el('div', { class: 'modal' },
    el('h3', { id: 'leave-title' }, el('span', { class: 'dot working', 'aria-hidden': 'true' }), ` Updating foreman to ${latest}`),
    status,
    el('p', { class: 'muted' }, 'foreman then starts again with it, and this page reloads on its own. Your sessions keep running.')));
  if (!dialog.open) dialog.showModal();
  const poll = setInterval(async () => {
    let now;
    try {
      now = await api('GET', '/api/update');
    } catch {
      status.textContent = `Starting foreman ${latest}\u2026`;
      return;
    }
    if (now.installing) return;
    clearInterval(poll);
    if (now.current === latest) {
      status.textContent = `foreman ${latest} is running. Reloading\u2026`;
      location.reload();
      return;
    }
    sessionStorage.removeItem(UPDATED_KEY);
    update = now;
    renderPills();
    settings.setUpdate(update);
    status.className = 'status-error';
    status.setAttribute('role', 'alert');
    status.textContent = now.problem ?? 'The update stopped before foreman started again.';
    dialog.querySelector('.modal').append(el('footer', {}, el('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Close')));
  }, 2000);
  dialog.addEventListener('close', () => clearInterval(poll), { once: true });
}

// Chrome, Edge and Brave say when the page can be installed, and the prompt is theirs; Safari installs from its File
// menu. Offered until it is installed or turned down; the palette offers it again.
const INSTALL_KEY = 'foreman.install-app';
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const safari = /^((?!chrome|chromium|crios|android|edg|fxios).)*safari/i.test(navigator.userAgent);
let installPrompt = null;
const canInstallApp = () => !installed() && !localStorage.getItem(INSTALL_KEY) && Boolean(installPrompt || safari);
addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); installPrompt = ev; renderPills(); });
addEventListener('appinstalled', () => { installPrompt = null; localStorage.setItem(INSTALL_KEY, 'installed'); renderPills(); });
async function installApp() {
  if (installPrompt) {
    const asked = installPrompt;
    installPrompt = null;
    await asked.prompt();
    const { outcome } = await asked.userChoice;
    if (outcome !== 'accepted') localStorage.setItem(INSTALL_KEY, 'declined');
    return renderPills();
  }
  const dialog = $('leave-dialog');
  dialog.replaceChildren(el('div', { class: 'modal' },
    el('h3', { id: 'leave-title' }, 'Install foreman as an app'),
    el('p', {}, safari
      ? 'In Safari, choose File, Add to Dock. foreman then opens in a window of its own, with its icon in the Dock.'
      : 'In Chrome, Edge or Brave, choose Install foreman in the address bar or the menu. In Safari, File, Add to Dock.'),
    el('footer', {}, el('button', { type: 'button', class: 'btn primary', autofocus: true, onclick: () => { localStorage.setItem(INSTALL_KEY, 'shown'); dialog.close(); renderPills(); } }, 'Got it'))));
  dialog.showModal();
}
$('install-app').onclick = installApp;

function select(id) {
  if (!leaving(() => select(id))) return;
  if (id !== selectedId) showError(null);
  selectedId = id;
  layTabs();
  showView('session');
  // The server keeps every terminal a page attached, so the one shown before is let go.
  if (term.id && term.id !== id) send({ type: 'detach', id: term.id });
  term.show(isOutside(id) ? null : id);
  if (isOutside(id)) return;
  send({ type: 'attach', id });
  attachedId = id;
  term.repaint();
  focusTab();
}

const isOutside = (id) => Boolean(sessions.find((s) => s.id === id)?.external);
const tabsOf = (id) => paneTabsOf({ outside: isOutside(id), images: images.count(id) });
const tabOf = (id) => (tabsOf(id).find((t) => t.id === openTabs.get(id)) ?? tabsOf(id)[0])?.id;

function layTabs() {
  const tab = tabOf(selectedId);
  const tabs = tabsOf(selectedId);
  $('detail-tabs').hidden = !tabs.length;
  $('term-host').hidden = tab !== 'terminal';
  $('changes-view').hidden = tab !== 'changes';
  $('images-view').hidden = tab !== 'images';
  if (tab === 'images') images.draw(selectedId);
  $('detail-tabs').replaceChildren(...tabs.map(({ id, label }) => el('button', {
    type: 'button', role: 'tab', class: `pill${id === tab ? ' on' : ''}`, 'aria-selected': String(id === tab), onclick: () => showTab(id),
  }, label)));
}

function focusTab() {
  if (tabOf(selectedId) === 'changes') changes.show({ id: selectedId });
  else focusOpen();
}

// What is open already stays as it is, such as a terminal scrolled up or a diff half read, and only gets the keyboard.
function focusOpen() {
  const tab = tabOf(selectedId);
  if (tab === 'changes' || tab === 'images') $(`${tab}-view`).focus();
  else term.focus();
}

function showTab(tab) {
  if (tab === tabOf(selectedId)) return focusOpen();
  openTabs.set(selectedId, tab);
  layTabs();
  return focusTab();
}

const changes = createChanges($('changes-view'), { onClose: () => showTab('terminal') });
const images = createImagesView($('images-view'), {
  // After a /clear there may be none left, and what is shown then is the terminal, also once the next one is pasted.
  onList() {
    if (!selectedId) return;
    if (openTabs.get(selectedId) === 'images' && !images.count(selectedId)) openTabs.delete(selectedId);
    const was = $('images-view').hidden;
    layTabs();
    if (view === 'session' && !was && $('images-view').hidden) focusTab();
  },
  onClose: () => { if (!isOutside(selectedId)) showTab('terminal'); },
});

function showInbox() {
  if (!leaving(showInbox)) return;
  selectedId = null;
  localStorage.setItem(HOME_KEY, 'inbox');
  showView('inbox');
}

const board = createBoard($('board-view'), { onOpen: (id) => select(id) });
function showBoard() {
  if (!leaving(showBoard)) return;
  selectedId = null;
  localStorage.setItem(HOME_KEY, 'board');
  showView('board');
}
const repositories = createRepositories($('repositories-view'), { onOpen: (id) => select(id), onNew: (repo) => openNew(null, repo) });
function showRepositories() {
  if (!leaving(showRepositories)) return;
  selectedId = null;
  localStorage.setItem(HOME_KEY, 'repositories');
  showView('repositories');
}
$('open-repositories').onclick = showRepositories;
const timeline = createTimeline($('timeline-view'), { onOpen: (id) => select(id) });
function showTimeline() {
  if (!leaving(showTimeline)) return;
  selectedId = null;
  localStorage.setItem(HOME_KEY, 'timeline');
  showView('timeline');
}
$('open-timeline').onclick = showTimeline;
// Turned off in Settings, it is not in the menu, and foreman does not open on it.
const timelineOn = () => config.timelineDays !== null;
function applyTimeline() {
  $('open-timeline').hidden = !timelineOn();
  if (timelineOn()) return;
  if (localStorage.getItem(HOME_KEY) === 'timeline') localStorage.removeItem(HOME_KEY);
  if (view === 'timeline') showInbox();
}
const showHome = () => ({ board: showBoard, repositories: showRepositories, timeline: showTimeline }[localStorage.getItem(HOME_KEY)] ?? showInbox)();
$('open-board').onclick = showBoard;

// The menu of the views: the browser opens it from its button and closes it with Escape or a press outside.
const viewsMenu = $('views-menu');
const viewItems = () => [...viewsMenu.children].filter((item) => !item.hidden);
viewsMenu.addEventListener('beforetoggle', (ev) => {
  if (ev.newState !== 'open') return;
  const button = $('open-views').getBoundingClientRect();
  viewsMenu.style.top = `${button.bottom + 6}px`;
  viewsMenu.style.right = `${document.documentElement.clientWidth - button.right}px`;
  for (const item of viewItems()) item.setAttribute('aria-checked', String(item.id === `open-${view}`));
});
viewsMenu.addEventListener('toggle', (ev) => {
  if (ev.newState === 'open') (viewItems().find((item) => item.getAttribute('aria-checked') === 'true') ?? viewItems()[0]).focus();
});
viewsMenu.addEventListener('keydown', (ev) => {
  const items = viewItems();
  const at = items.indexOf(document.activeElement);
  const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[ev.key];
  if (ev.key === 'Tab') viewsMenu.hidePopover();
  if (to === undefined) return;
  ev.preventDefault();
  items[to].focus();
});
window.addEventListener('resize', () => viewsMenu.hidePopover());

function toggleSettings() {
  if (leaving(toggleSettings)) showView(view === 'settings' ? beforeSettings : 'settings');
}

$('open-inbox').onclick = showInbox;
$('open-settings').onclick = toggleSettings;

const ofAccount = () => filterByAccount(sessions, account, config.accounts);
// The sessions in the order Alt+1 to 9 count in. The views without the list show
// all of them, whatever it is filtered by.
const numbered = () => (WHOLE.has(view) ? listedSessions(sessions, 'all') : listedSessions(ofAccount(), kind)).all;

// A filter whose button is gone, with its last session or with a change in Settings, would leave a list with no way out.
function dropEmptyFilters() {
  if (!accountFilters(sessions, config.accounts).some((a) => a.id === account)) account = null;
  if (kind !== 'all' && !ofAccount().some((s) => kindOf(s) === kind)) kind = 'all';
}

// With a phone, what I read here is read there too. unread comes only while phone access is on.
function readHere() {
  const session = sessions.find((s) => s.id === viewingId());
  if (!session?.unread || !document.hasFocus()) return;
  session.unread = false;
  api('POST', `/api/sessions/${session.id}/read`).catch(() => {});
}

function renderAll() {
  dropEmptyFilters();
  readHere();
  seen.look(viewingId(), sessions);
  renderPills();
  renderFocus();
  renderCut();
  const shown = withDone();
  renderSessions({ accountsRoot: $('accounts'), kindsRoot: $('kinds'), cardsRoot: $('cards') }, {
    sessions: shown, actions: config.actions, accounts: config.accounts, tokens, selectedId: { session: selectedId, desk: desk.focused }[view] ?? null, account, kind, desks: view === 'desk' ? desk.list() : null, onAccount: (id) => { account = id; renderAll(); }, hasNews: (s) => hasNews(s, seen.of(s.id)), onKind: (id) => { kind = id; renderAll(); }, onSelect: pick, onRename: rename, onEditEnd: backToWork,
  });
  const session = shown.find((s) => s.id === selectedId);
  if (view === 'session' && session) detail.render(session, config.actions, tokens, sinceLooked(session, seen.of(session.id)), config.accounts);
  usageMeter.show(usageAccount(shown.find((s) => s.id === viewingId()), config.accounts));
  images.update(view === 'session' ? session ?? null : null);
  desk.render(shown, config.actions);
  timeline.update(view === 'timeline' ? { sessions: shown } : null);
  repositories.update(view === 'repositories' ? { sessions: shown, actions: config.actions, inbox: inboxSnapshot ?? { items: [], enabled: [] }, order: numbered().map((s) => s.id) } : null);
  board.update(view === 'board' ? { sessions: shown, actions: config.actions, accounts: config.accounts, tokens, order: numbered().map((s) => s.id) } : null);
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

// A session started or resumed from a desktop goes on that desktop. It opens alone on a full one, from anywhere else, and
// when the desktop is no longer there or on screen, since starting one may take a while.
function settle(id, on) {
  if (view !== 'desk' || !desk.list().some((d) => d.current && d.id === on?.id)) return select(id);
  if (desk.bring(id, on.id)) return renderAll();
  toaster.show({ title: `${on.name} is full`, body: `It holds ${deskLimit()} sessions, so this one opened on its own. Settings, Sessions can raise the number.` });
  return select(id);
}

// With a repository of that view, it is already picked: under the path Settings knows it by, or else its main checkout.
const openNew = guard(async (action, repo = null) => {
  const on = view === 'desk' ? desk.list().find((d) => d.current) : null;
  const repos = await api('GET', '/api/repos?refresh=1');
  openNewSession($('new-dialog'), {
    repos, roots: config.roots, actions: config.actions, accounts: config.accounts, sessions, action, path: repo ? (repos.find((r) => r.path === repo.path || repo.folders.includes(r.path))?.path ?? repo.path) : '', plainFolder: repo?.git === false,
    onShow: select,
    onStarted: (id) => settle(id, on),
    onResume: guard(async (id) => {
      await api('POST', `/api/sessions/${id}/resume`, terminalSize());
      settle(id, on);
    }),
    onFavorite: (path, favorite) => api('POST', '/api/repos/favorite', { path, favorite }),
    async onLaunch({ path, action, key, name, worktree, options }) {
      const created = action
        ? await api('POST', '/api/launch', { action: action.id, repo: path, worktree, options, ...(needsKey(action) && { key }), ...(name && { name }), ...terminalSize() })
        : await api('POST', '/api/sessions', { cwd: path, worktree, options, ...(name && { name }), ...terminalSize() });
      return created.id;
    },
  });
});
$('new-session').onclick = () => openNew();

// ---- setup -------------------------------------------------------------------------------------------------------

const TOUR_KEY = 'foreman.toured';
let hooksMissing = false;

async function checkHooks() {
  const { missing = [], elsewhere = [], events, error } = await api('GET', '/api/hooks');
  hooksMissing = Boolean(error) || missing.length > 0;
  $('hooks-warning').hidden = !hooksMissing && !elsewhere.length;
  $('hooks-warning').textContent = !hooksMissing ? 'Hooks point at another foreman' : missing.length < events ? 'Hooks need an update' : 'Hooks not installed';
}
$('hooks-warning').onclick = () => { showView('settings'); settings.showTab('integrations'); };
$('notify-allow').onclick = () => Notification.requestPermission().then(() => { renderPills(); reportPage(true); });
addEventListener('focus', () => checkHooks().catch(() => {}));

// The tour, kept as the number of the last one seen. A first visit gets every step; someone who saw an earlier one gets
// the steps added since, once; Show the tour, from the palette, gives all of them.
const TOUR_VERSION = 4;
const tourSeen = () => Number(localStorage.getItem(TOUR_KEY)) || 0;

function showTour(onlyNew = false) {
  // Some views have no list to point at.
  if (WHOLE.has(view)) showView('inbox');
  // Most of what it points at is in the header.
  if (inFocus()) setFocus(false);
  const since = onlyNew ? tourSeen() : 0;
  localStorage.setItem(TOUR_KEY, String(TOUR_VERSION));
  const steps = [
    ...(hooksMissing ? [{ target: '#hooks-warning', title: 'First, the hooks', text: 'Foreman learns what each session does from Claude Code hooks. Click here, then Install hooks under Health, or run "foreman install-hooks" ("npm run install-hooks" in a checkout); this warning goes away when they are in place.' }] : []),
    ...(config.roots.length ? [] : [{ target: '#open-settings', title: 'Your repositories', text: 'In Settings, Repositories, add the folder where you keep your clones. New session and the Inbox use it.' }]),
    { target: '#notify-allow', version: 2, title: 'Notifications', text: 'Allow them once: this window then tells you when a session waits for you, as foreman, a click opens it, and the app icon counts them.' },
    { target: '#install-app', version: 3, title: 'Install app', text: 'foreman in a window of its own, with its icon in the Dock or the taskbar: one click, and the browser asks.' },
    { target: '#update-available', version: 3, title: 'A new release', text: 'foreman checks for new releases by itself. Press this to see what is new and update; your sessions keep running.' },
    { target: '#new-session', title: 'New session', text: 'Starts Claude Code in a repository, on its own or with one of your actions, and shows the sessions already there (Alt+N).' },
    { target: '.sessions', version: 4, title: 'Sessions', text: 'Every session with its state, those of one repository together; done, in green, means it finished while you looked elsewhere. Alt+1 to Alt+9 open one by its place, Alt+J goes to the next one waiting for you or else done, and F2 renames a card.' },
    { target: '#open-inbox', title: 'Inbox', text: 'Your pull and merge requests and the issues assigned to you, with buttons that start an action on them. Turn GitHub or GitLab on in Settings, Integrations.' },
    { target: '#open-desk', version: 2, title: 'Desktops', text: 'Sessions side by side, each in its own terminal, as many as Settings, Sessions allows. Several desktops are tabs: Alt+M, or Ctrl+Alt+1 to 9, move between them.' },
    { target: '#open-settings', version: 3, title: 'Settings', text: 'Actions, schedules, notifications and sounds of your own, themes and terminal fonts, Find your size for text that suits your eyes and screen, updates, the health checklist, and Quit foreman (Alt+,).' },
    { target: '#brand', version: 2, title: 'Everything else', text: 'Alt+K finds any session, item or command from a few letters, this tour included. Install foreman as an app from the browser to have it in a window of its own.' },
  ];
  startTour($('tour-dialog'), steps.filter((s) => (s.version ?? 1) > since).map((s) => ({ ...s, text: withKeys(s.text) })));
}

// ---- palette -----------------------------------------------------------------------------------------------------

function goToWaiting(among = () => true) {
  const from = view === 'desk' ? desk.focused : selectedId;
  const target = nextWaiting(withDone().filter((s) => s.id === from || among(s)), from);
  if (!target) return;
  if (kind !== 'all' && kindOf(target) !== kind) kind = 'all';
  if (account !== null && accountLabel(target, config.accounts) !== account) account = null;
  pick(target.id);
}

// In the order on screen, which on a desktop starts with its own.
function goToNeighbor(step) {
  const listed = view === 'desk' ? deskSections(numbered(), desk.list()).flatMap((section) => section.sessions) : numbered();
  const target = neighbor(listed, viewingId(), step);
  if (target && target.id !== viewingId()) pick(target.id);
}

// On a desktop, a session on one is focused there, on the current one first; any other opens on its own.
function pick(id) {
  const where = view === 'desk' && desk.deskOf(id);
  if (!where) return view === 'session' && id === selectedId && id === attachedId ? focusOpen() : select(id);
  desk.switchTo(where);
  desk.focus(id);
}

function confirmDeskClose({ title, text }, close) {
  const dialog = $('leave-dialog');
  dialog.replaceChildren(el('div', { class: 'modal' },
    el('h3', { id: 'leave-title' }, title),
    el('p', {}, text),
    el('footer', {},
      el('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => dialog.close() }, 'Cancel'),
      el('button', { type: 'button', class: 'btn primary', onclick: () => { dialog.close(); close(); } }, 'Close desktop'))));
  dialog.showModal();
}

// Renaming, closing, and moving or enlarging a session act on the desktop on screen; the last one cannot be closed.
function deskCommands() {
  const here = view === 'desk' ? desk.list().find((d) => d.current) : null;
  return [
    ['New desktop', () => { desk.create(); showDesk(); }],
    ...(here && desk.count > 1 ? [['Go to the next session of the desktop', () => desk.next(), 'Alt+G'], ['Go to the previous session of the desktop', () => desk.next(-1), 'Alt+Shift+G']] : []),
    ...(here && desk.canMove(-1) ? [['Move this session back on the desktop', () => desk.move(-1)]] : []),
    ...(here && desk.canMove(1) ? [['Move this session forward on the desktop', () => desk.move(1)]] : []),
    ...(here && desk.isLarge !== null ? [[desk.isLarge ? 'Make this session as large as the others on the desktop' : 'Make this session large on the desktop', () => desk.resize(), 'Alt+Z']] : []),
    ...(here && desk.focused ? [['Open this session on its own', openTile, 'Alt+Shift+Z']] : []),
    ...(here ? [['Rename this desktop', () => desk.rename()]] : []),
    ...(here && desk.list().length > 1 ? [['Close this desktop', () => desk.close(here.id)]] : []),
  ];
}

// The session in focus on the desktop opens on its own, and one on its own goes back to its tile.
function openTile() {
  if (view === 'desk') return desk.focused && select(desk.focused);
  const id = selectedId;
  desk.switchTo(desk.deskOf(id));
  showDesk();
  desk.focus(id);
}

function goToDesk(index) {
  const target = desk.list()[index];
  if (!target) return;
  desk.switchTo(target.id);
  showDesk();
}

function showDesk() {
  if (leaving(showDesk)) showView('desk');
}

// The shortcut opens the desktop last on screen and, once there, goes to the next one, or to the one before; a key held
// down does not go on.
function cycleDesks(held, step) {
  if (view !== 'desk') showDesk();
  else if (!held) goToDesk(nextDeskIndex(desk.list(), step));
}
$('open-desk').onclick = showDesk;

function searchConversations(query) {
  openSearch($('palette-dialog'), {
    query, onPick: pick,
    titleOf: (id) => { const s = sessions.find((x) => x.id === id); return s ? cardTitle(s, config.actions) : null; },
  });
}

function paletteItems() {
  const here = view === 'session' && sessions.some((s) => s.id === selectedId);
  const listed = numbered();
  return [
    ...(here ? [...tabsOf(selectedId).filter((t) => t.id !== tabOf(selectedId)).map((t) => ({ label: `Show ${t.id}`, run: () => showTab(t.id) })), ...detail.commands()].map((c) => ({ group: 'This session', ...c })) : []),
    ...[...listed, ...sessions.filter((s) => !listed.includes(s))].filter((s) => !here || s.id !== selectedId).map((s) => {
      const at = listed.indexOf(s);
      return { group: 'Session', label: cardTitle(s, config.actions), detail: `${s.parked ? `parked: ${s.parked.reason}` : s.state}, ${s.actualCwd ?? s.cwd}`, hint: at >= 0 && at < 9 && withKeys(`Alt+${at + 1}`), run: () => pick(s.id) };
    }),
    ...(inboxSnapshot?.items ?? []).map((item) => ({
      group: 'Inbox', typedOnly: true, label: `${itemKey(item)} ${item.title}`, detail: `${item.repo}, ${{ mine: 'mine', issue: 'assigned issue' }[item.kind] ?? (item.assigned ? 'assigned' : 'review requested')}`,
      run: () => { showInbox(); inbox.reveal(item); },
    })),
    ...keyOnlyActions(config.actions).map((a) => ({ group: 'Launch', label: a.label || a.id, run: () => openNew(a) })),
    ...[
      ['New session', 'Alt+N', () => openNew()], ['Open the inbox', 'Alt+I', showInbox], ['Open the board', null, showBoard], ['Open the repositories', null, showRepositories], ...(timelineOn() ? [['Open the timeline', null, showTimeline]] : []), ['Open the desktop', 'Alt+M', showDesk], ['Go to the next session waiting or done', 'Alt+J', () => goToWaiting()],
      ['Search the conversations', null, () => searchConversations('')], ['Open the phone page in a window', null, () => window.open('/phone', 'foreman-phone', 'popup,width=420,height=800')], ['Open settings', 'Alt+,', () => showView('settings')], ['Show the tour', null, showTour], ...(installed() ? [] : [['Install foreman as an app', null, installApp]]), ['Check for updates', null, () => api('POST', '/api/update/check').then((next) => { update = next; renderPills(); settings.setUpdate(update); if (update.available) offerUpdate(); else if (update.problem) showError(update.problem); else toaster.show({ title: `foreman ${update.current} is the latest version` }); })], ...(WHOLE.has(view) ? [] : [['Collapse or expand the sidebar', 'Alt+S', () => $('sidebar-toggle').click()]]),
      ...(canFocus() ? [[inFocus() ? 'Leave focus' : 'Focus: hide the header and the sidebar', 'Alt+Shift+S', () => setFocus(!focusOn)]] : []),
      ['Quit foreman (sessions keep running)', null, () => quitForeman(false)], ['Quit foreman and end every session', null, () => quitForeman(true)],
    ].map(([label, hint, run]) => ({ group: 'Command', label, hint, run })),
    ...desk.list().filter((d) => !(view === 'desk' && d.current)).map((d) => ({ group: 'Desktop', label: `Go to desktop: ${d.name}`, hint: d.index < 9 && withKeys(`Ctrl+Alt+${d.index + 1}`), run: () => goToDesk(d.index) })),
    ...deskCommands().map(([label, run, keys]) => ({ group: 'Desktop', label, hint: keys && withKeys(keys), run })),
    ...config.schedules.map((s) => ({
      group: 'Command', label: `Run schedule: ${s.label}`, detail: s.enabled ? '' : 'disabled', run: guard(() => api('POST', `/api/schedules/${s.id}/run`, {})),
    })),
  ];
}

// ---- keyboard ----------------------------------------------------------------------------------------------------

const typing = (node) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName);
const inField = (node) => typing(node) && !node.closest('.tile, #term-host');

// Focus has a key only where there is something to focus on; anywhere else it is the page's.
function takesKey({ action }, target) {
  if (action === 'focus') return canFocus();
  // Alt with an arrow opens a drop-down or a time, and moves through a text on a Mac.
  if (action === 'neighbor') return !inField(target);
  return !action.endsWith('-tile') || takesTileKey(action, target);
}

// Only a desktop has tiles, and only a session on one has a tile to go back to: anywhere else their keys are the
// terminal's. A name being typed keeps the keyboard too.
function takesTileKey(action, target) {
  const goesBack = action === 'open-tile' && view === 'session' && desk.deskOf(selectedId) !== null;
  return (view === 'desk' || goesBack) && !inField(target);
}

// Captured before the terminal sees the key, so Alt+digit never reaches claude as an escape sequence.
document.addEventListener('keydown', (ev) => {
  if (document.querySelector('dialog[open]')) return;
  const shortcut = shortcutOf(ev);
  const step = shortcut?.back ? -1 : 1;
  if (shortcut && takesKey(shortcut, ev.target)) {
    ev.preventDefault();
    ev.stopPropagation();
    if (shortcut.action === 'sidebar') { if (!WHOLE.has(view)) $('sidebar-toggle').click(); }
    else if (shortcut.action === 'focus') { if (!ev.repeat) setFocus(!focusOn); }
    else if (shortcut.action === 'inbox') showInbox();
    else if (shortcut.action === 'settings') toggleSettings();
    else if (shortcut.action === 'new') openNew();
    else if (shortcut.action === 'next-waiting') goToWaiting();
    else if (shortcut.action === 'neighbor') { if (!ev.repeat) goToNeighbor(step); }
    else if (shortcut.action === 'desk') cycleDesks(ev.repeat, step);
    else if (shortcut.action === 'next-tile') { if (!ev.repeat) desk.next(step); }
    else if (shortcut.action === 'large-tile') { if (!ev.repeat && desk.isLarge !== null) desk.resize(); }
    else if (shortcut.action === 'open-tile') { if (!ev.repeat) openTile(); }
    else if (shortcut.action === 'desktop') goToDesk(shortcut.index);
    else if (shortcut.action === 'palette') openPalette($('palette-dialog'), paletteItems(), { onSearch: searchConversations });
    else {
      const target = numbered()[shortcut.index];
      if (target) pick(target.id);
    }
  } else if (viewsMenu.matches(':popover-open')) {
    // Its own keys: the view behind it takes none.
  } else if (view === 'inbox' && !typing(ev.target) && inbox.key(ev)) {
    ev.preventDefault();
  } else if (view === 'board' && !typing(ev.target) && board.key(ev)) {
    ev.preventDefault();
  } else if (view === 'session' && tabOf(selectedId) === 'changes' && !typing(ev.target) && changes.key(ev)) {
    ev.preventDefault();
  } else if (view === 'session' && tabOf(selectedId) === 'images' && !typing(ev.target) && images.key(ev)) {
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
// Installed as an app, a link to foreman opened from elsewhere, a notification's for one, brings this window forward
// instead of opening another (launch_handler in the manifest), and arrives here.
window.launchQueue?.setConsumer((params) => {
  const hash = params.targetURL && new URL(params.targetURL).hash;
  if (hash?.startsWith('#session=')) {
    history.replaceState(null, '', hash);
    openFromLink();
  }
});

// The server asks one page, the one used last among those allowed to, to tell that a session waits: shown by this window
// it reads as foreman, and a click opens the session. A window in front of you shows nothing, since you see it already.
const canNotify = () => 'Notification' in window && Notification.permission === 'granted';
const reportPage = (active) => send({ type: 'page', canNotify: canNotify(), active });
const NOTIFY_TITLE_MAX = 80;
function notifyHere({ id, title, asks }) {
  if (document.hasFocus()) return;
  const note = new Notification(`${title.slice(0, NOTIFY_TITLE_MAX)} needs you`, { body: asks ?? 'It waits for your answer in the terminal.', tag: id, icon: '/icon-192.png' });
  note.onclick = () => {
    window.focus();
    note.close();
    select(id);
  };
}
// What is about my own pull requests stays on the page until I deal with it.
const showMessage = (message) => (message.prs ? ownNews.add(message.prs) : toaster.show(message));
// One that is not about a session, such as little usage left: a window in front of you says it itself.
function noticeHere({ title, body, url, prs }) {
  if (prs) ownNews.add(prs);
  if (document.hasFocus()) return prs ? undefined : toaster.show({ title, body });
  const note = new Notification(title, { body, icon: '/icon-192.png' });
  note.onclick = () => {
    window.focus();
    note.close();
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
    ownNews.remove([url]);
  };
  return undefined;
}
addEventListener('focus', () => { reportPage(true); readHere(); });

// The server this page loaded from. One with another id is a newer start, after an update or a crash: its page is loaded
// again, unless Settings holds changes not saved yet. While no server answers, the page says so.
let boot = null;
let stopped = null;
const STOPPED_AFTER_MS = 1500;
// How the server closes a page whose key it does not take; the page loaded again asks to be unlocked.
const LOCKED = 4401;

function connect() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.onopen = () => {
    send({ type: 'key', key: savedKey() });
    clearTimeout(stopped);
    stopped = null;
    $('offline').hidden = true;
    reportPage(document.hasFocus());
    if (view === 'desk') desk.show();
    else if (selectedId) select(selectedId);
  };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'notify') {
      notifyHere(msg);
    } else if (msg.type === 'notice') {
      noticeHere(msg);
    } else if (msg.type === 'hello') {
      if (boot && msg.boot !== boot && !settings.isDirty()) location.reload();
      boot = msg.boot;
    } else if (msg.type === 'sessions') {
      const before = sessions;
      sessions = msg.sessions;
      // Settings may remove a session that ended cleanly; one on screen then goes as a Dismiss would.
      if (view === 'session' && before.some((s) => s.id === selectedId) && !sessions.some((s) => s.id === selectedId)) showHome();
      seen.keepOnly(sessions);
      desk.keepOnly(sessions);
      const heard = soundEvent(before, sessions);
      if (heard && config.notifications?.sound) playSound(config.notifications[`${heard}Sound`], DEFAULT_SOUNDS[`${heard}Sound`]);
      if (sessions.find((s) => s.id === attachedId)?.state === 'ended') attachedId = null;
      const was = before.find((s) => s.id === selectedId)?.state;
      if (view === 'session' && was === 'working' && tabOf(selectedId) === 'changes' && sessions.find((s) => s.id === selectedId)?.state !== 'working') changes.refresh();
      // A turn may have left a commit, a branch or a worktree.
      if (view === 'repositories' && before.some((s) => s.state === 'working' && sessions.find((x) => x.id === s.id)?.state !== 'working')) repositories.load();
      timeline.changed();
      openFromLink();
      renderAll();
    } else if (msg.type === 'inbox') {
      inboxSnapshot = msg;
      renderAll();
    } else if (msg.type === 'auto-review') {
      autoReviewStatus = msg;
      renderAll();
    } else if (msg.type === 'schedules') {
      settings.refreshSchedules().catch((err) => showError(err.message));
    } else if (msg.type === 'phone-access') {
      settings.refreshPhone();
    } else if (msg.type === 'toast') {
      showMessage(msg);
    } else if (msg.id && view === 'desk') {
      desk.receive(msg);
    } else if (msg.id && msg.id === term.id) {
      if (msg.type === 'exit' || msg.type === 'problem') attachedId = null;
      term.receive(msg);
    }
  };
  socket.onclose = ({ code }) => {
    if (code === LOCKED) {
      location.reload();
      return;
    }
    stopped ??= setTimeout(() => {
      $('offline').hidden = false;
      badge = null;
      navigator.clearAppBadge?.()?.catch(() => {});
    }, STOPPED_AFTER_MS);
    setTimeout(connect, 1000);
  };
}

// Keeps foreman's own page for when the server does not answer, so the app opens to it instead of the browser's error.
navigator.serviceWorker?.register('/sw.js').catch(() => {});

connect();
usageMeter.start();
startTokenMeter({
  onTokens: (next) => {
    if (JSON.stringify(next) === JSON.stringify(tokens)) return;
    tokens = next;
    renderAll();
  },
  isVisible: () => document.visibilityState === 'visible',
}).refresh();
const linked = location.hash.startsWith('#session=');
Promise.all([settings.load(), checkHooks().catch(() => {})]).then(([loaded]) => { config = loaded; setTheme(loaded.theme); applyTerminal(loaded.terminal); applyShortcuts(loaded.shortcuts); applyTimeline(); renderAll(); readUpdate();
  if (!linked && tourSeen() < TOUR_VERSION) showTour(tourSeen() > 0);
}).catch((err) => showError(err.message));
if (WHOLE.has(localStorage.getItem(HOME_KEY))) showHome();
else renderAll();
