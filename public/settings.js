import { api } from './api.js';
import { autoReviewSection } from './auto-review-settings.js';
import { el } from './dom.js';
import { check, field, select, text } from './form.js';
import { createHealthSection } from './health-settings.js';
import { createSchedulesSection } from './schedules-settings.js';
import { THEMES } from './themes.js';

const KINDS = [
  ['github-review', 'GitHub: review requested'], ['github-mine', 'GitHub: mine'],
  ['gitlab-review', 'GitLab: review requested'], ['gitlab-mine', 'GitLab: mine'],
];
const PLACEHOLDER_HELP = '{key} PR/MR number, {url} its link, {repo} owner/name or group/project, {title} its title.';

const newAction = () => ({ id: '', label: '', prompt: '', appliesTo: [], isolated: true });

export function createSettings(root, { onSaved, onTheme }) {
  let draft = null;
  let version = null;
  let status = null;

  const say = (text, kind = 'ok', reload = false) => { status = { text, kind, reload }; render(); };

  async function load() {
    const { version: v, problem, ...config } = await api('GET', '/api/config');
    draft = structuredClone(config);
    version = v;
    status = problem ? { text: problem, kind: 'error' } : null;
    render();
    schedules.refresh().catch((err) => say(err.message, 'error'));
    health.refresh();
    return config;
  }

  async function save() {
    try {
      const { version: v, ...saved } = await api('PUT', '/api/config', { ...draft, version });
      draft = structuredClone(saved);
      version = v;
      say('Saved.');
      onSaved(saved);
      schedules.refresh().catch((err) => say(err.message, 'error'));
    } catch (err) {
      if (err.status === 409) say('Settings changed elsewhere, reload.', 'error', true);
      else say(err.message, 'error');
    }
  }

  const schedules = createSchedulesSection({ say });
  const health = createHealthSection();

  const rootsSection = () => el('fieldset', {},
    el('legend', {}, 'Roots'),
    el('p', { class: 'muted' }, 'Folders searched (three levels deep) for git repositories. Absolute paths.'),
    draft.roots.map((r, i) => el('div', { class: 'row' },
      text(() => r, (v) => { draft.roots[i] = v; }, { 'aria-label': `Root ${i + 1}`, placeholder: 'C:\\path\\to\\projects' }),
      el('button', { type: 'button', onclick: () => { draft.roots.splice(i, 1); render(); } }, 'Remove'))),
    el('button', { type: 'button', onclick: () => { draft.roots.push(''); render(); } }, 'Add root'));

  const actionCard = (a, i) => el('div', { class: 'card' },
    el('div', { class: 'row' },
      field('Id', text(() => a.id, (v) => { a.id = v; }, { placeholder: 'review' }), 'a-z, 0-9 and "-"'),
      field('Label', text(() => a.label, (v) => { a.label = v; }, { placeholder: 'Review' })),
      el('button', { type: 'button', onclick: () => { draft.actions.splice(i, 1); render(); } }, 'Delete')),
    field('Prompt', el('textarea', { rows: 3, spellcheck: false, value: a.prompt, oninput: (ev) => { a.prompt = ev.target.value; } }), PLACEHOLDER_HELP),
    el('fieldset', {},
      el('legend', {}, 'Applies to'),
      KINDS.map(([kind, label]) => check(label, () => a.appliesTo.includes(kind), (on) => {
        a.appliesTo = on ? [...a.appliesTo, kind] : a.appliesTo.filter((k) => k !== kind);
      }))),
    check('Isolated: run in its own git worktree', () => a.isolated, (on) => { a.isolated = on; }));

  const actionsSection = () => el('fieldset', {},
    el('legend', {}, 'Actions'),
    el('p', { class: 'muted' }, 'Buttons on inbox items. Each one starts a session with its prompt in the local clone.'),
    draft.actions.map(actionCard),
    el('button', { type: 'button', onclick: () => { draft.actions.push(newAction()); render(); } }, 'Add action'));

  const inboxSection = () => el('fieldset', {},
    el('legend', {}, 'Inbox'),
    check('GitHub (needs gh, signed in)', () => draft.inbox.github.enabled, (on) => { draft.inbox.github.enabled = on; }),
    check('GitLab (needs glab, signed in)', () => draft.inbox.gitlab.enabled, (on) => { draft.inbox.gitlab.enabled = on; }),
    field('GitLab host (empty for gitlab.com)', text(() => draft.inbox.gitlab.host, (v) => { draft.inbox.gitlab.host = v; }, { placeholder: 'git.example.org' })),
    field('Poll every (minutes)', el('input', {
      type: 'number', min: 1, max: 1440, value: draft.inbox.pollMinutes, oninput: (ev) => { draft.inbox.pollMinutes = Number(ev.target.value); },
    })));

  const themeSection = () => el('fieldset', {},
    el('legend', {}, 'Theme'),
    field('Colors', select(THEMES, draft.theme, (v) => { draft.theme = v; onTheme(v); }), 'Applies at once; Save keeps it.'));

  const portSection = () => el('fieldset', {},
    el('legend', {}, 'Port'),
    field('Server port (empty for 7430)', el('input', {
      type: 'number', min: 1024, max: 65535, value: draft.port ?? '', oninput: (ev) => { draft.port = ev.target.value === '' ? undefined : Number(ev.target.value); },
    }), 'Takes effect after a restart.'));

  function render() {
    if (!draft) return;
    root.replaceChildren(
      el('div', { class: 'bar' }, el('h2', {}, 'Settings')),
      health.node,
      el('form', { class: 'settings', onsubmit: (ev) => { ev.preventDefault(); save(); } },
        rootsSection(), actionsSection(), inboxSection(), schedules.render(draft, render), autoReviewSection(draft, render), themeSection(), portSection(),
        el('div', { class: 'row' },
          el('button', { type: 'submit', class: 'primary' }, 'Save'),
          status && el('span', { class: status.kind === 'error' ? 'status-error' : 'muted', role: status.kind === 'error' ? 'alert' : 'status' }, status.text),
          status?.reload && el('button', { type: 'button', onclick: () => load().then(onSaved).catch((err) => say(err.message, 'error')) }, 'Reload'))));
  }

  return { load, refreshSchedules: schedules.refresh };
}
