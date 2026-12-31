import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRegistry } from '../src/server/registry.js';
import { createSessionManager } from '../src/server/sessions.js';

const T0 = Date.parse('2026-01-01T00:00:00Z');

const ACTIONS = [
  { id: 'review', label: 'Review', prompt: 'Review {url}', appliesTo: ['github-review'], isolated: true },
  { id: 'fix', label: 'Fix', prompt: 'Fix {key}', appliesTo: [], isolated: false },
];
const ITEM = { key: '42', url: 'https://example.com/octo/widgets/pull/42', repo: 'octo/widgets', title: 'T' };

function setup({ onWaiting, running, showExternalSessions = true, claude = '/bin/claude', ptys = [], actions = ACTIONS, dismissEnded = null, closeFinished = null, exitWait, onDismissed, accounts, onStep, isAsking, env = { PATH: 'x' } } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-sess-'));
  const calls = [];
  const host = {
    async spawn(spec) { calls.push(['spawn', spec]); if (host.failSpawn) throw new Error('boom'); return { pid: 1 }; },
    kill(id) { calls.push(['kill', id]); },
    input(id, data) { calls.push(['input', id, data]); },
    async list() { return ptys; },
  };
  let n = 0;
  let now = T0;
  const changes = [];
  const manager = createSessionManager({
    registry: createRegistry(path.join(dir, 'sessions.json')),
    getHost: async () => host,
    getConfig: () => ({ actions, showExternalSessions, dismissEnded, accounts, autoReview: { closeFinished } }),
    port: 7430,
    env,
    resolveClaude: () => claude,
    newId: () => `id-${++n}`,
    now: () => now,
    onWaiting,
    running,
    onChange: () => changes.push(manager.list().map((s) => `${s.id}:${s.state}`)),
    exitWait,
    onDismissed,
    onStep,
    isAsking,
    enterDelay: 5,
  });
  return { dir, calls, host, manager, changes, tick: (ms) => { now += ms; } };
}

test('create launches claude with --session-id, the prompt as one argument, and the session env', async () => {
  const { dir, calls, manager } = setup();
  const s = await manager.create({ cwd: dir, prompt: 'fix the bug; echo "hi"' });
  assert.equal(s.id, 'id-1');
  assert.equal(s.state, 'starting');
  const [, spec] = calls[0];
  assert.equal(spec.id, 'id-1');
  assert.equal(spec.file, '/bin/claude');
  assert.deepEqual(spec.args, ['--session-id', 'id-1', 'fix the bug; echo "hi"']);
  assert.equal(spec.cwd, path.resolve(dir));
  assert.equal(spec.env.FOREMAN_SESSION, 'id-1');
  assert.equal(spec.env.FOREMAN_PORT, '7430');
  assert.equal(spec.env.PATH, 'x');
});

test('a session starts at the size the page asked for, so the first screen claude draws already fits', async () => {
  const { dir, calls, manager } = setup();
  await manager.create({ cwd: dir, cols: 180, rows: 52 });
  assert.deepEqual([calls[0][1].cols, calls[0][1].rows], [180, 52]);
});

test('a missing or out-of-range size falls back to 120x30', async () => {
  const { dir, calls, manager } = setup();
  await manager.create({ cwd: dir });
  await manager.create({ cwd: dir, cols: 0, rows: 'tall' });
  await manager.create({ cwd: dir, cols: 99999, rows: 2.5 });
  assert.deepEqual(calls.map(([, spec]) => [spec.cols, spec.rows]), [[120, 30], [120, 30], [120, 30]]);
});

test('create refuses a cwd that is not an existing directory, a missing claude, and a flag-like prompt, and records nothing', async () => {
  const { dir, manager, host } = setup();
  await assert.rejects(manager.create({ cwd: path.join(dir, 'nope') }), { status: 400, message: /directory/ });
  await assert.rejects(manager.create({ cwd: path.join(dir, 'sessions.json') }), { status: 400 });
  await assert.rejects(manager.create({ cwd: dir, prompt: '--bad' }), { status: 400 });
  await assert.rejects(setup({ claude: null }).manager.create({ cwd: dir }), { status: 400, message: /claude/ });
  host.failSpawn = true;
  await assert.rejects(manager.create({ cwd: dir }), /boom/);
  assert.deepEqual(manager.list(), []);
});

test('hook events drive the state and notify listeners only when something changed', async () => {
  const { dir, manager, changes, tick } = setup();
  const { id } = await manager.create({ cwd: dir });
  const before = changes.length;
  assert.equal(manager.hook({ session: id, event: 'SessionStart' }), true);
  assert.equal(manager.list()[0].state, 'idle');
  manager.hook({ session: id, event: 'UserPromptSubmit' });
  manager.hook({ session: id, event: 'PreToolUse' });
  assert.equal(changes.length, before + 2);
  manager.hook({ session: id, event: 'Notification', notificationType: 'permission_prompt' });
  assert.equal(manager.list()[0].state, 'waiting');
  tick(5000);
  manager.hook({ session: id, event: 'PostToolUse' });
  assert.equal(manager.list()[0].state, 'working');
  manager.hook({ session: id, event: 'Stop' });
  assert.equal(manager.list()[0].state, 'idle');
  assert.equal(manager.list()[0].lastAnsweredAt, new Date(T0 + 5000).toISOString());
  manager.hook({ session: id, event: 'SessionEnd' });
  assert.equal(manager.list()[0].state, 'ended');
});

test('a wait is told once, with the title and what is asked', async () => {
  const told = [];
  const { dir, manager } = setup({ onWaiting: (s) => told.push([s.title, s.asks]) });
  const { id } = await manager.create({ cwd: dir, name: 'mine' });
  const ask = { session: id, event: 'Notification', notificationType: 'permission_prompt', message: 'May I?' };
  manager.hook(ask);
  manager.hook(ask);
  assert.deepEqual(told, [['mine', 'May I?']]);
});

test('dismiss forgets an ended session and its exited terminal, and refuses a live or unknown one', async () => {
  const ptys = [{ id: 'id-1', alive: false }];
  const { dir, manager, calls } = setup({ ptys });
  const { id } = await manager.create({ cwd: dir });
  await assert.rejects(manager.dismiss(id), { status: 409 });
  await assert.rejects(manager.dismiss('ghost'), { status: 404 });
  manager.exited(id, 0);
  await manager.dismiss(id);
  assert.deepEqual(manager.list(), []);
  assert.deepEqual(calls.at(-1), ['kill', id]);
});

test('a session that ends cleanly is removed when Settings says, and one that fails stays', async () => {
  const later = setup({ dismissEnded: 5 });
  const { id: clean } = await later.manager.create({ cwd: later.dir });
  const { id: failed } = await later.manager.create({ cwd: later.dir });
  later.manager.exited(clean, 0);
  later.manager.exited(failed, 1);
  later.tick(4 * 60_000);
  await later.manager.sweepEnded();
  assert.deepEqual(later.manager.list().map((s) => s.id), [clean, failed]);
  later.tick(60_000);
  await later.manager.sweepEnded();
  assert.deepEqual(later.manager.list().map((s) => s.id), [failed]);

  const hookFirst = setup({ dismissEnded: 0 });
  const { id: viaHook } = await hookFirst.manager.create({ cwd: hookFirst.dir });
  hookFirst.manager.hook({ session: viaHook, event: 'SessionEnd' });
  assert.equal(hookFirst.manager.list().length, 1);
  hookFirst.manager.exited(viaHook, 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(hookFirst.manager.list(), [], 'SessionEnd before the exit still counts the 0');

  const killing = setup({ dismissEnded: 0 });
  const { id: killed } = await killing.manager.create({ cwd: killing.dir });
  const { id: restarted } = await killing.manager.create({ cwd: killing.dir });
  await killing.manager.kill(killed);
  await killing.manager.kill(restarted, { restart: true });
  killing.manager.exited(killed, 129);
  killing.manager.exited(restarted, 129);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(killing.manager.list().map((s) => s.id), [restarted], 'a Kill counts as clean, the kill of a Restart does not');
  assert.equal(killing.manager.list()[0].killed, undefined);

  const atOnce = setup({ dismissEnded: 0 });
  const { id } = await atOnce.manager.create({ cwd: atOnce.dir });
  atOnce.manager.exited(id, 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(atOnce.manager.list(), []);

  const kept = setup();
  const { id: stays } = await kept.manager.create({ cwd: kept.dir });
  kept.manager.exited(stays, 0);
  kept.tick(24 * 60 * 60_000);
  await kept.manager.sweepEnded();
  assert.equal(kept.manager.list().length, 1);
});

test('a review that auto-review started and that said it finished is closed some minutes after its turn, and no other session is', async () => {
  const MINUTE = 60_000;
  const kills = (s) => s.calls.filter(([what]) => what === 'kill').map(([, id]) => id);
  // A session that worked and, when it finishes, says so in the middle of its last turn, as a script it runs does.
  async function reviewed({ closeFinished = 10, options = { auto: true }, finish = true, last = 'Stop' } = {}) {
    const s = setup({ closeFinished });
    const { id } = await s.manager.launchAction({ action: 'review', item: ITEM, repo: s.dir }, options);
    s.manager.hook({ session: id, event: 'UserPromptSubmit', prompt: '/review-pr' });
    if (finish) s.manager.finish(id);
    s.tick(MINUTE);
    if (last) s.manager.hook({ session: id, event: last, notificationType: 'permission_prompt' });
    return { ...s, id };
  }
  const closes = async (s, minutes = 60) => { s.tick(minutes * MINUTE); await s.manager.closeFinished(); return kills(s).length === 1; };

  const s = await reviewed();
  assert.equal(await closes(s, 9), false, 'the minutes count from the end of the turn');
  assert.equal(await closes(s, 1), true);
  assert.deepEqual(kills(s), [s.id]);
  assert.equal(s.manager.list()[0].killed, true, 'as a Kill, so Settings can remove it from the list');
  assert.equal(await closes(await reviewed({ closeFinished: 0 }), 0), true);

  assert.equal(await closes(await reviewed({ closeFinished: null })), false, 'off');
  assert.equal(await closes(await reviewed({ options: {} })), false, 'one I started');
  assert.equal(await closes(await reviewed({ finish: false })), false, 'one that never said it finished');
  assert.equal(await closes(await reviewed({ last: null })), false, 'still working');
  assert.equal(await closes(await reviewed({ last: 'Notification' })), false, 'waiting for me');
  assert.equal(await closes(await reviewed({ last: 'StopFailure' })), false, 'stopped on an error');
  assert.equal(await closes(await reviewed({ last: 'Interrupt' })), false, 'interrupted');

  const parked = await reviewed();
  parked.manager.park(parked.id, 'reading it');
  assert.equal(await closes(parked), false, 'parked');

  const mine = await reviewed();
  mine.manager.hook({ session: mine.id, event: 'UserPromptSubmit', prompt: 'why is that a bug?' });
  mine.manager.hook({ session: mine.id, event: 'Stop' });
  assert.equal(await closes(mine), false, 'I went on with it');
  mine.manager.finish(mine.id);
  mine.manager.hook({ session: mine.id, event: 'Stop' });
  assert.equal(await closes(mine), true, 'until it finishes again');

  const injected = await reviewed();
  injected.manager.hook({ session: injected.id, event: 'UserPromptSubmit', prompt: '<task-notification>x</task-notification>' });
  injected.manager.hook({ session: injected.id, event: 'Stop' });
  assert.equal(await closes(injected), true, 'a message of Claude Code is not mine');

  const resumed = await reviewed();
  resumed.manager.exited(resumed.id, 0);
  assert.throws(() => resumed.manager.finish(resumed.id), { status: 409 });
  await resumed.manager.resume(resumed.id);
  resumed.manager.hook({ session: resumed.id, event: 'SessionStart' });
  assert.equal(await closes(resumed), false, 'one I resumed to read');
  assert.throws(() => resumed.manager.finish('ghost'), { status: 404 });
});

test('the last prompt from the hook is kept on the session', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'UserPromptSubmit', prompt: 'fix the build' });
  assert.equal(manager.list()[0].lastPrompt, 'fix the build');
});

test('rename stores a trimmed name that replaces the generated title, and an empty one clears it', async () => {
  const { dir, manager, changes } = setup();
  const { id } = await manager.create({ cwd: dir, prompt: 'hello' });
  const before = changes.length;
  await manager.rename(id, '  Billing fix  ');
  assert.equal(manager.list()[0].name, 'Billing fix');
  assert.equal(manager.list()[0].title, 'Billing fix');
  assert.equal(changes.length, before + 1);
  await manager.rename(id, '   ');
  assert.equal(manager.list()[0].name, undefined);
  assert.equal(manager.list()[0].title, `${path.basename(dir)}: hello`);
});

test('rename refuses a name over 80 characters, a non-string and an unknown session, and keeps the old name', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir, name: 'first' });
  await manager.rename(id, 'x'.repeat(80));
  await assert.rejects(manager.rename(id, 'x'.repeat(81)), { status: 400, message: /80/ });
  await assert.rejects(manager.rename(id, 7), { status: 400 });
  await assert.rejects(manager.rename('ghost', 'a'), { status: 404 });
  assert.equal(manager.list()[0].name, 'x'.repeat(80));
});

test('a /rename in the session names it once, so a later rename here holds until the next /rename', async () => {
  const { dir, manager, changes } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.adoptTitles(id, { customTitle: '  Billing\nfix ', aiTitle: null });
  assert.equal(manager.list()[0].title, 'Billing fix');
  await manager.rename(id, 'Mine');
  manager.adoptTitles(id, { customTitle: 'Billing\nfix', aiTitle: null });
  assert.equal(manager.list()[0].name, 'Mine');
  await manager.rename(id, '');
  manager.adoptTitles(id, { customTitle: 'Billing fix', aiTitle: null });
  assert.equal(manager.list()[0].name, undefined);
  manager.adoptTitles(id, { customTitle: 'x'.repeat(90), aiTitle: null });
  assert.equal(manager.list()[0].name, 'x'.repeat(80));
  const before = changes.length;
  manager.adoptTitles(id, { customTitle: 'x'.repeat(90), aiTitle: null });
  manager.adoptTitles('ghost', { customTitle: 'y', aiTitle: 'z' });
  assert.equal(changes.length, before);
});

test('the title claude gave stands in for a plain session without a name, but not for an action or a name', async () => {
  const { dir, manager } = setup();
  const plain = await manager.create({ cwd: dir, prompt: 'hello' });
  manager.adoptTitles(plain.id, { customTitle: null, aiTitle: 'Fix the login' });
  const action = await manager.launchAction({ action: 'review', item: ITEM, repo: dir });
  manager.adoptTitles(action.id, { customTitle: null, aiTitle: 'Review widgets' });
  const titles = Object.fromEntries(manager.list().map((s) => [s.id, s.title]));
  assert.equal(titles[plain.id], 'Fix the login');
  assert.equal(titles[action.id], 'review #42: octo/widgets');
  await manager.rename(plain.id, 'Mine');
  assert.equal(manager.list().find((s) => s.id === plain.id).title, 'Mine');
});

test('a session works in its own folder, and one from outside in the checkout above it or the repository of its worktree', async () => {
  const { dir, manager } = setup();
  const repo = path.join(dir, 'repo');
  const plainFolder = path.join(dir, 'notes', 'deep');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'pkg', 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.claude', 'worktrees', 'fix', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.claude', 'worktrees', 'fix', '.git'), 'gitdir: elsewhere\n');
  fs.mkdirSync(plainFolder, { recursive: true });
  const own = await manager.create({ cwd: path.join(repo, 'pkg') });
  const outside = (id, cwd) => manager.hook({ session: id, event: 'Stop', external: true, cwd });
  outside('inner', path.join(repo, 'pkg', 'src'));
  outside('tree', path.join(repo, '.claude', 'worktrees', 'fix', 'pkg'));
  outside('loose', plainFolder);
  const real = (p) => fs.realpathSync.native(p);
  const where = Object.fromEntries(manager.list().map((s) => [s.id, s.workspace]));
  assert.deepEqual(where, { [own.id]: real(path.join(repo, 'pkg')), inner: real(repo), tree: real(repo), loose: real(plainFolder) });
});

test('a session outside foreman can be renamed and named by /rename while it lives', async () => {
  const { dir, manager } = setup();
  manager.hook({ session: 'out', event: 'Stop', external: true, cwd: dir });
  await manager.rename('out', 'Elsewhere');
  assert.equal(manager.list()[0].title, 'Elsewhere');
  manager.adoptTitles('out', { customTitle: 'Renamed there', aiTitle: null });
  assert.equal(manager.list()[0].name, 'Renamed there');
  assert.ok(!fs.existsSync(path.join(dir, 'sessions.json')));
});

test('a session can be named when it is created or launched, and an overlong name refuses the launch and leaves nothing behind', async () => {
  const { dir, manager } = setup();
  const plain = await manager.create({ cwd: dir, name: ' Spike ' });
  assert.equal(plain.name, 'Spike');
  const action = await manager.launchAction({ action: 'review', item: ITEM, repo: dir, name: 'Hotfix' });
  assert.equal(action.name, 'Hotfix');
  await assert.rejects(manager.create({ cwd: dir, name: 'x'.repeat(81) }), { status: 400 });
  assert.equal(manager.list().length, 2);
});

test('a hook for an unknown session is reported as unknown', () => {
  assert.equal(setup().manager.hook({ session: 'ghost', event: 'Stop' }), false);
});

test('a pty exit ends the session with its code, and state is persisted across a restart', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir, prompt: 'p' });
  manager.exited(id, 9);
  const view = manager.list()[0];
  assert.equal(view.state, 'ended');
  assert.equal(view.exitCode, 9);
  const reloaded = createSessionManager({
    registry: createRegistry(path.join(dir, 'sessions.json')), getHost: async () => ({}), getConfig: () => ({ actions: [] }), port: 1, env: {}, resolveClaude: () => 'c', newId: () => 'x', now: () => T0, onChange() {},
  });
  assert.equal(reloaded.list()[0].state, 'ended');
});

test('resume starts claude --resume in the same cwd and sets the session back to starting', async () => {
  const { dir, calls, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  await assert.rejects(manager.resume(id), { status: 409 });
  manager.exited(id, 0);
  const s = await manager.resume(id);
  assert.equal(s.state, 'starting');
  assert.equal(s.endedAt, undefined);
  const [, spec] = calls.at(-1);
  assert.deepEqual(spec.args, ['--resume', id]);
  assert.equal(spec.cwd, path.resolve(dir));
  assert.equal(spec.env.FOREMAN_SESSION, id);
  await assert.rejects(manager.resume('ghost'), { status: 404 });
});

test('a claude run inside a session neither ends it nor changes what it shows, and the session goes on', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
  const own = path.join(dir, 'own.jsonl');
  hook('SessionStart', id, { source: 'startup', transcriptPath: own });
  hook('UserPromptSubmit', id, { prompt: 'run the script' });
  hook('SessionStart', 'nested', { source: 'startup', transcriptPath: path.join(dir, 'nested.jsonl') });
  hook('UserPromptSubmit', 'nested', { prompt: 'summarize' });
  hook('Stop', 'nested');
  assert.equal(hook('SessionEnd', 'nested', { reason: 'other' }), true, 'known, and left aside');
  const [s] = manager.list();
  assert.deepEqual([s.state, s.lastPrompt, s.transcript], ['working', 'run the script', own]);
  hook('Stop', id);
  assert.equal(manager.list()[0].state, 'idle');
  hook('SessionEnd', id, { reason: 'prompt_input_exit' });
  assert.equal(manager.list()[0].state, 'ended');
});

test('/clear and /resume move a session to another conversation without ending it, and only that one is heard then', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
  const state = () => manager.list()[0].state;
  hook('SessionStart', id, { source: 'startup' });
  for (const [from, to, why] of [[id, 'c2', 'clear'], ['c2', id, 'resume']]) {
    hook('SessionEnd', from, { reason: why });
    assert.equal(state(), 'idle', why);
    hook('SessionStart', to, { source: why });
    hook('UserPromptSubmit', from, { prompt: 'late' });
    assert.equal(state(), 'idle', `${why}: the one it left is not heard`);
    hook('UserPromptSubmit', to, { prompt: 'go on' });
    assert.equal(state(), 'working', why);
    hook('Stop', to);
  }
  hook('SessionEnd', id, { reason: 'clear' });
  manager.exited(id, 0);
  assert.equal(state(), 'ended', 'the exit ends it between two conversations too');
});

test('resume, Restart and Resume them go back to the conversation a /clear moved to, or to the first one when claude has no other', async () => {
  const { dir, calls, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
  const file = (conversation) => path.join(dir, `${conversation}.jsonl`);
  const start = (conversation, source) => hook('SessionStart', conversation, { source, transcriptPath: file(conversation) });
  const resumed = () => calls.at(-1)[1].args;
  start(id, 'startup');
  hook('SessionEnd', id, { reason: 'clear' });
  start('c2', 'clear');
  manager.exited(id, 0);
  await manager.resume(id);
  assert.deepEqual(resumed(), ['--resume', id], 'claude kept nothing of c2');

  start(id, 'resume');
  hook('SessionEnd', id, { reason: 'clear' });
  start('c2', 'clear');
  fs.writeFileSync(file('c2'), '');
  manager.lost(id);
  assert.deepEqual((await manager.resumeCut()).map((r) => r.resumed), [true]);
  assert.deepEqual(resumed(), ['--resume', 'c2']);
  assert.equal(calls.at(-1)[1].env.FOREMAN_SESSION, id, 'still the same session');
  start('c2', 'resume');
  hook('UserPromptSubmit', 'c2', { prompt: 'go on' });
  assert.equal(manager.list()[0].state, 'working');
  manager.exited(id, 0);
  await manager.resume(id);
  assert.deepEqual(resumed(), ['--resume', 'c2'], 'and again the next time');
});

test('when the start of the next conversation was lost, my next prompt names it', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
  hook('SessionStart', id, { source: 'startup', transcriptPath: path.join(dir, `${id}.jsonl`) });
  hook('SessionEnd', id, { reason: 'clear' });
  hook('PostToolUse', 'c2');
  assert.equal(manager.list()[0].conversation, null, 'only a prompt is taken for it');
  hook('UserPromptSubmit', 'c2', { prompt: 'go on' });
  assert.deepEqual([manager.list()[0].state, manager.list()[0].transcript], ['working', path.join(dir, 'c2.jsonl')]);
  hook('Notification', 'c2', { notificationType: 'permission_prompt', message: 'May I?' });
  assert.equal(manager.list()[0].state, 'waiting');
});

test('a claude that a SessionEnd hook runs between two conversations is not taken for the next one', async () => {
  for (const [reason, source] of [['clear', 'clear'], ['resume', 'resume'], ['resume', 'fork']]) {
    const { dir, calls, manager } = setup();
    const { id } = await manager.create({ cwd: dir });
    const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
    const now = () => { const { state, conversation, lastPrompt, transcript } = manager.list()[0]; return { state, conversation, lastPrompt, transcript }; };
    hook('SessionStart', id, { source: 'startup', transcriptPath: path.join(dir, `${id}.jsonl`) });
    hook('SessionEnd', id, { reason });
    const between = now();
    for (const inner of ['n1', 'n2']) {
      hook('SessionStart', inner, { source: 'startup', transcriptPath: path.join(dir, `${inner}.jsonl`) });
      hook('UserPromptSubmit', inner, { prompt: 'summarize it' });
      hook('Stop', inner);
      hook('SessionEnd', inner, { reason: 'other' });
      assert.deepEqual(now(), between);
    }
    hook('SessionStart', 'c2', { source, transcriptPath: path.join(dir, 'c2.jsonl') });
    hook('UserPromptSubmit', 'c2', { prompt: 'go on' });
    assert.deepEqual(now(), { state: 'working', conversation: 'c2', lastPrompt: 'go on', transcript: path.join(dir, 'c2.jsonl') });
    assert.deepEqual(manager.list()[0].conversations, ['c2'], 'nor kept as one it was in');
    assert.equal(manager.list()[0].inner, undefined, 'their ids go once the next one is here');
    hook('Notification', 'c2', { notificationType: 'permission_prompt', message: 'May I?' });
    assert.equal(now().state, 'waiting');
    for (const name of ['n1', 'n2', 'c2']) fs.writeFileSync(path.join(dir, `${name}.jsonl`), '');
    hook('SessionEnd', 'c2', { reason: 'prompt_input_exit' });
    assert.equal(now().state, 'ended');
    await manager.resume(id);
    assert.deepEqual(calls.at(-1)[1].args.slice(0, 2), ['--resume', 'c2']);
  }
});

test('a claude that a SessionEnd hook runs to go back to the conversation a /clear left is not taken for the next one', async () => {
  for (const [inner, source] of [['id-1', 'resume'], ['n1', 'fork']]) {
    const { dir, calls, manager } = setup();
    const { id } = await manager.create({ cwd: dir });
    const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
    hook('SessionStart', id, { source: 'startup', transcriptPath: path.join(dir, `${id}.jsonl`) });
    hook('SessionEnd', id, { reason: 'clear' });
    hook('SessionStart', inner, { source, transcriptPath: path.join(dir, `${inner}.jsonl`) });
    hook('UserPromptSubmit', inner, { prompt: 'summarize it' });
    hook('Stop', inner);
    hook('SessionEnd', inner, { reason: 'other' });
    assert.deepEqual([manager.list()[0].state, manager.list()[0].conversation, manager.list()[0].lastPrompt], ['idle', null, undefined]);
    hook('SessionStart', 'c2', { source: 'clear', transcriptPath: path.join(dir, 'c2.jsonl') });
    hook('Notification', 'c2', { notificationType: 'permission_prompt', message: 'May I?' });
    const [s] = manager.list();
    assert.deepEqual([s.state, s.conversation, s.inner, s.leftBy], ['waiting', 'c2', undefined, undefined]);
    fs.writeFileSync(path.join(dir, 'c2.jsonl'), '');
    manager.exited(id, 0);
    await manager.resume(id);
    assert.deepEqual(calls.at(-1)[1].args.slice(0, 2), ['--resume', 'c2']);
  }
});

test('a /resume is followed also when the start of the conversation a /clear moved to was lost', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
  hook('SessionStart', id, { source: 'startup' });
  hook('SessionEnd', id, { reason: 'clear' });
  hook('SessionEnd', 'c2', { reason: 'resume' });
  hook('SessionStart', id, { source: 'resume' });
  hook('UserPromptSubmit', id, { prompt: 'go on' });
  assert.deepEqual([manager.list()[0].state, manager.list()[0].conversation], ['working', id]);
});

test('with the start of the next conversation lost too, my prompt still names it after a claude that a hook ran', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, conversation, more) => manager.hook({ session: id, event, conversation, ...more });
  hook('SessionStart', id, { source: 'startup' });
  hook('SessionEnd', id, { reason: 'clear' });
  hook('SessionStart', 'n1', { source: 'startup' });
  hook('UserPromptSubmit', 'n1', { prompt: 'summarize it' });
  hook('SessionEnd', 'n1', { reason: 'other' });
  hook('UserPromptSubmit', 'c2', { prompt: 'go on' });
  const { state, conversation, inner } = manager.list()[0];
  assert.deepEqual([state, conversation, inner], ['working', 'c2', undefined]);
});

test('a session takes the conversation it starts with, whatever its id, and a hook that names none is heard as before', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart', conversation: 'other', source: 'resume' });
  manager.hook({ session: id, event: 'UserPromptSubmit', conversation: 'other', prompt: 'x' });
  assert.equal(manager.list()[0].state, 'working');
  manager.hook({ session: id, event: 'SessionEnd' });
  assert.equal(manager.list()[0].state, 'ended');
});

test('a resume right after SessionEnd waits for the old process to exit, and says so when it does not', async () => {
  const ptys = [{ id: 'id-1', alive: true }];
  const { dir, manager, calls } = setup({ ptys, exitWait: 1000 });
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionEnd' });
  setTimeout(() => { ptys[0].alive = false; }, 250);
  const resumed = await manager.resume(id);
  assert.equal(resumed.state, 'starting');
  const spawns = calls.filter(([c]) => c === 'spawn');
  assert.equal(spawns.length, 2);
  assert.deepEqual(spawns[1][1].args, ['--resume', id]);

  const stuck = setup({ ptys: [{ id: 'id-1', alive: true }], exitWait: 200 });
  const { id: other } = await stuck.manager.create({ cwd: stuck.dir });
  stuck.manager.hook({ session: other, event: 'SessionEnd' });
  await assert.rejects(stuck.manager.resume(other), { status: 409, message: /still stopping/ });
  assert.equal(stuck.manager.list()[0].state, 'ended');
});

test('resume runs in the directory the session really ran in, and falls back to the original one when it is gone', async () => {
  const { dir, calls, manager } = setup();
  const worktree = fs.mkdtempSync(path.join(dir, 'wt-'));
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart', cwd: worktree, transcriptPath: path.join(dir, 'abc.jsonl') });
  assert.deepEqual([manager.list()[0].actualCwd, manager.list()[0].transcript], [worktree, path.join(dir, 'abc.jsonl')]);
  manager.exited(id, 0);
  const resumed = await manager.resume(id);
  assert.equal(calls.at(-1)[1].cwd, worktree);
  assert.equal(resumed.cwd, path.resolve(dir));
  manager.exited(id, 0);
  fs.rmSync(worktree, { recursive: true });
  await manager.resume(id);
  assert.equal(calls.at(-1)[1].cwd, path.resolve(dir));
});

test('resume also starts at the size the page asked for', async () => {
  const { dir, calls, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.exited(id, 0);
  await manager.resume(id, { cols: 200, rows: 60 });
  assert.deepEqual([calls.at(-1)[1].cols, calls.at(-1)[1].rows], [200, 60]);
});

test('kill asks the host to kill a live session and refuses an unknown one', async () => {
  const { dir, calls, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  await manager.kill(id);
  assert.deepEqual(calls.at(-1), ['kill', id]);
  await assert.rejects(manager.kill('ghost'), { status: 404 });
});

test('list titles a session by its folder and the start of its prompt', async () => {
  const { dir, manager } = setup();
  await manager.create({ cwd: dir, prompt: 'x'.repeat(100) });
  await manager.create({ cwd: dir });
  const [a, b] = manager.list();
  assert.equal(a.title, `${path.basename(dir)}: ${'x'.repeat(60)}`);
  assert.equal(b.title, path.basename(dir));
});

test('reconcile ends live sessions whose pty is gone or dead and keeps the ones still running', async () => {
  const { dir, manager, host } = setup();
  const a = await manager.create({ cwd: dir });
  const b = await manager.create({ cwd: dir });
  const c = await manager.create({ cwd: dir });
  host.list = async () => [{ id: a.id, alive: true }, { id: b.id, alive: false, exitCode: 4 }];
  await manager.reconcile();
  const byId = Object.fromEntries(manager.list().map((s) => [s.id, s]));
  assert.equal(byId[a.id].state, 'starting');
  assert.equal(byId[b.id].state, 'ended');
  assert.equal(byId[b.id].exitCode, 4);
  assert.equal(byId[c.id].state, 'ended');
});

test('reconcile leaves alone a session created while it waited for the host list', async () => {
  const { dir, manager, host } = setup();
  let answer;
  host.list = () => new Promise((resolve) => { answer = resolve; });
  const pending = manager.reconcile();
  const fresh = await manager.create({ cwd: dir });
  answer([]);
  await pending;
  assert.equal(manager.list().find((s) => s.id === fresh.id).state, 'starting');
});

test('an isolated action launches claude in the repo with a named worktree and the rendered prompt, and the session records where it came from', async () => {
  const { dir, calls, manager } = setup();
  const s = await manager.launchAction({ action: 'review', item: ITEM, repo: dir, cols: 100, rows: 40 });
  const [, spec] = calls[0];
  assert.deepEqual(spec.args, ['--session-id', 'id-1', '--worktree=review-42', 'Review https://example.com/octo/widgets/pull/42']);
  assert.equal(spec.cwd, path.resolve(dir));
  assert.deepEqual([spec.cols, spec.rows], [100, 40]);
  assert.deepEqual([s.action, s.key, s.repo, s.worktree], ['review', '42', 'octo/widgets', 'review-42']);
  assert.equal(s.title, 'review #42: octo/widgets');
  assert.deepEqual(manager.list()[0], s);
});

test('a bare key launches a non-isolated action with no worktree flag and the folder name as the repo', async () => {
  const { dir, calls, manager } = setup();
  const s = await manager.launchAction({ action: 'fix', key: '9', repo: dir });
  assert.deepEqual(calls[0][1].args, ['--session-id', 'id-1', 'Fix 9']);
  assert.equal(s.worktree, undefined);
  assert.equal(s.repo, path.basename(dir));
});

test('a repo with a live non-isolated session refuses another non-isolated launch with 409; ended or isolated sessions do not block', async () => {
  const { dir, manager } = setup();
  const first = await manager.launchAction({ action: 'fix', key: '1', repo: dir });
  await assert.rejects(manager.launchAction({ action: 'fix', key: '2', repo: dir }), { status: 409, message: /already has a live session/ });
  await manager.launchAction({ action: 'review', item: ITEM, repo: dir });
  manager.exited(first.id, 0);
  await manager.launchAction({ action: 'fix', key: '3', repo: dir });
  assert.equal(manager.list().length, 3);
});

test('a plain New session in a repo counts as its live checkout', async () => {
  const { dir, manager } = setup();
  await manager.create({ cwd: dir });
  await assert.rejects(manager.launchAction({ action: 'fix', key: '1', repo: dir }), { status: 409 });
});

test('the same worktree twice in one repo while live is refused with 409', async () => {
  const { dir, manager } = setup();
  const first = await manager.launchAction({ action: 'review', item: ITEM, repo: dir });
  await assert.rejects(manager.launchAction({ action: 'review', item: ITEM, repo: dir }), { status: 409, message: /review-42/ });
  manager.exited(first.id, 0);
  await manager.launchAction({ action: 'review', item: ITEM, repo: dir });
});

test('a launch that is refused or fails to spawn leaves no session behind', async () => {
  const { dir, manager, host } = setup();
  await assert.rejects(manager.launchAction({ action: 'ghost', key: '1', repo: dir }), { status: 400, message: /unknown action/ });
  await assert.rejects(manager.launchAction({ action: 'fix', key: '1', repo: path.join(dir, 'nope') }), { status: 400, message: /directory/ });
  await assert.rejects(manager.launchAction({ action: 'review', key: '1', repo: dir }), { status: 400, message: /\{url\}/ });
  host.failSpawn = true;
  await assert.rejects(manager.launchAction({ action: 'fix', key: '1', repo: dir }), /boom/);
  assert.deepEqual(manager.list(), []);
});

const SCHEDULED = [
  { id: 'digest', label: 'Digest', prompt: 'Summarize the week', appliesTo: [], isolated: false },
  { id: 'nightly', label: 'Nightly', prompt: 'Check the build', appliesTo: [], isolated: true },
];

test('a scheduled launch runs a placeholder-free action in the repo with no key, and an isolated one gets a worktree stamped with the time', async () => {
  const { dir, calls, manager } = setup({ actions: SCHEDULED });
  const plain = await manager.launchScheduled({ action: 'digest', repo: dir });
  assert.deepEqual(calls[0][1].args, ['--session-id', 'id-1', 'Summarize the week']);
  assert.deepEqual([plain.action, plain.key, plain.repo, plain.worktree], ['digest', undefined, path.basename(dir), undefined]);
  assert.equal(plain.title, `digest: ${path.basename(dir)}`);
  const isolated = await manager.launchScheduled({ action: 'nightly', repo: dir });
  assert.deepEqual(calls[1][1].args, ['--session-id', 'id-2', '--worktree=nightly-20260101-000000-000', 'Check the build']);
  assert.equal(isolated.worktree, 'nightly-20260101-000000-000');
});

test('a scheduled launch obeys the one-checkout rule and refuses an action that needs a key', async () => {
  const { dir, manager } = setup({ actions: [...SCHEDULED, ...ACTIONS] });
  await manager.launchScheduled({ action: 'digest', repo: dir });
  await assert.rejects(manager.launchScheduled({ action: 'digest', repo: dir }), { status: 409 });
  await assert.rejects(manager.launchScheduled({ action: 'fix', repo: dir }), { status: 400, message: /\{key\}/ });
});

test('a launch with neither item nor key runs a placeholder-free action, stamped like a scheduled one, and refuses an action with placeholders', async () => {
  const { dir, calls, manager } = setup({ actions: [...SCHEDULED, ...ACTIONS] });
  const s = await manager.launchAction({ action: 'nightly', repo: dir });
  assert.deepEqual(calls[0][1].args, ['--session-id', 'id-1', '--worktree=nightly-20260101-000000-000', 'Check the build']);
  assert.equal(s.key, undefined);
  await assert.rejects(manager.launchAction({ action: 'fix', repo: dir }), { status: 400, message: /\{key\}/ });
  await assert.rejects(manager.launchAction({ action: 'fix', key: 'abc', repo: dir }), { status: 400, message: /key/ });
});

const checkout = (dir) => fs.mkdirSync(path.join(dir, '.git', 'info'), { recursive: true });

test('a busy repository names the session in the way, and a chosen worktree goes around it under a free name', async () => {
  const { dir, manager, calls } = setup();
  checkout(dir);
  await manager.launchAction({ action: 'fix', key: '1', repo: dir });
  await assert.rejects(manager.launchAction({ action: 'fix', key: '1', repo: dir }), { status: 409, session: 'id-1', worktree: true });
  const names = [];
  for (let n = 0; n < 2; n += 1) names.push((await manager.launchAction({ action: 'fix', key: '1', repo: dir, worktree: true })).worktree);
  assert.deepEqual(names, ['fix-1', 'fix-1-2']);
  assert.ok(calls.at(-1)[1].args.includes('--worktree=fix-1-2'));
});

test('a plain session can have its own worktree, only in a git repository, and the repository ignores the folder once', async () => {
  const { dir, manager } = setup();
  await assert.rejects(manager.create({ cwd: dir, worktree: true }), { status: 400, message: /needs a git repository/ });
  checkout(dir);
  const exclude = path.join(dir, '.git', 'info', 'exclude');
  fs.writeFileSync(exclude, '*.log');
  assert.equal((await manager.create({ cwd: dir, worktree: true })).worktree, 'session-id-2');
  await manager.create({ cwd: dir, worktree: true });
  await manager.create({ cwd: dir });
  assert.equal(fs.readFileSync(exclude, 'utf8'), '*.log\n.claude/worktrees/\n');
});

test('an action with its own folder opens there, whatever repository was asked for', async () => {
  const notes = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-notes-'));
  const { dir, manager, calls } = setup({ actions: [{ id: 'note', label: 'Note', prompt: 'Note it', appliesTo: [], isolated: false, cwd: notes }] });
  await manager.launchAction({ action: 'note', repo: dir });
  assert.equal(calls[0][1].cwd, notes);
  manager.exited('id-1', 0);
  await manager.launchScheduled({ action: 'note' });
  assert.equal(calls[1][1].cwd, notes);
});

test('a park ends with my next prompt or a new wait, not with the wait it was parked in or a message of Claude itself', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  const hook = (event, more) => manager.hook({ session: id, event, ...more });
  const parked = () => manager.list()[0].parked?.reason;
  const wait = { notificationType: 'permission_prompt' };
  hook('Notification', wait);
  assert.throws(() => manager.park(id, ' '), { status: 400 });
  assert.throws(() => manager.park('ghost', 'x'), { status: 404 });
  manager.park(id, ' QA ');
  hook('Notification', wait);
  hook('UserPromptSubmit', { prompt: '<task-notification>' });
  assert.equal(parked(), 'QA');
  hook('Notification', wait);
  assert.equal(parked(), undefined);
  manager.park(id, 'QA');
  hook('UserPromptSubmit', { prompt: 'go on' });
  assert.equal(parked(), undefined);
  manager.park(id, 'QA');
  manager.unpark(id);
  assert.equal(parked(), undefined);
  manager.park(id, 'QA');
  manager.exited(id, 0);
  assert.equal(parked(), undefined);
  assert.throws(() => manager.park(id, 'x'), { status: 409 });
});

test('a session outside foreman is listed while it lives, can be parked but not killed, and is never stored', async () => {
  let alive = null;
  const { dir, manager } = setup({ running: async () => alive });
  const hook = (session, event, more) => manager.hook({ session, event, external: true, cwd: dir, ...more });
  assert.equal(hook('out', 'UserPromptSubmit', { prompt: 'hi' }), true);
  const [s] = manager.list();
  assert.deepEqual([s.id, s.external, s.state, s.lastPrompt, s.activity.prompts], ['out', true, 'working', 'hi', 1]);
  manager.park('out', 'QA');
  await assert.rejects(manager.kill('out'), { status: 404 });
  assert.ok(!fs.existsSync(path.join(dir, 'sessions.json')));
  await manager.pruneOutside();
  assert.equal(manager.list().length, 1);
  hook('out', 'SessionEnd');
  assert.deepEqual(manager.list(), []);
  hook('dead', 'Stop');
  alive = new Set(['other']);
  await manager.pruneOutside();
  assert.deepEqual(manager.list(), []);
  assert.equal(hook('../x', 'Stop'), false);
});

test('outside sessions can be turned off, and one foreman already knows is not listed twice', async () => {
  const off = setup({ showExternalSessions: false });
  off.manager.hook({ session: 'out', event: 'Stop', external: true, cwd: off.dir });
  assert.deepEqual(off.manager.list(), []);
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionEnd', external: true, cwd: dir });
  assert.deepEqual(manager.list().map((s) => s.state), ['starting']);
});

const TUNED = [
  { id: 'review', label: 'Review', prompt: 'Review {url}', appliesTo: ['github-review'], isolated: false, model: 'opus', effort: 'high', permissionMode: 'plan' },
  { id: 'digest', label: 'Digest', prompt: 'Summarize', appliesTo: [], isolated: false, effort: 'low', permissionMode: 'dontAsk' },
];

test('an action starts with its model, effort and permission mode, from an item and from a schedule, and resumes with them', async () => {
  const { dir, calls, manager } = setup({ actions: TUNED });
  const s = await manager.launchAction({ action: 'review', item: ITEM, repo: dir });
  const flags = ['--model=opus', '--effort=high', '--permission-mode=plan'];
  assert.deepEqual(calls.at(-1)[1].args.slice(2, -1), flags);
  manager.exited(s.id, 0);
  await manager.resume(s.id);
  assert.deepEqual(calls.at(-1)[1].args, ['--resume', s.id, ...flags]);
  manager.exited(s.id, 0);
  await manager.launchScheduled({ action: 'digest', repo: dir });
  assert.deepEqual(calls.at(-1)[1].args.slice(2), ['--effort=low', '--permission-mode=dontAsk', 'Summarize']);
});

test('the options of one launch replace those of the action, also back to the default, and leave the action as it was', async () => {
  const { dir, calls, manager } = setup({ actions: TUNED });
  const s = await manager.launchAction({ action: 'review', item: ITEM, repo: dir, options: { model: 'haiku', effort: '' } });
  assert.deepEqual(calls.at(-1)[1].args.slice(2, -1), ['--model=haiku']);
  assert.deepEqual([s.model, s.effort, s.permissionMode], ['haiku', undefined, undefined]);
  manager.exited(s.id, 0);
  await manager.resume(s.id);
  assert.deepEqual(calls.at(-1)[1].args, ['--resume', s.id, '--model=haiku']);
  manager.exited(s.id, 0);
  await manager.launchAction({ action: 'review', item: ITEM, repo: dir });
  assert.equal(calls.at(-1)[1].args[2], '--model=opus');
});

test('a plain session takes options too, and one that is not allowed starts nothing', async () => {
  const { dir, calls, manager } = setup({ actions: TUNED });
  await manager.create({ cwd: dir, options: { effort: 'max', permissionMode: 'auto' } });
  assert.deepEqual(calls[0][1].args, ['--session-id', 'id-1', '--effort=max', '--permission-mode=auto']);
  const options = { permissionMode: 'bypassPermissions' };
  await assert.rejects(manager.create({ cwd: dir, options }), { status: 400, message: /permissionMode/ });
  await assert.rejects(manager.launchAction({ action: 'digest', repo: dir, options }), { status: 400, message: /permissionMode/ });
  for (const odd of [null, 'opus', []]) await assert.rejects(manager.create({ cwd: dir, options: odd }), { status: 400, message: /options/ });
  assert.equal(calls.length, 1);
});

test('dismissing a session tells the server, which may clear what Claude kept for it', async () => {
  const dismissed = [];
  const { dir, manager } = setup({ ptys: [{ id: 'id-1', alive: false }], running: async () => new Set(), onDismissed: (id) => dismissed.push(id) });
  const { id } = await manager.create({ cwd: dir });
  manager.exited(id, 0);
  await manager.dismiss(id);
  assert.deepEqual(dismissed, [id]);
});

// Ends the conversation a session is in and starts another one there, as /clear and /resume do.
function moveTo(manager, id, to, why = 'clear', from = manager.list().find((s) => s.id === id).conversation ?? id) {
  manager.hook({ session: id, event: 'SessionEnd', conversation: from, reason: why });
  manager.hook({ session: id, event: 'SessionStart', conversation: to, source: why });
}

test('dismissing a session gives up every conversation it was in, but not one another session is in too', async () => {
  const dismissed = [];
  const { dir, manager } = setup({ running: async () => new Set(), onDismissed: (id) => dismissed.push(id) });
  const a = await manager.create({ cwd: dir });
  const b = await manager.create({ cwd: dir });
  for (const { id } of [a, b]) manager.hook({ session: id, event: 'SessionStart', conversation: id, source: 'startup' });
  for (const to of ['c2', 'c3']) moveTo(manager, a.id, to);
  moveTo(manager, a.id, a.id, 'resume');
  moveTo(manager, b.id, 'c3', 'resume');
  assert.deepEqual(manager.list()[0].conversations, ['c2', 'c3'], 'its own id is not one it moved to');
  manager.exited(a.id, 0);
  await manager.dismiss(a.id);
  assert.deepEqual(dismissed, [a.id, 'c2']);
});

test('dismissing a session keeps what claude has of a conversation open in another terminal, and all of it when that is unknown', async () => {
  for (const [open, gone] of [[['c2'], ['id-1']], [['id-1'], ['c2']], [[], ['id-1', 'c2']], [null, []]]) {
    for (const showExternalSessions of [true, false]) {
      const dismissed = [];
      const { dir, manager } = setup({ showExternalSessions, running: async () => open && new Set(open), onDismissed: (id) => dismissed.push(id) });
      const { id } = await manager.create({ cwd: dir });
      manager.hook({ session: id, event: 'SessionStart', conversation: id, source: 'startup' });
      moveTo(manager, id, 'c2');
      manager.exited(id, 0);
      manager.hook({ session: 'c2', event: 'SessionStart', external: true, cwd: dir });
      await manager.dismiss(id);
      assert.deepEqual(manager.list(), []);
      assert.deepEqual(dismissed, gone);
    }
  }
});

test('a /clear in a claude run inside a session does not move the session', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart', conversation: id, source: 'startup' });
  manager.hook({ session: id, event: 'SessionStart', conversation: 'n1', source: 'startup' });
  moveTo(manager, id, 'n2', 'clear', 'n1');
  manager.hook({ session: id, event: 'SessionEnd', conversation: 'n2', reason: 'other' });
  const [session] = manager.list();
  assert.deepEqual([session.state, session.conversation ?? id], ['idle', id]);
});

test('an error of the conversation a /clear left is not shown for the next one', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart', conversation: id, source: 'startup' });
  manager.hook({ session: id, event: 'StopFailure', conversation: id, error: 'rate_limit' });
  assert.equal(manager.list()[0].stopped.why, 'rate_limit');
  moveTo(manager, id, 'c2');
  assert.deepEqual([manager.list()[0].state, manager.list()[0].stopped], ['idle', null]);
});

test('the conversation a session moved to is not listed again when it is resumed in another terminal', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart', conversation: id, source: 'startup' });
  moveTo(manager, id, 'c2');
  manager.exited(id, 0);
  const outside = (session) => manager.hook({ session, event: 'SessionStart', external: true, cwd: dir });
  assert.equal(outside('c2'), true);
  assert.deepEqual(manager.list().map((s) => s.id), [id]);
  outside('c9');
  assert.deepEqual(manager.list().map((s) => s.id), [id, 'c9']);
});

test('a restart that took the pty-host along marks its sessions, which come back together or are let be', async () => {
  const { dir, manager, host, calls } = setup();
  const a = await manager.create({ cwd: dir });
  const b = await manager.create({ cwd: dir });
  const c = await manager.create({ cwd: dir });
  host.list = async () => [{ id: c.id, alive: false, exitCode: 0 }];
  await manager.reconcile();
  const byId = () => Object.fromEntries(manager.list().map((s) => [s.id, s]));
  assert.deepEqual([byId()[a.id].cutShort, byId()[b.id].cutShort, byId()[c.id].cutShort], [true, true, undefined], 'one that exited by itself was not cut short');
  host.list = async () => [];
  const results = await manager.resumeCut({ cols: 100, rows: 30 });
  assert.deepEqual(results.map((r) => [r.id, r.resumed]), [[a.id, true], [b.id, true]]);
  assert.equal(byId()[a.id].state, 'starting');
  assert.equal(byId()[a.id].cutShort, undefined, 'resumed, it is no longer marked');
  assert.deepEqual(calls.filter(([k]) => k === 'spawn').slice(-2).map(([, spec]) => spec.args.slice(0, 2)), [['--resume', a.id], ['--resume', b.id]]);
});

test('a session the pty-host no longer knows is cut short, and Not now clears the marks', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.lost(id);
  assert.equal(manager.list()[0].state, 'ended');
  assert.equal(manager.list()[0].cutShort, true);
  manager.forgetCut();
  assert.equal(manager.list()[0].cutShort, null);
  assert.deepEqual(await manager.resumeCut({}), []);
});

test('auto-review runs again beside a review left open, in a worktree of its own, and waits for one that is not done', async () => {
  const { dir, calls, manager } = setup();
  fs.mkdirSync(path.join(dir, '.git'));
  const again = (options) => manager.launchAction({ action: 'review', item: ITEM, repo: dir }, options);
  const beside = { auto: true };
  const first = await again(beside);
  assert.equal(first.worktree, 'review-42');
  await assert.rejects(again(beside), { status: 409 }, 'the first one is still starting');
  const event = (id, name, more) => manager.hook({ session: id, event: name, ...more });
  event(first.id, 'UserPromptSubmit');
  await assert.rejects(again(beside), { status: 409 }, 'working');
  event(first.id, 'Notification', { notificationType: 'permission_prompt' });
  await assert.rejects(again(beside), { status: 409 }, 'waiting for me');
  event(first.id, 'StopFailure', { error: 'rate_limit' });
  await assert.rejects(again(beside), { status: 409 }, 'stopped by an error');
  event(first.id, 'UserPromptSubmit');
  event(first.id, 'Stop');
  await assert.rejects(again(), { status: 409 }, 'a launch of mine still says that one is open');
  const second = await again(beside);
  assert.equal(second.worktree, 'review-42-2');
  assert.ok(calls.at(-1)[1].args.includes('--worktree=review-42-2'));
  await assert.rejects(again(beside), { status: 409 }, 'the second one is still starting');
  assert.equal(manager.list().length, 2);
});

test('a session runs in the folder of the account chosen for it, or of its action, and the default one sets none', async () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  const actions = [{ id: 'digest', label: 'Digest', prompt: 'Sum up', appliesTo: [], isolated: false, account: 'Work' }];
  const { dir, manager, calls } = setup({ accounts, actions });
  const folder = () => calls.at(-1)[1].env.CLAUDE_CONFIG_DIR;
  const own = await manager.create({ cwd: dir, options: { account: 'Work' } });
  assert.deepEqual([own.account, folder()], ['Work', '/h/.claude-work']);
  const plain = await manager.create({ cwd: dir });
  assert.deepEqual([plain.account, folder()], [undefined, undefined]);
  const count = calls.length;
  await assert.rejects(manager.create({ cwd: dir, options: { account: 'Nobody' } }), { status: 400, message: /unknown account: Nobody/ });
  assert.equal(calls.length, count);
  for (const { id } of [own, plain]) manager.exited(id, 0);
  const scheduled = await manager.launchScheduled({ action: 'digest', repo: dir });
  assert.deepEqual([scheduled.account, folder()], ['Work', '/h/.claude-work']);
  manager.exited(scheduled.id, 0);
  await manager.launchAction({ action: 'digest', repo: dir, options: { account: '' } });
  assert.equal(folder(), undefined, 'a launch that chose the default one overrides its action');
});

test('a session that names no account runs with that of its repository, from New session, an action or a schedule', async () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }, { name: 'Home', folder: '/h/.claude-home' }];
  const base = { label: 'Digest', prompt: 'Sum up', appliesTo: [], isolated: false };
  const actions = [{ ...base, id: 'digest' }, { ...base, id: 'mine', account: 'Default' }, { ...base, id: 'home', account: 'Home' }];
  const { dir, manager, calls } = setup({ accounts, actions });
  accounts[0].repos = [path.dirname(dir)];
  const started = async (launching) => {
    const { id, account } = await launching;
    const folder = calls.at(-1)[1].env.CLAUDE_CONFIG_DIR;
    manager.exited(id, 0);
    return [account, folder];
  };
  const work = ['Work', '/h/.claude-work'];
  assert.deepEqual(await started(manager.create({ cwd: dir })), work);
  assert.deepEqual(await started(manager.create({ cwd: dir, options: { account: '', model: 'opus' } })), work);
  assert.deepEqual(await started(manager.create({ cwd: dir, options: { account: 'Default' } })), [undefined, undefined]);
  assert.deepEqual(await started(manager.launchScheduled({ action: 'digest', repo: dir })), work);
  assert.deepEqual(await started(manager.launchAction({ action: 'mine', repo: dir })), [undefined, undefined]);
  assert.deepEqual(await started(manager.launchAction({ action: 'home', repo: dir })), ['Home', '/h/.claude-home']);
});

test('a session resumes in the folder of its account after the account is renamed, moved or removed', async () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  const { dir, manager, calls } = setup({ accounts });
  const { id } = await manager.create({ cwd: dir, options: { account: 'Work' } });
  const resumed = async () => {
    manager.exited(id, 0);
    const { account } = await manager.resume(id);
    return [account, calls.at(-1)[1].env.CLAUDE_CONFIG_DIR];
  };
  accounts[0] = { name: 'Job', folder: '/h/.claude-work' };
  assert.deepEqual(await resumed(), ['Job', '/h/.claude-work']);
  accounts[0] = { name: 'Work', folder: '/h/.claude-other' };
  assert.deepEqual(await resumed(), ['Work', '/h/.claude-work']);
  accounts.length = 0;
  assert.deepEqual(await resumed(), ['Work', '/h/.claude-work']);
});

test('foreman started from a session of another account still runs the default one in its own folder', async () => {
  const { dir, manager, calls } = setup({ accounts: [{ name: 'Work', folder: '/h/.claude-work' }], env: { PATH: 'x', CLAUDE_CONFIG_DIR: '/h/.claude-work' } });
  const { id } = await manager.create({ cwd: dir });
  assert.equal('CLAUDE_CONFIG_DIR' in calls.at(-1)[1].env, false);
  manager.exited(id, 0);
  await manager.resume(id);
  assert.equal('CLAUDE_CONFIG_DIR' in calls.at(-1)[1].env, false);
});

test('a session launched in the folder foreman was started with resumes there once Settings has an account', async () => {
  const accounts = [];
  const own = path.resolve('/h/.claude-own');
  const { dir, manager, calls } = setup({ accounts, env: { PATH: 'x', CLAUDE_CONFIG_DIR: own } });
  const { id, account } = await manager.create({ cwd: dir });
  assert.equal(account, undefined, 'with no accounts nothing new shows');
  manager.exited(id, 0);
  accounts.push({ name: 'Work', folder: path.resolve('/h/.claude-work') });
  const resumed = await manager.resume(id);
  assert.equal(calls.at(-1)[1].env.CLAUDE_CONFIG_DIR, own);
  assert.equal(resumed.account, '.claude-own', 'it is not Default');
  accounts.push({ name: 'Own', folder: own });
  assert.equal(manager.list()[0].account, 'Own');
});

test('what is open is asked while a dismissed session is still listed, since its account may be in no other place', async () => {
  const seen = [];
  const made = setup({ accounts: [{ name: 'Work', folder: '/h/.claude-work' }], running: async () => { seen.push(made.manager.list().map((s) => s.claudeDir)); return new Set(); } });
  const { id } = await made.manager.create({ cwd: made.dir, options: { account: 'Work' } });
  made.manager.exited(id, 0);
  await made.manager.dismiss(id);
  assert.deepEqual(seen, [['/h/.claude-work']]);
});

test('each change of a session of foreman is told with what it was, and none of one started outside', async () => {
  const told = [];
  const { dir, manager, host } = setup({ onStep: (before, after) => told.push([before?.state ?? null, after.state, after.title]) });
  await manager.create({ cwd: dir, name: 'mine' });
  manager.hook({ session: 'id-1', event: 'SessionStart' });
  manager.hook({ session: 'out-1', event: 'UserPromptSubmit', cwd: dir, prompt: 'x', external: true });
  manager.exited('id-1', 0);
  await manager.resume('id-1');
  assert.deepEqual(told, [[null, 'starting', 'mine'], ['starting', 'idle', 'mine'], ['idle', 'ended', 'mine'], ['ended', 'starting', 'mine']]);
  host.failSpawn = true;
  await assert.rejects(manager.create({ cwd: dir }));
  assert.equal(told.length, 4, 'one that did not start did nothing');
});

test('a message is pasted whole, without the characters a terminal obeys, and sent with an Enter of its own', async () => {
  const { dir, calls, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  await assert.rejects(manager.say(id, 'too soon'), { status: 409 });
  manager.hook({ session: id, event: 'SessionStart' });
  await manager.say(id, ' one\r\ntwo\x1b[201~\r\x03 ');
  assert.deepEqual(calls.slice(1), [['input', id, '\x1b[200~one\ntwo[201~\x1b[201~'], ['input', id, '\r']]);
  for (const text of [undefined, ' \x1b ', 'x'.repeat(20_001)]) await assert.rejects(manager.say(id, text), { status: 400 });
  await assert.rejects(manager.say('ghost', 'hi'), { status: 404 });
});

test('a message is refused while the session waits, and its Enter is not sent when a dialog opens after the paste', async () => {
  let asking = false;
  const { dir, calls, manager } = setup({ isAsking: () => asking });
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart' });
  const saying = manager.say(id, 'go on');
  asking = true;
  await assert.rejects(saying, { status: 409 });
  assert.deepEqual(calls.slice(1), [['input', id, '\x1b[200~go on\x1b[201~']]);
  await assert.rejects(manager.say(id, 'again'), { status: 409 });
  asking = false;
  manager.hook({ session: id, event: 'Notification', notificationType: 'permission_prompt' });
  await assert.rejects(manager.say(id, 'again'), { status: 409 });
  manager.hook({ session: 'out', external: true, cwd: dir, event: 'SessionStart' });
  await assert.rejects(manager.say('out', 'hi'), { status: 409 });
  assert.equal(calls.length, 2);
});

test('only the conversation a session is in counts as its own, and an answer from a phone ends its wait', async () => {
  const { dir, manager } = setup();
  const { id } = await manager.create({ cwd: dir });
  manager.hook({ session: id, event: 'SessionStart', conversation: id });
  assert.deepEqual([manager.isCurrent(id, id), manager.isCurrent(id, 'inner'), manager.isCurrent(id, undefined), manager.isCurrent('ghost', 'ghost')], [true, false, false, false]);
  manager.answered(id);
  assert.equal(manager.list()[0].state, 'idle');
  manager.hook({ session: id, event: 'Notification', conversation: id, notificationType: 'permission_prompt' });
  manager.answered(id);
  assert.deepEqual([manager.list()[0].state, manager.list()[0].waitingSince], ['working', null]);
  moveTo(manager, id, 'next');
  assert.deepEqual([manager.isCurrent(id, id), manager.isCurrent(id, 'next')], [false, true]);
});
