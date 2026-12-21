import fs from 'node:fs';
import path from 'node:path';
import { applyExit, applyHookEvent } from './state.js';
import { newSessionArgs, resumeArgs, sessionEnv } from './launch.js';

const PROMPT_MAX = 2000;
const TITLE_PROMPT_MAX = 60;

const fail = (status, message) => Object.assign(new Error(message), { status });

function existingDirectory(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) throw fail(400, 'cwd is required');
  const resolved = path.resolve(cwd.trim());
  let ok = false;
  try {
    ok = fs.statSync(resolved).isDirectory();
  } catch {
    // reported below
  }
  if (!ok) throw fail(400, `cwd is not an existing directory: ${resolved}`);
  return resolved;
}

const withoutEnd = ({ endedAt, exitCode, waitingSince, ...rest }) => rest;

export function createSessionManager({ registry, getHost, port, env, resolveClaude, newId, now, onChange }) {
  const view = (s) => ({
    ...s,
    title: s.prompt ? `${path.basename(s.cwd)}: ${s.prompt.slice(0, TITLE_PROMPT_MAX)}` : path.basename(s.cwd),
  });

  function patch(id, fields) {
    if (!fields) return false;
    registry.put({ ...registry.get(id), ...fields });
    onChange();
    return true;
  }

  async function launch(session, args) {
    const file = resolveClaude();
    if (!file) throw fail(400, 'claude was not found on PATH');
    const host = await getHost();
    await host.spawn({ id: session.id, file, args, cwd: session.cwd, env: sessionEnv(env, session.id, port), cols: 120, rows: 30 });
  }

  return {
    list: () => registry.all().map(view),

    async create({ cwd, prompt }) {
      const resolved = existingDirectory(cwd);
      const id = newId();
      let args;
      try {
        args = newSessionArgs(id, prompt);
      } catch (err) {
        throw fail(400, err.message);
      }
      const text = typeof prompt === 'string' ? prompt.trim().slice(0, PROMPT_MAX) : '';
      const session = { id, cwd: resolved, ...(text && { prompt: text }), state: 'starting', createdAt: new Date(now()).toISOString() };
      // Registered before the spawn: claude's first hook can arrive before the spawn is acknowledged.
      registry.put(session);
      try {
        await launch(session, args);
      } catch (err) {
        registry.remove(id);
        throw err;
      }
      onChange();
      return view(session);
    },

    async resume(id) {
      const session = registry.get(id);
      if (!session) throw fail(404, 'unknown session');
      if (session.state !== 'ended') throw fail(409, 'session is still running');
      const cwd = existingDirectory(session.cwd);
      const next = { ...withoutEnd(session), cwd, state: 'starting' };
      // Stored before the spawn for the same reason as in create.
      registry.put(next);
      try {
        await launch(next, resumeArgs(id));
      } catch (err) {
        registry.put(session);
        throw err;
      }
      onChange();
      return view(next);
    },

    async kill(id) {
      if (!registry.get(id)) throw fail(404, 'unknown session');
      (await getHost()).kill(id);
    },

    hook(event) {
      const session = registry.get(event.session);
      if (!session) return false;
      patch(session.id, applyHookEvent(session, event, now()));
      return true;
    },

    exited(id, code) {
      const session = registry.get(id);
      if (session) patch(id, applyExit(session, code, now()));
    },

    // After a server restart the pty-host is the truth about which sessions still run.
    async reconcile() {
      const byId = new Map((await (await getHost()).list()).map((p) => [p.id, p]));
      for (const session of registry.all()) {
        const pty = byId.get(session.id);
        if (pty?.alive) continue;
        patch(session.id, applyExit(session, pty?.exitCode, now()));
      }
    },
  };
}
