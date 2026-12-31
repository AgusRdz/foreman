import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOOK_EVENTS, hookCommand, hookStatus, installHooks, installHooksFile, installHooksFiles } from '../src/hook-settings.js';

const CMD = '"/usr/bin/node" "/opt/foreman/hook/foreman-hook.js"';
const foreman = (settings, event) => (settings.hooks?.[event] ?? []).flatMap((e) => e.hooks).filter((h) => h.command.includes('foreman-hook.js'));

test('the command quotes both paths and uses forward slashes for Git Bash', () => {
  assert.equal(
    hookCommand({ node: 'C:\\Program Files\\nodejs\\node.exe', script: 'C:\\dev\\my repo\\hook\\foreman-hook.js' }),
    '"C:/Program Files/nodejs/node.exe" "C:/dev/my repo/hook/foreman-hook.js"',
  );
});

test('every foreman event gets exactly one hook entry', () => {
  const out = installHooks({}, CMD);
  assert.deepEqual(HOOK_EVENTS, ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd']);
  for (const event of HOOK_EVENTS) {
    const hooks = foreman(out, event);
    assert.equal(hooks.length, 1, event);
    assert.equal(hooks[0].command, CMD);
    assert.equal(hooks[0].type, 'command');
  }
});

test('tool events run in the background so they never slow a tool call', () => {
  const out = installHooks({}, CMD);
  assert.equal(foreman(out, 'PostToolUse')[0].async, true);
  assert.equal(foreman(out, 'PreToolUse')[0].async, true);
  assert.equal(foreman(out, 'Stop')[0].async, undefined);
  assert.equal(foreman(out, 'PermissionRequest')[0].async, undefined);
});

test('a hook has 15 seconds, one that waits for an answer 12 hours, and installing again gives them to one that had less', () => {
  const out = installHooks({}, CMD);
  const older = structuredClone(out);
  for (const event of HOOK_EVENTS) {
    assert.equal(foreman(out, event)[0].timeout, event === 'PermissionRequest' ? 43200 : 15, event);
    foreman(older, event)[0].timeout = 5;
  }
  assert.deepEqual(installHooks(older, CMD), out);
});

test('installing twice gives the same settings as installing once', () => {
  const once = installHooks({ model: 'x' }, CMD);
  assert.deepEqual(installHooks(once, CMD), once);
});

test("other tools' hooks and unrelated settings are left exactly as they were", () => {
  const other = { matcher: 'Bash', hooks: [{ type: 'command', command: 'other-tool --flag' }] };
  const mixed = { hooks: [{ type: 'command', command: 'curl -s http://127.0.0.1:7420/api/hook' }, { type: 'command', command: 'other-tool' }] };
  const input = { model: 'opus', permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [other, mixed], Custom: [other] } };
  const out = installHooks(structuredClone(input), CMD);
  assert.equal(out.model, 'opus');
  assert.deepEqual(out.permissions, input.permissions);
  assert.deepEqual(out.hooks.Custom, [other]);
  assert.deepEqual(out.hooks.Stop.slice(0, 2), [other, mixed]);
  assert.equal(foreman(out, 'Stop').length, 1);
});

test('an older foreman entry on another path is replaced, not duplicated, and one sharing an entry with a foreign hook keeps the foreign one', () => {
  const old = '"/old/node" "/old/place/foreman-hook.js"';
  const input = {
    hooks: {
      Stop: [{ hooks: [{ type: 'command', command: old }] }],
      Gone: [{ hooks: [{ type: 'command', command: old }, { type: 'command', command: 'keep-me' }] }],
    },
  };
  const out = installHooks(input, CMD);
  assert.deepEqual(foreman(out, 'Stop').map((h) => h.command), [CMD]);
  assert.deepEqual(out.hooks.Gone, [{ hooks: [{ type: 'command', command: 'keep-me' }] }]);
});

test('settings that are not an object, or hooks that are not a map of lists, are refused', () => {
  assert.throws(() => installHooks([], CMD), /JSON object/);
  assert.throws(() => installHooks({ hooks: [] }, CMD), /"hooks"/);
  assert.throws(() => installHooks({ hooks: { Stop: {} } }, CMD), /hooks\.Stop/);
});

test('the file install writes a .bak of the original first, and a second run changes nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-hooks-'));
  const file = path.join(dir, 'settings.json');
  const original = JSON.stringify({ model: 'opus' }, null, 2);
  fs.writeFileSync(file, original);
  assert.equal(installHooksFile(file, CMD).changed, true);
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), original);
  assert.equal(foreman(JSON.parse(fs.readFileSync(file, 'utf8')), 'Stop').length, 1);
  const after = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(`${file}.bak`, 'marker');
  assert.equal(installHooksFile(file, CMD).changed, false);
  assert.equal(fs.readFileSync(file, 'utf8'), after);
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), 'marker');
});

test('a missing settings file is created, and an invalid one is left untouched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-hooks-'));
  const fresh = path.join(dir, 'new', 'settings.json');
  assert.equal(installHooksFile(fresh, CMD).changed, true);
  assert.equal(foreman(JSON.parse(fs.readFileSync(fresh, 'utf8')), 'Stop').length, 1);
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{oops');
  assert.throws(() => installHooksFile(bad, CMD), /not valid JSON/);
  assert.equal(fs.readFileSync(bad, 'utf8'), '{oops');
});

test('the hook of a release\'s executable counts as foreman\'s: it replaces a checkout\'s, and its executable is its signature', () => {
  const exe = '/home/me/.foreman/bin/foreman';
  const binary = hookCommand({ node: exe, script: 'hook' });
  assert.equal(binary, '"/home/me/.foreman/bin/foreman" "hook"');
  const moved = installHooks(installHooks({}, CMD), binary);
  for (const event of HOOK_EVENTS) assert.deepEqual(moved.hooks[event].flatMap((e) => e.hooks).map((h) => h.command), [binary], event);
  assert.deepEqual(hookStatus(moved, exe), { missing: [], elsewhere: [] });
  assert.deepEqual(hookStatus(moved, '/opt/foreman/hook/foreman-hook.js'), { missing: [], elsewhere: HOOK_EVENTS });
  assert.deepEqual(hookStatus(installHooks({}, '"C:/Users/me/.foreman/bin/foreman.exe" "hook"'), 'C:\\Users\\me\\.foreman\\bin\\foreman.exe').missing, []);
  const other = installHooks({ hooks: { Stop: [{ hooks: [{ type: 'command', command: '"/usr/bin/other" "hook"' }] }] } }, binary);
  assert.equal(other.hooks.Stop.flatMap((e) => e.hooks).length, 2);
});

test('hook status lists the events with no foreman hook and the ones whose hook runs another checkout', () => {
  const script = '/opt/foreman/hook/foreman-hook.js';
  const ours = installHooks({}, CMD);
  assert.deepEqual(hookStatus(ours, script), { missing: [], elsewhere: [] });
  assert.deepEqual(hookStatus({}, script), { missing: HOOK_EVENTS, elsewhere: [] });
  const moved = installHooks({}, '"/usr/bin/node" "/old/place/hook/foreman-hook.js"');
  assert.deepEqual(hookStatus(moved, script), { missing: [], elsewhere: HOOK_EVENTS });
  const partial = { hooks: { Stop: ours.hooks.Stop, Notification: [{ hooks: [{ type: 'command', command: 'other-tool' }] }] } };
  assert.deepEqual(hookStatus(partial, script).missing, HOOK_EVENTS.filter((e) => e !== 'Stop'));
  assert.deepEqual(hookStatus({ hooks: 'nonsense' }, script).missing, HOOK_EVENTS);
});

test('a settings file that fails does not keep the next ones from getting the hooks, and every failure is said', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-hooks-'));
  const [first, broken, list, last] = ['first', 'broken', 'list', 'last'].map((name) => path.join(dir, `${name}.json`));
  fs.writeFileSync(broken, '{oops');
  fs.writeFileSync(list, '[]');
  assert.throws(() => installHooksFiles([first, broken, list, last], CMD), (err) => [broken, list].every((file) => err.message.includes(file)) && !err.message.includes(last));
  for (const file of [first, last]) assert.deepEqual(hookStatus(JSON.parse(fs.readFileSync(file, 'utf8')), '/nowhere').missing, []);
  assert.equal(fs.readFileSync(broken, 'utf8'), '{oops');
  installHooksFiles([first, last], CMD);
});
