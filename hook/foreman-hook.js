// Claude Code command hook. It must stay silent and exit 0 whatever happens: its output can reach the session, and a
// stopped server is the normal case.
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const POST_TIMEOUT_MS = 2000;
const PROMPT_MAX = 300;
const MESSAGE_MAX = 200;

const isAbsolute = (value) => typeof value === 'string' && path.isAbsolute(value);

// Only these fields leave the hook, and they go to 127.0.0.1 only: the event, the notification type and tool name, on
// SessionStart the session's working directory and transcript path, on UserPromptSubmit the start of the prompt
// (foreman shows it as the session's last prompt), and on Notification the start of its message (foreman shows it as
// what the session asks). No tool input.
export function hookPayload(raw, env) {
  if (!env.FOREMAN_SESSION) return null;
  const payload = { session: env.FOREMAN_SESSION, event: raw?.hook_event_name };
  if (typeof raw?.notification_type === 'string') payload.notificationType = raw.notification_type;
  if (typeof raw?.tool_name === 'string') payload.toolName = raw.tool_name;
  if (raw?.hook_event_name === 'SessionStart') {
    if (isAbsolute(raw.cwd)) payload.cwd = raw.cwd;
    if (isAbsolute(raw.transcript_path)) payload.transcriptPath = raw.transcript_path;
  }
  if (raw?.hook_event_name === 'UserPromptSubmit' && typeof raw.prompt === 'string') payload.prompt = raw.prompt.slice(0, PROMPT_MAX);
  if (raw?.hook_event_name === 'Notification' && typeof raw.message === 'string') payload.message = raw.message.slice(0, MESSAGE_MAX);
  return payload;
}

function post(port, payload) {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/hook', method: 'POST', timeout: POST_TIMEOUT_MS, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } },
      (res) => { res.resume(); res.on('end', resolve); },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', resolve);
    req.end(body);
  });
}

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

async function main() {
  try {
    if (!process.env.FOREMAN_SESSION || !process.env.FOREMAN_PORT) return;
    const payload = hookPayload(JSON.parse(await readStdin()), process.env);
    if (payload?.event) await post(process.env.FOREMAN_PORT, payload);
  } catch {
    // a hook never disturbs the session
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
  process.exit(0);
}
