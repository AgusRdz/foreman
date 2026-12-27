// The one entry of foreman: the executable of a release runs it, and so do the npm scripts of a checkout. Each command
// loads only what it needs, which keeps a hook, run on every tool call, quick.
import { version } from './runtime.js';

const USAGE = `foreman ${version}

usage: foreman [command]

  start                          run the server (the default)
  stop [--all]                   stop the server; --all also ends the pty-host and its sessions
  open [--code]                  open the page in the browser and connect it; --code prints a code to paste
  doctor                         check what foreman needs
  install-hooks [settings file]  add foreman's hooks to Claude Code's settings
  install-autostart [--desktop]  start the server at logon (macOS, Windows, WSL)
  uninstall-autostart
  update [--check] [--force]     install the latest release
  version`;

// A command that keeps running answers null, and the process stays; the others answer their exit code.
const COMMANDS = {
  start: async () => { await import('./server/index.js'); return null; },
  'pty-host': async () => { await import('./pty-host/index.js'); return null; },
  hook: async () => { await (await import('../hook/foreman-hook.js')).main(); return 0; },
  stop: async (args) => (await import('./commands/stop.js')).run(args),
  open: async (args) => (await import('./commands/open.js')).run(args),
  doctor: async () => (await import('./commands/doctor.js')).run(),
  'install-hooks': async (args) => (await import('./commands/install-hooks.js')).run(args),
  'install-autostart': async (args) => (await import('./commands/autostart.js')).run('install', args),
  'uninstall-autostart': async (args) => (await import('./commands/autostart.js')).run('uninstall', args),
  update: async (args) => (await import('./commands/update.js')).run(args),
  version: async () => { console.log(version); return 0; },
  help: async () => { console.log(USAGE); return 0; },
};
const ALIASES = { '--version': 'version', '-v': 'version', '--help': 'help', '-h': 'help' };

const [given = 'start', ...args] = process.argv.slice(2);
const name = ALIASES[given] ?? given;
if (!Object.hasOwn(COMMANDS, name)) {
  console.error(`foreman: unknown command "${given}"\n\n${USAGE}`);
  process.exit(1);
}
COMMANDS[name](args).then((code) => { if (code !== null) process.exit(code); }, (err) => {
  console.error(`foreman ${name}: ${err.message}`);
  process.exit(1);
});
