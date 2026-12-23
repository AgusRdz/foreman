import { el } from './dom.js';
import { ageLabel } from './keys.js';
import { cardTitle, contextPercent, contextTone, filterSessions, isStale, lastActivityAt, launchKinds, repoName, splitSessions, stateLabel, tokenDetail } from './model.js';

const SHORTCUTS = 9;

// The cards in the order they are listed, which is also the order Alt+1..9 count in.
export function listedSessions(sessions, kind) {
  const { live, parked, ended } = splitSessions(filterSessions(sessions, kind));
  return { live, parked, ended, all: [...live, ...parked, ...ended] };
}

// The card whose name is being typed. Redraws wait until it is done, or they would throw the typing away.
let editing = null;
let latest = null;

function nameInput(s, title) {
  const finish = (save) => {
    if (editing !== s.id) return;
    editing = null;
    if (save) latest.props.onRename(s, input.value);
    draw();
    if (save !== null) latest.roots.cardsRoot.querySelector(`[data-id="${CSS.escape(s.id)}"]`)?.focus();
  };
  const input = el('input', {
    class: 'name-input', value: s.name ?? '', maxLength: 80, placeholder: title, 'aria-label': 'Session name',
    onclick: (ev) => ev.stopPropagation(),
    // Leaving the field is a cancel, and focus has already gone where the click or Tab took it.
    onblur: () => finish(null),
    onkeydown: (ev) => {
      if (ev.key === 'Enter') finish(true);
      if (ev.key === 'Escape') finish(false);
    },
  });
  return input;
}

function card(s, { position, actions, tokens, selected, news, onSelect }) {
  const title = cardTitle(s, actions);
  const percent = contextPercent(tokens[s.id]);
  return el('div', {
    class: `session ${s.state}${selected ? ' selected' : ''}`, tabIndex: 0, role: 'button', title: `${s.cwd}\nF2 to rename`, 'data-id': s.id,
    onclick: () => onSelect(s.id),
    onkeydown: (ev) => {
      if (ev.target !== ev.currentTarget) return;
      if (ev.key === 'Enter') onSelect(s.id);
      if (ev.key === 'F2') {
        ev.preventDefault();
        editing = s.id;
        draw();
        const input = latest.roots.cardsRoot.querySelector('.name-input');
        input?.focus();
        // In the collapsed rail the field is hidden and takes no focus, and an edit nobody can end would stop every redraw.
        if (document.activeElement !== input) {
          editing = null;
          draw();
        }
      }
    },
  },
  el('span', { class: `dot ${s.state}`, title: s.state }),
  el('div', { class: 'body' },
    el('div', { class: 'title' }, editing === s.id ? nameInput(s, title) : el('span', { class: 'name' }, title, news && el('span', { class: 'news', title: 'Something new since you last looked' })), position < SHORTCUTS && el('span', { class: 'pos' }, `Alt+${position + 1}`)),
    el('div', { class: 'sub' },
      ...(s.parked
        ? [el('span', { class: 'repo', title: s.parked.reason }, s.parked.reason), el('span', {}, `parked ${ageLabel(s.parked.at)}`), isStale(s.parked.at) && el('span', { class: 'tag' }, 'stale')]
        : [el('span', { class: 'repo' }, repoName(s)), el('span', {}, stateLabel(s)), el('span', {}, ageLabel(lastActivityAt(s)))]),
      percent && el('span', { class: `ctx ${contextTone(tokens[s.id])}`, title: tokenDetail(tokens[s.id]) }, percent))),
  position < SHORTCUTS && el('span', { class: 'rail-pos' }, String(position + 1)));
}

export function renderSessions(roots, props) {
  latest = { roots, props };
  if (!editing) draw();
}

function draw() {
  const { roots: { kindsRoot, cardsRoot }, props: { sessions, actions, tokens, selectedId, kind, hasNews, onKind, onSelect } } = latest;
  if (editing && !sessions.some((s) => s.id === editing)) editing = null;
  const kinds = launchKinds(sessions, actions);
  kindsRoot.replaceChildren(...kinds.map((k) => el('button', { type: 'button', class: `pill${k.id === kind ? ' on' : ''}`, onclick: () => onKind(k.id) }, `${k.label} ${k.count}`)));
  const { live, parked, ended, all } = listedSessions(sessions, kind);
  const draw = (s) => card(s, { position: all.indexOf(s), actions, tokens, selected: s.id === selectedId, news: s.id !== selectedId && hasNews(s), onSelect });
  cardsRoot.replaceChildren(
    ...(all.length ? [] : [el('div', { class: 'empty' }, sessions.length ? 'No session of this kind.' : 'No sessions yet. Start one from the Inbox or with +.')]),
    ...live.map(draw),
    ...(parked.length ? [el('div', { class: 'divider' }, 'Parked'), ...parked.map(draw)] : []),
    ...(ended.length ? [el('div', { class: 'divider' }, 'Ended'), ...ended.map(draw)] : []));
}
