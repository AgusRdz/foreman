import { el } from './dom.js';
import { ageLabel } from './keys.js';
import { cardTitle, contextLine, isLive, tokenDetail } from './model.js';

// The header card above the terminal. While the name is being edited a redraw would throw the typing away, so redraws
// wait until the edit ends.
export function createDetail(root, { onRename, onRestart, onKill, onDismiss }) {
  let editing = false;
  let confirming = null;
  let last = null;

  const ask = (what) => () => { confirming = what; draw(); };
  function rename() {
    editing = true;
    draw();
    root.querySelector('.name-input').focus();
  }

  // What the card's buttons do, for the palette too.
  function commands() {
    const s = last.session;
    return [
      { label: 'Rename', run: rename },
      ...(isLive(s)
        ? [{ label: 'Restart', run: ask('restart') }, { label: 'Kill', run: ask('kill') }]
        : [{ label: 'Resume', run: () => onRestart(s) }, { label: 'Dismiss', run: () => onDismiss(s) }]),
    ];
  }

  function draw() {
    const { session: s, actions, tokens } = last;
    const live = isLive(s);
    const t = live ? tokens[s.id] : undefined;
    const name = cardTitle(s, actions);

    const finish = (save) => {
      const value = input?.value;
      editing = false;
      if (save) onRename(s, value);
      draw();
    };
    const input = editing && el('input', {
      class: 'name-input', value: s.name ?? '', maxLength: 80, placeholder: name, 'aria-label': 'Session name',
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
    }[confirming]?.() ?? commands().filter((c) => c.label !== 'Rename').map((c) => button(c.label, c.run));

    root.className = `card${s.state === 'waiting' ? ' waiting' : ''}`;
    root.replaceChildren(
      el('div', { class: 'head' },
        input || el('span', { class: 'name' }, name),
        el('span', { class: 'spacer' }),
        el('span', { class: `state ${s.state}` }, el('span', { class: `dot ${s.state}` }), s.state),
        editing
          ? [el('button', { type: 'button', class: 'btn ghost sm', onclick: () => finish(true) }, 'Save'), el('button', { type: 'button', class: 'btn ghost sm', onclick: () => finish(false) }, 'Cancel')]
          : el('button', { type: 'button', class: 'btn ghost sm', onclick: rename }, 'Rename'),
        buttons),
      ...[
        el('p', { class: 'sub mono' }, s.actualCwd ?? s.cwd),
        t && el('p', { class: 'sub', title: tokenDetail(t) }, contextLine(t)),
        s.state === 'waiting' && el('p', { class: 'sub asks' }, el('strong', {}, 'Asks: '), `${s.asks ?? 'your answer in the terminal'} \u00b7 ${ageLabel(s.waitingSince)}`),
        s.lastPrompt && el('p', { class: 'sub last-prompt', title: s.lastPrompt }, el('strong', {}, 'Your last prompt: '), s.lastPrompt),
      ].filter(Boolean));
  }

  return {
    commands,
    render(session, actions, tokens) {
      if (last?.session.id !== session.id) {
        editing = false;
        confirming = null;
      }
      last = { session, actions, tokens };
      if (!editing) draw();
    },
  };
}
