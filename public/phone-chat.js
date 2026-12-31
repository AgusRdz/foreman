import { api } from './api.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { stateLabel } from './model.js';
import { blocksOf, boxClosed, inlineParts, timeOf } from './phone-model.js';

const REFRESH_MS = 3000;
const NEAR_END = 80;

const inline = (text) => inlineParts(text).map((p) => (p.kind === 'code' ? el('code', {}, p.text)
  : p.kind === 'strong' ? el('strong', {}, p.text)
    : p.kind === 'link' ? el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, p.text) : p.text));

export const markdown = (text) => blocksOf(text).map((b) => (b.kind === 'code' || b.kind === 'table' ? el('pre', {}, b.text)
  : el('div', { class: b.kind === 'heading' ? 'ph-heading' : 'ph-text' }, inline(b.text))));

const bubble = (m) => el('article', { class: `ph-bubble ${m.mine ? 'mine' : ''}` },
  el('span', { class: 'sr-only' }, m.mine ? 'You: ' : 'Claude: '),
  m.mine ? el('div', { class: 'ph-text' }, m.text) : markdown(m.text),
  m.cut && el('p', { class: 'muted' }, 'Cut here; the rest is in the terminal.'),
  el('time', {}, m.at ? timeOf(m.at) : 'Sent'));

// One session as a chat. asks draws what it waits for, when foreman can answer it from here.
export function createChat({ id, onBack, onTerminal, onProblem, asks = () => null, draft = '', onDraft }) {
  let page = null;
  let messages = [];
  let sent = [];
  let session = null;
  let ask = null;
  let reading = false;
  let again = false;
  let gone = false;

  const title = el('h1', {});
  const state = el('span', { class: 'muted' });
  const earlier = el('button', { type: 'button', class: 'btn sm', hidden: true, onclick: () => readEarlier() }, 'Earlier messages');
  const list = el('div', { class: 'ph-messages' });
  const waiting = el('div', { class: 'ph-asks', 'aria-live': 'polite' });
  const log = el('div', { class: 'ph-log', role: 'log', 'aria-label': 'Conversation', tabIndex: 0 }, earlier, list, waiting);
  const box = el('textarea', { rows: 1, placeholder: 'Message\u2026', 'aria-label': 'Message', value: draft, oninput: () => { onDraft(box.value); fitBox(); } });
  const button = el('button', { type: 'submit', class: 'btn primary' }, 'Send');
  const why = el('p', { class: 'muted ph-closed', hidden: true });
  const node = el('section', { class: 'ph-view' },
    el('header', { class: 'ph-top' },
      el('button', { type: 'button', class: 'btn ghost icon ph-back', 'aria-label': 'Back to the sessions', onclick: onBack }, icon('chevron', 22)),
      el('div', { class: 'ph-title' }, title, state),
      el('button', { type: 'button', class: 'btn sm', onclick: onTerminal }, 'Terminal')),
    log, why,
    el('form', { class: 'ph-box', onsubmit: (ev) => { ev.preventDefault(); send(); } }, box, button));

  const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < NEAR_END;
  const toEnd = () => { log.scrollTop = log.scrollHeight; };

  function fitBox() {
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight + 2, 140)}px`;
  }

  function draw() {
    const end = atEnd();
    earlier.hidden = !page?.more;
    list.replaceChildren(...[...messages, ...sent].map(bubble));
    if (page && !messages.length && !sent.length) list.append(el('p', { class: 'muted ph-empty' }, page.more ? 'Nothing said lately.' : 'Nothing said yet.'));
    if (end) toEnd();
  }

  // What I sent stays at the end until the transcript has it, which for one sent while Claude works takes a while.
  function settle(added) {
    for (const m of added.filter((x) => x.mine)) sent = sent.filter((s) => s !== sent.find((x) => x.text === m.text));
  }

  async function refresh() {
    if (reading) { again = true; return; }
    reading = true;
    try {
      const since = page?.conversation ? `?after=${page.to}&conversation=${encodeURIComponent(page.conversation)}` : '';
      const next = await api('GET', `/api/sessions/${id}/conversation${since}`);
      if (gone) return;
      if (next.added) {
        page.to = next.to;
        if (next.messages.length) {
          settle(next.messages);
          messages = [...messages, ...next.messages];
          draw();
        }
      } else if (!page || next.conversation !== page.conversation || next.to !== page.to) {
        const first = !page;
        settle(next.messages);
        ({ messages, ...page } = next);
        draw();
        if (first) toEnd();
      }
    } catch (err) {
      if (!gone && err.status) onProblem(err.message);
    } finally {
      reading = false;
      if (again && !gone) {
        again = false;
        refresh();
      }
    }
  }

  async function readEarlier() {
    earlier.disabled = true;
    try {
      const { conversation } = page;
      const next = await api('GET', `/api/sessions/${id}/conversation?before=${page.from}&conversation=${encodeURIComponent(conversation)}`);
      if (gone || page.conversation !== conversation || next.conversation !== conversation) return;
      messages = [...next.messages, ...messages];
      Object.assign(page, { from: next.from, more: next.more });
      const below = log.scrollHeight - log.scrollTop;
      draw();
      log.scrollTop = log.scrollHeight - below;
    } catch (err) {
      onProblem(err.message);
    } finally {
      earlier.disabled = false;
    }
  }

  async function send() {
    const text = box.value.trim();
    if (!text || button.disabled) return;
    button.disabled = true;
    try {
      await api('POST', `/api/sessions/${id}/say`, { text });
      if (box.value.trim() === text) {
        box.value = '';
        onDraft('');
        fitBox();
      }
      // A command of Claude Code may leave nothing in the conversation.
      if (!text.startsWith('/')) sent.push({ mine: true, text, at: '' });
      draw();
      toEnd();
    } catch (err) {
      onProblem(err.message);
    } finally {
      update(session, ask);
      refresh();
    }
  }

  function update(next, nextAsk) {
    session = next;
    const end = atEnd();
    const closed = boxClosed(session, nextAsk);
    title.textContent = session?.title ?? 'Session';
    state.textContent = !session ? 'ended' : nextAsk ? 'waiting' : stateLabel(session);
    why.hidden = !closed;
    why.textContent = closed ?? '';
    box.disabled = Boolean(closed);
    button.disabled = Boolean(closed);
    // Drawn only when it is another one: an answer half chosen must not be lost to every event of the session.
    if (nextAsk?.id !== ask?.id || !nextAsk) {
      waiting.replaceChildren(...[asks(session, nextAsk) ?? (session?.state === 'waiting' && el('article', { class: 'ph-ask' },
        el('p', {}, session.asks ?? 'It waits for your answer.'),
        !session.external && el('button', { type: 'button', class: 'btn primary', onclick: onTerminal }, 'Answer in the terminal')))].filter(Boolean));
    }
    ask = nextAsk;
    if (end) toEnd();
  }

  const timer = setInterval(() => { if (document.visibilityState === 'visible' && session?.state === 'working') refresh(); }, REFRESH_MS);
  requestAnimationFrame(fitBox);
  refresh();
  return {
    node, update, refresh,
    get reading() { return document.visibilityState === 'visible' && page !== null; },
    dispose() { gone = true; clearInterval(timer); },
  };
}
