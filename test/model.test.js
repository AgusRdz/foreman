import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchPlan } from '../src/server/actions.js';
import {
  actionsFor, autoReviewLine, cardTitle, isDone, shownState, clonesUnder, commandPreview, contextLine, contextPercent, filterRepos, filterSessions, inboxView, itemKey,
  keyOnlyActions, kindOf, lastActivityAt, launchBlocker, launchKinds, needsKey, neighbor, nextWaiting, plainActions, branchLine, diffLineKind, rankItems, reviewTags, soundEvent, contextTone, hasNews, isStale, sinceLooked, stateLabel, cronWords, repoName, reviewActions, sessionFor, splitSessions,
  stateCounts, syncLabel, tokenDetail, usageAccount, usageLeft, groupByWorkspace, groupState, sessionsHere, holdsCheckout, worktreeLoss,
  EFFORTS, MODELS, OTHER_MODEL, PERMISSION_MODES, accountChoices, accountFilters, accountLabel, filterByAccount, clockChoices, launchOptions, modelChoice, otherModelProblem,
} from '../public/model.js';
import { EFFORTS as SERVER_EFFORTS, PERMISSION_MODES as SERVER_MODES, cleanLaunchOptions, newSessionArgs } from '../src/server/launch.js';

const act = (id, prompt, appliesTo = []) => ({ id, label: id, prompt, appliesTo, isolated: false });

test('removing a worktree warns about ignored files and the sessions that ran there', () => {
  assert.equal(worktreeLoss({ ended: [] }), 'Remove it? Files git ignores, such as .env, go too.');
  assert.match(worktreeLoss({ ended: ['Review', 'Fix'] }), /Review, Fix will no longer resume there\.$/);
});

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

test('the inbox status line says whether auto-review is on, how many reviews run, and why it is paused', () => {
  assert.equal(autoReviewLine(null), null);
  assert.equal(autoReviewLine({ enabled: false, running: 0, maxParallel: 2, paused: null }), 'Auto-review: off');
  assert.equal(autoReviewLine({ enabled: true, running: 1, maxParallel: 2, paused: null }), 'Auto-review: 1 of 2 running');
  assert.equal(autoReviewLine({ enabled: true, running: 0, maxParallel: 2, paused: '5h usage 82%' }), 'Auto-review: 0 of 2 running, paused: 5h usage 82%');
});

test('the header meter shows what is left of both windows, rounded, and nothing when the numbers could not be read', () => {
  const left = (usage) => usageLeft(usage).map((w) => [w.label, w.left]);
  assert.deepEqual(left({ fiveHour: 65.4, sevenDay: 19 }), [['5h', 35], ['7d', 81]]);
  assert.deepEqual(left({ fiveHour: 100, sevenDay: null }), [['5h', 0], ['7d', null]]);
  assert.deepEqual(left({ fiveHour: null, sevenDay: null, error: 'claude failed' }), []);
  assert.deepEqual(left(null), []);
  const details = usageLeft({ fiveHour: 65, sevenDay: 19, fiveHourResets: '3am' }).map((w) => w.detail);
  assert.deepEqual(details, ['Session: 65% used, resets 3am', 'Week: 19% used']);
});

test('each window has its own color, by the number it shows: green, amber from 20% left and red from 10%', () => {
  const tones = (fiveHour, sevenDay) => usageLeft({ fiveHour, sevenDay }).map((w) => w.tone);
  assert.deepEqual(tones(65, 19), ['good', 'good']);
  assert.deepEqual(tones(79.4, 79.5), ['good', 'warn']);
  assert.deepEqual(tones(89, 90), ['warn', 'bad']);
  assert.deepEqual(tones(100, null), ['bad', '']);
});

test('schedules can run prompts with no placeholders, and auto-review actions that apply to a review kind', () => {
  const actions = [act('a', 'Summarize'), act('b', 'Review {url}', ['gitlab-review']), act('c', 'Fix {key}', ['github-mine']), act('d', 'Look', ['github-review', 'github-mine'])];
  assert.deepEqual(plainActions(actions).map((a) => a.id), ['a', 'd']);
  assert.deepEqual(reviewActions(actions).map((a) => a.id), ['b', 'd']);
});

const T = { input: 200_000, output: 2_500, cacheRead: 52_000_000, cacheCreation: 900_000, context: 131_800, window: 1_000_000, percent: 13, model: 'claude-opus-5-1' };

test('the card shows the context percent, and the detail line spells out the context, the output and the model', () => {
  assert.equal(contextPercent(T), '13%');
  assert.equal(contextPercent(undefined), '');
  assert.equal(contextLine(T), 'Context 131.8k of 1M (13%), 2.5k out, claude-opus-5-1');
  assert.equal(contextLine({ ...T, context: 950, window: 200_000, percent: 0, output: 40, model: null }), 'Context 950 of 200k (0%), 40 out');
  assert.equal(contextLine({ ...T, context: 999_960 }), 'Context 1M of 1M (13%), 2.5k out, claude-opus-5-1');
  assert.equal(contextLine(undefined), '');
  assert.equal(tokenDetail(T), 'context 131.8k of 1M, input 200k, output 2.5k, cache write 900k, cache read 52M, claude-opus-5-1');
  assert.equal(tokenDetail(undefined), '');
});

const ACTION_LABELS = [act('review', 'Review {url}', ['github-review']), act('fix', 'Fix {key}')].map((a) => ({ ...a, label: a.id === 'review' ? 'Review' : 'Fix' }));
const sess = (id, extra) => ({ id, state: 'idle', cwd: 'C:\\work\\widgets', createdAt: '2026-01-01T00:00:00Z', ...extra });

test('a card is titled by the name the user gave, else the number and action label, else the action, else as a plain session', () => {
  assert.equal(cardTitle(sess('a', { name: 'Billing', action: 'review', key: '42' }), ACTION_LABELS), 'Billing');
  assert.equal(cardTitle(sess('a', { action: 'review', key: '42' }), ACTION_LABELS), '#42 Review');
  assert.equal(cardTitle(sess('a', { action: 'fix' }), ACTION_LABELS), 'Fix');
  assert.equal(cardTitle(sess('a', { action: 'gone', key: '7' }), ACTION_LABELS), '#7 gone');
  assert.equal(cardTitle(sess('a', { prompt: 'hello' }), ACTION_LABELS), 'plain session');
  assert.equal(cardTitle(sess('a', { aiTitle: 'Fix the login' }), ACTION_LABELS), 'Fix the login');
  assert.equal(cardTitle(sess('a', { aiTitle: 'Fix the login', external: true }), ACTION_LABELS), 'Fix the login');
  assert.equal(cardTitle(sess('a', { aiTitle: 'Fix the login', name: 'Billing' }), ACTION_LABELS), 'Billing');
  assert.equal(cardTitle(sess('a', { aiTitle: 'Review it', action: 'review', key: '42' }), ACTION_LABELS), '#42 Review');
});

test('the repo folder name comes from either kind of separator', () => {
  assert.equal(repoName(sess('a')), 'widgets');
  assert.equal(repoName(sess('a', { cwd: '/home/u/widgets/' })), 'widgets');
});

test('launch kinds count every session by its action, list only the kinds present, and filter by one', () => {
  const list = [sess('a', { action: 'review' }), sess('b', { action: 'review' }), sess('c'), sess('d', { action: 'fix', state: 'ended' })];
  assert.deepEqual(launchKinds(list, ACTION_LABELS), [
    { id: 'all', label: 'All', count: 4 }, { id: 'plain', label: 'Plain session', count: 1 }, { id: 'review', label: 'Review', count: 2 }, { id: 'fix', label: 'Fix', count: 1 },
  ]);
  assert.deepEqual(launchKinds([sess('a', { action: 'review' })], ACTION_LABELS).map((k) => k.id), ['all', 'review']);
  assert.deepEqual(launchKinds([], ACTION_LABELS), [{ id: 'all', label: 'All', count: 0 }]);
  assert.equal(kindOf(sess('c')), 'plain');
  assert.deepEqual(filterSessions(list, 'review').map((s) => s.id), ['a', 'b']);
  assert.deepEqual(filterSessions(list, 'plain').map((s) => s.id), ['c']);
  assert.equal(filterSessions(list, 'all').length, 4);
});

test('live sessions come first in the order they were opened, and ended ones follow, newest first', () => {
  const list = [
    sess('old-live', { createdAt: '2026-01-01T00:00:00Z' }), sess('ended', { state: 'ended', createdAt: '2026-01-05T00:00:00Z' }),
    sess('new-live', { state: 'working', createdAt: '2026-01-03T00:00:00Z' }), sess('ended-old', { state: 'ended', createdAt: '2026-01-02T00:00:00Z' }),
  ];
  const { live, ended } = splitSessions(list);
  assert.deepEqual(live.map((s) => s.id), ['old-live', 'new-live']);
  assert.deepEqual(ended.map((s) => s.id), ['ended', 'ended-old']);
});

test('live sessions of one repository sit together where its oldest one is, and Alt+J follows that order', () => {
  const at = (id, day, workspace, state = 'idle') => sess(id, { state, workspace, createdAt: `2026-01-0${day}T00:00:00Z` });
  const list = [at('a1', 1, '/r/a'), at('b1', 2, '/r/b', 'waiting'), at('a2', 3, '/r/a', 'waiting'), at('c', 4, '/r/c'), at('b2', 5, '/r/b')];
  assert.deepEqual(splitSessions(list).live.map((s) => s.id), ['a1', 'a2', 'b1', 'b2', 'c']);
  assert.equal(nextWaiting(list, 'a2').id, 'b1');
  assert.deepEqual([...groupByWorkspace(splitSessions(list).live).keys()], ['/r/a', '/r/b', '/r/c']);
  assert.deepEqual([...groupByWorkspace([sess('x', { cwd: '/r/x' })]).keys()], ['/r/x']);
});

test('a folded group shows the state most in need of me', () => {
  const of = (...states) => groupState(states.map((state, i) => sess(String(i), { state })));
  assert.equal(of('idle', 'working', 'waiting'), 'waiting');
  assert.equal(of('idle', 'starting', 'working'), 'working');
  assert.equal(of('idle', 'starting'), 'starting');
  assert.equal(of('idle', 'idle'), 'idle');
});

test('New session offers the live sessions of a repository and its last three ended ones, and knows when the checkout is taken', () => {
  const here = '/r/a';
  const list = [
    sess('live', { cwd: here }), sess('inner', { cwd: '/r/a/pkg', workspace: here, external: true, state: 'working' }),
    sess('wt', { cwd: here, worktree: 'w1', state: 'working' }), sess('elsewhere', { cwd: '/r/b' }),
    ...[1, 2, 3, 4].map((d) => sess(`e${d}`, { cwd: here, state: 'ended', endedAt: `2026-01-0${d}T00:00:00Z` })),
    sess('gone-outside', { cwd: here, state: 'ended', external: true, endedAt: '2026-01-09T00:00:00Z' }),
  ];
  const { live, ended } = sessionsHere(list, here);
  assert.deepEqual(live.map((s) => s.id), ['live', 'inner', 'wt']);
  assert.deepEqual(ended.map((s) => s.id), ['e4', 'e3', 'e2']);
  assert.deepEqual(sessionsHere(list, ''), { live: [], ended: [] });
  assert.equal(holdsCheckout(list, here), true);
  assert.equal(holdsCheckout(list.filter((s) => s.id !== 'live'), here), false);
  assert.equal(holdsCheckout(list, '/r/b'), true);
  assert.equal(holdsCheckout(list, '/r/c'), false);
});

test('the next waiting session is the one after the selected in list order, wrapping around, and none when nobody waits', () => {
  const at = (id, day, state) => sess(id, { state, createdAt: `2026-01-0${day}T00:00:00Z` });
  const list = [at('c', 3, 'waiting'), at('a', 1, 'waiting'), at('b', 2, 'idle')];
  assert.equal(nextWaiting(list, null).id, 'a');
  assert.equal(nextWaiting(list, 'a').id, 'c');
  assert.equal(nextWaiting(list, 'c').id, 'a');
  assert.equal(nextWaiting([at('b', 2, 'idle')], 'b'), null);
});

test('the last activity is the latest of the times the session recorded, and the header counts waiting and working sessions', () => {
  assert.equal(lastActivityAt(sess('a')), '2026-01-01T00:00:00Z');
  assert.equal(lastActivityAt(sess('a', { lastAnsweredAt: '2026-01-02T00:00:00Z', waitingSince: '2026-01-01T12:00:00Z' })), '2026-01-02T00:00:00Z');
  assert.equal(lastActivityAt(sess('a', { state: 'ended', lastAnsweredAt: '2026-01-02T00:00:00Z', endedAt: '2026-01-03T00:00:00Z' })), '2026-01-03T00:00:00Z');
  assert.deepEqual(stateCounts([sess('a', { state: 'waiting' }), sess('b', { state: 'working' }), sess('c', { state: 'working' }), sess('d'), sess('e', { state: 'ended' })]), { waiting: 1, done: 0, working: 2 });
});

const item = (source, kind, key, extra) => ({ source, kind, key, title: `Title ${key}`, repo: 'octo/widgets', author: 'ana', url: 'https://example.com/x', ...extra });
const SNAP = {
  enabled: ['github', 'gitlab'], errors: { gitlab: 'glab failed' },
  items: [item('github', 'mine', '1'), item('github', 'review', '2'), item('github', 'review', '3', { author: 'bo', title: 'Fix login' })],
};

test('the inbox view has a chip per enabled source with its count and sections headed with the source when there are two', () => {
  const view = inboxView(SNAP, {});
  assert.deepEqual(view.chips, [{ source: 'github', label: 'GitHub', count: 3 }, { source: 'gitlab', label: 'GitLab', count: 0 }]);
  assert.deepEqual(view.blocks.map((b) => [b.source, b.error, b.sections.map((x) => [x.heading, x.items.map((i) => i.key)])]), [
    ['github', undefined, [['GitHub: review requested or assigned (2)', ['2', '3']], ['GitHub: mine (1)', ['1']]]],
    ['gitlab', 'glab failed', []],
  ]);
});

test('with one source enabled the section headings carry no source name, and an empty section is left out', () => {
  const one = { enabled: ['github'], errors: {}, items: [item('github', 'mine', '1')] };
  assert.deepEqual(inboxView(one, {}).blocks[0].sections.map((x) => x.heading), ['Mine (1)']);
  assert.deepEqual(inboxView({ enabled: [], errors: {}, items: [] }, {}), { chips: [], blocks: [] });
});

test('a source chip narrows the inbox to that source, and the filter text matches number, title, repo and author', () => {
  assert.deepEqual(inboxView(SNAP, { source: 'gitlab' }).blocks.map((b) => b.source), ['gitlab']);
  const keys = (query) => inboxView(SNAP, { query }).blocks[0].sections.flatMap((x) => x.items.map((i) => i.key));
  assert.deepEqual(keys('LOGIN'), ['3']);
  assert.deepEqual(keys('bo'), ['3']);
  assert.deepEqual(keys('#2'), ['2']);
  assert.deepEqual(keys('octo/wid'), ['2', '3', '1']);
  assert.deepEqual(keys('nothing'), []);
  assert.deepEqual(inboxView(SNAP, { query: '  ' }).blocks[0].sections.length, 2);
  assert.equal(inboxView(SNAP, { query: 'login' }).chips[0].count, 3);
});

test('a number shows as # on GitHub and ! on GitLab, and the sync line says how long ago, or that it is running or has not run', () => {
  assert.equal(itemKey({ source: 'github', key: '42' }), '#42');
  assert.equal(itemKey({ source: 'gitlab', key: '42' }), '!42');
  const now = Date.parse('2026-01-01T00:10:00Z');
  assert.equal(syncLabel({ refreshedAt: '2026-01-01T00:07:00Z', refreshing: false }, now), 'synced 3m ago');
  assert.equal(syncLabel({ refreshedAt: '2026-01-01T00:07:00Z', refreshing: true }, now), 'syncing\u2026');
  assert.equal(syncLabel({ refreshedAt: null, refreshing: false }, now), 'not synced yet');
});

test('an item shows an existing session only for a live one that the same action started on the same number and repo', () => {
  const review = ACTION_LABELS[0];
  const mine = sess('a', { action: 'review', key: '2', repo: 'octo/widgets' });
  const target = item('github', 'review', '2');
  assert.equal(sessionFor([mine], target, review), mine);
  assert.equal(sessionFor([{ ...mine, state: 'ended' }], target, review), undefined);
  assert.equal(sessionFor([{ ...mine, key: '3' }], target, review), undefined);
  assert.equal(sessionFor([{ ...mine, repo: 'octo/other' }], target, review), undefined);
  assert.equal(sessionFor([{ ...mine, action: 'fix' }], target, review), undefined);
});

test('the command preview shows the session id slot, the worktree of an isolated action and the rendered prompt', () => {
  const review = { ...ACTION_LABELS[0], prompt: 'Review {key} please', isolated: true };
  assert.equal(commandPreview(null, ''), 'claude --session-id <id>');
  assert.equal(commandPreview(null, '', true), 'claude --session-id <id> --worktree=session-<id>');
  assert.equal(commandPreview({ ...review, isolated: false }, '42', true), commandPreview(review, '42'));
  assert.equal(commandPreview(review, '42'), 'claude --session-id <id> --worktree=review-42 "Review 42 please"');
  assert.equal(commandPreview(review, ''), 'claude --session-id <id> --worktree=review-<key> "Review <key> please"');
  assert.equal(commandPreview({ ...review, isolated: false }, '42'), 'claude --session-id <id> "Review 42 please"');
  const nightly = { id: 'nightly', label: 'Nightly', prompt: 'Say "hi"', appliesTo: [], isolated: true };
  assert.equal(commandPreview(nightly, ''), 'claude --session-id <id> --worktree=nightly-<time> "Say \\"hi\\""');
});

test('the preview names the same worktree and prompt the server will launch with', () => {
  const action = { id: 'review', label: 'Review', prompt: 'Review {key}', appliesTo: [], isolated: true };
  const plan = launchPlan({ actions: [action], action: 'review', key: '42' });
  assert.equal(commandPreview(action, '42'), `claude --session-id <id> --worktree=${plan.worktree} "${plan.prompt}"`);
});

test('the preview shows the options as the flags the server will pass, those of the action unless the launch has its own', () => {
  const action = { id: 'fix', label: 'Fix', prompt: 'Fix', appliesTo: [], isolated: false, model: 'opus', effort: 'low', permissionMode: 'plan' };
  assert.deepEqual(launchOptions(action), { model: 'opus', effort: 'low', permissionMode: 'plan', account: '' });
  assert.deepEqual(launchOptions(null), { model: '', effort: '', permissionMode: '', account: '' });
  const args = newSessionArgs('<id>', '', undefined, cleanLaunchOptions(action));
  assert.equal(commandPreview(action, ''), `claude ${args.join(' ')} "Fix"`);
  assert.equal(commandPreview(action, '', false, launchOptions(null)), 'claude --session-id <id> "Fix"');
  assert.equal(commandPreview(null, '', false, { ...launchOptions(null), model: ' haiku ' }), 'claude --session-id <id> --model=haiku');
});

test('the page offers exactly the efforts and permission modes the server takes, and no way to skip permissions', () => {
  assert.deepEqual(EFFORTS, SERVER_EFFORTS);
  assert.deepEqual(PERMISSION_MODES, SERVER_MODES);
  assert.equal(PERMISSION_MODES.includes('bypassPermissions'), false);
  for (const model of MODELS) assert.deepEqual(cleanLaunchOptions({ model }), { model });
});

test('the model list shows a model it has as itself, no model as the default, and any other one as Other', () => {
  assert.equal(modelChoice(undefined), '');
  assert.equal(modelChoice(' '), '');
  for (const model of MODELS) assert.equal(modelChoice(model), model);
  assert.equal(modelChoice('claude-opus-5-6'), OTHER_MODEL);
  assert.equal(MODELS.includes(OTHER_MODEL), false);
});

test('Other needs a model name, and any other choice needs none', () => {
  for (const name of ['', '  ']) assert.match(otherModelProblem(OTHER_MODEL, name), /model name/);
  assert.equal(otherModelProblem(OTHER_MODEL, 'claude-opus-5-6'), '');
  for (const choice of ['', ...MODELS]) assert.equal(otherModelProblem(choice, ''), '');
});

test('a request assigned to me says so', () => {
  assert.deepEqual(reviewTags({ assigned: true, myReview: 'none' }), [['assigned', ''], ['not reviewed', '']]);
});

test('launch needs a chosen place, a number when the action asks for one, and a plain session in a folder', () => {
  const review = { ...ACTION_LABELS[0], prompt: 'Review {key}' };
  const plain = { id: 'digest', label: 'Digest', prompt: 'Summarize', appliesTo: [], isolated: false };
  assert.equal(launchBlocker({ path: '', action: null, key: '', folder: false }), 'Choose a repository');
  assert.equal(launchBlocker({ path: '/r', action: null, key: '', folder: false }), null);
  assert.equal(launchBlocker({ path: '', action: { ...plain, cwd: '/notes' }, key: '', folder: false }), null);
  assert.equal(launchBlocker({ path: '/r', action: review, key: '', folder: false }), 'Enter the PR/MR number');
  assert.equal(launchBlocker({ path: '/r', action: review, key: '4x', folder: false }), 'Enter the PR/MR number');
  assert.equal(launchBlocker({ path: '/r', action: review, key: '42', folder: false }), null);
  assert.equal(launchBlocker({ path: '/r', action: plain, key: '', folder: false }), null);
  assert.equal(launchBlocker({ path: '/r', action: plain, key: '', folder: true }), 'A folder starts a plain session');
});

test('the repository list filters by name or path, and a root counts the clones found under it', () => {
  const repos = [{ name: 'widgets', path: 'C:\\Work\\widgets' }, { name: 'api', path: 'C:\\Work\\team\\api' }, { name: 'other', path: 'D:\\code\\other' }];
  assert.deepEqual(filterRepos(repos, 'WID').map((r) => r.name), ['widgets']);
  assert.deepEqual(filterRepos(repos, 'team').map((r) => r.name), ['api']);
  assert.equal(filterRepos(repos, '').length, 3);
  assert.deepEqual(filterRepos([{ name: 'x', path: '/api/x' }, { name: 'my-api', path: '/m' }, { name: 'api', path: '/a' }], 'api').map((r) => r.name), ['api', 'my-api', 'x']);
  assert.equal(clonesUnder('c:/work/', repos), 2);
  assert.equal(clonesUnder('C:\\Work\\widgets', repos), 1);
  assert.equal(clonesUnder('C:\\Wor', repos), 0);
});

test('the branch line compares with the default branch, or says there is none', () => {
  assert.equal(branchLine({ branch: 'feat', base: 'origin/main', ahead: 3, behind: 0 }), 'feat: 3 ahead, 0 behind origin/main');
  assert.match(branchLine({ branch: null, base: null }), /^detached HEAD: .* against HEAD$/);
});

test('diff lines are told apart, and every line of an untracked file is an added one', () => {
  const kinds = ['@@ -1 +1 @@', '--- a/x', '+++ /dev/null', '--- a comment', '+new', '-old', ' same'].map((line) => diffLineKind(line, 'committed'));
  assert.deepEqual(kinds, ['hunk', 'meta', 'meta', 'removed', 'added', 'removed', '']);
  assert.equal(diffLineKind('+++ b/x', 'untracked'), 'added');
});

test('the palette ranks a start over a word, a word over the inside, initials, letters in order, then the detail', () => {
  const items = ['xnwx', 'snow', 'ninety w', 'go to next waiting', 'a nwb', 'nwa'].map((label) => ({ label }));
  items.push({ label: 'other', detail: 'nw' }, { label: 'none' });
  assert.deepEqual(rankItems(items, ' NW ').map((i) => i.label), ['nwa', 'a nwb', 'xnwx', 'ninety w', 'go to next waiting', 'snow', 'other']);
});

test('an empty palette leaves out the items that need typing, and at most 50 rows show', () => {
  assert.deepEqual(rankItems([{ label: 'a', typedOnly: true }, { label: 'b' }], '').map((i) => i.label), ['b']);
  assert.equal(rankItems(Array.from({ length: 80 }, () => ({ label: 'a' })), 'a').length, 50);
});

test('a new wait sounds over a finished turn, and a new session, an old wait or a first list are silent', () => {
  const s = (id, state, waitingSince) => ({ id, state, waitingSince });
  assert.equal(soundEvent([s(1, 'working'), s(2, 'working')], [s(1, 'idle'), s(2, 'waiting', 't1')]), 'waiting');
  assert.equal(soundEvent([s(1, 'working')], [s(1, 'idle')]), 'done');
  assert.equal(soundEvent([s(1, 'waiting', 't1')], [s(1, 'waiting', 't1')]), null);
  assert.equal(soundEvent([s(1, 'waiting', 't1')], [s(1, 'waiting', 't2')]), 'waiting');
  assert.equal(soundEvent([], [s(1, 'waiting', 't1')]), null);
});

test('review tags say what I did, what others said and whether it can merge', () => {
  assert.deepEqual(reviewTags({ myReview: 'approved', approvals: { given: 1, required: 2 }, changesRequested: true, conflicts: true }),
    [['conflicts', 'bad'], ['you approved', 'good'], ['changes requested', 'warn'], ['approved 1/2', '']]);
  assert.deepEqual(reviewTags({ myReview: null, approvals: { given: 2, required: null } }), [['2 approved', 'good']]);
  assert.deepEqual(reviewTags({ myReview: null, approvals: null }), []);
});

test('snoozed items leave the list and its counts, and come last when shown', () => {
  const it = (key, over) => ({ source: 'github', kind: 'review', key, title: key, repo: 'o/r', ...over });
  const snapshot = { enabled: ['github'], errors: {}, items: [it('1', { snoozed: true }), it('2')] };
  const view = (ui) => inboxView(snapshot, ui);
  assert.equal(view({}).chips[0].count, 1);
  const [section] = view({}).blocks[0].sections;
  assert.deepEqual([section.heading, section.items.map((i) => i.key), section.snoozed], ['Review requested or assigned (1)', ['2'], 1]);
  assert.deepEqual(view({ showSnoozed: true }).blocks[0].sections[0].items.map((i) => i.key), ['2', '1']);
  assert.equal(inboxView({ ...snapshot, items: [it('1', { snoozed: true })] }, {}).blocks[0].sections.length, 1);
});

test('the summary counts what happened after the last look, or since the start for a session never opened', () => {
  const now = Date.parse('2026-01-01T01:00:00Z');
  const at = (m) => `2026-01-01T00:${m}:00.000Z`;
  const activity = { prompts: 3, edits: 4, files: [{ path: '/a', at: at(10) }, { path: '/b', at: at(50) }], commits: 1, tests: 2, lastTest: 'passed', subagents: 0, skill: { name: 'review', at: at(10) } };
  assert.deepEqual(sinceLooked({ activity }, null, now), {
    text: 'Since it started: 3 prompts, 4 edits in 2 files, 1 commit, tests 2\u00d7 (last passed), last skill review', title: '/a\n/b',
  });
  const seen = { at: at(37), prompts: 3, edits: 3, commits: 1, tests: 2, subagents: 0 };
  assert.deepEqual(sinceLooked({ activity }, seen, now), { text: '23m since you last looked: 1 edit in 1 file', title: '/b' });
  assert.equal(hasNews({ activity }, seen), true);
  assert.equal(sinceLooked({ activity }, { ...seen, edits: 4 }, now).text, '23m since you last looked: nothing new');
  assert.equal(hasNews({ activity }, { ...seen, edits: 4 }), false);
  assert.equal(hasNews({}, null), false);
});

test('a parked session is listed apart, and neither counts nor is the next waiting one', () => {
  const at = (id, day, state, parked) => sess(id, { state, parked, createdAt: `2026-01-0${day}T00:00:00Z` });
  const list = [at('a', 1, 'waiting', { reason: 'QA' }), at('b', 2, 'waiting'), at('c', 3, 'working', { reason: 'x' })];
  const { live, parked } = splitSessions(list);
  assert.deepEqual([live.map((s) => s.id), parked.map((s) => s.id)], [['b'], ['a', 'c']]);
  assert.deepEqual(stateCounts(list), { waiting: 1, done: 0, working: 0 });
  assert.equal(nextWaiting(list, 'b').id, 'b');
});

test('a park goes stale after two working days, weekends aside', () => {
  const friday = new Date(2026, 0, 2, 17).toISOString();
  assert.equal(isStale(friday, new Date(2026, 0, 5, 9).getTime()), false);
  assert.equal(isStale(friday, new Date(2026, 0, 6, 18).getTime()), true);
});

test('the context warns from 80% and alarms from 90%, and subagents have their share of the output', () => {
  assert.deepEqual([79, 80, 89, 90].map((percent) => contextTone({ percent })), ['', 'warn', 'warn', 'bad']);
  assert.match(contextLine({ context: 1000, window: 1_000_000, percent: 0, output: 31000, subagentOutput: 4000 }), /31k out, 4k of it by subagents$/);
  assert.equal(stateLabel({ state: 'working', background: 2 }), 'working, 2 in background');
  assert.equal(stateLabel({ state: 'idle', background: 0 }), 'idle');
});

test('a session started outside foreman is named after its folder and has its own kind', () => {
  const s = { id: 'x', external: true, cwd: '/w/api', state: 'idle' };
  assert.equal(cardTitle(s, []), 'api');
  assert.deepEqual(launchKinds([s], []).at(-1), { id: 'outside', label: 'Outside foreman', count: 1 });
});

test('a cron reads in words, and one with no short wording gives none', () => {
  const words = {
    '1 16 * * 1-5': 'At 16:01, on Monday to Friday', '0 9 * * *': 'At 09:00, every day', '0,30 9,14 * * mon,wed': 'At 09:00, 09:30, 14:00 and 14:30, on Monday and Wednesday',
    '*/15 9-17 * * *': 'Every 15 minutes from 09:00 to 17:59', '5 * * * *': 'Every hour at minute 5', '0 */2 * * 0': 'Every 2 hours at minute 0, on Sunday', '* * * * *': 'Every minute',
    '0 8 1,15 jan *': 'At 08:00, on day 1 and 15 of the month, in January', '0 8 1 * 1': 'At 08:00, on day 1 of the month or on Monday',
    '0 9 * * 1#2': null, '1-5 9 * * *': null, 'x': null,
  };
  for (const [cron, text] of Object.entries(words)) assert.equal(cronWords(cron), text, cron);
});

test('an idle session says why its last turn stopped short, and an interrupted one makes no sound', () => {
  const stopped = (why, state = 'idle') => ({ id: 1, state, createdAt: '2026-01-01T00:00:00Z', stopped: { why, at: '2026-01-02T00:00:00Z' } });
  assert.equal(stateLabel(stopped('interrupted')), 'idle, interrupted');
  assert.equal(stateLabel(stopped('rate_limit')), 'idle, usage or rate limit reached');
  assert.equal(stateLabel(stopped('unknown')), 'idle, API error');
  assert.equal(stateLabel(stopped('interrupted', 'ended')), 'ended');
  assert.equal(lastActivityAt(stopped('interrupted')), '2026-01-02T00:00:00Z');
  assert.equal(soundEvent([{ id: 1, state: 'working' }], [stopped('interrupted')]), null);
  assert.equal(soundEvent([{ id: 1, state: 'working' }], [stopped('rate_limit')]), 'done');
});

test('assigned issues get their own section, after the pull requests, and GitLab writes them with #', () => {
  const snap = { enabled: ['github', 'gitlab'], errors: {}, items: [item('github', 'issue', '4'), item('github', 'review', '2'), item('gitlab', 'issue', '7')] };
  assert.deepEqual(inboxView(snap, {}).blocks.map((b) => b.sections.map((x) => x.heading)), [['GitHub: review requested or assigned (1)', 'GitHub: assigned issues (1)'], ['GitLab: assigned issues (1)']]);
  assert.equal(itemKey(item('gitlab', 'issue', '7')), '#7');
  assert.equal(itemKey(item('gitlab', 'review', '7')), '!7');
  assert.deepEqual(actionsFor([{ id: 'fix', appliesTo: ['github-issue'] }, { id: 'rev', appliesTo: ['github-review'] }], item('github', 'issue', '4')).map((a) => a.id), ['fix']);
});

test('a session is done when it finished a turn after I last looked and I am not looking, until I look', () => {
  const finished = { id: 'a', state: 'idle', lastAnsweredAt: '2026-12-24T10:00:00Z' };
  assert.equal(isDone(finished, null, null), true, 'never looked at');
  assert.equal(isDone(finished, { at: '2026-12-24T09:00:00Z' }, null), true, 'looked before it finished');
  assert.equal(isDone(finished, { at: '2026-12-24T10:05:00Z' }, null), false, 'looked after it finished');
  assert.equal(isDone(finished, null, 'a'), false, 'on screen now');
  assert.equal(isDone({ ...finished, stopped: { why: 'interrupted' } }, null, null), false, 'a turn cut short is plain idle');
  assert.equal(isDone({ id: 'b', state: 'idle' }, null, null), false, 'never answered');
  assert.equal(isDone({ ...finished, state: 'working' }, null, null), false);
  const done = { ...finished, done: true };
  assert.equal(shownState(done), 'done');
  assert.equal(stateLabel(done), 'done');
  assert.deepEqual(stateCounts([done, { ...done, id: 'p', parked: { reason: 'x' } }]), { waiting: 0, done: 1, working: 0 });
  assert.equal(groupState([{ state: 'working' }, done]), 'done', 'a group with one done shows done over working');
  assert.equal(groupState([{ state: 'waiting' }, done]), 'waiting');
});

test('Alt+J goes to the next one waiting, and with none waiting, to the next one done', () => {
  const list = [
    { id: 'a', state: 'idle', createdAt: '1' }, { id: 'b', state: 'idle', done: true, createdAt: '2' }, { id: 'c', state: 'working', createdAt: '3' },
  ];
  assert.equal(nextWaiting(list, 'a')?.id, 'b');
  assert.equal(nextWaiting([...list, { id: 'd', state: 'waiting', createdAt: '4' }], 'a')?.id, 'd');
  assert.equal(nextWaiting(list.filter((s) => !s.done), 'a'), null);
});

test('the hours to choose from are every half hour, and a saved time between them stays in its place', () => {
  const all = clockChoices('18:00', 'en-GB');
  assert.equal(all.length, 48);
  assert.deepEqual([all[0], all[1], all.at(-1)], [['00:00', '00:00'], ['00:30', '00:30'], ['23:30', '23:30']]);
  assert.deepEqual(clockChoices('18:10', 'en-GB').slice(36, 39).map(([time]) => time), ['18:00', '18:10', '18:30']);
  assert.match(clockChoices('18:00', 'en-US')[36][1], /^06:00\sPM$/);
});

test('the accounts to choose from start with the default one, and keep one an action names that left Settings', () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }, { name: ' ', folder: '' }];
  assert.deepEqual(accountChoices(accounts, 'Work'), [['', 'Default'], ['Work', 'Work']]);
  assert.deepEqual(accountChoices([], 'Old'), [['', 'Default'], ['Old', 'Old (not in Settings)']]);
  const options = { ...launchOptions(null), account: 'Work' };
  assert.equal(commandPreview(null, '', false, options, accounts), 'CLAUDE_CONFIG_DIR=/h/.claude-work claude --session-id <id>');
});

test('once an account has repositories, none chosen is that of the repository, and Default is said', () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work', repos: ['/h/work'] }];
  assert.deepEqual(accountChoices(accounts, 'Default'), [['', 'By repository'], ['Default', 'Default'], ['Work', 'Work']]);
  assert.equal(accountChoices(accounts, '', '/h/work/api')[0][1], 'By repository: Work');
  assert.equal(accountChoices(accounts, '', '/h/own')[0][1], 'By repository: Default');
  assert.deepEqual(accountChoices([{ name: 'Work', folder: '/w' }], 'Default'), [['Default', 'Default'], ['Work', 'Work']], 'one saved while there were some is still Default');
  const preview = (account, dir) => commandPreview(null, '', false, { ...launchOptions(null), account }, accounts, dir);
  assert.equal(preview('', '/h/work/api'), 'CLAUDE_CONFIG_DIR=/h/.claude-work claude --session-id <id>');
  assert.equal(preview('Default', '/h/work/api'), 'claude --session-id <id>');
  assert.equal(preview('', '/h/own'), 'claude --session-id <id>');
});

test('with accounts in Settings every session of foreman says its own, and with none nothing shows', () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }];
  assert.equal(accountLabel({ account: 'Work' }, accounts), 'Work');
  assert.equal(accountLabel({}, accounts), 'Default');
  assert.equal(accountLabel({ external: true }, accounts), null, 'one started outside does not say');
  assert.equal(accountLabel({}, []), null);
  assert.equal(accountLabel({ account: 'Work' }, []), 'Work', 'one whose account left Settings still says it');
});

test('the list narrows to the sessions of one account, offered only when they run with more than one', () => {
  const accounts = [{ name: 'Work', folder: '/h/.claude-work' }, { name: 'Unused', folder: '/h/.claude-x' }];
  const own = { id: 'a' }, work = { id: 'b', account: 'Work' }, old = { id: 'c', account: 'Old' }, outside = { id: 'd', external: true };
  assert.deepEqual(accountFilters([old, work, own, outside], accounts).map((a) => [a.id, a.label, a.count]), [[null, 'All accounts', 4], ['Default', 'Default', 1], ['Work', 'Work', 1], ['Old', 'Old', 1]]);
  assert.deepEqual(accountFilters([own, outside], accounts), []);
  assert.deepEqual(accountFilters([own], []), []);
  const ids = (account) => filterByAccount([own, work, outside], account, accounts).map((s) => s.id);
  assert.deepEqual([ids(null), ids('Default'), ids('Work')], [['a', 'b', 'd'], ['a'], ['b']]);
});

test('the usage shown is that of the account of the session on screen, and of Default without one', () => {
  const accounts = [{ name: 'Work', folder: '/w' }];
  const work = { id: 'a', account: 'Work', claudeDir: '/w' };
  assert.deepEqual(usageAccount(work, accounts), { session: 'a', key: '/w', label: 'Work' });
  for (const s of [undefined, { id: 'b' }, { id: 'c', external: true }]) assert.deepEqual(usageAccount(s, accounts), { session: null, key: 'default', label: 'Default' });
  // With no accounts in Settings nothing new shows, also for a session that keeps the folder foreman was started with. The
  // key is not that of Default, so the reading of that folder is not shown as Default's after the first account is added.
  for (const s of [undefined, { id: 'd', claudeDir: '/started' }]) assert.deepEqual(usageAccount(s, []), { session: null, key: '', label: null });
});

test('the session above or below goes round the list and passes over the ended ones, parked ones not', () => {
  const list = [sess('a'), sess('b', { parked: { reason: 'x' } }), sess('c', { state: 'ended' }), sess('d', { state: 'ended' })];
  const go = (step) => ['a', 'b', 'c', null].map((id) => neighbor(list, id, step).id);
  assert.deepEqual(go(1), ['b', 'a', 'a', 'a']);
  assert.deepEqual(go(-1), ['b', 'a', 'b', 'b']);
  assert.equal(neighbor([sess('c', { state: 'ended' })], 'c', 1), null);
});
