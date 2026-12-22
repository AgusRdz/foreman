import { counters } from './model.js';

const KEY = 'foreman.seen';
// Passing by a session on the way to another is not looking at it.
const LOOKED_MS = 3000;

// What each session had done when I last left it, kept in this browser.
export function createSeen(storage = localStorage, now = Date.now) {
  let all = {};
  try {
    all = JSON.parse(storage.getItem(KEY)) ?? {};
  } catch {
    // unreadable: as if nothing had been looked at
  }
  let current = null;
  const save = () => storage.setItem(KEY, JSON.stringify(all));

  return {
    of: (id) => all[id] ?? null,
    // Call with the session on screen, or null: leaving one records it.
    look(id, sessions) {
      if (current?.id === id) return;
      const left = current && sessions.find((s) => s.id === current.id);
      if (left && now() - current.since >= LOOKED_MS) {
        all[left.id] = { at: new Date(now()).toISOString(), ...counters(left.activity) };
        save();
      }
      current = id ? { id, since: now() } : null;
    },
    keepOnly(sessions) {
      const ids = new Set(sessions.map((s) => s.id));
      const gone = Object.keys(all).filter((id) => !ids.has(id));
      if (!gone.length) return;
      for (const id of gone) delete all[id];
      save();
    },
  };
}
