// npm run install-autostart / uninstall-autostart: starts the foreman server hidden at Windows logon. `--dir <folder>`
// replaces the Startup folder, for trying it out.
import { fileURLToPath } from 'node:url';
import { autostartFile, installAutostart, startupDir, uninstallAutostart } from '../src/autostart.js';
import { foremanHome } from '../src/paths.js';

const [mode, ...rest] = process.argv.slice(2);
if (!['install', 'uninstall'].includes(mode)) {
  console.error('usage: autostart.js install|uninstall [--dir <startup folder>]');
  process.exit(1);
}
if (process.platform !== 'win32') {
  console.log('autostart: not supported on this platform');
  process.exit(0);
}

const flag = rest.indexOf('--dir');
const dir = flag >= 0 ? rest[flag + 1] : startupDir();
if (!dir) {
  console.error('autostart: cannot find the Startup folder (APPDATA is not set)');
  process.exit(1);
}

try {
  if (mode === 'install') {
    const script = fileURLToPath(new URL('../src/server/index.js', import.meta.url));
    const { changed, file } = installAutostart({ dir, node: process.execPath, script, home: foremanHome() });
    console.log(changed ? `autostart installed: ${file}` : `autostart already up to date: ${file}`);
  } else {
    const { removed, file } = uninstallAutostart({ dir });
    console.log(removed ? `autostart removed: ${file}` : `autostart was not installed (${autostartFile(dir)})`);
  }
} catch (err) {
  console.error(`autostart: ${err.message}`);
  process.exit(1);
}
