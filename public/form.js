import { el } from './dom.js';

// A titled block of a settings page.
export const panel = (title, hint, ...children) => el('section', { class: 'panel' }, el('h3', {}, title), hint && el('p', { class: 'muted' }, hint), children);

export const field = (label, control, hint) => el('label', { class: 'field' }, label, control, hint && el('small', {}, hint));

export const text = (get, set, props = {}) => el('input', { type: 'text', value: get() ?? '', spellcheck: false, autocomplete: 'off', oninput: (ev) => set(ev.target.value), ...props });

export const check = (label, get, set) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: get(), onchange: (ev) => set(ev.target.checked) }), label);

// An empty box is null, which every limit in the settings reads as "none".
export const number = (get, set, props = {}) => el('input', {
  type: 'number', value: get() ?? '', oninput: (ev) => set(ev.target.value === '' ? null : Number(ev.target.value)), ...props,
});

// Options are [value, label] pairs; the current value is marked selected, since a select's value cannot be set before its options exist.
export const select = (options, current, set, props = {}) => el('select', { onchange: (ev) => set(ev.target.value), ...props },
  options.map(([value, label]) => el('option', { value, selected: value === current }, label)));
