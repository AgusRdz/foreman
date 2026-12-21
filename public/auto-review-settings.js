import { el } from './dom.js';
import { check, field, number, select, text } from './form.js';
import { reviewActions } from './model.js';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const WORKWEEK = { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' };

export function autoReviewSection(draft, render) {
  const a = draft.autoReview;
  const hours = a.activeHours;
  const time = (get, set) => text(get, set, { type: 'time' });
  return el('fieldset', {},
    el('legend', {}, 'Auto-review'),
    el('p', { class: 'muted' }, 'Starts the action below on each pull request waiting for your review that has a local clone, when it is not a draft and its CI has finished.'),
    check('Review automatically', () => a.enabled, (on) => { a.enabled = on; }),
    field('Action', select([['', 'Choose an action'], ...reviewActions(draft.actions).map((x) => [x.id, x.label || x.id])], a.action ?? '', (v) => { a.action = v || null; }),
      'Only actions that apply to a review kind are listed.'),
    el('div', { class: 'row' },
      field('At most this many at once', number(() => a.maxParallel, (v) => { a.maxParallel = v; }, { min: 1, max: 10 })),
      field('Rounds per pull request', number(() => a.maxRoundsPerPr, (v) => { a.maxRoundsPerPr = v; }, { min: 1, max: 20 }))),
    check('Review again when the author pushes after my review', () => a.rereviewOnPush, (on) => { a.rereviewOnPush = on; }),
    el('div', { class: 'row' },
      field('Pause at 5-hour usage (%)', number(() => a.usageMax5h, (v) => { a.usageMax5h = v; }, { min: 1, max: 100 }), 'Empty for no limit.'),
      field('Pause at 7-day usage (%)', number(() => a.usageMax7d, (v) => { a.usageMax7d = v; }, { min: 1, max: 100 }), 'Empty for no limit.')),
    check('Only during these hours', () => Boolean(hours), (on) => { a.activeHours = on ? structuredClone(WORKWEEK) : null; render(); }),
    hours && el('div', {},
      el('div', { class: 'row' }, DAYS.map(([day, label]) => check(label, () => hours.days.includes(day), (on) => {
        hours.days = on ? [...hours.days, day].sort((x, y) => x - y) : hours.days.filter((d) => d !== day);
      }))),
      el('div', { class: 'row' },
        field('From', time(() => hours.start, (v) => { hours.start = v; })),
        field('Until', time(() => hours.end, (v) => { hours.end = v; })))));
}
