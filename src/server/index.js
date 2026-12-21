import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ensureToken, foremanHome, hostPipe, serverPort } from '../paths.js';
import { createApp } from './app.js';
import { createHostLink } from './host-link.js';
import { createRegistry } from './registry.js';
import { resolveExecutable } from './resolve.js';
import { createSessionManager } from './sessions.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const nodeModules = path.join(root, 'node_modules');
const vendor = {
  '/vendor/xterm.js': path.join(nodeModules, '@xterm/xterm/lib/xterm.js'),
  '/vendor/xterm.css': path.join(nodeModules, '@xterm/xterm/css/xterm.css'),
  '/vendor/addon-fit.js': path.join(nodeModules, '@xterm/addon-fit/lib/addon-fit.js'),
  '/vendor/addon-unicode11.js': path.join(nodeModules, '@xterm/addon-unicode11/lib/addon-unicode11.js'),
};

const home = foremanHome();
const port = serverPort();
const pidFile = path.join(home, 'server.pid');

let app;
const manager = createSessionManager({
  registry: createRegistry(path.join(home, 'sessions.json')),
  getHost: () => link.get(),
  port,
  env: process.env,
  resolveClaude: () => resolveExecutable('claude'),
  newId: randomUUID,
  now: Date.now,
  onChange: () => app?.broadcastSessions(),
});
const link = createHostLink({
  pipe: hostPipe(),
  token: ensureToken(home),
  onExit: (id, code) => manager.exited(id, code),
  onGone: (id) => manager.exited(id, null),
});
app = createApp({ manager, openHost: link.open, publicDir: path.join(root, 'public'), vendor, home });

app.server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `foreman: port ${port} is already in use (set FOREMAN_PORT)` : `foreman: ${err.message}`);
  process.exit(1);
});
app.server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(pidFile, JSON.stringify({ pid: process.pid, port }));
  console.log(`foreman listening on http://127.0.0.1:${port}`);
  manager.reconcile().catch((err) => console.error(`foreman: could not reach the pty-host: ${err.message}`));
});

const shutdown = () => {
  fs.rmSync(pidFile, { force: true });
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
