// Fails when a tracked or about-to-be-tracked file, or the commit history, names something on the private list. The list
// lives outside the repo, so the repo never carries the names it guards against.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseTerms, findTerms } from '../src/clean.js';

const listPath = path.join(homedir(), '.foreman', 'forbidden.txt');
let terms;
try {
  terms = parseTerms(readFileSync(listPath, 'utf8'));
} catch {
  console.error(`check-clean: cannot read ${listPath}; add one term per line`);
  process.exit(1);
}
if (terms.length === 0) {
  console.error(`check-clean: ${listPath} has no terms`);
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const files = git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
  .split('\0')
  .filter(Boolean)
  .flatMap((p) => {
    try {
      return [{ path: p, text: readFileSync(p, 'utf8') }];
    } catch {
      return [];
    }
  });
let history = '';
try {
  history = git('log', '--all', '--format=%an <%ae>%n%cn <%ce>%n%B');
} catch {
  // no commits yet
}
files.push({ path: '(git history)', text: history });

const hits = findTerms(files, terms);
for (const h of hits) console.error(`${h.path}:${h.line}: "${h.term}" in: ${h.text}`);
if (hits.length) {
  console.error(`check-clean: ${hits.length} match(es)`);
  process.exit(1);
}
console.log(`check-clean: ${files.length - 1} files and the history are clean`);
