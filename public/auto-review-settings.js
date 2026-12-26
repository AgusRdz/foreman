import { el } from './dom.js';
import { activeHours, check, field, number, panel, select } from './form.js';
import { reviewActions } from './model.js';

export function autoReviewSection(draft, render) {
  const a = draft.autoReview;
  return panel('Auto-review', 'Starts the action below on each pull request waiting for your review or assigned to you that has a local clone, when it is not a draft and its CI has finished.',
    check('Review automatically', () => a.enabled, (on) => { a.enabled = on; }),
    field('Action', select([['', 'Choose an action'], ...reviewActions(draft.actions).map((x) => [x.id, x.label || x.id])], a.action ?? '', (v) => { a.action = v || null; }),
      'Only actions that apply to a review kind are listed.'),
    el('div', { class: 'row' },
      field('At most this many at once', number(() => a.maxParallel, (v) => { a.maxParallel = v; }, { min: 1, max: 10 })),
      field('Rounds per pull request', number(() => a.maxRoundsPerPr, (v) => { a.maxRoundsPerPr = v; }, { min: 1, max: 20 }))),
    check('Review again when the author pushes after my review', () => a.rereviewOnPush, (on) => { a.rereviewOnPush = on; }),
    field('Close a review this many minutes after it posted its result', number(() => a.closeFinished, (v) => { a.closeFinished = v; }, { min: 0, max: 1440 }),
      'Empty leaves it open. Your review skill has to tell foreman when it has posted: the wiki\u2019s Auto-review page has the lines to add. One that waits for you, or that you wrote to afterwards, stays open.'),
    el('div', { class: 'row' },
      field('Pause at 5-hour usage (%)', number(() => a.usageMax5h, (v) => { a.usageMax5h = v; }, { min: 1, max: 100 }), 'Empty for no limit.'),
      field('Pause at 7-day usage (%)', number(() => a.usageMax7d, (v) => { a.usageMax7d = v; }, { min: 1, max: 100 }), 'Empty for no limit.')),
    activeHours({ title: 'When to review', always: 'Always, also with the screen locked', during: 'Only during these hours' }, a, render));
}
