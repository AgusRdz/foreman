import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { autostartInstalled } from '../autostart.js';
import { evaluate } from '../doctor.js';
import { hookStatus } from '../hook-settings.js';

const PROBE_TIMEOUT_MS = 2000;
const VERSION = /\d+\.\d+\.\d+\S*/;

// 'foreman' when the port answers like foreman's own API, 'free' when nothing listens, 'busy' for anything else. Each probe
// has its own connection, so a kept-alive socket from an earlier answer cannot make a closed port look busy.
export const probePort = (port) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/sessions', agent: false, timeout: PROBE_TIMEOUT_MS }, (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => {
      let list = null;
      try {
        list = JSON.parse(body);
      } catch {
        // not JSON: not foreman
      }
      resolve(res.statusCode === 200 && Array.isArray(list) ? 'foreman' : 'busy');
    });
    res.on('error', () => resolve('busy'));
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', (err) => resolve(err.code === 'ECONNREFUSED' ? 'free' : 'busy'));
});

function hooksFacts(settingsFile, hookScript) {
  let text;
  try {
    text = fs.readFileSync(settingsFile, 'utf8');
  } catch (err) {
    return err.code === 'ENOENT' ? hookStatus({}, hookScript) : { error: 'settings.json cannot be read' };
  }
  try {
    return hookStatus(text.trim() ? JSON.parse(text) : {}, hookScript);
  } catch {
    return { error: 'settings.json is not valid JSON' };
  }
}

// Reads the machine, read-only, and hands the checklist back. Nothing a CLI prints is kept: only whether it ran.
export function createDoctor({ run, resolve, nodeVersion, home, port, settingsFile, hookScript, getConfig, probePort: probe = probePort, self = false, startupDir = null }) {
  async function cli(name, args) {
    if (!resolve(name)) return null;
    try {
      return await run(name, args);
    } catch {
      return false;
    }
  }

  return {
    async check() {
      const { inbox } = getConfig();
      const [claude, gh, glab, portState] = await Promise.all([
        cli('claude', ['--version']), cli('gh', ['auth', 'status']), cli('glab', ['auth', 'status']), self ? 'foreman' : probe(port),
      ]);
      const checks = evaluate({
        node: nodeVersion,
        claude: { found: claude !== null, version: typeof claude === 'string' ? VERSION.exec(claude)?.[0] ?? null : null },
        gh: { found: gh !== null, authenticated: typeof gh === 'string' },
        glab: { found: glab !== null, authenticated: typeof glab === 'string' },
        inbox: { github: inbox.github.enabled, gitlab: inbox.gitlab.enabled },
        hooks: hooksFacts(settingsFile, hookScript),
        port: { number: port, state: portState },
        forbidden: { present: fs.existsSync(path.join(home, 'forbidden.txt')) },
      });
      return { checks, autostart: { supported: Boolean(startupDir), installed: Boolean(startupDir) && autostartInstalled(startupDir) } };
    },
  };
}
