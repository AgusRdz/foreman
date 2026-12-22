import { cleanItemFields } from './inbox/item.js';

const PLACEHOLDER = /\{(\w+)\}/g;
const KEY = /^\d{1,9}$/;
const WORKTREE_MAX = 60;

const fail = (message) => Object.assign(new Error(message), { status: 400 });

export const placeholdersOf = (template) => [...template.matchAll(PLACEHOLDER)].map((m) => m[1]);

// The actions auto-review may run on a pull request someone asked me to review.
export const isReviewAction = (action) => action.appliesTo.some((kind) => kind.endsWith('-review'));

// One pass, so a value that happens to contain "{url}" is not expanded again.
export function renderPrompt(template, values) {
  return template.replace(PLACEHOLDER, (_, name) => {
    if (typeof values[name] !== 'string') throw fail(`the prompt uses {${name}}, which this launch has no value for`);
    return values[name];
  });
}

export const worktreeName = (action, suffix) => `${action}-${suffix}`
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+/, '')
  .slice(0, WORKTREE_MAX)
  .replace(/-+$/, '');

// Turns "run this action on this item (or bare key)" into the prompt and worktree to launch with. A suffix alone is a
// keyless launch, for schedules: the prompt has no placeholders to fill and the worktree is named after the suffix. inWorktree gives one to an action
// that is not isolated.
export function launchPlan({ actions, action: id, item, key, suffix, inWorktree = false }) {
  const action = actions.find((a) => a.id === id);
  if (!action) throw fail(`unknown action: ${id}`);
  let values;
  if (item !== undefined) {
    values = cleanItemFields(item ?? {});
    if (!values) throw fail('item is not a valid inbox item: it needs a numeric key, an https url and a repo path');
  } else if (key === undefined && suffix !== undefined) {
    values = {};
  } else {
    if (typeof key !== 'string' || !KEY.test(key)) throw fail('key must be a number');
    values = { key };
  }
  const prompt = renderPrompt(action.prompt, values).trim();
  if (prompt.startsWith('-')) throw fail('the rendered prompt must not start with "-": claude would read it as a flag');
  return { action, key: values.key, repo: values.repo, prompt, worktree: action.isolated || inWorktree ? worktreeName(action.id, values.key ?? suffix) : null };
}
