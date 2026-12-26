import { api } from './api.js';
import { el } from './dom.js';
import { panel } from './form.js';

// The executable of a release runs its own commands; a checkout runs them as npm scripts in its folder.
const autostartCommand = (installed, binary) => `${binary ? 'foreman' : 'npm run'} ${installed ? 'uninstall' : 'install'}-autostart`;

const mark = (c) => el('span', { class: c.ok ? 'check-ok' : c.required ? 'check-fail' : 'check-warn', 'aria-hidden': 'true' }, c.ok ? '\u2713' : '\u2717');

function autostartLine({ supported, installed }, binary) {
  if (!supported) return el('p', { class: 'muted' }, 'Autostart at logon is not available on this system.');
  return el('p', { class: 'muted' },
    `Autostart at logon: ${installed ? 'installed' : 'not installed'}. ${installed ? 'Remove' : 'Install'} it with `,
    el('code', {}, autostartCommand(installed, binary)), binary ? '.' : ' in the foreman folder.');
}

// Drawn in place and kept across redraws of the form, so a slow check never loses the page's edits.
export function createHealthSection({ onHooks = () => {} } = {}) {
  const body = el('div', {}, el('p', { class: 'muted' }, 'Checking\u2026'));
  const node = panel('Health', null, body);

  // The same as foreman install-hooks: foreman's own entries only, every other hook kept, and a .bak copy.
  async function installHooks(button) {
    button.disabled = true;
    button.textContent = 'Installing\u2026';
    try {
      await api('POST', '/api/hooks/install');
      onHooks();
      await refresh();
    } catch (err) {
      // Those of the other accounts may be in by now.
      onHooks();
      body.replaceChildren(el('p', { class: 'status-error', role: 'alert' }, `Installing the hooks failed: ${err.message}`));
    }
  }

  // The last answer stays while the next one comes: an emptied panel would shorten the page and move it under the reader.
  function checkAgain(ev) {
    ev.currentTarget.disabled = true;
    ev.currentTarget.textContent = 'Checking\u2026';
    refresh();
  }

  async function refresh() {
    try {
      const { checks, autostart, binary } = await api('GET', '/api/doctor');
      // One press installs those of every account, so one button is enough.
      const broken = checks.find((c) => c.id.startsWith('hooks') && !c.ok);
      body.replaceChildren(
        el('ul', { class: 'checks' }, checks.map((c) => el('li', {},
          mark(c), ' ', c.label, c.detail && el('span', { class: 'muted' }, ` \u2013 ${c.detail}`), !c.ok && !c.required && el('span', { class: 'muted' }, ' (optional)'),
          c.hint && el('div', { class: 'muted check-hint' }, `Fix: ${c.hint}`),
          c === broken && el('button', { type: 'button', class: 'btn sm primary', onclick: (ev) => installHooks(ev.currentTarget) }, 'Install hooks')))),
        autostartLine(autostart, binary),
        el('button', { type: 'button', onclick: checkAgain }, 'Check again'));
    } catch (err) {
      body.replaceChildren(el('p', { class: 'status-error', role: 'alert' }, `Health check failed: ${err.message}`));
    }
  }

  return { node, refresh };
}
