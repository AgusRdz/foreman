import { el } from './dom.js';
import { cardTitle, contextLine, isLive, tokenDetail } from './model.js';

// The header card above the terminal. While the name is being edited a redraw would throw the typing away, so redraws
// wait until the edit ends.
export function createDetail(root, { onRename, onRestart, onKill }) {
  let editing = false;
  let last = null;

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

    root.className = `card${s.state === 'waiting' ? ' waiting' : ''}`;
    root.replaceChildren(
      el('div', { class: 'head' },
        input || el('span', { class: 'name' }, name),
        el('span', { class: 'spacer' }),
        el('span', { class: `state ${s.state}` }, el('span', { class: `dot ${s.state}` }), s.state),
        editing
          ? [el('button', { type: 'button', class: 'btn ghost sm', onclick: () => finish(true) }, 'Save'), el('button', { type: 'button', class: 'btn ghost sm', onclick: () => finish(false) }, 'Cancel')]
          : el('button', { type: 'button', class: 'btn ghost sm', onclick: () => { editing = true; draw(); root.querySelector('.name-input').focus(); } }, 'Rename'),
        el('button', { type: 'button', class: 'btn ghost sm', onclick: () => onRestart(s) }, live ? 'Restart' : 'Resume'),
        live && el('button', { type: 'button', class: 'btn ghost sm', onclick: () => onKill(s) }, 'Kill')),
      ...[
        el('p', { class: 'sub mono' }, s.actualCwd ?? s.cwd),
        t && el('p', { class: 'sub', title: tokenDetail(t) }, contextLine(t)),
        s.lastPrompt && el('p', { class: 'sub last-prompt', title: s.lastPrompt }, el('strong', {}, 'Your last prompt: '), s.lastPrompt),
      ].filter(Boolean));
  }

  return {
    render(session, actions, tokens) {
      if (!editing || last?.session.id !== session.id) editing = false;
      last = { session, actions, tokens };
      if (!editing) draw();
    },
  };
}
