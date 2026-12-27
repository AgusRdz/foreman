import { el } from './dom.js';
import { withKeys } from './keys.js';
import { rankItems } from './model.js';

// Items are { group, label, detail, hint, typedOnly, run }, in the order an empty palette lists them.
// onSearch takes what was typed to the conversations, offered after everything it matches here.
export function openPalette(dialog, items, { onSearch } = {}) {
  let shown = [];
  let cursor = 0;

  const list = el('div', { class: 'palette-list', id: 'palette-list', role: 'listbox' });
  const input = el('input', {
    type: 'search', placeholder: 'Go to a session, an inbox item or a command\u2026', 'aria-label': 'Find', autocomplete: 'off', spellcheck: false,
    role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list', oninput: () => { cursor = 0; search(); },
    onkeydown: (ev) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (step && shown.length) {
        ev.preventDefault();
        cursor = (cursor + step + shown.length) % shown.length;
        draw();
      } else if (ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault();
        if (shown[cursor]) pick(shown[cursor]);
      }
    },
  });

  // Closing gives the focus back to where it was, so it comes before whatever the item focuses.
  function pick(item) {
    dialog.close();
    item.run();
  }

  function search() {
    const typed = input.value.trim();
    shown = [...rankItems(items, typed), ...(onSearch && typed.length > 1 ? [{ group: 'Search', label: `Search the conversations for \u201c${typed}\u201d`, run: () => onSearch(typed) }] : [])];
    draw();
  }

  function draw() {
    list.replaceChildren(...(shown.length
      ? shown.map((item, i) => el('button', {
        type: 'button', role: 'option', id: `palette-${i}`, tabIndex: -1, class: `palette-row${i === cursor ? ' chosen' : ''}`, 'aria-selected': String(i === cursor), onclick: () => pick(item),
      }, el('span', { class: 'name' }, item.label), el('span', { class: 'path' }, item.detail ?? ''), item.hint && el('kbd', {}, withKeys(item.hint)), el('span', { class: 'muted' }, item.group)))
      : [el('p', { class: 'note' }, 'Nothing matches.')]));
    input.setAttribute('aria-activedescendant', shown.length ? `palette-${cursor}` : '');
    list.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' });
  }

  dialog.replaceChildren(el('div', { class: 'palette' }, input, list));
  search();
  dialog.showModal();
  input.focus();
}
