import fs from 'node:fs';
import path from 'node:path';

// Longer than this without a beat, foreman was not running or the computer slept.
const GAP_MS = 3 * 60_000;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

// Days are those of the computer's clock, as the person sees them.
export const dayOf = (ms) => {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

// What a change of a session means for its day: which steps it took, in order. before is null for one just started.
export function stepsBetween(before, after) {
  if (!before) return [{ kind: 'started' }];
  const [was, is] = [before.activity ?? {}, after.activity ?? {}];
  const more = (what) => (is[what] ?? 0) > (was[what] ?? 0);
  const turned = before.state !== after.state;
  const answered = after.state === 'idle' && after.lastAnsweredAt !== before.lastAnsweredAt;
  const stopped = after.stopped && after.stopped.at !== before.stopped?.at;
  return [
    turned && before.state === 'ended' && { kind: 'resumed' },
    more('prompts') && { kind: 'prompt' },
    more('commits') && { kind: 'commit' },
    more('tests') && { kind: 'tests', result: is.lastTest },
    turned && after.state === 'waiting' && { kind: 'waiting' },
    // After an answer of mine in the terminal, or by itself, as when a task in the background reports back.
    turned && after.state === 'working' && !more('prompts') && { kind: 'goes-on' },
    answered && { kind: 'answered' },
    stopped && { kind: 'stopped', why: after.stopped.why },
    // A /clear in the middle of a turn leaves it neither answered nor stopped.
    turned && after.state === 'idle' && ['working', 'waiting'].includes(before.state) && !answered && !stopped && { kind: 'rest' },
    turned && after.state === 'ended' && { kind: 'ended' },
  ].filter(Boolean);
}

// What a step leaves a session doing; any other of those that end a turn leaves it doing nothing.
const DOING = { prompt: 'working', 'goes-on': 'working', waiting: 'waiting' };
const RESTS = new Set(['started', 'resumed', 'answered', 'stopped', 'rest', 'ended']);

// Its title in the list may be the start of its first prompt, which is not for keeping.
const titleOf = (s) => s.name || (s.action ? `${s.action}${s.key ? ` #${s.key}` : ''}: ${s.repo}` : s.aiTitle) || path.basename(s.cwd);

// What each session did, a file a day, for as many days as getDays says: when, which session, under which name and repository, and what kind of
// step. Never a prompt's text, a command or a file's name. A session dismissed since is still in its days. getDays gives
// null for none, which also deletes what there was, and undefined when it cannot be told: then nothing is deleted, and
// it goes on if it was on, or a session that ends meanwhile would seem to work for good.
export function createTimeline({ dir, getDays = () => 7, now = Date.now, onError = (err) => console.error(`foreman: the timeline was not saved: ${err.message}`) }) {
  // Off deletes the folder, so with settings that cannot be read it tells whether the timeline was on.
  const isOn = () => (getDays() === undefined ? fs.existsSync(dir) : getDays() !== null);

  // The day and the number of days the old ones were last cleared for.
  let cleared = null;

  const days = () => {
    try {
      return fs.readdirSync(dir).map((name) => DAY_FILE.exec(name)?.[1]).filter(Boolean).sort().reverse();
    } catch {
      return [];
    }
  };
  function firstKept() {
    const keep = getDays();
    if (!keep) return ''; // not known: every day there is
    const d = new Date(now());
    return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (keep - 1)).getTime());
  }
  function prune() {
    const first = firstKept();
    for (const day of days().filter((d) => d < first)) {
      try {
        fs.rmSync(fileOf(day), { force: true });
      } catch {
        // held open by another program: the next day tries again
      }
    }
  }
  function kept() {
    const first = firstKept();
    return days().filter((day) => day >= first);
  }

  const fileOf = (day) => path.join(dir, `${day}.jsonl`);
  const append = (day, steps) => fs.appendFileSync(fileOf(day), steps.map((step) => `${JSON.stringify(step)}\n`).join(''));

  // A day's file begins with what goes on into it, so it needs none of those before it, which are deleted in time.
  function begin(day) {
    if (fs.existsSync(fileOf(day))) return;
    const into = carriedInto(day);
    if (into.carried.length) append(day, [{ at: new Date(`${day}T00:00:00`).toISOString(), kind: 'day', ...into }]);
  }

  function write(at, steps) {
    const day = dayOf(at);
    fs.mkdirSync(dir, { recursive: true });
    begin(day);
    append(day, steps.map((step) => ({ at: new Date(at).toISOString(), ...step })));
  }

  function stepsOf(day) {
    let text = '';
    try {
      text = fs.readFileSync(fileOf(day), 'utf8');
    } catch {
      // nothing happened that day
    }
    return text.split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return []; // a line cut short by a crash
      }
    }).sort((a, b) => a.at.localeCompare(b.at));
  }

  // The sessions that were still at something when the day began, and whether foreman was off by then.
  function carriedInto(day) {
    let open = new Map();
    let off = false;
    const own = stepsOf(day)[0];
    if (own?.kind === 'day') return { carried: own.carried, off: own.off };
    for (const step of days().filter((d) => d < day).sort().flatMap(stepsOf)) {
      if (step.kind === 'day') {
        open = new Map(step.carried.map((c) => [c.id, c]));
        off = step.off;
      } else if (step.kind === 'off' || step.kind === 'on') off = step.kind === 'off';
      else if (RESTS.has(step.kind)) open.delete(step.id);
      else if (DOING[step.kind] || open.has(step.id)) open.set(step.id, { id: step.id, title: step.title, repo: step.repo, edits: step.edits, doing: DOING[step.kind] ?? open.get(step.id).doing });
    }
    return { carried: [...open.values()], off };
  }

  const aliveFile = path.join(dir, 'alive');
  function lastBeat() {
    try {
      return Date.parse(fs.readFileSync(aliveFile, 'utf8'));
    } catch {
      return NaN;
    }
  }

  // Says that foreman is running. After a gap, which nobody knows what happened in, the days say when it began and ended,
  // so that no session seems to have worked through it.
  function alive(at) {
    const last = lastBeat();
    if (now() - last > GAP_MS) {
      write(last, [{ kind: 'off' }]);
      write(Math.max(last, at), [{ kind: 'on' }]);
    }
    fs.mkdirSync(dir, { recursive: true });
    const day = dayOf(now());
    const which = `${day} ${getDays()}`;
    if (which !== cleared) {
      begin(day);
      prune();
      cleared = which;
    }
    fs.writeFileSync(aliveFile, new Date(now()).toISOString());
  }

  return {
    // The number of edits goes on every step: what a turn edited is the difference between two of them.
    record(before, after, at = now()) {
      const steps = stepsBetween(before, after);
      if (!steps.length || !isOn()) return;
      const facts = { id: after.id, title: titleOf(after), repo: path.basename(after.workspace ?? after.cwd), edits: after.activity?.edits ?? 0 };
      try {
        // The first step of a day can come before the beat. A gap goes before it, and the day has a beat of its own, or one
        // that comes next would be told from the day before.
        const last = lastBeat();
        if (now() - last > GAP_MS || (last && dayOf(last) !== dayOf(now()))) alive(at);
        write(at, steps.map((step) => ({ ...facts, ...step })));
      } catch (err) {
        onError(err);
      }
    },

    // Called when foreman starts, every minute since and when the settings change, which is also what begins a day nothing
    // happens in.
    beat() {
      try {
        if (isOn()) alive(now());
        else if (getDays() === null) fs.rmSync(dir, { recursive: true, force: true });
      } catch (err) {
        onError(err);
      }
    },

    // One day, today unless told; only a day kept can be asked for, so a request names no other file.
    read(day) {
      if (getDays() === null) throw Object.assign(new Error('the timeline is off: turn it on in Settings, Sessions'), { status: 404 });
      const current = dayOf(now());
      const known = [...new Set([current, ...kept()])];
      const asked = day ?? current;
      if (!known.includes(asked)) throw Object.assign(new Error('that day is not kept'), { status: 404 });
      return { day: asked, today: current, days: known, steps: stepsOf(asked).filter((s) => s.kind !== 'day'), ...carriedInto(asked) };
    },
  };
}
