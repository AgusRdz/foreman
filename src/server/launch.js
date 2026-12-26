export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// bypassPermissions is left out on purpose: schedules and auto-review start sessions with nobody watching.
export const PERMISSION_MODES = ['manual', 'acceptEdits', 'plan', 'auto', 'dontAsk'];
export const ACCOUNT_MAX = 40;
// Any model name, so a new one needs no release; the characters are those of aliases, full names, Bedrock ids and ARNs.
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/[\]-]{0,127}$/;

// Only the options that are set: an empty one is claude's own default, which passes no flag.
export function cleanLaunchOptions(raw, at = '') {
  const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  const given = (value) => (typeof value === 'string' ? value.trim() : value ?? '');
  const [model, effort, permissionMode, account] = [raw.model, raw.effort, raw.permissionMode, raw.account].map(given);
  if (model !== '' && (typeof model !== 'string' || !MODEL.test(model))) refuse(`${at}model must be a model name such as opus, up to 128 characters`);
  if (effort !== '' && !EFFORTS.includes(effort)) refuse(`${at}effort must be one of ${EFFORTS.join(', ')}`);
  if (permissionMode !== '' && !PERMISSION_MODES.includes(permissionMode)) refuse(`${at}permissionMode must be one of ${PERMISSION_MODES.join(', ')}`);
  if (account !== '' && (typeof account !== 'string' || account.length > ACCOUNT_MAX)) refuse(`${at}account must be the name of an account, up to ${ACCOUNT_MAX} characters`);
  return { ...(model && { model }), ...(effort && { effort }), ...(permissionMode && { permissionMode }), ...(account && { account }) };
}

const optionFlags = ({ model, effort, permissionMode }) => [
  ...(model ? [`--model=${model}`] : []), ...(effort ? [`--effort=${effort}`] : []), ...(permissionMode ? [`--permission-mode=${permissionMode}`] : []),
];

export function newSessionArgs(id, prompt, worktree, options = {}) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (text.startsWith('-')) throw new Error('prompt must not start with "-": claude would read it as a flag');
  // One "--worktree=name" element: the flag's value is optional, so a separate name would be ambiguous with the prompt.
  const args = ['--session-id', id, ...(worktree ? [`--worktree=${worktree}`] : []), ...optionFlags(options)];
  return text ? [...args, text] : args;
}

export const resumeArgs = (id, options = {}) => ['--resume', id, ...optionFlags(options)];

// With either key set claude bills the API per token instead of using the plan it is logged in to.
export function withoutApiKeys(base) {
  const { ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ...rest } = base;
  return rest;
}

// The terminal foreman was started from is not the one its sessions run in. Told it is Apple's Terminal, claude asks that
// app for its settings before it notifies, and macOS asks whether "node" may control Terminal.
function withoutTerminal(base) {
  const { TERM_PROGRAM, TERM_PROGRAM_VERSION, ...rest } = base;
  return rest;
}

// Claude is not told to draw images: forced, it picks kitty's unicode placeholders, which the page's terminal cannot draw.
// claudeDir is the folder of an account; without one the variable is left as it was, which is the default account.
export const sessionEnv = (base, id, port, claudeDir) => ({
  ...withoutTerminal(withoutApiKeys(base)), FOREMAN_SESSION: id, FOREMAN_PORT: String(port), ...(claudeDir && { CLAUDE_CONFIG_DIR: claudeDir }),
});
