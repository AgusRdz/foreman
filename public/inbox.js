import { deferWhilePressed, el } from './dom.js';
import { icon } from './icons.js';
import { ageLabel } from './keys.js';
import { actionsFor, autoReviewLine, inboxView, itemKey, reviewTags, sessionFor, syncLabel } from './model.js';

// The filter box lives across redraws so a snapshot arriving while you type never takes the focus or the text away.
export function createInbox(root, { onRefresh, onLaunch, onLaunchMany = () => {}, onShow, onSnooze, onHold }) {
  const ui = { source: null, query: '', showSnoozed: false, at: null };
  // The items picked to run one action on all of them, by link.
  const picked = new Set();
  let state = null;
  let rows = [];

  const input = el('input', {
    type: 'search', class: 'filter', placeholder: 'Filter: number, title, repo, author…  /', 'aria-label': 'Filter the inbox',
    oninput: (ev) => { ui.query = ev.target.value; draw(); },
    onkeydown: (ev) => { if (ev.key === 'Escape') input.blur(); },
  });
  const chips = el('div', { class: 'chips' });
  const synced = el('span', { class: 'muted' });
  const refresh = el('button', { type: 'button', class: 'btn icon', title: 'Refresh now', 'aria-label': 'Refresh now', onclick: () => onRefresh() }, icon('refresh'));
  const auto = el('span', { class: 'muted', role: 'status' });
  const list = el('div', { class: 'items' });
  const batch = el('div', { class: 'batch', role: 'toolbar', 'aria-label': 'Picked items', hidden: true });
  root.append(el('div', { class: 'bar' }, chips, input, el('span', { class: 'spacer' }), auto, synced, refresh), batch, list);

  // The picked items still listed, and the actions every one of them offers, with how many would start: one already
  // running that action is left out.
  function drawBatch(items) {
    const chosen = items.filter((i) => picked.has(i.url));
    for (const url of [...picked]) if (!items.some((i) => i.url === url)) picked.delete(url);
    batch.hidden = chosen.length === 0;
    if (!chosen.length) return batch.replaceChildren();
    const offers = chosen.map((item) => choicesOf(item));
    const common = offers[0].filter(({ action }) => offers.every((o) => o.some((c) => c.action.id === action.id)));
    batch.replaceChildren(
      el('span', {}, `${chosen.length} selected`),
      ...(common.length ? common.map(({ action }) => {
        const free = chosen.filter((item) => !sessionFor(state.sessions, item, action));
        return el('button', {
          type: 'button', class: 'btn sm', disabled: free.length === 0, title: free.length < chosen.length ? `${chosen.length - free.length} already running it` : action.prompt,
          onclick: () => { picked.clear(); draw(); onLaunchMany(action, free); },
        }, `${action.label || action.id} (${free.length})`);
      }) : [el('span', { class: 'muted' }, 'No action applies to all of them')]),
      el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { picked.clear(); draw(); } }, 'Clear'));
  }

  function pick(item, on) {
    if (on) picked.add(item.url);
    else picked.delete(item.url);
    draw();
  }

  // What can be run on an item, first the one Enter runs.
  function choicesOf(item) {
    return actionsFor(state.actions, item).filter((a) => item.clone || a.cwd).map((action) => {
      const running = sessionFor(state.sessions, item, action);
      return { action, running, run: () => (running ? onShow(running.id) : onLaunch(action, item)) };
    });
  }

  function mark(item) {
    ui.at = item.url;
    rows.forEach((r, i) => list.querySelectorAll('.item')[i].classList.toggle('at', r === item));
  }

  function move(step) {
    if (!rows.length) return;
    const from = rows.findIndex((r) => r.url === ui.at);
    mark(rows[from < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, from + step))]);
    list.querySelector('.at').scrollIntoView({ block: 'nearest' });
  }

  const snooze = (item) => onSnooze(item.url, !item.snoozed);
  const hold = (item) => onHold(item.url, !item.held);
  // With auto-review off there is nothing to hold, but a hold set before can still be released.
  const canHold = (item) => item.kind === 'review' && Boolean(item.held || state.autoReview?.enabled);

  function itemRow(item) {
    const buttons = choicesOf(item).map(({ action, running, run }, i) => (running
      ? el('button', { type: 'button', class: 'btn sm', onclick: run }, 'Show session')
      : el('button', { type: 'button', class: `btn sm${i === 0 ? ' lead' : ' ghost'}`, title: action.prompt, onclick: run }, action.label || action.id)));
    return el('div', { class: `item${item.url === ui.at ? ' at' : ''}${item.snoozed ? ' snoozed' : ''}`, onclick: () => { if (ui.at !== item.url) mark(item); } },
      el('span', { class: 'key' },
        el('input', {
          type: 'checkbox', class: 'pick', checked: picked.has(item.url), 'aria-label': `Pick ${itemKey(item)} ${item.title}`, title: 'Pick it to run one action on several (x)',
          onclick: (ev) => ev.stopPropagation(), onchange: (ev) => pick(item, ev.target.checked),
        }),
        itemKey(item)),
      el('div', { class: 'main' },
        el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', class: 'title', title: item.title }, item.title),
        el('div', { class: 'tags' },
          el('span', { class: 'tag' }, item.repo),
          el('span', { class: 'tag' }, item.author || 'unknown'),
          el('span', { class: 'tag' }, ageLabel(item.updatedAt)),
          item.draft && el('span', { class: 'tag' }, 'draft'),
          item.ci !== 'none' && el('span', { class: `tag ci-${item.ci}` }, `CI ${item.ci}`),
          choicesOf(item).filter((c) => c.running?.parked).slice(0, 1).map((c) => el('span', { class: 'tag' }, `parked: ${c.running.parked.reason}`)),
          reviewTags(item).map(([label, tone]) => el('span', { class: `tag ${tone}` }, label)),
          item.held && el('span', { class: 'tag warn', title: 'Auto-review leaves it alone until you press Release' }, 'auto-review on hold'),
          item.oldOrigin && el('span', { class: 'tag warn', title: `The project was renamed or moved. In ${item.clone} run: git remote set-url origin <new url>` }, 'origin uses old path'),
          !item.clone && el('span', { class: 'tag muted' }, 'no local clone'))),
      el('div', { class: 'acts' },
        buttons,
        canHold(item) && el('button', { type: 'button', class: 'btn sm ghost', title: item.held ? 'Let auto-review take it again (h)' : 'Keep auto-review away until you release it (h)', onclick: () => hold(item) }, item.held ? 'Release' : 'Hold'),
        item.kind === 'review' && el('button', { type: 'button', class: 'btn sm ghost', title: 'Hide until it changes (s)', onclick: () => snooze(item) }, item.snoozed ? 'Unsnooze' : 'Snooze'),
        el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', class: 'btn icon sm', title: 'Open in the browser', 'aria-label': 'Open in the browser' }, icon('external', 15))));
  }

  const redraw = deferWhilePressed(root, () => draw());

  function draw() {
    if (!state) return;
    const { snapshot, autoReview } = state;
    if (!snapshot) {
      chips.replaceChildren();
      synced.textContent = '';
      list.replaceChildren(el('p', { class: 'placeholder' }, 'Loading the inbox\u2026'));
      return;
    }
    const view = inboxView(snapshot, ui);
    if (ui.source && !view.chips.some((c) => c.source === ui.source)) ui.source = null;
    chips.replaceChildren(...view.chips.map((c) => el('button', {
      type: 'button', class: `pill${c.source === ui.source ? ' on' : ''}`, 'aria-pressed': String(c.source === ui.source), title: c.label, 'aria-label': `${c.label} ${c.count}`,
      onclick: () => { ui.source = ui.source === c.source ? null : c.source; draw(); },
    }, icon(c.source, 18), String(c.count))));
    synced.textContent = syncLabel(snapshot, Date.now());
    refresh.disabled = snapshot.refreshing;
    auto.textContent = autoReview?.enabled ? autoReviewLine(autoReview) : '';

    const sections = view.blocks.flatMap((b) => [
      ...(b.error ? [el('p', { class: 'source-error', role: 'alert' }, `${b.source === 'github' ? 'GitHub' : 'GitLab'}: ${b.error}`)] : []),
      ...b.sections.flatMap((s) => [
        el('h2', {}, s.heading, s.snoozed > 0 && [' ', el('button', {
          type: 'button', class: `pill${ui.showSnoozed ? ' on' : ''}`, 'aria-pressed': String(ui.showSnoozed), onclick: () => { ui.showSnoozed = !ui.showSnoozed; draw(); },
        }, `${s.snoozed} snoozed`)]),
        ...s.items.map(itemRow),
      ]),
    ]);
    rows = view.blocks.flatMap((b) => b.sections.flatMap((s) => s.items));
    drawBatch(snapshot.items);
    // Before the first answer from gh or glab there is nothing to match yet, which is not the same as nothing there.
    const loading = view.chips.length && snapshot.pending?.length > 0;
    const empty = !view.chips.length ? 'No source is enabled. Turn GitHub or GitLab on under Settings, Integrations.' : loading ? 'Loading the inbox\u2026'
      : ui.query.trim() ? 'Nothing matches.' : 'Nothing waits for you.';
    list.replaceChildren(...(view.blocks.some((b) => b.sections.length) ? sections : [...sections, el('p', { class: 'placeholder' }, empty)]));
  }

  return {
    update(next) {
      state = next;
      redraw();
    },
    // Clears the filters that could hide the item, then marks and scrolls to it.
    reveal(item) {
      Object.assign(ui, { source: null, query: '', showSnoozed: ui.showSnoozed || Boolean(item.snoozed), at: item.url });
      input.value = '';
      draw();
      list.querySelector('.at')?.scrollIntoView({ block: 'center' });
    },
    // Whether the key was one of the inbox's own.
    key(ev) {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return false;
      const item = rows.find((r) => r.url === ui.at);
      if (ev.key === '/') { input.focus(); input.select(); }
      else if (ev.key === 'j' || ev.key === 'ArrowDown') move(1);
      else if (ev.key === 'k' || ev.key === 'ArrowUp') move(-1);
      else if (ev.key === 'r') onRefresh();
      else if (!item) return false;
      else if (ev.key === 'o') window.open(item.url, '_blank', 'noopener,noreferrer');
      else if (ev.key === 's' && item.kind === 'review') snooze(item);
      else if (ev.key === 'h' && canHold(item)) hold(item);
      else if (ev.key === 'x') pick(item, !picked.has(item.url));
      // A focused button or link already answers Enter with a click.
      else if (ev.key === 'Enter' && !['BUTTON', 'A'].includes(ev.target.tagName)) choicesOf(item)[0]?.run();
      else return false;
      return true;
    },
  };
}
