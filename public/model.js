const KEY_ONLY = new Set(['key']);

const placeholders = (prompt) => [...prompt.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

export const actionsFor = (actions, item) => actions.filter((a) => a.appliesTo.includes(`${item.source}-${item.kind}`));

// A New session has a folder and maybe a number, nothing else to fill {url}, {repo} or {title} from.
export const keyOnlyActions = (actions) => actions.filter((a) => placeholders(a.prompt).every((p) => KEY_ONLY.has(p)));

export const needsKey = (action) => placeholders(action.prompt).includes('key');

export const groupInbox = ({ enabled, errors, items }) => enabled.map((source) => ({
  source,
  error: errors[source],
  sections: ['review', 'mine'].map((kind) => ({ kind, items: items.filter((i) => i.source === source && i.kind === kind) })),
}));

// A schedule has no inbox item, so only prompts without placeholders can run from one.
export const plainActions = (actions) => actions.filter((a) => placeholders(a.prompt).length === 0);

export const reviewActions = (actions) => actions.filter((a) => a.appliesTo.some((kind) => kind.endsWith('-review')));

export function autoReviewLine(status) {
  if (!status) return null;
  if (!status.enabled) return 'Auto-review: off';
  return `Auto-review: on \u00b7 ${status.running}/${status.maxParallel} running${status.paused ? ` \u00b7 paused: ${status.paused}` : ''}`;
}

export function usageLabel(usage) {
  if (!usage) return '';
  if (usage.fiveHour === null && usage.sevenDay === null) return 'usage unavailable';
  const percent = (value) => (value === null ? '?' : `${Math.round(value)}%`);
  return `5h ${percent(usage.fiveHour)} \u00b7 7d ${percent(usage.sevenDay)}`;
}
