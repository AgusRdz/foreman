import fs from 'node:fs/promises';
import path from 'node:path';
import { expandHome } from '../paths.js';

const fail = (message) => Object.assign(new Error(message), { status: 400 });

async function isFolder(dir, entry) {
  if (!entry.isSymbolicLink()) return entry.isDirectory();
  return fs.stat(path.join(dir, entry.name)).then((s) => s.isDirectory(), () => false);
}

// The subfolders of one folder, for the folder chooser; an empty path is the home folder. Hidden ones are left out, as in the repository scan.
export async function listFolders(input) {
  const wanted = expandHome(input.trim() || '~');
  if (!path.isAbsolute(wanted)) throw fail('the folder must be an absolute path or start with ~');
  const dir = path.resolve(wanted);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    throw fail(`cannot open ${dir}: ${err.code}`);
  }
  const visible = entries.filter((entry) => !entry.name.startsWith('.'));
  const keep = await Promise.all(visible.map((entry) => isFolder(dir, entry)));
  const parent = path.dirname(dir);
  return {
    path: dir,
    parent: parent === dir ? null : parent,
    folders: visible.filter((_, i) => keep[i]).map(({ name }) => ({ name, path: path.join(dir, name) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
