import fs from 'node:fs';
import { isMyPrompt } from './activity.js';
import { transcriptOf } from './state.js';

const QUERY_MIN = 2;
const QUERY_MAX = 200;
// The last matches of a session are shown; the rest are only counted.
const PER_SESSION = 3;
const BEFORE = 50;
const AFTER = 140;

const fail = (message) => Object.assign(new Error(message), { status: 400 });
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
// Without case or accents, so "sesion" finds "Sesión". The sigma that ends a Greek word is the same letter: alone it folds
// to the other one, and a match would not be found again in its text.
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('\u03c2', '\u03c3');

const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const tagged = (text, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1] ?? '';

// What I typed, with a slash command as I wrote it and one run with ! without its tags; '' for what Claude Code writes in
// my name.
function typed(raw) {
  const text = raw.replace(REMINDER, '');
  if (/^\s*<command-/.test(text)) return `${tagged(text, 'command-name')} ${tagged(text, 'command-args')}`;
  if (/^\s*<bash-input>/.test(text)) return tagged(text, 'bash-input');
  return isMyPrompt(text) && !/^\s*(?:<bash-std|\[Request interrupted by user)/.test(text) ? text : '';
}

// The text of a transcript line I or Claude wrote; null for tools, their output, thinking and what subagents said. What I
// type while Claude works is kept as an attachment.
function said(line) {
  if (!/"type":\s*"(?:user|assistant|queued_command)"/.test(line) || /"type":\s*"tool_result"/.test(line)) return null;
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }
  const queued = entry?.attachment?.type === 'queued_command' && entry.attachment.commandMode === 'prompt' ? entry.attachment : null;
  const mine = entry?.type === 'user' || Boolean(queued);
  if ((!mine && entry?.type !== 'assistant') || entry.isMeta || entry.isSidechain || entry.isCompactSummary) return null;
  const content = queued ? queued.prompt : entry.message?.content;
  const text = typeof content === 'string' ? content
    : Array.isArray(content) ? content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => (mine ? typed(b.text) : b.text)).join('\n') : '';
  return { mine, at: typeof entry.timestamp === 'string' ? entry.timestamp : '', text: oneLine(mine && typeof content === 'string' ? typed(text) : text) };
}

// Where the part of a text that has the first match begins, so a long one is not folded letter by letter. The parts
// overlap by more than the longest query takes.
const PART = 4000;
const OVERLAP = 1000;
function partWith(text, needle) {
  for (let at = 0; at < text.length; at += PART - OVERLAP) if (fold(text.slice(at, at + PART)).includes(needle)) return at;
  return null;
}

// The match with some text around it. Folding changes the length of some letters, so it is done one by one to know
// where each came from.
function excerpt(text, needle) {
  const part = partWith(text, needle);
  const from = [];
  let folded = '';
  let at = part ?? 0;
  for (const char of part === null ? text : text.slice(part, part + PART)) {
    const plain = fold(char);
    for (let i = 0; i < plain.length; i++) from.push(at);
    folded += plain;
    at += char.length;
  }
  const found = Math.max(0, folded.indexOf(needle));
  const start = from[found] ?? 0;
  const end = from[found + needle.length] ?? at;
  const [head, tail] = [Math.max(0, start - BEFORE), Math.min(text.length, end + AFTER)];
  return { before: `${head ? '\u2026' : ''}${text.slice(head, start)}`, match: text.slice(start, end), after: `${text.slice(end, tail)}${tail < text.length ? '\u2026' : ''}` };
}

// The lines of a file, split only where a transcript ends them: readline also does at U+2028, which JSON leaves as it is.
async function* linesOf(file) {
  let rest = [];
  for await (const chunk of fs.createReadStream(file, 'utf8')) {
    const parts = chunk.split('\n');
    if (parts.length > 1) {
      yield rest.join('') + parts[0];
      yield* parts.slice(1, -1);
      rest = [];
    }
    rest.push(parts.at(-1));
  }
  yield rest.join('');
}

// Finds what was said in the conversations of the sessions listed, reading their transcripts line by line only when asked
// and keeping nothing of them. Each is the conversation its session is in, the one that opens with it.
export function createSearch({ getSessions }) {
  async function matchesIn(file, needle) {
    const matches = [];
    let count = 0;
    for await (const line of linesOf(file)) {
      const message = said(line);
      if (!message || !fold(message.text).includes(needle)) continue;
      count += 1;
      matches.push({ at: message.at, mine: message.mine, text: message.text });
      if (matches.length > PER_SESSION) matches.shift();
    }
    return { count, matches: matches.reverse().map(({ text, ...m }) => ({ ...m, ...excerpt(text, needle) })) };
  }

  // After a /clear nothing is written until the next prompt, and Resume goes back to the conversation it was started with.
  const fileOf = (s) => (fs.existsSync(s.transcript) ? s.transcript : transcriptOf(s, s.id));

  return {
    async find(query) {
      const text = typeof query === 'string' ? oneLine(query) : '';
      if (text.length < QUERY_MIN || text.length > QUERY_MAX) throw fail(`a search takes ${QUERY_MIN} to ${QUERY_MAX} characters`);
      const needle = fold(text);
      if (!needle) throw fail('nothing to search for');
      const found = [];
      // One after the other: a long conversation takes tens of megabytes.
      for (const s of getSessions().filter((x) => typeof x.transcript === 'string')) {
        try {
          const { count, matches } = await matchesIn(fileOf(s), needle);
          if (count) found.push({ session: s.id, count, matches });
        } catch {
          // no transcript any more, or not readable: it is not among the results
        }
      }
      return found.sort((a, b) => b.matches[0].at.localeCompare(a.matches[0].at));
    },
  };
}
