import { isLive, lastActivityAt, repoName, stateLabel } from './model.js';

// The chats: the sessions that wait for me first, the one that waits longest at the top, then those with an answer I have
// not read, and the others, the one that did something last first. Parked ones ask for nothing, so they go last.
const RANK = { waiting: 0, unread: 1, other: 2, parked: 3 };
const rankOf = (s, asks) => (s.parked ? 'parked' : s.state === 'waiting' || asks ? 'waiting' : s.unread ? 'unread' : 'other');
const latest = (s, line) => [lastActivityAt(s), line?.at].filter(Boolean).sort().at(-1);

export function chatRows(sessions, lines = {}, asking = []) {
  return sessions.filter(isLive).map((s) => {
    const ask = asking.find((a) => a.session === s.id);
    const rank = rankOf(s, ask);
    const at = rank === 'waiting' ? ask?.at ?? s.waitingSince : latest(s, lines[s.id]);
    return { id: s.id, title: s.title, repo: repoName(s), rank, state: rank === 'waiting' ? 'waiting' : rank === 'unread' ? 'done' : s.state, at, line: lineOf(s, ask, lines[s.id], rank) };
  }).sort((a, b) => RANK[a.rank] - RANK[b.rank] || (a.rank === 'waiting' ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));
}

function lineOf(s, ask, line, rank) {
  if (s.parked) return `Parked: ${s.parked.reason}`;
  if (rank === 'waiting') return ask ? askTitle(ask) : s.asks ?? 'Waits for your answer';
  if (s.state === 'working' || s.state === 'starting') return s.state === 'starting' ? 'Starting\u2026' : 'Working\u2026';
  if (s.stopped) return stateLabel(s);
  return line ? `${line.mine ? 'You: ' : ''}${inlineParts(line.text).map((p) => p.text).join('')}` : 'Nothing said yet';
}

// What happened while I look at something else: sessions that began to wait, and those with a new answer.
export function newsOf(before, after, shownId) {
  return after.filter((s) => s.id !== shownId && !s.parked).flatMap((s) => {
    const was = before.find((b) => b.id === s.id);
    if (!was) return [];
    if (s.state === 'waiting' && was.state !== 'waiting') return [{ id: s.id, text: `${s.title} waits for your answer` }];
    return s.unread && !(was.unread && was.lastAnsweredAt === s.lastAnsweredAt) ? [{ id: s.id, text: `${s.title} finished its turn` }] : [];
  });
}

export const askTitle = ({ tool }) => (tool === 'AskUserQuestion' ? 'Asks you a question' : tool === 'ExitPlanMode' ? 'Has a plan for you to approve' : `Wants to use ${tool}`);

export function timeOf(at, now = new Date()) {
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return '';
  if (then.toDateString() === now.toDateString()) return then.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return now - then < 6 * 86_400_000 ? then.toLocaleDateString([], { weekday: 'short' }) : then.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

// What cannot be seen, or turns the text around it, is written out: a command must read as what it does.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
const plain = (text) => String(text).replace(HIDDEN, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);
const signed = (sign, text) => String(text).split('\n').map((line) => `${sign} ${line}`).join('\n');

// What a permission is for: a line that says it, and the texts to read before allowing it. All of the input is in them.
export function askDetails({ tool, input }) {
  const others = (of) => Object.entries(of).map(([name, value]) => `${name}: ${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`);
  let [title, texts] = ['', others(input)];
  if (tool === 'Bash' && typeof input.command === 'string') {
    const { command, description, ...rest } = input;
    [title, texts] = [description ?? '', [command, ...others(rest)]];
  } else if (tool === 'Edit' && typeof input.file_path === 'string') {
    const { file_path: file, old_string: old, new_string: next, ...rest } = input;
    [title, texts] = [file, [[old && signed('-', old), next && signed('+', next)].filter(Boolean).join('\n'), ...others(rest)]];
  } else if (tool === 'Write' && typeof input.file_path === 'string') {
    const { file_path: file, content, ...rest } = input;
    [title, texts] = [file, [content ?? '', ...others(rest)]];
  }
  return { title: plain(title), texts: texts.map(plain).filter(Boolean) };
}

// Why nothing can be written to a session now, which the server refuses too; null when it can.
export function boxClosed(session, ask) {
  if (!session || !isLive(session)) return 'This session has ended.';
  if (session.external) return 'Started outside foreman: write to it in its own terminal.';
  if (session.state === 'starting') return 'The session is still starting.';
  if (session.state === 'waiting' || ask) return 'Answer first, then write.';
  return null;
}

// ---- what Claude says, which is Markdown ----

const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*([^*\n]+?)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`)\]]*[^\s<>"'`)\].,;:!?])/g;

export function inlineParts(text) {
  const parts = [];
  let end = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > end) parts.push({ kind: 'text', text: text.slice(end, m.index) });
    if (m[1]) parts.push({ kind: 'code', text: m[2].trim() || m[2] });
    else if (m[3]) parts.push({ kind: 'strong', text: m[3] });
    else parts.push({ kind: 'link', text: m[4] ?? m[6], url: m[5] ?? m[6] });
    end = m.index + m[0].length;
  }
  if (end < text.length) parts.push({ kind: 'text', text: text.slice(end) });
  return parts;
}

// The blocks a message is drawn in. Only what reads badly as it is written is told apart: code, tables, which need their
// columns, and headings. The rest keeps its line breaks.
export function blocksOf(text) {
  const blocks = [];
  let fence = null;
  const add = (kind, line) => {
    const last = blocks.at(-1);
    if (last?.kind === kind && !last.closed && kind !== 'heading') last.text += `\n${line}`;
    else blocks.push({ kind, text: line });
  };
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark?.startsWith(fence) && line.trim() === mark) {
        fence = null;
        blocks.at(-1).closed = true;
      } else if (blocks.at(-1).empty) Object.assign(blocks.at(-1), { text: line, empty: false });
      else add('code', line);
    } else if (mark) {
      fence = mark;
      blocks.push({ kind: 'code', text: '', empty: true });
    } else if (/^#{1,6}\s+\S/.test(line)) add('heading', line.replace(/^#+\s+/, ''));
    else add(/^\s*\|.*\|\s*$/.test(line) ? 'table' : 'text', line);
  }
  return blocks.map(({ kind, text: body }) => ({ kind, text: kind === 'text' ? body.replace(/^\n+|\s+$/g, '') : body })).filter((b) => b.text);
}
