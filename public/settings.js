import { accountsPanel } from './accounts-settings.js';
import { api } from './api.js';
import { autoReviewSection } from './auto-review-settings.js';
import { comfortPanel } from './comfort-settings.js';
import { el } from './dom.js';
import { openFolderChooser } from './folder-chooser.js';
import { activeHours, check, field, launchOptionFields, number, panel, select, text } from './form.js';
import { createHealthSection } from './health-settings.js';
import { createPhoneSection } from './phone-settings.js';
import { icon } from './icons.js';
import { accountFor, clonesUnder } from './model.js';
import { createSchedulesSection } from './schedules-settings.js';
import { DEFAULT_SOUNDS, OWN_PREFIX, SOUND_OPTIONS, playSound } from './sounds.js';
import { DARK, LIGHT } from './themes.js';
import { isMac } from './keys.js';
import { createWorktreesSection } from './worktrees-settings.js';

const TABS = [['repositories', 'Repositories'], ['actions', 'Actions'], ['schedules', 'Schedules'], ['auto-review', 'Auto-review'], ['sessions', 'Sessions'], ['appearance', 'Appearance'], ['notifications', 'Notifications'], ['integrations', 'Integrations'], ['phone', 'Phone access']];
const KINDS = [
  ['github-review', 'GitHub: review requested or assigned'], ['github-mine', 'GitHub: mine'], ['github-issue', 'GitHub: assigned issues'],
  ['gitlab-review', 'GitLab: review requested or assigned'], ['gitlab-mine', 'GitLab: mine'], ['gitlab-issue', 'GitLab: assigned issues'],
];
const PLACEHOLDER_HELP = '{key} PR, MR or issue number, {url} its link, {repo} owner/name or group/project, {title} its title.';

// "GitHub: review requested, mine; GitLab: mine", from the kinds an action applies to.
function appliesLabel(appliesTo) {
  const bySource = new Map();
  for (const [kind, label] of KINDS) {
    if (!appliesTo.includes(kind)) continue;
    const [source, what] = label.split(': ');
    bySource.set(source, [...(bySource.get(source) ?? []), what]);
  }
  return [...bySource].map(([source, whats]) => `${source}: ${whats.join(', ')}`).join('; ');
}

// The skill a prompt such as "/review-pr {url}" runs, by its name.
const skillOf = (prompt) => /^\/([a-z0-9][a-z0-9-]*)(?:\s|$)/.exec(prompt ?? '')?.[1] ?? null;

// A prompt box as tall as its text, up to the most the stylesheet allows.
const fitHeight = (box) => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };

const DISMISS_CHOICES = [['', 'Keep it until I dismiss it'], ['0', 'Remove it at once'], ['1', 'Remove it after a minute'], ['5', 'Remove it after 5 minutes'], ['15', 'Remove it after 15 minutes'], ['60', 'Remove it after an hour']];

// A number typed into config.json by hand is offered too, so the choice shown is the one saved.
const dismissChoices = (minutes) => (minutes === null || DISMISS_CHOICES.some(([v]) => v === String(minutes)) ? DISMISS_CHOICES : [...DISMISS_CHOICES, [String(minutes), `Remove it after ${minutes} minutes`]]);

const LOW_USAGE = [5, 10, 15, 20, 25, 30, 40, 50];
const lowUsageChoices = (percent) => [['', 'Never'], ...[...new Set([...LOW_USAGE, ...(percent ? [percent] : [])])].sort((a, b) => a - b).map((n) => [String(n), `With ${n}% left`])];

const TIMELINE_DAYS = [1, 3, 7, 14, 30];
const timelineChoices = (days) => [['', 'Off, and delete what there is'], ...[...new Set([...TIMELINE_DAYS, ...(days ? [days] : [])])].sort((a, b) => a - b).map((n) => [String(n), n === 1 ? 'Only today' : `${n} days`])];

const newAction = () => ({ id: '', label: '', prompt: '', appliesTo: [], isolated: true });
// A column with no title, the buttons', is named for screen readers.
const table = (headers, rows) => el('div', { class: 'table-wrap' }, el('table', { class: 'grid' }, el('thead', {}, el('tr', {}, headers.map((h) => el('th', {}, h || el('span', { class: 'sr-only' }, 'Actions'))))), el('tbody', {}, rows)));

export function createSettings(root, { folderDialog, hasSession, onSaved, onSession, onTheme, onThemesChanged, onQuit, onPermission, onUpdate, onHooks }) {
  let draft = null;
  let version = null;
  let status = null;
  let tab = 'repositories';
  let editingAction = null;
  let savedRoots = [];
  let repos = [];
  let newRoot = '';
  let saved = '';
  let own = { folder: '', themes: [] };
  let ownSounds = { folder: '', sounds: [] };
  let fonts = [];
  let update = null;
  let checking = false;
  const installing = new Set();
  const saveButton = el('button', { type: 'submit', class: 'btn primary' }, 'Save');
  const discardButton = el('button', { type: 'button', class: 'btn', onclick: discard }, 'Discard');
  const barStatus = el('span', {});
  const bar = el('div', { class: 'row savebar' }, saveButton, discardButton, barStatus);

  // A message that something worked goes away by itself, a long one later; an error stays until something changes it.
  let fading = null;
  const say = (text, kind = 'ok', reload = false) => {
    const shown = { text, kind, reload };
    status = shown;
    clearTimeout(fading);
    if (kind === 'ok') fading = setTimeout(() => { if (status === shown) { status = null; drawBar(); } }, Math.max(3000, text.length * 60));
    render();
  };
  const isDirty = () => draft !== null && JSON.stringify(draft) !== saved;
  async function readThemes() {
    own = await api('GET', '/api/themes');
    onThemesChanged(own.themes);
    render();
  }
  async function readSounds() {
    ownSounds = await api('GET', '/api/sounds');
    render();
  }
  async function readFonts() {
    fonts = await api('GET', '/api/fonts');
    render();
  }
  async function installFont(font) {
    installing.add(font.id);
    render();
    try {
      await api('POST', '/api/fonts/install', { id: font.id });
      await readFonts();
      say(`${font.family} is installed. If the terminal does not show it yet, restart the browser.`);
    } catch (err) {
      say(err.message, 'error');
    } finally {
      installing.delete(font.id);
      render();
    }
  }

  function discard() {
    draft = JSON.parse(saved);
    editingAction = null;
    status = null;
    onTheme(draft.theme);
    render();
  }

  const refreshRepos = async () => { repos = await api('GET', '/api/repos'); render(); };

  async function load() {
    const { version: v, problem, ...config } = await api('GET', '/api/config');
    draft = structuredClone(config);
    saved = JSON.stringify(draft);
    savedRoots = [...config.roots];
    version = v;
    status = problem ? { text: problem, kind: 'error' } : null;
    render();
    schedules.refresh().catch((err) => say(err.message, 'error'));
    health.refresh();
    phone.refresh();
    worktrees.refresh();
    refreshRepos().catch((err) => say(err.message, 'error'));
    readThemes().catch((err) => say(err.message, 'error'));
    readSounds().catch((err) => say(err.message, 'error'));
    readFonts().catch((err) => say(err.message, 'error'));
    return config;
  }

  async function save() {
    try {
      const { version: v, ...config } = await api('PUT', '/api/config', { ...draft, version });
      draft = structuredClone(config);
      saved = JSON.stringify(draft);
      savedRoots = [...config.roots];
      version = v;
      say('Saved.');
      onSaved(config);
      health.refresh();
      schedules.refresh().catch((err) => say(err.message, 'error'));
      refreshRepos().catch((err) => say(err.message, 'error'));
    } catch (err) {
      if (err.status === 409) say('Settings changed elsewhere, reload.', 'error', true);
      else say(err.message, 'error');
    }
  }

  const schedules = createSchedulesSection({ say, hasSession, onSession });
  const health = createHealthSection({ onHooks });
  const phone = createPhoneSection();
  const worktrees = createWorktreesSection({ deletesBranches: () => draft?.cleanup?.worktreeBranches === true });

  function addRoot(path) {
    const root = path.trim();
    if (root && !draft.roots.includes(root)) draft.roots.push(root);
    newRoot = '';
    render();
  }

  const repositoriesTab = () => (worktrees.redraw(), el('div', {}, panel('Repositories', 'Folders searched, three levels deep, for git repositories. Foreman finds the local clone of an inbox item there and offers the folders in New session.',
    table(['Folder', 'Clones found', ''], draft.roots.length
      ? draft.roots.map((r, i) => el('tr', {},
        el('td', { class: 'mono' }, r),
        el('td', {}, savedRoots.includes(r) ? String(clonesUnder(r, repos)) : el('span', { class: 'muted' }, 'save to scan')),
        el('td', { class: 'end' }, el('button', { type: 'button', class: 'btn ghost sm', onclick: () => { draft.roots.splice(i, 1); render(); } }, 'Remove'))))
      : [el('tr', {}, el('td', { colSpan: 3, class: 'muted' }, 'No folder yet.'))]),
    el('div', { class: 'row add' },
      el('input', {
        type: 'text', value: newRoot, placeholder: '~/projects', spellcheck: false, autocomplete: 'off', 'aria-label': 'Folder to add',
        oninput: (ev) => { newRoot = ev.target.value; },
        onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addRoot(newRoot); } },
      }),
      el('button', { type: 'button', class: 'btn icon', title: 'Browse folders', 'aria-label': 'Browse folders', onclick: () => openFolderChooser(folderDialog, { start: newRoot, onChoose: addRoot }) }, icon('search')),
      el('button', { type: 'button', class: 'btn', onclick: () => addRoot(newRoot) }, 'Add folder'))), worktrees.node));

  // Closing an editor drops its boxes, so one that still needs something is pointed at first.
  function editAction(ev, i) {
    if (!ev.target.form.reportValidity()) return;
    editingAction = i;
    render();
  }

  function addAction(ev) {
    if (!ev.target.form.reportValidity()) return;
    editingAction = draft.actions.push(newAction()) - 1;
    render();
  }

  // The action being edited can go whatever its boxes still need.
  function deleteAction(ev, i) {
    if (editingAction !== i && !ev.target.form.reportValidity()) return;
    draft.actions.splice(i, 1);
    editingAction = null;
    render();
  }

  const actionEditor = (a) => {
    const skill = el('div', {});
    const drawSkill = () => skill.replaceChildren(...(skillOf(a.prompt) ? [skillLine(skillOf(a.prompt), skillAccount(a), byRepository(a))] : []));
    drawSkill();
    return el('div', { class: 'editor' },
      el('div', { class: 'row' },
        field('Id', text(() => a.id, (v) => { a.id = v; }, { placeholder: 'review' }), 'a-z, 0-9 and "-"'),
        field('Label', text(() => a.label, (v) => { a.label = v; }, { placeholder: 'Review' }))),
      field('Prompt', (() => {
        const box = el('textarea', { class: 'prompt', rows: 3, spellcheck: false, value: a.prompt, oninput: (ev) => { a.prompt = ev.target.value; fitHeight(ev.target); } });
        requestAnimationFrame(() => fitHeight(box));
        return box;
      })(), PLACEHOLDER_HELP),
      skill,
      el('fieldset', {},
        el('legend', {}, 'Applies to'),
        KINDS.map(([kind, label]) => check(label, () => a.appliesTo.includes(kind), (on) => {
          a.appliesTo = on ? [...a.appliesTo, kind] : a.appliesTo.filter((k) => k !== kind);
        }))),
      field('Folder (empty to choose a repository at launch)', text(() => a.cwd, (v) => { a.cwd = v; }, { placeholder: '~/projects/notes' }), 'The action always opens here, also from the inbox and from schedules.'),
      launchOptionFields(a, drawSkill, draft.accounts),
      el('p', { class: 'muted' }, 'Default leaves each to Claude Code. dontAsk denies what is not already allowed instead of asking, which suits schedules and auto-review.'),
      check('Isolated: run in its own git worktree', () => a.isolated, (on) => { a.isolated = on; }),
      el('button', { type: 'button', class: 'btn sm', onclick: (ev) => editAction(ev, null) }, 'Done editing'));
  };

  const openSkill = (name, account) => api('POST', '/api/skill/open', { name, account }).catch((err) => say(err.message, 'error'));

  // The account whose skill an action runs: its own, or that of the folder it always opens in. With neither, the repository
  // of each launch chooses it once an account lists some, and the one shown is that of Default.
  const skillAccount = (a) => a.account || (a.cwd ? accountFor(draft.accounts, a.cwd)?.name : undefined);
  const byRepository = (a) => !a.account && !a.cwd && draft.accounts.some((x) => x.repos?.length);

  // Where the skill an action runs lives, filled in once the server has looked, with a button to edit it.
  function skillLine(name, account, varies) {
    const where = el('span', { class: 'muted' }, `Runs the skill /${name}.`);
    api('GET', `/api/skill?name=${encodeURIComponent(name)}${account ? `&account=${encodeURIComponent(account)}` : ''}`).then(({ file, exists }) => {
      where.textContent = exists ? `Runs the skill /${name}, in ${file}.` : `Runs /${name}, which is not in ${file}: a skill of a plugin or of the repository, or one still to write.`;
      if (varies) where.textContent += ' In a repository of another account it runs the skill of that account.';
      if (exists) where.after(el('button', { type: 'button', class: 'btn sm', onclick: () => openSkill(name, account) }, 'Open skill'));
    }).catch(() => {});
    return el('div', { class: 'row skill-line' }, where);
  }

  function moveAction(ev, i, step) {
    if (!ev.target.form.reportValidity()) return;
    draft.actions.splice(i + step, 0, ...draft.actions.splice(i, 1));
    editingAction = null;
    render();
  }

  const actionsTab = () => panel('Actions', 'Named prompts that start a session: buttons on inbox items, and the choices in New session.',
    table(['Label', 'Id', 'Applies to', 'Worktree', ''], draft.actions.length
      ? draft.actions.flatMap((a, i) => [
        el('tr', {},
          el('td', {}, a.label || el('span', { class: 'muted' }, 'no label')),
          el('td', { class: 'mono' }, a.id),
          el('td', { class: 'muted' }, appliesLabel(a.appliesTo) || 'inbox: none'),
          el('td', { class: 'nowrap' }, a.isolated ? 'own worktree' : 'in the clone'),
          el('td', { class: 'end' },
            el('button', { type: 'button', class: 'btn ghost sm', disabled: i === 0, title: 'Move up', 'aria-label': `Move up: ${a.label}`, onclick: (ev) => moveAction(ev, i, -1) }, '\u2191'),
            el('button', { type: 'button', class: 'btn ghost sm', disabled: i === draft.actions.length - 1, title: 'Move down', 'aria-label': `Move down: ${a.label}`, onclick: (ev) => moveAction(ev, i, 1) }, '\u2193'),
            skillOf(a.prompt) && el('button', { type: 'button', class: 'btn ghost sm', title: `Open the skill /${skillOf(a.prompt)} in your editor`, onclick: () => openSkill(skillOf(a.prompt), skillAccount(a)) }, 'Open skill'),
            el('button', { type: 'button', class: 'btn ghost sm', onclick: (ev) => editAction(ev, editingAction === i ? null : i) }, editingAction === i ? 'Close' : 'Edit'),
            el('button', { type: 'button', class: 'btn ghost sm', onclick: (ev) => deleteAction(ev, i) }, 'Delete'))),
        ...(editingAction === i ? [el('tr', {}, el('td', { colSpan: 5 }, actionEditor(a)))] : []),
      ])
      : [el('tr', {}, el('td', { colSpan: 5, class: 'muted' }, 'No action yet.'))]),
    el('button', { type: 'button', class: 'btn', onclick: addAction }, 'Add action'));

  function appearanceTab() {
    const set = (name) => (v) => { draft.theme[name] = v; onTheme(draft.theme); };
    const choices = (builtIn, scheme) => {
      const all = [...builtIn, ...own.themes.filter((t) => t.scheme === scheme).map((t) => [t.id, `${t.id} (yours)`])];
      const picked = draft.theme[scheme];
      return all.some(([id]) => id === picked) ? all : [...all, [picked, `${picked} (not found: the plain one is used)`]];
    };
    return el('div', {}, panel('Appearance', 'Applies at once; Save keeps it.',
      field('Mode', select([['system', 'Follow the system'], ['light', 'Light'], ['dark', 'Dark']], draft.theme.mode, set('mode'))),
      el('div', { class: 'row' },
        field('Light theme', select(choices(LIGHT, 'light'), draft.theme.light, set('light'))),
        field('Dark theme', select(choices(DARK, 'dark'), draft.theme.dark, set('dark')))),
      el('p', { class: 'muted' }, 'Your own themes go in ', el('code', {}, own.folder), ', one file each. Start from the ',
        el('a', { href: '/theme-template.css', download: 'my-theme.css' }, 'template'), '.'),
      own.themes.filter((t) => t.problem).map((t) => el('p', { class: 'status-error' }, `${t.id}.css is not offered: ${t.problem}.`)),
      el('button', { type: 'button', class: 'btn', onclick: () => readThemes().catch((err) => say(err.message, 'error')) }, 'Look for new themes')),
    panel('Terminal', 'Applies to every session when you save.',
      field('Font', text(() => draft.terminal.fontFamily, (v) => { draft.terminal.fontFamily = v; }, { placeholder: '"JetBrains Mono", monospace' }), 'A font installed on this computer; empty for the default.'),
      el('div', { class: 'row' },
        field('Size (8 to 32)', number(() => draft.terminal.fontSize, (v) => { draft.terminal.fontSize = v; }, { min: 8, max: 32 })),
        field('Line height (1 to 2)', number(() => draft.terminal.lineHeight, (v) => { draft.terminal.lineHeight = v; }, { min: 1, max: 2, step: 0.05 }))),
      el('div', { class: 'row' },
        field('Letter spacing (0 to 4)', number(() => draft.terminal.letterSpacing, (v) => { draft.terminal.letterSpacing = v; }, { min: 0, max: 4 }), 'Pixels between letters.'),
        field('Weight', select([300, 400, 500, 600, 700].map((w) => [String(w), w === 400 ? '400 (regular)' : String(w)]), String(draft.terminal.fontWeight), (v) => { draft.terminal.fontWeight = Number(v); }), 'In fonts that have it; the four below do.')),
      check('Ligatures, such as => and != drawn as one symbol, in fonts that have them', () => draft.terminal.ligatures, (on) => { draft.terminal.ligatures = on; })),
    panel('Fonts for the terminal', 'Free monospaced fonts, installed for your user only, each checked against its SHA-256. Use puts it in the Font box above.',
      el('div', { class: 'fonts' }, fonts.map((f) => el('div', { class: 'font-row' },
        el('span', { class: 'font-name', style: `font-family: "${f.family}", monospace` }, f.family),
        el('span', { class: 'muted' }, f.installed ? 'installed' : 'not installed'),
        !f.installed && el('button', { type: 'button', class: 'btn sm', disabled: installing.has(f.id), onclick: () => installFont(f) }, installing.has(f.id) ? 'Installing\u2026' : 'Install'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => { draft.terminal.fontFamily = `"${f.family}", monospace`; render(); } }, 'Use'))))),
      comfortPanel(draft, render));
  }


  const sessionsTab = () => el('div', {},
    panel('Terminal', null,
      check('Writing and dictation tools of the system in the terminal', () => draft.terminal.writingTools, (on) => { draft.terminal.writingTools = on; }),
      el('p', { class: 'muted' }, 'Off by default, so their button does not sit at the cursor; on, it offers dictation, for saying a prompt to Claude instead of typing it.'),
      check('Screen reader support in the terminal', () => draft.terminal.screenReader, (on) => { draft.terminal.screenReader = on; }),
      el('p', { class: 'muted' }, 'Lets VoiceOver, NVDA or Orca read what the session prints and what you type. It costs some speed, so it is off unless you use one.')),
    panel('Session list', null,
      check('Show sessions started outside foreman', () => draft.showExternalSessions, (on) => { draft.showExternalSessions = on; }),
      field('When a session ends cleanly, with exit or Kill', select(dismissChoices(draft.dismissEnded), draft.dismissEnded === null ? '' : String(draft.dismissEnded), (v) => { draft.dismissEnded = v === '' ? null : Number(v); }),
        'An exit code of 0 or a Kill counts; a session that fails by itself stays, so you can read why.')),
    panel('Timeline', null,
      field('Days kept', select(timelineChoices(draft.timelineDays), draft.timelineDays === null ? '' : String(draft.timelineDays), (v) => { draft.timelineDays = v === '' ? null : Number(v); }),
        'When each session worked, waited, committed and ran tests, never what was said. With fewer days, the older ones are deleted when you save.')),
    isMac() && panel('Keyboard', null,
      check('Shortcuts with Control+Option, so Option types characters', () => draft.shortcuts.controlOption, (on) => { draft.shortcuts.controlOption = on; }),
      el('p', { class: 'muted' }, 'Option+N then n types \u00f1 and Option+1 types \u00a1 in the terminal. foreman\u2019s shortcuts move to Control+Option (\u2303\u2325N, \u2303\u2325J, \u2303\u23251\u20269), and desktops to Control+Option+Shift with their number.')),
    panel('Cleanup', 'What sessions and worktrees leave behind. Each is off until you turn it on.',
      check('Remove Claude\u2019s temp files of a session when it is dismissed', () => draft.cleanup.sessionTemp, (on) => { draft.cleanup.sessionTemp = on; }),
      el('p', { class: 'muted' }, 'Its pasted images and the output of its tasks, in Claude\u2019s temp folder, which Windows never clears. The conversation can still be resumed with claude --resume.'),
      check('Delete a worktree\u2019s branch when you remove the worktree', () => draft.cleanup.worktreeBranches, (on) => { draft.cleanup.worktreeBranches = on; }),
      el('p', { class: 'muted' }, 'Settings, Repositories removes a worktree only when its commits are on another branch or a remote, so the branch holds nothing else. The default branch, main and master are never deleted.'),
      check('Keep the server\u2019s logs under 5 MB', () => draft.cleanup.serverLogs, (on) => { draft.cleanup.serverLogs = on; }),
      el('p', { class: 'muted' }, 'server.out.log and server.err.log, checked when foreman starts and every hour; the part before is kept as .1.')),
    panel('Desktops', null,
      field('Sessions on one desktop (1 to 16)', number(() => draft.desktopSessions, (v) => { draft.desktopSessions = v; }, { min: 1, max: 16 }),
        'Each one is a live terminal, so more than 4 can slow the page down, and the tiles get small on a laptop screen. A desktop that already holds more keeps them.')),
    panel('Quit foreman', 'Closing this window leaves foreman running: your sessions go on, and so do their notifications. To stop it from here:',
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn', onclick: () => onQuit(false) }, 'Quit foreman'),
        el('button', { type: 'button', class: 'btn danger', onclick: () => onQuit(true) }, 'Quit and end every session')),
      el('p', { class: 'muted' }, 'The first keeps your sessions running for when foreman starts again; the second ends them, and asks first.')));

  // The built-in sounds, then those of your own that can be played, and the chosen one if it is gone.
  const soundChoices = (name) => {
    const all = [...SOUND_OPTIONS, ...ownSounds.sounds.filter((s) => !s.problem).map((s) => [s.id, `${s.name} (yours)`])];
    const picked = draft.notifications[name];
    const fallback = SOUND_OPTIONS.find(([id]) => id === DEFAULT_SOUNDS[name])[1];
    return all.some(([id]) => id === picked) ? all : [...all, [picked, `${picked.slice(OWN_PREFIX.length)} (not found: ${fallback} plays)`]];
  };
  const soundField = (label, name) => el('div', { class: 'row add' },
    field(label, select(soundChoices(name), draft.notifications[name], (v) => { draft.notifications[name] = v; playSound(v, DEFAULT_SOUNDS[name]); })),
    el('button', { type: 'button', class: 'btn', 'aria-label': `Play: ${label}`, onclick: () => playSound(draft.notifications[name], DEFAULT_SOUNDS[name]) }, 'Play'));

  // The page shows them while a window is open, if allowed; the same permission lets the app icon count.
  function notificationPermission() {
    const state = 'Notification' in window ? Notification.permission : 'unsupported';
    const ask = () => Notification.requestPermission().then(() => { onPermission(); render(); });
    return el('p', { class: 'muted' }, 'With a foreman window open, that window tells you, as foreman, and a click opens the session; with none open, the system does. ',
      'The window needs your permission, which also lets the app icon count the sessions waiting: ',
      { granted: 'allowed.', denied: 'blocked, so the system tells you instead; allow notifications for this site in the browser to change it.', unsupported: 'this browser cannot show them, so the system does.' }[state]
        ?? el('button', { type: 'button', class: 'btn sm', onclick: ask }, 'Allow'));
  }

  const notificationsTab = () => el('div', {}, panel('Notifications', null,
    check('System notification when a session waits for you, even with no page open', () => draft.notifications.system, (on) => { draft.notifications.system = on; }),
    notificationPermission(),
    check('Tell me when one of my own pull requests needs me: its CI failed, changes were requested, it has conflicts or it is ready to merge', () => draft.notifications.ownPrs, (on) => { draft.notifications.ownPrs = on; }),
    field('Tell me when little Claude usage is left', select(lowUsageChoices(draft.notifications.lowUsage), String(draft.notifications.lowUsage ?? ''), (v) => { draft.notifications.lowUsage = v === '' ? null : Number(v); }),
      'Told once for the 5-hour window and once for the week, until each starts over. It uses what the header reads, so it needs a foreman window open and covers the account shown there, and the one auto-review uses when it has a usage limit.')),
    panel('Sounds', null,
      check('Sound in this page when a session waits for you or finishes a turn', () => draft.notifications.sound, (on) => { draft.notifications.sound = on; }),
      soundField('When a session waits for you', 'waitingSound'),
      soundField('When a session finishes a turn', 'doneSound'),
      el('p', { class: 'muted' }, 'Your own sounds go in ', el('code', {}, ownSounds.folder), ', one file each, named with lowercase letters, digits and dashes. ',
        'Short ones work best: 0.3 to 1.5 seconds and under 1 MB. MP3 or WAV play in every browser; OGG and M4A in most. They play a little below full volume, ',
        'so trim any silence at the start and keep them about as loud as the built-in ones.'),
      ownSounds.sounds.filter((s) => s.problem).map((s) => el('p', { class: 'status-error' }, `${s.file} is not offered: ${s.problem}.`)),
      el('button', { type: 'button', class: 'btn', onclick: () => readSounds().catch((err) => say(err.message, 'error')) }, 'Look for new sounds')));

  const integrationsTab = () => el('div', {},
    panel('Inbox sources', 'Items with a local clone get the action buttons.',
      check('GitHub (needs gh, signed in)', () => draft.inbox.github.enabled, (on) => { draft.inbox.github.enabled = on; }),
      check('GitLab (needs glab, signed in)', () => draft.inbox.gitlab.enabled, (on) => { draft.inbox.gitlab.enabled = on; }),
      field('GitLab host (empty for gitlab.com)', text(() => draft.inbox.gitlab.host, (v) => { draft.inbox.gitlab.host = v; }, { placeholder: 'git.example.org' })),
      field('Poll every (minutes)', el('input', {
        type: 'number', min: 1, max: 1440, value: draft.inbox.pollMinutes, oninput: (ev) => { draft.inbox.pollMinutes = Number(ev.target.value); },
      })),
      activeHours({
        title: 'Refresh the Inbox by itself', always: 'Always', during: 'Only during these hours, and not while the screen is locked',
        hint: 'Auto-review has its own hours: while it is on, the Inbox also refreshes during them.',
      }, draft.inbox, render)),
    accountsPanel(draft, render),
    health.node,
    panel('Updates', null,
      check('Check for new releases of foreman, a minute after it starts and every 12 hours', () => draft.updates.check, (on) => { draft.updates.check = on; }),
      el('p', { class: 'muted' }, 'It reads the latest release from GitHub, with nothing about you or this computer. Updating is always your choice.'),
      el('div', { class: 'row' },
        el('span', {}, !update ? '' : update.problem ? update.problem
          : update.available ? `foreman ${update.latest} is out; this is ${update.current}.`
            : update.checkedAt ? `foreman ${update.current} is the latest version.` : `This is foreman ${update.current}.`),
        el('button', { type: 'button', class: 'btn sm', disabled: checking, onclick: checkNow }, checking ? 'Checking\u2026' : 'Check now'),
        update?.available && el('button', { type: 'button', class: 'btn sm primary', disabled: update.installing, onclick: () => onUpdate(update) }, update.installing ? 'Updating\u2026' : `Update to ${update.latest}`))),
    panel('Port', null,
      field('Server port (empty for 7430)', el('input', {
        type: 'number', min: 1024, max: 65535, value: draft.port ?? '', oninput: (ev) => { draft.port = ev.target.value === '' ? undefined : Number(ev.target.value); },
      }), 'Takes effect after a restart.')));

  async function checkNow() {
    checking = true;
    render();
    try {
      update = await api('POST', '/api/update/check');
    } catch (err) {
      say(err.message, 'error');
    } finally {
      checking = false;
      render();
    }
  }

  const body = {
    repositories: repositoriesTab, actions: actionsTab, schedules: () => schedules.render(draft, render),
    'auto-review': () => autoReviewSection(draft, render), sessions: sessionsTab, appearance: appearanceTab, notifications: notificationsTab, integrations: integrationsTab,
    phone: () => phone.node,
  };

  function render() {
    if (!draft) return;
    const top = root.scrollTop;
    root.replaceChildren(
      el('nav', { class: 'subtabs', role: 'tablist', 'aria-label': 'Settings' }, TABS.map(([id, label]) => el('button', {
        type: 'button', role: 'tab', 'aria-selected': String(id === tab), onclick: () => { tab = id; render(); },
      }, label))),
      el('form', { class: 'page', onsubmit: (ev) => { ev.preventDefault(); save(); } },
        body[tab](),
        bar));
    root.scrollTop = top;
    drawBar();
  }

  // The buttons stay the same nodes: a click on Save also commits the text box being left, and replacing the button then
  // would lose the click.
  function drawBar() {
    const dirty = isDirty();
    saveButton.disabled = !dirty;
    discardButton.disabled = !dirty;
    barStatus.replaceChildren(...[
      dirty && status?.kind !== 'error' ? el('span', { class: 'muted', role: 'status' }, 'Unsaved changes') : status && el('span', { class: status.kind === 'error' ? 'status-error' : 'muted', role: status.kind === 'error' ? 'alert' : 'status' }, status.text),
      status?.reload && el('button', { type: 'button', class: 'btn', onclick: () => load().then(onSaved).catch((err) => say(err.message, 'error')) }, 'Reload'),
    ].filter(Boolean));
  }

  for (const event of ['input', 'change', 'click']) root.addEventListener(event, () => { if (draft) drawBar(); });

  // The page reads what the server found about updates, and passes it on.
  const setUpdate = (next) => { update = next; if (tab === 'integrations') render(); };

  return { load, isDirty, discard, showTab(id) { tab = id; render(); }, refreshSchedules: schedules.refresh, refreshPhone: phone.refresh, setUpdate };
}
