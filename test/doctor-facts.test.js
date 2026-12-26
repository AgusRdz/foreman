import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { HOOK_EVENTS, hookCommand, installHooks } from '../src/hook-settings.js';
import { allHooksFacts, createDoctor, hooksFacts, probePort } from '../src/server/doctor.js';

const SCRIPT = '/opt/foreman/hook/foreman-hook.js';

function setup({ run, found = ['claude', 'gh', 'glab'], inbox = { github: { enabled: true }, gitlab: { enabled: true } }, settings, probe = async () => 'free', self = false, autostart, accounts } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-doc-'));
  const settingsFile = path.join(dir, 'settings.json');
  if (settings !== undefined) fs.writeFileSync(settingsFile, typeof settings === 'string' ? settings : JSON.stringify(settings));
  const calls = [];
  const doctor = createDoctor({
    run: run ?? (async (name, args) => { calls.push([name, ...args]); return name === 'claude' ? '2.1.77 (Claude Code)\n' : 'Logged in to example.org account octocat (keyring)\n'; }),
    resolve: (name) => (found.includes(name) ? `/bin/${name}` : null),
    nodeVersion: '22.4.1', port: 7431, settingsFile, hookScript: SCRIPT, getConfig: () => ({ inbox, accounts }),
    probePort: (port) => { calls.push(['probe', port]); return probe(port); }, self, autostart,
  });
  return { dir, calls, doctor };
}
const ours = installHooks({}, hookCommand({ node: '/usr/bin/node', script: SCRIPT }));
const byId = (result) => Object.fromEntries(result.checks.map((c) => [c.id, c]));

test('a healthy machine passes, and the report carries no account name or any CLI output', async () => {
  const { doctor, calls } = setup({ settings: ours });
  const result = await doctor.check();
  assert.deepEqual(result.checks.filter((c) => !c.ok), []);
  assert.equal(byId(result).claude.detail, '2.1.77');
  assert.equal(byId(result).gh.detail, 'logged in');
  assert.equal(JSON.stringify(result).includes('octocat'), false);
  assert.deepEqual(calls.filter(([n]) => n === 'gh'), [['gh', 'auth', 'status']]);
  assert.deepEqual(calls.filter(([n]) => n === 'glab'), [['glab', 'auth', 'status']]);
});

test('a CLI that is not installed is reported as such, one that fails is reported as not logged in, with no message from it', async () => {
  const { doctor } = setup({
    settings: ours, found: ['claude', 'gh'],
    run: async (name) => { if (name === 'gh') throw new Error('gh failed: not logged in as octocat'); return '2.1.77'; },
  });
  const checks = byId(await doctor.check());
  assert.deepEqual([checks.glab.detail, checks.gh.detail], ['not installed', 'not logged in']);
  assert.deepEqual([checks.gh.required, checks.glab.required], [true, true]);
  assert.equal(JSON.stringify(checks).includes('octocat'), false);
});

test('a CLI whose inbox is off is not required, and missing claude is a failure', async () => {
  const { doctor } = setup({ settings: ours, found: [], inbox: { github: { enabled: false }, gitlab: { enabled: false } } });
  const checks = byId(await doctor.check());
  assert.deepEqual([checks.gh.required, checks.glab.required, checks.claude.ok, checks.claude.detail], [false, false, false, 'not found']);
});

test('hooks are read from the settings file: absent, unreadable, installed elsewhere and installed here', async () => {
  assert.match(byId(await setup().doctor.check()).hooks.detail, /missing: SessionStart/);
  assert.match(byId(await setup({ settings: '{nope' }).doctor.check()).hooks.detail, /not valid JSON/);
  const elsewhere = installHooks({}, hookCommand({ node: '/usr/bin/node', script: '/old/hook/foreman-hook.js' }));
  assert.match(byId(await setup({ settings: elsewhere }).doctor.check()).hooks.detail, /another copy of foreman: SessionStart/);
  assert.equal(byId(await setup({ settings: ours }).doctor.check()).hooks.ok, true);
});

test('the doctor never writes the settings file it reads', async () => {
  const { doctor, dir } = setup({ settings: {} });
  await doctor.check();
  assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), '{}');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['settings.json']);
});

test('the port is probed, except from inside the server, which is answering by definition', async () => {
  const busy = setup({ settings: ours, probe: async () => 'busy' });
  assert.deepEqual([byId(await busy.doctor.check()).port.ok, busy.calls.at(-1)], [false, ['probe', 7431]]);
  const inside = setup({ settings: ours, self: true });
  const port = byId(await inside.doctor.check()).port;
  assert.deepEqual([port.ok, port.detail, inside.calls.some(([n]) => n === 'probe')], [true, 'answered by foreman', false]);
});

test('the report carries the state of autostart', async () => {
  const state = { supported: true, installed: true };
  assert.deepEqual((await setup({ settings: ours, autostart: async () => state }).doctor.check()).autostart, state);
});

test('probePort tells foreman, another program and a free port apart', async () => {
  const serve = (handler) => new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => resolve(s)); });
  const foreman = await serve((req, res) => { res.setHeader('content-type', 'application/json'); res.end('[]'); });
  const other = await serve((req, res) => { res.statusCode = 404; res.end('nope'); });
  assert.equal(await probePort(foreman.address().port), 'foreman');
  assert.equal(await probePort(other.address().port), 'busy');
  const { port } = foreman.address();
  foreman.close();
  other.close();
  assert.equal(await probePort(port), 'free');
});

test('the hook facts say how many events foreman listens to, so the page tells an old install from none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-doc-'));
  const file = path.join(dir, 'settings.json');
  const old = installHooks({}, hookCommand({ node: '/usr/bin/node', script: SCRIPT }));
  delete old.hooks.Interrupt;
  fs.writeFileSync(file, JSON.stringify(old));
  assert.deepEqual(hooksFacts(file, SCRIPT), { missing: ['Interrupt'], elsewhere: [], events: HOOK_EVENTS.length });
  assert.equal(hooksFacts(path.join(dir, 'none.json'), SCRIPT).missing.length, HOOK_EVENTS.length);
  fs.rmSync(dir, { recursive: true });
});

test('the hooks of every account are looked at, each named in the checklist and all in one answer for the header', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-acc-'));
  const { doctor, dir } = setup({ settings: ours, accounts: [{ name: 'Work', folder: work }] });
  const files = [path.join(dir, 'settings.json'), path.join(work, 'settings.json')];
  const missing = byId(await doctor.check());
  assert.equal(missing.hooks.ok, true);
  assert.deepEqual([missing['hooks:Work'].ok, missing['hooks:Work'].required], [false, true]);
  assert.equal(missing['hooks:Work'].label, `foreman hooks of the account Work, in ${files[1]}`);
  assert.equal(allHooksFacts(files, SCRIPT).missing.length, HOOK_EVENTS.length);
  fs.writeFileSync(files[1], JSON.stringify(ours));
  assert.equal(byId(await doctor.check())['hooks:Work'].ok, true);
  assert.deepEqual(allHooksFacts(files, SCRIPT), { missing: [], elsewhere: [], events: HOOK_EVENTS.length });
  fs.writeFileSync(files[1], '{nope');
  assert.match(allHooksFacts(files, SCRIPT).error, /not valid JSON/);
});
