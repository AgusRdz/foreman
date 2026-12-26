import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { conversationsOf } from './state.js';

// The images pasted into a Claude session: Claude keeps each one in its temp folder, under the conversation's id, and prints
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

export function createClaudeImages({ getSessions, roots = tempRoots(), maxBytes = MAX_BYTES }) {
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
      if (!type || path.basename(folder) !== 'images' || !getSessions().some((s) => conversationsOf(s).includes(path.basename(path.dirname(folder))))) {
        throw fail(404, 'not an image of a session foreman knows');
      }
      const real = realOr(file);
      const allowed = roots.map(realOr).filter(Boolean);
      if (!real || !allowed.some((root) => isInside(root, real))) throw fail(404, 'the image is no longer there');
      const stat = fs.statSync(real);
      if (!stat.isFile() || stat.size > maxBytes) throw fail(404, 'not an image foreman shows');
      return { file: real, type, bytes: stat.size };
    },

    // Claude's temp folders of one conversation, <temp>/claude*/<project>/<its id>, removed once its session is dismissed: its
    // images and the output of its tasks. The conversation itself is in Claude's transcript and can still be resumed.
    removeConversation(id) {
      if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) return 0;
      let removed = 0;
      for (const root of new Set(roots.map(realOr).filter(Boolean))) {
        for (const top of children(root).filter((name) => name.startsWith('claude'))) {
          for (const project of children(path.join(root, top))) {
            const folder = path.join(root, top, project, id);
            const real = realOr(folder);
            if (!real || !isInside(root, real) || path.basename(real) !== id || !fs.statSync(real).isDirectory()) continue;
            fs.rmSync(real, { recursive: true, force: true });
            removed += 1;
          }
        }
      }
      return removed;
    },

    // The images of the conversation a session is in, by their number: Claude keeps them in
    // <temp>/claude*/<project>/<conversation id>/images. Those from before a /clear are not in it, though a link still opens them.
    list(sessionId) {
      const session = getSessions().find((s) => s.id === sessionId);
      if (!session) throw fail(404, 'unknown session');
      const found = new Map();
      for (const root of new Set(roots.map(realOr).filter(Boolean))) {
        for (const top of children(root).filter((name) => name.startsWith('claude'))) {
          for (const project of children(path.join(root, top))) {
            const folder = path.join(root, top, project, session.conversation ?? session.id, 'images');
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
