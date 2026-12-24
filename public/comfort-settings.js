import { el } from './dom.js';
import { check, field, panel, text } from './form.js';
import { CONDITIONS, LIMITS, TEST_SIZES, fromProfile, fromReadingTest, parseDiopters } from './comfort.js';

const XTERM_FONT = 'courier-new, courier, monospace';
const SAMPLE = [
  ['> ', 'Add a retry to fetchUser when the API times out'],
  ['● ', 'Reading src/api/user.ts'],
  ['  ', 'const user = await fetchUser(id) ?? fallback;'],
  ['  ', 'if (attempts >= 3 && error !== null) return => 0;'],
  ['  ', 'Il1| O0o {[()]} rn m ,.;: "quotes" \'single\''],
];

// The prescription stays in this page, in memory: nothing here is saved or sent until Use these puts the result in the
// terminal settings, and then only the sizes.
const state = { method: 'test', picked: null, sphere: '', cylinder: '', conditions: {}, problem: null, result: null, values: null };

const keys = ['fontSize', 'lineHeight', 'letterSpacing', 'fontWeight'];
const sameAs = (terminal) => keys.every((k) => state.values[k] === terminal[k]);

function preview(look, font) {
  return el('div', { class: 'comfort-sample', style: `font-family: ${font}; font-size: ${look.fontSize}px; line-height: ${look.lineHeight}; letter-spacing: ${look.letterSpacing}px; font-weight: ${look.fontWeight}` },
    SAMPLE.map(([lead, line]) => el('div', {}, el('span', { class: 'muted' }, lead), line)));
}

export function comfortPanel(draft, render) {
  const terminal = draft.terminal;
  const font = terminal.fontFamily || XTERM_FONT;
  const start = (result) => { state.result = result; state.values = { ...result.values }; render(); };

  const method = (id, label) => el('button', { type: 'button', class: `btn sm${state.method === id ? ' primary' : ''}`, 'aria-pressed': String(state.method === id), onclick: () => { state.method = id; render(); } }, label);

  const readingTest = () => el('div', {},
    el('p', {}, 'Sit as you usually do, with the glasses you use for the screen if you wear any, and pick the smallest line you read without effort or leaning in.'),
    el('div', { class: 'comfort-test' }, TEST_SIZES.map((size) => el('button', {
      type: 'button', class: `comfort-line${state.picked === size ? ' picked' : ''}`, 'aria-pressed': String(state.picked === size),
      style: `font-family: ${font}; font-size: ${size}px`,
      onclick: () => { state.picked = size; start(fromReadingTest(size)); },
    }, el('span', { class: 'comfort-size' }, `${size}px`), 'const total = items.reduce((sum, i) => sum + i, 0);'))));

  const recommend = () => {
    const sphere = parseDiopters(state.sphere);
    const cylinder = parseDiopters(state.cylinder);
    state.problem = Number.isNaN(sphere) || Number.isNaN(cylinder) ? 'Write sphere and cylinder as on the prescription, such as -2.00 or +1.25, from -20 to 20; or leave them empty.' : null;
    if (state.problem) return render();
    start(fromProfile({ sphere, cylinder, conditions: state.conditions }));
  };

  const profile = () => el('div', {},
    el('p', {}, 'What affects how you see the screen. All optional.'),
    el('div', { class: 'comfort-conditions' }, CONDITIONS.map(([id, label, hint]) => check([label, el('span', { class: 'muted' }, ` (${hint})`)], () => Boolean(state.conditions[id]), (on) => { state.conditions[id] = on; }))),
    el('div', { class: 'row' },
      field('Sphere (SPH)', text(() => state.sphere, (v) => { state.sphere = v; }, { placeholder: '-2.00', inputmode: 'decimal' }), 'Corrects nearsightedness (-) or farsightedness (+).'),
      field('Cylinder (CYL)', text(() => state.cylinder, (v) => { state.cylinder = v; }, { placeholder: '-0.25', inputmode: 'decimal' }), 'Corrects astigmatism, when you have it.')),
    el('p', { class: 'muted' }, 'From the prescription of the glasses you use at the screen; with two eyes, the stronger value. It stays in this page: foreman does not save or send it.'),
    state.problem && el('p', { class: 'status-error', role: 'alert' }, state.problem),
    el('button', { type: 'button', class: 'btn', onclick: recommend }, 'Recommend'));

  const adjust = () => {
    const after = el('div', {});
    const readouts = {};
    const redraw = () => {
      after.replaceChildren(preview(state.values, font));
      for (const k of keys) readouts[k].textContent = state.values[k];
    };
    const slider = (key, label, step) => {
      readouts[key] = el('output', {}, state.values[key]);
      return el('label', { class: 'field comfort-slider' }, el('span', {}, label, ' ', readouts[key]),
        el('input', { type: 'range', min: LIMITS[key][0], max: LIMITS[key][1], step, value: state.values[key], oninput: (ev) => { state.values[key] = Number(ev.target.value); redraw(); } }));
    };
    const sliders = el('div', { class: 'comfort-sliders' },
      slider('fontSize', 'Size', 1), slider('lineHeight', 'Line height', 0.05), slider('letterSpacing', 'Letter spacing', 1), slider('fontWeight', 'Weight', 100));
    redraw();
    return el('div', { class: 'comfort-result' },
      el('ul', {}, state.result.reasons.map((r) => el('li', {}, r))),
      el('p', { class: 'muted' }, 'Adjust by hand until it reads easily; the preview follows.'),
      sliders,
      el('div', { class: 'comfort-compare' },
        el('div', {}, el('h4', {}, 'Now'), preview(terminal, font)),
        el('div', {}, el('h4', {}, 'With these'), after)),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn primary', onclick: () => { Object.assign(terminal, state.values); render(); } }, 'Use these'),
        el('button', { type: 'button', class: 'btn', onclick: () => { state.values = { ...state.result.values }; render(); } }, 'Back to the recommendation'),
        sameAs(terminal) && el('span', { class: 'muted' }, 'In the terminal settings; Save keeps them.')));
  };

  return panel('Find your size', 'A starting point from a reading test or from your eyes, then adjusted by hand. Nothing changes until Use these and Save.',
    el('div', { class: 'row' }, method('test', 'Reading test'), method('eyes', 'Your eyes')),
    state.method === 'test' ? readingTest() : profile(),
    state.values && adjust(),
    el('p', { class: 'muted' }, 'A help for comfort, not a substitute for eye care: if strain, headaches or blurred vision go on, see an optometrist or ophthalmologist.'));
}
