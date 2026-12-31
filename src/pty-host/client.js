import net from 'node:net';
import { EventEmitter } from 'node:events';
import { createLineParser, encode } from '../framing.js';

// Events: data {id,data}, scrollback {id,data}, exit {id,code}, problem {message}, close.
export class HostClient extends EventEmitter {
  static connect({ pipe, token }) {
    return new Promise((resolve, reject) => {
      const client = new HostClient(net.connect(pipe));
      client.socket.once('error', reject);
      client.socket.once('connect', () => client.send({ type: 'hello', token }));
      client.once('ready', () => {
        client.socket.removeListener('error', reject);
        resolve(client);
      });
      client.once('unauthorized', () => reject(new Error('unauthorized: the pty-host refused the token')));
    });
  }

  constructor(socket) {
    super();
    this.socket = socket;
    this.spawns = new Map();
    this.lists = [];
    this.watching = [];
    socket.setEncoding('utf8');
    const parser = createLineParser((msg) => this.onMessage(msg));
    socket.on('data', (chunk) => parser.push(chunk));
    socket.on('error', () => {});
    socket.on('close', () => {
      const gone = new Error('pty-host connection closed');
      for (const { reject } of this.spawns.values()) reject(gone);
      for (const { reject } of [...this.lists, ...this.watching]) reject(gone);
      this.emit('close');
    });
  }

  onMessage(msg) {
    switch (msg.type) {
      case 'ready':
        return this.emit('ready');
      case 'spawned':
        return this.spawns.get(msg.id)?.resolve({ pid: msg.pid }), this.spawns.delete(msg.id);
      case 'list':
        return this.lists.shift()?.resolve(msg.ptys);
      case 'watching':
        return this.watching.shift()?.resolve();
      case 'data':
        return this.emit('data', { id: msg.id, data: msg.data });
      case 'scrollback':
        return this.emit('scrollback', { id: msg.id, data: msg.data, cols: msg.cols, rows: msg.rows });
      case 'exit':
        return this.emit('exit', { id: msg.id, code: msg.code });
      case 'error': {
        if (msg.message === 'unauthorized') return this.emit('unauthorized');
        const pending = this.spawns.get(msg.id);
        if (pending) {
          this.spawns.delete(msg.id);
          return pending.reject(new Error(msg.message));
        }
        return this.emit('problem', { id: msg.id, message: msg.message });
      }
      default:
        return undefined;
    }
  }

  send(msg) {
    if (!this.socket.destroyed) this.socket.write(encode(msg));
  }

  spawn(spec) {
    return new Promise((resolve, reject) => {
      this.spawns.set(spec.id, { resolve, reject });
      this.send({ type: 'spawn', ...spec });
    });
  }

  list() {
    return new Promise((resolve, reject) => {
      this.lists.push({ resolve, reject });
      this.send({ type: 'list' });
    });
  }

  watch() {
    return new Promise((resolve, reject) => {
      this.watching.push({ resolve, reject });
      this.send({ type: 'watch' });
    });
  }

  attach(id) { this.send({ type: 'attach', id }); }
  detach(id) { this.send({ type: 'detach', id }); }
  input(id, data) { this.send({ type: 'input', id, data }); }
  resize(id, cols, rows) { this.send({ type: 'resize', id, cols, rows }); }
  kill(id) { this.send({ type: 'kill', id }); }
  shutdown() { this.send({ type: 'shutdown' }); }
  close() { this.socket.destroy(); }
}
