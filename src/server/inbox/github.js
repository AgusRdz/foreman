import { normalizeRemote } from '../repos.js';
import { cleanItemFields, isReady, issueItem, listKinds, parseJson, requestKind } from './item.js';

// Assigned leaves out what the other two already list, so no pull request shows twice.
const SEARCH = {
  review: 'is:pr review-requested:@me', mine: 'is:pr author:@me', assigned: 'is:pr assignee:@me -author:@me -review-requested:@me', issue: 'is:issue assignee:@me',
};
const CI = { SUCCESS: 'success', FAILURE: 'failed', ERROR: 'failed', PENDING: 'running', EXPECTED: 'running' };

const PULL_REQUEST = `... on PullRequest {
  number title url isDraft updatedAt headRefOid mergeable repository { nameWithOwner databaseId } author { login }
  viewerLatestReview { state } latestOpinionatedReviews(first: 20) { nodes { state author { login } } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }`;
const ISSUE = '... on Issue { number title url updatedAt repository { nameWithOwner databaseId } author { login } }';

// Only mine are asked for it: GitHub works it out for each one.
const fieldsOf = (kind) => (kind === 'issue' ? ISSUE : kind === 'mine' ? PULL_REQUEST.replace(' mergeable ', ' mergeable mergeStateStatus ') : PULL_REQUEST);

const query = (kind) => `query { viewer { login } search(query: "${SEARCH[kind]} is:open archived:false", type: ISSUE, first: 50) { nodes { ${fieldsOf(kind)} } } }`;

const MY_REVIEW = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', COMMENTED: 'commented', PENDING: 'started', DISMISSED: 'removed' };

// For the notices about my own: null is what GitHub does not say, or has not worked out yet.
const ownState = (node, { ci, headSha, conflicts, changesRequested, approvals }) => ({
  failedRun: ci === 'failed' ? headSha : ci === 'none' ? null : false,
  changes: changesRequested,
  conflicts: node.mergeable === 'UNKNOWN' ? null : conflicts,
  ready: isReady(['CLEAN', 'HAS_HOOKS'].includes(node.mergeStateStatus), ci, approvals),
});

function toItem(kind, node, me) {
  const fields = cleanItemFields({ key: String(node?.number), url: node?.url, repo: node?.repository?.nameWithOwner, title: node?.title });
  if (!fields) return null;
  if (kind === 'issue') return issueItem('github', fields, { author: node.author?.login, updatedAt: node.updatedAt, projectId: node.repository.databaseId });
  const reviews = (node.latestOpinionatedReviews?.nodes ?? []).filter(Boolean);
  const item = {
    source: 'github', ...requestKind(kind), key: fields.key, title: fields.title, url: fields.url, repo: fields.repo, remote: normalizeRemote(`https://github.com/${fields.repo}`),
    author: node.author?.login ?? '', draft: node.isDraft === true, updatedAt: node.updatedAt, headSha: node.headRefOid,
    ci: CI[node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? 'none',
    projectId: String(node.repository.databaseId ?? ''), conflicts: node.mergeable === 'CONFLICTING',
    approvals: { given: reviews.filter((r) => r.state === 'APPROVED').length, required: null },
    changesRequested: reviews.some((r) => r.state === 'CHANGES_REQUESTED' && r.author?.login !== me),
    myReview: kind !== 'mine' ? MY_REVIEW[node.viewerLatestReview?.state] ?? 'none' : null,
  };
  return kind === 'mine' ? { ...item, own: ownState(node, item) } : item;
}

export function createGithubProvider({ run }) {
  async function fetchKind(kind) {
    const payload = parseJson(await run('gh', ['api', 'graphql', '-f', `query=${query(kind)}`]), 'gh');
    if (!payload.data && payload.errors?.length) throw new Error(String(payload.errors[0].message));
    return (payload.data?.search?.nodes ?? []).map((node) => toItem(kind, node, payload.data?.viewer?.login)).filter(Boolean);
  }
  return {
    source: 'github',
    list: () => listKinds(fetchKind),
    async projectId(path) {
      const { id } = parseJson(await run('gh', ['api', `repos/${path}`]), 'gh');
      if (!id) throw new Error('gh returned no repository id');
      return id;
    },
  };
}
