import fs from 'node:fs';
import path from 'node:path';

// Sounds of one's own are audio files in a folder, offered next to the built-in ones as "own:<name>". The page plays
// them; the server only lists and serves them.
export const SOUND_TYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
export const SOUND_MAX_BYTES = 1024 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const OWN_SOUND = /^own:[a-z0-9][a-z0-9-]{0,39}$/;

function readSound(dir, file, taken) {
  const ext = path.extname(file).toLowerCase();
  const name = file.slice(0, -ext.length);
  const id = `own:${name}`;
  if (!NAME.test(name)) return { id, file, problem: 'its name must be lowercase letters, digits and dashes' };
  if (taken.has(name)) return { id, file, problem: `another file is called ${name} too` };
  taken.add(name);
  let size;
  try {
    size = fs.statSync(path.join(dir, file)).size;
  } catch (err) {
    return { id, file, problem: `it cannot be read: ${err.code}` };
  }
  if (size > SOUND_MAX_BYTES) return { id, file, problem: 'it is over 1 MB' };
  return { id, name, file };
}

// Every audio file in the folder, with why one cannot be used; none when there is no folder.
export function readSounds(dir) {
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => Object.hasOwn(SOUND_TYPES, path.extname(f).toLowerCase())).sort();
  } catch {
    // no folder: no sounds of one's own
  }
  const taken = new Set();
  return files.map((file) => readSound(dir, file, taken));
}

// The file to serve for a name, only one that readSounds offers, so nothing else in the folder or out of it is reached.
export function soundFile(dir, name) {
  const sound = readSounds(dir).find((s) => s.name === name && !s.problem);
  return sound && { file: path.join(dir, sound.file), type: SOUND_TYPES[path.extname(sound.file).toLowerCase()] };
}
