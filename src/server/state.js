import path from 'node:path';
import { isMyPrompt } from './activity.js';

// A tool finishing right after a permission prompt appears is a parallel sibling, not an answer; nobody approves this fast.
const SIBLING_WINDOW_MS = 2000;
const WAITING_NOTIFICATIONS = new Set(['permission_prompt', 'elicitation_dialog']);

const ASKS_MAX = 200;
const oneLine = (text) => (typeof text === 'string' ? text.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, ASKS_MAX) : '');

// The kinds of API error Claude Code tells apart; any other counts as unknown.
const ERRORS = new Set([
  'rate_limit', 'authentication_failed', 'oauth_org_not_allowed', 'account_on_hold', 'billing_error', 'invalid_request', 'model_not_found', 'server_error',
  'max_output_tokens', 'cloud_credential_error',
]);

const toWorking = { state: 'working', waitingSince: null };

// Claude reports where it runs (a worktree session lives under the repo) and where its transcript is; a record that does
// not look like a path or a transcript is ignored.
function locationOf(session, { cwd, transcriptPath }) {
  const fields = {};
  if (typeof cwd === 'string' && path.isAbsolute(cwd) && cwd !== session.actualCwd) fields.actualCwd = cwd;
  if (typeof transcriptPath === 'string' && path.isAbsolute(transcriptPath) && transcriptPath.endsWith('.jsonl') && transcriptPath !== session.transcript) fields.transcript = transcriptPath;
  return fields;
}

// Claude keeps the conversations of one folder side by side, each in a file named after its id.
export const transcriptOf = (session, conversation) => path.join(path.dirname(session.transcript), `${conversation}.jsonl`);

// Every conversation a session was in: the one it was started with, under its own id, and those it moved to since.
export const conversationsOf = (session) => [session.id, ...(session.conversations ?? [])];

const movedTo = (session, conversation) => ({
  conversation,
  ...(session.inner && { inner: undefined }),
  ...(session.leftBy && { leftBy: undefined }),
  ...(!conversationsOf(session).includes(conversation) && { conversations: [...(session.conversations ?? []), conversation] }),
});

// /clear and /resume end a conversation and start another one in the same session.
const SWITCHES = new Set(['clear', 'resume']);

// Tells the events of a session's own conversation from those of a claude run inside it, such as `claude -p` in a script,
// which inherits the session's environment and would end it with its own SessionEnd. Returns null for an event of another
// conversation, or the fields that follow a switch: conversation is null from the end of one to the start of the next.
// It is the session's id until claude says otherwise. The start of the next is lost when the server was down, so my next
// prompt names it too. A claude that a SessionEnd hook runs comes in between: it starts with 'startup', which a switch never
// does, or with 'resume' when it goes back to the conversation that ended, which a /clear, kept in leftBy, never does. After
// a /resume the two look the same. inner keeps its id so its prompts are not taken for mine. A hook of an earlier version
// names none, and is taken as before.
export function followConversation(session, { event, conversation, source, reason }) {
  if (typeof conversation !== 'string') return {};
  const current = session.conversation === undefined ? session.id : session.conversation;
  const isInner = source === 'startup' || (session.leftBy === 'clear' && source !== undefined && source !== 'clear');
  if (event === 'SessionStart' && current === null && isInner) return { conversation: null, inner: [...(session.inner ?? []), conversation] };
  if (event === 'SessionStart' && (session.state === 'starting' || current === null)) {
    return conversation === current ? {} : movedTo(session, conversation);
  }
  if (event === 'UserPromptSubmit' && current === null && !session.inner?.includes(conversation)) {
    return { ...movedTo(session, conversation), ...(session.transcript && { transcript: transcriptOf(session, conversation) }) };
  }
  // With its start lost, the end of the next conversation is the first sign of another switch.
  const isUnnamed = event === 'SessionEnd' && current === null && !session.inner?.includes(conversation);
  if (conversation !== current && !(isUnnamed && SWITCHES.has(reason))) return null;
  return event === 'SessionEnd' && SWITCHES.has(reason) ? { conversation: null, leftBy: reason, state: 'idle', waitingSince: null, background: 0, stopped: null } : {};
}

// Returns the fields to change, or null when the event changes nothing. idle_prompt is a reminder that a finished turn
// is still unanswered, and Stop already made it idle. Why a turn stopped short holds until the state changes again.
export function applyHookEvent(session, event, now) {
  const fields = transition(session, event, now);
  return session.stopped && fields?.state && !fields.stopped ? { ...fields, stopped: null } : fields;
}

function transition(session, { event, notificationType, cwd, transcriptPath, prompt, message, background, error }, now) {
  const { state } = session;
  if (state === 'ended') return null;
  switch (event) {
    case 'SessionStart': {
      const fields = { ...(state === 'starting' && { state: 'idle' }), ...locationOf(session, { cwd, transcriptPath }) };
      return Object.keys(fields).length ? fields : null;
    }
    case 'UserPromptSubmit': {
      const last = isMyPrompt(prompt) && prompt !== session.lastPrompt ? { lastPrompt: prompt } : {};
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
    // A turn that left subagents or shells running goes on when they report back.
    case 'Stop':
      if (background > 0) return { ...toWorking, background };
      return { state: 'idle', waitingSince: null, background: 0, lastAnsweredAt: new Date(now).toISOString() };
    // Neither an interrupted turn nor one an API error ended fires Stop. They answered nothing, so lastAnsweredAt stays.
    case 'Interrupt':
    case 'StopFailure': {
      const why = event === 'Interrupt' ? 'interrupted' : ERRORS.has(error) ? error : 'unknown';
      return { state: 'idle', waitingSince: null, background: 0, stopped: { why, at: new Date(now).toISOString() } };
    }
    case 'SessionEnd':
      return { state: 'ended', waitingSince: null, endedAt: new Date(now).toISOString() };
    default:
      return null;
  }
}

// Claude's SessionEnd hook often arrives before its process exits, and ends the session without a code: the exit then
// adds it, since Settings removes only a session that ended with 0.
export function applyExit(session, exitCode, now) {
  if (session.state === 'ended') return session.exitCode == null && exitCode != null ? { exitCode } : null;
  return { state: 'ended', waitingSince: null, endedAt: new Date(now).toISOString(), exitCode: exitCode ?? null };
}
