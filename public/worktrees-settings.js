import { api } from './api.js';
import { el } from './dom.js';
import { panel } from './form.js';
import { repoName, worktreeLoss } from './model.js';

// The worktrees sessions left behind. Drawn in place and kept across redraws of the form, like the health checks.
export function createWorktreesSection({ deletesBranches = () => false } = {}) {
  let trees = null;
  let error = '';
  // The path being asked about, and the one being removed.
  let confirming = null;
  let removing = null;
  const body = el('div', {});
  const node = panel('Worktrees', 'Checkouts that sessions made in .claude/worktrees and that stay after they end. One can be removed when no session uses it and nothing in it would be lost.', body);
  const branchNote = () => el('p', { class: 'muted' }, deletesBranches() ? 'Its branch is deleted with it (Settings, Sessions, Cleanup).' : 'Its branch stays; Settings, Sessions, Cleanup can delete it too.');

  const button = (label, onclick, props = {}) => el('button', { type: 'button', class: 'btn ghost sm', onclick, ...props }, label);

  function actions(t) {
    if (removing === t.path) return el('span', { class: 'muted' }, 'Removing…');
    if (t.keep) return null;
    if (confirming === t.path) return [button('Remove', () => remove(t), { 'aria-label': `Remove ${t.name} now` }), button('Cancel', () => { confirming = null; draw(); })];
    return button('Remove', () => { confirming = t.path; draw(); }, { disabled: removing !== null, 'aria-label': `Remove ${t.name}` });
  }

  function draw() {
    const rows = (trees ?? []).map((t) => el('tr', {},
      el('td', { title: t.repo }, repoName({ cwd: t.repo })),
      el('td', { class: 'mono', title: t.branch ? `branch ${t.branch}` : 'no branch' }, t.name),
      el('td', { class: 'muted' }, confirming === t.path ? worktreeLoss(t) : t.keep ? `kept: ${t.keep}` : 'can be removed'),
      el('td', { class: 'end' }, actions(t))));
    body.replaceChildren(...[
      branchNote(),
      error && el('p', { class: 'status-error', role: 'alert' }, error),
      trees === null && !error && el('p', { class: 'muted' }, 'Looking…'),
      trees?.length === 0 && el('p', { class: 'muted' }, 'No worktrees.'),
      rows.length > 0 && el('div', { class: 'table-wrap' }, el('table', { class: 'grid' },
        el('thead', {}, el('tr', {}, ['Repository', 'Worktree', 'State'].map((h) => el('th', {}, h)), el('th', {}, el('span', { class: 'sr-only' }, 'Actions')))),
        el('tbody', {}, rows))),
      button('Look again', refresh, { class: 'btn sm', disabled: removing !== null }),
    ].filter(Boolean));
  }

  async function read() {
    try {
      trees = await api('GET', '/api/worktrees');
    } catch (err) {
      error = err.message;
    }
    draw();
  }

  async function refresh() {
    trees = null;
    error = '';
    confirming = null;
    draw();
    await read();
  }

  async function remove(t) {
    confirming = null;
    removing = t.path;
    error = '';
    draw();
    try {
      await api('POST', '/api/worktrees/remove', { path: t.path });
    } catch (err) {
      error = err.message;
    }
    removing = null;
    await read();
  }

  draw();
  return { node, refresh, redraw: draw };
}
