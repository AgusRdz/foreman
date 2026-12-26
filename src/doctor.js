export const NODE_MIN_MAJOR = 22;

const check = (id, label, ok, { required = true, detail, hint } = {}) => ({ id, label, ok, required, ...(detail && { detail }), ...(!ok && hint && { hint }) });

function cliCheck(id, label, tool, facts, wanted, product) {
  const ok = facts.found && facts.authenticated;
  const detail = ok ? 'logged in' : facts.found ? 'not logged in' : 'not installed';
  return check(id, label, ok, { required: wanted, detail, hint: facts.found ? `Run \`${tool} auth login\`` : `Install ${product} and run \`${tool} auth login\`` });
}

// How one of foreman's commands is run: by the executable of a release, or as an npm script of a checkout.
const commandOf = (binary, name) => (binary ? `foreman ${name}` : `npm run ${name}`);

function hooksCheck({ name, file, missing = [], elsewhere = [], error }, binary) {
  const problems = [];
  if (error) problems.push(error);
  if (missing.length) problems.push(`missing: ${missing.join(', ')}`);
  if (elsewhere.length) problems.push(`pointing at another copy of foreman: ${elsewhere.join(', ')}`);
  return check(name ? `hooks:${name}` : 'hooks', name ? `foreman hooks of the account ${name}, in ${file}` : 'foreman hooks in ~/.claude/settings.json', problems.length === 0, {
    detail: problems.join('; ') || 'installed', hint: `Run \`${commandOf(binary, 'install-hooks')}\``,
  });
}

const PORT_DETAIL = { free: 'free', foreman: 'answered by foreman', busy: 'in use by another program' };

// Turns what was observed on this machine into the checklist; reading the machine is somewhere else.
export function evaluate(facts) {
  const major = Number.parseInt(facts.node, 10);
  const { port } = facts;
  return [
    facts.binary
      ? check('node', 'Node.js, built into foreman', true, { detail: facts.node })
      : check('node', `Node.js ${NODE_MIN_MAJOR} or newer`, major >= NODE_MIN_MAJOR, { detail: facts.node, hint: `Install Node.js ${NODE_MIN_MAJOR} or newer` }),
    check('claude', 'claude on PATH', facts.claude.found, {
      detail: facts.claude.found ? facts.claude.version ?? undefined : 'not found', hint: 'Install Claude Code and make sure `claude` is on PATH',
    }),
    cliCheck('gh', 'GitHub CLI (gh)', 'gh', facts.gh, facts.inbox.github, 'the GitHub CLI'),
    cliCheck('glab', 'GitLab CLI (glab)', 'glab', facts.glab, facts.inbox.gitlab, 'the GitLab CLI'),
    hooksCheck(facts.hooks, facts.binary),
    ...(facts.accounts ?? []).map((account) => hooksCheck(account, facts.binary)),
    check('port', `Port ${port.number}`, port.state !== 'busy', { detail: PORT_DETAIL[port.state], hint: 'Stop the other program, or set FOREMAN_PORT or "port" in ~/.foreman/config.json' }),
  ];
}

export const failed = (checks) => checks.some((c) => c.required && !c.ok);

export const formatChecklist = (checks) => checks.flatMap((c) => [
  `${c.ok ? '\u2713' : '\u2717'} ${c.label}${c.detail ? ` - ${c.detail}` : ''}${!c.ok && !c.required ? ' (optional)' : ''}`,
  ...(c.hint ? [`    fix: ${c.hint}`] : []),
]).join('\n');
