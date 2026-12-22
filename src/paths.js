import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PORT = 7430;

export const foremanHome = (env = process.env) => env.FOREMAN_HOME || path.join(os.homedir(), '.foreman');

// Turns a leading ~ into the home folder, since only a shell does that; any other path is returned as it is.
export const expandHome = (input, home = os.homedir()) => (/^~(?:[\\/]|$)/.test(input) ? path.resolve(path.join(home, input.slice(1))) : input);

const validPort = (n) => (Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null);

// FOREMAN_PORT, then "port" in config.json, then the default; a value outside 1024-65535 counts as not set.
export const resolvePort = (env, config) => validPort(Number(env.FOREMAN_PORT)) ?? validPort(config?.port) ?? DEFAULT_PORT;

function readConfig(home) {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  } catch {
    return null;
  }
}

export const serverPort = (env = process.env, home = foremanHome(env)) => resolvePort(env, readConfig(home));

// The pipe name carries a hash instead of the account name, so two users of one machine get two hosts.
export function hostPipe({
  platform = process.platform, username = os.userInfo().username, env = process.env, home = foremanHome(env),
} = {}) {
  if (env.FOREMAN_PIPE) return env.FOREMAN_PIPE;
  if (platform !== 'win32') return path.join(home, 'pty-host.sock');
  return `\\\\.\\pipe\\foreman-pty-host-${createHash('sha256').update(username).digest('hex').slice(0, 12)}`;
}

// Whoever holds the pipe can start processes as this user, so every connection must present this token first.
export function ensureToken(home = foremanHome()) {
  const file = path.join(home, 'host.token');
  fs.mkdirSync(home, { recursive: true });
  try {
    fs.writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  return fs.readFileSync(file, 'utf8').trim();
}
