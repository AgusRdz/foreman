import { deferWhilePressed, el } from './dom.js';
import { ageLabel, withKeys } from './keys.js';
import { accountLabel, boardColumns, cardTitle, contextPercent, contextTone, lastActivityAt, repoName, shownState, stateLabel, tokenDetail } from './model.js';

const STEPS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

// Every live session as a card in the column of its state, where it goes by itself as that changes.
export function createBoard(root, { onOpen }) {
  let state = null;
  const foot = el('p', { class: 'muted' });
  const columns = new Map();
  const grid = el('div', { class: 'board-columns' });
  root.append(grid, foot);

  // The columns stay, so each keeps its scroll; only its cards are drawn again.
  function columnOf({ id, label }) {
    if (!columns.has(id)) {
      const parts = { count: el('span', { class: 'count' }), cards: el('div', { class: 'board-cards' }) };
      parts.node = el('section', { class: 'board-column', 'aria-label': label }, el('h2', {}, el('span', { class: `dot ${id}`, 'aria-hidden': 'true' }), label, parts.count), parts.cards);
      columns.set(id, parts);
      grid.append(parts.node);
    }
    return columns.get(id);
  }

  function card(s) {
    const { actions, accounts, tokens, order } = state;
    const position = order.indexOf(s.id);
    const percent = contextPercent(tokens[s.id]);
    const account = accountLabel(s, accounts);
    const says = s.parked ? `parked: ${s.parked.reason}` : s.state === 'waiting' ? s.asks && `asks: ${s.asks}` : stateLabel(s) !== shownState(s) && stateLabel(s);
    return el('button', { type: 'button', class: `board-card ${s.parked ? 'parked' : s.state}`, title: s.cwd, 'data-id': s.id, onclick: () => onOpen(s.id) },
      el('span', { class: 'title' }, el('span', { class: 'name' }, cardTitle(s, actions)), position < 9 && el('span', { class: 'pos' }, withKeys(`Alt+${position + 1}`))),
      says && el('span', { class: 'says' }, says),
      el('span', { class: 'sub' },
        el('span', { class: 'repo' }, repoName(s)),
        account && el('span', { class: 'account', title: 'Claude account' }, account),
        el('span', {}, ageLabel(s.parked?.at ?? lastActivityAt(s))),
        percent && el('span', { class: `ctx ${contextTone(tokens[s.id])}`, title: tokenDetail(tokens[s.id]) }, percent)));
  }

  function draw() {
    if (!state) return;
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    for (const column of boardColumns(state.sessions)) {
      const { count, cards } = columnOf(column);
      count.textContent = String(column.sessions.length);
      cards.replaceChildren(...(column.sessions.length ? column.sessions.map(card) : [el('p', { class: 'muted' }, column.empty)]));
    }
    const ended = state.sessions.filter((s) => s.state === 'ended').length;
    foot.textContent = ended ? `${ended === 1 ? 'One ended session is' : `${ended} ended sessions are`} in the list of any other view.` : '';
    // A card drawn again, in its column or in the next one, keeps the keyboard.
    if (focused) root.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  const redraw = deferWhilePressed(root, draw);

  return {
    // Null while it is not on screen: it draws when it is.
    update(next) {
      state = next;
      if (state) redraw();
    },
    // The arrows go from card to card; with none in focus they start at the first one. Whether the key was one of these.
    key(ev) {
      const step = STEPS[ev.key];
      if (!step || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return false;
      const filled = [...grid.children].map((c) => [...c.querySelectorAll('.board-card')]).filter((cards) => cards.length);
      if (!filled.length) return false;
      const x = filled.findIndex((cards) => cards.includes(document.activeElement));
      if (x < 0) {
        filled[0][0].focus();
        return true;
      }
      const to = filled[Math.min(filled.length - 1, Math.max(0, x + step[0]))];
      const y = filled[x].indexOf(document.activeElement) + step[1];
      to[Math.min(to.length - 1, Math.max(0, y))].focus();
      return true;
    },
  };
}
