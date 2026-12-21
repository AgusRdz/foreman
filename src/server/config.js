import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { placeholdersOf } from './actions.js';

export const KINDS = ['github-review', 'github-mine', 'gitlab-review', 'gitlab-mine'];

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HOST = /^[a-z0-9][a-z0-9.-]*(:\d{1,5})?$/i;
const PROMPT_MAX = 2000;
const LABEL_MAX = 60;
const LIST_MAX = 100;

const fail = (message) => Object.assign(new Error(message), { status: 400 });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const defaultConfig = () => ({
  roots: [],
  actions: [],
  inbox: { github: { enabled: false }, gitlab: { enabled: false }, pollMinutes: 5 },
});

function list(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw fail(`${name} must be a list`);
  if (value.length > LIST_MAX) throw fail(`${name} has more than ${LIST_MAX} entries`);
  return value;
}

function flag(value, name, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw fail(`${name} must be true or false`);
  return value;
}

function validateRoots(input) {
  const roots = list(input, 'roots').map((root, i) => {
    if (typeof root !== 'string' || !path.isAbsolute(root.trim())) throw fail(`roots[${i}] must be an absolute path`);
    return root.trim();
  });
  return [...new Set(roots)];
}

function validateAction(raw, i, seen) {
  const at = `actions[${i}]`;
  if (!isObject(raw)) throw fail(`${at} must be an object`);
  const { id, label, prompt, appliesTo, isolated } = raw;
  if (typeof id !== 'string' || !SLUG.test(id)) throw fail(`${at}.id must be a slug of a-z, 0-9 and "-", up to 40 characters`);
  if (seen.has(id)) throw fail(`${at}.id is a duplicate: ${id}`);
  seen.add(id);
  if (typeof label !== 'string' || !label.trim() || label.trim().length > LABEL_MAX) throw fail(`${at}.label is required, up to ${LABEL_MAX} characters`);
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > PROMPT_MAX) throw fail(`${at}.prompt is required, up to ${PROMPT_MAX} characters`);
  if (prompt.trim().startsWith('-')) throw fail(`${at}.prompt must not start with "-": claude would read it as a flag`);
  const unknown = placeholdersOf(prompt).find((name) => !['key', 'url', 'repo', 'title'].includes(name));
  if (unknown) throw fail(`${at}.prompt has an unknown placeholder {${unknown}}; use {key}, {url}, {repo} or {title}`);
  if (!Array.isArray(appliesTo) || appliesTo.some((k) => !KINDS.includes(k))) throw fail(`${at}.appliesTo must be a list of ${KINDS.join(', ')}`);
  if (typeof isolated !== 'boolean') throw fail(`${at}.isolated must be true or false`);
  return { id, label: label.trim(), prompt, appliesTo: [...new Set(appliesTo)], isolated };
}

function validateInbox(raw = {}) {
  if (!isObject(raw)) throw fail('inbox must be an object');
  const { github = {}, gitlab = {}, pollMinutes = 5 } = raw;
  if (!isObject(github)) throw fail('inbox.github must be an object');
  if (!isObject(gitlab)) throw fail('inbox.gitlab must be an object');
  if (!Number.isInteger(pollMinutes) || pollMinutes < 1 || pollMinutes > 1440) throw fail('inbox.pollMinutes must be a whole number from 1 to 1440');
  const host = typeof gitlab.host === 'string' ? gitlab.host.trim() : gitlab.host;
  if (host !== undefined && host !== '' && (typeof host !== 'string' || !HOST.test(host))) throw fail('inbox.gitlab.host must be a host name such as git.example.org');
  return {
    github: { enabled: flag(github.enabled, 'inbox.github.enabled', false) },
    gitlab: { enabled: flag(gitlab.enabled, 'inbox.gitlab.enabled', false), ...(host && { host }) },
    pollMinutes,
  };
}

// Returns the normalized config: known fields only, defaults filled in.
export function validateConfig(input) {
  if (!isObject(input)) throw fail('config must be an object');
  const { port } = input;
  if (port !== undefined && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw fail('port must be a whole number from 1024 to 65535');
  const seen = new Set();
  return {
    ...(port !== undefined && { port }),
    roots: validateRoots(input.roots),
    actions: list(input.actions, 'actions').map((a, i) => validateAction(a, i, seen)),
    inbox: validateInbox(input.inbox),
  };
}

const versionOf = (config) => createHash('sha256').update(JSON.stringify(config)).digest('hex').slice(0, 16);

export function createConfigStore(file) {
  const listeners = [];

  function read() {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return { config: defaultConfig(), version: versionOf(defaultConfig()) };
      return unusable(`cannot read ${file}: ${err.message}`);
    }
    try {
      const config = validateConfig(JSON.parse(text));
      return { config, version: versionOf(config) };
    } catch (err) {
      return unusable(`${file} is not usable (${err.message}); showing the defaults`);
    }
  }

  function unusable(problem) {
    const config = defaultConfig();
    return { config, version: versionOf(config), problem };
  }

  return {
    read,

    // The input is the whole config plus the version it was edited from.
    write(input) {
      const { version, ...rest } = isObject(input) ? input : {};
      if (typeof version !== 'string') throw fail('version is required');
      const config = validateConfig(rest);
      if (version !== read().version) throw Object.assign(new Error('settings changed elsewhere, reload'), { status: 409 });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
      fs.renameSync(tmp, file);
      for (const fn of listeners) fn(config);
      return { config, version: versionOf(config) };
    },

    subscribe: (fn) => listeners.push(fn),
  };
}
