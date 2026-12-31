import fs from 'node:fs/promises';
import path from 'node:path';
import { currentTranscript, said } from './transcript.js';

const CHUNK = 256 * 1024;
const PAGE = 40;
// How far back one page looks: a long stretch of tool output has nothing said in it.
const SCAN_MAX = 16 * 1024 * 1024;
const TEXT_MAX = 20_000;
const LINE_MAX = 160;
const NEWLINE = 0x0a;

const fail = (status, message) => Object.assign(new Error(message), { status });
const NOTHING = { conversation: null, messages: [], from: 0, to: 0, more: false };

// Where its line begins in the transcript tells a message apart from the others.
function messageAt(bytes, id) {
  const message = said(bytes.toString('utf8'));
  const text = message?.text.trim();
  return text ? { id, mine: message.mine, at: message.at, text: text.slice(0, TEXT_MAX), ...(text.length > TEXT_MAX && { cut: true }) } : null;
}

async function readAt(handle, position, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

// The last messages that end before a place in the file, read from there backwards, so a long conversation costs no more
// than a short one. A line still being written is left for the next time.
async function readBack(handle, before, limit) {
  const messages = [];
  let from = before;
  let to = null;
  let tail = [];
  const take = (bytes, start) => {
    const message = to !== null && bytes.length ? messageAt(bytes, start) : null;
    if (message) messages.unshift(message);
    from = start;
  };
  let position = before;
  while (position > 0 && messages.length < limit && (to === null || from === to || to - position < SCAN_MAX)) {
    const length = Math.min(CHUNK, position);
    position -= length;
    const chunk = await readAt(handle, position, length);
    let end = chunk.length;
    for (let at = chunk.lastIndexOf(NEWLINE); at >= 0 && messages.length < limit; at = at > 0 ? chunk.lastIndexOf(NEWLINE, at - 1) : -1) {
      take(Buffer.concat([chunk.subarray(at + 1, end), ...tail]), position + at + 1);
      to ??= position + at + 1;
      tail = [];
      end = at;
    }
    tail.unshift(chunk.subarray(0, end));
  }
  if (position === 0 && messages.length < limit) take(Buffer.concat(tail), 0);
  return { messages, from, to: to ?? 0, more: from > 0 };
}

// What was written after a place in the file.
async function readOn(handle, after, size) {
  const bytes = await readAt(handle, after, size - after);
  const messages = [];
  let start = 0;
  for (let at = bytes.indexOf(NEWLINE); at >= 0; at = bytes.indexOf(NEWLINE, start)) {
    const message = messageAt(bytes.subarray(start, at), after + start);
    if (message) messages.push(message);
    start = at + 1;
  }
  return { messages, to: after + start };
}

const whole = (value) => (/^\d{1,15}$/.test(value ?? '') ? Number(value) : null);

// The conversation a session is in, for reading it as a chat: my prompts and what Claude said, line breaks included. A
// page is its last messages, those before one it has, or what was said since.
export function createConversations({ getSessions }) {
  const lastLines = new Map();

  async function withFile(session, read) {
    const file = currentTranscript(session);
    const handle = await fs.open(file, 'r');
    try {
      return await read(handle, (await handle.stat()).size, path.basename(file, '.jsonl'));
    } finally {
      await handle.close();
    }
  }

  async function lastLine(session) {
    return withFile(session, async (handle, size, conversation) => {
      const key = `${conversation}:${size}`;
      const known = lastLines.get(session.id);
      if (known?.key === key) return known.line;
      const { messages } = await readBack(handle, size, 1);
      const last = messages.at(-1);
      const line = last ? { mine: last.mine, at: last.at, text: last.text.replace(/\s+/g, ' ').slice(0, LINE_MAX) } : null;
      lastLines.set(session.id, { key, line });
      return line;
    });
  }

  return {
    async read(id, { before, after, conversation: known } = {}) {
      const session = getSessions().find((s) => s.id === id);
      if (!session) throw fail(404, 'unknown session');
      if (typeof session.transcript !== 'string') return NOTHING;
      try {
        return await withFile(session, async (handle, size, conversation) => {
          const [until, since] = [whole(before), whole(after)];
          const same = known === conversation;
          if (same && since !== null && since <= size && size - since <= SCAN_MAX) return { conversation, added: true, ...await readOn(handle, since, size) };
          return { conversation, ...await readBack(handle, same && until !== null ? Math.min(until, size) : size, PAGE) };
        });
      } catch (err) {
        if (err.code === 'ENOENT') return NOTHING;
        throw err;
      }
    },

    // The last thing said in each live session, by its id.
    async lastLines() {
      const live = getSessions().filter((s) => s.state !== 'ended' && typeof s.transcript === 'string');
      for (const id of lastLines.keys()) if (!live.some((s) => s.id === id)) lastLines.delete(id);
      const lines = await Promise.all(live.map((s) => lastLine(s).catch(() => null)));
      return Object.fromEntries(live.map((s, i) => [s.id, lines[i]]).filter(([, line]) => line));
    },
  };
}
