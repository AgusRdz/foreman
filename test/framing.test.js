import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLineParser, encode } from '../src/framing.js';

function collect(opts) {
  const got = [];
  const bad = [];
  const parser = createLineParser((m) => got.push(m), { onInvalid: (l) => bad.push(l), ...opts });
  return { parser, got, bad };
}

test('encode ends a message with a single newline', () => {
  assert.equal(encode({ type: 'list' }), '{"type":"list"}\n');
});

test('a message split across chunks is delivered once, when its newline arrives', () => {
  const { parser, got } = collect();
  parser.push('{"type":"in');
  assert.deepEqual(got, []);
  parser.push('put","id":"a"}');
  assert.deepEqual(got, []);
  parser.push('\n');
  assert.deepEqual(got, [{ type: 'input', id: 'a' }]);
});

test('several messages in one chunk are delivered in order and a trailing partial is kept', () => {
  const { parser, got } = collect();
  parser.push('{"n":1}\n{"n":2}\n\n{"n":');
  assert.deepEqual(got, [{ n: 1 }, { n: 2 }]);
  parser.push('3}\n');
  assert.deepEqual(got, [{ n: 1 }, { n: 2 }, { n: 3 }]);
});

test('an invalid line is reported and the lines after it still arrive', () => {
  const { parser, got, bad } = collect();
  parser.push('not json\n{"n":1}\n');
  assert.deepEqual(bad, ['not json']);
  assert.deepEqual(got, [{ n: 1 }]);
});

test('a line longer than the cap makes push report overflow', () => {
  const { parser } = collect({ maxLine: 10 });
  assert.equal(parser.push('{"a":1}\n'), true);
  assert.equal(parser.push('x'.repeat(11)), false);
});
