import { api } from './api.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { ageLabel } from './keys.js';
import { branchLine, diffLineKind } from './model.js';

const count = (f) => (f.added === null ? 'binary or large' : [el('span', { class: 'added' }, `+${f.added}`), ' ', el('span', { class: 'removed' }, `\u2212${f.removed}`)]);

// What a session changed in its repository. Read only: it lists and shows, and nothing here writes.
export function createChanges(root, { onClose }) {
  let id = null;
  let data = null;
  let readAt = null;
  let error = '';
  let cursor = 0;
  let open = null;
  let latest = 0;

  function draw() {
    // Redrawing drops the focused button, and the keys below only work while the focus is off any field.
    const keepFocus = root.contains(document.activeElement);
    root.replaceChildren(...(open ? diffView() : listView()).flat().filter(Boolean));
    if (keepFocus) root.focus();
  }

  const refreshButton = () => el('button', { type: 'button', class: 'btn icon sm', title: 'Refresh (r)', 'aria-label': 'Refresh', onclick: () => refresh() }, icon('refresh', 15));

  function listView() {
    const bar = (text) => el('div', { class: 'bar' }, el('span', {}, text), el('span', { class: 'spacer' }), readAt && el('span', { class: 'muted' }, `read ${ageLabel(readAt)} ago`), refreshButton());
    if (error) return [bar(''), el('p', { class: 'source-error', role: 'alert' }, error)];
    if (!data) return [el('p', { class: 'placeholder' }, 'Reading the repository\u2026')];
    if (data.problem) return [bar(''), el('p', { class: 'placeholder' }, data.problem)];
    return [
      bar(branchLine(data)),
      data.shared && el('p', { class: 'note' }, 'Another session is working in this checkout; these changes may not all be this session\u2019s.'),
      data.commits.length > 0 && el('h2', {}, `Commits ahead \u00b7 ${data.commits.length}`),
      data.commits.map((c) => el('div', { class: 'commit' }, el('span', { class: 'mono muted' }, c.hash), el('span', { class: 'subject', title: c.subject }, c.subject), el('span', { class: 'muted' }, ageLabel(c.at)))),
      el('h2', {}, `Changed files \u00b7 ${data.fileCount}`),
      data.files.map((f, i) => el('button', { type: 'button', class: `changed${i === cursor ? ' chosen' : ''}`, onclick: () => { cursor = i; show(f); } },
        el('span', { class: 'path mono', title: f.path }, f.path),
        f.state !== 'committed' && el('span', { class: 'tag' }, f.state),
        el('span', { class: 'mono counts' }, count(f)))),
      data.fileCount > data.files.length && el('p', { class: 'note' }, `Only the first ${data.files.length} files are listed.`),
      data.fileCount === 0 && el('p', { class: 'placeholder' }, 'No changes.'),
    ];
  }

  const diffView = () => [
    el('div', { class: 'bar' },
      el('button', { type: 'button', class: 'btn sm', onclick: closeDiff }, '\u2190 Files (Esc)'), el('span', { class: 'mono' }, open.path), el('span', { class: 'spacer' }), refreshButton()),
    open.error && el('p', { class: 'source-error', role: 'alert' }, open.error),
    open.diff?.binary && el('p', { class: 'placeholder' }, 'Binary file: no text diff.'),
    open.diff?.cut && el('p', { class: 'note' }, 'This diff is long; only its first 512 KB are shown.'),
    open.diff && !open.diff.binary && el('pre', { class: 'diff', tabIndex: 0 }, open.diff.text.split('\n').map((line) => el('span', { class: diffLineKind(line, open.state) }, `${line}\n`))),
  ];

  async function show(file) {
    const mine = ++latest;
    open = { path: file.path, state: file.state };
    draw();
    root.scrollTop = 0;
    try {
      const diff = await api('GET', `/api/sessions/${id}/diff?file=${encodeURIComponent(file.path)}`);
      if (mine === latest) open.diff = diff;
    } catch (err) {
      if (mine === latest) open.error = err.message;
    }
    if (mine === latest) draw();
  }

  function closeDiff() {
    latest += 1;
    open = null;
    draw();
    root.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' });
  }

  async function refresh() {
    const mine = ++latest;
    const chosen = data?.files?.[cursor]?.path;
    try {
      const found = await api('GET', `/api/sessions/${id}/changes`);
      if (mine !== latest) return;
      data = found;
      error = '';
      readAt = new Date().toISOString();
      cursor = Math.max(0, data.files?.findIndex((f) => f.path === chosen) ?? 0);
    } catch (err) {
      if (mine !== latest) return;
      error = err.message;
    }
    const again = open && data.files?.find((f) => f.path === open.path);
    if (again) await show(again);
    else {
      open = null;
      draw();
    }
  }

  function move(step) {
    if (!data?.files?.length) return;
    cursor = Math.min(data.files.length - 1, Math.max(0, cursor + step));
    draw();
    root.querySelector('.chosen').scrollIntoView({ block: 'nearest' });
  }

  return {
    show(session) {
      if (session.id !== id) {
        id = session.id;
        data = null;
        readAt = null;
        open = null;
        error = '';
        cursor = 0;
        draw();
      }
      root.focus();
      refresh();
    },
    refresh,
    // Whether the key was one of this view's own.
    key(ev) {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return false;
      if (ev.key === 'Escape') open ? closeDiff() : onClose();
      else if (ev.key === 'r') refresh();
      else if (open) return false;
      else if (ev.key === 'j' || ev.key === 'ArrowDown') move(1);
      else if (ev.key === 'k' || ev.key === 'ArrowUp') move(-1);
      // A focused button already answers Enter with a click.
      else if (ev.key === 'Enter' && ev.target.tagName !== 'BUTTON' && data?.files?.[cursor]) show(data.files[cursor]);
      else return false;
      return true;
    },
  };
}
