export function newSessionArgs(id, prompt, worktree) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (text.startsWith('-')) throw new Error('prompt must not start with "-": claude would read it as a flag');
  // One "--worktree=name" element: the flag's value is optional, so a separate name would be ambiguous with the prompt.
  const args = ['--session-id', id, ...(worktree ? [`--worktree=${worktree}`] : [])];
  return text ? [...args, text] : args;
}

export const resumeArgs = (id) => ['--resume', id];

// With either key set claude bills the API per token instead of using the plan it is logged in to.
export function withoutApiKeys(base) {
  const { ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ...rest } = base;
  return rest;
}

export const sessionEnv = (base, id, port) => ({ ...withoutApiKeys(base), FOREMAN_SESSION: id, FOREMAN_PORT: String(port) });
