import { el } from './dom.js';
import { commandPreview, filterRepos, keyOnlyActions, launchBlocker, needsKey } from './model.js';

// The dialog is built fresh on each open: its state is one choice of place, action, number and name.
export function openNewSession(dialog, { repos, roots, actions, action = null, onLaunch }) {
  const usable = keyOnlyActions(actions);
  const choice = { tab: 'all', query: '', path: '', action, key: '', name: '', error: '' };
  const places = () => (choice.tab === 'all' ? repos : roots.map((path) => ({ path, name: path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path })));

  const filter = el('input', {
    type: 'search', placeholder: 'Filter repositories…', 'aria-label': 'Filter repositories',
    oninput: (ev) => { choice.query = ev.target.value; drawPlaces(); },
  });
  const tabs = el('div', { class: 'chips' });
  const list = el('div', { class: 'repo-list' });
  const chosen = el('div', { class: 'chosen-repo' });
  const chips = el('div', { class: 'chips' });
  const keyField = el('label', { class: 'field' }, el('span', { class: 'lbl' }, 'PR/MR number'), el('input', {
    type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: '42',
    oninput: (ev) => { choice.key = ev.target.value.trim(); syncState(); },
  }));
  const nameInput = el('input', { type: 'text', maxLength: 80, autocomplete: 'off', placeholder: 'Optional', oninput: (ev) => { choice.name = ev.target.value; } });
  const preview = el('div', { class: 'preview mono' });
  const error = el('div', { class: 'error', role: 'alert' });
  const launch = el('button', { type: 'submit', class: 'btn primary' }, 'Launch');

  function drawTabs() {
    tabs.replaceChildren(...[['all', 'All', repos.length], ['folders', 'Folders', roots.length]].map(([id, label, count]) => el('button', {
      type: 'button', class: `pill${choice.tab === id ? ' on' : ''}`,
      onclick: () => {
        choice.tab = id;
        choice.path = '';
        if (id === 'folders') choice.action = null;
        drawTabs(); drawPlaces(); drawActions(); syncState();
      },
    }, `${label} ${count}`)));
  }

  function drawPlaces() {
    const shown = filterRepos(places(), choice.query);
    list.replaceChildren(...(shown.length
      ? shown.map((r) => el('button', {
        type: 'button', class: `repo-row${r.path === choice.path ? ' chosen' : ''}`,
        onclick: () => { choice.path = r.path; drawPlaces(); syncState(); },
      }, el('span', { class: 'name' }, r.name), el('span', { class: 'path' }, r.path)))
      : [el('p', { class: 'note' }, choice.tab === 'all' ? 'No repository found. Add a folder under Settings, Repositories.' : 'No folder yet.')]));
  }

  function drawActions() {
    const folder = choice.tab === 'folders';
    const chip = (label, action) => el('button', {
      type: 'button', class: `pill${choice.action === action ? ' on' : ''}`, disabled: folder && action !== null, title: action?.prompt,
      onclick: () => { choice.action = action; drawActions(); syncState(); },
    }, label);
    chips.replaceChildren(chip('Plain session', null), ...usable.map((a) => chip(a.label || a.id, a)));
  }

  function syncState() {
    const blocker = launchBlocker({ path: choice.path, action: choice.action, key: choice.key, folder: choice.tab === 'folders' });
    launch.disabled = Boolean(blocker);
    launch.title = blocker ?? '';
    keyField.hidden = !(choice.action && needsKey(choice.action));
    chosen.className = `chosen-repo${choice.path ? '' : ' empty'}`;
    chosen.replaceChildren(...(choice.path ? [el('span', { class: 'lbl' }, 'Selected'), el('span', { class: 'path' }, choice.path)] : ['No repository selected']));
    preview.textContent = commandPreview(choice.action, choice.key);
  }

  async function submit(ev) {
    ev.preventDefault();
    launch.disabled = true;
    error.textContent = '';
    try {
      await onLaunch({ path: choice.path, action: choice.action, key: choice.key, name: choice.name.trim(), folder: choice.tab === 'folders' });
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
      syncState();
    }
  }

  dialog.replaceChildren(el('form', { class: 'modal', onsubmit: submit },
    el('h3', { id: 'new-title' }, 'New session'),
    el('div', { class: 'field' }, el('span', { class: 'lbl' }, 'Repository'), tabs, filter, list, chosen),
    el('div', { class: 'field' }, el('span', { class: 'lbl' }, 'Action'), chips),
    keyField,
    el('label', { class: 'field' }, el('span', { class: 'lbl' }, 'Name'), nameInput),
    el('div', { class: 'field' }, el('span', { class: 'lbl' }, 'Will run'), preview),
    error,
    el('footer', {}, el('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Cancel'), launch)));
  drawTabs(); drawPlaces(); drawActions(); syncState();
  dialog.showModal();
  filter.focus();
}
