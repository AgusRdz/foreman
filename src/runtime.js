import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import sea from 'node:sea';
import { fileURLToPath } from 'node:url';

// How this copy of foreman runs: as the single executable of a release, or as the scripts of a checkout under Node. The
// executable starts its own parts with subcommands and keeps its files beside it; a checkout runs its scripts. Nothing
// else in foreman needs to know which. import.meta.url means nothing inside the executable, so it is read only for a
// checkout.
export const isBinary = sea.isSea();

const root = isBinary ? path.dirname(process.execPath) : fileURLToPath(new URL('..', import.meta.url));
const modules = isBinary ? path.join(root, 'lib', 'node_modules') : path.join(root, 'node_modules');
const script = (name) => path.join(root, name);

// The executable gets its version when it is built; a checkout reads package.json.
/* global __FOREMAN_VERSION__ */
export const version = typeof __FOREMAN_VERSION__ === 'string' ? __FOREMAN_VERSION__ : JSON.parse(fs.readFileSync(script('package.json'), 'utf8')).version;

export const installDir = root;
export const publicDir = path.join(root, 'public');

const vendorFile = (name, inModules) => (isBinary ? path.join(root, 'vendor', name) : path.join(modules, inModules));
export const vendor = {
  '/vendor/xterm.js': vendorFile('xterm.js', '@xterm/xterm/lib/xterm.js'),
  '/vendor/xterm.css': vendorFile('xterm.css', '@xterm/xterm/css/xterm.css'),
  '/vendor/addon-fit.js': vendorFile('addon-fit.js', '@xterm/addon-fit/lib/addon-fit.js'),
  '/vendor/addon-web-links.js': vendorFile('addon-web-links.js', '@xterm/addon-web-links/lib/addon-web-links.js'),
  '/vendor/addon-unicode11.js': vendorFile('addon-unicode11.js', '@xterm/addon-unicode11/lib/addon-unicode11.js'),
  '/vendor/addon-image.js': vendorFile('addon-image.js', '@xterm/addon-image/lib/addon-image.js'),
};

// Homebrew and Scoop keep each version in a folder named after it, which the next upgrade removes; what outlives an
// upgrade is Homebrew's opt/foreman and Scoop's current. Hooks, autostart and the pty-host are written with that path,
// and foreman update leaves such an install to its package manager.
export const stablePath = (exe) => exe
  .replace(/^(.*)[\\/]Cellar[\\/]foreman[\\/][^\\/]+[\\/](.*)$/, '$1/opt/foreman/$2')
  .replace(/([\\/]scoop[\\/]apps[\\/]foreman[\\/])[^\\/]+([\\/])/i, '$1current$2');
export const managerOf = (exe) => {
  if (/[\\/](Cellar|opt)[\\/]foreman[\\/]/.test(exe)) return { name: 'Homebrew', command: 'brew upgrade agusrdz/foreman/foreman' };
  if (/[\\/]scoop[\\/]apps[\\/]foreman[\\/]/i.test(exe)) return { name: 'Scoop', command: 'scoop update foreman' };
  return null;
};
const exe = isBinary ? stablePath(process.execPath) : process.execPath;
export const packageManager = isBinary ? managerOf(process.execPath) : null;

// A command as an executable and its first argument, the shape hooks, autostart and the pty-host are written in.
const own = (subcommand, file) => ({ node: exe, script: isBinary ? subcommand : script(file) });

export const hookEntry = own('hook', 'hook/foreman-hook.js');
export const serverEntry = own('start', 'src/cli.js');
export const ptyHostEntry = own('pty-host', 'src/pty-host/index.js');
// What a foreman hook command holds when it is this copy's: the executable, or the hook script of this checkout.
export const hookSignature = isBinary ? exe : hookEntry.script;

// node-pty is a native addon. The executable cannot load one from inside itself, so it ships beside it.
export const loadPty = () => createRequire(path.join(modules, 'loader.js'))('node-pty');
