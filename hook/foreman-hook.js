// Claude Code command hook. It must stay silent and exit 0 whatever happens: its output can reach the session, and a
// stopped server is the normal case.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const POST_TIMEOUT_MS = 2000;

// Only these fields leave the hook: no prompt, tool input or message text.
export function hookPayload(raw, env) {
  if (!env.FOREMAN_SESSION) return null;
  const payload = { session: env.FOREMAN_SESSION, event: raw?.hook_event_name };
  if (typeof raw?.notification_type === 'string') payload.notificationType = raw.notification_type;
  if (typeof raw?.tool_name === 'string') payload.toolName = raw.tool_name;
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
