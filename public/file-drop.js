import { request } from './api.js';

const MAX_FILES = 20;
const MAX_MB = 20;

// What of a drop is taken, and what to say about the rest. entries: { name, size, folder, file }.
export function pickFiles(entries) {
  if (entries.length > MAX_FILES) return { files: [], problems: [`Drop up to ${MAX_FILES} files at a time`] };
  const files = [];
  const problems = [];
  for (const entry of entries) {
    if (entry.folder) problems.push(`${entry.name}: folders cannot be dropped`);
    else if (entry.size > MAX_MB * 1024 * 1024) problems.push(`${entry.name}: larger than ${MAX_MB} MB`);
    else files.push(entry.file);
  }
  return { files, problems };
}

// One paste for all of them, which is how Claude attaches several images at once.
export const pathsText = (paths) => paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ');

// The browser never tells a page where a file is, so the server keeps a copy and answers with its path.
export async function uploadFile(file) {
  const res = await request(`/api/drop-file?${new URLSearchParams({ name: file.name })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data.path;
}

// Only readable while the drop event runs.
function entriesOf(transfer) {
  return [...transfer.items].filter((item) => item.kind === 'file').map((item) => {
    const file = item.getAsFile();
    const entry = item.webkitGetAsEntry?.();
    return { name: file?.name ?? entry?.name ?? 'file', size: file?.size ?? 0, folder: !file || entry?.isDirectory === true, file };
  });
}

const targets = new WeakMap();
let over = null;

function mark(node) {
  if (node === over) return;
  over?.classList.remove('file-over');
  over = node;
  over?.classList.add('file-over');
}

function targetOf(ev) {
  for (let node = ev.target; node; node = node.parentNode) if (targets.has(node)) return node;
  return null;
}

// Files dragged over node are its own: onDrop gets the entries. A tile dragged on a desktop carries no files.
export function takeFiles(node, onDrop) {
  targets.set(node, onDrop);
}

// The whole page listens: a file dropped where no one takes it would make the browser leave foreman to show it.
export function listenForFiles() {
  const hasFiles = (ev) => ev.dataTransfer?.types.includes('Files');
  for (const type of ['dragenter', 'dragover']) {
    addEventListener(type, (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      mark(targetOf(ev));
      ev.dataTransfer.dropEffect = over ? 'copy' : 'none';
    }, true);
  }
  addEventListener('dragleave', (ev) => { if (!ev.relatedTarget) mark(null); }, true);
  addEventListener('dragend', () => mark(null), true);
  addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    const node = targetOf(ev);
    mark(null);
    if (node) targets.get(node)(entriesOf(ev.dataTransfer));
  }, true);
}
