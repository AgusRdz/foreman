import { normalizeRemote } from '../repos.js';
import { cleanItemFields, eachLimit, isReady, issueItem, listKinds, parseJson, requestKind } from './item.js';

const DETAILS_AT_ONCE = 4;
const CI = {
  success: 'success', failed: 'failed', running: 'running', pending: 'running', created: 'running', preparing: 'running', waiting_for_resource: 'running', scheduled: 'running',
};
const NOT_CHECKED = ['unchecked', 'checking', 'preparing', 'approvals_syncing'];
const MY_REVIEW = { approved: 'approved', requested_changes: 'changes', reviewed: 'commented', review_started: 'started', unapproved: 'removed' };
// Assigned leaves out what the other two already list, so no merge request shows twice.
const FILTER = {
  review: (me) => `reviewer_username=${me}`,
  mine: (me) => `author_username=${me}`,
  assigned: (me) => `assignee_username=${me}&not%5Bauthor_username%5D=${me}&not%5Breviewer_username%5D=${me}`,
};

export function createGitlabProvider({ run, host }) {
  const glab = async (endpoint) => parseJson(await run('glab', ['api', ...(host ? ['--hostname', host] : []), endpoint]), 'glab');
  let me = null;

  function toItem(kind, mr) {
    const repo = String(mr?.references?.full ?? '').split('!')[0];
    const fields = cleanItemFields({ key: String(mr?.iid), url: mr?.web_url, repo, title: mr?.title });
    if (!fields) return null;
    // The link names the host glab actually talked to, which matters when no host is configured.
    return {
      source: 'gitlab', ...requestKind(kind), key: fields.key, title: fields.title, url: fields.url, repo: fields.repo, remote: normalizeRemote(`https://${new URL(fields.url).hostname}/${fields.repo}`),
      author: mr.author?.username ?? '', draft: (mr.draft ?? mr.work_in_progress) === true, updatedAt: mr.updated_at, headSha: mr.sha, ci: 'none',
      projectId: String(mr.project_id ?? ''), conflicts: mr.has_conflicts === true, approvals: null, changesRequested: false, myReview: kind !== 'mine' ? 'none' : null,
      ...(kind === 'mine' && { own: { failedRun: null, changes: null, conflicts: null, ready: false } }),
    };
  }

  // The list carries neither the pipeline nor the reviews. An answer that fails only leaves its tag out.
  async function addDetails(item) {
    const at = `projects/${item.projectId}/merge_requests/${item.key}`;
    const [mr, approvals, reviewers] = await Promise.all([at, `${at}/approvals`, `${at}/reviewers`].map((endpoint) => glab(endpoint).catch(() => null)));
    if (mr) item.ci = CI[mr.head_pipeline?.status] ?? 'none';
    if (Array.isArray(approvals?.approved_by)) item.approvals = { given: approvals.approved_by.length, required: approvals.approvals_required || null };
    if (mr && item.own) {
      item.own.failedRun = item.ci === 'failed' ? String(mr.head_pipeline.id) : item.ci === 'none' ? null : false;
      item.own.conflicts = NOT_CHECKED.includes(mr.detailed_merge_status) ? null : mr.has_conflicts === true;
      item.own.ready = isReady(mr.detailed_merge_status === 'mergeable', item.ci, item.approvals);
    }
    if (!Array.isArray(reviewers)) return;
    item.changesRequested = reviewers.some((r) => r.state === 'requested_changes' && r.user?.username !== me);
    if (item.own) item.own.changes = item.changesRequested;
    if (item.kind === 'review') item.myReview = MY_REVIEW[reviewers.find((r) => r.user?.username === me)?.state] ?? 'none';
  }

  async function fetchIssues() {
    const list = await glab(`issues?scope=all&state=opened&assignee_username=${encodeURIComponent(me)}&per_page=50`);
    if (!Array.isArray(list)) throw new Error('glab returned an unexpected answer');
    return list.map((issue) => {
      const fields = cleanItemFields({ key: String(issue?.iid), url: issue?.web_url, repo: String(issue?.references?.full ?? '').split('#')[0], title: issue?.title });
      return fields && issueItem('gitlab', fields, { author: issue.author?.username, updatedAt: issue.updated_at, projectId: issue.project_id });
    }).filter(Boolean);
  }

  async function fetchKind(kind) {
    if (kind === 'issue') return fetchIssues();
    const list = await glab(`merge_requests?scope=all&state=opened&${FILTER[kind](encodeURIComponent(me))}&per_page=50`);
    if (!Array.isArray(list)) throw new Error('glab returned an unexpected answer');
    const items = list.map((mr) => toItem(kind, mr)).filter(Boolean);
    await eachLimit(items.filter((i) => i.projectId), DETAILS_AT_ONCE, addDetails);
    return items;
  }

  return {
    source: 'gitlab',
    async projectId(path) {
      const { id } = await glab(`projects/${encodeURIComponent(path)}`);
      if (!id) throw new Error('glab returned no project id');
      return id;
    },
    async list() {
      try {
        if (!me) {
          const { username } = await glab('user');
          if (typeof username !== 'string' || !username) throw new Error('glab did not return a user name');
          me = username;
        }
      } catch (err) {
        return { items: [], error: err.message };
      }
      return listKinds(fetchKind);
    },
  };
}
