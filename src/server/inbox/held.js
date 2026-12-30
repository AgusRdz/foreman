import fs from 'node:fs';
import path from 'node:path';

function load(file) {
  try {
    const urls = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(urls) ? urls : [];
  } catch {
    return [];
  }
}

// The review requests auto-review leaves alone. Unlike a snooze, a hold outlives any change of the item, and its absence
// from the list: only I release it.
export function createHeld(file) {
  const held = new Set(load(file));
  return {
    has: (item) => item.kind === 'review' && held.has(item.url),
    set(item, on) {
      if (on) held.add(item.url);
      else held.delete(item.url);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify([...held], null, 2));
      fs.renameSync(tmp, file);
    },
  };
}
