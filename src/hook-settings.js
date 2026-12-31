import fs from 'node:fs';
import path from 'node:path';

export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd'];

// Every tool call fires these; Claude would wait for each process start unless the hook runs in the background.
const BACKGROUND_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure']);
// A checkout runs its hook script; the executable of a release runs itself with "hook".
const MARKER = 'foreman-hook.js';
const BINARY_HOOK = /[\\/]foreman(?:\.exe)?" "hook"$/;

// Claude Code runs command hooks through bash (Git Bash on Windows), where backslashes would be escapes.
const unixPath = (p) => `"${p.replace(/\\/g, '/')}"`;
export const hookCommand = ({ node, script }) => `${unixPath(node)} ${unixPath(script)}`;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isForemanHook = (h) => h?.type === 'command' && typeof h.command === 'string' && (h.command.includes(MARKER) || BINARY_HOOK.test(h.command));

// Starting Git Bash and the hook can take seconds on a loaded computer, and an event that runs out of time is lost.
const HOOK_TIMEOUT_S = 15;
// A permission waits for a phone as long as it does in the terminal, a night included; see hook/foreman-hook.js.
export const PERMISSION_TIMEOUT_S = 12 * 60 * 60;

const entryFor = (event, command) => ({
  hooks: [{ type: 'command', command, timeout: event === 'PermissionRequest' ? PERMISSION_TIMEOUT_S : HOOK_TIMEOUT_S, ...(BACKGROUND_EVENTS.has(event) && { async: true }) }],
});

function validate(settings) {
  if (!isObject(settings)) throw new Error('settings do not hold a JSON object');
  if (settings.hooks !== undefined && !isObject(settings.hooks)) throw new Error('settings: "hooks" is not an object');
  for (const [event, entries] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(entries)) throw new Error(`settings: "hooks.${event}" is not a list`);
  }
}

// Foreman's hooks, on any earlier path, are taken out and the current one goes where the first of them stood; every
// other hook, and every other setting, is returned as it was.
export function installHooks(settings, command) {
  validate(settings);
  const hooks = {};
  for (const [event, entries] of Object.entries(settings.hooks ?? {})) {
    const kept = [];
    let at = -1;
    for (const entry of entries) {
      if (!Array.isArray(entry?.hooks) || !entry.hooks.some(isForemanHook)) {
        kept.push(entry);
        continue;
      }
      if (at < 0) at = kept.length;
      const others = entry.hooks.filter((h) => !isForemanHook(h));
      if (others.length) kept.push({ ...entry, hooks: others });
    }
    if (HOOK_EVENTS.includes(event)) kept.splice(at < 0 ? kept.length : at, 0, entryFor(event, command));
    if (kept.length) hooks[event] = kept;
  }
  for (const event of HOOK_EVENTS) if (!hooks[event]) hooks[event] = [entryFor(event, command)];
  return { ...settings, hooks };
}

// Which events have no foreman hook in these settings, and which have one of another copy: signature is this copy's hook
// script, or its executable.
export function hookStatus(settings, signature) {
  const status = { missing: [], elsewhere: [] };
  for (const event of HOOK_EVENTS) {
    const entries = Array.isArray(settings?.hooks?.[event]) ? settings.hooks[event] : [];
    const ours = entries.flatMap((entry) => (Array.isArray(entry?.hooks) ? entry.hooks : [])).filter(isForemanHook);
    if (!ours.length) status.missing.push(event);
    else if (!ours.some((h) => h.command.includes(unixPath(signature)))) status.elsewhere.push(event);
  }
  return status;
}

export function installHooksFile(file, command) {
  let text = null;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  let current = {};
  if (text?.trim()) {
    try {
      current = JSON.parse(text);
    } catch (err) {
      throw new Error(`${file} is not valid JSON (${err.message})`);
    }
  }
  const next = installHooks(current, command);
  if (JSON.stringify(next) === JSON.stringify(current) && text !== null) return { changed: false };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (text !== null) fs.copyFileSync(file, `${file}.bak`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return { changed: true };
}

// One file that fails does not keep the others from getting theirs; what failed is said at the end, all of it.
export function installHooksFiles(files, command) {
  const problems = [];
  for (const file of files) {
    try {
      installHooksFile(file, command);
    } catch (err) {
      problems.push(err.message.includes(file) ? err.message : `${file}: ${err.message}`);
    }
  }
  if (problems.length) throw new Error(problems.join('; '));
}
