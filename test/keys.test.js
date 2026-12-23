import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipboardActionOf, shortcutOf } from '../public/keys.js';

const key = (code, mods = {}) => ({ type: 'keydown', code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

test('Ctrl+Alt+1 to 9 pick a desktop, but not when AltGr types a character, nor with another modifier', () => {
  const ctrlAlt = (code, mods = {}) => shortcutOf(key(code, { ctrlKey: true, altKey: true, ...mods }));
  assert.deepEqual(ctrlAlt('Digit1'), { action: 'desktop', index: 0 });
  assert.deepEqual(ctrlAlt('Digit9'), { action: 'desktop', index: 8 });
  assert.equal(ctrlAlt('Digit2', { getModifierState: (name) => name === 'AltGraph' }), null);
  assert.equal(ctrlAlt('Digit2', { shiftKey: true }), null);
  assert.equal(ctrlAlt('KeyQ'), null);
  assert.equal(ctrlAlt('Digit0'), null);
});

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

test('Shift+Enter is a line break, and Enter alone or with Ctrl is left to the session', () => {
  assert.equal(clipboardActionOf(key('Enter', { shiftKey: true }), false), 'newline');
  assert.equal(clipboardActionOf(key('Enter'), false), null);
  assert.equal(clipboardActionOf(key('Enter', { shiftKey: true, ctrlKey: true }), false), null);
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

test('Alt plus S, I, M, comma, N, J and K are the sidebar, inbox, desktop, settings, new-session, next-waiting and palette shortcuts, and Alt+1 to 9 pick a session', () => {
  const alt = (code) => shortcutOf(key(code, { altKey: true }));
  assert.deepEqual(alt('KeyS'), { action: 'sidebar' });
  assert.deepEqual(alt('KeyI'), { action: 'inbox' });
  assert.deepEqual(alt('KeyM'), { action: 'desk' });
  assert.deepEqual(alt('Comma'), { action: 'settings' });
  assert.deepEqual(alt('KeyN'), { action: 'new' });
  assert.deepEqual(alt('KeyK'), { action: 'palette' });
  assert.deepEqual(alt('KeyJ'), { action: 'next-waiting' });
  assert.deepEqual(alt('Digit1'), { action: 'session', index: 0 });
  assert.deepEqual(alt('Digit9'), { action: 'session', index: 8 });
  assert.equal(alt('Digit0'), null);
  assert.equal(alt('KeyX'), null);
});

test('a shortcut needs Alt alone: without it, or with Ctrl, Shift or Meta, the key belongs to the page or the session', () => {
  assert.equal(shortcutOf(key('KeyS')), null);
  assert.equal(shortcutOf(key('KeyS', { altKey: true, ctrlKey: true })), null);
  assert.equal(shortcutOf(key('KeyS', { altKey: true, shiftKey: true })), null);
  assert.equal(shortcutOf(key('KeyS', { altKey: true, metaKey: true })), null);
  assert.equal(shortcutOf({ ...key('KeyS', { altKey: true }), type: 'keyup' }), null);
});
