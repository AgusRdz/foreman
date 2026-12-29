import { deferWhilePressed, el } from './dom.js';
import { icon } from './icons.js';
import { ageLabel, withKeys } from './keys.js';
import { accountFilters, accountLabel, cardTitle, contextPercent, contextTone, deskSections, filterByAccount, filterSessions, groupByWorkspace, groupState, isStale, lastActivityAt, launchKinds, repoName, shownState, splitSessions, stateLabel, tokenDetail, workspaceOf } from './model.js';

const SHORTCUTS = 9;

// The cards in the order they are listed, which is also the order Alt+1..9 count in.
export function listedSessions(sessions, kind) {
  const { live, parked, ended } = splitSessions(filterSessions(sessions, kind));
  return { live, parked, ended, all: [...live, ...parked, ...ended] };
}

// The card whose name is being typed. Redraws wait until it is done, or they would throw the typing away.
let editing = null;
let latest = null;

// The repositories whose group is folded, by folder, kept in this browser.
const FOLDED_KEY = 'foreman.folded-groups';
let foldedSet = null;
function foldedGroups() {
  if (!foldedSet) {
    try {
      foldedSet = new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]'));
    } catch {
      foldedSet = new Set();
    }
  }
  return foldedSet;
}
const saveFolded = () => localStorage.setItem(FOLDED_KEY, JSON.stringify([...foldedGroups()]));

// The folded group opened for the session selected in it, until another is selected or its heading folds it again.
let peeked = null;
let lastSelected = null;
function peekAtSelected(sessions, selectedId) {
  if (selectedId === lastSelected) return;
  const selected = sessions.find((s) => s.id === selectedId);
  // One just started may be selected before it is listed.
  if (selectedId && !selected) return;
  lastSelected = selectedId;
  peeked = selected ? workspaceOf(selected) : null;
}
const isOpen = (folder) => !foldedGroups().has(folder) || peeked === folder;
function toggleGroup(folder) {
  if (isOpen(folder)) foldedGroups().add(folder);
  else foldedGroups().delete(folder);
  if (peeked === folder) peeked = null;
  saveFolded();
}

// On a desktop only its own section is open, whatever was opened by hand on the one before.
let flipped = new Set();
let flippedOn = null;
const isSectionOpen = ({ key, current }) => current !== flipped.has(key);
function toggleSection(key) {
  if (!flipped.delete(key)) flipped.add(key);
}

// A group's heading is made once and only its parts change. Every hook redraws the list, and a heading replaced under
// the pointer would lose its click. It folds on the press, which a redraw cannot get between; Enter and Space, which
// click with no press, still work.
const heads = new Map();
function headFor(key, onToggle, title = key) {
  if (heads.has(key)) return heads.get(key);
  const toggle = () => { onToggle(key); draw(); };
  const parts = { dot: el('span', { class: 'dot' }), label: el('span'), news: el('span', { class: 'news', title: 'Something new since you last looked' }), count: el('span', { class: 'count' }) };
  const node = el('button', {
    // The key keeps two desktops of the same name apart when the list is patched.
    type: 'button', class: 'group-head', title, 'data-key': key,
    onpointerdown: (ev) => { if (ev.button === 0) toggle(); },
    onclick: (ev) => { if (ev.detail === 0) toggle(); },
  }, icon('chevron', 16), parts.dot, el('span', { class: 'name' }, parts.label, parts.news), parts.count);
  const head = { node, ...parts };
  heads.set(key, head);
  return head;
}

// Puts nodes in root while touching as little as it can: a child that looks the same as the one meant for its place
// stays, and so does any node that is already there. Moving or replacing a node takes the focus and the click from it.
function patch(root, nodes) {
  const meant = nodes.map((node, i) => {
    const old = root.children[i];
    return old && old !== node && !nodes.includes(old) && old.outerHTML === node.outerHTML ? old : node;
  });
  for (const child of [...root.children]) if (!meant.includes(child)) child.remove();
  meant.forEach((node, i) => { if (root.children[i] !== node) root.insertBefore(node, root.children[i] ?? null); });
}

function nameInput(s, title) {
  const finish = (save) => {
    if (editing !== s.id) return;
    editing = null;
    if (save) latest.props.onRename(s, input.value);
    draw();
    if (save !== null) latest.props.onEditEnd();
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

function card(s, { position, actions, accounts, tokens, selected, news, onSelect, extra }) {
  const title = cardTitle(s, actions);
  const percent = contextPercent(tokens[s.id]);
  const account = accountLabel(s, accounts);
  return el('div', {
    class: `session ${s.state}${selected ? ' selected' : ''}${extra}`, tabIndex: 0, role: 'button', title: `${s.cwd}\nF2 to rename`, 'data-id': s.id,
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
  el('span', { class: `dot ${shownState(s)}`, title: shownState(s) }),
  el('div', { class: 'body' },
    el('div', { class: 'title' }, editing === s.id ? nameInput(s, title) : el('span', { class: 'name' }, title, news && el('span', { class: 'news', title: 'Something new since you last looked', role: 'img', 'aria-label': 'new activity' })), position < SHORTCUTS && el('span', { class: 'pos' }, withKeys(`Alt+${position + 1}`))),
    el('div', { class: 'sub' },
      ...(s.parked
        ? [el('span', { class: 'repo', title: s.parked.reason }, s.parked.reason), el('span', {}, `parked ${ageLabel(s.parked.at)}`), isStale(s.parked.at) && el('span', { class: 'tag' }, 'stale')]
        : [el('span', { class: 'repo' }, repoName(s)), el('span', {}, stateLabel(s)), el('span', {}, ageLabel(lastActivityAt(s)))]),
      account && el('span', { class: `account${s.account ? ' other' : ''}`, title: 'Claude account' }, account),
      percent && el('span', { class: `ctx ${contextTone(tokens[s.id])}`, title: tokenDetail(tokens[s.id]) }, percent))),
  position < SHORTCUTS && el('span', { class: 'rail-pos' }, String(position + 1)));
}

let redraw = null;
export function renderSessions(roots, props) {
  latest = { roots, props };
  redraw ??= deferWhilePressed(roots.cardsRoot.parentElement, () => { if (!editing) draw(); });
  if (!editing) redraw();
}

function draw() {
  const { roots: { accountsRoot, kindsRoot, cardsRoot }, props: { sessions: every, actions, accounts, tokens, selectedId, account, kind, desks, hasNews, onAccount, onKind, onSelect } } = latest;
  const sessions = filterByAccount(every, account, accounts);
  if (editing && !sessions.some((s) => s.id === editing)) editing = null;
  patch(accountsRoot, accountFilters(every, accounts).map((a) => el('button', { type: 'button', class: `pill${a.id === account ? ' on' : ''}`, 'aria-pressed': String(a.id === account), onclick: () => onAccount(a.id) }, `${a.label} ${a.count}`)));
  const kinds = launchKinds(sessions, actions);
  // With one kind of session, All and that kind are the same list: no chips.
  patch(kindsRoot, kinds.length > 2 ? kinds.map((k) => el('button', { type: 'button', class: `pill${k.id === kind ? ' on' : ''}`, onclick: () => onKind(k.id) }, `${k.label} ${k.count}`)) : []);
  peekAtSelected(sessions, selectedId);
  const { live, parked, ended, all } = listedSessions(sessions, kind);
  const news = (s) => s.id !== selectedId && hasNews(s);
  const drawCard = (s, extra = '') => card(s, { position: all.indexOf(s), actions, accounts, tokens, selected: s.id === selectedId, news: news(s), onSelect, extra });
  const drawUnder = (head, label, group, open, kept = '') => {
    head.node.setAttribute('aria-expanded', String(open));
    // One parked asks for nothing until it is back.
    const awake = group.filter((s) => !s.parked);
    const state = group.length && group.every((s) => s.state === 'ended') ? 'ended' : groupState(awake);
    head.dot.className = `dot ${state}`;
    head.dot.title = state;
    head.label.textContent = label;
    head.news.hidden = open || !group.some(news);
    head.count.textContent = String(group.length);
    // The dot says it in color only; the heading says it in words to a screen reader.
    const waiting = awake.filter((s) => s.state === 'waiting').length;
    const doing = waiting ? `${waiting === 1 ? 'one waits' : `${waiting} wait`} for you` : state === 'working' ? 'working' : state;
    head.node.setAttribute('aria-label', `${label}, ${group.length === 1 ? '1 session' : `${group.length} sessions`}${group.length ? `, ${doing}` : ''}${head.news.hidden ? '' : ', new activity'}`);
    return [
      head.node,
      ...group.map((s) => drawCard(s, `${open ? ' in-group' : ' in-group folded'}${kept}`)),
    ];
  };
  // A repository with one live session needs no heading. A folded one opens when a session in it is selected.
  const drawGroup = ([folder, group]) => (group.length < 2 ? group.map((s) => drawCard(s))
    : drawUnder(headFor(folder, toggleGroup), repoName({ cwd: folder }), group, isOpen(folder)));
  const here = desks?.find((d) => d.current).id ?? null;
  if (here !== flippedOn) {
    flippedOn = here;
    flipped = new Set();
  }
  const drawSection = (section) => {
    const head = headFor(section.key, toggleSection, '');
    head.node.classList.toggle('on-screen', section.current);
    return drawUnder(head, section.label, section.sessions, isSectionOpen(section), section.current ? '' : ' elsewhere');
  };
  const nodes = desks && sessions.length ? deskSections(all, desks).flatMap(drawSection) : [
    ...(all.length ? [] : [el('div', { class: 'empty' }, sessions.length ? 'No session of this kind.' : 'No sessions yet. Start one from the Inbox or with +.')]),
    ...[...groupByWorkspace(live)].flatMap(drawGroup),
    ...(parked.length ? [el('div', { class: 'divider' }, 'Parked'), ...parked.map((s) => drawCard(s))] : []),
    ...(ended.length ? [el('div', { class: 'divider' }, 'Ended'), ...ended.map((s) => drawCard(s))] : []),
  ];
  patch(cardsRoot, nodes);
}
