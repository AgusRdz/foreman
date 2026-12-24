import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardPlace, imageFacts, imageNumber, imageUrl, isClaudeImage } from '../public/image-preview.js';

test('a link is a pasted image when it names a numbered image in an images folder', () => {
  assert.equal(imageNumber('file:///private/tmp/claude-501/-Users-me-dev-app/4e01/images/4.png'), '4');
  assert.equal(imageNumber('file:///C:/Users/me/AppData/Local/Temp/claude/x/4e01/images/12.JPG'), '12');
  for (const uri of ['file:///tmp/a/images/notes.txt', 'file:///tmp/a/pictures/4.png', 'https://example.com/images/4.png', 'file:///tmp/images/x.png']) assert.equal(isClaudeImage(uri), false, uri);
  assert.equal(imageUrl('file:///a b/images/1.png'), '/api/claude-image?url=file%3A%2F%2F%2Fa%20b%2Fimages%2F1.png');
});

test('the facts of an image read as size, format and weight', () => {
  assert.equal(imageFacts({ width: 1280, height: 720, type: 'image/png', bytes: 154_624 }), '1280\u00d7720, PNG, 151 KB');
  assert.equal(imageFacts({ type: 'image/jpeg', bytes: 3 * 1024 * 1024 }), 'JPEG, 3.0 MB');
});

test('the card sits below and right of the pointer, or flips, and never leaves the window', () => {
  const view = { width: 1000, height: 700 };
  const card = { width: 300, height: 200 };
  assert.deepEqual(cardPlace({ x: 100, y: 100 }, card, view), { x: 114, y: 114 });
  assert.deepEqual(cardPlace({ x: 900, y: 650 }, card, view), { x: 586, y: 436 });
  assert.deepEqual(cardPlace({ x: 5, y: 5 }, { width: 2000, height: 2000 }, view), { x: 8, y: 8 });
});
