import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipboardActionOf } from '../public/keys.js';

const key = (code, mods = {}) => ({ type: 'keydown', code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

test('Ctrl+C copies only while text is selected; otherwise it is the interrupt', () => {
  assert.equal(clipboardActionOf(key('KeyC', { ctrlKey: true }), true), 'copy');
  assert.equal(clipboardActionOf(key('KeyC', { ctrlKey: true }), false), null);
});

test('Ctrl+Shift+C never reaches the session or the browser inspector', () => {
  assert.equal(clipboardActionOf(key('KeyC', { ctrlKey: true, shiftKey: true }), true), 'copy');
  assert.equal(clipboardActionOf(key('KeyC', { ctrlKey: true, shiftKey: true }), false), 'ignore');
});

test('Ctrl+V and Shift+Insert paste', () => {
  assert.equal(clipboardActionOf(key('KeyV', { ctrlKey: true }), false), 'paste');
  assert.equal(clipboardActionOf(key('Insert', { shiftKey: true }), false), 'paste');
});

test('other keys, Alt chords and key releases are left alone', () => {
  assert.equal(clipboardActionOf(key('KeyA', { ctrlKey: true }), true), null);
  assert.equal(clipboardActionOf(key('KeyC', { ctrlKey: true, altKey: true }), true), null);
  assert.equal(clipboardActionOf({ ...key('KeyC', { ctrlKey: true }), type: 'keyup' }, true), null);
});

test('the age of a session reads as seconds, minutes, hours or days', async () => {
  const { ageLabel } = await import('../public/keys.js');
  const now = Date.parse('2026-01-10T12:00:00Z');
  const ago = (ms) => new Date(now - ms).toISOString();
  assert.equal(ageLabel(ago(5_000), now), '5s');
  assert.equal(ageLabel(ago(5 * 60_000), now), '5m');
  assert.equal(ageLabel(ago(3 * 3_600_000), now), '3h');
  assert.equal(ageLabel(ago(2 * 86_400_000), now), '2d');
  assert.equal(ageLabel(undefined, now), '');
});
