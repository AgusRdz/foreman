const FILES_MAX = 50;
const EMPTY = { prompts: 0, edits: 0, files: [], commits: 0, tests: 0, lastTest: null, subagents: 0, skill: null };
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);
const TESTS = new Set(['passed', 'failed', 'unknown']);
// Claude Code submits its own messages the same way as a prompt of mine.
const INJECTED = /^\s*<(?:task-notification|system-reminder|agent-message|teammate-message|local-command)/;

export const isMyPrompt = (prompt) => typeof prompt === 'string' && !INJECTED.test(prompt);

const isText = (v) => typeof v === 'string' && v !== '';

// What a session has done since it began, in running totals; null when the event adds nothing. The page compares them
// with what it saw the last time.
export function applyActivity(before, { event, prompt, toolName, edit, commit, test, skill }, now) {
  const a = before ?? EMPTY;
  const at = new Date(now).toISOString();
  if (event === 'UserPromptSubmit') return isMyPrompt(prompt) ? { ...a, prompts: a.prompts + 1 } : null;
  if (event !== 'PostToolUse' && event !== 'PostToolUseFailure') return null;
  const next = { ...a };
  if (TESTS.has(test)) Object.assign(next, { tests: a.tests + 1, lastTest: test });
  if (event === 'PostToolUse') {
    if (isText(edit)) Object.assign(next, { edits: a.edits + 1, files: [...a.files.filter((f) => f.path !== edit), { path: edit, at }].slice(-FILES_MAX) });
    if (commit === true) next.commits = a.commits + 1;
    if (SUBAGENT_TOOLS.has(toolName)) next.subagents = a.subagents + 1;
    if (isText(skill)) next.skill = { name: skill, at };
  }
  return JSON.stringify(next) === JSON.stringify(a) ? null : next;
}
