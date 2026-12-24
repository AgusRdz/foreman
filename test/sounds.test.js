import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSounds, SOUND_MAX_BYTES, soundFile } from '../src/server/sounds.js';

function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-sounds-'));
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), Buffer.alloc(bytes));
  return dir;
}

test('every audio file in the folder is listed as own:<name>, with why one cannot be used, and other files are left out', () => {
  const dir = folder({ 'ping.mp3': 10, 'chime.WAV': 10, 'Bad Name.ogg': 10, 'ping.ogg': 10, 'huge.m4a': SOUND_MAX_BYTES + 1, 'notes.txt': 10 });
  assert.deepEqual(readSounds(dir), [
    { id: 'own:Bad Name', file: 'Bad Name.ogg', problem: 'its name must be lowercase letters, digits and dashes' },
    { id: 'own:chime', name: 'chime', file: 'chime.WAV' },
    { id: 'own:huge', file: 'huge.m4a', problem: 'it is over 1 MB' },
    { id: 'own:ping', name: 'ping', file: 'ping.mp3' },
    { id: 'own:ping', file: 'ping.ogg', problem: 'another file is called ping too' },
  ]);
  assert.deepEqual(readSounds(path.join(dir, 'missing')), []);
});

test('only a sound the folder offers is served, with its audio type, and nothing outside it can be named', () => {
  const dir = folder({ 'ping.mp3': 10, 'chime.WAV': 10, 'huge.m4a': SOUND_MAX_BYTES + 1 });
  assert.deepEqual(soundFile(dir, 'ping'), { file: path.join(dir, 'ping.mp3'), type: 'audio/mpeg' });
  assert.deepEqual(soundFile(dir, 'chime'), { file: path.join(dir, 'chime.WAV'), type: 'audio/wav' });
  for (const name of ['huge', 'gone', '../ping', 'ping.mp3', '']) assert.equal(soundFile(dir, name), undefined, name);
});
