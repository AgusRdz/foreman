import { normalizeRemote } from '../repos.js';
import { cleanItemFields, listKinds, parseJson } from './item.js';

const SEARCH = { review: 'review-requested:@me', mine: 'author:@me' };
const CI = { SUCCESS: 'success', FAILURE: 'failed', ERROR: 'failed', PENDING: 'running', EXPECTED: 'running' };

const query = (kind) => `query { search(query: "is:pr is:open ${SEARCH[kind]} archived:false", type: ISSUE, first: 50) { nodes { ... on PullRequest {
  number title url isDraft updatedAt headRefOid repository { nameWithOwner } author { login }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } } }`;

function toItem(kind, node) {
  const fields = cleanItemFields({ key: String(node?.number), url: node?.url, repo: node?.repository?.nameWithOwner, title: node?.title });
  if (!fields) return null;
  return {
    source: 'github', kind, key: fields.key, title: fields.title, url: fields.url, repo: fields.repo, remote: normalizeRemote(`https://github.com/${fields.repo}`),
    author: node.author?.login ?? '', draft: node.isDraft === true, updatedAt: node.updatedAt, headSha: node.headRefOid,
    ci: CI[node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? 'none',
  };
}

export function createGithubProvider({ run }) {
  async function fetchKind(kind) {
    const payload = parseJson(await run('gh', ['api', 'graphql', '-f', `query=${query(kind)}`]), 'gh');
    if (!payload.data && payload.errors?.length) throw new Error(String(payload.errors[0].message));
    return (payload.data?.search?.nodes ?? []).map((node) => toItem(kind, node)).filter(Boolean);
  }
  return { source: 'github', list: () => listKinds(fetchKind) };
}
