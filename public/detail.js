import { deferWhilePressed, el } from './dom.js';
import { ageLabel } from './keys.js';
import { accountLabel, cardTitle, contextLine, contextTone, isLive, shownState, stateLabel, tokenDetail } from './model.js';

// The header card above the terminal. While the name is being edited a redraw would throw the typing away, so redraws
// wait until the edit ends.
export function createDetail(root, { onRename, onRestart, onKill, onDismiss, onPark, onUnpark, onEditEnd, isOnDesk, deskName, desks, onDeskAdd, onDeskRemove }) {
  // 'name' or 'park' while its text is being typed.
  let editing = null;
  let confirming = null;
  let last = null;

  const ask = (what) => () => { confirming = what; draw(); };
  const edit = (what) => () => {
    editing = what;
    draw();
    root.querySelector('.name-input').focus();
  };

  // What the card's buttons do, for the palette too.
  function commands() {
    const s = last.session;
    const park = isLive(s) ? [s.parked ? { label: 'Unpark', run: () => onUnpark(s) } : { label: 'Park', run: edit('park') }] : [];
    const rename = { label: 'Rename', run: edit('name') };
    if (s.external) return [rename, ...park];
    return [
      rename,
      isOnDesk(s.id)
        ? { label: `Remove from ${deskName()}`, run: () => onDeskRemove(s) }
        : { label: 'Add to desktop', run: desks().length > 1 ? ask('desk') : () => onDeskAdd(s, desks()[0].id) },
      ...park,
      ...(isLive(s)
        ? [{ label: 'Restart', run: ask('restart') }, { label: 'Kill', run: ask('kill') }]
        : [{ label: 'Resume', run: () => onRestart(s) }, { label: 'Dismiss', run: () => onDismiss(s) }]),
    ];
  }

  const redraw = deferWhilePressed(root, () => { if (last && !editing) draw(); });

  function draw() {
    const { session: s, actions, accounts, tokens, since } = last;
    const account = accountLabel(s, accounts);
    const live = isLive(s);
    const t = live ? tokens[s.id] : undefined;
    const name = cardTitle(s, actions);

    const finish = (save) => {
      const value = input?.value;
      const done = editing === 'park' ? onPark : onRename;
      editing = null;
      if (save) done(s, value);
      draw();
      onEditEnd();
    };
    const input = editing && el('input', {
      class: 'name-input', ...(editing === 'park'
        ? { maxLength: 200, placeholder: 'What is it waiting on?', 'aria-label': 'Reason to park' }
        : { value: s.name ?? '', maxLength: 80, placeholder: name, 'aria-label': 'Session name' }),
      onkeydown: (ev) => {
        if (ev.key === 'Enter') finish(true);
        if (ev.key === 'Escape') finish(false);
      },
    });

    const button = (label, onclick) => el('button', { type: 'button', class: 'btn ghost sm', onclick }, label);
    const answer = (run) => () => { confirming = null; draw(); run?.(s); };
    if (!live) confirming = null;
    const buttons = {
      kill: () => ['Stop this session?', button('Kill', answer(onKill)), button('Cancel', answer())],
      restart: () => ['Stop it and resume the conversation?', button('Restart', answer(onRestart)), button('Cancel', answer())],
      desk: () => ['Add to', ...desks().map((d) => button(d.name, answer((x) => onDeskAdd(x, d.id)))), button('Cancel', answer())],
    }[confirming]?.() ?? commands().map((c) => button(c.label, c.run));

    root.className = `card${s.state === 'waiting' ? ' waiting' : ''}`;
    root.replaceChildren(
      el('div', { class: 'head' },
        input || el('span', { class: 'name' }, name),
        el('span', { class: 'spacer' }),
        el('span', { class: `state ${shownState(s)}` }, el('span', { class: `dot ${shownState(s)}` }), stateLabel(s)),
        editing
          ? [el('button', { type: 'button', class: 'btn ghost sm', onclick: () => finish(true) }, editing === 'park' ? 'Park' : 'Save'), el('button', { type: 'button', class: 'btn ghost sm', onclick: () => finish(false) }, 'Cancel')]
          : buttons),
      ...[
        el('p', { class: 'sub mono' }, s.actualCwd ?? s.cwd),
        account && el('p', { class: 'sub plain' }, `Claude account: ${account}`),
        s.external && el('p', { class: 'sub plain' }, 'Started outside foreman: its terminal is the one where you opened it.'),
        t && el('p', { class: `sub ${contextTone(t)}`, title: tokenDetail(t) }, contextLine(t)),
        el('p', { class: 'sub plain', title: since.title }, since.text),
        s.parked && el('p', { class: 'sub plain' }, el('strong', {}, 'Parked: '), `${s.parked.reason} (${ageLabel(s.parked.at)})`),
        s.state === 'waiting' && el('p', { class: 'sub asks' }, el('strong', {}, 'Asks: '), `${s.asks ?? 'your answer in the terminal'} (${ageLabel(s.waitingSince)})`),
        s.lastPrompt && el('p', { class: 'sub last-prompt', title: s.lastPrompt }, el('strong', {}, 'Your last prompt: '), s.lastPrompt),
      ].filter(Boolean));
  }

  return {
    commands,
    render(session, actions, tokens, since, accounts) {
      if (last?.session.id !== session.id) {
        editing = null;
        confirming = null;
      }
      last = { session, actions, accounts, tokens, since };
      if (!editing) redraw();
    },
  };
}
