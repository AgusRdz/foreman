import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestFirst, paneTabsOf } from '../public/images.js';

const labels = (session) => paneTabsOf(session).map((t) => t.label);

test('Images is a tab only when there are some, and the only one of a session started outside foreman', () => {
  assert.deepEqual(labels({ outside: false, images: 0 }), ['Terminal', 'Changes']);
  assert.deepEqual(labels({ outside: false, images: 3 }), ['Terminal', 'Changes', 'Images (3)']);
  assert.deepEqual(labels({ outside: true, images: 1 }), ['Images (1)']);
  assert.deepEqual(labels({ outside: true, images: 0 }), []);
});

test('the newest image is first, by number and not by text, and the list given is left as it was', () => {
  const list = [{ number: 2 }, { number: 10 }, { number: 9 }];
  assert.deepEqual(newestFirst(list).map((i) => i.number), [10, 9, 2]);
  assert.equal(list[0].number, 2);
});
