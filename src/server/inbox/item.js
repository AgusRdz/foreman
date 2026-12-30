import { normalizeRemote } from '../repos.js';

const KEY = /^\d{1,9}$/;
const REPO = /^\w[\w.-]*(?:\/\w[\w.-]*)+$/;
const URL_MAX = 500;
const TITLE_MAX = 200;

// Title text is untrusted: control characters would let it break out of a one-line prompt.
const cleanTitle = (title) => String(title ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);

function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > URL_MAX) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

// The fields a prompt may be built from, or null when any of them is not what a provider would have produced.
export function cleanItemFields({ key, url, repo, title }) {
  const href = httpsUrl(url);
  if (typeof key !== 'string' || !KEY.test(key) || !href || typeof repo !== 'string' || !REPO.test(repo)) return null;
  return { key, url: href, repo, title: cleanTitle(title) };
}

const QUERIES = ['review', 'assigned', 'mine', 'issue'];

// A request assigned to me is one to review, marked so the page can say why it is there.
export const requestKind = (query) => (query === 'assigned' ? { kind: 'review', assigned: true } : { kind: query });

// An issue assigned to me: none of a pull request's facts, so the page and auto-review treat it like any item.
export const issueItem = (source, { key, url, repo, title }, { author, updatedAt, projectId }) => ({
  source, kind: 'issue', key, title, url, repo, remote: normalizeRemote(`https://${new URL(url).hostname}/${repo}`), author: author ?? '', draft: false,
  updatedAt, headSha: null, ci: 'none', projectId: String(projectId ?? ''), conflicts: false, approvals: null, changesRequested: false, myReview: null,
});

// Where nothing has to pass, a pull request can be merged from the start, which is no news: a CI or a review said yes first.
export const isReady = (mergeable, ci, approvals) => mergeable && (ci === 'success' || approvals?.given > 0);

// A provider fetches each kind on its own, so one failing query still leaves the other kinds on the page.
export async function listKinds(fetchKind) {
  const results = await Promise.allSettled(QUERIES.map(fetchKind));
  const errors = [...new Set(results.filter((r) => r.status === 'rejected').map((r) => r.reason.message))];
  return {
    items: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    ...(errors.length && { error: errors.join('; ') }),
  };
}

export async function eachLimit(list, limit, fn) {
  const queue = [...list];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

export function parseJson(text, source) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${source} returned something that is not JSON`);
  }
}
