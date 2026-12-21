const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const denied = (status, reason) => ({ ok: false, status, reason });

function contentTypeOf(headers) {
  return String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
}

// A page on another origin can only send a "simple" request, and a simple request cannot carry application/json or an
// image type: those need a preflight, which this server never answers. Host stops DNS rebinding onto 127.0.0.1.
export function checkRequest({ method, headers, port, upgrade = false, bodyType = 'json' }) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(headers.host)) return denied(403, 'bad host');
  const origin = headers.origin;
  if (origin !== undefined ? !hosts.some((h) => origin === `http://${h}`) : upgrade) return denied(403, 'bad origin');
  if (MUTATING.has(method)) {
    const type = contentTypeOf(headers);
    const ok = bodyType === 'image' ? type.startsWith('image/') : type === 'application/json';
    if (!ok) return denied(415, `expected ${bodyType === 'image' ? 'an image' : 'application/json'} body`);
  }
  return { ok: true };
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
