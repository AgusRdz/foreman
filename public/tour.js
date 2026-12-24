import { el } from './dom.js';

const GAP = 12;

// Walks through steps of { target, title, text }, each pointing at one part of the page. It is a modal dialog, so no key
// reaches what is behind it.
export function startTour(dialog, steps) {
  const shown = steps.filter((s) => document.querySelector(s.target)?.offsetWidth);
  if (!shown.length) return;
  let at = 0;
  let marked = null;

  function place(target) {
    const spot = target.getBoundingClientRect();
    const box = dialog.getBoundingClientRect();
    const below = spot.bottom + GAP + box.height < innerHeight;
    const top = below ? spot.bottom + GAP : Math.max(GAP, Math.min(spot.top + GAP, innerHeight - box.height - GAP));
    dialog.style.top = `${top}px`;
    dialog.style.left = `${Math.max(GAP, Math.min(spot.left, innerWidth - box.width - GAP))}px`;
  }

  function show(i) {
    if (i >= shown.length) return dialog.close();
    at = Math.max(0, i);
    const step = shown[at];
    marked?.classList.remove('toured');
    marked = document.querySelector(step.target);
    marked.classList.add('toured');
    const next = el('button', { type: 'button', class: 'btn primary', onclick: () => show(at + 1) }, at === shown.length - 1 ? 'Done' : 'Next');
    dialog.replaceChildren(el('div', { class: 'modal' },
      el('h3', { id: 'tour-title' }, step.title),
      el('p', {}, step.text),
      el('footer', {}, el('span', { class: 'muted' }, `${at + 1} of ${shown.length}`), el('span', { class: 'spacer' }),
        el('button', { type: 'button', class: 'btn', disabled: at === 0, onclick: () => show(at - 1) }, 'Back'), next)));
    place(marked);
    return next.focus();
  }

  dialog.onkeydown = (ev) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
    if (step) show(at + step);
  };
  dialog.onclose = () => marked?.classList.remove('toured');
  dialog.showModal();
  show(0);
}
