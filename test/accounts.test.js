import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { renameAccount } from '../public/accounts-settings.js';
import { processDirs } from '../src/accounts.js';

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
