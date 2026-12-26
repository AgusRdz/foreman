import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClaudeImages } from '../src/server/claude-images.js';

const ID = '4e01526c-9dde-4282-a517-340dd11db546';

function setup() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-img-'));
  const images = path.join(temp, 'claude-501', '-Users-me-dev-app', ID, 'images');
  fs.mkdirSync(images, { recursive: true });
  fs.writeFileSync(path.join(images, '4.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  fs.writeFileSync(path.join(images, 'notes.txt'), 'x');
  const outside = fs.mkdtempSync(path.join(os.homedir(), '.foreman-img-test-'));
  fs.mkdirSync(path.join(outside, ID, 'images'), { recursive: true });
  fs.writeFileSync(path.join(outside, ID, 'images', '1.png'), 'x');
  const sessions = [{ id: ID }];
  const store = createClaudeImages({ getSessions: () => sessions, roots: [temp], maxBytes: 1000 });
  return { temp, images, outside, sessions, store, link: (file) => pathToFileURL(file).href };
}

test('an image in the images folder of a known session, inside a temp folder, is handed over with its type', () => {
  const { images, store, link, outside } = setup();
  const found = store.find(link(path.join(images, '4.png')));
  assert.equal(found.type, 'image/png');
  assert.equal(found.bytes, 8);
  assert.equal(found.file, fs.realpathSync(path.join(images, '4.png')));
  fs.rmSync(outside, { recursive: true });
});

test('anything else is refused: another extension, another folder, an unknown session, outside a temp folder, missing or too big', () => {
  const { images, store, link, outside, temp } = setup();
  const refused = (value, status) => assert.throws(() => store.find(value), { status }, String(value));
  refused('https://example.com/4.png', 400);
  refused('not a url', 400);
  refused(link(path.join(images, 'notes.txt')), 404);
  refused(link(path.join(images, '..', '4.png')), 404);
  refused(link(path.join(temp, 'claude-501', 'x', 'other-session', 'images', '4.png')), 404);
  refused(link(path.join(outside, ID, 'images', '1.png')), 404);
  refused(link(path.join(images, '9.png')), 404);
  fs.writeFileSync(path.join(images, '5.png'), Buffer.alloc(2000));
  refused(link(path.join(images, '5.png')), 404);
  fs.symlinkSync(path.join(outside, ID, 'images', '1.png'), path.join(images, '6.png'));
  refused(link(path.join(images, '6.png')), 404);
  fs.rmSync(outside, { recursive: true });
});

test('a session\'s images are listed by number, as links the same store hands over, and only for a known session', () => {
  const { images, store, outside } = setup();
  fs.writeFileSync(path.join(images, '10.png'), 'x');
  fs.writeFileSync(path.join(images, '2.jpg'), 'x');
  const list = store.list(ID);
  assert.deepEqual(list.map((i) => i.number), [2, 4, 10]);
  assert.equal(store.find(list[1].url).type, 'image/png');
  assert.throws(() => store.list('other-session'), { status: 404 });
  fs.rmSync(outside, { recursive: true });
});

test('a dismissed session\'s temp folders go, and nothing beside them', () => {
  const { temp, images, store, outside } = setup();
  const other = path.join(temp, 'claude-501', '-Users-me-dev-app', 'other-session-id', 'images');
  fs.mkdirSync(other, { recursive: true });
  assert.equal(store.removeConversation(ID), 1);
  assert.equal(fs.existsSync(path.dirname(images)), false);
  assert.ok(fs.existsSync(other));
  assert.equal(store.removeConversation('../..'), 0);
  assert.ok(fs.existsSync(path.join(outside, ID)), 'a folder outside the temp roots stays');
  fs.rmSync(outside, { recursive: true });
});

test('after a /clear a session lists the images of the conversation it is in, and hands over those of every one it was in', () => {
  const { temp, images, outside, sessions, store, link } = setup();
  const imagesOf = (conversation) => {
    const folder = path.join(temp, 'claude-501', '-Users-me-dev-app', conversation, 'images');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, '1.png'), 'x');
    return folder;
  };
  const [second, third, stranger] = ['conversation-2', 'conversation-3', 'conversation-4'].map(imagesOf);
  sessions[0] = { id: ID, conversation: 'conversation-3', conversations: ['conversation-2', 'conversation-3'] };
  assert.deepEqual(store.list(ID).map((i) => i.url), [link(path.join(fs.realpathSync(third), '1.png'))]);
  for (const file of [path.join(images, '4.png'), path.join(second, '1.png'), path.join(third, '1.png')]) assert.equal(store.find(link(file)).type, 'image/png');
  assert.throws(() => store.find(link(path.join(stranger, '1.png'))), { status: 404 });
  fs.rmSync(outside, { recursive: true });
});
