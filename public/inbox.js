import { el } from './dom.js';
import { ageLabel } from './keys.js';
import { actionsFor, autoReviewLine, groupInbox } from './model.js';

const SOURCES = { github: 'GitHub', gitlab: 'GitLab' };
const SECTIONS = { review: 'Review requested', mine: 'Mine' };

function itemRow(item, actions, onLaunch) {
  const available = item.clone ? actionsFor(actions, item) : [];
  return el('div', { class: 'item' },
    el('div', { class: 'item-main' },
      el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', class: 'item-title' }, item.title),
      el('div', { class: 'item-meta' },
        item.repo, ` \u00b7 ${item.author || 'unknown'} \u00b7 ${ageLabel(item.updatedAt)}`,
        item.draft && el('span', { class: 'badge draft' }, 'draft'),
        item.ci !== 'none' && el('span', { class: `badge ci-${item.ci}` }, `CI ${item.ci}`))),
    el('div', { class: 'item-actions' },
      item.clone
        ? available.map((a) => el('button', { type: 'button', title: a.prompt, onclick: () => onLaunch(a, item) }, a.label))
        : el('span', { class: 'muted' }, 'no local clone')));
}

function sourceBlock({ source, error, sections }, actions, onLaunch) {
  return el('section', { class: 'source', 'aria-label': SOURCES[source] },
    el('h3', {}, SOURCES[source]),
    error && el('p', { class: 'source-error', role: 'alert' }, error),
    sections.map(({ kind, items }) => el('div', { class: 'item-section' },
      el('h4', {}, `${SECTIONS[kind]} (${items.length})`),
      items.length ? items.map((i) => itemRow(i, actions, onLaunch)) : el('p', { class: 'muted' }, 'Nothing here.'))));
}

export function renderInbox(root, snapshot, { actions, autoReview, onLaunch, onRefresh }) {
  const groups = groupInbox(snapshot);
  const refreshed = snapshot.refreshedAt ? `Refreshed ${new Date(snapshot.refreshedAt).toLocaleTimeString()}` : 'Not refreshed yet';
  root.replaceChildren(
    el('div', { class: 'bar' },
      el('h2', {}, 'Inbox'),
      el('span', { class: 'muted', role: 'status' }, snapshot.refreshing ? 'Refreshing\u2026' : refreshed),
      el('button', { type: 'button', disabled: snapshot.refreshing, onclick: onRefresh }, 'Refresh'),
      el('span', { class: 'muted auto-review-line', role: 'status' }, autoReviewLine(autoReview))),
    groups.length
      ? el('div', {}, groups.map((g) => sourceBlock(g, actions, onLaunch)))
      : el('p', { class: 'muted' }, 'No source is enabled. Turn GitHub or GitLab on in Settings.'));
}
