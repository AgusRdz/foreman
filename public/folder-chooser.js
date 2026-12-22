import { api } from './api.js';
import { el } from './dom.js';

// A browser's own picker never reveals the real path, so the server lists the folders.
export function openFolderChooser(dialog, { start, onChoose }) {
  let current = null;
  let latest = 0;

  const here = el('div', { class: 'chosen-repo' });
  const up = el('button', { type: 'button', class: 'btn sm', onclick: () => go(current.parent) }, 'Up');
  const list = el('div', { class: 'repo-list folders' });
  const error = el('div', { class: 'error', role: 'alert' });
  const choose = el('button', { type: 'submit', class: 'btn primary' }, 'Add this folder');

  function draw() {
    up.disabled = !current?.parent;
    choose.disabled = !current;
    here.replaceChildren(el('span', { class: 'path' }, current?.path ?? ''));
    list.replaceChildren(...(current?.folders.length
      ? current.folders.map((f) => el('button', { type: 'button', class: 'repo-row', onclick: () => go(f.path) }, el('span', { class: 'name' }, f.name)))
      : [el('p', { class: 'note' }, 'No folders here.')]));
    list.scrollTop = 0;
  }

  async function go(path) {
    const mine = ++latest;
    try {
      const found = await api('GET', `/api/folders?path=${encodeURIComponent(path)}`);
      if (mine !== latest) return;
      current = found;
      error.textContent = '';
      draw();
    } catch (err) {
      if (mine !== latest) return;
      if (!current && path) await go('');
      error.textContent = err.message;
    }
  }

  function submit(ev) {
    ev.preventDefault();
    onChoose(current.path);
    dialog.close();
  }

  dialog.replaceChildren(el('form', { class: 'modal', onsubmit: submit },
    el('h3', { id: 'folder-title' }, 'Choose a folder'),
    here,
    el('div', { class: 'row add folder-up' }, up),
    list,
    error,
    el('footer', {}, el('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Cancel'), choose)));
  draw();
  dialog.showModal();
  go(start);
}
