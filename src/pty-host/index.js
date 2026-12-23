import { createHost } from './host.js';
import { ensureToken, foremanHome, hostPipe } from '../paths.js';
import { loadPty } from '../runtime.js';

// Loaded here, not at the top of host.js, so a missing node-pty build is reported by the one process that needs it.
const pty = loadPty();

const spawnPty = ({ file, args, cwd, env, cols, rows }) => pty.spawn(file, args, { name: 'xterm-256color', cwd, env, cols, rows });

const host = createHost({ spawnPty, token: ensureToken(foremanHome()) });
host.listen(hostPipe()).then((listening) => { if (!listening) process.exit(0); });
