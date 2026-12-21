import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HostClient } from '../src/pty-host/client.js';
import { ensureToken } from '../src/paths.js';

const hostEntry = fileURLToPath(new URL('../src/pty-host/index.js', import.meta.url));
const ptyLoads = await import('node-pty').then(() => true, () => false);

async function connectWithRetry(pipe, token, host) {
  for (let i = 0; i < 100; i++) {
    if (host.exitCode !== null) throw new Error(`pty-host exited early with ${host.exitCode}`);
    try {
      return await HostClient.connect({ pipe, token });
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error('pty-host never accepted a connection');
}

test('a real pty-host runs a command through node-pty and reports its output and exit', { skip: !ptyLoads && 'node-pty cannot load here', timeout: 30000 }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-int-'));
  const name = `foreman-test-${randomBytes(6).toString('hex')}`;
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(home, 'pty-host.sock');
  const token = ensureToken(home);
  const host = spawn(process.execPath, [hostEntry], { env: { ...process.env, FOREMAN_HOME: home, FOREMAN_PIPE: pipe }, stdio: 'ignore', windowsHide: true });
  let client;
  try {
    client = await connectWithRetry(pipe, token, host);
    const output = [];
    const exited = new Promise((resolve) => client.on('exit', resolve));
    client.on('scrollback', (m) => output.push(m.data));
    client.on('data', (m) => output.push(m.data));
    await client.spawn({ id: 'it', file: process.execPath, args: ['-e', "process.stdout.write('hi')"], cwd: home, env: process.env, cols: 80, rows: 24 });
    client.attach('it');
    const exit = await exited;
    assert.deepEqual(exit, { id: 'it', code: 0 });
    assert.match(output.join(''), /hi/);
  } finally {
    client?.shutdown();
    client?.close();
    host.kill();
  }
});
