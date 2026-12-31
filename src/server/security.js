const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const BODY = {
  json: { takes: (type) => type === 'application/json', name: 'application/json' },
  image: { takes: (type) => type.startsWith('image/'), name: 'an image' },
  file: { takes: (type) => type === 'application/octet-stream', name: 'application/octet-stream' },
};

const denied = (status, reason) => ({ ok: false, status, reason });

function contentTypeOf(headers) {
  return String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
}

// A page on another origin can only send a "simple" request, and a simple request cannot carry application/json, an
// image type or application/octet-stream: those need a preflight, which this server never answers. Host stops DNS
// rebinding onto 127.0.0.1.
export function checkRequest({ method, headers, port, upgrade = false, bodyType = 'json', phoneAddress = null }) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const remote = phoneAddress !== null && headers.host === phoneAddress;
  if (!remote && !hosts.includes(headers.host)) return denied(403, 'bad host');
  if (phoneAddress !== null && (headers['tailscale-funnel-request'] !== undefined || (!remote && headers['x-forwarded-host'] !== undefined))) return denied(403, 'bad proxy');
  const origins = remote ? [`https://${phoneAddress}`] : hosts.map((h) => `http://${h}`);
  const origin = headers.origin;
  if (origin !== undefined ? !origins.includes(origin) : upgrade) return denied(403, 'bad origin');
  if (MUTATING.has(method)) {
    const { takes, name } = BODY[bodyType];
    if (!takes(contentTypeOf(headers))) return denied(415, `expected ${name} body`);
  }
  return { ok: true, remote };
}

export async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
