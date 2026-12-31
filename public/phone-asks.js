import { api } from './api.js';
import { el } from './dom.js';
import { markdown } from './phone-chat.js';
import { askDetails, askTitle } from './phone-model.js';

// One request can take the place of another under a finger on its way down.
const SETTLE_MS = 600;

// A permission, a question or a plan, with the buttons to answer it. Always allowing something stays in the terminal.
export function createAsk(ask, { onProblem, onTerminal }) {
  const since = Date.now();
  const node = el('article', { class: 'ph-ask' });
  const buttons = [];

  async function answer(behavior, answers) {
    if (Date.now() - since < SETTLE_MS) return;
    for (const b of buttons) b.disabled = true;
    try {
      await api('POST', `/api/permissions/${ask.id}`, { behavior, answers });
    } catch (err) {
      onProblem(err.message);
      for (const b of buttons) b.disabled = false;
    }
  }
  const button = (label, kind, onclick, type = 'button') => {
    const b = el('button', { type, class: `btn ${kind}`, onclick }, label);
    buttons.push(b);
    return b;
  };
  const deny = (label = 'Deny') => button(label, 'danger', () => answer('deny'));
  const terminal = () => button('Terminal', '', onTerminal);
  const row = (...of) => el('div', { class: 'ph-answers' }, of);

  function questions() {
    const groups = ask.input.questions.map((q, i) => {
      const own = el('input', { type: 'text', placeholder: 'Something else\u2026', 'aria-label': `Another answer: ${q.question}` });
      const boxes = (q.options ?? []).map((o) => el('input', { type: q.multiSelect ? 'checkbox' : 'radio', name: `q${i}`, value: o.label }));
      if (!q.multiSelect) {
        own.oninput = () => { if (own.value.trim()) for (const b of boxes) b.checked = false; };
        for (const b of boxes) b.onchange = () => { own.value = ''; };
      }
      return {
        question: q.question,
        answer: () => [...boxes.filter((b) => b.checked).map((b) => b.value), own.value.trim()].filter(Boolean).join(', '),
        node: el('fieldset', {}, el('legend', {}, q.question),
          boxes.map((b, at) => el('label', { class: 'ph-option' }, b, el('span', {}, q.options[at].label, q.options[at].description && el('small', {}, q.options[at].description)))), own),
      };
    });
    const send = (ev) => {
      ev.preventDefault();
      if (groups.some((g) => !g.answer())) return onProblem('Answer every question first.');
      return answer('allow', Object.fromEntries(groups.map((g) => [g.question, g.answer()])));
    };
    return el('form', { onsubmit: send }, groups.map((g) => g.node), row(button('Send answers', 'primary', null, 'submit'), deny('Do not answer')));
  }

  node.append(el('p', {}, el('strong', {}, askTitle(ask))));
  if (ask.cut) {
    node.append(el('p', {}, 'It is too long to show here. Read it in the terminal before you allow it.'), row(terminal(), deny()));
  } else if (ask.tool === 'AskUserQuestion' && Array.isArray(ask.input.questions)) {
    node.append(questions());
  } else if (ask.tool === 'ExitPlanMode') {
    node.append(el('div', { class: 'ph-plan' }, typeof ask.input.plan === 'string' ? markdown(ask.input.plan) : 'The plan is in the terminal.'), row(button('Approve', 'primary', () => answer('allow')), deny('Keep planning'), terminal()));
  } else {
    const { title, texts } = askDetails(ask);
    node.append(...[title && el('p', {}, title), ...texts.map((text) => el('pre', { tabIndex: 0 }, text)), row(button('Allow once', 'primary', () => answer('allow')), deny(), terminal())].filter(Boolean));
  }
  return node;
}
