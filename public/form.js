import { el } from './dom.js';
import { EFFORTS, MODELS, OTHER_MODEL, PERMISSION_MODES, accountChoices, clockChoices, modelChoice, otherModelProblem } from './model.js';

// A titled block of a settings page.
export const panel = (title, hint, ...children) => el('section', { class: 'panel' }, el('h2', {}, title), hint && el('p', { class: 'muted' }, hint), children);

export const field = (label, control, hint) => el('label', { class: 'field' }, label, control, ...(Array.isArray(hint) ? hint : [hint && el('small', {}, hint)]));

export const text = (get, set, props = {}) => el('input', { type: 'text', value: get() ?? '', spellcheck: false, autocomplete: 'off', oninput: (ev) => set(ev.target.value), ...props });

export const check = (label, get, set) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: get(), onchange: (ev) => set(ev.target.checked) }), label);

// An empty box is null, which every limit in the settings reads as "none".
export const number = (get, set, props = {}) => el('input', {
  type: 'number', value: get() ?? '', oninput: (ev) => set(ev.target.value === '' ? null : Number(ev.target.value)), ...props,
});

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const WORKWEEK = { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' };

// The choice between always and holder.activeHours, with the days and times under it.
export function activeHours({ title, always, during, hint }, holder, render) {
  const hours = holder.activeHours;
  const time = (name) => select(clockChoices(hours[name]), hours[name], (v) => { hours[name] = v; });
  const choice = (label, chosen, value) => el('label', { class: 'check' }, el('input', { type: 'radio', name: title, checked: chosen, onchange: () => { holder.activeHours = value; render(); } }), label);
  return el('fieldset', {},
    el('legend', {}, title),
    choice(always, !hours, null),
    choice(during, Boolean(hours), structuredClone(WORKWEEK)),
    hours && el('div', {},
      el('div', { class: 'row' }, DAYS.map(([day, name]) => check(name, () => hours.days.includes(day), (on) => {
        hours.days = on ? [...hours.days, day].sort((x, y) => x - y) : hours.days.filter((d) => d !== day);
      }))),
      el('div', { class: 'row' }, field('From', time('start')), field('Until', time('end')))),
    hint && el('p', { class: 'muted' }, hint));
}

// Options are [value, label] pairs; the current value is marked selected, since a select's value cannot be set before its options exist.
export const select = (options, current, set, props = {}) => el('select', { onchange: (ev) => set(ev.target.value), ...props },
  options.map(([value, label]) => el('option', { value, selected: value === current }, label)));

// The model, effort and permission mode of holder, each empty for claude's own default, and its account when there are any
// to choose from; dir is where the launch goes, when that is known.
export function launchOptionFields(holder, changed = () => {}, accounts = [], dir = null) {
  const set = (name) => (value) => { holder[name] = value; changed(); };
  const choice = (name, values) => select([['', 'Default'], ...values.map((v) => [v, v])], holder[name] ?? '', set(name));
  const shown = modelChoice(holder.model);
  const validate = (picked) => other.setCustomValidity(otherModelProblem(picked, other.value));
  const other = text(() => (shown === OTHER_MODEL ? holder.model : ''), (value) => { validate(OTHER_MODEL); set('model')(value); }, {
    hidden: shown !== OTHER_MODEL, placeholder: 'Full model name', 'aria-label': 'Model name', maxLength: 128,
    // The browser cannot point at a box inside closed Options, and would refuse the form without a word.
    oninvalid: () => { const options = other.closest('details'); if (options) options.open = true; },
  });
  const model = select([['', 'Default'], ...MODELS.map((m) => [m, m]), [OTHER_MODEL, 'Other\u2026']], shown, (value) => {
    other.hidden = value !== OTHER_MODEL;
    validate(value);
    set('model')(other.hidden ? value : other.value);
    if (!other.hidden) other.focus();
  });
  return el('div', { class: 'row' },
    field('Model', [model, other]),
    field('Effort', choice('effort', EFFORTS)),
    field('Permission mode', choice('permissionMode', PERMISSION_MODES)),
    (accounts.length > 0 || holder.account) && field('Account', select(accountChoices(accounts, holder.account, dir), holder.account ?? '', set('account'), { class: 'account-choice' })));
}
