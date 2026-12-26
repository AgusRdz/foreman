import { request } from './api.js';
import { el } from './dom.js';

// The images pasted into a session: Claude prints each [Image #N] as a link to the file it kept. Pointing at one shows the
// picture in a card beside it, and clicking opens it large. The server hands over only the images of foreman's sessions.
const IMAGE_LINK = /^file:\/\/.*[\\/]images[\\/](\d+)\.(png|jpe?g|gif|webp)$/i;
const SHOW_AFTER_MS = 120;
const KEPT = 24;
const CARD_GAP = 14;

export const imageNumber = (uri) => IMAGE_LINK.exec(uri)?.[1] ?? null;
export const isClaudeImage = (uri) => imageNumber(uri) !== null;
export const imageUrl = (uri) => `/api/claude-image?url=${encodeURIComponent(uri)}`;

const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const FORMATS = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/webp': 'WebP' };

// "1280×720, PNG, 151 KB".
export const imageFacts = ({ width, height, type, bytes }) => [width && height && `${width}×${height}`, FORMATS[type] ?? type, bytes && size(bytes)].filter(Boolean).join(', ');

// Where the card goes: beside the pointer, below and right of it when it fits, and never off the window.
export function cardPlace(pointer, card, view) {
  const right = pointer.x + CARD_GAP + card.width <= view.width;
  const below = pointer.y + CARD_GAP + card.height <= view.height;
  const x = right ? pointer.x + CARD_GAP : pointer.x - CARD_GAP - card.width;
  const y = below ? pointer.y + CARD_GAP : pointer.y - CARD_GAP - card.height;
  return { x: Math.max(8, Math.min(x, view.width - card.width - 8)), y: Math.max(8, Math.min(y, view.height - card.height - 8)) };
}

export function createImagePreview() {
  const loaded = new Map();
  let card = null;
  let timer = 0;
  let pointer = { x: 0, y: 0 };
  let showing = null;

  // Each image once: its object URL and facts, the oldest let go past the limit.
  function load(uri) {
    if (!loaded.has(uri)) {
      loaded.set(uri, request(imageUrl(uri)).then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'the image is no longer there');
        const blob = await res.blob();
        const src = URL.createObjectURL(blob);
        const bitmap = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
          img.onerror = () => resolve({});
          img.src = src;
        });
        return { src, ...bitmap, type: blob.type, bytes: blob.size };
      }));
      while (loaded.size > KEPT) {
        const [oldest, kept] = loaded.entries().next().value;
        loaded.delete(oldest);
        kept.then((image) => URL.revokeObjectURL(image.src), () => {});
      }
      loaded.get(uri).catch(() => loaded.delete(uri));
    }
    return loaded.get(uri);
  }

  function place() {
    if (!card) return;
    const box = card.getBoundingClientRect();
    const { x, y } = cardPlace(pointer, box, { width: innerWidth, height: innerHeight });
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
  }

  function draw(uri, image, problem) {
    const label = `Image #${imageNumber(uri)}`;
    card?.remove();
    card = el('div', { class: 'image-peek', role: 'tooltip' },
      problem ? el('p', { class: 'muted' }, `${label}: ${problem}`)
        : image ? [el('img', { src: image.src, alt: label }), el('p', { class: 'muted' }, `${label}, ${imageFacts(image)}`)]
          : el('p', { class: 'muted' }, `${label}…`));
    document.body.append(card);
    place();
    if (image) card.querySelector('img').addEventListener('load', place, { once: true });
  }

  function hide() {
    clearTimeout(timer);
    showing = null;
    card?.remove();
    card = null;
  }

  function show(uri, event) {
    pointer = { x: event.clientX, y: event.clientY };
    if (showing === uri) return place();
    clearTimeout(timer);
    showing = uri;
    timer = setTimeout(() => {
      draw(uri, null);
      load(uri).then((image) => showing === uri && draw(uri, image), (err) => showing === uri && draw(uri, null, err.message));
    }, SHOW_AFTER_MS);
  }

  // The image as large as the window allows, in a dialog Escape closes.
  async function open(uri) {
    hide();
    const label = `Image #${imageNumber(uri)}`;
    const dialog = el('dialog', { class: 'image-view', 'aria-label': label });
    const close = () => dialog.close();
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('click', (ev) => { if (ev.target === dialog) close(); });
    dialog.append(el('p', { class: 'muted' }, `${label}…`));
    document.body.append(dialog);
    dialog.showModal();
    try {
      const image = await load(uri);
      dialog.replaceChildren(
        el('img', { src: image.src, alt: label }),
        el('footer', {},
          el('span', { class: 'muted' }, `${label}, ${imageFacts(image)}`),
          el('a', { class: 'btn', href: image.src, target: '_blank', rel: 'noopener' }, 'Open in a new tab'),
          el('button', { type: 'button', class: 'btn', autofocus: true, onclick: close }, 'Close')));
      dialog.querySelector('button').focus();
    } catch (err) {
      dialog.replaceChildren(el('p', { class: 'status-error' }, `${label}: ${err.message}`),
        el('footer', {}, el('button', { type: 'button', class: 'btn', onclick: close }, 'Close')));
    }
  }

  addEventListener('keydown', hide, true);
  addEventListener('wheel', hide, { passive: true, capture: true });
  return { show, hide, open };
}

// One card for the whole page: the pointer is over one image at a time, in a terminal or in a strip.
let shared = null;
export const imagePreview = () => (shared ??= createImagePreview());

// The images of the session on screen, as a row of thumbnails beside its tabs: pointing at one shows it larger, a click
// opens it. Read again when another session is shown, when it moves to another conversation, or when a
// prompt is sent, which is when a pasted image is kept.
export function createImageStrip(host) {
  let shownId = null;
  let mark = null;
  let asking = 0;

  async function read(id) {
    const ask = ++asking;
    let list = [];
    try {
      const res = await request(`/api/claude-images?session=${encodeURIComponent(id)}`);
      if (res.ok) list = await res.json();
    } catch {
      list = [];
    }
    if (ask !== asking || id !== shownId) return;
    host.hidden = list.length === 0;
    host.replaceChildren(...(list.length ? [
      el('span', { class: 'muted' }, `Images (${list.length})`),
      el('div', { class: 'thumbs' }, list.map(({ number, url, src }) => el('button', {
        type: 'button', class: 'thumb', title: `Image #${number}`, 'aria-label': `Open image #${number}`,
        onclick: () => imagePreview().open(url),
        onmousemove: (ev) => imagePreview().show(url, ev),
        onmouseleave: () => imagePreview().hide(),
      }, el('img', { src, alt: '', loading: 'lazy' })))),
    ] : []));
  }

  return {
    // The session shown, or null; its images are asked for again when what marks a new prompt or conversation changes.
    update(session) {
      const next = session ? `${session.id}|${session.conversation ?? ''}|${session.lastPrompt ?? ''}|${session.activity?.prompts ?? 0}` : null;
      if (next === mark) return;
      mark = next;
      if (!session) {
        shownId = null;
        host.hidden = true;
        host.replaceChildren();
        return;
      }
      if (session.id !== shownId) {
        shownId = session.id;
        host.hidden = true;
        host.replaceChildren();
      }
      read(session.id);
    },
  };
}
