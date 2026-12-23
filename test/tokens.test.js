import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contextWindowOf, createTokenMeter } from '../src/server/tokens.js';

const NEW = 'claude-opus-5-1';

const assistant = (id, usage, { model = NEW, text = 'ok' } = {}) => JSON.stringify({
  type: 'assistant', message: { id, model, role: 'assistant', content: [{ type: 'text', text }], usage },
}) + '\n';
const usage = (input, output, cacheRead = 0, cacheCreation = 0) => ({
  input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheCreation,
});

function setup({ chunkSize } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-tok-'));
  const file = path.join(dir, 's.jsonl');
  const sessions = [{ id: 's1', state: 'working', transcript: file }];
  const meter = createTokenMeter({ getSessions: () => sessions, chunkSize });
  return { dir, file, sessions, meter, add: (text) => fs.appendFileSync(file, text) };
}

test('the window is 1M for current models and 200K for Haiku and older families unless the id asks for [1m]', () => {
  for (const model of ['claude-opus-5-1', 'claude-sonnet-5', 'claude-opus-4-6', 'claude-sonnet-4-7', 'claude-opus-4-10', 'claude-fable-1', 'some-future-model', null, undefined]) {
    assert.equal(contextWindowOf(model), 1_000_000, String(model));
  }
  for (const model of ['claude-haiku-4-5', 'claude-haiku-5-0', 'claude-3-5-sonnet-20241022', 'claude-3-opus', 'claude-sonnet-4-20250514', 'claude-opus-4-1-20250805', 'claude-sonnet-4-5-20250929', 'claude-opus-4-5', 'claude-instant-1.2']) {
    assert.equal(contextWindowOf(model), 200_000, model);
  }
  assert.equal(contextWindowOf('claude-sonnet-4-5[1m]'), 1_000_000);
});

test('each assistant message id counts once however many content blocks repeat its usage, and the latest message sets the context', async () => {
  const { meter, add } = setup();
  add(assistant('m1', usage(10, 200, 5000, 300)));
  add(assistant('m1', usage(10, 200, 5000, 300)));
  add(assistant('m2', usage(4, 50, 8000, 0)));
  add(assistant('m2', usage(4, 50, 8000, 0)));
  assert.deepEqual((await meter.read()).s1, {
    input: 14, output: 250, cacheRead: 13000, cacheCreation: 300, context: 8004, window: 1_000_000, percent: 1, model: NEW,
  });
});

test('the context fill is a percentage of the window of the latest message, capped at 100', async () => {
  const { meter, add } = setup();
  add(assistant('m1', usage(1000, 10, 339000, 0)));
  assert.equal((await meter.read()).s1.percent, 34);
  add(assistant('m2', usage(150000, 10, 0, 0), { model: 'claude-haiku-4-5' }));
  const small = (await meter.read()).s1;
  assert.deepEqual([small.window, small.percent], [200_000, 75]);
  add(assistant('m3', usage(900000, 10, 400000, 0), { model: 'claude-haiku-4-5' }));
  assert.equal((await meter.read()).s1.percent, 100);
});

test('a later read counts only the lines appended since, and a half-written last line waits for its newline', async () => {
  const { meter, add } = setup();
  add(assistant('m1', usage(1, 10)));
  assert.equal((await meter.read()).s1.output, 10);
  const next = assistant('m2', usage(2, 20));
  add(next.slice(0, 40));
  assert.equal((await meter.read()).s1.output, 10);
  add(next.slice(40));
  assert.deepEqual([(await meter.read()).s1.input, (await meter.read()).s1.output], [3, 30]);
});

test('lines are split on bytes, so a multi-byte character across a chunk boundary changes nothing', async () => {
  const text = 'café ☃ 😀 '.repeat(20);
  const lines = [assistant('m1', usage(1, 10), { text }), assistant('m2', usage(2, 20), { text }), assistant('m3', usage(3, 30), { text })];
  for (const chunkSize of [1, 7, 64, 1000]) {
    const { meter, add } = setup({ chunkSize });
    add(lines.join(''));
    const got = (await meter.read()).s1;
    assert.deepEqual([got.input, got.output], [6, 60], `chunk ${chunkSize}`);
  }
});

test('a transcript that shrank is read again from the start', async () => {
  const { meter, file, add } = setup();
  add(assistant('m1', usage(1, 100)));
  add(assistant('m2', usage(1, 100)));
  assert.equal((await meter.read()).s1.output, 200);
  fs.writeFileSync(file, assistant('m9', usage(7, 5)));
  const got = (await meter.read()).s1;
  assert.deepEqual([got.input, got.output], [7, 5]);
});

test('lines that are not usage entries, are broken, or come from a synthetic model count for nothing', async () => {
  const { meter, add } = setup();
  add('{"type":"user","message":{"content":"hi"}}\n');
  add('{"type":"assistant","message":{"id":"x","usage":{"input_tokens":\n');
  add(assistant('syn', usage(99, 99), { model: '<synthetic>' }));
  assert.deepEqual(await meter.read(), {});
  add(assistant('m1', usage(1, 2)));
  assert.equal((await meter.read()).s1.output, 2);
});

test('the latest /rename title and the latest title claude gave are passed on, also before any usage, and never from a subagent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-tok-'));
  const file = path.join(dir, 's.jsonl');
  const seen = [];
  const meter = createTokenMeter({ getSessions: () => [{ id: 's1', state: 'working', transcript: file }], onTitles: (id, titles) => seen.push([id, titles]) });
  const title = (type, field, text) => `${JSON.stringify({ type, [field]: text, sessionId: 's1' })}\n`;
  fs.appendFileSync(file, title('ai-title', 'aiTitle', 'Fix the login') + title('custom-title', 'customTitle', 'Billing'));
  assert.deepEqual(await meter.read(), {});
  assert.deepEqual(seen.at(-1), ['s1', { customTitle: 'Billing', aiTitle: 'Fix the login' }]);
  fs.appendFileSync(file, title('custom-title', 'customTitle', 'Billing v2') + title('custom-title', 'customTitle', 7) + '{"type":"ai-title","aiTitle":\n');
  fs.mkdirSync(path.join(dir, 's', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(dir, 's', 'subagents', 'a.jsonl'), title('custom-title', 'customTitle', 'from a subagent'));
  await meter.read();
  assert.deepEqual(seen.at(-1), ['s1', { customTitle: 'Billing v2', aiTitle: 'Fix the login' }]);
});

test('a missing, unreadable or unknown transcript shows nothing and never throws; so does an ended session', async () => {
  const { meter, sessions, dir, file, add } = setup();
  assert.deepEqual(await meter.read(), {});
  sessions.push({ id: 's2', state: 'working', transcript: dir }, { id: 's3', state: 'working' }, { id: 's4', state: 'ended', transcript: file });
  add(assistant('m1', usage(1, 2)));
  assert.deepEqual(Object.keys(await meter.read()), ['s1']);
});

test('two reads at once count the same appended bytes once', async () => {
  const { meter, add } = setup();
  add(assistant('m1', usage(1, 10)));
  const [a, b] = await Promise.all([meter.read(), meter.read()]);
  assert.equal(a.s1.output, 10);
  assert.equal(b.s1.output, 10);
});

test('the totals include the subagents, which leave the context alone', async () => {
  const { dir, meter, add } = setup();
  add(assistant('m1', usage(10, 200, 5000)));
  fs.mkdirSync(path.join(dir, 's', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(dir, 's', 'subagents', 'agent-1.jsonl'), assistant('a1', usage(1, 50, 90000)));
  const { s1 } = await meter.read();
  assert.deepEqual([s1.output, s1.subagentOutput, s1.input, s1.context], [250, 50, 11, 5010]);
});
