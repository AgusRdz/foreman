const TTL_MS = 5 * 60_000;
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const USED = /(\d+(?:\.\d+)?)\s*%\s*used/i;

const LABEL_LINE = /\bCurrent (?:session|week)\b/i;

// The percentage under a label: on its own line, or on the lines below it until the next label (a bar and its
// percentage sit under the title in the dialog). Null when there is none or it is not a percentage.
function percentUnder(lines, label) {
  const at = lines.findIndex((l) => label.test(l));
  if (at < 0) return null;
  for (let i = at; i < lines.length && (i === at || !LABEL_LINE.test(lines[i])); i++) {
    const match = USED.exec(lines[i]);
    if (match) return Number(match[1]) <= 100 ? Number(match[1]) : null;
  }
  return null;
}

// Reads the text of `claude -p "/usage"`: the 5-hour session and the weekly all-models window.
export function parseUsage(text) {
  const lines = String(text).replace(ANSI, '').split(/\r?\n/);
  return {
    fiveHour: percentUnder(lines, /\bCurrent session\b/i),
    sevenDay: percentUnder(lines, /\bCurrent week\s*\(all models\)/i),
  };
}

// One shared answer per five minutes: the page's meter and the auto-review both read it, and each read starts claude.
export function createUsageReader({ run, now, ttlMs = TTL_MS }) {
  let cached = null;
  let pending = null;

  async function fetchOnce() {
    let answer;
    try {
      const parsed = parseUsage(await run('claude', ['-p', '/usage']));
      answer = parsed.fiveHour === null && parsed.sevenDay === null ? { ...parsed, error: 'could not read the usage numbers from claude' } : parsed;
    } catch (err) {
      answer = { fiveHour: null, sevenDay: null, error: err.message };
    }
    cached = { ...answer, readAt: new Date(now()).toISOString() };
    return cached;
  }

  return {
    read({ fresh = false } = {}) {
      if (!pending && !fresh && cached && now() - Date.parse(cached.readAt) < ttlMs) return Promise.resolve(cached);
      pending ??= fetchOnce().finally(() => { pending = null; });
      return pending;
    },
  };
}
