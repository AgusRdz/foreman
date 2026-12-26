import { el } from './dom.js';
import { panel, text } from './form.js';

// A renamed account is followed by the actions that use it, unless the new name is already another one's. One left empty
// on the way to the next is not a name yet, so from stays the last real one.
export function renameAccount(draft, account, from) {
  const to = account.name.trim();
  if (!from || !to || to === from || draft.accounts.some((a) => a !== account && a.name.trim() === to)) return false;
  for (const action of draft.actions) if (action.account === from) action.account = to;
  return true;
}

export function accountsPanel(draft, render) {
  const row = (account, i) => {
    let from = account.name.trim();
    return el('div', { class: 'row account' },
      text(() => account.name, (v) => { account.name = v; }, {
        placeholder: 'Work', maxLength: 40, required: true, 'aria-label': 'Account name', onchange: () => { if (renameAccount(draft, account, from)) from = account.name.trim(); },
      }),
      text(() => account.folder, (v) => { account.folder = v; }, { class: 'mono', placeholder: '~/.claude-work', required: true, 'aria-label': 'Account folder' }),
      el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': `Remove: ${account.name}`, onclick: () => { draft.accounts.splice(i, 1); render(); } }, 'Remove'));
  };
  const add = () => { draft.accounts.push({ name: '', folder: '' }); render(); };
  return panel('Claude accounts', 'To keep work and personal apart: each account has a folder of its own, which Claude Code makes the first time. The one in ~/.claude is always there, as Default.',
    draft.accounts.map(row),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', onclick: add }, 'Add account')),
    draft.accounts.length > 0 && el('p', { class: 'muted' }, 'After you save, press Install hooks under Health. Then choose the account in New session, under Options, or in an action; its first session asks you to log in. foreman passes only the folder and never reads the login. The usage in the header is that of Default.'));
}
