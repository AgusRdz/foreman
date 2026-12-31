import { readState, writeState } from './state-file.js';

// Which finished turns nobody has read yet, on the computer or on a phone: kept here and not in each browser, so one read
// on either is read on both, and a phone that comes back shows what it missed. A session that waits is not among them:
// only an answer ends its wait.
export function createUnread(file, now = Date.now) {
  const saved = readState(file);
  // What finished before there was a phone does not count.
  let since = typeof saved.since === 'string' ? saved.since : new Date(now()).toISOString();
  let read = saved.read ?? {};
  const isUnread = (s) => s.state === 'idle' && !s.stopped && s.lastAnsweredAt > (read[s.id] ?? since);
  return {
    start() {
      [since, read] = [new Date(now()).toISOString(), {}];
      writeState(file, { since, read });
    },
    mark: (sessions) => sessions.map((s) => (s.lastAnsweredAt ? { ...s, unread: isUnread(s) } : s)),
    // Returns whether it was unread.
    read(id, sessions) {
      const session = sessions.find((s) => s.id === id);
      if (!session || !isUnread(session)) return false;
      const kept = Object.entries(read).filter(([of]) => sessions.some((s) => s.id === of));
      read = { ...Object.fromEntries(kept), [id]: session.lastAnsweredAt };
      writeState(file, { since, read });
      return true;
    },
  };
}
