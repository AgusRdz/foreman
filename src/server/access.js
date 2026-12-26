import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const CODE_LIFE_MS = 2 * 60_000;
const CODES_MAX = 100;
const OPEN_EVERY_MS = 3000;

const digest = (text) => createHash('sha256').update(text).digest();
const same = (given, expected) => typeof given === 'string' && timingSafeEqual(digest(given), digest(expected));
const fail = (status, message) => Object.assign(new Error(message), { status });

// 127.0.0.1 alone does not say who asks: a container of Docker Desktop and the computer's other users reach it too. So
// every request carries the key, which only this user can read. A browser gets it by handing in a one-time code, from
// a link that foreman opens itself.
export function createAccess({ key, openBrowser, now = Date.now }) {
  const codes = new Map();
  let openedAt = -Infinity;
  const signature = (path) => createHmac('sha256', key).update(path).digest('hex');

  function newCode() {
    for (const [code, until] of codes) if (until <= now() || codes.size >= CODES_MAX) codes.delete(code);
    const code = randomBytes(16).toString('hex');
    codes.set(code, now() + CODE_LIFE_MS);
    return code;
  }

  return {
    newCode,
    isKey: (given) => same(given, key),

    // For what the browser loads by itself, such as an <img> or a link, which cannot carry the key: this one address.
    sign: (path) => `${path}${path.includes('?') ? '&' : '?'}sig=${signature(path)}`,
    isSigned(url) {
      const [, path, given] = /^(.*)[?&]sig=([0-9a-f]{64})$/.exec(url) ?? [];
      return path !== undefined && same(given, signature(path));
    },

    redeem(code) {
      const until = codes.get(code);
      codes.delete(code);
      if (!(until > now())) throw fail(403, 'this code was used already or is too old; ask for a new one');
      return key;
    },

    // Anyone who reaches the port may ask for this: the code goes to this user's browser, never to who asked.
    async open(host) {
      if (now() - openedAt < OPEN_EVERY_MS) throw fail(429, 'the browser was just opened; try again in a moment');
      openedAt = now();
      if (!(await openBrowser(`http://${host}/#unlock=${newCode()}`))) throw fail(502, 'no browser could be opened from here; run foreman open in a terminal');
    },
  };
}
