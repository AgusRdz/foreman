import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSearch } from '../src/server/search.js';

const at = (n) => `2026-12-27T10:00:${String(n).padStart(2, '0')}.000Z`;
const mine = (n, content, more = {}) => ({ type: 'user', timestamp: at(n), message: { role: 'user', content }, ...more });
const claude = (n, text, more = {}) => ({ type: 'assistant', timestamp: at(n), message: { role: 'assistant', content: [{ type: 'text', text }] }, ...more });

function setup(conversations) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-search-'));
  const sessions = Object.entries(conversations).map(([id, lines]) => {
    const transcript = path.join(dir, `${id}.jsonl`);
    fs.writeFileSync(transcript, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'));
    return { id, transcript };
  });
  return { sessions, find: createSearch({ getSessions: () => sessions }).find };
}
const texts = (found) => found.flatMap((f) => f.matches.map((m) => m.before + m.match + m.after));

test('my prompts and the answers of Claude are found, the newest conversation first, without case or accents', async () => {
  const { find } = setup({
    old: [mine(1, 'La sesi\u00f3n de ayer'), claude(2, 'Nada')],
    recent: [mine(3, 'otra cosa'), claude(4, 'Esa SESION\n\nsigue abierta')],
  });
  const found = await find(' sesion ');
  assert.deepEqual(found.map((f) => [f.session, f.count]), [['recent', 1], ['old', 1]]);
  assert.deepEqual(found[0].matches, [{ at: at(4), mine: false, before: 'Esa ', match: 'SESION', after: ' sigue abierta' }]);
  assert.deepEqual(found[1].matches, [{ at: at(1), mine: true, before: 'La ', match: 'sesi\u00f3n', after: ' de ayer' }]);
  assert.equal((await find('SESIO\u0301N')).length, 2);
  assert.deepEqual(await find('missing'), []);
});

test('tools and their output, thinking, subagents, summaries and what Claude Code sends in my name are left out', async () => {
  const { find } = setup({
    s: [
      mine(1, [{ type: 'tool_result', content: 'needle' }]),
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'needle' } }, { type: 'thinking', thinking: 'needle' }] } },
      claude(2, 'needle', { isSidechain: true }), mine(3, 'needle', { isMeta: true }), mine(4, 'needle', { isCompactSummary: true }),
      mine(5, '<task-notification>needle</task-notification>'), mine(6, '<bash-stdout>needle</bash-stdout>'), mine(7, 'hi <system-reminder>needle</system-reminder>'),
      { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: 'needle' } },
      { type: 'last-prompt', lastPrompt: 'needle' }, 'not json needle "type":"user"', '',
    ],
  });
  assert.deepEqual(await find('needle'), []);
});

test('a slash command is found as it was typed, and so is the text next to an image', async () => {
  const { find } = setup({ s: [
    mine(1, '<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the login page</command-args>'),
    mine(2, [{ type: 'image', source: {} }, { type: 'text', text: 'login broken here' }]),
  ] });
  assert.deepEqual(texts(await find('login')), ['login broken here', '/review the login page']);
  assert.deepEqual(await find('command-args'), []);
});

test('a command run with ! is found without its tags, and the note of an interruption is no prompt', async () => {
  const { find } = setup({ s: [
    mine(1, '<bash-input>git status</bash-input>'), mine(2, '[Request interrupted by user]'), mine(3, [{ type: 'text', text: '[Request interrupted by user for tool use]' }]),
    mine(4, 'why was it interrupted?'),
  ] });
  assert.deepEqual(texts(await find('git status')), ['git status']);
  assert.deepEqual(await find('bash'), []);
  assert.deepEqual(texts(await find('interrupted')), ['why was it interrupted?']);
});

test('a prompt is found when it was typed while Claude worked, after a reminder, or with a line separator in it', async () => {
  const { find } = setup({ s: [
    { type: 'attachment', timestamp: at(1), attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'login one' } },
    { type: 'attachment', timestamp: at(2), attachment: { type: 'queued_command', commandMode: 'prompt', prompt: [{ type: 'text', text: 'login two' }] } },
    mine(3, '<system-reminder>context</system-reminder>\nlogin three'), mine(4, 'pasted\u2028login four'),
  ] });
  const [{ count, matches }] = await find('login');
  assert.equal(count, 4);
  assert.ok(matches.every((m) => m.mine));
  assert.deepEqual(texts(await find('one')), ['login one']);
});

test('a line longer than what is read at once is found whole', async () => {
  const { find } = setup({ s: [claude(1, `${'\u00e9 '.repeat(200_000)}needle`), claude(2, 'needle')] });
  assert.equal((await find('needle'))[0].count, 2);
});

test('after a /clear with nothing said yet, the conversation Resume goes back to is searched', async () => {
  const { sessions, find } = setup({ s: [mine(1, 'needle')] });
  sessions[0].transcript = path.join(path.dirname(sessions[0].transcript), 'new.jsonl');
  assert.equal((await find('needle')).length, 1);
});

test('the last three matches of a session are shown and all are counted, each with some text around it', async () => {
  const { find } = setup({ s: Array.from({ length: 5 }, (_, i) => claude(i, `${'a '.repeat(100)}needle${i} ${'b '.repeat(200)}`)) });
  const [{ count, matches }] = await find('needle');
  assert.equal(count, 5);
  assert.deepEqual(matches.map((m) => m.after.slice(0, 1)), ['4', '3', '2']);
  assert.ok(matches.every((m) => m.before.length <= 51 && m.before.startsWith('\u2026') && m.after.length <= 141 && m.after.endsWith('\u2026')));
});

test('a match far into a long message is shown with the text around it, also across the parts it is read in', async () => {
  for (const before of [2_995, 3_998, 50_000]) {
    const { find } = setup({ s: [mine(1, `${'\u00e9'.repeat(before)} the n\u00e9edle is here`)] });
    const [{ matches: [m] }] = await find('needle is');
    assert.deepEqual([m.before.slice(-5), m.match, m.after], [' the ', 'n\u00e9edle is', ' here'], String(before));
  }
});

test('letters that change length without case or accents do not shift the match', async () => {
  const { find } = setup({ s: [mine(1, '\u0130\u0130 \ud83d\ude80 \ufb01n e\u0301te\u0301 here')] });
  const [{ matches: [m] }] = await find('ete');
  assert.deepEqual([m.match.normalize('NFC'), m.after], ['\u00e9t\u00e9', ' here']);
  const greek = setup({ s: [mine(1, 'first \u039f\u0394\u039f\u03a3 last')] });
  assert.equal((await greek.find('\u03bf\u03b4\u03bf\u03c2'))[0].matches[0].match, '\u039f\u0394\u039f\u03a3');
});

test('a session with no transcript, or one that is gone, does not stop the others; a query has 2 to 200 characters', async () => {
  const { sessions, find } = setup({ s: [mine(1, 'needle')] });
  sessions.unshift({ id: 'new' }, { id: 'gone', transcript: path.join(os.tmpdir(), 'foreman-none.jsonl') });
  assert.deepEqual((await find('needle')).map((f) => f.session), ['s']);
  for (const query of [null, '', ' a ', 'x'.repeat(201)]) await assert.rejects(find(query), { status: 400 });
  await assert.rejects(find('\u0301\u0301'), { status: 400 });
});
