import { ageLabel } from './keys.js';

const KEY_ONLY = new Set(['key']);

const placeholders = (prompt) => [...prompt.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

export const actionsFor = (actions, item) => actions.filter((a) => a.appliesTo.includes(`${item.source}-${item.kind}`));

// A New session has a folder and maybe a number, nothing else to fill {url}, {repo} or {title} from.
export const keyOnlyActions = (actions) => actions.filter((a) => placeholders(a.prompt).every((p) => KEY_ONLY.has(p)));

export const needsKey = (action) => placeholders(action.prompt).includes('key');

// A schedule has no inbox item, so only prompts without placeholders can run from one.
export const plainActions = (actions) => actions.filter((a) => placeholders(a.prompt).length === 0);

export const reviewActions = (actions) => actions.filter((a) => a.appliesTo.some((kind) => kind.endsWith('-review')));

export function autoReviewLine(status) {
  if (!status) return null;
  if (!status.enabled) return 'Auto-review: off';
  return `Auto-review: ${status.running} of ${status.maxParallel} running${status.paused ? `, paused: ${status.paused}` : ''}`;
}

// The header meter: what is left of each window, null when its number was not read. The colors have the limits of the
// context meter, so they turn with 20% and 10% left.
export function usageLeft(usage) {
  if (!usage || (usage.fiveHour === null && usage.sevenDay === null)) return [];
  return [['5h', 'Session', usage.fiveHour, usage.fiveHourResets], ['7d', 'Week', usage.sevenDay, usage.sevenDayResets]].map(([label, name, value, resets]) => {
    if (value === null) return { label, left: null, tone: '', detail: `${name}: not read` };
    const used = Math.round(value);
    return { label, left: 100 - used, tone: contextTone({ percent: used }) || 'good', detail: `${name}: ${used}% used${resets ? `, resets ${resets}` : ''}` };
  });
}

// Whose usage the header shows: that of the account of the session on screen, or of the default one with no session there or
// one that does not say its account. The label is null while there is only one account, and the key is another one then: that
// account is the folder foreman was started with, if any, which Default drops once Settings has accounts.
export const usageAccount = (session, accounts = []) => (session?.account && session.claudeDir
  ? { session: session.id, key: session.claudeDir, label: session.account }
  : { session: null, ...(accounts.length ? { key: 'default', label: 'Default' } : { key: '', label: null }) });

// 131800 reads "131.8k" and a million "1M"; a figure that rounds up to the next unit moves to it.
function compactCount(n) {
  const trimmed = (value) => String(Number(value.toFixed(1)));
  if (n < 1000) return String(n);
  if (n < 999_950) return `${trimmed(n / 1000)}k`;
  return `${trimmed(n / 1_000_000)}M`;
}

export const contextPercent = (t) => (t ? `${t.percent}%` : '');

// Claude Code compacts the conversation near the end of the window, so the last stretch stands out.
export const contextTone = (t) => (!t || t.percent < 80 ? '' : t.percent < 90 ? 'warn' : 'bad');

export const contextLine = (t) => (t
  ? `Context ${compactCount(t.context)} of ${compactCount(t.window)} (${t.percent}%), ${compactCount(t.output)} out${t.subagentOutput ? `, ${compactCount(t.subagentOutput)} of it by subagents` : ''}${t.model ? `, ${t.model}` : ''}`
  : '');

// What was served from the prompt cache is told apart from the tokens the model had to read or write fresh.
export const tokenDetail = (t) => (t
  ? [`context ${compactCount(t.context)} of ${compactCount(t.window)}`, `input ${compactCount(t.input)}`, `output ${compactCount(t.output)}`,
    `cache write ${compactCount(t.cacheCreation)}`, `cache read ${compactCount(t.cacheRead)}`, ...(t.model ? [t.model] : [])].join(', ')
  : '');

// ---- sessions ----------------------------------------------------------------------------------------------------

const LIVE = new Set(['starting', 'working', 'idle', 'waiting']);
export const isLive = (s) => LIVE.has(s.state);

const labelOf = (actions, id) => actions.find((a) => a.id === id)?.label || id;

export function cardTitle(s, actions) {
  if (s.name) return s.name;
  if (!s.action && s.aiTitle) return s.aiTitle;
  if (s.external) return repoName(s);
  if (!s.action) return 'plain session';
  return `${s.key ? `#${s.key} ` : ''}${labelOf(actions, s.action)}`;
}

export const repoName = (s) => s.cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop();

export const kindOf = (s) => (s.external ? 'outside' : s.action ?? 'plain');

export function launchKinds(sessions, actions) {
  const counts = new Map();
  for (const s of sessions) counts.set(kindOf(s), (counts.get(kindOf(s)) ?? 0) + 1);
  const known = actions.map((a) => a.id).filter((id) => counts.has(id));
  const unknown = [...counts.keys()].filter((id) => id !== 'plain' && id !== 'outside' && !known.includes(id));
  return [
    { id: 'all', label: 'All', count: sessions.length },
    ...(counts.has('plain') ? [{ id: 'plain', label: 'Plain session', count: counts.get('plain') }] : []),
    ...[...known, ...unknown].map((id) => ({ id, label: labelOf(actions, id), count: counts.get(id) })),
    ...(counts.has('outside') ? [{ id: 'outside', label: 'Outside foreman', count: counts.get('outside') }] : []),
  ];
}

export const filterSessions = (sessions, kind) => (kind === 'all' ? sessions : sessions.filter((s) => kindOf(s) === kind));

export const workspaceOf = (s) => s.workspace ?? s.cwd;

// The live sessions of one repository, in their order, keyed by its folder. A repository is placed where its oldest one is.
export function groupByWorkspace(live) {
  const groups = new Map();
  for (const s of live) groups.set(workspaceOf(s), [...(groups.get(workspaceOf(s)) ?? []), s]);
  return groups;
}

// The list while a desktop is on screen: its sessions first, then those of each other desktop that has any, the live ones
// on none, and the ended ones on none. A session on several goes under the current one, or else the first.
export function deskSections(sessions, desks) {
  const current = desks.find((d) => d.current);
  const order = [current, ...desks.filter((d) => d !== current)];
  const under = new Map(order.map((d) => [d, []]));
  const loose = [];
  for (const s of sessions) (under.get(order.find((d) => d.ids.includes(s.id))) ?? loose).push(s);
  return [
    ...order.map((d) => ({ key: `desk:${d.id}`, label: d.name, current: d === current, sessions: under.get(d) })),
    { key: 'loose', label: 'Not on a desktop', current: false, sessions: loose.filter(isLive) },
    { key: 'ended', label: 'Ended', current: false, sessions: loose.filter((s) => !isLive(s)) },
  ].filter((section) => section.current || section.sessions.length);
}

// Live sessions keep the order they were opened in, so one keeps its place and its Alt+number while it runs, except that
// the ones in the same repository sit together.
export function splitSessions(sessions) {
  const oldest = (a, b) => a.createdAt.localeCompare(b.createdAt);
  const live = sessions.filter(isLive).sort(oldest);
  return {
    live: [...groupByWorkspace(live.filter((s) => !s.parked)).values()].flat(),
    parked: live.filter((s) => s.parked),
    ended: sessions.filter((s) => !isLive(s)).sort((a, b) => oldest(b, a)),
  };
}

const ENDED_OFFERED = 3;

// What New session offers instead of another session in a repository: the live ones there, and the last ones that
// ended, which can be resumed. One started outside foreman cannot be resumed from here.
export function sessionsHere(sessions, path) {
  const here = sessions.filter((s) => path && (s.cwd === path || workspaceOf(s) === path));
  return {
    live: here.filter(isLive),
    ended: here.filter((s) => !isLive(s) && !s.external).sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? '')).slice(0, ENDED_OFFERED),
  };
}

// The server lets one session without a worktree hold a checkout for an action that is not isolated.
export const holdsCheckout = (sessions, path) => sessions.some((s) => isLive(s) && !s.external && !s.worktree && s.cwd === path);

const URGENCY = ['waiting', 'done', 'working', 'starting', 'idle'];

// The state a folded group shows: the one most in need of me.
// A session that finished a turn after I last looked at it, and that I am not looking at: done until I do. An idle one I
// saw finish, or one whose turn was cut short, is plain idle.
export const isDone = (s, seen, viewing) => s.state === 'idle' && !s.stopped && Boolean(s.lastAnsweredAt) && s.id !== viewing && s.unread !== false && (!seen || seen.at < s.lastAnsweredAt);

// The state a session is shown in: its own, or done.
export const shownState = (s) => (s.done ? 'done' : s.state);

export const groupState = (group) => URGENCY.find((state) => group.some((s) => shownState(s) === state)) ?? 'idle';

// The waiting session after the selected one in list order, wrapping around, or else the next one done; null when
// neither is there.
export function nextWaiting(sessions, selectedId) {
  const { live } = splitSessions(sessions);
  const from = live.findIndex((s) => s.id === selectedId) + 1;
  const around = [...live.slice(from), ...live.slice(0, from)];
  return around.find((s) => s.state === 'waiting') ?? around.find((s) => s.done) ?? null;
}

// The live session after (step 1) or before (step -1) the selected one in a list, going round. With none selected, or one
// that is not in the list, the first or the last.
export function neighbor(listed, selectedId, step) {
  const list = step > 0 ? listed : [...listed].reverse();
  const from = list.findIndex((s) => s.id === selectedId) + 1;
  return [...list.slice(from), ...list.slice(0, from)].find(isLive) ?? null;
}

// The server stamps a time only on some transitions, so the latest of those stands in for "last activity".
export const lastActivityAt = (s) => [s.createdAt, s.lastAnsweredAt, s.waitingSince, s.stopped?.at, s.endedAt].filter(Boolean).sort().at(-1);

// The columns of the board. One that waits longest goes first, and in the others the one that did something last. Parked
// ones ask for nothing, so they are idle whatever they wait for, after the rest.
const BOARD = [
  { id: 'waiting', label: 'Waiting for you', empty: 'Nothing waits for you.' }, { id: 'working', label: 'Working', empty: 'Nothing is working.' },
  { id: 'done', label: 'Done', empty: 'Nothing new is done.' }, { id: 'idle', label: 'Idle', empty: 'Nothing is idle.' },
];
export function boardColumns(sessions) {
  const columnOf = (s) => (s.parked ? 'idle' : s.state === 'starting' ? 'working' : shownState(s));
  const latest = (a, b) => lastActivityAt(b).localeCompare(lastActivityAt(a));
  const longest = (a, b) => (a.waitingSince ?? '').localeCompare(b.waitingSince ?? '');
  const live = sessions.filter(isLive);
  return BOARD.map((column) => ({
    ...column,
    sessions: live.filter((s) => columnOf(s) === column.id)
      .sort((a, b) => Boolean(a.parked) - Boolean(b.parked) || (column.id === 'waiting' ? longest(a, b) : latest(a, b))),
  }));
}

// Each repository with its sessions, the live ones first, and its items of the Inbox, both told by the folders the server
// found it by. Those with a live session go first. A session may be newer than the list: it waits for the next one.
export function repositoryBlocks(repos, sessions, items) {
  const blocks = repos.map((repo) => {
    const { live, parked, ended } = splitSessions(sessions.filter((s) => repo.folders.includes(workspaceOf(s))));
    return { repo, sessions: [...live, ...parked, ...ended], live: live.length + parked.length, items: items.filter((i) => repo.folders.includes(i.clone) && !i.snoozed) };
  });
  return [...blocks.filter((b) => b.live), ...blocks.filter((b) => !b.live)];
}

const isOwn = (b) => b.upstream?.endsWith(`/${b.name}`);
// What to know of a branch, as [text, tone] tags.
export const branchTags = (b, { branch, worktrees = [] }) => [
  b.name === branch && ['checked out', 'good'], worktrees.some((t) => t.branch === b.name) && ['in a worktree', ''],
  b.gone ? ['its remote branch is gone', 'warn'] : !b.pushed && ['only here', ''],
  b.ahead > 0 && (isOwn(b) ? [`${b.ahead} to push`, 'warn'] : [`${b.ahead} ahead of ${b.upstream}`, '']), b.behind > 0 && [`${b.behind} behind${isOwn(b) ? '' : ` ${b.upstream}`}`, ''],
].filter(Boolean);

// ---- timeline ----

const HOUR_MS = 3_600_000;
const some = (count, one) => (count > 0 ? `${count} ${one}${count === 1 ? '' : 's'}` : '');
const spent = (ms) => (ms < 60_000 ? '' : ms < HOUR_MS ? `${Math.floor(ms / 60_000)}m` : `${Math.floor(ms / HOUR_MS)}h ${Math.floor((ms % HOUR_MS) / 60_000)}m`);

// What a step leaves the session doing: null when it does nothing after it. A step not here changes nothing.
const AFTER = { prompt: 'working', 'goes-on': 'working', waiting: 'waiting', started: null, resumed: null, answered: null, stopped: null, rest: null, ended: null };
const STEP_TEXT = {
  started: () => 'Started', resumed: () => 'Resumed', prompt: () => 'You sent a prompt', commit: () => 'Made a commit', waiting: () => 'Waited for you',
  tests: (s) => `Ran tests${s.result === 'unknown' ? '' : `: ${s.result}`}`, answered: (s, edits) => `Finished its turn${edits > 0 ? `, with ${some(edits, 'edit')}` : ''}`,
  'goes-on': () => 'Went on', rest: () => 'Left its turn',
  stopped: (s) => `Stopped short: ${STOPPED[s.why] ?? 'API error'}`, ended: () => 'Ended',
};
const markOf = (s) => (s.kind === 'commit' ? 'diamond' : s.kind === 'stopped' && s.why !== 'interrupted' ? 'bad' : s.kind === 'tests' ? { passed: 'good', failed: 'bad' }[s.result] ?? 'plain' : null);

// The steps of a day by session, the one that did something last first: when it worked and waited, its marks, a summary
// and the steps in words. One still at something from the day before starts at midnight. A gap, while foreman was off,
// belongs to nobody. What a session was still doing goes on until midnight, or, today, until now while it does it.
export function timelineRows({ day, today, steps, carried = [], off = false }, sessions, now) {
  const from = new Date(`${day}T00:00:00`).getTime();
  const midnight = new Date(from).setHours(24);
  const timed = steps.map((step) => ({ ...step, at: Date.parse(step.at) })).sort((a, b) => a.at - b.at);
  const gaps = timed.filter((s) => s.kind === 'off' || s.kind === 'on');
  const before = new Map(carried.map((c) => [c.id, c]));
  const ids = new Set([...before.keys(), ...timed.filter((s) => s.id).map((s) => s.id)]);
  return [...ids].map((id) => {
    const own = timed.filter((s) => s.id === id);
    const start = before.get(id);
    const first = own[0] ?? start;
    const last = own.at(-1) ?? start;
    const listed = sessions.find((s) => s.id === id);
    const spans = [];
    let doing = start?.doing ?? null;
    let since = from;
    let away = off;
    const close = (to) => { if (doing && !away && to > since) spans.push({ kind: doing, from: since, to }); };
    // The edits of a turn count from the end of the one before.
    const base = (start ?? first).edits;
    let turn = base;
    const told = [];
    for (const step of [...own, ...gaps].sort((a, b) => a.at - b.at)) {
      if (!step.id) {
        close(step.at);
        away = step.kind === 'off';
        since = step.at;
        continue;
      }
      if (step.kind in AFTER && AFTER[step.kind] !== doing) {
        close(step.at);
        doing = AFTER[step.kind];
        since = step.at;
      }
      const text = STEP_TEXT[step.kind]?.(step, step.edits - turn);
      if (step.kind in AFTER && !AFTER[step.kind]) turn = step.edits;
      if (text) told.push({ at: step.at, text });
    }
    // Sessions change while foreman is off too, so today the last thing known is what it did last.
    const known = own.at(-1)?.at ?? since;
    close(day !== today ? midnight : listed?.state === doing ? now : Math.max(known, since));
    const count = (kind) => own.filter((s) => s.kind === kind).length;
    const tests = own.filter((s) => s.kind === 'tests');
    const worked = spans.filter((s) => s.kind === 'working').reduce((sum, s) => sum + s.to - s.from, 0);
    return {
      id, title: listed?.title ?? last.title, repo: last.repo, listed: Boolean(listed), first: Math.min(own[0]?.at ?? Infinity, spans[0]?.from ?? Infinity, start ? from : Infinity),
      last: own.at(-1)?.at ?? from, end: Math.max(own.at(-1)?.at ?? from, spans.at(-1)?.to ?? from), spans, steps: told,
      marks: own.filter(markOf).map((s) => ({ at: s.at, tone: markOf(s), text: STEP_TEXT[s.kind](s) })),
      summary: [spent(worked) && `worked ${spent(worked)}`, some(count('prompt'), 'prompt'), some(last.edits - base, 'edit'), some(count('commit'), 'commit'),
        tests.length && `${some(tests.length, 'test run')}${tests.at(-1).result === 'unknown' ? '' : `, the last ${tests.at(-1).result}`}`].filter(Boolean).join(', ')
        || told.at(-1)?.text || (doing === 'waiting' ? 'Waited for you' : 'Worked'),
    };
  }).sort((a, b) => b.last - a.last);
}

// From the hour of the first step to now, today (null for a day gone), or to the end of the hour of the last one, with at most eight hours named.
export function timelineAxis(rows, now) {
  const hourOf = (ms) => new Date(ms).setMinutes(0, 0, 0);
  const from = hourOf(Math.min(...rows.map((r) => r.first)));
  const end = Math.max(...rows.map((r) => r.end));
  const to = Math.max(from + HOUR_MS, now === null ? hourOf(end - 1) + HOUR_MS : Math.max(now, end));
  const step = Math.ceil((to - from) / HOUR_MS / 8) * HOUR_MS;
  const hours = [];
  for (let at = from; at < to; at += step) hours.push(at);
  return { from, to, hours };
}

export function dayLabel(day, today) {
  const [at, now] = [day, today].map((d) => new Date(`${d}T12:00:00`));
  const ago = Math.round((now - at) / DAY_MS);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : at.toLocaleDateString('en', { weekday: 'short', day: 'numeric' });
}

export const stateCounts = (sessions) => ({
  waiting: sessions.filter((s) => s.state === 'waiting' && !s.parked).length,
  done: sessions.filter((s) => s.done && !s.parked).length,
  working: sessions.filter((s) => s.state === 'working' && !s.parked).length,
});

const STOPPED = {
  interrupted: 'interrupted', rate_limit: 'usage or rate limit reached', authentication_failed: 'not logged in', oauth_org_not_allowed: 'organization not allowed',
  account_on_hold: 'account on hold', billing_error: 'billing problem', invalid_request: 'request refused', model_not_found: 'model not found',
  server_error: 'server error', max_output_tokens: 'answer too long', cloud_credential_error: 'cloud credentials problem',
};

export function stateLabel(s) {
  if (s.done) return 'done';
  if (s.state === 'working' && s.background) return `working, ${s.background} in background`;
  return s.state === 'idle' && s.stopped ? `idle, ${STOPPED[s.stopped.why] ?? 'API error'}` : s.state;
}

const DAY_MS = 86_400_000;

// Parked for more than two working days: Saturdays and Sundays do not count.
export function isStale(at, now = Date.now()) {
  let worked = 0;
  for (let from = Date.parse(at); from < now;) {
    const day = new Date(from);
    const next = Math.min(now, new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime());
    if (day.getDay() % 6) worked += next - from;
    from = next;
  }
  return worked > 2 * DAY_MS;
}

export const counters = ({ prompts = 0, edits = 0, commits = 0, tests = 0, subagents = 0 } = {}) => ({ prompts, edits, commits, tests, subagents });

// Whether the session did anything after I last looked at it.
export const hasNews = (session, seen) => JSON.stringify(counters(session.activity)) !== JSON.stringify(counters(seen ?? {}));

// What the session did since I last looked at it, or since it started; title lists the edited files.
export function sinceLooked(session, seen, now = Date.now()) {
  const activity = session.activity ?? {};
  const [is, was] = [counters(activity), counters(seen ?? {})];
  const n = Object.fromEntries(Object.keys(is).map((k) => [k, is[k] - was[k]]));
  const after = (at) => !seen || at > seen.at;
  const files = (activity.files ?? []).filter((f) => after(f.at)).map((f) => f.path);
  const some = (count, one) => count > 0 && `${count} ${one}${count === 1 ? '' : 's'}`;
  const parts = [
    some(n.prompts, 'prompt'), n.edits > 0 && `${some(n.edits, 'edit')} in ${some(files.length, 'file')}`, some(n.commits, 'commit'),
    n.tests > 0 && `tests ${n.tests}\u00d7${activity.lastTest === 'unknown' ? '' : ` (last ${activity.lastTest})`}`,
    some(n.subagents, 'subagent'), activity.skill && after(activity.skill.at) && `last skill ${activity.skill.name}`,
  ].filter(Boolean);
  return { text: `${seen ? `${ageLabel(seen.at, now)} since you last looked` : 'Since it started'}: ${parts.join(', ') || 'nothing new'}`, title: files.join('\n') };
}

// ---- inbox -------------------------------------------------------------------------------------------------------

const SOURCE_LABELS = { github: 'GitHub', gitlab: 'GitLab' };
const SECTION_LABELS = [['review', 'Review requested or assigned'], ['mine', 'Mine'], ['issue', 'Assigned issues']];

// GitLab writes a merge request as !12 and an issue as #12.
export const itemKey = (item) => `${item.source === 'gitlab' && item.kind !== 'issue' ? '!' : '#'}${item.key}`;

const matches = (item, query) => [item.key, item.title, item.repo, item.author].some((field) => String(field ?? '').toLowerCase().includes(query));

const MY_REVIEW = {
  approved: ['you approved', 'good'], changes: ['you requested changes', 'warn'], commented: ['you commented', ''], started: ['review started', ''], removed: ['your approval was removed', 'warn'], none: ['not reviewed', ''],
};

// The state of an item's reviews, as [text, tone] tags.
export function reviewTags({ assigned, myReview, approvals, changesRequested, conflicts }) {
  const given = approvals?.given ?? 0;
  const required = approvals?.required ?? null;
  return [
    assigned && ['assigned', ''],
    conflicts && ['conflicts', 'bad'],
    MY_REVIEW[myReview],
    changesRequested && ['changes requested', 'warn'],
    (given > 0 || required) && [required ? `approved ${given}/${required}` : `${given} approved`, given >= (required ?? 1) ? 'good' : ''],
  ].filter(Boolean);
}

export function inboxView({ enabled, errors, items }, { source = null, query = '', showSnoozed = false }) {
  const needle = query.trim().toLowerCase().replace(/^[#!]/, '');
  const multi = enabled.length > 1;
  return {
    chips: enabled.map((id) => ({ source: id, label: SOURCE_LABELS[id], count: items.filter((i) => i.source === id && !i.snoozed).length })),
    blocks: enabled.filter((id) => !source || id === source).map((id) => ({
      source: id,
      error: errors[id],
      sections: SECTION_LABELS.map(([kind, label]) => {
        const all = items.filter((i) => i.source === id && i.kind === kind && (!needle || matches(i, needle)));
        const found = all.filter((i) => !i.snoozed);
        const snoozed = all.filter((i) => i.snoozed);
        return { kind, heading: `${multi ? `${SOURCE_LABELS[id]}: ` : ''}${multi ? label.toLowerCase() : label} (${found.length})`, items: showSnoozed ? [...found, ...snoozed] : found, snoozed: snoozed.length };
      }).filter((section) => section.items.length || section.snoozed),
    })),
  };
}

export function syncLabel({ refreshedAt, refreshing }, now) {
  if (refreshing) return 'syncing\u2026';
  return refreshedAt ? `synced ${ageLabel(refreshedAt, now)} ago` : 'not synced yet';
}

export const sessionFor = (sessions, item, action) => sessions.find((s) => isLive(s) && s.action === action.id && s.key === item.key && s.repo === item.repo);

// ---- new session -------------------------------------------------------------------------------------------------

const KEY = /^\d{1,9}$/;

// The models listed; any other goes under Other. The other two are the lists of the server's launch.js, which a test compares.
export const MODELS = ['fable', 'opus', 'sonnet', 'haiku'];
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const PERMISSION_MODES = ['manual', 'acceptEdits', 'plan', 'auto', 'dontAsk'];

// What the list of models shows for one: itself, the default when empty, or Other, which has a box for its name.
export const OTHER_MODEL = 'other';
export const modelChoice = (model) => {
  const name = (model ?? '').trim();
  return !name || MODELS.includes(name) ? name : OTHER_MODEL;
};

// Every half hour of the day as a list of [value, label], the label as this computer writes the time. A saved time
// between them stays in its place.
export function clockChoices(saved, locale = []) {
  const times = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  const label = (time) => new Date(2000, 0, 1, ...time.split(':').map(Number)).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return [...new Set([...times, saved])].sort().map((time) => [time, label(time)]);
}

// Why the box under Other cannot be left as it is, or '' when it can: with no name the launch would quietly use the default.
export const otherModelProblem = (choice, name) => (choice === OTHER_MODEL && !name.trim() ? 'Enter the model name, or choose Default' : '');

// What a launch starts from: the options of its action, or the defaults, which are empty.
export const launchOptions = (action) => ({ model: action?.model ?? '', effort: action?.effort ?? '', permissionMode: action?.permissionMode ?? '', account: action?.account ?? '' });

// The account a session runs with, said only when there is more than one to tell apart. One started outside foreman does
// not say which it has.
export const accountLabel = (s, accounts = []) => s.account ?? (accounts.length && !s.external ? 'Default' : null);

// The accounts the listed sessions run with, to show those of one alone; null is all of them. With a single account there
// is nothing to choose, so none.
export function accountFilters(sessions, accounts = []) {
  const counts = new Map();
  for (const label of sessions.map((s) => accountLabel(s, accounts)).filter(Boolean)) counts.set(label, (counts.get(label) ?? 0) + 1);
  if (counts.size < 2) return [];
  const order = ['Default', ...accounts.map((a) => a.name)].filter((name) => counts.has(name));
  const names = [...order, ...[...counts.keys()].filter((name) => !order.includes(name))];
  return [{ id: null, label: 'All accounts', count: sessions.length }, ...names.map((name) => ({ id: name, label: name, count: counts.get(name) }))];
}

export const filterByAccount = (sessions, account, accounts) => (account === null ? sessions : sessions.filter((s) => accountLabel(s, accounts) === account));

// The account whose folders of repositories hold dir, the closest one when several do, as accountFor on the server.
export function accountFor(accounts, dir) {
  if (!dir) return undefined;
  const plain = (p) => { const s = p.replaceAll('\\', '/').replace(/\/+$/, ''); return /^(?:[a-z]:|\/\/)/i.test(s) ? s.toLowerCase() : s; };
  const inner = `${plain(dir)}/`;
  const found = accounts.flatMap((account) => (account.repos ?? []).map((r) => `${plain(r)}/`).filter((r) => inner.startsWith(r)).map((r) => ({ account, length: r.length })));
  return found.sort((a, b) => b.length - a.length)[0]?.account;
}

// The accounts to choose from; one an action still names after it left Settings stays in sight. Once an account has
// repositories, none chosen means that of the repository, and Default has to be said.
export const accountChoices = (accounts, chosen, dir = null) => {
  const names = accounts.map((a) => a.name.trim()).filter(Boolean);
  const byRepository = accounts.some((a) => a.repos?.length);
  const first = byRepository ? [['', `By repository${dir ? `: ${accountFor(accounts, dir)?.name ?? 'Default'}` : ''}`], ['Default', 'Default']] : [[chosen === 'Default' ? 'Default' : '', 'Default']];
  return [...first, ...names.map((n) => [n, n]), ...(chosen && chosen !== 'Default' && !names.includes(chosen) ? [[chosen, `${chosen} (not in Settings)`]] : [])];
};

// An action that needs no number takes the time of the launch where a number would have named its worktree.
export function commandPreview(action, key, worktree = false, options = launchOptions(action), accounts = [], dir = null) {
  const folder = (options.account ? accounts.find((a) => a.name === options.account) : accountFor(accounts, dir))?.folder;
  const parts = [...(folder ? [`CLAUDE_CONFIG_DIR=${folder}`] : []), 'claude', '--session-id', '<id>'];
  const flags = [['--model', options.model.trim()], ['--effort', options.effort], ['--permission-mode', options.permissionMode]]
    .filter(([, value]) => value).map(([name, value]) => `${name}=${value}`);
  if (action) {
    const slot = needsKey(action) ? (KEY.test(key) ? key : '<key>') : '<time>';
    if (action.isolated || worktree) parts.push(`--worktree=${action.id}-${slot}`);
    parts.push(...flags, JSON.stringify(action.prompt.replaceAll('{key}', slot)));
  } else {
    if (worktree) parts.push('--worktree=session-<id>');
    parts.push(...flags);
  }
  return parts.join(' ');
}

export function launchBlocker({ path, action, key, folder }) {
  if (!path && !action?.cwd) return 'Choose a repository';
  if (action && folder) return 'A folder starts a plain session';
  if (action && needsKey(action) && !KEY.test(key)) return 'Enter the PR/MR number';
  return null;
}

const slashed = (p) => p.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

export const filterRepos = (repos, query) => {
  const needle = query.trim().toLowerCase();
  if (!needle) return repos;
  const rank = (r) => textRank(r.name.toLowerCase(), needle) ?? (r.path.toLowerCase().includes(needle) ? 3 : null);
  return repos.map((repo) => ({ repo, at: rank(repo) })).filter((r) => r.at !== null).sort((a, b) => a.at - b.at).map((r) => r.repo);
};

export function clonesUnder(root, repos) {
  const base = slashed(root);
  return repos.filter((r) => slashed(r.path) === base || slashed(r.path).startsWith(`${base}/`)).length;
}

// ---- changes -----------------------------------------------------------------------------------------------------

export function branchLine({ branch, base, ahead, behind }) {
  const name = branch ?? 'detached HEAD';
  return base ? `${name}: ${ahead} ahead, ${behind} behind ${base}` : `${name}: no default branch found, showing changes against HEAD`;
}

// What the user should know before a worktree goes. Files git ignores are not counted as changes, and go with it.
export const worktreeLoss = ({ ended }) => `Remove it? Files git ignores, such as .env, go too.${ended.length ? ` ${ended.join(', ')} will no longer resume there.` : ''}`;

// An untracked file has no diff header, so there every line is an added one, even "+++".
export function diffLineKind(line, state) {
  if (state === 'untracked') return 'added';
  if (line.startsWith('@@')) return 'hunk';
  if (/^(?:\+\+\+|---) (?:"?[ab]\/|\/dev\/null)/.test(line)) return 'meta';
  return { '+': 'added', '-': 'removed', ' ': '' }[line[0]] ?? 'meta';
}

// ---- palette -----------------------------------------------------------------------------------------------------

const PALETTE_MAX = 50;

function subsequence(text, query) {
  let from = 0;
  for (const letter of query) {
    from = text.indexOf(letter, from) + 1;
    if (!from) return false;
  }
  return true;
}

// Lower is better; null does not match.
function textRank(text, query) {
  if (text.startsWith(query)) return 0;
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.some((w) => w.startsWith(query))) return 1;
  return text.includes(query) ? 2 : null;
}

function itemRank({ label, detail = '' }, query) {
  const text = label.toLowerCase();
  const direct = textRank(text, query);
  if (direct !== null) return direct;
  const initials = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w[0]).join('');
  if (subsequence(initials, query)) return 3;
  if (subsequence(text, query)) return 4;
  const second = textRank(detail.toLowerCase(), query);
  return second === null ? null : 5 + second;
}

// The palette rows for what was typed, best first; items that rank the same keep their order.
export function rankItems(items, typed) {
  const query = typed.trim().toLowerCase();
  if (!query) return items.filter((i) => !i.typedOnly).slice(0, PALETTE_MAX);
  return items.map((item) => ({ item, rank: itemRank(item, query) })).filter((r) => r.rank !== null).sort((a, b) => a.rank - b.rank).slice(0, PALETTE_MAX).map((r) => r.item);
}

// ---- sounds ------------------------------------------------------------------------------------------------------

// What to play for the step from one session list to the next: a new wait wins over a finished turn, and a session
// seen for the first time, or a turn I interrupted, is silent.
export function soundEvent(before, after) {
  const old = new Map(before.map((s) => [s.id, s]));
  const known = after.filter((s) => old.has(s.id));
  if (known.some((s) => s.state === 'waiting' && s.waitingSince !== old.get(s.id).waitingSince)) return 'waiting';
  return known.some((s) => s.state === 'idle' && s.stopped?.why !== 'interrupted' && old.get(s.id).state === 'working') ? 'done' : null;
}

// ---- schedules ---------------------------------------------------------------------------------------------------

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTH_NAMES = [null, 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const listOf = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
const pad = (n) => String(n).padStart(2, '0');
const STEP = /^\*\/(\d+)$/;
const PLAIN = /^\d+(?:,\d+)*$/;

// "1-3,5" with each number named, or null when it holds anything else. Three-letter names count as their number.
function namedList(field, names) {
  const numbers = field.toLowerCase().replace(/[a-z]{3}/g, (w) => names.findIndex((n) => n?.toLowerCase().startsWith(w)));
  const parts = numbers.split(',').map((part) => {
    const range = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!range || !names[range[1]] || (range[2] && !names[range[2]])) return null;
    return range[2] ? `${names[range[1]]} to ${names[range[2]]}` : names[range[1]];
  });
  return parts.includes(null) ? null : listOf(parts);
}

function timeWords(minute, hour) {
  const step = STEP.exec(minute)?.[1];
  const hours = STEP.exec(hour)?.[1];
  if (PLAIN.test(minute) && PLAIN.test(hour)) return `at ${listOf(hour.split(',').flatMap((h) => minute.split(',').map((m) => `${pad(h)}:${pad(m)}`)))}`;
  if (/^\d+$/.test(minute) && hour === '*') return `every hour at minute ${minute}`;
  if (/^\d+$/.test(minute) && hours) return `every ${hours} hours at minute ${minute}`;
  const often = minute === '*' || step === '1' ? 'every minute' : step && `every ${step} minutes`;
  if (!often) return null;
  if (hour === '*') return often;
  const span = /^(\d+)-(\d+)$/.exec(hour);
  return span ? `${often} from ${pad(span[1])}:00 to ${pad(span[2])}:59` : null;
}

// A five-field cron expression in words, or null when it uses something that has no short wording.
export function cronWords(cron) {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, day, month, weekday] = fields;
  const time = timeWords(minute, hour);
  const weekdays = weekday === '*' ? '' : namedList(weekday, DAY_NAMES);
  const months = month === '*' ? '' : namedList(month, MONTH_NAMES);
  const days = day === '*' ? '' : namedList(day, Array.from({ length: 32 }, (_, i) => (i ? String(i) : null)));
  if ([time, weekdays, months, days].includes(null)) return null;
  // Cron runs on either when both days are given.
  const on = [days && `on day ${days} of the month`, weekdays && `on ${weekdays}`].filter(Boolean).join(' or ');
  const when = on || (time.startsWith('at') ? 'every day' : '');
  const text = [time, when, months && `in ${months}`].filter(Boolean).join(', ');
  return text[0].toUpperCase() + text.slice(1);
}
