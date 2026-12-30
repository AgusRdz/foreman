import fs from 'node:fs';
import path from 'node:path';

const DAYS_KEPT = 7;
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
    turned && before.state === 'waiting' && after.state === 'working' && !more('prompts') && { kind: 'goes-on' },
    answered && { kind: 'answered' },
    stopped && { kind: 'stopped', why: after.stopped.why },
    // A /clear in the middle of a turn leaves it neither answered nor stopped.
    turned && after.state === 'idle' && ['working', 'waiting'].includes(before.state) && !answered && !stopped && { kind: 'rest' },
    turned && after.state === 'ended' && { kind: 'ended' },
  ].filter(Boolean);
}

// What each session did, a file a day, for a week: when, which session, under which name and repository, and what kind of
// step. Never a prompt's text, a command or a file's name. A session dismissed since is still in its days.
export function createTimeline({ dir, now = Date.now, onError = (err) => console.error(`foreman: the timeline was not saved: ${err.message}`) }) {
  let today = null;

  const days = () => {
    try {
      return fs.readdirSync(dir).map((name) => DAY_FILE.exec(name)?.[1]).filter(Boolean).sort().reverse();
    } catch {
      return [];
    }
  };
  function firstKept() {
    const d = new Date(now());
    return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (DAYS_KEPT - 1)).getTime());
  }
  function prune() {
    for (const day of days()) if (day < firstKept()) fs.rmSync(path.join(dir, `${day}.jsonl`), { force: true });
  }
  const kept = () => days().filter((day) => day >= firstKept());

  return {
    // The number of edits goes on every step: what a turn edited is the difference between two of them.
    record(before, after) {
      const steps = stepsBetween(before, after);
      if (!steps.length) return;
      const day = dayOf(now());
      const facts = { at: new Date(now()).toISOString(), id: after.id, title: after.title, repo: path.basename(after.workspace ?? after.cwd), edits: after.activity?.edits ?? 0 };
      try {
        fs.mkdirSync(dir, { recursive: true });
        if (day !== today) prune();
        today = day;
        fs.appendFileSync(path.join(dir, `${day}.jsonl`), steps.map((step) => `${JSON.stringify({ ...facts, ...step })}\n`).join(''));
      } catch (err) {
        onError(err);
      }
    },

    // One day, today unless told; only a day kept can be asked for, so a request names no other file.
    read(day) {
      const current = dayOf(now());
      const known = [...new Set([current, ...kept()])];
      const asked = day ?? current;
      if (!known.includes(asked)) throw Object.assign(new Error('that day is not kept'), { status: 404 });
      let text = '';
      try {
        text = fs.readFileSync(path.join(dir, `${asked}.jsonl`), 'utf8');
      } catch {
        // nothing happened yet
      }
      const steps = text.split('\n').filter(Boolean).flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return []; // a line cut short by a crash
        }
      });
      return { day: asked, today: current, days: known, steps };
    },
  };
}
