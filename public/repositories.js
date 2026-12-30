import { api } from './api.js';
import { deferWhilePressed, el } from './dom.js';
import { icon } from './icons.js';
import { ageLabel, withKeys } from './keys.js';
import { branchTags, cardTitle, itemKey, lastActivityAt, repositoryBlocks, reviewTags, shownState, stateLabel, workspaceOf } from './model.js';

// Everything of one repository together: its sessions and its pull requests, which the page knows, and its branches and
// worktrees, which the server reads from git when the view opens, when a session finishes a turn, or when asked.
export function createRepositories(root, { onOpen, onNew }) {
  let state = null;
  let repos = null;
  let problem = null;
  let asked = 0;
  // Folders the page heard of after the server listed the repositories, each asked for once.
  const wanted = new Set();

  const hint = el('span', { class: 'muted' });
  const refresh = el('button', { type: 'button', class: 'btn icon', title: 'Refresh now', 'aria-label': 'Refresh now', onclick: () => load() }, icon('refresh'));
  const list = el('div', { class: 'repo-blocks' });
  root.append(el('div', { class: 'bar' }, hint, el('span', { class: 'spacer' }), refresh), list);

  async function load() {
    asked += 1;
    const mine = asked;
    refresh.disabled = true;
    try {
      const next = await api('GET', '/api/repositories');
      if (mine !== asked) return;
      repos = next;
      problem = null;
    } catch (err) {
      if (mine !== asked) return;
      problem = err.message;
    }
    refresh.disabled = false;
    redraw();
  }

  function askForNew() {
    const known = new Set(repos.flatMap((r) => r.folders));
    const fresh = [...state.sessions.map(workspaceOf), ...state.inbox.items.map((i) => i.clone)].filter((f) => f && !known.has(f) && !wanted.has(f));
    if (!fresh.length) return;
    for (const folder of fresh) wanted.add(folder);
    load();
  }

  const part = (label, count, rows, empty) => el('section', { class: 'repo-part', 'aria-label': label },
    el('h3', {}, label, count > 0 && el('span', { class: 'count' }, String(count))), rows.length ? rows : el('p', { class: 'muted' }, empty));

  const keyOf = (s) => state.order.indexOf(s.id) < 9 && withKeys(`Alt+${state.order.indexOf(s.id) + 1}`);
  const sessionRow = (s) => el('button', { type: 'button', class: 'repo-line-row', 'data-at': `session:${s.id}`, title: s.cwd, onclick: () => onOpen(s.id) },
    el('span', { class: `dot ${shownState(s)}`, 'aria-hidden': 'true' }), el('span', { class: 'name' }, cardTitle(s, state.actions)),
    el('span', { class: 'tag' }, s.parked ? 'parked' : stateLabel(s)), el('span', { class: 'tag' }, ageLabel(lastActivityAt(s))), keyOf(s) && el('span', { class: 'pos' }, keyOf(s)));

  const itemRow = (item) => el('a', { class: 'repo-line-row', 'data-at': `item:${item.url}`, href: item.url, target: '_blank', rel: 'noopener noreferrer', title: item.title },
    el('span', { class: 'key' }, itemKey(item)), el('span', { class: 'name' }, item.title),
    item.kind === 'issue' && el('span', { class: 'tag' }, 'issue'), item.draft && el('span', { class: 'tag' }, 'draft'),
    item.ci !== 'none' && el('span', { class: `tag ci-${item.ci}` }, `CI ${item.ci}`),
    reviewTags(item).map(([label, tone]) => el('span', { class: `tag ${tone}` }, label)));

  const branchRow = (b, repo) => el('div', { class: 'repo-line-row' },
    el('span', { class: 'name mono', title: b.name }, b.name), branchTags(b, repo).map(([label, tone]) => el('span', { class: `tag ${tone}` }, label)), el('span', { class: 'tag' }, ageLabel(b.at)));

  const treeRow = (t) => el('div', { class: 'repo-line-row', title: t.path }, el('span', { class: 'name mono' }, t.name), el('span', { class: 'tag' }, t.branch ?? 'no branch'));

  function block({ repo, sessions, items }) {
    const { enabled, pending = [], errors = {} } = state.inbox;
    const more = (repo.branchCount ?? 0) - (repo.branches?.length ?? 0);
    return el('article', { class: 'repo-block', 'aria-label': repo.name },
      el('header', {}, el('h2', {}, repo.name), el('span', { class: 'path muted', title: repo.path }, repo.path), repo.branch && el('span', { class: 'tag mono' }, repo.branch),
        !repo.gone && el('button', { type: 'button', class: 'btn sm', 'data-at': `new:${repo.path}`, onclick: () => onNew(repo) }, 'New session')),
      el('div', { class: 'repo-parts' },
        part('Sessions', sessions.length, sessions.map(sessionRow), 'No session here.'),
        enabled.length > 0 && part('Pull requests and issues', items.length, items.map(itemRow), pending.length ? 'Loading the inbox\u2026' : Object.keys(errors).length ? 'Not known, since the Inbox has an error.' : 'None of yours.'),
        repo.branches && part('Branches', repo.branchCount, [...repo.branches.map((b) => branchRow(b, repo)), more > 0 && el('p', { class: 'muted' }, `and ${more} older`)].filter(Boolean), 'No branch yet.'),
        repo.worktrees?.length > 0 && part('Worktrees', repo.worktrees.length, repo.worktrees.map(treeRow))),
      repo.problem && el('p', { class: 'source-error', role: 'alert' }, repo.problem),
      !repo.git && !repo.problem && el('p', { class: 'muted' }, repo.gone ? 'This folder is gone.' : 'This folder is not a git repository.'));
  }

  function draw() {
    if (!state) return;
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset.at : null;
    hint.textContent = state.inbox.enabled.length ? 'Repositories with a session, a favorite star, or something of yours in the Inbox.'
      : 'Repositories with a session or a favorite star. Turn GitHub or GitLab on in Settings, Integrations, to see your pull requests too.';
    const blocks = repos ? repositoryBlocks(repos, state.sessions, state.inbox.items) : [];
    list.replaceChildren(
      ...[problem, ...Object.entries(state.inbox.errors ?? {}).map(([source, text]) => `${{ github: 'GitHub', gitlab: 'GitLab' }[source] ?? source}: ${text}`)].filter(Boolean).map((text) => el('p', { class: 'source-error', role: 'alert' }, text)),
      ...(blocks.length ? blocks.map(block) : problem ? [] : [el('p', { class: 'placeholder' }, repos ? 'No repository yet. Start a session, or star one in New session.' : 'Reading the repositories\u2026')]));
    // A row drawn again keeps the keyboard.
    if (focused) root.querySelector(`[data-at="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  const redraw = deferWhilePressed(root, draw);

  return {
    load,
    // Null while it is not on screen: it draws when it is.
    update(next) {
      state = next;
      if (!state) return;
      if (repos) askForNew();
      redraw();
    },
  };
}
