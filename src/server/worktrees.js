import fs from 'node:fs';
import path from 'node:path';

const FOLDER = '.claude/worktrees/';

export const isCheckout = (dir) => fs.existsSync(path.join(dir, '.git'));

// The name, or the name with -2, -3 and so on when a worktree of that name is already there or about to be.
export function freeWorktree(repo, name, taken) {
  const used = (n) => taken.includes(n) || fs.existsSync(path.join(repo, FOLDER, n));
  let free = name;
  for (let n = 2; used(free); n += 1) free = `${name}-${n}`;
  return free;
}

// Without this the main checkout lists its worktrees as untracked files. It is a courtesy, so a repository that cannot
// be written to does not stop the launch.
export function excludeWorktrees(repo) {
  const file = path.join(repo, '.git', 'info', 'exclude');
  try {
    if (!fs.statSync(path.join(repo, '.git')).isDirectory()) return;
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (text.split(/\r?\n/).includes(FOLDER)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${FOLDER}\n`);
  } catch {
    // git still works; the folder just shows as untracked
  }
}
