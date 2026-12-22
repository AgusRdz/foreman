import fs from 'node:fs';
import path from 'node:path';
import { eachLimit } from './item.js';

const AT_ONCE = 4;

const split = (remote) => {
  const [host, ...rest] = remote.split('/');
  return { host, owner: rest.slice(0, -1).join('/'), name: rest.at(-1), path: rest.join('/') };
};

// A renamed or moved project keeps its id, while a clone made before still has the old path as its origin. Only clones
// that share the item's owner or its name are asked about, once each: the answers are kept in the file.
export function createRenamed(file) {
  let ids = {};
  try {
    ids = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // none yet
  }
  const failed = new Set();

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ids, null, 2));
    fs.renameSync(tmp, file);
  }

  // Returns the clone path for each item remote that only an old origin matches.
  return async function find(items, repos, lookups) {
    const clones = repos.filter((r) => r.remote);
    const known = new Set(clones.map((r) => r.remote));
    const lost = items.filter((i) => i.projectId && !known.has(i.remote));
    const related = (item) => clones.filter((r) => {
      const [a, b] = [split(item.remote), split(r.remote)];
      return a.host === b.host && (a.owner === b.owner || a.name === b.name);
    });
    const asks = new Map(lost.flatMap((item) => related(item).map((r) => [r.remote, lookups[item.source]])).filter(([remote, lookup]) => lookup && !ids[remote] && !failed.has(remote)));
    await eachLimit([...asks], AT_ONCE, async ([remote, lookup]) => {
      try {
        ids[remote] = String(await lookup(split(remote).path));
      } catch {
        failed.add(remote);
      }
    });
    if (asks.size) save();
    return new Map(lost.flatMap((item) => {
      const clone = related(item).find((r) => ids[r.remote] === item.projectId);
      return clone ? [[item.remote, clone.path]] : [];
    }));
  };
}
