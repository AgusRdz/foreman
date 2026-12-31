import net from 'node:net';
import fs from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { createLineParser, encode } from '../framing.js';

export const SCROLLBACK_MAX = 1024 * 1024;
const DIM_MAX = 1000;

const dim = (value, fallback) => (Number.isInteger(value) && value > 0 && value <= DIM_MAX ? value : fallback);

function tokenMatches(given, expected) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// The host owns the ptys, so they outlive whoever started them. spawnPty is injected: tests use a fake, the entry point
// passes node-pty.
export function createHost({ spawnPty, token, scrollbackMax = SCROLLBACK_MAX }) {
  const ptys = new Map();
  const watchers = new Set();
  const sockets = new Set();
  let server;

  const send = (socket, msg) => {
    if (!socket.destroyed) socket.write(encode(msg));
  };

  function onSpawn(socket, msg) {
    const id = msg.id;
    if (typeof id !== 'string' || !id) return send(socket, { type: 'error', message: 'spawn needs an id' });
    if (ptys.get(id)?.alive) return send(socket, { type: 'error', id, message: 'id already running' });
    if (typeof msg.file !== 'string' || !Array.isArray(msg.args) || !msg.args.every((a) => typeof a === 'string')) {
      return send(socket, { type: 'error', id, message: 'spawn needs a file and string args' });
    }
    const env = Object.fromEntries(Object.entries(msg.env ?? {}).filter(([, v]) => typeof v === 'string'));
    let proc;
    try {
      proc = spawnPty({ file: msg.file, args: msg.args, cwd: msg.cwd, env, cols: dim(msg.cols, 120), rows: dim(msg.rows, 30) });
    } catch (err) {
      return send(socket, { type: 'error', id, message: `spawn failed: ${err.message}` });
    }
    const entry = {
      id, proc, cwd: msg.cwd, pid: proc.pid, alive: true, exitCode: null, startedAt: new Date().toISOString(), scrollback: '', clients: new Set(),
    };
    ptys.set(id, entry);
    proc.onData((data) => {
      entry.scrollback += data;
      if (entry.scrollback.length > scrollbackMax) entry.scrollback = entry.scrollback.slice(-scrollbackMax);
      for (const c of entry.clients) send(c, { type: 'data', id, data });
    });
    proc.onExit(({ exitCode }) => {
      entry.alive = false;
      entry.exitCode = exitCode ?? null;
      for (const c of new Set([...entry.clients, ...watchers])) send(c, { type: 'exit', id, code: entry.exitCode });
    });
    return send(socket, { type: 'spawned', id, pid: entry.pid });
  }

  function handle(socket, attached, msg) {
    const entry = typeof msg.id === 'string' ? ptys.get(msg.id) : undefined;
    switch (msg.type) {
      case 'spawn':
        return onSpawn(socket, msg);
      case 'list':
        return send(socket, {
          type: 'list',
          ptys: [...ptys.values()].map(({ id, cwd, pid, alive, exitCode, startedAt }) => ({ id, cwd, pid, alive, exitCode, startedAt })),
        });
      case 'watch':
        watchers.add(socket);
        return send(socket, { type: 'watching' });
      case 'attach':
        if (!entry) return send(socket, { type: 'error', id: msg.id, message: 'unknown pty' });
        send(socket, { type: 'scrollback', id: entry.id, data: entry.scrollback, cols: entry.proc.cols, rows: entry.proc.rows });
        if (!entry.alive) return send(socket, { type: 'exit', id: entry.id, code: entry.exitCode });
        entry.clients.add(socket);
        attached.add(entry);
        return undefined;
      case 'detach':
        if (entry) entry.clients.delete(socket);
        return undefined;
      case 'input':
        if (entry?.alive && typeof msg.data === 'string') entry.proc.write(msg.data);
        return undefined;
      case 'resize':
        if (entry?.alive) entry.proc.resize(dim(msg.cols, entry.proc.cols), dim(msg.rows, entry.proc.rows));
        return undefined;
      case 'kill':
        if (!entry) return send(socket, { type: 'error', id: msg.id, message: 'unknown pty' });
        if (entry.alive) entry.proc.kill();
        else ptys.delete(entry.id);
        return undefined;
      case 'shutdown':
        for (const e of ptys.values()) if (e.alive) e.proc.kill();
        send(socket, { type: 'bye' });
        return setImmediate(() => process.exit(0));
      default:
        return send(socket, { type: 'error', message: `unknown message type: ${msg.type}` });
    }
  }

  function onConnection(socket) {
    sockets.add(socket);
    const attached = new Set();
    let authed = false;
    socket.setEncoding('utf8');
    const parser = createLineParser((msg) => {
      if (!authed) {
        if (msg?.type === 'hello' && tokenMatches(msg.token, token)) {
          authed = true;
          return send(socket, { type: 'ready' });
        }
        send(socket, { type: 'error', message: 'unauthorized' });
        return socket.end();
      }
      try {
        return handle(socket, attached, msg ?? {});
      } catch (err) {
        return send(socket, { type: 'error', id: msg?.id, message: err.message });
      }
    }, { onInvalid: () => send(socket, { type: 'error', message: 'invalid JSON' }) });
    socket.on('data', (chunk) => {
      if (!parser.push(chunk)) socket.destroy();
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      watchers.delete(socket);
      for (const entry of attached) entry.clients.delete(socket);
    });
  }

  function listenOnce(pipe) {
    return new Promise((resolve, reject) => {
      server = net.createServer(onConnection);
      server.once('error', reject);
      server.listen(pipe, () => {
        server.removeListener('error', reject);
        if (process.platform !== 'win32') fs.chmodSync(pipe, 0o600);
        resolve(true);
      });
    });
  }

  // A unix socket file outlives a host that was killed; only a live host answers on it.
  const isServed = (pipe) => new Promise((resolve) => {
    const probe = net.connect(pipe);
    probe.once('connect', () => { probe.destroy(); resolve(true); });
    probe.once('error', () => resolve(false));
  });

  return {
    // Resolves false when another host already serves the pipe: that one keeps the sessions.
    async listen(pipe) {
      try {
        return await listenOnce(pipe);
      } catch (err) {
        if (err.code !== 'EADDRINUSE') throw err;
        if (process.platform === 'win32' || await isServed(pipe)) return false;
        fs.rmSync(pipe, { force: true });
        return listenOnce(pipe);
      }
    },
    close() {
      for (const s of sockets) s.destroy();
      return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
    },
  };
}
