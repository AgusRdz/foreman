import fs from 'node:fs';
import path from 'node:path';

export function createFavorites(file) {
  function list() {
    try {
      const paths = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(paths) ? paths : [];
    } catch {
      return [];
    }
  }
  return {
    list,
    set(repo, on) {
      const rest = list().filter((p) => p !== repo);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(on ? [...rest, repo] : rest, null, 2));
      fs.renameSync(tmp, file);
    },
  };
}
