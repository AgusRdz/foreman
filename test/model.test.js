import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor, groupInbox, keyOnlyActions, needsKey } from '../public/model.js';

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
