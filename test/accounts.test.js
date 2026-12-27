import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { renameAccount } from '../public/accounts-settings.js';
import { accountFor as accountOnPage } from '../public/model.js';
import { accountEnv, accountFor, launchAccount, processDirs } from '../src/accounts.js';

test('processes are looked for in the default account, those in Settings, and those a session still has', () => {
  const home = path.resolve('/h');
  const [work, old] = ['.claude-work', '.claude-old'].map((name) => path.join(home, name));
  const sessions = [{ id: 'a' }, { id: 'b', claudeDir: work }, { id: 'c', claudeDir: old }];
  assert.deepEqual(processDirs({ accounts: [{ name: 'Work', folder: work }], sessions }, home), [path.join(home, '.claude'), work, old].map((dir) => path.join(dir, 'sessions')));
  assert.deepEqual(processDirs({}, home), [path.join(home, '.claude', 'sessions')]);
});

test('a repository uses the account whose folder holds it, the closest one, and the page agrees with the server', () => {
  const at = (...parts) => path.resolve('/h', ...parts);
  const work = { name: 'Work', folder: at('.w'), repos: [at('work'), at('own', 'shared')] };
  const client = { name: 'Client', folder: at('.c'), repos: [at('work', 'client')] };
  const accounts = [work, { name: 'Bare', folder: at('.b') }, client];
  for (const [dir, name] of [
    [at('work'), 'Work'], [at('work', 'api'), 'Work'], [at('work', 'client'), 'Client'], [at('work', 'client', 'web'), 'Client'], [at('own', 'shared', 'x'), 'Work'],
    [at('workshop'), undefined], [at('own'), undefined], [at('..work'), undefined], [at(), undefined],
  ]) {
    assert.equal(accountFor(accounts, dir)?.name, name, dir);
    assert.equal(accountOnPage(accounts, dir)?.name, name, `page: ${dir}`);
  }
  assert.equal(accountFor([{ ...work, repos: [path.parse(at()).root] }], at('any'))?.name, 'Work');
  assert.equal(accountOnPage([{ ...work, repos: [path.parse(at()).root] }], at('any'))?.name, 'Work');
  assert.equal(accountFor([{ ...work, repos: [at('work')] }], at('work', '..x'))?.name, 'Work', 'a name that starts with two dots is inside');
  assert.equal(accountFor(undefined, at('work')), undefined);
  assert.equal(launchAccount(accounts, 'Bare', at('work')).name, 'Bare', 'one that is named wins');
  assert.equal(launchAccount(accounts, 'Default', at('work')), undefined);
});

// Settings, as it is used: each step types a name in the field of an account and leaves it.
function settings(accounts, actions) {
  const draft = { accounts: accounts.map((name) => ({ name, folder: `/${name}` })), actions: actions.map((account, i) => ({ id: `a${i}`, account })) };
  const last = new Map(draft.accounts.map((a) => [a, a.name]));
  const type = (i, name) => {
    const account = draft.accounts[i];
    account.name = name;
    last.set(account, renameAccount(draft, account, last.get(account)));
  };
  // The folder each action runs in.
  return { type, names: () => draft.accounts.map((a) => a.name), runIn: () => draft.actions.map((x) => draft.accounts.find((a) => a.name === x.account)?.folder) };
}

test('the actions that use an account follow its new name', () => {
  const { type, names, runIn } = settings(['Work', 'Home'], ['Work', undefined, 'Home']);
  type(0, ' Job ');
  assert.deepEqual(names(), [' Job ', 'Home']);
  type(0, 'Job');
  assert.deepEqual(runIn(), ['/Work', undefined, '/Home']);
});

test('a name left empty goes back to the last one, and the actions follow the next', () => {
  const { type, names, runIn } = settings(['Work'], ['Work']);
  type(0, ' ');
  assert.deepEqual([names(), runIn()], [['Work'], ['/Work']]);
  type(0, 'Job');
  assert.deepEqual([names(), runIn()], [['Job'], ['/Work']]);
});

test('two accounts swap names through a third one, and each action stays in its folder', () => {
  const { type, names, runIn } = settings(['Work', 'Home'], ['Work', 'Home']);
  type(0, 'Home');
  type(1, 'work');
  assert.deepEqual(names(), ['Work', 'Home'], 'the name of another account is not taken, in any case');
  for (const [i, name] of [[0, 'Other'], [1, 'Work'], [0, 'Home']]) type(i, name);
  assert.deepEqual([names(), runIn()], [['Home', 'Work'], ['/Work', '/Home']]);
});

test('no account takes the name Default, so an action that names it never follows another one', () => {
  const { type, names } = settings(['Work'], ['Default']);
  type(0, 'default');
  assert.deepEqual(names(), ['Work']);
});

test('an account just added cannot take the name of another one, nor its actions with the next name', () => {
  const { type, names, runIn } = settings(['Work', ''], ['Work']);
  type(1, 'Work');
  assert.deepEqual(names(), ['Work', '']);
  type(1, 'Home');
  assert.deepEqual([names(), runIn()], [['Work', 'Home'], ['/Work']]);
});

test('with accounts in Settings, the default one drops the folder foreman inherited from a session of another account', () => {
  const inherited = { PATH: 'x', CLAUDE_CONFIG_DIR: '/h/.claude-work' };
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  assert.deepEqual(accountEnv(inherited, { accounts }), { PATH: 'x' });
  assert.equal(accountEnv(inherited, { accounts, claudeDir: '/h/.claude-home' }).CLAUDE_CONFIG_DIR, '/h/.claude-home');
  assert.deepEqual(accountEnv(inherited, { accounts: [] }), inherited, 'someone who exports it and has no accounts keeps it');
  assert.equal(inherited.CLAUDE_CONFIG_DIR, '/h/.claude-work', 'the environment given is not changed');
});
