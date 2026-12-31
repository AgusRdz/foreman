import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askDetails, blocksOf, boxClosed, chatRows, inlineParts, timeOf } from '../public/phone-model.js';

const at = (n) => `2026-12-27T10:${String(n).padStart(2, '0')}:00.000Z`;
const session = (id, more = {}) => ({ id, title: id, cwd: `/code/${id}`, state: 'idle', createdAt: at(0), ...more });

test('the chats: those waiting first, the longest wait on top, then unread, then the latest, parked last and none ended', () => {
  const rows = chatRows([
    session('old', { lastAnsweredAt: at(1) }), session('gone', { state: 'ended' }), session('parked', { state: 'waiting', waitingSince: at(1), parked: { reason: 'CI' } }),
    session('busy', { state: 'working', lastAnsweredAt: at(9) }), session('new', { unread: true, lastAnsweredAt: at(3) }),
    session('late', { state: 'waiting', waitingSince: at(8), asks: 'Wants to run npm test' }), session('early', { state: 'waiting', waitingSince: at(2) }),
  ], { old: { mine: true, text: 'thanks', at: at(1) }, new: { mine: false, text: 'All **done**', at: at(3) } });
  assert.deepEqual(rows.map((r) => [r.id, r.state, r.line]), [
    ['early', 'waiting', 'Waits for your answer'], ['late', 'waiting', 'Wants to run npm test'], ['new', 'done', 'All done'],
    ['busy', 'working', 'Working\u2026'], ['old', 'idle', 'You: thanks'], ['parked', 'waiting', 'Parked: CI'],
  ]);
});

test('a session with a permission open waits, even before Claude says so', () => {
  const [row] = chatRows([session('a', { state: 'working' })], {}, [{ session: 'a', tool: 'Bash', at: at(5) }]);
  assert.deepEqual([row.state, row.line, row.at], ['waiting', 'Wants to use Bash', at(5)]);
});

test('nothing is written to a session that waits, is outside foreman, starts or has ended', () => {
  assert.equal(boxClosed(session('a')), null);
  assert.equal(boxClosed(session('a', { state: 'working' })), null);
  assert.match(boxClosed(session('a', { state: 'waiting' })), /Answer first/);
  assert.match(boxClosed(session('a', { state: 'working' }), { id: 'p' }), /Answer first/);
  assert.match(boxClosed(session('a', { external: true })), /outside/);
  assert.match(boxClosed(session('a', { state: 'starting' })), /starting/);
  assert.match(boxClosed(undefined), /ended/);
});

test('code, tables and headings are told apart, and the rest keeps its line breaks', () => {
  assert.deepEqual(blocksOf('# Done\nI ran it:\n\n```sh\nnpm test\n\n# not a heading\n```\n```\nx\n```\n| a | b |\n| - | - |\n\n- one\n- two\n'), [
    { kind: 'heading', text: 'Done' }, { kind: 'text', text: 'I ran it:' }, { kind: 'code', text: 'npm test\n\n# not a heading' }, { kind: 'code', text: 'x' },
    { kind: 'table', text: '| a | b |\n| - | - |' }, { kind: 'text', text: '- one\n- two' },
  ]);
  assert.deepEqual(blocksOf('```js\nstill open'), [{ kind: 'code', text: 'still open' }]);
});

test('code, bold and links in a line; only web addresses become links', () => {
  assert.deepEqual(inlineParts('run `a **b**` and **this**, see [docs](https://x.dev/a) or https://y.dev/b. [no](javascript:alert(1))'), [
    { kind: 'text', text: 'run ' }, { kind: 'code', text: 'a **b**' }, { kind: 'text', text: ' and ' }, { kind: 'strong', text: 'this' }, { kind: 'text', text: ', see ' },
    { kind: 'link', text: 'docs', url: 'https://x.dev/a' }, { kind: 'text', text: ' or ' }, { kind: 'link', text: 'https://y.dev/b', url: 'https://y.dev/b' }, { kind: 'text', text: '. [no](javascript:alert(1))' },
  ]);
});

test('the time of today, the day of this week and the date before that', () => {
  const now = new Date(2026, 11, 30, 12);
  assert.match(timeOf(new Date(2026, 11, 30, 9, 5).toISOString(), now), /9:05/);
  assert.match(timeOf(new Date(2026, 11, 28, 9).toISOString(), now), /^\D+$/);
  assert.match(timeOf(new Date(2026, 10, 2, 9).toISOString(), now), /2/);
  assert.equal(timeOf(undefined, now), '');
});

test('all that a permission is for is shown, and what could hide in it is written out', () => {
  assert.deepEqual(askDetails({ tool: 'Bash', input: { command: 'rm -rf build', description: 'Clean', run_in_background: true } }), { title: 'Clean', texts: ['rm -rf build', 'run_in_background: true'] });
  assert.deepEqual(askDetails({ tool: 'Edit', input: { file_path: '/a.js', old_string: 'a\nb', new_string: 'c', replace_all: true } }), { title: '/a.js', texts: ['- a\n- b\n+ c', 'replace_all: true'] });
  assert.deepEqual(askDetails({ tool: 'Write', input: { file_path: '/a.js', content: 'x' } }), { title: '/a.js', texts: ['x'] });
  assert.deepEqual(askDetails({ tool: 'mcp__db__run', input: { sql: 'drop', opts: { force: true } } }), { title: '', texts: ['sql: drop', 'opts: {\n  "force": true\n}'] });
  assert.deepEqual(askDetails({ tool: 'Bash', input: { command: 'ls \u202egnp\x1b[2K\r' } }).texts, ['ls \\u{202e}gnp\\u{1b}[2K\\u{d}']);
});
