import { randomUUID } from 'node:crypto';

const ANSWER_MAX = 4000;
const fail = (status, message) => Object.assign(new Error(message), { status });

// Each question by its text, answered; null when one is missing.
function answersTo(questions, given) {
  const entries = questions.map(({ question }) => [question, given && Object.hasOwn(given, question) && typeof given[question] === 'string' ? given[question].trim().slice(0, ANSWER_MAX) : '']);
  return entries.length && entries.every(([, answer]) => answer) ? Object.fromEntries(entries) : null;
}

// What Claude asks leave for while its hook waits for an answer from a phone. The terminal asks the same, and whichever
// answers first counts: when the terminal does, Claude stops the hook and the request goes with it. Kept in memory only,
// since it holds commands and the text of files.
export function createPermissions({ onChange, now = Date.now }) {
  const open = new Map();
  function close(id, answer) {
    const request = open.get(id);
    if (!request) return;
    open.delete(id);
    request.settle(answer);
    onChange();
  }

  return {
    list: () => [...open.values()].map((r) => r.view),
    isAsking: (session) => [...open.values()].some((r) => r.view.session === session),

    // answer resolves with what the phone says, or with null when nobody has to answer here any more.
    ask({ session, tool, input, cut }) {
      const id = randomUUID();
      const view = { id, session, tool, input, at: new Date(now()).toISOString(), ...(cut === true && { cut: true }) };
      const answer = new Promise((settle) => { open.set(id, { view, settle }); });
      onChange();
      return { id, answer };
    },

    // Returns the session it was of. What was not shown whole cannot be allowed.
    answer(id, { behavior, answers }) {
      const view = open.get(id)?.view;
      if (!view) throw fail(409, 'this was answered already');
      if (behavior !== 'allow' && behavior !== 'deny') throw fail(400, 'behavior must be allow or deny');
      if (behavior === 'allow' && view.cut) throw fail(409, 'this is too long to show here: answer in the terminal');
      const isQuestion = view.tool === 'AskUserQuestion';
      const answered = behavior === 'allow' && isQuestion ? answersTo(view.input.questions ?? [], answers) : null;
      if (behavior === 'allow' && isQuestion && !answered) throw fail(400, 'answer every question');
      close(id, { behavior, ...(answered && { answers: answered }) });
      return view.session;
    },

    drop: (id) => close(id, null),
    dropAll(session = null) {
      for (const { view } of [...open.values()]) if (session === null || view.session === session) close(view.id, null);
    },
  };
}
