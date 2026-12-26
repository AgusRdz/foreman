import fs from 'node:fs';
import http from 'node:http';
import { settingsFileOf } from '../accounts.js';
import { evaluate } from '../doctor.js';
import { HOOK_EVENTS, hookStatus } from '../hook-settings.js';
import { keyHeader } from '../paths.js';

const PROBE_TIMEOUT_MS = 2000;
const VERSION = /\d+\.\d+\.\d+\S*/;

// 'foreman' when the port answers like foreman's own API, 'free' when nothing listens, 'busy' for anything else. Each probe
// has its own connection, so a kept-alive socket from an earlier answer cannot make a closed port look busy.
export const probePort = (port) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/sessions', headers: keyHeader(), agent: false, timeout: PROBE_TIMEOUT_MS }, (res) => {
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

// With how many events foreman listens to, so the page can tell hooks that are missing from hooks a release added.
export function hooksFacts(settingsFile, hookScript) {
  const facts = (settings) => ({ ...hookStatus(settings, hookScript), events: HOOK_EVENTS.length });
  let text;
  try {
    text = fs.readFileSync(settingsFile, 'utf8');
  } catch (err) {
    return err.code === 'ENOENT' ? facts({}) : { error: 'settings.json cannot be read' };
  }
  try {
    return facts(text.trim() ? JSON.parse(text) : {});
  } catch {
    return { error: 'settings.json is not valid JSON' };
  }
}

// The hooks of every account as one answer, for the header: an event missing in any of them is missing.
export function allHooksFacts(settingsFiles, hookScript) {
  const all = settingsFiles.map((file) => hooksFacts(file, hookScript));
  const union = (name) => HOOK_EVENTS.filter((event) => all.some((f) => f[name]?.includes(event)));
  return all.find((f) => f.error) ?? { missing: union('missing'), elsewhere: union('elsewhere'), events: HOOK_EVENTS.length };
}

// Reads the machine, read-only, and hands the checklist back. Nothing a CLI prints is kept: only whether it ran.
export function createDoctor({ run, resolve, nodeVersion, port, settingsFile, hookScript, getConfig, probePort: probe = probePort, self = false, binary = false, autostart = async () => null }) {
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
      const { inbox, accounts = [] } = getConfig();
      const [claude, gh, glab, portState] = await Promise.all([
        cli('claude', ['--version']), cli('gh', ['auth', 'status']), cli('glab', ['auth', 'status']), self ? 'foreman' : probe(port),
      ]);
      const checks = evaluate({
        node: nodeVersion,
        binary,
        claude: { found: claude !== null, version: typeof claude === 'string' ? VERSION.exec(claude)?.[0] ?? null : null },
        gh: { found: gh !== null, authenticated: typeof gh === 'string' },
        glab: { found: glab !== null, authenticated: typeof glab === 'string' },
        inbox: { github: inbox.github.enabled, gitlab: inbox.gitlab.enabled },
        hooks: hooksFacts(settingsFile, hookScript),
        accounts: accounts.map(({ name, folder }) => ({ name, file: settingsFileOf(folder), ...hooksFacts(settingsFileOf(folder), hookScript) })),
        port: { number: port, state: portState },
      });
      return { checks, binary, autostart: await autostart() };
    },
  };
}
