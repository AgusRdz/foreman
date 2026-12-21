import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HostClient } from '../pty-host/client.js';

const HOST_ENTRY = fileURLToPath(new URL('../pty-host/index.js', import.meta.url));
const START_ATTEMPTS = 60;
const START_DELAY_MS = 150;

// Detached and unref'd so the host, and every session in it, outlives this server.
function startHost() {
  spawn(process.execPath, [HOST_ENTRY], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Connects to the pty-host, starting it first when nothing answers on the pipe.
export function createHostLink({ pipe, token, onExit, onGone }) {
  async function open() {
    try {
      return await HostClient.connect({ pipe, token });
    } catch (first) {
      if (/unauthorized/.test(first.message)) throw first;
      startHost();
    }
    for (let i = 0; i < START_ATTEMPTS; i++) {
      await sleep(START_DELAY_MS);
      try {
        return await HostClient.connect({ pipe, token });
      } catch (err) {
        if (/unauthorized/.test(err.message)) throw err;
      }
    }
    throw new Error('pty-host did not start');
  }

  let control = null;

  // The shared connection hears every exit; a kill of a pty the host no longer has is an exit too.
  async function connectControl(onClosed) {
    const client = await open();
    client.on('exit', ({ id, code }) => onExit(id, code));
    client.on('problem', ({ id, message }) => message === 'unknown pty' && id && onGone(id));
    client.on('close', onClosed);
    await client.watch();
    return client;
  }

  return {
    open,
    get() {
      if (!control) {
        const forget = () => { if (control === promise) control = null; };
        const promise = connectControl(forget);
        control = promise;
        promise.catch(forget);
      }
      return control;
    },
  };
}
