import path from 'node:path';

// A tool finishing right after a permission prompt appears is a parallel sibling, not an answer; nobody approves this fast.
const SIBLING_WINDOW_MS = 2000;
const WAITING_NOTIFICATIONS = new Set(['permission_prompt', 'elicitation_dialog']);

const ASKS_MAX = 200;
const oneLine = (text) => (typeof text === 'string' ? text.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, ASKS_MAX) : '');

const toWorking = { state: 'working', waitingSince: null };

// Claude reports where it runs (a worktree session lives under the repo) and where its transcript is; a record that does
// not look like a path or a transcript is ignored.
function locationOf(session, { cwd, transcriptPath }) {
  const fields = {};
  if (typeof cwd === 'string' && path.isAbsolute(cwd) && cwd !== session.actualCwd) fields.actualCwd = cwd;
  if (typeof transcriptPath === 'string' && path.isAbsolute(transcriptPath) && transcriptPath.endsWith('.jsonl') && transcriptPath !== session.transcript) fields.transcript = transcriptPath;
  return fields;
}

// Returns the fields to change, or null when the event changes nothing. idle_prompt is a reminder that a finished turn
// is still unanswered, and Stop already made it idle.
export function applyHookEvent(session, { event, notificationType, cwd, transcriptPath, prompt, message }, now) {
  const { state } = session;
  if (state === 'ended') return null;
  switch (event) {
    case 'SessionStart': {
      const fields = { ...(state === 'starting' && { state: 'idle' }), ...locationOf(session, { cwd, transcriptPath }) };
      return Object.keys(fields).length ? fields : null;
    }
    case 'UserPromptSubmit': {
      const last = typeof prompt === 'string' && prompt !== session.lastPrompt ? { lastPrompt: prompt } : {};
      const fields = { ...(state !== 'working' && toWorking), ...last };
      return Object.keys(fields).length ? fields : null;
    }
    case 'PreToolUse':
      return state === 'idle' || state === 'starting' ? toWorking : null;
    case 'Notification':
      if (!WAITING_NOTIFICATIONS.has(notificationType) || state === 'waiting') return null;
      return { state: 'waiting', waitingSince: new Date(now).toISOString(), asks: oneLine(message) || null };
    // Approving a permission fires no hook, so a finished tool is the first sign the wait is over.
    case 'PostToolUse':
    case 'PostToolUseFailure': {
      if (state !== 'waiting') return null;
      const since = Date.parse(session.waitingSince);
      return Number.isNaN(since) || now - since >= SIBLING_WINDOW_MS ? toWorking : null;
    }
    case 'Stop':
      return { state: 'idle', waitingSince: null, lastAnsweredAt: new Date(now).toISOString() };
    case 'SessionEnd':
      return { state: 'ended', waitingSince: null, endedAt: new Date(now).toISOString() };
    default:
      return null;
  }
}

export function applyExit(session, exitCode, now) {
  if (session.state === 'ended') return null;
  return { state: 'ended', waitingSince: null, endedAt: new Date(now).toISOString(), exitCode: exitCode ?? null };
}
