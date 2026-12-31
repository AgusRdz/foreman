import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readState, writeState } from './state-file.js';

// Without I, O, 0 and 1, which are easy to mistake when typed from a screen.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_LIFE_MS = 5 * 60_000;
const TRIES_MAX = 10;
const NAME_MAX = 40;
const SEEN_EVERY_MS = 60_000;
const KINDS = new Set(['phone', 'tablet']);

const digest = (key) => createHash('sha256').update(key).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

// The phone and the tablet that may use foreman, one of each. Each has a key of its own, of which only a hash is kept
// here, and gets it for a code this computer shows: one at a time, used once, and gone after a few wrong tries, since
// anyone in the private network may try.
export function createDevices({ file, now = Date.now }) {
  const saved = readState(file).devices;
  let devices = Array.isArray(saved) ? saved.filter((d) => KINDS.has(d?.kind) && typeof d.keyHash === 'string') : [];
  let pairing = null;
  const keep = (next) => {
    writeState(file, { devices: next });
    devices = next;
  };
  const view = ({ keyHash, ...device }) => device;

  return {
    list: () => devices.map(view),

    newCode(kind) {
      if (!KINDS.has(kind)) throw fail(400, 'kind must be phone or tablet');
      const code = Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');
      pairing = { code, kind, until: now() + CODE_LIFE_MS, tries: 0 };
      return { code, kind, until: new Date(pairing.until).toISOString() };
    },

    dropCode() { pairing = null; },

    // The device takes the place of the one of its kind.
    redeem(code, name) {
      const given = typeof code === 'string' ? code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
      if (pairing && pairing.until <= now()) pairing = null;
      if (pairing && given !== pairing.code) {
        pairing.tries += 1;
        if (pairing.tries >= TRIES_MAX) pairing = null;
      } else if (pairing) {
        const { kind } = pairing;
        pairing = null;
        const key = randomBytes(32).toString('hex');
        const at = new Date(now()).toISOString();
        const label = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX) : '';
        const device = { id: randomUUID(), kind, name: label || kind, keyHash: digest(key), pairedAt: at, lastSeenAt: at };
        const replaced = devices.find((d) => d.kind === kind);
        keep([...devices.filter((d) => d !== replaced), device]);
        return { key, device: view(device), replaced: replaced?.id ?? null };
      }
      throw fail(403, 'this code is wrong, used already or too old; ask for a new one on the computer');
    },

    // The device a key is of, or null.
    find(key) {
      if (typeof key !== 'string' || !key) return null;
      const keyHash = digest(key);
      const device = devices.find((d) => d.keyHash === keyHash);
      if (!device) return null;
      if (now() - Date.parse(device.lastSeenAt) >= SEEN_EVERY_MS) keep(devices.map((d) => (d === device ? { ...d, lastSeenAt: new Date(now()).toISOString() } : d)));
      return view(device);
    },

    remove(id) {
      if (!devices.some((d) => d.id === id)) throw fail(404, 'unknown device');
      keep(devices.filter((d) => d.id !== id));
    },
  };
}
