// Stops the foreman server; the pty-host, and the sessions in it, keep running unless --all.
import fs from 'node:fs';
import path from 'node:path';
import { HostClient } from '../src/pty-host/client.js';
import { ensureToken, foremanHome, hostPipe, serverPort } from '../src/paths.js';

const home = foremanHome();
const pidFile = path.join(home, 'server.pid');

// A pid file can outlive its server and the pid be reused, so the port must answer as foreman before anything is killed.
async function stopServer() {
  let info;
  try {
    info = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
  } catch {
    return console.log('foreman server: not running');
  }
  const answers = await fetch(`http://127.0.0.1:${serverPort()}/api/sessions`).then((r) => r.ok, () => false);
  if (answers) {
    process.kill(info.pid);
    console.log(`foreman server: stopped (pid ${info.pid})`);
  } else {
    console.log('foreman server: not running');
  }
  fs.rmSync(pidFile, { force: true });
}

async function stopHost() {
  try {
    const client = await HostClient.connect({ pipe: hostPipe(), token: ensureToken(home) });
    client.shutdown();
    await new Promise((resolve) => client.once('close', resolve));
    console.log('pty-host: stopped, its sessions ended');
  } catch {
    console.log('pty-host: not running');
  }
}

await stopServer();
if (process.argv.includes('--all')) await stopHost();
