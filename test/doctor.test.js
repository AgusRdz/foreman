import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, failed, formatChecklist } from '../src/doctor.js';

const GOOD = {
  node: '22.4.1',
  claude: { found: true, version: '2.1.0' },
  gh: { found: true, authenticated: true },
  glab: { found: false, authenticated: false },
  inbox: { github: true, gitlab: false },
  hooks: { missing: [], elsewhere: [] },
  port: { number: 7430, state: 'foreman' },
  forbidden: { present: true },
};
const byId = (facts) => Object.fromEntries(evaluate(facts).map((c) => [c.id, c]));

test('a healthy setup passes every check, and an optional tool that is not used is not held against it', () => {
  const checks = evaluate(GOOD);
  assert.deepEqual(checks.map((c) => c.id), ['node', 'claude', 'gh', 'glab', 'hooks', 'port', 'forbidden']);
  assert.deepEqual(checks.filter((c) => !c.ok).map((c) => c.id), ['glab']);
  assert.equal(failed(checks), false);
});

test('Node older than 22 fails as required, with a fix', () => {
  const { node } = byId({ ...GOOD, node: '20.11.0' });
  assert.deepEqual([node.ok, node.required], [false, true]);
  assert.match(node.hint, /22/);
  assert.equal(byId(GOOD).node.ok, true);
});

test('claude missing is a required failure; its version is shown when known', () => {
  const missing = byId({ ...GOOD, claude: { found: false, version: null } }).claude;
  assert.deepEqual([missing.ok, missing.required], [false, true]);
  assert.match(missing.hint, /PATH/);
  assert.equal(byId(GOOD).claude.detail, '2.1.0');
});

test('gh and glab are required only when their inbox is on, and say whether they are missing or signed out', () => {
  const off = byId({ ...GOOD, gh: { found: false, authenticated: false }, inbox: { github: false, gitlab: false } }).gh;
  assert.deepEqual([off.ok, off.required], [false, false]);
  const missing = byId({ ...GOOD, gh: { found: false, authenticated: false } }).gh;
  assert.deepEqual([missing.required, missing.detail], [true, 'not installed']);
  const signedOut = byId({ ...GOOD, glab: { found: true, authenticated: false }, inbox: { github: false, gitlab: true } }).glab;
  assert.deepEqual([signedOut.ok, signedOut.required, signedOut.detail], [false, true, 'not logged in']);
  assert.match(signedOut.hint, /glab auth login/);
  assert.equal(byId(GOOD).gh.detail, 'logged in');
});

test('hooks fail when events are missing or point at another checkout, and name them', () => {
  const missing = byId({ ...GOOD, hooks: { missing: ['Stop', 'SessionEnd'], elsewhere: [] } }).hooks;
  assert.deepEqual([missing.ok, missing.required], [false, true]);
  assert.match(missing.detail, /missing: Stop, SessionEnd/);
  assert.match(missing.hint, /npm run install-hooks/);
  assert.match(byId({ ...GOOD, hooks: { missing: [], elsewhere: ['Stop'] } }).hooks.detail, /another checkout: Stop/);
  assert.match(byId({ ...GOOD, hooks: { error: 'settings.json is not valid JSON' } }).hooks.detail, /not valid JSON/);
});

test('the port is fine when free or answered by foreman, and a required failure when another program holds it', () => {
  assert.equal(byId({ ...GOOD, port: { number: 7431, state: 'free' } }).port.ok, true);
  const busy = byId({ ...GOOD, port: { number: 7431, state: 'busy' } }).port;
  assert.deepEqual([busy.ok, busy.required, busy.label], [false, true, 'Port 7431']);
  assert.match(busy.hint, /FOREMAN_PORT/);
});

test('the forbidden-terms list is a development check that never fails the run', () => {
  const absent = byId({ ...GOOD, forbidden: { present: false } }).forbidden;
  assert.deepEqual([absent.ok, absent.required], [false, false]);
  assert.equal(failed(evaluate({ ...GOOD, forbidden: { present: false } })), false);
  assert.equal(failed(evaluate({ ...GOOD, node: '18.0.0' })), true);
});

test('the checklist marks each line, adds the fix under a failure, and labels an optional one', () => {
  const text = formatChecklist(evaluate({
    ...GOOD, node: '20.0.0', forbidden: { present: false },
  }));
  const lines = text.split('\n');
  assert.match(lines[0], /^\u2717 Node\.js 22 or newer/);
  assert.match(lines[1], /^ {4}fix: /);
  assert.ok(lines.some((l) => /^\u2713 claude/.test(l)));
  assert.ok(lines.some((l) => /^\u2717 .*forbidden\.txt.*\(optional\)/.test(l)));
});
