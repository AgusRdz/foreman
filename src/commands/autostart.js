// foreman install-autostart / uninstall-autostart: starts the foreman server at logon, on macOS, Linux with systemd,
// Windows, and Windows for a checkout in WSL. `--desktop` adds a desktop shortcut on Windows. `--dir <folder>` writes there instead, for trying it
// out.
import path from 'node:path';
import {
  hasUserSystemd, installAgent, installUnit, installWindows, loadAgent, serverCommand, uninstallAgent, uninstallUnit, uninstallWindows, windowsFolders, wslServerCommand,
} from '../autostart.js';
import { foremanHome, serverPort } from '../paths.js';
import { publicDir, serverEntry } from '../runtime.js';
import { isWsl } from '../wsl.js';

export async function run(mode, rest) {
  const wsl = isWsl();
  const flag = rest.indexOf('--dir');
  const dir = flag >= 0 ? rest[flag + 1] : undefined;
  const linux = process.platform === 'linux' && !wsl;
  if (linux && !dir && !(await hasUserSystemd())) {
    console.log('autostart: needs systemd with a user session (systemctl --user); run foreman start after you log in');
    return mode === 'install' ? 1 : 0;
  }
  if (!wsl && !linux && !['win32', 'darwin'].includes(process.platform)) {
    console.log('autostart: not supported on this platform');
    return 0;
  }
  const spec = { ...serverEntry, path: process.env.PATH ?? '' };

  async function folders() {
    if (!dir) return windowsFolders({ wsl });
    return Object.fromEntries(['startup', 'programs', 'desktop', 'local'].map((name) => [name, { win: dir, dir }]));
  }

  async function install() {
    if (linux) return installUnit({ dir, home: foremanHome(), load: !dir, ...spec });
    if (process.platform === 'darwin') {
      const files = installAgent({ dir, home: foremanHome(), ...spec });
      // A trial in --dir is only written, not loaded.
      if (!dir) await loadAgent(files[0]);
      return files;
    }
    return installWindows({
      folders: await folders(),
      command: wsl ? wslServerCommand({ ...spec, distro: process.env.WSL_DISTRO_NAME }) : serverCommand(spec),
      logs: wsl ? null : foremanHome(),
      url: `http://${wsl ? 'localhost' : '127.0.0.1'}:${serverPort()}/`,
      icon: path.join(publicDir, 'foreman.ico'),
      desktop: rest.includes('--desktop'),
    });
  }

  const uninstall = async () => {
    if (linux) return uninstallUnit({ dir, load: !dir });
    return process.platform === 'darwin' ? uninstallAgent({ dir }) : uninstallWindows({ folders: await folders() });
  };

  try {
    const files = await (mode === 'install' ? install() : uninstall());
    console.log(files.length ? `autostart ${mode === 'install' ? 'installed' : 'removed'}:\n${files.map((f) => `  ${f}`).join('\n')}` : 'autostart was not installed');
    if (mode === 'install' && (process.platform === 'darwin' || linux) && !dir) console.log('foreman runs now, and starts again at every logon.');
    return 0;
  } catch (err) {
    console.error(`autostart: ${err.message}`);
    return 1;
  }
}
