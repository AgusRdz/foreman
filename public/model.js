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
