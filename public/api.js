import { keyHeader } from './key.js';

// A key the server no longer takes leaves nothing here to go on with: the page loads again and asks to be unlocked.
export async function request(url, { headers, ...options } = {}) {
  const res = await fetch(url, { ...options, headers: { ...headers, ...keyHeader() } });
  if (res.status === 401) location.reload();
  return res;
}

export async function api(method, url, body) {
  const res = await request(url, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status, session: data.session, worktree: data.worktree });
  return data;
}
