export function newSessionArgs(id, prompt) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (text.startsWith('-')) throw new Error('prompt must not start with "-": claude would read it as a flag');
  return text ? ['--session-id', id, text] : ['--session-id', id];
}

export const resumeArgs = (id) => ['--resume', id];

export const sessionEnv = (base, id, port) => ({ ...base, FOREMAN_SESSION: id, FOREMAN_PORT: String(port) });
