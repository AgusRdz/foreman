import { normalizeRemote } from '../repos.js';
import { cleanItemFields, listKinds, parseJson } from './item.js';

const FILTER = { review: 'reviewer_username', mine: 'author_username' };

export function createGitlabProvider({ run, host }) {
  const glab = async (endpoint) => parseJson(await run('glab', ['api', ...(host ? ['--hostname', host] : []), endpoint]), 'glab');
  let me = null;

  function toItem(kind, mr) {
    const repo = String(mr?.references?.full ?? '').split('!')[0];
    const fields = cleanItemFields({ key: String(mr?.iid), url: mr?.web_url, repo, title: mr?.title });
    if (!fields) return null;
    // The link names the host glab actually talked to, which matters when no host is configured.
    return {
      source: 'gitlab', kind, key: fields.key, title: fields.title, url: fields.url, repo: fields.repo, remote: normalizeRemote(`https://${new URL(fields.url).hostname}/${fields.repo}`),
      author: mr.author?.username ?? '', draft: (mr.draft ?? mr.work_in_progress) === true, updatedAt: mr.updated_at, headSha: mr.sha, ci: 'none',
    };
  }

  async function fetchKind(kind) {
    const list = await glab(`merge_requests?scope=all&state=opened&${FILTER[kind]}=${encodeURIComponent(me)}&per_page=50`);
    if (!Array.isArray(list)) throw new Error('glab returned an unexpected answer');
    return list.map((mr) => toItem(kind, mr)).filter(Boolean);
  }

  return {
    source: 'gitlab',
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
