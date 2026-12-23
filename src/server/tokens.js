import fsp from 'node:fs/promises';
import path from 'node:path';

const CHUNK = 4 * 1024 * 1024;
const NEWLINE = 0x0a;
// "[1m]" asks for the long window on any model; otherwise Haiku and the generations before 4.6 have 200K.
const LONG_WINDOW = /\[1m\]$/i;
const SHORT_WINDOW = /haiku|^claude-(?:instant|[123](?:-|\.|$))|^claude-(?:opus|sonnet)-4(?:-[0-5])?(?:-\d{8})?$/i;

export const contextWindowOf = (model) => (typeof model === 'string' && !LONG_WINDOW.test(model) && SHORT_WINDOW.test(model) ? 200_000 : 1_000_000);

const count = (n) => (Number.isFinite(n) && n > 0 ? n : 0);

const emptyTotals = () => ({ offset: 0, ids: new Set(), input: 0, output: 0, cacheRead: 0, cacheCreation: 0, context: null, model: null, customTitle: null, aiTitle: null });

// /rename writes a custom-title entry and Claude Code names a session on its own with ai-title; the latest of each counts.
const TITLES = { 'custom-title': 'customTitle', 'ai-title': 'aiTitle' };

function addTitle(totals, entry) {
  const field = TITLES[entry.type];
  if (typeof entry[field] === 'string') totals[field] = entry[field];
}

// A transcript repeats an assistant message once per content block with the same usage, so each id counts once.
function addLine(totals, line) {
  const titled = line.includes('"custom-title"') || line.includes('"ai-title"');
  if (!titled && !line.includes('"usage"')) return;
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return;
  }
  if (TITLES[entry?.type]) return addTitle(totals, entry);
  const message = entry?.message;
  const usage = message?.usage;
  if (entry.type !== 'assistant' || !usage || typeof message.id !== 'string' || message.model === '<synthetic>' || totals.ids.has(message.id)) return;
  totals.ids.add(message.id);
  totals.input += count(usage.input_tokens);
  totals.output += count(usage.output_tokens);
  totals.cacheRead += count(usage.cache_read_input_tokens);
  totals.cacheCreation += count(usage.cache_creation_input_tokens);
  totals.context = count(usage.input_tokens) + count(usage.cache_read_input_tokens) + count(usage.cache_creation_input_tokens);
  totals.model = typeof message.model === 'string' ? message.model : null;
}

// Reads the bytes appended since the last call, up to the last complete line. Lines are split on bytes: a chunk may end
// inside a multi-byte character, which is only decoded once its whole line is in hand.
async function readAppended(file, previous, chunkSize) {
  const size = (await fsp.stat(file)).size;
  const totals = size < previous.offset ? emptyTotals() : previous;
  if (size === totals.offset) return totals;
  const handle = await fsp.open(file, 'r');
  try {
    let pending = Buffer.alloc(0);
    while (totals.offset < size) {
      const buffer = Buffer.alloc(Math.min(chunkSize, size - totals.offset));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, totals.offset);
      if (bytesRead <= 0) break;
      totals.offset += bytesRead;
      pending = Buffer.concat([pending, buffer.subarray(0, bytesRead)]);
      const end = pending.lastIndexOf(NEWLINE);
      if (end < 0) continue;
      for (const line of pending.toString('utf8', 0, end).split('\n')) addLine(totals, line);
      pending = pending.subarray(end + 1);
    }
    totals.offset -= pending.length;
  } finally {
    await handle.close();
  }
  return totals;
}

const subagentFiles = async (transcript) => {
  const dir = path.join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  return (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f));
};

// The context is the session's own; the totals count its subagents too.
const viewOf = (t, subagents) => {
  const sum = (name) => subagents.reduce((n, s) => n + s[name], t[name]);
  return {
    input: sum('input'), output: sum('output'), cacheRead: sum('cacheRead'), cacheCreation: sum('cacheCreation'), context: t.context,
    window: contextWindowOf(t.model), percent: Math.min(100, Math.round((t.context / contextWindowOf(t.model)) * 100)), model: t.model,
    ...(subagents.length && { subagentOutput: sum('output') - t.output }),
  };
};

// Token counts of every live session, read from its transcript with no tokens spent. A transcript that cannot be read
// is left out: the page shows nothing for it. The titles found on the way go to onTitles, the session's own, not its subagents'.
export function createTokenMeter({ getSessions, onTitles = () => {}, chunkSize = CHUNK }) {
  const files = new Map();
  const queues = new Map();

  // Reads of one file run one after the other: two at once would count the same appended bytes twice.
  function track(file) {
    const run = (queues.get(file) ?? Promise.resolve()).then(async () => {
      const next = await readAppended(file, files.get(file) ?? emptyTotals(), chunkSize);
      files.set(file, next);
      return next;
    });
    queues.set(file, run.catch(() => {}));
    return run;
  }

  return {
    async read() {
      const live = getSessions().filter((s) => s.state !== 'ended' && typeof s.transcript === 'string');
      const subagents = new Map(await Promise.all(live.map(async (s) => [s.id, await subagentFiles(s.transcript)])));
      const wanted = new Set(live.flatMap((s) => [s.transcript, ...subagents.get(s.id)]));
      for (const file of files.keys()) if (!wanted.has(file)) files.delete(file);
      const out = {};
      await Promise.all(live.map(async (s) => {
        try {
          const totals = await track(s.transcript);
          onTitles(s.id, { customTitle: totals.customTitle, aiTitle: totals.aiTitle });
          if (totals.context !== null) out[s.id] = viewOf(totals, await Promise.all(subagents.get(s.id).map(track)));
        } catch {
          // no transcript yet, or not readable: nothing to show
        }
      }));
      return out;
    },
  };
}
