import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyActivity, isMyPrompt } from './activity.js';
import { applyExit, applyHookEvent, conversationsOf, followConversation, transcriptOf } from './state.js';
import { stamp } from '../stamp.js';
import { DEFAULT_ACCOUNT, launchAccount } from '../accounts.js';
import { launchPlan } from './actions.js';
import { cleanLaunchOptions, newSessionArgs, resumeArgs, sessionEnv } from './launch.js';
import { excludeWorktrees, freeWorktree, isCheckout } from './worktrees.js';

const PROMPT_MAX = 2000;
const TITLE_PROMPT_MAX = 60;
const NAME_MAX = 80;
const REASON_MAX = 200;
// Claude's SessionEnd hook ends a session before its process has exited, so a resume waits this long for the old one.
const EXIT_WAIT_MS = 5000;
const EXIT_POLL_MS = 100;
const EXTERNAL_ID = /^[\w-]{1,64}$/;
const SAY_MAX = 20_000;
// Between a message and its Enter: enough for a permission that comes up meanwhile to be heard of.
const ENTER_DELAY_MS = 150;

const fail = (status, message, more) => Object.assign(new Error(message), { status, ...more });

const isDim = (n) => Number.isInteger(n) && n > 0 && n <= 1000;
// The page's size travels with the request: a resize sent before the pty exists is lost, and claude draws its first
// screen at whatever size it starts with.
const sizeOf = ({ cols, rows } = {}) => (isDim(cols) && isDim(rows) ? { cols, rows } : { cols: 120, rows: 30 });

function existingDirectory(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) throw fail(400, 'cwd is required');
  const resolved = path.resolve(cwd.trim());
  let ok = false;
  try {
    ok = fs.statSync(resolved).isDirectory();
  } catch {
    // reported below
  }
  if (!ok) throw fail(400, `cwd is not an existing directory: ${resolved}`);
  return resolved;
}

// undefined means no name; an empty string clears one.
function cleanName(name) {
  if (name === undefined) return undefined;
  if (typeof name !== 'string') throw fail(400, 'name must be text');
  const trimmed = name.trim();
  if (trimmed.length > NAME_MAX) throw fail(400, `name must be at most ${NAME_MAX} characters`);
  return trimmed;
}

// What a launch asked for itself; undefined when it did not say, which leaves it to the action.
function ownOptions(options) {
  if (options === undefined) return undefined;
  if (options === null || typeof options !== 'object' || Array.isArray(options)) throw fail(400, 'options must be an object');
  return cleanLaunchOptions(options, 'options.');
}

// A transcript is written by claude, not typed here, so it is made one line and cut instead of refused.
const transcriptTitle = (text) => (typeof text === 'string' ? text.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, NAME_MAX) : '');

// The repository a session works in, which groups it with the others there. A session started here runs where it was
// told. One started outside may be in a worktree of claude's or a folder deeper in the repository, so it is walked up to
// the nearest checkout, short of the home folder, which may hold a repository of dotfiles. realpath gives one spelling to
// one folder, on Windows its real case.
const WORKTREE_TAIL = /[\\/]\.claude[\\/]worktrees[\\/][^\\/]+(?:[\\/].*)?$/;
const workspaces = new Map();

const realPath = (dir) => {
  try {
    return fs.realpathSync.native(dir);
  } catch {
    return dir;
  }
};

function checkoutAbove(cwd) {
  const start = cwd.replace(WORKTREE_TAIL, '');
  const home = path.resolve(os.homedir());
  for (let dir = start; dir !== home && path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
  }
  return start;
}

function workspaceOf(s) {
  const key = `${s.external ? 'outside' : 'own'}:${s.cwd}`;
  if (!workspaces.has(key)) workspaces.set(key, realPath(s.external ? checkoutAbove(s.cwd) : s.cwd));
  return workspaces.get(key);
}

const isLive = (s) => s.state !== 'ended';
// A session that did its turn, or that I interrupted: nothing runs in it. One an error stopped still has its turn to do.
const isAtRest = (s) => s.state === 'idle' && (!s.stopped || s.stopped.why === 'interrupted');
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

// The conversation a resume goes back to: the one the session was in, after a /clear or a /resume, while claude still has
// it, and the one it was started with otherwise.
function lastConversation(s) {
  if (!s.conversation || !s.transcript) return s.id;
  return fs.existsSync(transcriptOf(s, s.conversation)) ? s.conversation : s.id;
}

const withoutEnd = ({ endedAt, exitCode, waitingSince, parked, background, stopped, killed, cutShort, conversation, inner, leftBy, finishedAt, ...rest }) => rest;

export function createSessionManager({ registry, getHost, getConfig, port, env, resolveClaude, newId, now, onChange, onWaiting = () => {}, running = async () => null, exitWait = EXIT_WAIT_MS, onDismissed = () => {}, onStep = () => {}, isAsking = () => false, enterDelay = ENTER_DELAY_MS }) {
  // Sessions started outside foreman, known only by their hooks and only while they live.
  const outside = new Map();
  const find = (id) => registry.get(id) ?? outside.get(id);
  function titleOf(s) {
    if (s.name) return s.name;
    if (s.action) return `${s.action}${s.key ? ` #${s.key}` : ''}: ${s.repo}`;
    if (s.aiTitle) return s.aiTitle;
    return s.prompt ? `${path.basename(s.cwd)}: ${s.prompt.slice(0, TITLE_PROMPT_MAX)}` : path.basename(s.cwd);
  }
  // A session keeps the folder of its account, so it goes on there whatever Settings says since; its name is today's. One
  // that kept the folder foreman was started with has no name: with accounts to tell apart, it says the folder's.
  function accountOf(s) {
    const accounts = getConfig().accounts ?? [];
    return accounts.find((a) => samePath(a.folder, s.claudeDir))?.name ?? s.account ?? (accounts.length ? path.basename(s.claudeDir) : undefined);
  }
  const view = (s) => ({ ...s, title: titleOf(s), workspace: workspaceOf(s), ...(s.claudeDir && { account: accountOf(s) }) });

  // The options of a launch in dir with the account it runs with, which is that of the repository when they name none.
  function withFolder({ account: name, ...options } = {}, dir) {
    const account = launchAccount(getConfig().accounts, name, dir);
    if (name && name !== DEFAULT_ACCOUNT && !account) throw fail(400, `unknown account: ${name}`);
    return { ...options, ...(account && { account: account.name, claudeDir: account.folder }) };
  }

  // With no accounts in Settings a session runs in the folder foreman was started with, if any. It is kept too: once there
  // is an account that folder is no longer passed on, and Resume would look for the conversation in ~/.claude.
  function inheritedFolder() {
    const dir = env.CLAUDE_CONFIG_DIR;
    return !getConfig().accounts?.length && dir && path.isAbsolute(dir) ? { claudeDir: dir } : {};
  }

  function patch(id, fields) {
    if (!fields) return false;
    const before = find(id);
    const next = { ...before, ...fields };
    if (!isLive(next)) delete next.parked;
    if (!next.external) {
      registry.put(next);
      onStep(before, view(next));
    } else if (isLive(next)) outside.set(id, next);
    else outside.delete(id);
    onChange();
    return true;
  }

  // My next prompt, or a new wait, means the reason it was parked for is over.
  function apply(event) {
    const session = find(event.session);
    if (!isLive(session)) return;
    const fields = applyHookEvent(session, event, now());
    const activity = applyActivity(session.activity, event, now());
    const unpark = session.parked && (fields?.state === 'waiting' || (event.event === 'UserPromptSubmit' && isMyPrompt(event.prompt)));
    // Mine again: what I ask it now is not on its pull request.
    const reopen = session.finishedAt && event.event === 'UserPromptSubmit' && isMyPrompt(event.prompt);
    if (fields || activity || unpark || reopen) patch(session.id, { ...fields, ...(activity && { activity }), ...(unpark && { parked: null }), ...(reopen && { finishedAt: null }) });
    if (fields?.state === 'waiting' && find(session.id)) onWaiting(view(find(session.id)));
  }

  // One foreman knows from its own launches is not listed twice when it is resumed in another terminal, by its own id or
  // by that of the conversation it moved to.
  function hookOutside(event) {
    const { session: id, cwd } = event;
    if (!getConfig().showExternalSessions || registry.get(id)) return true;
    if (!EXTERNAL_ID.test(id) || typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
    if (!outside.has(id)) {
      if (event.event === 'SessionEnd' || registry.all().some((s) => s.conversation === id)) return true;
      outside.set(id, { id, external: true, cwd, state: 'idle', createdAt: new Date(now()).toISOString() });
      onChange();
    }
    apply(event);
    return true;
  }

  async function untilExited(id) {
    const host = await getHost();
    for (let waited = 0; (await host.list()).some((p) => p.id === id && p.alive); waited += EXIT_POLL_MS) {
      if (waited >= exitWait) throw fail(409, 'the session is still stopping; try again in a moment');
      await new Promise((resolve) => { setTimeout(resolve, EXIT_POLL_MS); });
    }
  }

  async function launch(session, args, size, cwd = session.cwd) {
    const file = resolveClaude();
    if (!file) throw fail(400, 'claude was not found on PATH');
    const host = await getHost();
    await host.spawn({ id: session.id, file, args, cwd, env: sessionEnv(env, session.id, port, { claudeDir: session.claudeDir, accounts: getConfig().accounts }), ...sizeOf(size) });
  }

  async function start({ id = newId(), cwd, prompt, size, extra }) {
    const resolved = existingDirectory(cwd);
    let args;
    try {
      args = newSessionArgs(id, prompt, extra?.worktree, extra);
    } catch (err) {
      throw fail(400, err.message);
    }
    if (extra?.worktree) excludeWorktrees(resolved);
    const text = typeof prompt === 'string' ? prompt.trim().slice(0, PROMPT_MAX) : '';
    const session = { id, cwd: resolved, ...(text && { prompt: text }), ...inheritedFolder(), ...extra, state: 'starting', createdAt: new Date(now()).toISOString() };
    // Registered before the spawn: claude's first hook can arrive before the spawn is acknowledged.
    registry.put(session);
    try {
      await launch(session, args, size);
    } catch (err) {
      registry.remove(id);
      throw err;
    }
    // Told with the time it began: claude's first hooks may have come before this.
    onStep(null, view(session), Date.parse(session.createdAt));
    onChange();
    return view(session);
  }

  const liveIn = (dir) => registry.all().filter((s) => isLive(s) && samePath(s.cwd, dir));

  function newWorktree(dir, name) {
    if (!isCheckout(dir)) throw fail(400, `a worktree needs a git repository: ${dir}`);
    return freeWorktree(dir, name, liveIn(dir).map((s) => s.worktree));
  }

  // One checkout holds one working session: an action without a worktree waits until the repo is free. The refusal names
  // the session in the way, and whether a worktree could go around it. For auto-review, one left open after the same work
  // is not in the way: the new session gets a worktree of its own next to it.
  async function launchPlanned(plan, repo, size, name, options = cleanLaunchOptions(plan.action), auto = false) {
    const resolved = existingDirectory(plan.action.cwd ?? repo);
    const chosen = withFolder(options, resolved);
    const here = liveIn(resolved);
    const holder = here.find((s) => !s.worktree);
    const sameWork = here.filter((s) => s.action === plan.action.id && s.key === plan.key);
    const beside = auto && sameWork.length > 0 && sameWork.every(isAtRest);
    const worktree = plan.worktree && (!plan.action.isolated || beside) ? newWorktree(resolved, plan.worktree) : plan.worktree;
    if (!worktree && holder) throw fail(409, `${resolved} already has a live session`, { session: holder.id, worktree: isCheckout(resolved) });
    const same = here.find((s) => s.worktree && s.worktree === worktree);
    if (same) throw fail(409, `worktree ${worktree} is already in use by a live session`, { session: same.id });
    return start({
      cwd: resolved, prompt: plan.prompt, size,
      extra: { ...(name && { name }), action: plan.action.id, key: plan.key, repo: plan.repo ?? path.basename(resolved), ...(worktree && { worktree }), ...(auto && { auto }), ...chosen },
    });
  }

  // What is sent goes to the terminal as if typed there, so it must not land in a dialog, whose Enter would answer it.
  function listening(id) {
    const session = find(id);
    if (!session) throw fail(404, 'unknown session');
    if (session.external) throw fail(409, 'this session was started outside foreman: write to it in its own terminal');
    if (!isLive(session)) throw fail(409, 'session has ended');
    if (session.state === 'starting') throw fail(409, 'the session is still starting');
    if (session.state === 'waiting' || isAsking(id)) throw fail(409, 'the session waits for an answer: give it first');
  }

  return {
    list: () => [...registry.all(), ...(getConfig().showExternalSessions ? outside.values() : [])].map(view),

    async create({ cwd, prompt, name, worktree, options, cols, rows }) {
      const clean = cleanName(name);
      const chosen = withFolder(ownOptions(options), existingDirectory(cwd));
      const id = newId();
      const own = worktree === true && newWorktree(existingDirectory(cwd), `session-${id.slice(0, 8)}`);
      return start({ id, cwd, prompt, size: { cols, rows }, extra: { ...(clean && { name: clean }), ...(own && { worktree: own }), ...chosen } });
    },

    // With neither an item nor a key only a prompt without placeholders can run; it is stamped like a scheduled launch.
    async launchAction({ action, item, key, repo, name, worktree, options, cols, rows }, { auto } = {}) {
      const clean = cleanName(name);
      const chosen = ownOptions(options);
      const suffix = item === undefined && key === undefined ? stamp(new Date(now())) : undefined;
      return launchPlanned(launchPlan({ actions: getConfig().actions, action, item, key, suffix, inWorktree: worktree === true }), repo, { cols, rows }, clean, chosen, auto);
    },

    async launchScheduled({ action, repo }) {
      return launchPlanned(launchPlan({ actions: getConfig().actions, action, suffix: stamp(new Date(now())) }), repo);
    },

    async resume(id, size) {
      const session = registry.get(id);
      if (!session) throw fail(404, 'unknown session');
      if (session.state !== 'ended') throw fail(409, 'session is still running');
      const cwd = existingDirectory(session.cwd);
      const conversation = lastConversation(session);
      const next = { ...withoutEnd(session), ...(conversation !== id && { conversation }), cwd, state: 'starting' };
      // claude finds a conversation by the directory it ran in, so a worktree session resumes there while it still exists.
      let runIn = cwd;
      if (session.actualCwd) {
        try {
          runIn = existingDirectory(session.actualCwd);
        } catch {
          // gone: the original folder is the best that is left
        }
      }
      await untilExited(id);
      const began = now();
      // Stored before the spawn for the same reason as in create.
      registry.put(next);
      try {
        await launch(next, resumeArgs(conversation, session), size, runIn);
      } catch (err) {
        registry.put(session);
        throw err;
      }
      onStep(session, view(next), began);
      onChange();
      return view(next);
    },

    async rename(id, name) {
      if (!find(id)) throw fail(404, 'unknown session');
      const clean = cleanName(name);
      if (clean === undefined) throw fail(400, 'name must be text');
      patch(id, { name: clean || undefined });
    },

    // A /rename typed in the session names it here too, but only once: a name given here afterwards is not undone until
    // the next /rename. claudeName remembers the last one taken.
    adoptTitles(id, { customTitle, aiTitle }) {
      const session = find(id);
      if (!session) return;
      const custom = transcriptTitle(customTitle);
      const ai = transcriptTitle(aiTitle);
      const fields = {
        ...(custom && custom !== session.claudeName && { name: custom, claudeName: custom }),
        ...(ai && ai !== session.aiTitle && { aiTitle: ai }),
      };
      if (Object.keys(fields).length) patch(id, fields);
    },

    // Pasted, so its line breaks do not send it halfway, and then sent with an Enter of its own. A paste does nothing in a
    // dialog, so one that opened in between keeps the Enter from being pressed.
    async say(id, text) {
      if (typeof text !== 'string') throw fail(400, 'a message is required');
      const message = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').trim();
      if (!message || message.length > SAY_MAX) throw fail(400, `a message takes 1 to ${SAY_MAX} characters`);
      listening(id);
      const host = await getHost();
      host.input(id, `\x1b[200~${message}\x1b[201~`);
      await new Promise((resolve) => { setTimeout(resolve, enterDelay); });
      listening(id);
      host.input(id, '\r');
    },

    // Whether an event is of the conversation the session is in, and not of a claude run inside it.
    isCurrent(id, conversation) {
      const session = registry.get(id);
      return Boolean(session) && isLive(session) && (session.conversation === undefined ? session.id : session.conversation) === conversation;
    },

    // Answered from a phone, which no hook tells.
    answered(id) {
      if (registry.get(id)?.state === 'waiting') patch(id, { state: 'working', waitingSince: null });
    },

    // A kill I asked for ends the session as cleanly as exit does, for Settings to remove it; one for Restart does not,
    // since the session comes straight back.
    async kill(id, { restart = false } = {}) {
      const session = registry.get(id);
      if (!session) throw fail(404, 'unknown session');
      if (!restart && isLive(session)) patch(id, { killed: true });
      (await getHost()).kill(id);
    },

    // Its work is done and its result is somewhere else than in the session, such as on the pull request. Only the session
    // itself can tell: a turn also ends with a question, or with something only I should read.
    finish(id) {
      const session = registry.get(id);
      if (!session) throw fail(404, 'unknown session');
      if (!isLive(session)) throw fail(409, 'session has ended');
      patch(id, { finishedAt: new Date(now()).toISOString() });
    },

    // Settings may close the reviews auto-review started, some minutes after the turn that finished them. One that stopped
    // short of the end of that turn, waits for me or is parked stays.
    async closeFinished() {
      const minutes = getConfig().autoReview?.closeFinished ?? null;
      if (minutes === null) return;
      const due = registry.all().filter((s) => s.auto && s.finishedAt && s.state === 'idle' && !s.stopped && !s.parked
        && s.lastAnsweredAt >= s.finishedAt && Date.parse(s.lastAnsweredAt) + minutes * 60_000 <= now());
      for (const s of due) await this.kill(s.id);
    },

    // Forgets an ended session here and its exited terminal in the pty-host, which drops a dead pty on kill.
    async dismiss(id) {
      const session = registry.get(id);
      if (!session) throw fail(404, 'unknown session');
      if (isLive(session)) throw fail(409, 'session is still running');
      const host = await getHost();
      // Asked while the session is still listed: that is how the folder of an account no longer in Settings is known.
      const open = await running();
      if ((await host.list()).some((p) => p.id === id && !p.alive)) host.kill(id);
      registry.remove(id);
      onChange();
      // What claude kept of each of its conversations goes, but not of one another session is or was in too, nor of one
      // open in another terminal, which may not be listed. With no way to tell what is open, all of it stays.
      if (!open) return;
      const inUse = new Set([...open, ...[...registry.all(), ...outside.values()].flatMap(conversationsOf)]);
      for (const conversation of conversationsOf(session)) if (!inUse.has(conversation)) onDismissed(conversation);
    },

    hook(event) {
      if (event.external === true) return hookOutside(event);
      const session = registry.get(event.session);
      if (!session) return false;
      if (!isLive(session)) return true;
      const followed = followConversation(session, event);
      if (!followed) return true;
      if ('conversation' in followed) patch(session.id, followed);
      if (followed.conversation !== null) apply(event);
      return true;
    },

    park(id, reason) {
      const session = find(id);
      if (!session) throw fail(404, 'unknown session');
      if (!isLive(session)) throw fail(409, 'session has ended');
      const text = typeof reason === 'string' ? reason.trim() : '';
      if (!text || text.length > REASON_MAX) throw fail(400, `a reason is required, up to ${REASON_MAX} characters`);
      patch(id, { parked: { reason: text, at: new Date(now()).toISOString() } });
    },

    unpark(id) {
      if (!find(id)) throw fail(404, 'unknown session');
      patch(id, { parked: null });
    },

    // A session outside foreman that was killed never says goodbye, so its process is looked for.
    async pruneOutside() {
      if (!outside.size) return;
      const known = [...outside.keys()];
      const alive = await running();
      for (const id of alive ? known : []) if (!alive.has(id) && outside.delete(id)) onChange();
    },

    exited(id, code) {
      const session = registry.get(id);
      if (session) patch(id, applyExit(session, code, now()));
      if (getConfig().dismissEnded === 0) this.sweepEnded();
    },

    // Settings may forget a session that ended cleanly, with exit or a Kill, at once or some minutes after; one that failed
    // by itself stays, to be read.
    async sweepEnded() {
      const minutes = getConfig().dismissEnded;
      if (minutes === null || minutes === undefined) return;
      const due = registry.all().filter((s) => s.state === 'ended' && (s.exitCode === 0 || s.killed) && Date.parse(s.endedAt) + minutes * 60_000 <= now());
      for (const s of due) await this.dismiss(s.id).catch(() => {});
    },

    // After a server restart the pty-host is the truth about which sessions still run.
    async reconcile() {
      // Only sessions known before the host was asked: one created meanwhile is missing from its answer, not dead.
      const known = new Set(registry.all().map((s) => s.id));
      const byId = new Map((await (await getHost()).list()).map((p) => [p.id, p]));
      for (const session of registry.all()) {
        if (!known.has(session.id)) continue;
        const pty = byId.get(session.id);
        if (pty?.alive) continue;
        // A pty the host never heard of went with it: the computer restarted, or the host was stopped.
        const ended = applyExit(session, pty?.exitCode, now());
        patch(session.id, ended && !pty ? { ...ended, cutShort: true } : ended);
      }
    },

    // The pty-host no longer knows a session it ran, which a restart of the host does to all of them.
    lost(id) {
      const session = registry.get(id);
      const ended = session && applyExit(session, null, now());
      if (ended) patch(id, { ...ended, cutShort: true });
    },

    // The sessions a restart ended, resumed one after the other; each says how it went.
    async resumeCut(size) {
      const results = [];
      for (const s of registry.all().filter((x) => x.state === 'ended' && x.cutShort)) {
        try {
          await this.resume(s.id, size);
          results.push({ id: s.id, resumed: true });
        } catch (err) {
          results.push({ id: s.id, resumed: false, error: err.message });
        }
      }
      return results;
    },

    forgetCut() {
      for (const s of registry.all().filter((x) => x.cutShort)) patch(s.id, { cutShort: null });
    },
  };
}
