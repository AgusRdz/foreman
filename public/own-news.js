import { el } from './dom.js';

// My own pull requests that need me: one list in the corner of the page, which stays until each is opened or dismissed.
export function createOwnNews(root) {
  const rows = new Map();
  const heading = el('strong', {});
  const list = el('ul', {});
  const card = el('section', { class: 'own-news', role: 'status' },
    el('div', { class: 'own-news-top' }, heading, el('button', { type: 'button', class: 'btn sm ghost', onclick: () => remove([...rows.keys()]) }, 'Dismiss all')),
    list);

  function remove(urls) {
    for (const url of urls) {
      rows.get(url)?.remove();
      rows.delete(url);
    }
    count();
    if (!rows.size) card.remove();
  }

  function count() {
    heading.textContent = rows.size === 1 ? 'One of your pull requests needs you' : `${rows.size} of your pull requests need you`;
  }

  const row = ({ url, label, title, repo, says, tone }) => el('li', { class: tone },
    // The row goes once the link has opened.
    el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', onclick: () => setTimeout(() => remove([url])) },
      el('strong', {}, `${label} ${says}`), el('span', { class: 'title' }, title), el('span', { class: 'muted' }, repo)),
    el('button', { type: 'button', class: 'btn sm ghost', title: 'Dismiss', 'aria-label': `Dismiss ${label}`, onclick: () => remove([url]) }, '\u00d7'));

  return {
    remove,
    add(prs) {
      if (!rows.size) root.append(card);
      for (const pr of prs) {
        rows.get(pr.url)?.remove();
        const node = row(pr);
        rows.set(pr.url, node);
        list.prepend(node);
      }
      count();
    },
  };
}
