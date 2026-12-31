import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConversations } from '../src/server/conversation.js';

const at = (n) => new Date(Date.UTC(2026, 11, 27, 10, 0, n)).toISOString();
const mine = (n, content) => ({ type: 'user', timestamp: at(n), message: { role: 'user', content } });
const claude = (n, text) => ({ type: 'assistant', timestamp: at(n), message: { role: 'assistant', content: [{ type: 'text', text }] } });
const tool = (size) => ({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(size) }] } });
const written = (lines) => lines.map((l) => `${JSON.stringify(l)}\n`).join('');

function setup(lines) {
  const transcript = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-chat-')), 'one.jsonl');
  fs.writeFileSync(transcript, written(lines));
  const session = { id: 's', state: 'idle', transcript };
  return { session, transcript, add: (...more) => fs.appendFileSync(transcript, written(more)), chat: createConversations({ getSessions: () => [session] }) };
}
const texts = (page) => page.messages.map((m) => m.text);

test('a conversation keeps its line breaks, and says who wrote each message', async () => {
  const { chat } = setup([mine(1, 'fix it\n\nplease'), tool(10), claude(2, 'Done:\n- a\n- b')]);
  const page = await chat.read('s');
  assert.deepEqual(page.messages.map(({ id, ...m }) => m), [{ mine: true, at: at(1), text: 'fix it\n\nplease' }, { mine: false, at: at(2), text: 'Done:\n- a\n- b' }]);
  assert.deepEqual([page.conversation, page.more], ['one', false]);
});

test('a long conversation comes in pages from its end, which meet without a gap or a repeat, across chunks and long lines', async () => {
  const all = Array.from({ length: 100 }, (_, i) => claude(i, `answer ${i} \u00e9`));
  const { chat } = setup(all.flatMap((m, i) => (i % 9 ? [m] : [tool(300_000), m])));
  let page = await chat.read('s');
  const seen = texts(page);
  assert.equal(page.messages.length, 40);
  while (page.more) {
    page = await chat.read('s', { before: String(page.from), conversation: 'one' });
    seen.unshift(...texts(page));
  }
  assert.deepEqual(seen, all.map((m) => m.message.content[0].text));
});

test('what is said since a page comes alone, and a line still being written waits until it is whole', async () => {
  const { chat, add, transcript } = setup([mine(1, 'one')]);
  const page = await chat.read('s');
  add(claude(2, 'two'));
  const line = JSON.stringify(claude(3, 'three'));
  fs.appendFileSync(transcript, line.slice(0, 30));
  assert.deepEqual(texts(await chat.read('s')), ['one', 'two']);
  const next = await chat.read('s', { after: String(page.to), conversation: 'one' });
  assert.deepEqual([next.added, texts(next)], [true, ['two']]);
  fs.appendFileSync(transcript, `${line.slice(30)}\n`);
  const last = await chat.read('s', { after: String(next.to), conversation: 'one' });
  assert.deepEqual(texts(last), ['three']);
  assert.deepEqual(texts(await chat.read('s', { after: String(last.to), conversation: 'one' })), []);
});

test('another conversation, or a file that is shorter now, is read from its end again', async () => {
  const { chat, session, transcript } = setup([mine(1, 'one'), claude(2, 'two')]);
  const { to } = await chat.read('s');
  session.transcript = path.join(path.dirname(transcript), 'two.jsonl');
  fs.writeFileSync(session.transcript, written([mine(3, 'fresh')]));
  const next = await chat.read('s', { after: '1', conversation: 'one' });
  assert.deepEqual([next.conversation, next.added, texts(next)], ['two', undefined, ['fresh']]);
  assert.deepEqual(texts(await chat.read('s', { after: String(to), conversation: 'two' })), ['fresh']);
});

test('a session with nothing written has no messages, an unknown one is refused, and a very long message is cut', async () => {
  const { chat, session } = setup([claude(1, 'y'.repeat(30_000))]);
  const [message] = (await chat.read('s')).messages;
  assert.deepEqual([message.text.length, message.cut], [20_000, true]);
  session.transcript = path.join(os.tmpdir(), 'foreman-none.jsonl');
  assert.deepEqual((await chat.read('s')).messages, []);
  delete session.transcript;
  assert.deepEqual((await chat.read('s')).messages, []);
  await assert.rejects(chat.read('ghost'), { status: 404 });
});

test('the last thing said in each live session is one line, and follows the conversation', async () => {
  const { chat, session, add } = setup([mine(1, 'fix\nit')]);
  assert.deepEqual(await chat.lastLines(), { s: { mine: true, at: at(1), text: 'fix it' } });
  add(tool(10), claude(2, 'Done.\n\nAll of it'));
  assert.deepEqual(await chat.lastLines(), { s: { mine: false, at: at(2), text: 'Done. All of it' } });
  session.state = 'ended';
  assert.deepEqual(await chat.lastLines(), {});
});
