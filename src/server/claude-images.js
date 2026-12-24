import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The images pasted into a Claude session: Claude keeps each one in its temp folder, under the session's id, and prints
// [Image #N] as a link to the file. The page asks for one by that link, and gets it only when the file is in the images
// folder of a session foreman knows, inside a temp folder, and is an image of a sensible size.
export const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const MAX_BYTES = 30 * 1024 * 1024;
const LIST_MAX = 100;

const children = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

const fail = (status, message) => Object.assign(new Error(message), { status });

const realOr = (dir) => {
  try {
    return fs.realpathSync(dir);
  } catch {
    return null;
  }
};

const isInside = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

export const tempRoots = (env = process.env) => [os.tmpdir(), '/tmp', env.CLAUDE_CODE_TMPDIR].filter(Boolean);

export function createClaudeImages({ getSessionIds, roots = tempRoots(), maxBytes = MAX_BYTES }) {
  return {
    // The file a link names and its type, or an error with the status to answer.
    find(link) {
      let file;
      try {
        file = fileURLToPath(new URL(String(link)));
      } catch {
        throw fail(400, 'not a file link');
      }
      const type = IMAGE_TYPES[path.extname(file).toLowerCase()];
      const folder = path.dirname(file);
      if (!type || path.basename(folder) !== 'images' || !getSessionIds().includes(path.basename(path.dirname(folder)))) {
        throw fail(404, 'not an image of a session foreman knows');
      }
      const real = realOr(file);
      const allowed = roots.map(realOr).filter(Boolean);
      if (!real || !allowed.some((root) => isInside(root, real))) throw fail(404, 'the image is no longer there');
      const stat = fs.statSync(real);
      if (!stat.isFile() || stat.size > maxBytes) throw fail(404, 'not an image foreman shows');
      return { file: real, type, bytes: stat.size };
    },

    // Claude's temp folders of one session, <temp>/claude*/<project>/<session id>, removed once it is dismissed: its
    // images and the output of its tasks. The conversation itself is in Claude's transcript and can still be resumed.
    removeSession(sessionId) {
      if (typeof sessionId !== 'string' || !/^[\w-]{8,64}$/.test(sessionId)) return 0;
      let removed = 0;
      for (const root of new Set(roots.map(realOr).filter(Boolean))) {
        for (const top of children(root).filter((name) => name.startsWith('claude'))) {
          for (const project of children(path.join(root, top))) {
            const folder = path.join(root, top, project, sessionId);
            const real = realOr(folder);
            if (!real || !isInside(root, real) || path.basename(real) !== sessionId || !fs.statSync(real).isDirectory()) continue;
            fs.rmSync(real, { recursive: true, force: true });
            removed += 1;
          }
        }
      }
      return removed;
    },

    // The images of one session, by their number: Claude keeps them in <temp>/claude*/<project>/<session id>/images.
    list(sessionId) {
      if (!getSessionIds().includes(sessionId)) throw fail(404, 'unknown session');
      const found = new Map();
      for (const root of new Set(roots.map(realOr).filter(Boolean))) {
        for (const top of children(root).filter((name) => name.startsWith('claude'))) {
          for (const project of children(path.join(root, top))) {
            const folder = path.join(root, top, project, sessionId, 'images');
            for (const name of children(folder)) {
              const number = /^(\d+)\.[a-z]+$/i.exec(name)?.[1];
              if (!number || !IMAGE_TYPES[path.extname(name).toLowerCase()]) continue;
              const file = path.join(folder, name);
              const stat = fs.statSync(file, { throwIfNoEntry: false });
              if (stat?.isFile() && stat.size <= maxBytes) found.set(realOr(file) ?? file, { number: Number(number), url: pathToFileURL(file).href, bytes: stat.size });
            }
          }
        }
      }
      return [...found.values()].sort((a, b) => a.number - b.number).slice(-LIST_MAX);
    },
  };
}
