import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { renameAccount } from '../public/accounts-settings.js';
import { accountEnv, processDirs } from '../src/accounts.js';

test('processes are looked for in the default account, those in Settings, and those a session still has', () => {
  const home = path.resolve('/h');
  const [work, old] = ['.claude-work', '.claude-old'].map((name) => path.join(home, name));
  const sessions = [{ id: 'a' }, { id: 'b', claudeDir: work }, { id: 'c', claudeDir: old }];
  assert.deepEqual(processDirs({ accounts: [{ name: 'Work', folder: work }], sessions }, home), [path.join(home, '.claude'), work, old].map((dir) => path.join(dir, 'sessions')));
  assert.deepEqual(processDirs({}, home), [path.join(home, '.claude', 'sessions')]);
});

test('the actions that use an account follow its new name, unless another account has that name', () => {
  const work = { name: 'Job', folder: '/w' };
  const draft = { accounts: [work, { name: 'Home', folder: '/p' }], actions: [{ id: 'a', account: 'Work' }, { id: 'b' }, { id: 'c', account: 'Home' }] };
  assert.equal(renameAccount(draft, work, 'Work'), true);
  assert.deepEqual(draft.actions.map((a) => a.account), ['Job', undefined, 'Home']);
  work.name = 'Home';
  assert.equal(renameAccount(draft, work, 'Job'), false);
  assert.equal(draft.actions[0].account, 'Job');
});

test('an account whose name is emptied before the new one is typed keeps its actions', () => {
  const work = { name: '', folder: '/w' };
  const draft = { accounts: [work], actions: [{ id: 'a', account: 'Work' }] };
  assert.equal(renameAccount(draft, work, 'Work'), false);
  assert.equal(draft.actions[0].account, 'Work');
  work.name = 'Job';
  assert.equal(renameAccount(draft, work, 'Work'), true);
  assert.equal(draft.actions[0].account, 'Job');
});

test('with accounts in Settings, the default one drops the folder foreman inherited from a session of another account', () => {
  const inherited = { PATH: 'x', CLAUDE_CONFIG_DIR: '/h/.claude-work' };
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  assert.deepEqual(accountEnv(inherited, { accounts }), { PATH: 'x' });
  assert.equal(accountEnv(inherited, { accounts, claudeDir: '/h/.claude-home' }).CLAUDE_CONFIG_DIR, '/h/.claude-home');
  assert.deepEqual(accountEnv(inherited, { accounts: [] }), inherited, 'someone who exports it and has no accounts keeps it');
  assert.equal(inherited.CLAUDE_CONFIG_DIR, '/h/.claude-work', 'the environment given is not changed');
});
