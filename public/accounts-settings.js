import { el } from './dom.js';
import { field, panel, text } from './form.js';

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
export const nameTaken = (draft, account, name) => sameName(name, 'Default') || draft.accounts.some((a) => a !== account && sameName(a.name.trim(), name));

// The actions follow the new name of an account; from is its last one. A name left empty, or that is another account's,
// goes back to from: once two accounts share a name, nothing says which of them an action meant. Returns the name it has now.
export function renameAccount(draft, account, from) {
  const to = account.name.trim();
  if (!to || nameTaken(draft, account, to)) {
    account.name = from;
    return from;
  }
  if (from) for (const action of draft.actions) if (action.account === from) action.account = to;
  return to;
}

// The last name each account had. Kept out of the row, since the panel can be drawn again with a name half typed.
const lastNames = new WeakMap();

export function accountsPanel(draft, render) {
  const row = (account, i) => {
    if (!lastNames.has(account)) lastNames.set(account, account.name.trim());
    const problem = el('small', { class: 'status-error', role: 'alert' });
    const rename = (ev) => {
      const typed = account.name.trim();
      problem.textContent = nameTaken(draft, account, typed) ? `${typed} is the name of another account` : '';
      lastNames.set(account, renameAccount(draft, account, lastNames.get(account)));
      ev.target.value = account.name;
    };
    const repos = el('textarea', {
      class: 'mono', rows: Math.max(2, account.repos?.length ?? 0), spellcheck: false, placeholder: '~/work', value: (account.repos ?? []).join('\n'),
      oninput: (ev) => {
        const dirs = ev.target.value.split('\n').map((dir) => dir.trim()).filter(Boolean);
        if (dirs.length) account.repos = dirs;
        else delete account.repos;
      },
    });
    return el('div', {}, el('div', { class: 'row account' },
      text(() => account.name, (v) => { account.name = v; }, { placeholder: 'Work', maxLength: 40, required: true, 'aria-label': 'Account name', onchange: rename }),
      text(() => account.folder, (v) => { account.folder = v; }, { class: 'mono', placeholder: '~/.claude-work', required: true, 'aria-label': 'Account folder' }),
      el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': `Remove: ${account.name}`, onclick: () => { draft.accounts.splice(i, 1); render(); } }, 'Remove'),
      problem),
    field('Repositories that use it (optional)', repos, 'Folders, one per line. A session started in one of them, or in a repository inside it, uses this account unless you choose another; the closest folder counts.'));
  };
  const add = () => { draft.accounts.push({ name: '', folder: '' }); render(); };
  return panel('Claude accounts', 'To keep work and personal apart: each account has a folder of its own, which Claude Code makes the first time. The one in ~/.claude is always there, as Default.',
    draft.accounts.map(row),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', onclick: add }, 'Add account')),
    draft.accounts.length > 0 && el('p', { class: 'muted' }, 'After you save, press Install hooks under Health. Then choose the account in New session, under Options, or in an action, or let the repository choose it; its first session asks you to log in. foreman passes only the folder and never reads the login.'));
}
