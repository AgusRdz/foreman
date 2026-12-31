// Claude Code command hook. It must stay silent and exit 0 whatever happens: its output can reach the session, and a
// stopped server is the normal case. The one thing it ever prints is my answer to a permission, given on a phone.
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PERMISSION_TIMEOUT_S } from '../src/hook-settings.js';
import { keyHeader, serverPort } from '../src/paths.js';

const POST_TIMEOUT_MS = 2000;
// It ends by itself before Claude stops it.
const ANSWER_TIMEOUT_MS = (PERMISSION_TIMEOUT_S - 60) * 1000;
const INPUT_MAX = 48 * 1024;
const PART_MAX = 4000;
const PROMPT_MAX = 300;
const MESSAGE_MAX = 200;
const PATH_MAX = 500;
const SKILL_MAX = 80;
const WORD = /^[a-z_]{1,40}$/;
const BACKGROUND_TYPES = new Set(['subagent', 'shell', 'workflow']);

const isWord = (value) => typeof value === 'string' && WORD.test(value);
const isAbsolute = (value) => typeof value === 'string' && path.isAbsolute(value);

const TEST = /^(?:(?:npm|pnpm|yarn)(?: run)? test\b|node\b.* --test\b|dotnet test\b|ng test\b|go test\b|cargo test\b|(?:python3? -m )?pytest\b|npx (?:vitest|jest)\b)/;

// A command is told apart here, so its text never leaves: only that it was a commit or a test run. Whether a test run
// passed is known only when it was the last command and nothing was piped.
function commandFacts({ command, run_in_background: background }, ok) {
  if (typeof command !== 'string') return {};
  const parts = command.split(/&&|\|\||[;\n]/).map((c) => c.trim().replace(/^(?:\w+=\S*\s+)+/, '')).filter(Boolean);
  const facts = {};
  if (ok && parts.some((c) => /^git\b.*\bcommit\b/.test(c))) facts.commit = true;
  if (parts.some((c) => TEST.test(c))) {
    const last = parts.at(-1);
    facts.test = TEST.test(last) && !last.includes('|') && !background ? (ok ? 'passed' : 'failed') : 'unknown';
  }
  return facts;
}

function toolFacts(raw) {
  const ok = raw?.hook_event_name === 'PostToolUse';
  const input = raw?.tool_input;
  if ((!ok && raw?.hook_event_name !== 'PostToolUseFailure') || !input) return {};
  if (raw.tool_name === 'Bash') return commandFacts(input, ok);
  const file = input.file_path ?? input.notebook_path;
  if (ok && ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(raw.tool_name) && typeof file === 'string') return { edit: file.slice(0, PATH_MAX) };
  if (ok && raw.tool_name === 'Skill' && typeof input.skill === 'string') return { skill: input.skill.slice(0, SKILL_MAX) };
  return {};
}

// Only these fields leave the hook, and they go to 127.0.0.1 only: the event, the notification type and tool name, on
// SessionStart the session's working directory and transcript path, on UserPromptSubmit the start of the prompt
// (foreman shows it as the session's last prompt), on Notification the start of its message (foreman shows it as what
// the session asks), on Stop how many background tasks still run, on StopFailure the
// kind of error, never its text, and what toolFacts tells about a finished tool. Claude's own id of the conversation goes
// too, with why it started or ended: a claude run inside a session has the session's environment, but not its
// conversation. Of a session foreman did not start, its own id and working directory too.
export function hookPayload(raw, env) {
  const outside = !env.FOREMAN_SESSION;
  const session = outside ? raw?.session_id : env.FOREMAN_SESSION;
  if (typeof session !== 'string' || !session) return null;
  const payload = { session, event: raw?.hook_event_name };
  if (outside) {
    if (!isAbsolute(raw.cwd)) return null;
    Object.assign(payload, { external: true, cwd: raw.cwd });
  } else if (typeof raw?.session_id === 'string') payload.conversation = raw.session_id;
  if (raw?.hook_event_name === 'SessionStart' && isWord(raw.source)) payload.source = raw.source;
  if (raw?.hook_event_name === 'SessionEnd' && isWord(raw.reason)) payload.reason = raw.reason;
  if (typeof raw?.notification_type === 'string') payload.notificationType = raw.notification_type;
  if (typeof raw?.tool_name === 'string') payload.toolName = raw.tool_name;
  if (raw?.hook_event_name === 'SessionStart') {
    if (isAbsolute(raw.cwd)) payload.cwd = raw.cwd;
    if (isAbsolute(raw.transcript_path)) payload.transcriptPath = raw.transcript_path;
  }
  if (raw?.hook_event_name === 'UserPromptSubmit' && typeof raw.prompt === 'string') payload.prompt = raw.prompt.slice(0, PROMPT_MAX);
  if (raw?.hook_event_name === 'Notification' && typeof raw.message === 'string') payload.message = raw.message.slice(0, MESSAGE_MAX);
  if (raw?.hook_event_name === 'Stop' && Array.isArray(raw.background_tasks)) payload.background = raw.background_tasks.filter((t) => BACKGROUND_TYPES.has(t?.type)).length;
  if (raw?.hook_event_name === 'StopFailure' && isWord(raw.error)) payload.error = raw.error;
  return Object.assign(payload, toolFacts(raw));
}

// What Claude asks leave for, cut when it is too long to send. Sent only when foreman says that a phone may answer.
export function permissionRequest(raw, env) {
  const whole = { session: env.FOREMAN_SESSION, conversation: raw.session_id, tool: raw.tool_name, input: raw.tool_input ?? {} };
  const fits = (request) => Buffer.byteLength(JSON.stringify(request)) <= INPUT_MAX;
  if (fits(whole)) return whole;
  const input = JSON.parse(JSON.stringify(whole.input), (_key, value) => (typeof value === 'string' ? value.slice(0, PART_MAX) : value));
  const cut = { ...whole, input, cut: true };
  return fits(cut) ? cut : { ...cut, input: {} };
}

// A question and a plan are allowed only with their input given back, a question with its answers in it.
export function decisionOutput(raw, { behavior, answers }) {
  const decision = behavior === 'allow'
    ? { behavior, ...(['AskUserQuestion', 'ExitPlanMode'].includes(raw.tool_name) && { updatedInput: { ...raw.tool_input, ...(answers && { answers }) } }) }
    : { behavior: 'deny', message: 'The user said no from their phone. Stop, and wait for them to say how to go on.' };
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });
}

function post(port, payload, { route = '/api/hook', timeout = POST_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      { host: '127.0.0.1', port, path: route, method: 'POST', timeout, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...keyHeader() } },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (d) => { text += d; });
        res.on('error', () => resolve(null));
        res.on('end', () => {
          try {
            resolve(res.statusCode === 200 ? JSON.parse(text) : null);
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end(body);
  });
}

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

export async function main() {
  try {
    if (process.env.FOREMAN_IGNORE) return;
    const raw = JSON.parse(await readStdin());
    const payload = hookPayload(raw, process.env);
    if (!payload?.event) return;
    const told = await post(serverPort(), payload);
    // In dontAsk mode Claude says no by itself, and shows no dialog to answer meanwhile.
    if (payload.event !== 'PermissionRequest' || !told?.asks || raw.permission_mode === 'dontAsk') return;
    const answer = await post(serverPort(), permissionRequest(raw, process.env), { route: '/api/permission', timeout: ANSWER_TIMEOUT_MS });
    if (answer?.behavior) await new Promise((resolve) => { process.stdout.write(decisionOutput(raw, answer), resolve); });
  } catch {
    // a hook never disturbs the session
  }
}

// Run as a script by a checkout's hooks; the executable of a release calls main itself.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0));
