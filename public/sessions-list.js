import { el } from './dom.js';
import { ageLabel } from './keys.js';
import { cardTitle, contextPercent, contextTone, filterSessions, isStale, lastActivityAt, launchKinds, repoName, splitSessions, stateLabel, tokenDetail } from './model.js';

const SHORTCUTS = 9;

// The cards in the order they are listed, which is also the order Alt+1..9 count in.
export function listedSessions(sessions, kind) {
  const { live, parked, ended } = splitSessions(filterSessions(sessions, kind));
  return { live, parked, ended, all: [...live, ...parked, ...ended] };
}

function card(s, { position, actions, tokens, selected, news, onSelect }) {
  const title = cardTitle(s, actions);
  const percent = contextPercent(tokens[s.id]);
  return el('div', {
    class: `session ${s.state}${selected ? ' selected' : ''}`, tabIndex: 0, role: 'button', title: s.cwd,
    onclick: () => onSelect(s.id),
    onkeydown: (ev) => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) onSelect(s.id); },
  },
  el('span', { class: `dot ${s.state}`, title: s.state }),
  el('div', { class: 'body' },
    el('div', { class: 'title' }, el('span', { class: 'name' }, title, news && el('span', { class: 'news', title: 'Something new since you last looked' })), position < SHORTCUTS && el('span', { class: 'pos' }, `Alt+${position + 1}`)),
    el('div', { class: 'sub' },
      ...(s.parked
        ? [el('span', { class: 'repo', title: s.parked.reason }, s.parked.reason), el('span', {}, `parked ${ageLabel(s.parked.at)}`), isStale(s.parked.at) && el('span', { class: 'tag' }, 'stale')]
        : [el('span', { class: 'repo' }, repoName(s)), el('span', {}, stateLabel(s)), el('span', {}, ageLabel(lastActivityAt(s)))]),
      percent && el('span', { class: `ctx ${contextTone(tokens[s.id])}`, title: tokenDetail(tokens[s.id]) }, percent))),
  position < SHORTCUTS && el('span', { class: 'rail-pos' }, String(position + 1)));
}

export function renderSessions({ kindsRoot, cardsRoot }, { sessions, actions, tokens, selectedId, kind, hasNews, onKind, onSelect }) {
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
