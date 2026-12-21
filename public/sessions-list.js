import { el } from './dom.js';
import { ageLabel } from './keys.js';
import { cardTitle, contextPercent, filterSessions, lastActivityAt, launchKinds, repoName, splitSessions, tokenDetail } from './model.js';

const SHORTCUTS = 9;

// The cards in the order they are listed, which is also the order Alt+1..9 count in.
export function listedSessions(sessions, kind) {
  const { live, ended } = splitSessions(filterSessions(sessions, kind));
  return { live, ended, all: [...live, ...ended] };
}

function card(s, { position, actions, tokens, selected, onSelect }) {
  const title = cardTitle(s, actions);
  const percent = contextPercent(tokens[s.id]);
  return el('div', {
    class: `session ${s.state}${selected ? ' selected' : ''}`, tabIndex: 0, role: 'button', title: s.cwd,
    onclick: () => onSelect(s.id),
    onkeydown: (ev) => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) onSelect(s.id); },
  },
  el('span', { class: `dot ${s.state}`, title: s.state }),
  el('div', { class: 'body' },
    el('div', { class: 'title' }, el('span', { class: 'name' }, title), position < SHORTCUTS && el('span', { class: 'pos' }, `Alt+${position + 1}`)),
    el('div', { class: 'sub' },
      el('span', { class: 'repo' }, repoName(s)), el('span', {}, s.state), el('span', {}, ageLabel(lastActivityAt(s))),
      percent && el('span', { class: 'ctx', title: tokenDetail(tokens[s.id]) }, percent))),
  position < SHORTCUTS && el('span', { class: 'rail-pos' }, String(position + 1)));
}

export function renderSessions({ kindsRoot, cardsRoot }, { sessions, actions, tokens, selectedId, kind, onKind, onSelect }) {
  const kinds = launchKinds(sessions, actions);
  kindsRoot.replaceChildren(...kinds.map((k) => el('button', { type: 'button', class: `pill${k.id === kind ? ' on' : ''}`, onclick: () => onKind(k.id) }, `${k.label} ${k.count}`)));
  const { live, ended, all } = listedSessions(sessions, kind);
  const draw = (s) => card(s, { position: all.indexOf(s), actions, tokens, selected: s.id === selectedId, onSelect });
  cardsRoot.replaceChildren(
    ...(all.length ? [] : [el('div', { class: 'empty' }, sessions.length ? 'No session of this kind.' : 'No sessions yet. Start one from the Inbox or with +.')]),
    ...live.map(draw),
    ...(ended.length ? [el('div', { class: 'divider' }, 'Ended'), ...ended.map(draw)] : []));
}
