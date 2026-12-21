export const NODE_MIN_MAJOR = 22;

const check = (id, label, ok, { required = true, detail, hint } = {}) => ({ id, label, ok, required, ...(detail && { detail }), ...(!ok && hint && { hint }) });

function cliCheck(id, label, tool, facts, wanted, product) {
  const ok = facts.found && facts.authenticated;
  const detail = ok ? 'logged in' : facts.found ? 'not logged in' : 'not installed';
  return check(id, label, ok, { required: wanted, detail, hint: facts.found ? `Run \`${tool} auth login\`` : `Install ${product} and run \`${tool} auth login\`` });
}

function hooksCheck({ missing = [], elsewhere = [], error }) {
  const problems = [];
  if (error) problems.push(error);
  if (missing.length) problems.push(`missing: ${missing.join(', ')}`);
  if (elsewhere.length) problems.push(`pointing at another checkout: ${elsewhere.join(', ')}`);
  return check('hooks', 'foreman hooks in ~/.claude/settings.json', problems.length === 0, {
    detail: problems.join('; ') || 'installed', hint: 'Run `npm run install-hooks`',
  });
}

const PORT_DETAIL = { free: 'free', foreman: 'answered by foreman', busy: 'in use by another program' };

// Turns what was observed on this machine into the checklist; reading the machine is somewhere else.
export function evaluate(facts) {
  const major = Number.parseInt(facts.node, 10);
  const { port } = facts;
  return [
    check('node', `Node.js ${NODE_MIN_MAJOR} or newer`, major >= NODE_MIN_MAJOR, { detail: facts.node, hint: `Install Node.js ${NODE_MIN_MAJOR} or newer` }),
    check('claude', 'claude on PATH', facts.claude.found, {
      detail: facts.claude.found ? facts.claude.version ?? undefined : 'not found', hint: 'Install Claude Code and make sure `claude` is on PATH',
    }),
    cliCheck('gh', 'GitHub CLI (gh)', 'gh', facts.gh, facts.inbox.github, 'the GitHub CLI'),
    cliCheck('glab', 'GitLab CLI (glab)', 'glab', facts.glab, facts.inbox.gitlab, 'the GitLab CLI'),
    hooksCheck(facts.hooks),
    check('port', `Port ${port.number}`, port.state !== 'busy', { detail: PORT_DETAIL[port.state], hint: 'Stop the other program, or set FOREMAN_PORT or "port" in ~/.foreman/config.json' }),
    check('forbidden', '~/.foreman/forbidden.txt for check-clean', facts.forbidden.present, {
      required: false, detail: facts.forbidden.present ? 'present' : 'missing', hint: 'Development only: create it with one private term per line',
    }),
  ];
}

export const failed = (checks) => checks.some((c) => c.required && !c.ok);

export const formatChecklist = (checks) => checks.flatMap((c) => [
  `${c.ok ? '\u2713' : '\u2717'} ${c.label}${c.detail ? ` - ${c.detail}` : ''}${!c.ok && !c.required ? ' (optional)' : ''}`,
  ...(c.hint ? [`    fix: ${c.hint}`] : []),
]).join('\n');
