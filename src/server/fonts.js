import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

// Free monospaced fonts for the terminal, offered to install when missing. Each file is pinned to a commit of Google
// Fonts' repository and to its SHA-256, so what is installed is what was checked here, whatever happens upstream.
const COMMIT = 'ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9';
const SOURCE = `https://raw.githubusercontent.com/google/fonts/${COMMIT}/`;

export const FONTS = [
  { id: 'cascadia-code', family: 'Cascadia Code', files: [
    ['ofl/cascadiacode/CascadiaCode[wght].ttf', '30f2e14a5c389b346b1fce110c4ddcf0dc5ce8265faf5eca2ab7323f49dba590'],
    ['ofl/cascadiacode/CascadiaCode-Italic[wght].ttf', '33559b4beb60523b824e25a416b5de2779a9bc7c7ce32ce128490b42acbf4681'],
  ] },
  { id: 'fira-code', family: 'Fira Code', files: [
    ['ofl/firacode/FiraCode[wght].ttf', '9335b082b3c7850d98a64b584f3417f65355f3471278bb5eeb8c6c0e8657aeeb'],
  ] },
  { id: 'jetbrains-mono', family: 'JetBrains Mono', files: [
    ['ofl/jetbrainsmono/JetBrainsMono[wght].ttf', '48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda'],
    ['ofl/jetbrainsmono/JetBrainsMono-Italic[wght].ttf', '85ae2a5cd3f56baf1ce1c21a851322c58e3d8fbe8e8ad4a4d090a820dd7fe558'],
  ] },
  { id: 'victor-mono', family: 'Victor Mono', files: [
    ['ofl/victormono/VictorMono[wght].ttf', '6fab3abe37b456f56d180987e04a3a0c326bace2cb825bc638b6be1eb03edf8f'],
    ['ofl/victormono/VictorMono-Italic[wght].ttf', 'e393afee873d56e052c10bdfcbf67053c429895bd73a4f8e59100a09ffb9d8ec'],
  ] },
];

// A family's files, as fonts are usually named on disk: "Fira Code" is FiraCode-Regular.ttf, FiraCode[wght].ttf and such.
const fileStem = (family) => family.replace(/\s+/g, '').toLowerCase();

// Where fonts go without an administrator, and where to look for ones already there.
export function fontFolders({ platform = process.platform, home = os.homedir(), env = process.env } = {}) {
  if (platform === 'darwin') return { install: path.join(home, 'Library', 'Fonts'), look: [path.join(home, 'Library', 'Fonts'), '/Library/Fonts', '/System/Library/Fonts'] };
  if (platform === 'win32') {
    const own = path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts');
    return { install: own, look: [own, path.join(env.WINDIR ?? 'C:\\Windows', 'Fonts')] };
  }
  const own = path.join(env.XDG_DATA_HOME ?? path.join(home, '.local', 'share'), 'fonts');
  return { install: own, look: [own, path.join(home, '.fonts'), '/usr/share/fonts', '/usr/local/share/fonts'] };
}

function filesUnder(dir, depth = 3) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => (e.isDirectory() ? (depth ? filesUnder(path.join(dir, e.name), depth - 1) : []) : [e.name]));
}

// Which of the families have a file in a fonts folder; on disk is good enough to say a font is there.
export function installedFamilies(folders = fontFolders()) {
  const names = folders.look.flatMap((dir) => filesUnder(dir)).map((n) => n.toLowerCase().replace(/[\s_-]+/g, ''));
  return new Set(FONTS.filter((f) => names.some((n) => n.startsWith(fileStem(f.family)))).map((f) => f.id));
}

const run = promisify(execFile);

// Windows lists a font a user installed under their own key; without it, the file is there but no program sees it.
async function register(file, family, exec) {
  const style = /italic/i.test(path.basename(file)) ? ' Italic' : '';
  await exec('reg', ['add', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', '/v', `${family}${style} (TrueType)`, '/t', 'REG_SZ', '/d', file, '/f']);
}

// Downloads every file of the family, checks each against its SHA-256 before anything is written, then installs them.
export async function installFont(id, { fetchImpl = fetch, folders = fontFolders(), platform = process.platform, exec = run, catalog = FONTS } = {}) {
  const font = catalog.find((f) => f.id === id);
  if (!font) throw Object.assign(new Error(`no font ${id}`), { status: 404 });
  const files = await Promise.all(font.files.map(async ([file, sum]) => {
    const res = await fetchImpl(SOURCE + file.replace(/\[/g, '%5B').replace(/\]/g, '%5D'));
    if (!res.ok) throw new Error(`${font.family} could not be downloaded (${res.status})`);
    const data = Buffer.from(await res.arrayBuffer());
    if (createHash('sha256').update(data).digest('hex') !== sum) throw new Error(`${font.family} does not match its SHA-256; nothing was installed`);
    return [path.basename(file).replace(/\[wght\]/, '-Variable'), data];
  }));
  fs.mkdirSync(folders.install, { recursive: true });
  for (const [name, data] of files) {
    const target = path.join(folders.install, name);
    fs.writeFileSync(target, data);
    if (platform === 'win32') await register(target, font.family, exec);
  }
  // Linux finds new fonts once its cache is rebuilt; without fc-cache they appear after the next login.
  if (platform !== 'win32' && platform !== 'darwin') await exec('fc-cache', ['-f', folders.install]).catch(() => {});
  return files.map(([name]) => name);
}
