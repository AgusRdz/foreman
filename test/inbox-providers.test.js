import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRunner } from '../src/server/inbox/exec.js';
import { createGithubProvider } from '../src/server/inbox/github.js';
import { createGitlabProvider } from '../src/server/inbox/gitlab.js';

const node = process.execPath;

test('the runner returns stdout from a resolved executable, without a shell', async () => {
  const run = createRunner({ resolve: () => node, timeoutMs: 5000 });
  assert.equal(await run('tool', ['-e', 'process.stdout.write(process.argv[1])', '$(echo shell) & more']), '$(echo shell) & more');
});

test('a run takes the environment it is given, and that of foreman without one', async () => {
  const run = createRunner({ resolve: () => node, timeoutMs: 5000 });
  const folder = (options) => run('tool', ['-e', 'process.stdout.write(String(process.env.CLAUDE_CONFIG_DIR))'], options);
  assert.equal(await folder({ env: { ...process.env, CLAUDE_CONFIG_DIR: '/h/.claude-work' } }), '/h/.claude-work');
  assert.equal(await folder(), String(process.env.CLAUDE_CONFIG_DIR));
});

test('a missing executable, a failing one and a slow one each become a readable error', async () => {
  await assert.rejects(createRunner({ resolve: () => null })('gh', []), { message: 'gh was not found on PATH' });
  const failing = createRunner({ resolve: () => node, timeoutMs: 5000 });
  await assert.rejects(failing('gh', ['-e', 'console.error("not logged in\\nsecond line"); process.exit(4)']), { message: 'gh failed: not logged in' });
  await assert.rejects(failing('gh', ['-e', 'process.exit(4)']), { message: 'gh failed with exit code 4' });
  const slow = createRunner({ resolve: () => node, timeoutMs: 100 });
  await assert.rejects(slow('gh', ['-e', 'setTimeout(() => {}, 10000)']), { message: 'gh timed out after 0.1s' });
});

const pr = (n, over = {}) => ({
  number: n, title: `Change ${n}`, url: `https://github.com/octo/widgets/pull/${n}`, isDraft: false, updatedAt: '2026-12-20T10:00:00Z',
  headRefOid: `sha${n}`, repository: { nameWithOwner: 'Octo/Widgets' }, author: { login: 'alice' },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }, ...over,
});
const gh = (nodesByKind) => async (name, args) => {
  assert.equal(name, 'gh');
  assert.deepEqual(args.slice(0, 3), ['api', 'graphql', '-f']);
  const query = args[3];
  assert.match(query, /^query=/);
  const kind = query.includes('is:pr assignee:@me') ? 'assigned' : query.includes('review-requested:@me') ? 'review' : query.includes('author:@me') ? 'mine' : query.includes('assignee:@me') ? 'issue' : assert.fail(query);
  const result = nodesByKind[kind] ?? [];
  if (result instanceof Error) throw result;
  return JSON.stringify({ data: { search: { nodes: result } } });
};

test('github items map to the common shape, with the remote normalized and CI states folded', async () => {
  const states = { SUCCESS: 'success', FAILURE: 'failed', ERROR: 'failed', PENDING: 'running', EXPECTED: 'running' };
  const nodes = Object.keys(states).map((state, i) => pr(i + 1, { commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } }));
  nodes.push(pr(9, { commits: { nodes: [{ commit: { statusCheckRollup: null } }] }, isDraft: true, author: null }));
  const { items, error } = await createGithubProvider({ run: gh({ review: nodes, mine: [] }) }).list();
  assert.equal(error, undefined);
  assert.deepEqual(items.map((i) => i.ci), [...Object.values(states), 'none']);
  assert.deepEqual(items[0], {
    source: 'github', kind: 'review', key: '1', title: 'Change 1', url: 'https://github.com/octo/widgets/pull/1', repo: 'Octo/Widgets',
    remote: 'github.com/octo/widgets', author: 'alice', draft: false, updatedAt: '2026-12-20T10:00:00Z', headSha: 'sha1', ci: 'success',
    projectId: '', conflicts: false, approvals: { given: 0, required: null }, changesRequested: false, myReview: 'none',
  });
  assert.equal(items.at(-1).draft, true);
  assert.equal(items.at(-1).author, '');
});

test('review and mine are fetched separately and each item carries its kind', async () => {
  const { items } = await createGithubProvider({ run: gh({ review: [pr(1)], mine: [pr(2)] }) }).list();
  assert.deepEqual(items.map((i) => [i.kind, i.key]), [['review', '1'], ['mine', '2']]);
});

test('search results that are not pull requests, or that fail validation, are dropped', async () => {
  const { items } = await createGithubProvider({ run: gh({ review: [{}, null, pr(1, { url: 'http://insecure.example/x' }), pr(2, { repository: { nameWithOwner: '../x' } }), pr(3)], mine: [] }) }).list();
  assert.deepEqual(items.map((i) => i.key), ['3']);
});

test('one failing query reports an error and keeps the other kind', async () => {
  const { items, error } = await createGithubProvider({ run: gh({ review: new Error('gh failed: not logged in'), mine: [pr(2)] }) }).list();
  assert.deepEqual(items.map((i) => i.key), ['2']);
  assert.equal(error, 'gh failed: not logged in');
});

test('a GraphQL error payload is reported as the error', async () => {
  const run = async () => JSON.stringify({ errors: [{ message: 'Bad credentials' }] });
  assert.deepEqual(await createGithubProvider({ run }).list(), { items: [], error: 'Bad credentials' });
  assert.deepEqual(await createGithubProvider({ run: async () => 'not json' }).list(), { items: [], error: 'gh returned something that is not JSON' });
});

const mr = (iid, over = {}) => ({
  iid, title: `Merge ${iid}`, web_url: `https://git.example.org/acme/team/api/-/merge_requests/${iid}`, draft: false, updated_at: '2026-12-20T11:00:00.000Z',
  sha: `sha${iid}`, references: { full: `acme/team/api!${iid}` }, author: { username: 'bob' }, ...over,
});
function glab(byPath) {
  const calls = [];
  const run = async (name, args) => {
    calls.push(args);
    assert.equal(name, 'glab');
    const endpoint = args.at(-1);
    for (const [prefix, result] of Object.entries(byPath)) {
      if (endpoint.startsWith(prefix)) {
        if (result instanceof Error) throw result;
        return JSON.stringify(result);
      }
    }
    // Most tests are about requests to review or my own, and have no issues and nothing else assigned.
    return endpoint.startsWith('issues?') || endpoint.includes('&assignee_username=') ? '[]' : assert.fail(endpoint);
  };
  return { run, calls };
}

test('gitlab items map to the common shape; ci is none while its pipeline is not known', async () => {
  const { run } = glab({ user: { username: 'carol' }, 'merge_requests?scope=all&state=opened&reviewer_username=carol': [mr(7)], 'merge_requests?scope=all&state=opened&author_username=carol': [mr(8, { draft: true })] });
  const { items, error } = await createGitlabProvider({ run, host: 'git.example.org' }).list();
  assert.equal(error, undefined);
  assert.deepEqual(items[0], {
    source: 'gitlab', kind: 'review', key: '7', title: 'Merge 7', url: 'https://git.example.org/acme/team/api/-/merge_requests/7', repo: 'acme/team/api',
    remote: 'git.example.org/acme/team/api', author: 'bob', draft: false, updatedAt: '2026-12-20T11:00:00.000Z', headSha: 'sha7', ci: 'none',
    projectId: '', conflicts: false, approvals: null, changesRequested: false, myReview: 'none',
  });
  assert.deepEqual(items.map((i) => [i.kind, i.key, i.draft]), [['review', '7', false], ['mine', '8', true]]);
});

test('github reviews say who approved, whether someone else asked for changes, and what I did', async () => {
  const review = (state, login) => ({ state, author: { login } });
  const nodes = [
    pr(1, { mergeable: 'CONFLICTING', repository: { nameWithOwner: 'o/w', databaseId: 77 }, viewerLatestReview: { state: 'APPROVED' }, latestOpinionatedReviews: { nodes: [review('APPROVED', 'me'), review('CHANGES_REQUESTED', 'bob')] } }),
    pr(2, { viewerLatestReview: { state: 'CHANGES_REQUESTED' }, latestOpinionatedReviews: { nodes: [review('CHANGES_REQUESTED', 'me')] } }),
  ];
  const run = async (_name, args) => JSON.stringify({ data: { viewer: { login: 'me' }, search: { nodes: args[3].includes('assignee:@me') ? [] : nodes } } });
  const { items } = await createGithubProvider({ run }).list();
  const facts = (i) => [i.projectId, i.conflicts, i.approvals.given, i.changesRequested, i.myReview];
  assert.deepEqual(items.map(facts), [['77', true, 1, true, 'approved'], ['', false, 0, false, 'changes'], ['77', true, 1, true, null], ['', false, 0, false, null]]);
});

test('gitlab reads the pipeline, approvals and reviewers of each request, and a failing one only leaves its part out', async () => {
  const at = (n) => `projects/9/merge_requests/${n}`;
  const { run } = glab({
    user: { username: 'carol' },
    [`${at(7)}/approvals`]: { approvals_required: 2, approved_by: [{ user: { username: 'carol' } }] },
    [`${at(7)}/reviewers`]: [{ user: { username: 'carol' }, state: 'approved' }, { user: { username: 'dan' }, state: 'requested_changes' }],
    [at(7)]: { head_pipeline: { status: 'pending' } },
    [`${at(8)}/`]: new Error('glab failed: 403'),
    [at(8)]: { head_pipeline: null },
    'merge_requests?scope=all&state=opened&reviewer_username': [mr(7, { project_id: 9, has_conflicts: true })],
    'merge_requests?scope=all&state=opened&author_username': [mr(8, { project_id: 9 })],
  });
  const { items, error } = await createGitlabProvider({ run }).list();
  assert.equal(error, undefined);
  const facts = (i) => [i.ci, i.conflicts, i.approvals, i.changesRequested, i.myReview];
  assert.deepEqual(items.map(facts), [['running', true, { given: 1, required: 2 }, true, 'approved'], ['none', false, null, false, null]]);
});

test('the host goes to glab as --hostname, the user name is looked up once, and the remote comes from the host in the link', async () => {
  const { run, calls } = glab({ user: { username: 'carol' }, merge_requests: [] });
  const provider = createGitlabProvider({ run, host: 'git.example.org' });
  await provider.list();
  await provider.list();
  assert.equal(calls.filter((a) => a.at(-1) === 'user').length, 1);
  assert.ok(calls.every((a) => a.join(' ').startsWith('api --hostname git.example.org ')));
  const plain = glab({ user: { username: 'carol' }, merge_requests: [mr(1, { web_url: 'https://gitlab.com/acme/team/api/-/merge_requests/1' })] });
  const { items } = await createGitlabProvider({ run: plain.run }).list();
  assert.equal(items[0].remote, 'gitlab.com/acme/team/api');
  assert.ok(plain.calls.every((a) => !a.includes('--hostname')));
});

test('a failing user lookup is the error, is not cached, and a user name is URL-encoded in the query', async () => {
  const state = { fail: true };
  const calls = [];
  const run = async (_name, args) => {
    calls.push(args.at(-1));
    if (args.at(-1) === 'user') return state.fail ? Promise.reject(new Error('glab failed: 401')) : JSON.stringify({ username: 'a&b' });
    return '[]';
  };
  const provider = createGitlabProvider({ run });
  assert.deepEqual(await provider.list(), { items: [], error: 'glab failed: 401' });
  state.fail = false;
  assert.equal((await provider.list()).error, undefined);
  assert.ok(calls.some((c) => c.includes('reviewer_username=a%26b')));
});

test('one failing gitlab query reports an error and keeps the other kind', async () => {
  const { run } = glab({ user: { username: 'carol' }, 'merge_requests?scope=all&state=opened&reviewer_username': new Error('glab failed: 500'), 'merge_requests?scope=all&state=opened&author_username': [mr(8)] });
  const { items, error } = await createGitlabProvider({ run }).list();
  assert.deepEqual(items.map((i) => i.key), ['8']);
  assert.equal(error, 'glab failed: 500');
});

const issue = (n, over = {}) => ({
  number: n, title: `Bug ${n}`, url: `https://github.com/octo/widgets/issues/${n}`, updatedAt: '2026-12-21T10:00:00Z', repository: { nameWithOwner: 'Octo/Widgets', databaseId: 77 }, author: { login: 'dan' }, ...over,
});

test('issues assigned to me come from their own query, with none of a pull request\'s facts', async () => {
  const queries = [];
  const run = async (name, args) => { queries.push(args[3]); return gh({ review: [pr(1)], issue: [issue(5), issue(6, { url: 'http://insecure.example/x' })] })(name, args); };
  const { items, error } = await createGithubProvider({ run }).list();
  assert.equal(error, undefined);
  assert.ok(queries.some((q) => q.includes('is:issue assignee:@me is:open archived:false') && q.includes('... on Issue {')));
  assert.ok(queries.filter((q) => !q.includes('is:issue')).every((q) => q.includes('is:pr ')));
  assert.deepEqual(items.find((i) => i.kind === 'issue'), {
    source: 'github', kind: 'issue', key: '5', title: 'Bug 5', url: 'https://github.com/octo/widgets/issues/5', repo: 'Octo/Widgets',
    remote: 'github.com/octo/widgets', author: 'dan', draft: false, updatedAt: '2026-12-21T10:00:00Z', headSha: null, ci: 'none',
    projectId: '77', conflicts: false, approvals: null, changesRequested: false, myReview: null,
  });
  assert.equal(items.filter((i) => i.kind === 'issue').length, 1);
});

test('pull requests assigned to me are to review and marked as assigned, without those I opened or am asked to review', async () => {
  const queries = [];
  const run = async (name, args) => { queries.push(args[3]); return gh({ mine: [pr(1)], assigned: [pr(2)], issue: [issue(5)] })(name, args); };
  const { items, error } = await createGithubProvider({ run }).list();
  assert.equal(error, undefined);
  assert.ok(queries.some((q) => q.includes('is:pr assignee:@me -author:@me -review-requested:@me is:open') && q.includes('... on PullRequest {')));
  assert.deepEqual(items.map((i) => [i.kind, i.key, i.assigned, i.myReview]), [['review', '2', true, 'none'], ['mine', '1', undefined, null], ['issue', '5', undefined, null]]);
});

test('gitlab merge requests assigned to me are to review and marked as assigned, with their details', async () => {
  const { run } = glab({
    user: { username: 'carol' },
    'merge_requests?scope=all&state=opened&assignee_username=carol&not%5Bauthor_username%5D=carol&not%5Breviewer_username%5D=carol&per_page=50': [mr(4, { project_id: 9 })],
    merge_requests: [],
    'projects/9/merge_requests/4/': [],
    'projects/9/merge_requests/4': { head_pipeline: { status: 'success' } },
  });
  const { items, error } = await createGitlabProvider({ run }).list();
  assert.equal(error, undefined);
  assert.deepEqual(items.map((i) => [i.kind, i.key, i.assigned, i.ci, i.myReview]), [['review', '4', true, 'success', 'none']]);
});

test('gitlab issues assigned to me keep their #key and project, and need no details', async () => {
  const { run, calls } = glab({
    user: { username: 'carol' }, merge_requests: [],
    'issues?scope=all&state=opened&assignee_username=carol&per_page=50': [{ iid: 3, title: 'Crash', web_url: 'https://git.example.org/acme/api/-/issues/3', references: { full: 'acme/api#3' }, author: { username: 'bob' }, updated_at: '2026-12-21T09:00:00Z', project_id: 9 }],
  });
  const { items, error } = await createGitlabProvider({ run }).list();
  assert.equal(error, undefined);
  assert.deepEqual(items.map((i) => [i.kind, i.key, i.repo, i.remote, i.projectId, i.author]), [['issue', '3', 'acme/api', 'git.example.org/acme/api', '9', 'bob']]);
  assert.ok(!calls.some((a) => a.at(-1).startsWith('projects/')));
});

test('gitlab answers of the wrong shape are errors, not crashes', async () => {
  assert.deepEqual(await createGitlabProvider({ run: async () => '{}' }).list(), { items: [], error: 'glab did not return a user name' });
  const run = async (_n, args) => (args.at(-1) === 'user' ? '{"username":"carol"}' : '{"message":"nope"}');
  assert.deepEqual(await createGitlabProvider({ run }).list(), { items: [], error: 'glab returned an unexpected answer' });
});

test('a batch file such as npm\'s claude.cmd can be run when the runner is told to go through the shell', { skip: process.platform !== 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-bat-'));
  const shim = path.join(dir, 'tool.cmd');
  fs.writeFileSync(shim, '@echo off\r\necho got %1 %2\r\n');
  assert.equal((await createRunner({ resolve: () => shim, batchViaShell: true })('tool', ['-p', '/usage'])).trim(), 'got -p /usage');
  await assert.rejects(createRunner({ resolve: () => shim })('tool', []), /tool failed|EINVAL/);
});

test('github says what holds for a pull request of mine, and what it has not worked out yet', async () => {
  const ci = (state) => ({ commits: { nodes: [{ commit: { statusCheckRollup: state && { state } } }] } });
  const approved = { latestOpinionatedReviews: { nodes: [{ state: 'APPROVED', author: { login: 'bob' } }] } };
  const { items } = await createGithubProvider({ run: gh({ mine: [
    pr(1, { ...ci('FAILURE'), mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', latestOpinionatedReviews: { nodes: [{ state: 'CHANGES_REQUESTED', author: { login: 'bob' } }] } }),
    pr(2, { ...ci(null), mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }),
    pr(3, { mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }),
    pr(4, { ...ci(null), ...approved, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }),
    pr(5, { ...ci(null), mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }),
    pr(6, { ...approved, mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED' }),
  ], review: [pr(9)] }) }).list();
  assert.deepEqual(items.map((i) => i.own), [
    undefined,
    { failedRun: 'sha1', changes: true, conflicts: true, ready: false },
    { failedRun: null, changes: false, conflicts: null, ready: false },
    { failedRun: false, changes: false, conflicts: false, ready: true },
    { failedRun: null, changes: false, conflicts: false, ready: true },
    { failedRun: null, changes: false, conflicts: false, ready: false },
    { failedRun: false, changes: false, conflicts: false, ready: false },
  ]);
});

test('gitlab says what holds for a merge request of mine, and what it did not answer', async () => {
  const at = (n) => `projects/9/merge_requests/${n}`;
  const { run } = glab({
    user: { username: 'carol' },
    [`${at(1)}/approvals`]: { approvals_required: 1, approved_by: [] },
    [`${at(1)}/reviewers`]: [{ user: { username: 'dan' }, state: 'requested_changes' }],
    [at(1)]: { head_pipeline: { id: 55, status: 'failed' }, has_conflicts: true, detailed_merge_status: 'conflict' },
    [`${at(2)}/approvals`]: { approvals_required: 1, approved_by: [{ user: { username: 'dan' } }] },
    [`${at(2)}/reviewers`]: [],
    [at(2)]: { head_pipeline: { id: 56, status: 'success' }, has_conflicts: false, detailed_merge_status: 'mergeable' },
    [`${at(3)}/approvals`]: { approvals_required: 1, approved_by: [] },
    [`${at(3)}/reviewers`]: [],
    [at(3)]: { head_pipeline: { id: 57, status: 'running' }, has_conflicts: false, detailed_merge_status: 'checking' },
    [`${at(4)}/`]: new Error('glab failed: 403'),
    [at(4)]: new Error('glab failed: 403'),
    'merge_requests?scope=all&state=opened&author_username': [1, 2, 3, 4].map((n) => mr(n, { project_id: 9 })),
  });
  const { items } = await createGitlabProvider({ run }).list();
  assert.deepEqual(items.map((i) => i.own), [
    { failedRun: '55', changes: true, conflicts: true, ready: false },
    { failedRun: false, changes: false, conflicts: false, ready: true },
    { failedRun: false, changes: false, conflicts: null, ready: false },
    { failedRun: null, changes: null, conflicts: null, ready: false },
  ]);
});
