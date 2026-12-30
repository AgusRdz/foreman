import { el } from './dom.js';

const MAX_VISIBLE = 3;
const SHOW_MS = 8000;

export function createToaster(root) {
  return {
    show({ title, body, url }) {
      const node = el('div', { class: 'toast', role: 'status' },
        el('strong', {}, title),
        body && el('div', {}, body),
        url?.startsWith('https://') && el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open'));
      root.append(node);
      const shown = root.querySelectorAll(':scope > .toast');
      if (shown.length > MAX_VISIBLE) shown[0].remove();
      setTimeout(() => node.remove(), SHOW_MS);
    },
  };
}
