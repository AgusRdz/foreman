// npm run install-autostart / uninstall-autostart: starts the foreman server at logon, on macOS, Windows, and Windows for a
// checkout in WSL. `--desktop` adds a desktop shortcut on Windows. `--dir <folder>` writes there instead, for trying it out.
import { fileURLToPath } from 'node:url';
import { installAgent, installWindows, serverCommand, uninstallAgent, uninstallWindows, windowsFolders, wslServerCommand } from '../src/autostart.js';
import { foremanHome, serverPort } from '../src/paths.js';
import { isWsl } from '../src/wsl.js';

const [mode, ...rest] = process.argv.slice(2);
if (!['install', 'uninstall'].includes(mode)) {
  console.error('usage: autostart.js install|uninstall [--desktop] [--dir <folder>]');
  process.exit(1);
}
const wsl = isWsl();
if (!wsl && !['win32', 'darwin'].includes(process.platform)) {
  console.log('autostart: not supported on this platform');
  process.exit(0);
}

const flag = rest.indexOf('--dir');
const dir = flag >= 0 ? rest[flag + 1] : undefined;
const file = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const spec = { node: process.execPath, script: file('src/server/index.js'), path: process.env.PATH ?? '' };

async function folders() {
  if (!dir) return windowsFolders({ wsl });
  return Object.fromEntries(['startup', 'programs', 'desktop', 'local'].map((name) => [name, { win: dir, dir }]));
}

async function install() {
  if (process.platform === 'darwin') return installAgent({ dir, home: foremanHome(), ...spec });
  return installWindows({
    folders: await folders(),
    command: wsl ? wslServerCommand({ ...spec, distro: process.env.WSL_DISTRO_NAME }) : serverCommand(spec),
    logs: wsl ? null : foremanHome(),
    url: `http://${wsl ? 'localhost' : '127.0.0.1'}:${serverPort()}/`,
    icon: file('public/foreman.ico'),
    desktop: rest.includes('--desktop'),
  });
}

const uninstall = async () => (process.platform === 'darwin' ? uninstallAgent({ dir }) : uninstallWindows({ folders: await folders() }));

try {
  const files = await (mode === 'install' ? install() : uninstall());
  console.log(files.length ? `autostart ${mode === 'install' ? 'installed' : 'removed'}:\n${files.map((f) => `  ${f}`).join('\n')}` : 'autostart was not installed');
} catch (err) {
  console.error(`autostart: ${err.message}`);
  process.exit(1);
}
