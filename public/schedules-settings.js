import { api } from './api.js';
import { el } from './dom.js';
import { check, field, number, panel, select, text } from './form.js';
import { ageLabel } from './keys.js';
import { cronWords, plainActions } from './model.js';

const PREVIEW_DELAY_MS = 300;

const newSchedule = () => ({ id: '', label: '', cron: '0 9 * * 1-5', enabled: true, catchUp: false, run: { type: 'action', action: '', repo: '' } });
const when = (iso) => new Date(iso).toLocaleString();

// What the server knows about saved schedules (next run, last result, running) is drawn in place, so a run finishing
// while you type does not redraw the form.
export function createSchedulesSection({ say, hasSession, onSession }) {
  let info = {};
  let footers = [];

  function drawFooter(s, node) {
    const saved = info[s.id];
    if (!saved) return node.replaceChildren(el('span', { class: 'muted' }, 'Save to run it now or see its history.'));
    const last = saved.last ? `Last run ${ageLabel(saved.last.at)} ago: ${saved.last.result}` : 'Never run';
    const next = saved.nextRun ? ` \u00b7 next ${when(saved.nextRun)}` : '';
    return node.replaceChildren(
      el('span', { class: 'muted', title: saved.last ? when(saved.last.at) : '' }, `${last}${next}`),
      el('button', {
        type: 'button', disabled: saved.running, onclick: () => api('POST', `/api/schedules/${s.id}/run`).catch((err) => say(err.message, 'error')),
      }, saved.running ? 'Running\u2026' : 'Run now'),
      ...(hasSession(saved.last?.session) ? [el('button', { type: 'button', onclick: () => onSession(saved.last.session) }, 'Open session')] : []));
  }

  async function refresh() {
    info = Object.fromEntries((await api('GET', '/api/schedules')).map((s) => [s.id, s]));
    for (const [s, node] of footers) drawFooter(s, node);
  }

  async function showLogs(s, node) {
    if (node.children.length) return node.replaceChildren();
    const logs = await api('GET', `/api/schedules/${s.id}/runs`);
    return node.replaceChildren(logs.length
      ? el('ul', { class: 'logs' }, logs.map(({ file, size }) => el('li', {}, el('a', { href: `/api/schedules/${s.id}/runs/${file}`, target: '_blank', rel: 'noopener noreferrer' }, file), ` ${size} bytes`)))
      : el('span', { class: 'muted' }, 'No logs yet.'));
  }

  function card(s, i, draft, render) {
    const preview = el('small', { class: 'muted' });
    const footer = el('div', { class: 'row' });
    const logs = el('div', {});
    let timer = null;
    const words = el('small', {});
    const showPreview = () => {
      words.textContent = cronWords(s.cron) ?? '';
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const { runs } = await api('POST', '/api/schedules/preview', { cron: s.cron, timezone: s.timezone });
          preview.className = 'muted';
          preview.textContent = `Next: ${runs.map(when).join(' \u00b7 ')}`;
        } catch (err) {
          preview.className = 'status-error';
          preview.textContent = err.message;
        }
      }, PREVIEW_DELAY_MS);
    };
    showPreview();
    footers.push([s, footer]);
    drawFooter(s, footer);

    const runFields = s.run.type === 'action'
      ? el('div', { class: 'row' },
        field('Action', select([['', 'Choose an action'], ...plainActions(draft.actions).map((a) => [a.id, a.label || a.id])], s.run.action, (v) => { s.run.action = v; render(); }), 'Only prompts without {key}, {url}, {repo} or {title}.'),
        !draft.actions.find((a) => a.id === s.run.action)?.cwd && field('Repository folder', text(() => s.run.repo, (v) => { s.run.repo = v; }, { placeholder: '~/projects/app' })))
      : el('div', { class: 'row' },
        field('Command (runs in your shell)', text(() => s.run.command, (v) => { s.run.command = v; }, { placeholder: 'npm run report' })),
        field('Working folder', text(() => s.run.cwd, (v) => { s.run.cwd = v; }, { placeholder: '~/projects/notes' })),
        field('Stop after (minutes)', number(() => s.run.timeoutMinutes, (v) => { s.run.timeoutMinutes = v ?? undefined; }, { min: 1, max: 1440, placeholder: '30' })));

    return el('div', { class: 'card' },
      el('div', { class: 'row' },
        field('Id', text(() => s.id, (v) => { s.id = v; }, { placeholder: 'morning-digest' }), 'a-z, 0-9 and "-"'),
        field('Label', text(() => s.label, (v) => { s.label = v; }, { placeholder: 'Morning digest' })),
        el('button', { type: 'button', onclick: () => { draft.schedules.splice(i, 1); render(); } }, 'Delete')),
      el('div', { class: 'row' },
        field('Cron: minute hour day month weekday', text(() => s.cron, (v) => { s.cron = v; showPreview(); }, { placeholder: '0 9 * * 1-5' }), [words, preview]),
        field('Time zone (empty for this computer)', text(() => s.timezone, (v) => { s.timezone = v; showPreview(); }, { placeholder: 'Europe/Madrid' }))),
      field('Runs', select([['action', 'An action'], ['command', 'A command']], s.run.type, (v) => {
        s.run = v === 'action' ? { type: 'action', action: '', repo: '' } : { type: 'command', command: '', cwd: '' };
        render();
      })),
      runFields,
      check('Enabled', () => s.enabled, (on) => { s.enabled = on; }),
      check('Catch up one missed run (from the last 12 hours) when foreman starts', () => s.catchUp, (on) => { s.catchUp = on; }),
      footer,
      s.run.type === 'command' && el('div', {},
        el('button', { type: 'button', disabled: !info[s.id], onclick: () => showLogs(s, logs).catch((err) => say(err.message, 'error')) }, 'Logs'),
        logs));
  }

  return {
    refresh,
    render(draft, render) {
      footers = [];
      return panel('Schedules', 'Start an action, or run a command, on a cron schedule while foreman is running.',
        draft.schedules.map((s, i) => card(s, i, draft, render)),
        el('button', { type: 'button', onclick: () => { draft.schedules.push(newSchedule()); render(); } }, 'Add schedule'));
    },
  };
}
