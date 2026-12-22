import fs from 'node:fs';
import path from 'node:path';

// A snooze keeps the item's last update as it was then, so any change to the item ends it.
export function createSnoozed(file) {
  let entries = {};
  try {
    entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // none yet
  }

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(entries, null, 2));
    fs.renameSync(tmp, file);
  }

  const has = (item) => item.kind === 'review' && entries[item.url] === item.updatedAt;

  return {
    has,
    set(item, on) {
      if (on) entries[item.url] = item.updatedAt;
      else delete entries[item.url];
      save();
    },
    // Forgets the snoozes that no longer hold.
    keepOnly(items) {
      const kept = Object.fromEntries(items.filter(has).map((i) => [i.url, i.updatedAt]));
      if (Object.keys(kept).length === Object.keys(entries).length) return;
      entries = kept;
      save();
    },
  };
}
