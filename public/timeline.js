import { api } from './api.js';
import { deferWhilePressed, el } from './dom.js';
import { icon } from './icons.js';
import { dayLabel, timelineAxis, timelineRows } from './model.js';

const RELOAD_MS = 2000;
// The part of the axis the name of an hour takes: one closer than that to the end would be cut.
const HOUR_ROOM = 0.07;
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// What each session did on a day: when it worked and waited, its commits and test runs, and the steps in words.
export function createTimeline(root, { onOpen }) {
  let state = null;
  let data = null;
  let problem = null;
  let day = null;
  let asked = 0;
  let due = null;
  // The state each session was in when the steps were read. One that changed since is drawn as it was until they are read
  // again, or what it was doing would seem to have stopped at its last step.
  let states = new Map();
  // The sessions whose steps are open, across redraws.
  const open = new Set();

  const days = el('div', { class: 'chips', role: 'group', 'aria-label': 'Day' });
  const refresh = el('button', { type: 'button', class: 'btn icon', title: 'Refresh now', 'aria-label': 'Refresh now', onclick: () => load() }, icon('refresh'));
  const list = el('div', { class: 'timeline' });
  root.append(el('div', { class: 'bar' }, days, el('span', { class: 'spacer' }), refresh), list);

  async function load() {
    asked += 1;
    const mine = asked;
    clearTimeout(due);
    due = null;
    // Taken before asking: a change that comes meanwhile may not be in the answer.
    const then = new Map((state?.sessions ?? []).map((s) => [s.id, s.state]));
    try {
      const next = await api('GET', `/api/timeline${day ? `?day=${day}` : ''}`);
      if (mine !== asked) return;
      data = next;
      states = then;
      problem = null;
    } catch (err) {
      if (mine !== asked) return;
      // Fewer days are kept now, or it was the oldest and midnight passed.
      if (err.status === 404 && day) return pick(null);
      problem = err.message;
    }
    redraw();
  }

  // Null is today, so a page left open goes on to the next day.
  function pick(next) {
    day = next;
    data = data && { ...data, day: next ?? data.today, steps: [], carried: [] };
    load();
  }

  function row(r, { from, to }) {
    const place = (ms) => `${(((Math.min(to, Math.max(from, ms)) - from) / (to - from)) * 100).toFixed(2)}%`;
    const width = (span) => `${((Math.max(0, span.to - span.from) / (to - from)) * 100).toFixed(2)}%`;
    const name = el('span', { class: 'name' }, r.title);
    const steps = el('details', { class: 'timeline-steps', open: open.has(r.id), ontoggle: (ev) => (ev.target.open ? open.add(r.id) : open.delete(r.id)) },
      el('summary', { 'data-at': `steps:${r.id}` }, r.summary),
      el('ol', {}, r.steps.map((s) => el('li', {}, el('time', { class: 'muted' }, clock(s.at)), ` ${s.text}`))));
    return el('article', { class: 'timeline-row', 'aria-label': r.title },
      el('div', { class: 'who' },
        r.listed ? el('button', { type: 'button', class: 'link', 'data-at': `session:${r.id}`, title: 'Open the session', onclick: () => onOpen(r.id) }, name) : name,
        el('span', { class: 'tag' }, r.repo), !r.listed && el('span', { class: 'tag' }, 'dismissed')),
      // Said in words by the steps.
      el('div', { class: 'track', 'aria-hidden': 'true' },
        r.spans.map((s) => el('span', { class: `span ${s.kind}`, style: `left:${place(s.from)};width:${width(s)}`, title: `${s.kind === 'waiting' ? 'Waited for you' : 'Worked'}, ${clock(s.from)} to ${clock(s.to)}` })),
        r.marks.map((m) => el('span', { class: `mark ${m.tone}`, style: `left:${place(m.at)}`, title: `${clock(m.at)} ${m.text}` }))),
      steps);
  }

  function draw() {
    if (!state) return;
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset.at : null;
    const shown = data?.day;
    days.replaceChildren(...(data?.days ?? []).map((d) => el('button', { type: 'button', class: `pill${d === shown ? ' on' : ''}`, 'aria-pressed': String(d === shown), 'data-at': `day:${d}`, onclick: () => pick(d === data.today ? null : d) }, dayLabel(d, data.today))));
    const now = Date.now();
    const rows = data ? timelineRows(data, state.sessions.map((s) => ({ ...s, state: states.get(s.id) ?? s.state })), now) : [];
    const axis = rows.length ? timelineAxis(rows, data.day === data.today ? now : null) : null;
    list.replaceChildren(
      ...(problem ? [el('p', { class: 'source-error', role: 'alert' }, problem)] : []),
      ...(axis ? [
        el('div', { class: 'timeline-hours', 'aria-hidden': 'true' }, axis.hours.filter((h) => axis.to - h > (axis.to - axis.from) * HOUR_ROOM).map((h) => el('span', { style: `left:${(((h - axis.from) / (axis.to - axis.from)) * 100).toFixed(2)}%` }, clock(h)))),
        ...rows.map((r) => row(r, axis)),
        el('p', { class: 'muted timeline-key' }, el('span', { class: 'span working' }), 'worked', el('span', { class: 'span waiting' }), 'waited for you', el('span', { class: 'mark diamond' }), 'commit', el('span', { class: 'mark good' }), 'tests passed', el('span', { class: 'mark bad' }), 'tests failed or a turn stopped short'),
      ] : problem ? [] : [el('p', { class: 'placeholder' }, data ? 'Nothing happened yet. Each step of a session shows here.' : 'Reading the day\u2026')]));
    // A row drawn again keeps the keyboard.
    if (focused) root.querySelector(`[data-at="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  const redraw = deferWhilePressed(root, draw);
  // Read again, once for all the changes that come together.
  const soon = () => { due ??= setTimeout(load, RELOAD_MS); };

  return {
    load,
    // Null while it is not on screen: it draws when it is.
    update(next) {
      state = next;
      if (!state) return;
      // Left open past midnight, today is another day.
      if (data && day === null && new Date().toDateString() !== new Date(`${data.today}T12:00:00`).toDateString()) soon();
      redraw();
    },
    // Sessions changed, which only today shows.
    changed() {
      if (state && day === null) soon();
    },
  };
}
