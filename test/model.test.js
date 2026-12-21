import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor, autoReviewLine, groupInbox, keyOnlyActions, needsKey, plainActions, reviewActions, tokenDetail, tokenLabel, usageLabel } from '../public/model.js';

const act = (id, prompt, appliesTo = []) => ({ id, label: id, prompt, appliesTo, isolated: false });

test('an item gets the actions that apply to its source and kind, in config order', () => {
  const actions = [act('a', 'x', ['github-review']), act('b', 'x', ['github-mine', 'github-review']), act('c', 'x', ['gitlab-review']), act('d', 'x')];
  assert.deepEqual(actionsFor(actions, { source: 'github', kind: 'review' }).map((a) => a.id), ['a', 'b']);
  assert.deepEqual(actionsFor(actions, { source: 'gitlab', kind: 'mine' }), []);
});

test('only prompts that use nothing but {key} can start from a bare key, and those that use it ask for one', () => {
  const actions = [act('a', 'Fix {key}'), act('b', 'Review {url}'), act('c', 'Plain'), act('d', '{key} in {repo}')];
  assert.deepEqual(keyOnlyActions(actions).map((a) => a.id), ['a', 'c']);
  assert.deepEqual(actions.map(needsKey), [true, false, false, true]);
});

test('the inbox groups enabled sources into review and mine sections and keeps a source that only has an error', () => {
  const item = (source, kind, key) => ({ source, kind, key });
  const snapshot = {
    enabled: ['github', 'gitlab'], errors: { gitlab: 'glab failed' },
    items: [item('github', 'mine', '1'), item('github', 'review', '2'), item('github', 'review', '3')],
  };
  assert.deepEqual(groupInbox(snapshot), [
    { source: 'github', error: undefined, sections: [{ kind: 'review', items: [item('github', 'review', '2'), item('github', 'review', '3')] }, { kind: 'mine', items: [item('github', 'mine', '1')] }] },
    { source: 'gitlab', error: 'glab failed', sections: [{ kind: 'review', items: [] }, { kind: 'mine', items: [] }] },
  ]);
  assert.deepEqual(groupInbox({ enabled: [], errors: {}, items: [] }), []);
});

test('the inbox status line says whether auto-review is on, how many reviews run, and why it is paused', () => {
  assert.equal(autoReviewLine(null), null);
  assert.equal(autoReviewLine({ enabled: false, running: 0, maxParallel: 2, paused: null }), 'Auto-review: off');
  assert.equal(autoReviewLine({ enabled: true, running: 1, maxParallel: 2, paused: null }), 'Auto-review: on \u00b7 1/2 running');
  assert.equal(autoReviewLine({ enabled: true, running: 0, maxParallel: 2, paused: '5h usage 82%' }), 'Auto-review: on \u00b7 0/2 running \u00b7 paused: 5h usage 82%');
});

test('the header meter shows both windows, rounds them, and says so when the numbers could not be read', () => {
  assert.equal(usageLabel({ fiveHour: 12.4, sevenDay: 34 }), '5h 12% \u00b7 7d 34%');
  assert.equal(usageLabel({ fiveHour: 12, sevenDay: null }), '5h 12% \u00b7 7d ?');
  assert.equal(usageLabel({ fiveHour: null, sevenDay: null, error: 'claude failed' }), 'usage unavailable');
  assert.equal(usageLabel(null), '');
});

test('schedules can run prompts with no placeholders, and auto-review actions that apply to a review kind', () => {
  const actions = [act('a', 'Summarize'), act('b', 'Review {url}', ['gitlab-review']), act('c', 'Fix {key}', ['github-mine']), act('d', 'Look', ['github-review', 'github-mine'])];
  assert.deepEqual(plainActions(actions).map((a) => a.id), ['a', 'd']);
  assert.deepEqual(reviewActions(actions).map((a) => a.id), ['b', 'd']);
});

test('a session shows its context fill and the tokens it has used, and nothing before its first answer', () => {
  const t = { input: 200_000, output: 100_000, cacheRead: 52_000_000, cacheCreation: 900_000, context: 340_000, window: 1_000_000, percent: 34, model: 'claude-opus-5-1' };
  assert.equal(tokenLabel(t), 'ctx 34% \u00b7 1.2M tok');
  assert.equal(tokenLabel({ ...t, input: 300, output: 250, cacheCreation: 300, percent: 2 }), 'ctx 2% \u00b7 850 tok');
  assert.equal(tokenLabel({ ...t, input: 4_000, output: 8_000, cacheCreation: 0 }), 'ctx 34% \u00b7 12K tok');
  assert.equal(tokenLabel({ ...t, input: 999_600, output: 0, cacheCreation: 0 }), 'ctx 34% \u00b7 1M tok');
  assert.equal(tokenLabel(undefined), '');
  assert.equal(tokenDetail(t), 'context 340K of 1M \u00b7 input 200K \u00b7 output 100K \u00b7 cache write 900K \u00b7 cache read 52M \u00b7 claude-opus-5-1');
  assert.equal(tokenDetail(undefined), '');
});
