import fs from 'node:fs';
import path from 'node:path';

const MAX_SINGLE = 3;

const EVENTS = [
  { id: 'failedRun', one: 'CI failed', many: 'with a failed CI', tone: 'bad' },
  { id: 'changes', one: 'changes requested', many: 'with changes requested', tone: 'warn' },
  { id: 'conflicts', one: 'has conflicts', many: 'with conflicts', tone: 'warn' },
  { id: 'ready', one: 'is ready to merge', many: 'ready to merge', tone: 'good' },
];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function load(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isObject(raw) ? Object.fromEntries(Object.entries(raw).filter(([, prs]) => isObject(prs))) : {};
  } catch {
    return {};
  }
}

// A push makes conflicts and being ready news again. It does not answer the changes someone asked for, and the CI shown
// can still be that of the commit before it.
const carried = (before, sha) => (before?.sha === sha ? before : { changes: before?.changes, failedRun: before?.failedRun });

// What holds now. What the provider could not tell stays as it was.
function stateOf({ headSha, own }, old) {
  return {
    sha: headSha,
    failedRun: own.failedRun ?? old.failedRun ?? false,
    changes: own.changes ?? old.changes ?? false,
    conflicts: own.conflicts ?? old.conflicts ?? false,
    ready: own.ready || old.ready === true,
  };
}

const labelOf = (item) => `${item.source === 'gitlab' ? '!' : '#'}${item.key}`;

// For the list on the page, where a pull request has one row: it says all that holds now, since it replaces what it said.
function rowOf({ item, now }) {
  const holds = EVENTS.filter(({ id }) => (id === 'ready' ? item.own.ready : now[id]));
  return { url: item.url, label: labelOf(item), title: item.title, repo: item.repo, says: holds.map((e) => e.one).join(', '), tone: holds[0].tone };
}

const single = (one) => ({ title: `${labelOf(one.item)} ${one.events.map((e) => e.one).join(', ')}`, body: `${one.item.title} (${one.item.repo})`, url: one.item.url, prs: [rowOf(one)] });

function summary(news) {
  const counts = EVENTS.map((event) => [news.filter((n) => n.events.includes(event)).length, event.many]);
  return { title: `${news.length} of your pull requests need you`, body: counts.filter(([n]) => n).map(([n, many]) => `${n} ${many}`).join(', '), prs: news.map(rowOf) };
}

// Tells what changed on my own open pull requests since the last Inbox refresh, each thing once. Drafts are left out, and
// the first list of each source is only taken as known.
export function createOwnNews({ file, isOn, tell, report }) {
  let known = load(file);
  let saved = JSON.stringify(known);

  // Runs inside a refresh, which a full disk or a locked file must not stop; the next one tries again.
  function save() {
    const json = JSON.stringify(known);
    if (json === saved) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, json);
      fs.renameSync(tmp, file);
      saved = json;
    } catch (err) {
      report(err);
    }
  }

  return ({ items, errors, enabled, pending = [] }) => {
    const news = [];
    const next = { ...known };
    for (const source of enabled.filter((s) => !pending.includes(s))) {
      const mine = items.filter((i) => i.source === source && i.kind === 'mine');
      const before = known[source];
      if (errors[source] && !before && !mine.length) continue;
      // One missing because its source failed may still be open.
      next[source] = errors[source] ? { ...before } : {};
      for (const item of mine.filter((i) => !i.draft)) {
        const old = carried(before?.[item.url], item.headSha);
        const now = stateOf(item, old);
        next[source][item.url] = now;
        const events = EVENTS.filter(({ id }) => now[id] && now[id] !== old[id]);
        if (before && events.length) news.push({ item, events, now });
      }
    }
    known = next;
    save();
    if (!news.length || !isOn()) return;
    if (news.length > MAX_SINGLE) tell(summary(news));
    else for (const one of news) tell(single(one));
  };
}
