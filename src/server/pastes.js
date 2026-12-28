import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stamp } from '../stamp.js';

// The names savePaste and saveDrop give, so the cleanup takes no other file.
const KEPT_NAME = /^(\d{8}-\d{6}-\d{3}|[\w-]+-[0-9a-f]{8})\.\w+$/;
const KEPT_MS = 24 * 3600_000;
const NAME_MAX = 60;
const BINARY_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'pdf']);

// The extension a file's content calls for, 'text' when it is text of any kind, or null.
export function kindOf(bytes) {
  const starts = (text, at = 0) => bytes.toString('latin1', at, at + text.length) === text;
  if (starts('\x89PNG\r\n\x1a\n')) return 'png';
  if (starts('\xff\xd8\xff')) return 'jpg';
  if (starts('GIF87a') || starts('GIF89a')) return 'gif';
  if (starts('RIFF') && starts('WEBP', 8)) return 'webp';
  // Two letters any text can start with, so its four reserved bytes are looked at too.
  if (starts('BM') && starts('\0\0\0\0', 6)) return 'bmp';
  if (starts('%PDF-')) return 'pdf';
  if (starts('\xff\xfe') || starts('\xfe\xff') || !bytes.includes(0)) return 'text';
  return null;
}

// The name stays recognizable, with nothing in it that a terminal or Claude could read as more than a name.
export function dropName(name, kind, id) {
  const { name: base, ext } = path.parse(name);
  const clean = base.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9_]+/g, '-').slice(0, NAME_MAX).replace(/^-+|-+$/g, '');
  const own = ext.slice(1).toLowerCase();
  const textExt = /^[a-z0-9]{1,10}$/.test(own) && !BINARY_EXTS.has(own) ? own : 'txt';
  return `${clean || 'file'}-${id}.${kind === 'text' ? textExt : kind}`;
}

function save(home, name, bytes) {
  const dir = path.join(home, 'pastes');
  fs.mkdirSync(dir, { recursive: true });
  for (const old of fs.readdirSync(dir).filter((f) => KEPT_NAME.test(f) && Date.now() - fs.statSync(path.join(dir, f)).mtimeMs > KEPT_MS)) fs.rmSync(path.join(dir, old), { force: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}

export const savePaste = (home, ext, bytes) => save(home, `${stamp(new Date())}.${ext}`, bytes);

export function saveDrop(home, name, bytes) {
  const kind = kindOf(bytes);
  if (!kind) throw Object.assign(new Error('only images, PDFs and text files can be dropped'), { status: 415 });
  return save(home, dropName(name, kind, randomBytes(4).toString('hex')), bytes);
}
