import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createOwnNews } from '../src/server/own-news.js';

const url = (key) => `https://github.com/octo/widgets/pull/${key}`;
const pr = (key, own = {}, over = {}) => ({
  source: 'github', kind: 'mine', key: String(key), title: `Change ${key}`, repo: 'octo/widgets', url: url(key), draft: false, headSha: 'a1',
  own: { failedRun: false, changes: false, conflicts: false, ready: false, ...own }, ...over,
});

function setup({ first = [pr(1)] } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-news-')), 'home', 'own-prs.json');
  const state = { on: true, told: [], errors: [] };
  const make = () => {
    const news = createOwnNews({ file, isOn: () => state.on, tell: (t) => state.told.push(t), report: (err) => state.errors.push(err.code) });
    return (items, errors = {}, enabled = ['github']) => news({ items, errors, enabled });
  };
  const read = make();
  if (first) read(first);
  const titles = () => state.told.splice(0).map((t) => t.title);
  return { file, state, make, read, titles };
}

test('the first list ever is taken as known and tells nothing', () => {
  const { read, titles } = setup({ first: null });
  read([pr(1, { failedRun: 'r1' }), pr(2, { ready: true })]);
  read([pr(1, { failedRun: 'r1' }), pr(2, { ready: true })]);
  assert.deepEqual(titles(), []);
});

test('a CI that fails is told once, with the pull request to open and its row for the page', () => {
  const { read, state } = setup();
  read([pr(1, { failedRun: 'r1' })]);
  read([pr(1, { failedRun: 'r1' })]);
  assert.deepEqual(state.told, [{
    title: '#1 CI failed', body: 'Change 1 (octo/widgets)', url: url(1), prs: [{ url: url(1), label: '#1', title: 'Change 1', repo: 'octo/widgets', says: 'CI failed', tone: 'bad' }],
  }]);
});

test('a CI that fails again after a retry or a push is told again, and the old failure after a push is not', () => {
  const { read, titles } = setup();
  for (const failedRun of ['r1', false, 'r1']) read([pr(1, { failedRun })]);
  assert.equal(titles().length, 2);
  read([pr(1, { failedRun: 'r1' }, { headSha: 'b2' })]);
  assert.deepEqual(titles(), []);
  read([pr(1, { failedRun: 'r2' }, { headSha: 'b2' })]);
  assert.deepEqual(titles(), ['#1 CI failed']);
});

test('what could not be read stays as it was, so the same thing is not news', () => {
  for (const fact of [{ failedRun: 'r1' }, { changes: true }, { conflicts: true }]) {
    const { read, titles } = setup();
    read([pr(1, fact)]);
    read([pr(1, { [Object.keys(fact)[0]]: null })]);
    read([pr(1, fact)]);
    assert.equal(titles().length, 1, JSON.stringify(fact));
  }
});

test('requested changes are told again only once they were gone, not after a push', () => {
  const { read, titles } = setup();
  read([pr(1, { changes: true })]);
  read([pr(1, { changes: true }, { headSha: 'b2' })]);
  assert.deepEqual(titles(), ['#1 changes requested']);
  read([pr(1, {}, { headSha: 'b2' })]);
  read([pr(1, { changes: true }, { headSha: 'b2' })]);
  assert.deepEqual(titles(), ['#1 changes requested']);
});

test('ready to merge is told once for each version, and conflicts again when a push leaves them', () => {
  const { read, titles } = setup();
  for (const ready of [true, false, true]) read([pr(1, { ready })]);
  assert.deepEqual(titles(), ['#1 is ready to merge']);
  read([pr(1, { ready: true }, { headSha: 'b2' })]);
  assert.deepEqual(titles(), ['#1 is ready to merge']);
  read([pr(1, { conflicts: true }, { headSha: 'b2' })]);
  read([pr(1, { conflicts: true }, { headSha: 'c3' })]);
  assert.deepEqual(titles(), ['#1 has conflicts', '#1 has conflicts']);
});

test('a row says all that holds now, and no longer that it is ready once something blocks it', () => {
  const { read, state } = setup();
  read([pr(1, { ready: true })]);
  read([pr(1, { conflicts: true })]);
  read([pr(1, { conflicts: true, failedRun: 'r1' })]);
  assert.deepEqual(state.told.map(({ title, prs: [row] }) => [title, row.says, row.tone]), [
    ['#1 is ready to merge', 'is ready to merge', 'good'], ['#1 has conflicts', 'has conflicts', 'warn'], ['#1 CI failed', 'CI failed, has conflicts', 'bad'],
  ]);
});

test('more than three at once make one notice with the counts and every row', () => {
  const { read, state } = setup();
  read([pr(1), pr(2, { failedRun: 'r' }), pr(3, { failedRun: 'r' }), pr(4, { ready: true }), pr(5, { conflicts: true })]);
  const [{ prs, ...said }] = state.told;
  assert.deepEqual(said, { title: '4 of your pull requests need you', body: '2 with a failed CI, 1 with conflicts, 1 ready to merge' });
  assert.deepEqual([state.told.length, prs.map((p) => p.label)], [1, ['#2', '#3', '#4', '#5']]);
});

test('drafts tell nothing until they are ready for review, and what is not mine never does', () => {
  const { read, titles } = setup();
  read([pr(1), pr(2, { failedRun: 'r' }, { draft: true }), { ...pr(3), kind: 'review', own: undefined }]);
  assert.deepEqual(titles(), []);
  read([pr(1), pr(2, { failedRun: 'r' })]);
  assert.deepEqual(titles(), ['#2 CI failed']);
});

test('a source that failed forgets nothing, and its first list only counts once there is one', () => {
  const { read, titles } = setup({ first: null });
  read([], { github: 'offline' });
  read([pr(1, { failedRun: 'r1' })]);
  assert.deepEqual(titles(), []);
  read([], { github: 'offline' });
  read([pr(1, { failedRun: 'r1' })]);
  assert.deepEqual(titles(), []);
});

test('a source turned on later starts with a first list of its own', () => {
  const { read, titles } = setup();
  const mr = (own) => pr(7, own, { source: 'gitlab', url: 'https://gitlab.com/octo/widgets/-/merge_requests/7' });
  read([pr(1), mr({ failedRun: '5' })], {}, ['github', 'gitlab']);
  assert.deepEqual(titles(), []);
  read([pr(1), mr({ failedRun: '6' })], {}, ['github', 'gitlab']);
  assert.deepEqual(titles(), ['!7 CI failed']);
});

test('what was told survives a restart, and what changed meanwhile is told after it', () => {
  const { read, make, titles } = setup();
  read([pr(1, { failedRun: 'r1' })]);
  make()([pr(1, { failedRun: 'r1', conflicts: true })]);
  assert.deepEqual(titles(), ['#1 CI failed', '#1 has conflicts']);
});

test('turned off it tells nothing, then or once it is on again', () => {
  const { read, state, titles } = setup();
  state.on = false;
  read([pr(1, { failedRun: 'r1' })]);
  state.on = true;
  read([pr(1, { failedRun: 'r1' })]);
  assert.deepEqual(titles(), []);
});

test('a damaged file counts as a first list, and one that cannot be written stops neither the notice nor the refresh', () => {
  const { file, make, read, state, titles } = setup();
  for (const text of ['not json', '[]', 'null', '{"github":5}']) {
    fs.writeFileSync(file, text);
    make()([pr(1, { failedRun: 'r1' })]);
    assert.deepEqual(titles(), [], text);
  }
  fs.rmSync(file);
  fs.mkdirSync(path.join(file, 'in-the-way'), { recursive: true });
  read([pr(1, { failedRun: 'r1' })]);
  assert.deepEqual([titles(), state.errors.length], [['#1 CI failed'], 1]);
});
