import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSkills } from '../src/server/skills.js';

function setup(platform) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-skills-'));
  fs.mkdirSync(path.join(dir, 'review-pr'));
  fs.writeFileSync(path.join(dir, 'review-pr', 'SKILL.md'), '---\nname: review-pr\n---\n');
  const runs = [];
  return { dir, runs, skills: createSkills({ dir, platform, run: (command, args) => runs.push([command, ...args]) }) };
}

test('a skill is found by its plain name in the folder, and opens in the editor the system gives text', () => {
  const { dir, runs, skills } = setup('darwin');
  const file = path.join(dir, 'review-pr', 'SKILL.md');
  assert.deepEqual(skills.find('review-pr'), { name: 'review-pr', file, exists: true });
  assert.equal(skills.find('deliver').exists, false);
  skills.open('review-pr');
  assert.deepEqual(runs, [['open', '-t', file]]);
  for (const [platform, command] of [['linux', 'xdg-open'], ['win32', 'explorer.exe']]) {
    const other = setup(platform);
    other.skills.open('review-pr');
    assert.equal(other.runs[0][0], command);
  }
});

test('the skill of an action with an account is looked for in the folder of that account', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-account-'));
  const file = path.join(folder, 'skills', 'deliver', 'SKILL.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  const runs = [];
  const skills = createSkills({ dir: path.join(folder, 'default'), getAccounts: () => [{ name: 'Work', folder }], platform: 'darwin', run: (command, args) => runs.push([command, ...args]) });
  assert.deepEqual(skills.find('deliver', 'Work'), { name: 'deliver', file, exists: true });
  assert.equal(skills.find('deliver').exists, false);
  skills.open('deliver', 'Work');
  assert.deepEqual(runs, [['open', '-t', file]]);
  assert.throws(() => skills.open('deliver', 'Home'), { status: 400, message: /no account Home/ });
});

test('a missing skill is not opened, and a name that could leave the folder is refused', () => {
  const { runs, skills } = setup('darwin');
  assert.throws(() => skills.open('deliver'), { status: 404 });
  for (const name of ['../x', 'a/b', 'Review', '', null, '-x']) {
    assert.throws(() => skills.find(name), { status: 400 }, String(name));
    assert.throws(() => skills.open(name), { status: 400 }, String(name));
  }
  assert.deepEqual(runs, []);
});
