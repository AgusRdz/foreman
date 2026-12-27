import { api } from './api.js';
import { el } from './dom.js';

const when = (at) => (at ? new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

// Finds what was said in the conversations. Transcripts are large, so Enter searches, and once what is typed was searched
// it opens the result chosen. titleOf names a session, null when it is no longer listed.
export function openSearch(dialog, { query = '', titleOf, onPick }) {
  let shown = [];
  let cursor = 0;
  let searched = null;
  let note = 'Searches your prompts and Claude\u2019s answers in the sessions listed. Press Enter to search.';

  const list = el('div', { class: 'palette-list', id: 'search-list', role: 'listbox', 'aria-label': 'Results' });
  const status = el('p', { class: 'note', role: 'status' });
  const input = el('input', {
    type: 'search', value: query, placeholder: 'Search the conversations\u2026', 'aria-label': 'Search the conversations', autocomplete: 'off', spellcheck: false, maxLength: 200,
    role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'search-list',
    onkeydown: (ev) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (step && shown.length) {
        ev.preventDefault();
        cursor = (cursor + step + shown.length) % shown.length;
        draw();
      } else if (ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault();
        if (input.value.trim() !== searched) search();
        else if (shown[cursor]) pick(shown[cursor]);
      }
    },
  });

  function pick({ session }) {
    dialog.close();
    onPick(session);
  }

  async function search() {
    const text = input.value.trim();
    if (text.length < 2) return;
    searched = text;
    shown = [];
    cursor = 0;
    note = 'Searching\u2026';
    draw();
    let found = [];
    let problem = null;
    try {
      found = await api('GET', `/api/search?q=${encodeURIComponent(text)}`);
    } catch (err) {
      problem = err.message;
    }
    // Another search began meanwhile, whose results are the ones to show.
    if (searched !== text) return;
    const known = found.map((f) => ({ ...f, title: titleOf(f.session) })).filter((f) => f.title !== null);
    shown = known.flatMap(({ session, title, matches }) => matches.map((m) => ({ session, title, ...m })));
    const total = known.reduce((n, f) => n + f.count, 0);
    note = problem ?? (total ? `${total === 1 ? '1 message' : `${total} messages`} in ${known.length === 1 ? '1 session' : `${known.length} sessions`}${total > shown.length ? ', the last 3 of each' : ''}` : 'Nothing found in the sessions listed.');
    // An error can go away, so Enter tries again.
    if (problem) searched = null;
    draw();
  }

  function draw() {
    status.textContent = note;
    list.replaceChildren(...shown.map((m, i) => el('button', {
      type: 'button', role: 'option', id: `found-${i}`, tabIndex: -1, class: `palette-row found${i === cursor ? ' chosen' : ''}`, 'aria-selected': String(i === cursor), onclick: () => pick(m),
    }, el('span', { class: 'name' }, m.title), el('span', { class: 'muted' }, [m.mine ? 'you' : 'Claude', when(m.at)].filter(Boolean).join(', ')),
    el('span', { class: 'said' }, m.before, el('mark', {}, m.match), m.after))));
    input.setAttribute('aria-activedescendant', shown.length ? `found-${cursor}` : '');
    list.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' });
  }

  dialog.replaceChildren(el('div', { class: 'palette' }, input, status, list));
  draw();
  dialog.showModal();
  input.focus();
  if (query) search();
}
