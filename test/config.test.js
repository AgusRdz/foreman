import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SOUND_OPTIONS } from '../public/sounds.js';
import { SOUNDS, createConfigStore, defaultConfig, validateConfig } from '../src/server/config.js';

const abs = path.resolve(os.tmpdir(), 'projects');
const action = (over = {}) => ({ id: 'review', label: 'Review', prompt: 'Review {url}', appliesTo: ['github-review'], isolated: true, ...over });
const bad = (input, message) => assert.throws(() => validateConfig(input), (err) => err.status === 400 && message.test(err.message), String(message));

test('an empty input becomes the defaults: no actions, no roots, nothing enabled, five-minute poll', () => {
  assert.deepEqual(validateConfig({}), defaultConfig());
  assert.deepEqual(defaultConfig().actions, []);
  assert.equal(defaultConfig().inbox.pollMinutes, 5);
});

test('a full config round trips and unknown fields are dropped from the output', () => {
  const input = {
    port: 7500, roots: [abs, abs], actions: [action({ appliesTo: ['github-review', 'github-review'] })],
    inbox: { github: { enabled: true, extra: 1 }, gitlab: { enabled: true, host: 'git.example.org' }, pollMinutes: 10 }, stray: true,
  };
  assert.deepEqual(validateConfig(input), {
    port: 7500, roots: [abs], accounts: [], actions: [action()],
    inbox: { github: { enabled: true }, gitlab: { enabled: true, host: 'git.example.org' }, pollMinutes: 10, activeHours: null },
    schedules: [], autoReview: defaultConfig().autoReview, notifications: defaultConfig().notifications, terminal: { fontFamily: '', fontSize: 14, lineHeight: 1, letterSpacing: 0, fontWeight: 400, ligatures: true, writingTools: false, screenReader: false }, showExternalSessions: true, desktopSessions: 4, dismissEnded: null, timelineDays: 7, cleanup: { sessionTemp: false, worktreeBranches: false, serverLogs: false }, shortcuts: { controlOption: false }, updates: { check: true }, theme: { mode: 'system', light: 'light', dark: 'dark' },
  });
});

test('a root that starts with ~ is stored as the full path under the home folder', () => {
  const dev = path.join(os.homedir(), 'dev');
  assert.deepEqual(validateConfig({ roots: ['~/dev/', ' ~/dev ', '~'] }).roots, [dev, os.homedir()]);
  bad({ roots: ['~other/dev'] }, /roots\[0\].*absolute/);
});

test('notifications are on by default, and a sound must be one the page offers', () => {
  assert.deepEqual(validateConfig({ notifications: { sound: false } }).notifications, { system: true, sound: false, waitingSound: 'nudge', doneSound: 'settle', lowUsage: null, ownPrs: true });
  assert.equal(validateConfig({ notifications: { ownPrs: false } }).notifications.ownPrs, false);
  bad({ notifications: { ownPrs: 'yes' } }, /notifications\.ownPrs/);
  assert.equal(validateConfig({ notifications: { lowUsage: 10 } }).notifications.lowUsage, 10);
  for (const lowUsage of [0, 51, 2.5, '10']) bad({ notifications: { lowUsage } }, /notifications\.lowUsage/);
  assert.deepEqual(SOUND_OPTIONS.map(([sound]) => sound), SOUNDS);
  bad({ notifications: { doneSound: 'gong' } }, /notifications\.doneSound/);
  bad({ notifications: { system: 'yes' } }, /notifications\.system/);
});

test('an action may have its own folder, and then a schedule that runs it needs no repository', () => {
  const plain = action({ prompt: 'Tidy', cwd: '~/notes' });
  const schedule = { id: 's', label: 'S', cron: '0 9 * * *', run: { type: 'action', action: 'review' } };
  const saved = validateConfig({ actions: [plain], schedules: [schedule] });
  assert.equal(saved.actions[0].cwd, path.join(os.homedir(), 'notes'));
  assert.deepEqual(saved.schedules[0].run, { type: 'action', action: 'review' });
  assert.equal('cwd' in validateConfig({ actions: [action({ cwd: ' ' })] }).actions[0], false);
  bad({ actions: [action({ cwd: 'notes' })] }, /actions\[0\]\.cwd/);
  bad({ actions: [action({ prompt: 'Tidy' })], schedules: [schedule] }, /run\.repo/);
});

test('the inbox may refresh only in some hours, checked like those of auto-review', () => {
  const activeHours = { days: [5, 1], start: '08:00', end: '18:00' };
  assert.deepEqual(validateConfig({ inbox: { activeHours } }).inbox.activeHours, { ...activeHours, days: [1, 5] });
  bad({ inbox: { activeHours: { ...activeHours, start: '8' } } }, /inbox\.activeHours\.start/);
});

test('the terminal font, size and line height are checked', () => {
  assert.deepEqual(validateConfig({ terminal: { fontFamily: ' "Fira Code" ', fontSize: 12, lineHeight: 1.25 } }).terminal, { fontFamily: '"Fira Code"', fontSize: 12, lineHeight: 1.25, letterSpacing: 0, fontWeight: 400, ligatures: true, writingTools: false, screenReader: false });
  assert.equal(validateConfig({ terminal: { screenReader: true } }).terminal.screenReader, true);
  bad({ terminal: { screenReader: 'on' } }, /terminal.screenReader/);
  assert.deepEqual(validateConfig({ terminal: { letterSpacing: 2, fontWeight: 500 } }).terminal.fontWeight, 500);
  for (const fontWeight of [250, 450, 800, '500']) bad({ terminal: { fontWeight } }, /terminal.fontWeight/);
  for (const letterSpacing of [-1, 5, 0.5]) bad({ terminal: { letterSpacing } }, /terminal.letterSpacing/);
  assert.equal(validateConfig({ updates: { check: false } }).updates.check, false);
  bad({ updates: { check: 'no' } }, /updates.check/);
  assert.equal(validateConfig({ terminal: { ligatures: false } }).terminal.ligatures, false);
  bad({ terminal: { ligatures: 1 } }, /terminal.ligatures/);
  assert.equal(validateConfig({ terminal: { writingTools: true } }).terminal.writingTools, true);
  bad({ terminal: { writingTools: 'yes' } }, /terminal.writingTools/);
  bad({ terminal: { fontSize: 40 } }, /terminal\.fontSize/);
  bad({ terminal: { lineHeight: 3 } }, /terminal\.lineHeight/);
  bad({ terminal: { fontFamily: 7 } }, /terminal\.fontFamily/);
});

test('there is a theme for light and one for dark, and the single name of older configs still reads', () => {
  const both = { mode: 'system', light: 'light', dark: 'dark' };
  assert.deepEqual(defaultConfig().theme, both);
  assert.deepEqual(validateConfig({ theme: { mode: 'dark', dark: 'my-sea' } }).theme, { ...both, mode: 'dark', dark: 'my-sea' });
  assert.deepEqual(validateConfig({ theme: 'system' }).theme, both);
  assert.deepEqual(validateConfig({ theme: 'moonlit' }).theme, { ...both, mode: 'dark', dark: 'moonlit' });
  assert.deepEqual(validateConfig({ theme: 'paper' }).theme, { ...both, mode: 'light', light: 'paper-white' });
  assert.deepEqual(validateConfig({ theme: { mode: 'light', light: 'paper', dark: 'oled' } }).theme, { mode: 'light', light: 'paper-white', dark: 'oled' });
  bad({ theme: { mode: 'neon' } }, /theme\.mode/);
  bad({ theme: { dark: '../x' } }, /theme\.dark/);
  bad({ theme: 3 }, /theme/);
});

test('every field is checked with a message that names it', () => {
  bad({ port: 80 }, /port/);
  bad({ port: '7500' }, /port/);
  bad({ roots: 'x' }, /roots/);
  bad({ roots: ['relative/dir'] }, /roots\[0\].*absolute/);
  bad({ roots: [abs, 5] }, /roots\[1\]/);
  bad({ actions: [action({ id: 'Bad Id' })] }, /actions\[0\]\.id/);
  bad({ actions: [action({ id: '' })] }, /actions\[0\]\.id/);
  bad({ actions: [action(), action()] }, /actions\[1\]\.id.*duplicate/);
  bad({ actions: [action({ label: '  ' })] }, /actions\[0\]\.label/);
  bad({ actions: [action({ prompt: '' })] }, /actions\[0\]\.prompt/);
  bad({ actions: [action({ prompt: '--flag {key}' })] }, /actions\[0\]\.prompt.*"-"/);
  bad({ actions: [action({ prompt: 'x'.repeat(2001) })] }, /actions\[0\]\.prompt/);
  bad({ actions: [action({ appliesTo: ['jira-mine'] })] }, /actions\[0\]\.appliesTo/);
  bad({ actions: [action({ appliesTo: 'github-review' })] }, /actions\[0\]\.appliesTo/);
  bad({ actions: [action({ isolated: 'yes' })] }, /actions\[0\]\.isolated/);
  bad({ actions: 'x' }, /actions/);
  bad({ inbox: { pollMinutes: 0 } }, /pollMinutes/);
  bad({ inbox: { pollMinutes: 1.5 } }, /pollMinutes/);
  bad({ inbox: { github: { enabled: 'yes' } } }, /inbox\.github\.enabled/);
  bad({ inbox: { gitlab: { host: '-x' } } }, /inbox\.gitlab\.host/);
  bad({ inbox: { gitlab: { host: 'a b' } } }, /inbox\.gitlab\.host/);
  bad(null, /object/);
});

test('an unknown placeholder in a prompt is a validation error naming it, known ones pass', () => {
  bad({ actions: [action({ prompt: 'Review {url} for {owner}' })] }, /actions\[0\]\.prompt.*\{owner\}/);
  assert.doesNotThrow(() => validateConfig({ actions: [action({ prompt: '{key} {url} {repo} {title} and {key}' })] }));
});

test('an empty gitlab host means the default host', () => {
  assert.deepEqual(validateConfig({ inbox: { gitlab: { enabled: false, host: '' } } }).inbox.gitlab, { enabled: false });
});

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-config-')), 'config.json');

test('without a file the store serves the defaults, and a version that changes with the content', () => {
  const store = createConfigStore(tmp());
  const first = store.read();
  assert.deepEqual(first.config, defaultConfig());
  assert.match(first.version, /^[0-9a-f]{16}$/);
  const saved = store.write({ ...defaultConfig(), roots: [abs], version: first.version });
  assert.notEqual(saved.version, first.version);
  assert.deepEqual(store.read(), { config: { ...defaultConfig(), roots: [abs] }, version: saved.version });
});

test('a write against a stale version is 409 and leaves the file alone; a missing version is 400', () => {
  const file = tmp();
  const store = createConfigStore(file);
  const { version } = store.read();
  store.write({ ...defaultConfig(), roots: [abs], version });
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => store.write({ ...defaultConfig(), version }), (err) => err.status === 409);
  assert.throws(() => store.write({ ...defaultConfig() }), (err) => err.status === 400 && /version/.test(err.message));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('an invalid write is 400, nothing is written, and the write leaves no temp file', () => {
  const file = tmp();
  const store = createConfigStore(file);
  const { version } = store.read();
  assert.throws(() => store.write({ port: 1, version }), (err) => err.status === 400);
  assert.equal(fs.existsSync(file), false);
  store.write({ ...defaultConfig(), version });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['config.json']);
});

test('a file edited by hand is picked up, an unreadable one yields the defaults with a problem', () => {
  const file = tmp();
  const store = createConfigStore(file);
  fs.writeFileSync(file, JSON.stringify({ port: 7600, roots: [abs] }));
  assert.equal(store.read().config.port, 7600);
  fs.writeFileSync(file, '{oops');
  const broken = store.read();
  assert.deepEqual(broken.config, defaultConfig());
  assert.match(broken.problem, /config\.json/);
  fs.writeFileSync(file, JSON.stringify({ roots: ['relative'] }));
  assert.match(store.read().problem, /roots/);
});

test('subscribers hear about each successful write with the new config', () => {
  const store = createConfigStore(tmp());
  const seen = [];
  store.subscribe((config) => seen.push(config.roots));
  const { version } = store.read();
  store.write({ ...defaultConfig(), roots: [abs], version });
  assert.deepEqual(seen, [[abs]]);
});

test('a write keeps the port the file had, because the config is whole and the port is part of it', () => {
  const file = tmp();
  fs.writeFileSync(file, JSON.stringify({ port: 7600 }));
  const store = createConfigStore(file);
  const { config, version } = store.read();
  store.write({ ...config, roots: [abs], version });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).port, 7600);
});

const plain = (over = {}) => action({ id: 'nightly', prompt: 'Summarize what changed', appliesTo: [], ...over });
const sched = (over = {}) => ({ id: 'morning', label: 'Morning', cron: '0 9 * * 1-5', enabled: true, catchUp: false, run: { type: 'action', action: 'nightly', repo: abs }, ...over });
const withSchedule = (over, actions = [plain()]) => ({ actions, schedules: [sched(over)] });

test('a schedule round trips with defaults filled in and an optional timezone kept', () => {
  const full = sched({ cron: ' 0  9 * * 1-5 ', timezone: 'Europe/Madrid', catchUp: true });
  assert.deepEqual(validateConfig(withSchedule(full)).schedules, [sched({ timezone: 'Europe/Madrid', catchUp: true })]);
  const { enabled, catchUp, ...bare } = sched();
  assert.deepEqual(validateConfig({ actions: [plain()], schedules: [bare] }).schedules, [sched({ enabled: true, catchUp: false })]);
  const command = sched({ run: { type: 'command', command: 'npm run sync', cwd: abs, extra: 1 } });
  assert.deepEqual(validateConfig({ schedules: [command] }).schedules[0].run, { type: 'command', command: 'npm run sync', cwd: abs, timeoutMinutes: 30 });
  bad({ schedules: [sched({ run: { ...command.run, timeoutMinutes: 0 } })] }, /run\.timeoutMinutes/);
});

test('every schedule field is checked with a message that names it', () => {
  bad(withSchedule({ id: 'Bad Id' }), /schedules\[0\]\.id/);
  bad({ actions: [plain()], schedules: [sched(), sched()] }, /schedules\[1\]\.id.*duplicate/);
  bad(withSchedule({ label: ' ' }), /schedules\[0\]\.label/);
  bad(withSchedule({ cron: 'nope' }), /schedules\[0\]\.cron/);
  bad(withSchedule({ cron: '* * * * * *' }), /schedules\[0\]\.cron.*five/);
  bad(withSchedule({ cron: '@daily' }), /schedules\[0\]\.cron/);
  bad(withSchedule({ cron: '61 * * * *' }), /schedules\[0\]\.cron/);
  bad(withSchedule({ timezone: 'Nope/Zone' }), /schedules\[0\]\.timezone/);
  bad(withSchedule({ enabled: 'yes' }), /schedules\[0\]\.enabled/);
  bad(withSchedule({ catchUp: 1 }), /schedules\[0\]\.catchUp/);
  bad(withSchedule({ run: { type: 'other' } }), /schedules\[0\]\.run\.type/);
  bad(withSchedule({ run: { type: 'action', action: 'ghost', repo: abs } }), /schedules\[0\]\.run\.action.*ghost/);
  bad(withSchedule({ run: { type: 'action', action: 'nightly', repo: 'relative' } }), /schedules\[0\]\.run\.repo.*absolute/);
  bad(withSchedule({ run: { type: 'command', command: ' ', cwd: abs } }), /schedules\[0\]\.run\.command/);
  bad(withSchedule({ run: { type: 'command', command: 'x'.repeat(2001), cwd: abs } }), /schedules\[0\]\.run\.command/);
  bad(withSchedule({ run: { type: 'command', command: 'ls', cwd: 'relative' } }), /schedules\[0\]\.run\.cwd.*absolute/);
  bad({ schedules: 'x' }, /schedules/);
});

test('a schedule cannot run an action whose prompt needs an inbox item', () => {
  for (const placeholder of ['{key}', '{url}', '{repo}', '{title}']) {
    bad(withSchedule({}, [plain({ prompt: `Look at ${placeholder}` })]), /schedules\[0\]\.run\.action.*\{/);
  }
});

const review = (over = {}) => action({ id: 'review', appliesTo: ['github-review'], ...over });
const auto = (over = {}) => ({ actions: [review()], autoReview: { enabled: true, action: 'review', ...over } });

test('auto-review defaults are off and conservative, and a full block round trips', () => {
  assert.deepEqual(defaultConfig().autoReview, {
    enabled: false, action: null, maxParallel: 2, maxRoundsPerPr: 3, rereviewOnPush: false, closeFinished: null, usageMax5h: null, usageMax7d: null, activeHours: null,
  });
  const full = { enabled: true, action: 'review', maxParallel: 4, maxRoundsPerPr: 5, rereviewOnPush: true, closeFinished: 10, usageMax5h: 80, usageMax7d: 90, activeHours: { days: [5, 1, 1, 3], start: '08:30', end: '18:00' } };
  assert.deepEqual(validateConfig({ actions: [review()], autoReview: { ...full, stray: 1 } }).autoReview, { ...full, activeHours: { days: [1, 3, 5], start: '08:30', end: '18:00' } });
  assert.equal(validateConfig({ actions: [review()], autoReview: { action: '' } }).autoReview.action, null);
});

test('every auto-review field is checked with a message that names it', () => {
  bad(auto({ maxParallel: 0 }), /autoReview\.maxParallel/);
  bad(auto({ maxParallel: 11 }), /autoReview\.maxParallel/);
  bad(auto({ maxRoundsPerPr: 21 }), /autoReview\.maxRoundsPerPr/);
  bad(auto({ maxRoundsPerPr: 1.5 }), /autoReview\.maxRoundsPerPr/);
  bad(auto({ usageMax5h: 0 }), /autoReview\.usageMax5h/);
  bad(auto({ usageMax7d: 101 }), /autoReview\.usageMax7d/);
  bad(auto({ usageMax7d: '80' }), /autoReview\.usageMax7d/);
  bad(auto({ rereviewOnPush: 'yes' }), /autoReview\.rereviewOnPush/);
  assert.equal(validateConfig(auto({ closeFinished: 0 })).autoReview.closeFinished, 0);
  bad(auto({ closeFinished: -1 }), /autoReview\.closeFinished/);
  bad(auto({ closeFinished: 1441 }), /autoReview\.closeFinished/);
  bad(auto({ closeFinished: '10' }), /autoReview\.closeFinished/);
  bad(auto({ enabled: 'yes' }), /autoReview\.enabled/);
  bad(auto({ activeHours: { days: [], start: '08:00', end: '18:00' } }), /autoReview\.activeHours\.days/);
  bad(auto({ activeHours: { days: [0], start: '08:00', end: '18:00' } }), /autoReview\.activeHours\.days/);
  bad(auto({ activeHours: { days: [8], start: '08:00', end: '18:00' } }), /autoReview\.activeHours\.days/);
  bad(auto({ activeHours: { days: [1], start: '8:00', end: '18:00' } }), /autoReview\.activeHours\.start/);
  bad(auto({ activeHours: { days: [1], start: '08:00', end: '24:00' } }), /autoReview\.activeHours\.end/);
  bad(auto({ activeHours: { days: [1], start: '09:00', end: '09:00' } }), /autoReview\.activeHours.*differ/);
  bad({ autoReview: 'x' }, /autoReview/);
});

test('the auto-review action must exist and apply to a review kind, and is required once enabled', () => {
  bad(auto({ action: 'ghost' }), /autoReview\.action.*ghost/);
  bad({ actions: [action({ id: 'mine', appliesTo: ['github-mine'] })], autoReview: { action: 'mine' } }, /autoReview\.action.*review/);
  bad({ actions: [review()], autoReview: { enabled: true } }, /autoReview\.action.*required/);
  assert.equal(validateConfig({ actions: [action({ id: 'gl', appliesTo: ['gitlab-review'] })], autoReview: { action: 'gl' } }).autoReview.action, 'gl');
  assert.doesNotThrow(() => validateConfig({ autoReview: { enabled: false } }));
});

test('how many sessions a desktop holds is a whole number from 1 to 16, 4 when not set', () => {
  assert.equal(validateConfig({}).desktopSessions, 4);
  assert.equal(validateConfig({ desktopSessions: 9 }).desktopSessions, 9);
  for (const bad of [0, 17, 2.5, '6']) assert.throws(() => validateConfig({ desktopSessions: bad }), /desktopSessions must be a whole number from 1 to 16/);
});

test('a notification sound is a built-in one or own:<name>, for a file of your own', () => {
  assert.equal(validateConfig({ notifications: { waitingSound: 'own:ping' } }).notifications.waitingSound, 'own:ping');
  for (const bad of ['own:', 'own:Bad Name', 'own:../x', 'chirp']) {
    assert.throws(() => validateConfig({ notifications: { doneSound: bad } }), /own:<name> for a sound of your own/, bad);
  }
});

test('an action may apply to the issues assigned to me on GitHub and GitLab', () => {
  assert.deepEqual(validateConfig({ actions: [action({ id: 'fix', prompt: 'Fix {url}', appliesTo: ['github-issue', 'gitlab-issue'] })] }).actions[0].appliesTo, ['github-issue', 'gitlab-issue']);
});

test('the timeline keeps from 1 to 30 days, 7 when not set, or none', () => {
  assert.equal(validateConfig({}).timelineDays, 7);
  for (const days of [1, 30, null]) assert.equal(validateConfig({ timelineDays: days }).timelineDays, days);
  for (const days of [0, 31, 2.5, '7', false]) bad({ timelineDays: days }, /timelineDays must be a whole number from 1 to 30/);
});

test('a cleanly ended session is kept, removed at once or after up to a day of minutes', () => {
  assert.equal(validateConfig({}).dismissEnded, null);
  assert.equal(validateConfig({ dismissEnded: 0 }).dismissEnded, 0);
  assert.equal(validateConfig({ dismissEnded: 15 }).dismissEnded, 15);
  bad({ dismissEnded: -1 }, /dismissEnded/);
  bad({ dismissEnded: 1441 }, /dismissEnded/);
  bad({ dismissEnded: '5' }, /dismissEnded/);
});

test('an action may set a model, an effort and a permission mode, and never one that skips permissions', () => {
  const options = { model: 'opus', effort: 'low', permissionMode: 'dontAsk' };
  assert.deepEqual(validateConfig({ actions: [action(options)] }).actions[0], action(options));
  assert.deepEqual(validateConfig({ actions: [action({ model: '', effort: '', permissionMode: '' })] }).actions[0], action());
  bad({ actions: [action({ permissionMode: 'bypassPermissions' })] }, /actions\[0\]\.permissionMode/);
  bad({ actions: [action({ effort: 'huge' })] }, /actions\[0\]\.effort/);
  bad({ actions: [action({ model: '--x' })] }, /actions\[0\]\.model/);
});

test('each cleanup is off until turned on, and only true or false', () => {
  assert.deepEqual(validateConfig({}).cleanup, { sessionTemp: false, worktreeBranches: false, serverLogs: false });
  assert.deepEqual(validateConfig({ cleanup: { sessionTemp: true } }).cleanup, { sessionTemp: true, worktreeBranches: false, serverLogs: false });
  bad({ cleanup: { serverLogs: 'yes' } }, /cleanup\.serverLogs/);
  bad({ cleanup: [] }, /cleanup must be an object/);
});

test('an account has a name of its own and a folder of its own, which is never the default one', () => {
  const home = os.homedir();
  assert.deepEqual(validateConfig({ accounts: [{ name: ' Work ', folder: '~/.claude-work/', stray: 1 }] }).accounts, [{ name: 'Work', folder: path.join(home, '.claude-work') }]);
  const work = { name: 'Work', folder: '~/.claude-work' };
  bad({ accounts: [{ ...work, name: ' ' }] }, /accounts\[0\]\.name is required/);
  bad({ accounts: [{ ...work, folder: 'work' }] }, /accounts\[0\]\.folder must be an absolute path/);
  bad({ accounts: [work, { name: 'work', folder: '~/.other' }] }, /accounts\[1\]\.name is a duplicate/);
  bad({ accounts: [work, { name: 'Other', folder: path.join(home, '.claude-work') }] }, /accounts\[1\]\.folder is a duplicate/);
  bad({ accounts: [{ name: 'Mine', folder: '~/.claude/' }] }, /default account/);
  bad({ accounts: [{ ...work, name: 'default' }] }, /cannot be Default/);
});

test('an account lists the folders of its repositories, each on one account only, and an action can name Default', () => {
  const work = { name: 'Work', folder: '~/.claude-work' };
  const home = os.homedir();
  assert.deepEqual(validateConfig({ accounts: [{ ...work, repos: ['~/work/', ' ~/work ', '~/own/x'] }] }).accounts[0].repos, [path.join(home, 'work'), path.join(home, 'own', 'x')]);
  assert.equal('repos' in validateConfig({ accounts: [{ ...work, repos: [] }] }).accounts[0], false);
  bad({ accounts: [{ ...work, repos: ['work'] }] }, /accounts\[0\]\.repos\[0\] must be an absolute path/);
  bad({ accounts: [{ ...work, repos: '~/work' }] }, /accounts\[0\]\.repos must be a list/);
  bad({ accounts: [{ ...work, repos: ['~/work'] }, { name: 'B', folder: '~/.b', repos: ['~/work'] }] }, /accounts\[1\]\.repos has a folder of another account/);
  assert.equal(validateConfig({ actions: [action({ account: 'Default' })] }).actions[0].account, 'Default');
});

test('an action names one of the accounts, and auto-review takes one of another account, also with a usage limit', () => {
  const accounts = [{ name: 'Work', folder: '~/.claude-work' }];
  const actions = [action({ account: 'Work' })];
  assert.equal(validateConfig({ accounts, actions }).actions[0].account, 'Work');
  bad({ actions }, /actions\[0\]\.account is not one of the accounts: Work/);
  const autoReview = { enabled: true, action: 'review' };
  assert.equal(validateConfig({ accounts, actions, autoReview }).autoReview.enabled, true);
  for (const limit of [{ usageMax5h: 80 }, { usageMax7d: 80 }]) {
    assert.equal(validateConfig({ accounts, actions, autoReview: { ...autoReview, ...limit } }).autoReview.enabled, true);
  }
});
