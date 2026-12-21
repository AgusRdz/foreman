export function newSessionArgs(id, prompt, worktree) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (text.startsWith('-')) throw new Error('prompt must not start with "-": claude would read it as a flag');
  // One "--worktree=name" element: the flag's value is optional, so a separate name would be ambiguous with the prompt.
  const args = ['--session-id', id, ...(worktree ? [`--worktree=${worktree}`] : [])];
  return text ? [...args, text] : args;
}

export const resumeArgs = (id) => ['--resume', id];

export const sessionEnv = (base, id, port) => ({ ...base, FOREMAN_SESSION: id, FOREMAN_PORT: String(port) });
