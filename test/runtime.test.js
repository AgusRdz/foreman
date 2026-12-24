import { test } from 'node:test';
import assert from 'node:assert/strict';
import { managerOf, stablePath } from '../src/runtime.js';

test('an install by Homebrew or Scoop is written with the path that outlives an upgrade', () => {
  assert.equal(stablePath('/opt/homebrew/Cellar/foreman/0.9.6/libexec/foreman'), '/opt/homebrew/opt/foreman/libexec/foreman');
  assert.equal(stablePath('/home/linuxbrew/.linuxbrew/Cellar/foreman/1.0.0/libexec/foreman'), '/home/linuxbrew/.linuxbrew/opt/foreman/libexec/foreman');
  assert.equal(stablePath('C:\\Users\\me\\scoop\\apps\\foreman\\0.9.6\\foreman.exe'), 'C:\\Users\\me\\scoop\\apps\\foreman\\current\\foreman.exe');
  assert.equal(stablePath('/Users/me/.foreman/bin/foreman'), '/Users/me/.foreman/bin/foreman');
});

test('foreman knows which package manager installed it, and so how it is updated', () => {
  assert.deepEqual(managerOf('/opt/homebrew/Cellar/foreman/0.9.6/libexec/foreman'), { name: 'Homebrew', command: 'brew upgrade agusrdz/foreman/foreman' });
  assert.deepEqual(managerOf('C:\\Users\\me\\scoop\\apps\\foreman\\current\\foreman.exe'), { name: 'Scoop', command: 'scoop update foreman' });
  assert.equal(managerOf('/Users/me/.foreman/bin/foreman'), null);
  assert.equal(managerOf('C:\\Users\\me\\.foreman\\bin\\foreman.exe'), null);
});
