import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipboardActionOf, isMac, setShortcutStyle, shortcutOf, withKeys } from '../public/keys.js';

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

test('Alt plus S, I, M, comma, N, J, K, G and Z are the sidebar, inbox, desktop, settings, new-session, next-waiting, palette, next-tile and large-tile shortcuts, and Alt+1 to 9 pick a session', () => {
  const alt = (code) => shortcutOf(key(code, { altKey: true }));
  assert.deepEqual(alt('KeyS'), { action: 'sidebar' });
  assert.deepEqual(alt('KeyI'), { action: 'inbox' });
  assert.deepEqual(alt('KeyM'), { action: 'desk' });
  assert.deepEqual(alt('Comma'), { action: 'settings' });
  assert.deepEqual(alt('KeyN'), { action: 'new' });
  assert.deepEqual(alt('KeyK'), { action: 'palette' });
  assert.deepEqual(alt('KeyJ'), { action: 'next-waiting' });
  assert.deepEqual(alt('KeyG'), { action: 'next-tile' });
  assert.deepEqual(alt('KeyZ'), { action: 'large-tile' });
  assert.deepEqual(alt('Digit1'), { action: 'session', index: 0 });
  assert.deepEqual(alt('Digit9'), { action: 'session', index: 8 });
  assert.equal(alt('Digit0'), null);
  assert.equal(alt('KeyX'), null);
});

test('Alt+Z is the key that types z, on the keyboards where it is in another place too', () => {
  const alt = (code, letter) => shortcutOf(key(code, { altKey: true, key: letter }))?.action ?? null;
  assert.deepEqual([alt('KeyZ', 'z'), alt('KeyZ', '\u03a9'), alt('KeyZ', '\u044f')], ['large-tile', 'large-tile', 'large-tile'], 'by its place when Option or the alphabet changes the letter');
  assert.deepEqual([alt('KeyY', 'z'), alt('KeyZ', 'y')], ['large-tile', null], 'German');
  assert.deepEqual([alt('KeyW', 'z'), alt('KeyZ', 'w')], ['large-tile', null], 'French');
  assert.deepEqual([alt('KeyN', 'z'), alt('KeyG', 'g')], ['new', 'next-tile'], 'another shortcut keeps its place, as on the Turkish F keyboard');
});

test('Alt+Shift+Z opens the session in focus on its own, by the key that types z', () => {
  const shift = (code, letter, mods) => shortcutOf(key(code, { altKey: true, shiftKey: true, key: letter, ...mods }));
  const open = { action: 'open-tile' };
  assert.deepEqual([shift('KeyZ', 'Z'), shift('KeyZ', '\u042f'), shift('KeyY', 'Z'), shift('KeyW', 'Z')], [open, open, open, open]);
  assert.deepEqual([shift('KeyZ', 'Y'), shift('KeyN', 'Z')], [null, null], 'the key that types another letter, and one with a shortcut of its own');
  assert.deepEqual(shift('KeyG', 'Z'), { action: 'next-tile', back: true });
  assert.deepEqual([shift('KeyZ', 'Z', { ctrlKey: true }), shift('KeyZ', 'Z', { metaKey: true })], [null, null]);
  setShortcutStyle(true);
  try {
    assert.deepEqual(shift('KeyZ', 'Z', { ctrlKey: true }), open);
    assert.equal(shift('KeyZ', 'Z'), null, 'Option+Shift types');
  } finally {
    setShortcutStyle(false);
  }
});

test('Alt+Shift+S is focus, and with the shortcuts on Control+Option it takes Control too', () => {
  const press = (mods) => shortcutOf(key('KeyS', { altKey: true, shiftKey: true, key: 'S', ...mods }));
  assert.deepEqual([press(), press({ ctrlKey: true }), press({ metaKey: true })], [{ action: 'focus' }, null, null]);
  setShortcutStyle(true);
  try {
    assert.deepEqual([press({ ctrlKey: true }), press()], [{ action: 'focus' }, null]);
    assert.equal(withKeys('Focus (Alt+Shift+S)'), 'Focus (\u2303\u2325\u21e7S)');
  } finally {
    setShortcutStyle(false);
  }
});

test('a shortcut needs Alt alone: without it, or with Ctrl, Shift or Meta, the key belongs to the page or the session', () => {
  assert.equal(shortcutOf(key('KeyS')), null);
  assert.equal(shortcutOf(key('KeyS', { altKey: true, ctrlKey: true })), null);
  assert.equal(shortcutOf(key('KeyI', { altKey: true, shiftKey: true })), null);
  assert.equal(shortcutOf(key('KeyS', { altKey: true, metaKey: true })), null);
  assert.equal(shortcutOf({ ...key('KeyS', { altKey: true }), type: 'keyup' }), null);
});

test('Shift goes back through the desktops and the sessions of one, and does nothing with the other shortcuts', () => {
  const back = [['KeyM', { action: 'desk', back: true }], ['KeyG', { action: 'next-tile', back: true }], ['KeyN', null], ['KeyX', null]];
  const press = (mods) => back.map(([code]) => shortcutOf(key(code, { altKey: true, shiftKey: true, ...mods })));
  const expected = back.map(([, shortcut]) => shortcut);
  assert.deepEqual(press(), expected);
  assert.deepEqual([press({ ctrlKey: true }), press({ metaKey: true })], [[null, null, null, null], [null, null, null, null]]);
  setShortcutStyle(true);
  try {
    assert.deepEqual(press({ ctrlKey: true }), expected);
    assert.deepEqual(press(), [null, null, null, null], 'Option+Shift types');
    assert.equal(withKeys('Alt+Shift+M, Alt+M'), '\u2303\u2325\u21e7M, \u2303\u2325M');
  } finally {
    setShortcutStyle(false);
  }
});

test('with Control+Option chosen, Option alone types, Control+Option does what Alt did, and Shift picks a desktop', () => {
  setShortcutStyle(true);
  try {
    const press = (code, mods) => shortcutOf(key(code, mods));
    assert.equal(press('KeyN', { altKey: true }), null, 'Option+N is left to type the tilde of ñ');
    assert.equal(press('Digit1', { altKey: true }), null, 'Option+1 types ¡');
    assert.deepEqual(press('KeyN', { ctrlKey: true, altKey: true }), { action: 'new' });
    assert.deepEqual(press('Digit3', { ctrlKey: true, altKey: true }), { action: 'session', index: 2 });
    assert.deepEqual(press('Digit2', { ctrlKey: true, altKey: true, shiftKey: true }), { action: 'desktop', index: 1 });
    assert.equal(press('KeyN', { ctrlKey: true, altKey: true, metaKey: true }), null);
    assert.equal(withKeys('New session (Alt+N), desktops Ctrl+Alt+1 to 9, Alt+1 to Alt+9'), 'New session (\u2303\u2325N), desktops \u2303\u2325\u21e71 to 9, \u2303\u23251 to \u2303\u23259');
  } finally {
    setShortcutStyle(false);
  }
  assert.equal(withKeys('Alt+N'), 'Alt+N', 'unchanged otherwise');
  assert.deepEqual(shortcutOf(key('KeyN', { altKey: true })), { action: 'new' });
});

test('a Mac is told apart by its platform', () => {
  assert.equal(isMac({ platform: 'MacIntel' }), true);
  assert.equal(isMac({ userAgentData: { platform: 'macOS' } }), true);
  assert.equal(isMac({ platform: 'Win32' }), false);
  // null, not undefined, which would read the navigator Node has of its own: on a Mac, that of a Mac.
  assert.equal(isMac(null), false);
});

test('Alt with the up or down arrow goes to the session above or below, and with Control+Option chosen it takes Control too', () => {
  const press = (mods) => ['ArrowUp', 'ArrowDown', 'ArrowLeft'].map((code) => shortcutOf(key(code, mods)));
  const both = [{ action: 'neighbor', back: true }, { action: 'neighbor' }, null];
  const none = [null, null, null];
  assert.deepEqual(press({ altKey: true }), both);
  for (const mods of [{}, { altKey: true, shiftKey: true }, { altKey: true, ctrlKey: true }, { altKey: true, metaKey: true }]) assert.deepEqual(press(mods), none);
  setShortcutStyle(true);
  try {
    assert.deepEqual([press({ altKey: true, ctrlKey: true }), press({ altKey: true })], [both, none]);
    assert.equal(withKeys('Alt+↑ / Alt+↓'), '⌃⌥↑ / ⌃⌥↓');
  } finally {
    setShortcutStyle(false);
  }
});
