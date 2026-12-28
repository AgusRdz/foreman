import { request } from './api.js';
import { el } from './dom.js';
import { imageFacts, imagePreview } from './image-preview.js';

const TERMINAL = { id: 'terminal', label: 'Terminal' };
const CHANGES = { id: 'changes', label: 'Changes' };

// The tabs of a session: Images only while its conversation has some, and nothing else for one started outside foreman,
// whose terminal and checkout are not here.
export const paneTabsOf = ({ outside, images }) => [
  ...(outside ? [] : [TERMINAL, CHANGES]),
  ...(images > 0 ? [{ id: 'images', label: `Images (${images})` }] : []),
];

export const newestFirst = (list) => [...list].sort((a, b) => b.number - a.number);

// The images of a session's conversation, as a grid beside its terminal. The list is read again when another session is
// shown, when a prompt is sent, which is when a pasted image is kept, when the turn changes state, and after a /clear, which
// starts another conversation and its numbering. The pictures are only asked for once the grid is drawn.
export function createImagesView(root, { onList, onClose }) {
  const lists = new Map();
  let mark = null;
  let asking = 0;
  let drawn = null;

  const listOf = (id) => lists.get(id)?.images ?? [];

  async function read({ id, conversation }) {
    const ask = ++asking;
    let images = [];
    try {
      const res = await request(`/api/claude-images?session=${encodeURIComponent(id)}`);
      if (res.ok) images = newestFirst(await res.json());
    } catch {
      // no server: the page already says so
    }
    if (ask !== asking) return;
    lists.set(id, { conversation, images });
    onList();
  }

  function tile({ number, url }) {
    const picture = el('span', { class: 'picture' });
    const facts = el('small', { class: 'muted' }, '\u2026');
    imagePreview().load(url).then((image) => {
      picture.replaceChildren(el('img', { src: image.src, alt: '' }));
      facts.textContent = imageFacts(image);
    }, (err) => { facts.textContent = err.message; });
    return el('button', { type: 'button', class: 'image-tile', 'aria-label': `Open image #${number}`, onclick: () => imagePreview().open(url) },
      picture, el('span', {}, `Image #${number}`), facts);
  }

  return {
    count: (id) => listOf(id).length,

    update(session) {
      const next = session ? JSON.stringify([session.id, session.conversation, session.lastPrompt, session.activity?.prompts, session.state]) : null;
      if (next === mark) return;
      mark = next;
      if (!session) return;
      if (lists.has(session.id) && lists.get(session.id).conversation !== session.conversation) {
        lists.delete(session.id);
        onList();
      }
      read(session);
    },

    // Drawn only when it would look different, so a list read again keeps the scroll and the focus.
    draw(id) {
      const images = listOf(id);
      const key = JSON.stringify([id, images.map((image) => image.url)]);
      if (key === drawn) return;
      drawn = key;
      root.replaceChildren(...images.map(tile));
    },

    key(ev) {
      if (ev.key !== 'Escape' || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return false;
      onClose();
      return true;
    },
  };
}
