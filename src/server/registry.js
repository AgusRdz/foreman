import fs from 'node:fs';
import path from 'node:path';

function load(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  try {
    return JSON.parse(text).sessions;
  } catch {
    fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    return [];
  }
}

export function createRegistry(file) {
  const sessions = new Map(load(file).map((s) => [s.id, s]));

  // Rename is atomic on one volume, so a crash mid-write leaves the previous file intact.
  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, sessions: [...sessions.values()] }, null, 2));
    fs.renameSync(tmp, file);
  }

  return {
    all: () => [...sessions.values()],
    get: (id) => sessions.get(id),
    put(session) {
      sessions.set(session.id, session);
      save();
    },
    remove(id) {
      sessions.delete(id);
      save();
    },
  };
}
