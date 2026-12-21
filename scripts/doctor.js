// npm run doctor: read-only checklist of what foreman needs. Exits 1 when a required check fails.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { failed, formatChecklist } from '../src/doctor.js';
import { foremanHome, serverPort } from '../src/paths.js';
import { createConfigStore } from '../src/server/config.js';
import { createDoctor } from '../src/server/doctor.js';
import { createRunner } from '../src/server/inbox/exec.js';
import { resolveExecutable } from '../src/server/resolve.js';
import { startupDir } from '../src/autostart.js';

const home = foremanHome();
const doctor = createDoctor({
  run: createRunner({ batchViaShell: true, timeoutMs: 15_000 }),
  resolve: resolveExecutable,
  nodeVersion: process.versions.node,
  home,
  port: serverPort(),
  settingsFile: path.join(os.homedir(), '.claude', 'settings.json'),
  hookScript: fileURLToPath(new URL('../hook/foreman-hook.js', import.meta.url)),
  getConfig: () => createConfigStore(path.join(home, 'config.json')).read().config,
  startupDir: process.platform === 'win32' ? startupDir() : null,
});

const { checks } = await doctor.check();
console.log(formatChecklist(checks));
process.exit(failed(checks) ? 1 : 0);
