import { el } from './dom.js';
import { icon } from './icons.js';
import { ageLabel } from './keys.js';
import { actionsFor, autoReviewLine, inboxView, itemKey, sessionFor, syncLabel } from './model.js';

const SOURCE_ICONS = { github: 'pull-request', gitlab: 'merge' };

// The filter box lives across redraws so a snapshot arriving while you type never takes the focus or the text away.
export function createInbox(root, { onRefresh, onLaunch, onShow }) {
  const ui = { source: null, query: '', shown: null };
  let state = null;

  const input = el('input', {
    type: 'search', class: 'filter', placeholder: 'Filter: number, title, repo, author…  /', 'aria-label': 'Filter the inbox',
    oninput: (ev) => { ui.query = ev.target.value; draw(); },
  });
  const chips = el('div', { class: 'chips' });
  const synced = el('span', { class: 'muted' });
  const refresh = el('button', { type: 'button', class: 'btn icon', title: 'Refresh now', 'aria-label': 'Refresh now', onclick: () => onRefresh() }, icon('refresh'));
  const auto = el('span', { class: 'muted', role: 'status' });
  const list = el('div', { class: 'items' });
  root.append(el('div', { class: 'bar' }, chips, input, el('span', { class: 'spacer' }), auto, synced, refresh), list);

  function itemRow(item) {
    const { actions, sessions } = state;
    const available = actionsFor(actions, item).filter((a) => item.clone || a.cwd);
    const buttons = available.map((action, i) => {
      const running = sessionFor(sessions, item, action);
      if (running) return el('button', { type: 'button', class: 'btn sm', onclick: () => onShow(running.id) }, 'Show session');
      return el('button', { type: 'button', class: `btn sm${i === 0 ? ' primary' : ' ghost'}`, title: action.prompt, onclick: () => onLaunch(action, item) }, action.label || action.id);
    });
    return el('div', { class: `item${item.url === ui.shown ? ' shown' : ''}` },
      el('span', { class: 'key' }, itemKey(item)),
      el('div', { class: 'main' },
        el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', class: 'title', title: item.title }, item.title),
        el('div', { class: 'tags' },
          el('span', { class: 'tag' }, item.repo),
          el('span', { class: 'tag' }, item.author || 'unknown'),
          el('span', { class: 'tag' }, ageLabel(item.updatedAt)),
          item.draft && el('span', { class: 'tag' }, 'draft'),
          item.ci !== 'none' && el('span', { class: `tag ci-${item.ci}` }, `CI ${item.ci}`),
          !item.clone && el('span', { class: 'tag muted' }, 'no local clone'))),
      el('div', { class: 'acts' },
        buttons,
        el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', class: 'btn icon sm', title: 'Open in the browser', 'aria-label': 'Open in the browser' }, icon('external', 15))));
  }

  function draw() {
    if (!state) return;
    const { snapshot, autoReview } = state;
    const view = inboxView(snapshot, ui);
    if (ui.source && !view.chips.some((c) => c.source === ui.source)) ui.source = null;
    chips.replaceChildren(...view.chips.map((c) => el('button', {
      type: 'button', class: `pill${c.source === ui.source ? ' on' : ''}`, 'aria-pressed': String(c.source === ui.source),
      onclick: () => { ui.source = ui.source === c.source ? null : c.source; draw(); },
    }, icon(SOURCE_ICONS[c.source], 15), `${c.label} ${c.count}`)));
    synced.textContent = syncLabel(snapshot, Date.now());
    refresh.disabled = snapshot.refreshing;
    auto.textContent = autoReview?.enabled ? autoReviewLine(autoReview) : '';

    const sections = view.blocks.flatMap((b) => [
      ...(b.error ? [el('p', { class: 'source-error', role: 'alert' }, `${b.source === 'github' ? 'GitHub' : 'GitLab'}: ${b.error}`)] : []),
      ...b.sections.flatMap((s) => [el('h2', {}, s.heading), ...s.items.map(itemRow)]),
    ]);
    const empty = !view.chips.length ? 'No source is enabled. Turn GitHub or GitLab on under Settings, Integrations.' : 'Nothing matches.';
    list.replaceChildren(...(view.blocks.some((b) => b.sections.length) ? sections : [...sections, el('p', { class: 'placeholder' }, empty)]));
  }

  return {
    update(next) { state = next; draw(); },
    // Clears the filters that could hide the item, then marks and scrolls to it.
    reveal(item) {
      Object.assign(ui, { source: null, query: '', shown: item.url });
      input.value = '';
      draw();
      list.querySelector('.shown')?.scrollIntoView({ block: 'center' });
    },
    focusFilter() { input.focus(); input.select(); },
  };
}
