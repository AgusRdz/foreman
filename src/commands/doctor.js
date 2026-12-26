// foreman doctor: read-only checklist of what foreman needs. Exits 1 when a required check fails.
import path from 'node:path';
import { defaultClaudeDir, settingsFileOf } from '../accounts.js';
import { failed, formatChecklist } from '../doctor.js';
import { foremanHome, serverPort } from '../paths.js';
import { hookSignature, isBinary } from '../runtime.js';
import { createConfigStore } from '../server/config.js';
import { createDoctor } from '../server/doctor.js';
import { createRunner } from '../server/inbox/exec.js';
import { resolveExecutable } from '../server/resolve.js';

export async function run() {
  const home = foremanHome();
  const doctor = createDoctor({
    run: createRunner({ batchViaShell: true, timeoutMs: 15_000 }),
    resolve: resolveExecutable,
    nodeVersion: process.versions.node,
    port: serverPort(),
    settingsFile: settingsFileOf(defaultClaudeDir()),
    hookScript: hookSignature,
    binary: isBinary,
    getConfig: () => createConfigStore(path.join(home, 'config.json')).read().config,
  });
  const { checks } = await doctor.check();
  console.log(formatChecklist(checks));
  return failed(checks) ? 1 : 0;
}
