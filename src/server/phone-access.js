import net from 'node:net';
import { readState, writeState } from './state-file.js';

// Tried in this order; one that already serves something else, or that another program holds, is left alone.
const PORTS = [443, 8443, 10000];
const RETRY_MS = 60_000;
const PROBE_MS = 1000;

// Tailscale serves a port that another program holds, such as a proxy in Docker, without a word, and then that program may
// answer in its place.
const answersHere = (port) => new Promise((resolve) => {
  const socket = net.connect({ host: '127.0.0.1', port });
  const done = (held) => { socket.destroy(); resolve(held); };
  socket.setTimeout(PROBE_MS, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});

// Whether a phone may reach foreman, at the address this computer has in my Tailscale network. foreman itself stays on
// 127.0.0.1: Tailscale answers there, with its own certificate, and passes it on. It stays on until I turn it off.
export function createPhoneAccess({ file, port, tailscale, isHeld = answersHere, onChange = () => {} }) {
  const target = `http://127.0.0.1:${port}`;
  let state = { on: false, tablet: false, name: null, port: null, ...readState(file) };
  let problem = null;
  let last = Promise.resolve();

  function keep(fields) {
    state = { ...state, ...fields };
    writeState(file, state);
  }
  // One change at a time: turned off while it is being turned on, it must end off.
  function inTurn(fn) {
    const run = last.then(fn);
    last = run.catch(() => {});
    return run;
  }

  const isOurs = (config, name, p) => {
    const handlers = config.Web?.[`${name}:${p}`]?.Handlers ?? {};
    return handlers['/']?.Proxy === target && Object.keys(handlers).length === 1 && !config.AllowFunnel?.[`${name}:${p}`];
  };
  const isFree = (config, p) => ![config, ...Object.values(config.Foreground ?? {})].some((c) => c?.TCP?.[p]);

  async function connect() {
    const name = await tailscale.name();
    const config = await tailscale.serving();
    const ours = PORTS.find((p) => isOurs(config, name, p));
    if (ours) return { name, port: ours };
    let free;
    for (const p of PORTS) if (!free && isFree(config, p) && !await isHeld(p)) free = p;
    if (!free) throw new Error(`Something else already uses ports ${PORTS.join(', ')} of this computer. Free one of them, and try again.`);
    await tailscale.serve(free, target);
    return { name, port: free };
  }

  const check = () => inTurn(async () => {
    if (!state.on) return;
    const before = JSON.stringify([state, problem]);
    try {
      const at = await connect();
      if (at.name !== state.name || at.port !== state.port) keep(at);
      problem = null;
    } catch (err) {
      problem = { message: err.message, url: err.url ?? null };
    }
    if (JSON.stringify([state, problem]) !== before) onChange();
  });

  const address = () => (state.on && state.name ? `${state.name}${state.port === 443 ? '' : `:${state.port}`}` : null);

  return {
    isOn: () => state.on,
    hasTablet: () => state.tablet,
    address,
    status: () => ({ on: state.on, tablet: state.tablet, address: address(), problem }),
    check,

    // Off until Tailscale has the address, so what is missing is said and nothing is left half on.
    turnOn: () => inTurn(async () => {
      try {
        const at = await connect();
        problem = null;
        keep({ on: true, ...at });
      } catch (err) {
        problem = { message: err.message, url: err.url ?? null };
      }
    }),

    // foreman stops answering there at once, whatever Tailscale says after.
    turnOff() {
      keep({ on: false });
      return inTurn(async () => {
        problem = null;
        const { name, port: p } = state;
        if (!name) return;
        try {
          if (isOurs(await tailscale.serving(), name, p)) await tailscale.stop(p);
        } catch (err) {
          problem = { message: `foreman no longer answers there, but Tailscale keeps the address: ${err.message}`, url: err.url ?? null };
        }
      });
    },

    setTablet: (tablet) => keep({ tablet }),

    // At logon the server may start before Tailscale does.
    start() {
      check();
      setInterval(() => { if (problem) check(); }, RETRY_MS).unref();
    },
  };
}
