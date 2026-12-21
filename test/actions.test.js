import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReviewAction, launchPlan, renderPrompt, worktreeName } from '../src/server/actions.js';
import { cleanItemFields } from '../src/server/inbox/item.js';

const item = { key: '42', url: 'https://example.com/octo/widgets/pull/42', repo: 'octo/widgets', title: 'Fix the thing' };

test('placeholders are replaced in one pass, so a value that looks like a placeholder stays literal', () => {
  assert.equal(renderPrompt('Review {key} at {url} ({repo}): {title}', { ...item, title: 'uses {url} inside' }),
    'Review 42 at https://example.com/octo/widgets/pull/42 (octo/widgets): uses {url} inside');
  assert.equal(renderPrompt('{key} {key}', { key: '7' }), '7 7');
});

test('a placeholder with no value is an error naming it', () => {
  assert.throws(() => renderPrompt('Review {url}', { key: '7' }), /\{url\}/);
});

test('item fields are validated: digit key, https url, path-shaped repo, a title cleaned of control characters and capped', () => {
  assert.deepEqual(cleanItemFields({ ...item, title: 'a\nb\u0007c\t d' }), { ...item, title: 'a b c d' });
  assert.equal(cleanItemFields(item).title, 'Fix the thing');
  assert.equal(cleanItemFields({ ...item, title: 'x'.repeat(500) }).title.length, 200);
  for (const patch of [{ key: '4x' }, { key: '' }, { key: 42 }, { url: 'http://example.com/a' }, { url: 'javascript:alert(1)' }, { url: 'nope' }, { repo: '../etc' }, { repo: 'a b/c' }, { repo: 'single' }]) {
    assert.equal(cleanItemFields({ ...item, ...patch }), null, JSON.stringify(patch));
  }
});

test('worktree names keep to a-z, 0-9 and hyphens and stop at 60 characters without a trailing hyphen', () => {
  assert.equal(worktreeName('Review', '42'), 'review-42');
  assert.equal(worktreeName('my_action!', 'a/b c'), 'my-action-a-b-c');
  const long = worktreeName('x'.repeat(58), '12345');
  assert.equal(long.length <= 60, true);
  assert.match(long, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(worktreeName('a'.repeat(59), 'b'), `${'a'.repeat(59)}`);
});

const actions = [
  { id: 'review', label: 'Review', prompt: 'Review {url} in {repo}', appliesTo: ['github-review'], isolated: true },
  { id: 'poke', label: 'Poke', prompt: 'Look at {key}', appliesTo: [], isolated: false },
];

test('a plan for an inbox item renders the prompt from the validated item and names the worktree for an isolated action', () => {
  assert.deepEqual(launchPlan({ actions, action: 'review', item }), {
    action: actions[0], key: '42', repo: 'octo/widgets', prompt: 'Review https://example.com/octo/widgets/pull/42 in octo/widgets', worktree: 'review-42',
  });
});

test('a plan for a bare key supports prompts that only use the key, and not isolated means no worktree', () => {
  assert.deepEqual(launchPlan({ actions, action: 'poke', key: '9' }), { action: actions[1], key: '9', repo: undefined, prompt: 'Look at 9', worktree: null });
  assert.throws(() => launchPlan({ actions, action: 'review', key: '9' }), (err) => err.status === 400 && /\{url\}/.test(err.message));
});

test('an unknown action, an invalid item and an invalid key are refused with 400', () => {
  const refused = (args, re) => assert.throws(() => launchPlan({ actions, ...args }), (err) => err.status === 400 && re.test(err.message));
  refused({ action: 'ghost', key: '1' }, /unknown action/);
  refused({ action: 'review', item: { ...item, url: 'http://x.example/a' } }, /item/);
  refused({ action: 'poke', key: 'abc' }, /key/);
});

test('a prompt that renders to a leading dash is refused', () => {
  const dash = [{ id: 'd', label: 'D', prompt: '{title}', appliesTo: [], isolated: false }];
  assert.throws(() => launchPlan({ actions: dash, action: 'd', item: { ...item, title: '-rf' } }), (err) => err.status === 400 && /"-"/.test(err.message));
});

test('a plan with only a suffix is a keyless launch: no placeholders to fill, and an isolated action gets a worktree from the suffix', () => {
  const keyless = [
    { id: 'digest', label: 'Digest', prompt: 'Summarize the week', appliesTo: [], isolated: true },
    { id: 'needs', label: 'Needs', prompt: 'Look at {key}', appliesTo: [], isolated: false },
  ];
  assert.deepEqual(launchPlan({ actions: keyless, action: 'digest', suffix: '20261221-0900' }), {
    action: keyless[0], key: undefined, repo: undefined, prompt: 'Summarize the week', worktree: 'digest-20261221-0900',
  });
  assert.throws(() => launchPlan({ actions: keyless, action: 'needs', suffix: 'x' }), (err) => err.status === 400 && /\{key\}/.test(err.message));
  assert.throws(() => launchPlan({ actions: keyless, action: 'digest' }), (err) => err.status === 400 && /key/.test(err.message));
});

test('the review kinds are the ones ending in "-review"', () => {
  assert.equal(isReviewAction({ appliesTo: ['github-mine', 'gitlab-review'] }), true);
  assert.equal(isReviewAction({ appliesTo: ['github-mine'] }), false);
  assert.equal(isReviewAction({ appliesTo: [] }), false);
});
