import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { accountEnv, accountName, defaultClaudeDir, processDirs, settingsFileOf } from '../accounts.js';
import { autostartState } from '../autostart.js';
import { openBrowser } from '../browser.js';
import { hookCommand, installHooksFiles } from '../hook-settings.js';
import { ensurePageKey, ensureToken, foremanHome, hostPipe, keepPrivate, keyHeader, serverPort } from '../paths.js';
import { hookEntry, hookSignature, isBinary, packageManager, publicDir, vendor, version } from '../runtime.js';
import { createUpdateWatch } from './updates.js';
import { createAccess } from './access.js';
import { createApp } from './app.js';
import { createAutoReview } from './auto-review.js';
import { createChanges } from './changes.js';
import { createClaudeImages } from './claude-images.js';
import { isAlive, runningFolders, runningSessions } from './claude-processes.js';
import { createConfigStore } from './config.js';
import { createConversations } from './conversation.js';
import { createDevices } from './devices.js';
import { allHooksFacts, createDoctor } from './doctor.js';
import { createFavorites } from './favorites.js';
import { createHostLink } from './host-link.js';
import { createRunner } from './inbox/exec.js';
import { createInbox } from './inbox/index.js';
import { createProviderSet } from './inbox/providers.js';
import { createRenamed } from './inbox/renamed.js';
import { createHeld } from './inbox/held.js';
import { createSnoozed } from './inbox/snoozed.js';
import { createMacNotifier } from './mac-notifier.js';
import { createOwnNews } from './own-news.js';
import { createNotifier } from './notify.js';
import { createPermissions } from './permissions.js';
import { createPhoneAccess } from './phone-access.js';
import { createRegistry } from './registry.js';
import { createRepositories } from './repositories.js';
import { createRepoIndex } from './repos.js';
import { CONSOLE_CLEANUP_MS, createConsoleCleanup } from './leftover-consoles.js';
import { resolveExecutable } from './resolve.js';
import { createScheduler } from './schedules.js';
import { rotateLogs } from './logs.js';
import { createLowUsage } from './low-usage.js';
import { screenLocked } from './screen.js';
import { createSessionManager } from './sessions.js';
import { createSearch } from './search.js';
import { createSkills } from './skills.js';
import { createTailscale } from './tailscale.js';
import { createTimeline } from './timeline.js';
import { createTokenMeter } from './tokens.js';
import { createUnread } from './unread.js';
import { createUsageReader } from './usage.js';
import { createWorktreeCleanup } from './worktree-cleanup.js';
import { createWorktreeInclude } from './worktree-include.js';

const PRUNE_MS = 10_000;
const LOG_CHECK_MS = 60 * 60_000;

const home = foremanHome();
const port = serverPort();
const pidFile = path.join(home, 'server.pid');
keepPrivate(home);

let app;
const configStore = createConfigStore(path.join(home, 'config.json'));
const currentConfig = () => configStore.read().config;
const repos = createRepoIndex({ getRoots: () => currentConfig().roots });
const run = createRunner();
const providers = createProviderSet({ run });
const toast = (message) => app?.broadcastToast(message);
const report = (what) => (err) => console.error(`foreman: ${what} failed: ${err.message}`);
const inbox = createInbox({
  getConfig: currentConfig,
  getProviders: () => providers.forConfig(currentConfig()),
  repos,
  snoozed: createSnoozed(path.join(home, 'snoozed.json')),
  held: createHeld(path.join(home, 'held-reviews.json')),
  findRenamed: createRenamed(path.join(home, 'project-ids.json')),
  isLocked: screenLocked,
  isNeeded: () => autoReview.isDue(),
  onChange: () => app?.broadcastInbox(),
  onRefreshed: () => {
    ownNews(inbox.snapshot());
    autoReview.evaluate().catch(report('auto-review'));
  },
  now: Date.now,
});
configStore.subscribe(() => {
  scheduler.rebuild();
  repos.invalidate();
  repos.list().then(() => app?.broadcastInbox());
  inbox.refresh();
  app?.broadcastSessions();
});
const notifier = createNotifier({
  port, isOn: () => currentConfig().notifications.system,
  mac: process.platform === 'darwin' ? createMacNotifier({ home, icon: path.join(publicDir, 'icon-512.png'), origin: `http://127.0.0.1:${port}/` }) : null,
});
// Told by a page that can notify, else by the system, with a message in the open pages; with notifications off, only there.
function tellNotice(notice) {
  if (currentConfig().notifications.system && app?.noticeInPage(notice)) return;
  toast(notice);
  notifier.tell(notice);
}
const ownNews = createOwnNews({ file: path.join(home, 'own-prs.json'), isOn: () => currentConfig().notifications.ownPrs, tell: tellNotice, report: report('keeping what was told of your pull requests') });
const timeline = createTimeline({
  dir: path.join(home, 'timeline'),
  // Settings that cannot be read say nothing of how many days to keep, and the default could delete some.
  getDays: () => {
    const { config, problem } = configStore.read();
    return problem ? undefined : config.timelineDays;
  },
});
configStore.subscribe(timeline.beat);
// Not before the port is this server's: a second foreman start ends there, and must write nothing.
const BEAT_MS = 60_000;
const claudeProcesses = () => processDirs({ accounts: currentConfig().accounts, sessions: manager.list() });
const permissions = createPermissions({ onChange: () => app?.broadcastPermissions() });
const manager = createSessionManager({
  registry: createRegistry(path.join(home, 'sessions.json')),
  getHost: () => link.get(),
  getConfig: currentConfig,
  port,
  env: process.env,
  resolveClaude: () => resolveExecutable('claude'),
  newId: randomUUID,
  now: Date.now,
  onChange: () => app?.broadcastSessions(),
  // An open page that can notify tells it, as foreman; with none, the system does.
  onWaiting: (session) => {
    if (currentConfig().notifications.system && app?.notifyInPage(session)) return;
    notifier.waiting(session);
  },
  running: () => runningSessions(claudeProcesses()),
  onStep: timeline.record,
  isAsking: permissions.isAsking,
  onDismissed: (conversation) => { if (currentConfig().cleanup.sessionTemp) claudeImages.removeConversation(conversation); },
});
const claudeImages = createClaudeImages({ getSessions: () => manager.list() });
const changes = createChanges({ getSessions: () => manager.list() });
const favorites = createFavorites(path.join(home, 'favorite-repos.json'));
const repositories = createRepositories({ getSessions: () => manager.list(), getFavorites: favorites.list, getItems: () => inbox.snapshot().items });
const worktrees = createWorktreeCleanup({ getRepos: () => repos.list(), getSessions: () => manager.list(), running: () => runningFolders(claudeProcesses()), isAlive, getConfig: currentConfig });
const tokens = createTokenMeter({ getSessions: () => manager.list(), onTitles: (id, titles) => manager.adoptTitles(id, titles) });
const settingsFile = settingsFileOf(defaultClaudeDir());
const settingsFiles = () => [settingsFile, ...currentConfig().accounts.map((a) => settingsFileOf(a.folder))];
const doctor = createDoctor({
  run: createRunner({ batchViaShell: true, timeoutMs: 15_000 }),
  resolve: resolveExecutable,
  nodeVersion: process.versions.node,
  port,
  settingsFile,
  hookScript: hookSignature,
  binary: isBinary,
  getConfig: currentConfig,
  self: true,
  autostart: autostartState,
});
const lowUsage = createLowUsage({
  getLimit: () => currentConfig().notifications.lowUsage,
  nameOf: (folder) => accountName(currentConfig().accounts, folder),
  tell: tellNotice,
});
const usage = createUsageReader({ run: createRunner({ batchViaShell: true }), envOf: (claudeDir) => accountEnv(process.env, { claudeDir, accounts: currentConfig().accounts }), onReading: lowUsage, now: Date.now });
const scheduler = createScheduler({
  getConfig: currentConfig,
  launch: (request) => manager.launchScheduled(request),
  historyFile: path.join(home, 'schedules.json'),
  logsDir: path.join(home, 'schedule-runs'),
  now: Date.now,
  toast,
  onChange: () => app?.broadcastSchedules(),
});
const autoReview = createAutoReview({
  getConfig: currentConfig,
  getItems: () => inbox.snapshot().items,
  getSessions: () => manager.list(),
  launch: (request) => manager.launchAction(request, { auto: true }),
  usage,
  toast,
  ledgerFile: path.join(home, 'auto-review.json'),
  now: Date.now,
  onChange: (status) => app?.broadcastAutoReview(status),
});
const link = createHostLink({
  pipe: hostPipe(),
  token: ensureToken(home),
  onExit: (id, code) => manager.exited(id, code),
  onGone: (id) => manager.lost(id),
});
const closeLeftoverConsoles = createConsoleCleanup({
  // Asking the link starts a pty-host that is not running, so it is asked only with a session open.
  livePids: async () => {
    if (!manager.list().some((s) => !s.external && s.state !== 'ended')) return [];
    return (await (await link.get()).list()).filter((p) => p.alive).map((p) => p.pid);
  },
  report: report('closing leftover consoles'),
});
const updates = createUpdateWatch({ current: version, binary: isBinary, manager: packageManager, exe: process.execPath, home, enabled: () => currentConfig().updates.check });
updates.start();
const phone = {
  permissions,
  access: createPhoneAccess({ file: path.join(home, 'phone-access.json'), port, tailscale: createTailscale(), onChange: () => app?.broadcastPhoneAccess() }),
  devices: createDevices({ file: path.join(home, 'devices.json') }),
  unread: createUnread(path.join(home, 'phone-read.json')),
};
const onPaired = ({ kind, name }) => tellNotice({ title: `A ${kind} was paired with foreman`, body: `${name} can now use your sessions. If it is not yours, remove it in Settings, Phone access.` });
app = createApp({ access: createAccess({ key: ensurePageKey(home), openBrowser }), manager, conversations: createConversations({ getSessions: () => manager.list() }), changes, search: createSearch({ getSessions: () => manager.list() }), worktrees, worktreeInclude: createWorktreeInclude({ getRepos: () => repos.list(), getSessions: () => manager.list() }), skills: createSkills({ dir: path.join(defaultClaudeDir(), 'skills'), getAccounts: () => currentConfig().accounts }), images: claudeImages, favorites, repositories, timeline, configStore, repos, inbox, scheduler, autoReview, usage, tokens, doctor, hooks: () => allHooksFacts(settingsFiles(), hookSignature), installHooks: () => installHooksFiles(settingsFiles(), hookCommand(hookEntry)), openHost: link.open, publicDir, vendor, home, updates, phone, onPaired, onQuit: () => shutdown() });

// A foreman already on the port is not a failure: autostart restarts a server that fails, and would keep trying.
app.server.on('error', async (err) => {
  if (err.code !== 'EADDRINUSE') {
    console.error(`foreman: ${err.message}`);
    process.exit(1);
  }
  const foreman = await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: keyHeader(home), signal: AbortSignal.timeout(2000) }).then((res) => res.ok, () => false);
  console.error(foreman ? `foreman: already running on port ${port}` : `foreman: port ${port} is already in use (set FOREMAN_PORT)`);
  process.exit(foreman ? 0 : 1);
});
app.server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(pidFile, JSON.stringify({ pid: process.pid, port }));
  console.log(`foreman listening on http://127.0.0.1:${port}`);
  timeline.beat();
  setInterval(timeline.beat, BEAT_MS).unref();
  inbox.start().catch(report('inbox'));
  scheduler.start();
  phone.access.start();
  setInterval(() => { manager.pruneOutside(); manager.sweepEnded(); manager.closeFinished().catch(report('closing finished reviews')); }, PRUNE_MS).unref();
  const keepLogsSmall = () => { if (currentConfig().cleanup.serverLogs) rotateLogs(home); };
  keepLogsSmall();
  setInterval(keepLogsSmall, LOG_CHECK_MS).unref();
  setInterval(closeLeftoverConsoles, CONSOLE_CLEANUP_MS).unref();
  manager.reconcile().catch((err) => console.error(`foreman: could not reach the pty-host: ${err.message}`));
});

const shutdown = () => {
  scheduler.stop();
  updates.stop();
  fs.rmSync(pidFile, { force: true });
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
