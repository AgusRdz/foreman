import { api } from './api.js';
import { el } from './dom.js';
import { launchOptionFields } from './form.js';
import { ageLabel } from './keys.js';
import { accountChoices, cardTitle, commandPreview, filterRepos, holdsCheckout, keyOnlyActions, launchBlocker, launchOptions, needsKey, sessionsHere, stateLabel } from './model.js';

// The ways out of "this repository already has a live session".
export function busyButtons(err, { onShow, onWorktree }) {
  return [
    el('button', { type: 'button', class: 'btn sm', onclick: () => onShow(err.session) }, 'Show session'),
    err.worktree && el('button', { type: 'button', class: 'btn sm', onclick: onWorktree }, 'Start in a worktree'),
  ].filter(Boolean);
}

const baseName = (path) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

// The dialog is built fresh on each open: its state is one choice of place, action, number, name and options.
export function openNewSession(dialog, { repos, roots, actions, accounts = [], sessions = [], action = null, path = '', plainFolder = false, onLaunch, onStarted, onFavorite, onShow, onResume }) {
  const usable = keyOnlyActions(actions);
  // With a repository already picked, the tab is one that lists it.
  const starred = repos.some((r) => r.favorite && (!path || r.path === path));
  const choice = { tab: plainFolder ? 'folders' : starred ? 'favorites' : 'all', query: '', path, action, key: '', name: '', worktree: false, options: launchOptions(action) };
  const placesOf = {
    favorites: () => repos.filter((r) => r.favorite),
    all: () => repos,
    folders: () => roots.map((path) => ({ path, name: baseName(path) })),
  };
  let shown = [];
  let cursor = 0;

  const filter = el('input', {
    type: 'search', placeholder: 'Filter repositories\u2026', 'aria-label': 'Filter repositories',
    oninput: (ev) => { choice.query = ev.target.value; cursor = 0; drawPlaces(); },
    onkeydown: (ev) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      const turn = !choice.query && { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
      if (step && shown.length) {
        cursor = (cursor + step + shown.length) % shown.length;
        drawPlaces();
      } else if (turn) {
        const ids = Object.keys(placesOf);
        showTab(ids[(ids.indexOf(choice.tab) + turn + ids.length) % ids.length]);
      } else if (ev.key === 'Enter') {
        if (shown[cursor]) {
          pick(cursor);
          focusNext();
        }
      } else return;
      ev.preventDefault();
    },
  });
  const tabs = el('div', { class: 'chips' });
  const list = el('div', { class: 'repo-list' });
  const chosen = el('div', { class: 'chosen-repo' });
  const picker = el('div', { class: 'picker' }, tabs, filter, list);
  const placeLabel = el('span', { class: 'lbl' });
  const chips = el('div', { class: 'chips' });
  const keyInput = el('input', {
    type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: '42',
    oninput: (ev) => { choice.key = ev.target.value.trim(); syncState(); },
  });
  const keyField = el('label', { class: 'field' }, el('span', { class: 'lbl' }, 'PR/MR number'), keyInput);
  const worktreeBox = el('input', { type: 'checkbox', onchange: (ev) => { choice.worktree = ev.target.checked; syncState(); } });
  const worktree = el('label', { class: 'check' }, worktreeBox, 'In a new worktree, so it can run next to another session in this repository');
  const existing = el('div', { class: 'here' });
  const nameInput = el('input', { type: 'text', maxLength: 80, autocomplete: 'off', placeholder: 'Optional', oninput: (ev) => { choice.name = ev.target.value; } });
  const options = el('div', {});
  const preview = el('div', { class: 'preview mono' });
  const error = el('div', { class: 'error', role: 'alert' });
  const launch = el('button', { type: 'submit', class: 'btn primary' }, 'Launch');
  const include = el('div', { class: 'include-note muted', hidden: true });
  const included = new Map();

  const inFolder = () => choice.tab === 'folders' && !choice.action?.cwd;
  const offersWorktree = () => Boolean(choice.path) && !inFolder() && !choice.action?.isolated && !choice.action?.cwd;

  function pick(i) {
    cursor = i;
    choice.path = shown[i].path;
    drawPlaces();
    preferWorktree();
    syncState();
  }

  // Ticked for me when the checkout is taken and the action would be refused without one; I can still untick it.
  function preferWorktree() {
    if (!offersWorktree() || !choice.action || !holdsCheckout(sessions, choice.path)) return;
    choice.worktree = true;
    worktreeBox.checked = true;
  }

  // Another action starts from its own options, so what was set for one never goes with the next.
  function setAction(item) {
    if (item === choice.action) return;
    choice.action = item;
    choice.options = launchOptions(item);
    drawOptions();
  }

  // A worktree gets none of the files git ignores, such as .env, unless .worktreeinclude names them for Claude to copy.
  const inWorktree = () => Boolean(choice.path) && !inFolder() && !choice.action?.cwd && (choice.action?.isolated || (offersWorktree() && choice.worktree));
  function drawInclude() {
    const repo = choice.path;
    if (!inWorktree()) return void (include.hidden = true);
    if (!included.has(repo)) {
      included.set(repo, api('GET', `/api/worktree-include?repo=${encodeURIComponent(repo)}`).catch(() => ({ missing: [] })));
      included.get(repo).then(() => repo === choice.path && drawInclude());
      return void (include.hidden = true);
    }
    included.get(repo).then(({ missing }) => {
      if (repo !== choice.path || !inWorktree()) return;
      include.hidden = missing.length === 0;
      include.replaceChildren(
        el('span', {}, `${missing.join(', ')} ${missing.length === 1 ? 'stays' : 'stay'} out of a new worktree.`),
        el('button', { type: 'button', class: 'btn sm', onclick: async () => {
          const next = api('POST', '/api/worktree-include', { repo });
          included.set(repo, next);
          await next.catch((err) => { error.textContent = err.message; });
          include.replaceChildren(el('span', {}, `Claude copies ${missing.join(', ')} into each new worktree, from .worktreeinclude.`));
        } }, 'Copy into worktrees'));
    });
  }

  const drawPreview = () => { preview.textContent = commandPreview(choice.action, choice.key, offersWorktree() && choice.worktree, choice.options, accounts, launchDir()); };
  const launchDir = () => choice.action?.cwd ?? (choice.path || null);
  const drawOptions = () => options.replaceChildren(launchOptionFields(choice.options, drawPreview, accounts, launchDir()));
  // The list of accounts names that of the repository. Only that text follows the one picked: the other options may hold
  // something half chosen, such as a model still without its name.
  const drawAccount = () => {
    const first = options.querySelector('.account-choice option[value=""]');
    if (first) [[, first.textContent]] = accountChoices(accounts, choice.options.account, launchDir());
  };

  const leaveFor = (go, id) => () => { dialog.close(); go(id); };

  function drawExisting() {
    const { live, ended } = sessionsHere(sessions, choice.action?.cwd ? '' : choice.path);
    existing.hidden = !live.length && !ended.length;
    existing.replaceChildren(
      el('span', { class: 'lbl' }, 'Already here'),
      ...live.map((s) => el('div', { class: 'here-row' },
        el('span', { class: `dot ${s.state}` }), el('span', { class: 'name' }, cardTitle(s, actions)), el('span', { class: 'muted' }, s.parked ? 'parked' : stateLabel(s)),
        el('button', { type: 'button', class: 'btn sm', onclick: leaveFor(onShow, s.id) }, 'Open'))),
      ...ended.map((s) => el('div', { class: 'here-row' },
        el('span', { class: 'dot ended' }), el('span', { class: 'name' }, cardTitle(s, actions)), el('span', { class: 'muted' }, `ended ${ageLabel(s.endedAt)}`),
        el('button', { type: 'button', class: 'btn sm', onclick: leaveFor(onResume, s.id) }, 'Resume'))));
  }

  function focusNext() {
    if (!keyField.hidden && !choice.key) keyInput.focus();
    else launch.focus();
  }

  function showTab(id) {
    choice.tab = id;
    choice.path = '';
    cursor = 0;
    if (id === 'folders') setAction(null);
    drawTabs(); drawPlaces(); drawActions(); syncState();
  }

  function drawTabs() {
    tabs.replaceChildren(...[['favorites', 'Favorites'], ['all', 'All'], ['folders', 'Folders']].map(([id, label]) => el('button', {
      type: 'button', class: `pill${choice.tab === id ? ' on' : ''}`, onclick: () => showTab(id),
    }, `${label} ${placesOf[id]().length}`)));
  }

  async function toggleFavorite(repo) {
    const flip = () => { repo.favorite = !repo.favorite; drawTabs(); drawPlaces(); };
    flip();
    try {
      await onFavorite(repo.path, repo.favorite);
    } catch (err) {
      flip();
      error.textContent = err.message;
    }
  }

  const EMPTY = { favorites: 'No favorites yet. Star a repository under All.', all: 'No repository found. Add a folder under Settings, Repositories.', folders: 'No folder yet.' };

  function drawPlaces() {
    shown = filterRepos(placesOf[choice.tab](), choice.query);
    cursor = Math.min(cursor, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length
      ? shown.map((r, i) => el('div', { class: `repo-line${i === cursor ? ' at' : ''}` },
        el('button', { type: 'button', class: `repo-row${r.path === choice.path ? ' chosen' : ''}`, title: r.path, onclick: () => pick(i) }, el('span', { class: 'name' }, r.name), el('span', { class: 'path' }, r.path)),
        choice.tab !== 'folders' && el('button', {
          type: 'button', class: `star${r.favorite ? ' on' : ''}`, 'aria-pressed': String(Boolean(r.favorite)), 'aria-label': `Favorite: ${r.name}`, title: 'Favorite', onclick: () => toggleFavorite(r),
        }, r.favorite ? '\u2605' : '\u2606')))
      : [el('p', { class: 'note' }, choice.query ? 'Nothing matches.' : EMPTY[choice.tab])]));
    list.querySelector('.at')?.scrollIntoView({ block: 'nearest' });
  }

  function drawActions() {
    const chip = (label, item) => el('button', {
      type: 'button', class: `pill${choice.action === item ? ' on' : ''}`, disabled: inFolder() && item !== null && !item.cwd, title: item?.prompt,
      onclick: () => { setAction(item); drawActions(); preferWorktree(); syncState(); },
    }, label);
    chips.replaceChildren(chip('Plain session', null), ...usable.map((a) => chip(a.label || a.id, a)));
  }

  function syncState() {
    const fixed = choice.action?.cwd;
    const blocker = launchBlocker({ path: choice.path, action: choice.action, key: choice.key, folder: inFolder() });
    launch.disabled = Boolean(blocker);
    launch.title = blocker ?? '';
    keyField.hidden = !(choice.action && needsKey(choice.action));
    picker.hidden = Boolean(fixed);
    placeLabel.textContent = fixed ? 'Opens in' : 'Repository';
    worktree.hidden = !offersWorktree();
    drawInclude();
    drawExisting();
    const path = fixed ?? choice.path;
    chosen.className = `chosen-repo${path ? '' : ' empty'}`;
    chosen.replaceChildren(...(path ? [!fixed && el('span', { class: 'lbl' }, 'Selected'), el('span', { class: 'path' }, path)].filter(Boolean) : ['No repository selected']));
    drawAccount();
    drawPreview();
    error.replaceChildren();
  }

  async function start(inWorktree) {
    launch.disabled = true;
    error.replaceChildren();
    let id;
    try {
      id = await onLaunch({ path: choice.path, action: choice.action, key: choice.key, name: choice.name.trim(), worktree: inWorktree, options: choice.options });
    } catch (err) {
      syncState();
      error.replaceChildren(err.message, ...(err.session
        ? [el('div', { class: 'row' }, busyButtons(err, { onShow: (id) => { dialog.close(); onShow(id); }, onWorktree: () => start(true) }))]
        : []));
      return;
    }
    // Closed first: an open dialog keeps the focus from the session's terminal, and closing gives it back to what had it.
    dialog.close();
    onStarted(id);
  }

  dialog.replaceChildren(el('form', { class: 'modal', onsubmit: (ev) => { ev.preventDefault(); start(offersWorktree() && choice.worktree); } },
    el('h3', { id: 'new-title' }, 'New session'),
    el('div', { class: 'field' }, placeLabel, picker, chosen, existing),
    worktree,
    include,
    el('div', { class: 'field' }, el('span', { class: 'lbl' }, 'Action'), chips),
    keyField,
    el('label', { class: 'field' }, el('span', { class: 'lbl' }, 'Name'), nameInput),
    el('details', { class: 'launch-options' }, el('summary', {}, 'Options'), options),
    el('div', { class: 'field' }, el('span', { class: 'lbl' }, 'Will run'), preview),
    error,
    el('footer', {}, el('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Cancel'), launch)));
  drawTabs(); drawPlaces(); drawActions(); drawOptions(); syncState();
  dialog.showModal();
  list.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' });
  if (choice.action?.cwd || choice.path) focusNext();
  else filter.focus();
}
