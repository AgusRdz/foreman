import fs from 'node:fs';
import { isMyPrompt } from './activity.js';
import { transcriptOf } from './state.js';

const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const tagged = (text, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1] ?? '';

// What I typed, with a slash command as I wrote it and one run with ! without its tags; '' for what Claude Code writes in
// my name.
function typed(raw) {
  const text = raw.replace(REMINDER, '');
  if (/^\s*<command-/.test(text)) return `${tagged(text, 'command-name')} ${tagged(text, 'command-args')}`;
  if (/^\s*<bash-input>/.test(text)) return tagged(text, 'bash-input');
  return isMyPrompt(text) && !/^\s*(?:<bash-std|\[Request interrupted by user)/.test(text) ? text : '';
}

// The text of a transcript line I or Claude wrote, with its line breaks; null for tools, their output, thinking and what
// subagents said. What I type while Claude works is kept as an attachment.
export function said(line) {
  if (!/"type":\s*"(?:user|assistant|queued_command)"/.test(line) || /"type":\s*"tool_result"/.test(line)) return null;
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }
  const queued = entry?.attachment?.type === 'queued_command' && entry.attachment.commandMode === 'prompt' ? entry.attachment : null;
  const mine = entry?.type === 'user' || Boolean(queued);
  if ((!mine && entry?.type !== 'assistant') || entry.isMeta || entry.isSidechain || entry.isCompactSummary) return null;
  const content = queued ? queued.prompt : entry.message?.content;
  const text = typeof content === 'string' ? content
    : Array.isArray(content) ? content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => (mine ? typed(b.text) : b.text)).join('\n') : '';
  return { mine, at: typeof entry.timestamp === 'string' ? entry.timestamp : '', text: mine && typeof content === 'string' ? typed(text) : text };
}

// After a /clear nothing is written until the next prompt, and Resume goes back to the conversation it was started with.
export const currentTranscript = (s) => (fs.existsSync(s.transcript) ? s.transcript : transcriptOf(s, s.id));
