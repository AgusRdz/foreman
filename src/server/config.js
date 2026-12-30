import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ACCOUNT, defaultClaudeDir } from '../accounts.js';
import { expandHome } from '../paths.js';
import { isReviewAction, placeholdersOf } from './actions.js';
import { ACCOUNT_MAX, cleanLaunchOptions } from './launch.js';
import { cronProblem } from './schedules.js';
import { OWN_SOUND } from './sounds.js';
import { DARK_THEMES, LIGHT_THEMES, THEME_NAME } from './themes.js';

export const KINDS = ['github-review', 'github-mine', 'github-issue', 'gitlab-review', 'gitlab-mine', 'gitlab-issue'];

export const SOUNDS = ['nudge', 'knock', 'lantern', 'question', 'soft-bell', 'settle', 'warm-chord', 'low-pair'];

const FONT_MAX = 200;

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HOST = /^[a-z0-9][a-z0-9.-]*(:\d{1,5})?$/i;
const PROMPT_MAX = 2000;
const LABEL_MAX = 60;
const LIST_MAX = 100;
const COMMAND_MAX = 2000;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const fail = (message) => Object.assign(new Error(message), { status: 400 });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const defaultConfig = () => ({
  roots: [],
  accounts: [],
  actions: [],
  inbox: { github: { enabled: false }, gitlab: { enabled: false }, pollMinutes: 5, activeHours: null },
  schedules: [],
  autoReview: {
    enabled: false, action: null, maxParallel: 2, maxRoundsPerPr: 3, rereviewOnPush: false, closeFinished: null, usageMax5h: null, usageMax7d: null, activeHours: null,
  },
  theme: { mode: 'system', light: 'light', dark: 'dark' },
  notifications: { system: true, sound: true, waitingSound: 'nudge', doneSound: 'settle', lowUsage: null, ownPrs: true },
  terminal: { fontFamily: '', fontSize: 14, lineHeight: 1, letterSpacing: 0, fontWeight: 400, ligatures: true, writingTools: false, screenReader: false },
  showExternalSessions: true,
  desktopSessions: 4,
  dismissEnded: null,
  timelineDays: 7,
  cleanup: { sessionTemp: false, worktreeBranches: false, serverLogs: false },
  shortcuts: { controlOption: false },
  updates: { check: true },
});

function list(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw fail(`${name} must be a list`);
  if (value.length > LIST_MAX) throw fail(`${name} has more than ${LIST_MAX} entries`);
  return value;
}

function flag(value, name, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw fail(`${name} must be true or false`);
  return value;
}

function whole(value, name, fallback, min, max) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw fail(`${name} must be a whole number from ${min} to ${max}`);
  return value;
}

const absolute = (value, name) => {
  if (typeof value !== 'string' || !path.isAbsolute(value.trim())) throw fail(`${name} must be an absolute path`);
  return value.trim();
};

function validateRoots(input) {
  const roots = list(input, 'roots').map((root, i) => {
    const full = typeof root === 'string' ? expandHome(root.trim()) : '';
    if (!path.isAbsolute(full)) throw fail(`roots[${i}] must be an absolute path or start with ~`);
    return full;
  });
  return [...new Set(roots)];
}

// Other Claude accounts, each in the folder CLAUDE_CONFIG_DIR gives it. The default one is not among them: it is used by
// not naming any. repos are the folders whose repositories use the account when a launch names none.
function validateAccounts(input) {
  const names = new Set(['default']);
  const folders = new Set([defaultClaudeDir()]);
  const taken = new Set();
  return list(input.accounts, 'accounts').map((raw, i) => {
    const at = `accounts[${i}]`;
    if (!isObject(raw)) throw fail(`${at} must be an object`);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name || name.length > ACCOUNT_MAX) throw fail(`${at}.name is required, up to ${ACCOUNT_MAX} characters`);
    if (names.has(name.toLowerCase())) throw fail(name.toLowerCase() === 'default' ? `${at}.name cannot be Default, the account in ~/.claude` : `${at}.name is a duplicate: ${name}`);
    names.add(name.toLowerCase());
    const given = typeof raw.folder === 'string' ? expandHome(raw.folder.trim()) : '';
    if (!path.isAbsolute(given)) throw fail(`${at}.folder must be an absolute path or start with ~`);
    const folder = path.resolve(given);
    if (folder === defaultClaudeDir()) throw fail(`${at}.folder is that of the default account, which needs no entry`);
    if (folders.has(folder)) throw fail(`${at}.folder is a duplicate: ${folder}`);
    folders.add(folder);
    const repos = [...new Set(list(raw.repos, `${at}.repos`).map((dir, j) => {
      const full = typeof dir === 'string' ? expandHome(dir.trim()) : '';
      if (!path.isAbsolute(full)) throw fail(`${at}.repos[${j}] must be an absolute path or start with ~`);
      return path.resolve(full);
    }))];
    for (const dir of repos) {
      if (taken.has(dir)) throw fail(`${at}.repos has a folder of another account: ${dir}`);
      taken.add(dir);
    }
    return { name, folder, ...(repos.length && { repos }) };
  });
}

function validateAction(raw, i, seen, accounts) {
  const at = `actions[${i}]`;
  if (!isObject(raw)) throw fail(`${at} must be an object`);
  const { id, label, prompt, appliesTo, isolated, cwd = '' } = raw;
  if (typeof id !== 'string' || !SLUG.test(id)) throw fail(`${at}.id must be a slug of a-z, 0-9 and "-", up to 40 characters`);
  if (seen.has(id)) throw fail(`${at}.id is a duplicate: ${id}`);
  seen.add(id);
  if (typeof label !== 'string' || !label.trim() || label.trim().length > LABEL_MAX) throw fail(`${at}.label is required, up to ${LABEL_MAX} characters`);
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > PROMPT_MAX) throw fail(`${at}.prompt is required, up to ${PROMPT_MAX} characters`);
  if (prompt.trim().startsWith('-')) throw fail(`${at}.prompt must not start with "-": claude would read it as a flag`);
  const unknown = placeholdersOf(prompt).find((name) => !['key', 'url', 'repo', 'title'].includes(name));
  if (unknown) throw fail(`${at}.prompt has an unknown placeholder {${unknown}}; use {key}, {url}, {repo} or {title}`);
  if (!Array.isArray(appliesTo) || appliesTo.some((k) => !KINDS.includes(k))) throw fail(`${at}.appliesTo must be a list of ${KINDS.join(', ')}`);
  if (typeof isolated !== 'boolean') throw fail(`${at}.isolated must be true or false`);
  const folder = typeof cwd === 'string' ? expandHome(cwd.trim()) : cwd;
  const options = cleanLaunchOptions(raw, `${at}.`);
  if (options.account && options.account !== DEFAULT_ACCOUNT && !accounts.some((a) => a.name === options.account)) throw fail(`${at}.account is not one of the accounts: ${options.account}`);
  return { id, label: label.trim(), prompt, appliesTo: [...new Set(appliesTo)], isolated, ...(folder !== '' && { cwd: absolute(folder, `${at}.cwd`) }), ...options };
}

function validateActiveHours(raw, at) {
  if (raw === undefined || raw === null) return null;
  if (!isObject(raw)) throw fail(`${at} must be an object`);
  const { days, start, end } = raw;
  if (!Array.isArray(days) || !days.length || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw fail(`${at}.days must be a list of days from 1 (Monday) to 7 (Sunday)`);
  if (typeof start !== 'string' || !CLOCK.test(start)) throw fail(`${at}.start must be a time such as 08:00`);
  if (typeof end !== 'string' || !CLOCK.test(end)) throw fail(`${at}.end must be a time such as 18:00`);
  if (start === end) throw fail(`${at} start and end must differ`);
  return { days: [...new Set(days)].sort((a, b) => a - b), start, end };
}

function validateInbox(raw = {}) {
  if (!isObject(raw)) throw fail('inbox must be an object');
  const { github = {}, gitlab = {}, pollMinutes = 5 } = raw;
  if (!isObject(github)) throw fail('inbox.github must be an object');
  if (!isObject(gitlab)) throw fail('inbox.gitlab must be an object');
  if (!Number.isInteger(pollMinutes) || pollMinutes < 1 || pollMinutes > 1440) throw fail('inbox.pollMinutes must be a whole number from 1 to 1440');
  const host = typeof gitlab.host === 'string' ? gitlab.host.trim() : gitlab.host;
  if (host !== undefined && host !== '' && (typeof host !== 'string' || !HOST.test(host))) throw fail('inbox.gitlab.host must be a host name such as git.example.org');
  return {
    github: { enabled: flag(github.enabled, 'inbox.github.enabled', false) },
    gitlab: { enabled: flag(gitlab.enabled, 'inbox.gitlab.enabled', false), ...(host && { host }) },
    pollMinutes,
    activeHours: validateActiveHours(raw.activeHours, 'inbox.activeHours'),
  };
}

function validateRun(raw, at, actions) {
  if (!isObject(raw)) throw fail(`${at}.run must be an object`);
  if (raw.type === 'action') {
    const action = actions.find((a) => a.id === raw.action);
    if (!action) throw fail(`${at}.run.action is not an action: ${raw.action}`);
    if (placeholdersOf(action.prompt).length) throw fail(`${at}.run.action ${action.id} uses placeholders such as {key} that only an inbox item can fill`);
    return { type: 'action', action: action.id, ...((raw.repo || !action.cwd) && { repo: absolute(raw.repo, `${at}.run.repo`) }) };
  }
  if (raw.type === 'command') {
    if (typeof raw.command !== 'string' || !raw.command.trim() || raw.command.length > COMMAND_MAX) throw fail(`${at}.run.command is required, up to ${COMMAND_MAX} characters`);
    return { type: 'command', command: raw.command.trim(), cwd: absolute(raw.cwd, `${at}.run.cwd`), timeoutMinutes: whole(raw.timeoutMinutes, `${at}.run.timeoutMinutes`, 30, 1, 1440) };
  }
  throw fail(`${at}.run.type must be "action" or "command"`);
}

function validateSchedule(raw, i, seen, actions) {
  const at = `schedules[${i}]`;
  if (!isObject(raw)) throw fail(`${at} must be an object`);
  const { id, label, cron, timezone } = raw;
  if (typeof id !== 'string' || !SLUG.test(id)) throw fail(`${at}.id must be a slug of a-z, 0-9 and "-", up to 40 characters`);
  if (seen.has(id)) throw fail(`${at}.id is a duplicate: ${id}`);
  seen.add(id);
  if (typeof label !== 'string' || !label.trim() || label.trim().length > LABEL_MAX) throw fail(`${at}.label is required, up to ${LABEL_MAX} characters`);
  const cronText = typeof cron === 'string' ? cron.trim().split(/\s+/).join(' ') : cron;
  const cronReason = cronProblem(cronText);
  if (cronReason) throw fail(`${at}.cron ${cronReason}`);
  const zone = typeof timezone === 'string' ? timezone.trim() : timezone;
  if (zone !== undefined && zone !== '' && (typeof zone !== 'string' || cronProblem(cronText, zone))) throw fail(`${at}.timezone is not a time zone this system knows: ${zone}`);
  return {
    id, label: label.trim(), cron: cronText, ...(zone && { timezone: zone }),
    enabled: flag(raw.enabled, `${at}.enabled`, true), catchUp: flag(raw.catchUp, `${at}.catchUp`, false),
    run: validateRun(raw.run, at, actions),
  };
}

function validateAutoReview(raw = {}, actions) {
  if (!isObject(raw)) throw fail('autoReview must be an object');
  const enabled = flag(raw.enabled, 'autoReview.enabled', false);
  const id = raw.action === undefined || raw.action === null || raw.action === '' ? null : raw.action;
  if (id !== null) {
    const action = actions.find((a) => a.id === id);
    if (!action) throw fail(`autoReview.action is not an action: ${id}`);
    if (!isReviewAction(action)) throw fail(`autoReview.action ${id} must apply to a review kind such as github-review`);
  } else if (enabled) {
    throw fail('autoReview.action is required to turn auto-review on');
  }
  const limit = (value, name) => (value === undefined || value === null ? null : whole(value, name, null, 1, 100));
  const usageMax5h = limit(raw.usageMax5h, 'autoReview.usageMax5h');
  const usageMax7d = limit(raw.usageMax7d, 'autoReview.usageMax7d');
  return {
    enabled, action: id,
    maxParallel: whole(raw.maxParallel, 'autoReview.maxParallel', 2, 1, 10),
    maxRoundsPerPr: whole(raw.maxRoundsPerPr, 'autoReview.maxRoundsPerPr', 3, 1, 20),
    rereviewOnPush: flag(raw.rereviewOnPush, 'autoReview.rereviewOnPush', false),
    closeFinished: raw.closeFinished === undefined || raw.closeFinished === null ? null : whole(raw.closeFinished, 'autoReview.closeFinished', null, 0, 1440),
    usageMax5h,
    usageMax7d,
    activeHours: validateActiveHours(raw.activeHours, 'autoReview.activeHours'),
  };
}

// Paper was a light theme of foreman's own until Harmonia Paper White took its place; a config naming it gets that one.
const RETIRED_THEMES = { paper: 'paper-white' };
const current = (name) => RETIRED_THEMES[name] ?? name;

// Before there was one theme for light and one for dark, theme was a single name; that still reads.
function validateTheme(raw = {}) {
  if (typeof raw === 'string') {
    const name = current(raw);
    if (LIGHT_THEMES.includes(name)) return { mode: 'light', light: name, dark: 'dark' };
    if (DARK_THEMES.includes(name)) return { mode: 'dark', light: 'light', dark: name };
    return { mode: 'system', light: 'light', dark: 'dark' };
  }
  if (!isObject(raw)) throw fail('theme must be an object');
  const { mode = 'system', light = 'light', dark = 'dark' } = raw;
  if (!['system', 'light', 'dark'].includes(mode)) throw fail('theme.mode must be system, light or dark');
  for (const [side, name] of Object.entries({ light, dark })) if (typeof name !== 'string' || !THEME_NAME.test(name)) throw fail(`theme.${side} must be the name of a theme`);
  return { mode, light: current(light), dark: current(dark) };
}

function validateUpdates(raw = {}) {
  if (!isObject(raw)) throw fail('updates must be an object');
  return { check: flag(raw.check, 'updates.check', true) };
}

function validateTerminal(raw = {}) {
  if (!isObject(raw)) throw fail('terminal must be an object');
  const { fontFamily = '', fontSize = 14, lineHeight = 1 } = raw;
  if (typeof fontFamily !== 'string' || fontFamily.length > FONT_MAX) throw fail(`terminal.fontFamily must be a list of fonts, up to ${FONT_MAX} characters`);
  if (typeof lineHeight !== 'number' || !(lineHeight >= 1 && lineHeight <= 2)) throw fail('terminal.lineHeight must be a number from 1 to 2');
  const { fontWeight = 400 } = raw;
  if (!Number.isInteger(fontWeight) || fontWeight < 300 || fontWeight > 700 || fontWeight % 100) throw fail('terminal.fontWeight must be 300, 400, 500, 600 or 700');
  return {
    fontFamily: fontFamily.trim(), fontSize: whole(fontSize, 'terminal.fontSize', 14, 8, 32), lineHeight,
    letterSpacing: whole(raw.letterSpacing, 'terminal.letterSpacing', 0, 0, 4), fontWeight, ligatures: flag(raw.ligatures, 'terminal.ligatures', true), writingTools: flag(raw.writingTools, 'terminal.writingTools', false),
    screenReader: flag(raw.screenReader, 'terminal.screenReader', false),
  };
}

function validateShortcuts(raw = {}) {
  if (!isObject(raw)) throw fail('shortcuts must be an object');
  return { controlOption: flag(raw.controlOption, 'shortcuts.controlOption', false) };
}

function validateCleanup(raw = {}) {
  if (!isObject(raw)) throw fail('cleanup must be an object');
  return {
    sessionTemp: flag(raw.sessionTemp, 'cleanup.sessionTemp', false),
    worktreeBranches: flag(raw.worktreeBranches, 'cleanup.worktreeBranches', false),
    serverLogs: flag(raw.serverLogs, 'cleanup.serverLogs', false),
  };
}

function validateNotifications(raw = {}) {
  if (!isObject(raw)) throw fail('notifications must be an object');
  const { waitingSound = 'nudge', doneSound = 'settle' } = raw;
  for (const [name, value] of Object.entries({ waitingSound, doneSound })) {
    if (!SOUNDS.includes(value) && !OWN_SOUND.test(value)) throw fail(`notifications.${name} must be one of ${SOUNDS.join(', ')}, or own:<name> for a sound of your own`);
  }
  return { system: flag(raw.system, 'notifications.system', true), sound: flag(raw.sound, 'notifications.sound', true), waitingSound, doneSound, lowUsage: raw.lowUsage === null ? null : whole(raw.lowUsage, 'notifications.lowUsage', null, 1, 50), ownPrs: flag(raw.ownPrs, 'notifications.ownPrs', true) };
}

// Returns the normalized config: known fields only, defaults filled in.
export function validateConfig(input) {
  if (!isObject(input)) throw fail('config must be an object');
  const { port } = input;
  if (port !== undefined && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw fail('port must be a whole number from 1024 to 65535');
  const seen = new Set();
  const accounts = validateAccounts(input);
  const actions = list(input.actions, 'actions').map((a, i) => validateAction(a, i, seen, accounts));
  const scheduleIds = new Set();
  return {
    ...(port !== undefined && { port }),
    roots: validateRoots(input.roots),
    accounts,
    actions,
    inbox: validateInbox(input.inbox),
    schedules: list(input.schedules, 'schedules').map((s, i) => validateSchedule(s, i, scheduleIds, actions)),
    autoReview: validateAutoReview(input.autoReview, actions),
    notifications: validateNotifications(input.notifications),
    terminal: validateTerminal(input.terminal),
    showExternalSessions: flag(input.showExternalSessions, 'showExternalSessions', true),
    desktopSessions: whole(input.desktopSessions, 'desktopSessions', 4, 1, 16),
    dismissEnded: input.dismissEnded === null ? null : whole(input.dismissEnded, 'dismissEnded', null, 0, 1440),
    timelineDays: input.timelineDays === null ? null : whole(input.timelineDays, 'timelineDays', 7, 1, 30),
    cleanup: validateCleanup(input.cleanup),
    shortcuts: validateShortcuts(input.shortcuts),
    updates: validateUpdates(input.updates),
    theme: validateTheme(input.theme),
  };
}

const versionOf = (config) => createHash('sha256').update(JSON.stringify(config)).digest('hex').slice(0, 16);

export function createConfigStore(file) {
  const listeners = [];

  function read() {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return { config: defaultConfig(), version: versionOf(defaultConfig()) };
      return unusable(`cannot read ${file}: ${err.message}`);
    }
    try {
      const config = validateConfig(JSON.parse(text));
      return { config, version: versionOf(config) };
    } catch (err) {
      return unusable(`${file} is not usable (${err.message}); showing the defaults`);
    }
  }

  function unusable(problem) {
    const config = defaultConfig();
    return { config, version: versionOf(config), problem };
  }

  return {
    read,

    // The input is the whole config plus the version it was edited from.
    write(input) {
      const { version, ...rest } = isObject(input) ? input : {};
      if (typeof version !== 'string') throw fail('version is required');
      const config = validateConfig(rest);
      if (version !== read().version) throw Object.assign(new Error('settings changed elsewhere, reload'), { status: 409 });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
      fs.renameSync(tmp, file);
      for (const fn of listeners) fn(config);
      return { config, version: versionOf(config) };
    },

    subscribe: (fn) => listeners.push(fn),
  };
}
