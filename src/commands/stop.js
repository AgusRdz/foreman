// foreman stop: stops the server; the pty-host, and the sessions in it, keep running unless --all.
import fs from 'node:fs';
import path from 'node:path';
import { HostClient } from '../pty-host/client.js';
import { ensureToken, foremanHome, hostPipe, keyHeader, serverPort } from '../paths.js';

// A pid file can outlive its server and the pid be reused, so the port must answer as foreman before anything is killed.
// True when a server was stopped.
export async function stopServer(home = foremanHome()) {
  const pidFile = path.join(home, 'server.pid');
  let info;
  try {
    info = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
  } catch {
    console.log('foreman server: not running');
    return false;
  }
  const answers = await fetch(`http://127.0.0.1:${serverPort()}/api/sessions`, { headers: keyHeader(home) }).then((r) => r.ok, () => false);
  fs.rmSync(pidFile, { force: true });
  if (!answers) {
    console.log('foreman server: not running');
    return false;
  }
  process.kill(info.pid);
  console.log(`foreman server: stopped (pid ${info.pid})`);
  return true;
}

async function stopHost(home) {
  try {
    const client = await HostClient.connect({ pipe: hostPipe(), token: ensureToken(home) });
    client.shutdown();
    await new Promise((resolve) => client.once('close', resolve));
    console.log('pty-host: stopped, its sessions ended');
  } catch {
    console.log('pty-host: not running');
  }
}

export async function run(args) {
  await stopServer();
  if (args.includes('--all')) await stopHost(foremanHome());
  return 0;
}
