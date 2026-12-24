import { el } from './dom.js';
import { check, field, panel, select, text } from './form.js';
import {
  CARD_MM, CONDITIONS, DISTANCES, GUESSED_PX_MM, LIMITS, TEST_SIZES, fromProfile, fromReadingTest, parseDiopters, xHeightArcmin,
} from './comfort.js';

const XTERM_FONT = 'courier-new, courier, monospace';
const SCREEN_KEY = 'foreman.screen';
const SAMPLE = [
  ['> ', 'Add a retry to fetchUser when the API times out'],
  ['● ', 'Reading src/api/user.ts'],
  ['  ', 'const user = await fetchUser(id) ?? fallback;'],
  ['  ', 'if (attempts >= 3 && error !== null) return => 0;'],
  ['  ', 'Il1| O0o {[()]} rn m ,.;: "quotes" \'single\''],
];

// The screen (distance and pixel size) is kept in this browser, since it belongs to this screen. The prescription
// stays in memory: nothing about the eyes is saved or sent, and Use these puts only the sizes in the settings.
const stored = (() => { try { return JSON.parse(localStorage.getItem(SCREEN_KEY)) ?? {}; } catch { return {}; } })();
const state = {
  method: 'test', picked: null, sphere: '', cylinder: '', conditions: {}, glassesAtScreen: true, nearFocusLost: false,
  distanceCm: stored.distanceCm ?? 65, pxMm: stored.pxMm ?? null, calibrating: false, cardPx: null,
  problem: null, result: null, values: null,
};
const keepScreen = () => localStorage.setItem(SCREEN_KEY, JSON.stringify({ distanceCm: state.distanceCm, pxMm: state.pxMm }));

const keys = ['fontSize', 'lineHeight', 'letterSpacing', 'fontWeight'];
const sameAs = (terminal) => keys.every((k) => state.values[k] === terminal[k]);

// The font's x-height over its size, measured as the browser draws it.
function xRatioOf(font) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `100px ${font}`;
  const ratio = ctx.measureText('x').actualBoundingBoxAscent / 100;
  return ratio > 0.3 && ratio < 0.8 ? ratio : 0.53;
}

function preview(look, font) {
  return el('div', { class: 'comfort-sample', style: `font-family: ${font}; font-size: ${look.fontSize}px; line-height: ${look.lineHeight}; letter-spacing: ${look.letterSpacing}px; font-weight: ${look.fontWeight}` },
    SAMPLE.map(([lead, line]) => el('div', {}, el('span', { class: 'muted' }, lead), line)));
}

export function comfortPanel(draft, render) {
  const terminal = draft.terminal;
  const font = terminal.fontFamily || XTERM_FONT;
  const xRatio = xRatioOf(font);
  const pxMm = state.pxMm ?? GUESSED_PX_MM;
  const angle = (fontSize) => xHeightArcmin({ fontSize, xRatio, pxMm, distanceCm: state.distanceCm });
  const start = (result) => { state.result = result; state.values = { ...result.values }; render(); };

  const method = (id, label) => el('button', { type: 'button', class: `btn sm${state.method === id ? ' primary' : ''}`, 'aria-pressed': String(state.method === id), onclick: () => { state.method = id; render(); } }, label);

  // A card held against the screen, and a box resized until it is as wide: the size of a pixel, here.
  const calibration = () => {
    if (!state.calibrating) {
      return el('p', {}, state.pxMm
        ? `Calibrated: ${(1 / state.pxMm).toFixed(1)} pixels per millimeter. `
        : 'Not calibrated: foreman guesses the size of a pixel, which can be a fifth off. ',
      el('button', { type: 'button', class: 'btn sm', onclick: () => { state.calibrating = true; state.cardPx = state.cardPx ?? Math.round(CARD_MM / pxMm); render(); } }, state.pxMm ? 'Calibrate again' : 'Calibrate with a card'));
    }
    const box = el('div', { class: 'comfort-card', style: `width: ${state.cardPx}px; height: ${Math.round(state.cardPx * 0.63)}px` });
    return el('div', { class: 'comfort-calibrate' },
      el('p', {}, 'Hold a bank or ID card flat against the screen, on the box, and move the slider until the box is exactly as wide as the card. Any card of that size works; its number does not matter.'),
      box,
      el('input', { type: 'range', min: 150, max: 700, value: state.cardPx, 'aria-label': 'Width of the box', oninput: (ev) => { state.cardPx = Number(ev.target.value); box.style.width = `${state.cardPx}px`; box.style.height = `${Math.round(state.cardPx * 0.63)}px`; } }),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn primary', onclick: () => { state.pxMm = CARD_MM / state.cardPx; state.calibrating = false; keepScreen(); render(); } }, 'It matches'),
        el('button', { type: 'button', class: 'btn', onclick: () => { state.calibrating = false; render(); } }, 'Cancel')));
  };

  const screen = () => el('div', { class: 'comfort-screen' },
    el('div', { class: 'row' },
      field('How far your eyes are from the screen', select([...DISTANCES.map(([cm, label]) => [String(cm), label]), ...(DISTANCES.some(([cm]) => cm === state.distanceCm) ? [] : [[String(state.distanceCm), `${state.distanceCm} cm`]])], String(state.distanceCm), (v) => { state.distanceCm = Number(v); keepScreen(); render(); })),
      field('Or in centimeters', text(() => String(state.distanceCm), (v) => { const cm = Number(v); if (Number.isInteger(cm) && cm >= 25 && cm <= 150) { state.distanceCm = cm; keepScreen(); } }, { inputmode: 'numeric', onchange: () => render() }))),
    calibration());

  const readingTest = () => el('div', {},
    el('p', {}, 'Sit as you usually do, with the glasses you use for the screen if you wear any, and pick the smallest line you read without effort or leaning in.'),
    el('div', { class: 'comfort-test' }, TEST_SIZES.map((size) => el('button', {
      type: 'button', class: `comfort-line${state.picked === size ? ' picked' : ''}`, 'aria-pressed': String(state.picked === size),
      style: `font-family: ${font}; font-size: ${size}px`,
      onclick: () => { state.picked = size; start(fromReadingTest(size)); },
    }, el('span', { class: 'comfort-size' }, `${size}px`, el('br'), `${angle(size).toFixed(0)}'`), 'const total = items.reduce((sum, i) => sum + i, 0);'))),
    el('p', { class: 'muted' }, `The second number is the x-height in minutes of arc at ${state.distanceCm} cm${state.pxMm ? '' : ', roughly until you calibrate'}: reading is fluent from about 12' and fastest from about 15'.`));

  const recommend = () => {
    const sphere = parseDiopters(state.sphere);
    const cylinder = parseDiopters(state.cylinder);
    state.problem = Number.isNaN(sphere) || Number.isNaN(cylinder) ? 'Write sphere and cylinder as on the prescription, such as -2.00 or +1.25, from -20 to 20; or leave them empty.' : null;
    if (state.problem) return render();
    start(fromProfile({
      distanceCm: state.distanceCm, pxMm, xRatio, conditions: state.conditions, sphere, cylinder, glassesAtScreen: state.glassesAtScreen, nearFocusLost: state.nearFocusLost,
    }));
  };

  const eyes = () => el('div', {},
    el('div', { class: 'comfort-conditions' },
      check('I wear my glasses or contacts at the screen', () => state.glassesAtScreen, (on) => { state.glassesAtScreen = on; }),
      check(['I am 45 or older', el('span', { class: 'muted' }, ' (and my glasses at the screen are not for near or progressive)')], () => state.nearFocusLost, (on) => { state.nearFocusLost = on; }),
      CONDITIONS.map(([id, label, hint]) => check([label, el('span', { class: 'muted' }, ` (${hint})`)], () => Boolean(state.conditions[id]), (on) => { state.conditions[id] = on; }))),
    el('div', { class: 'row' },
      field('Sphere (SPH)', text(() => state.sphere, (v) => { state.sphere = v; }, { placeholder: '-2.00', inputmode: 'decimal' }), 'Nearsighted (-) or farsighted (+).'),
      field('Cylinder (CYL)', text(() => state.cylinder, (v) => { state.cylinder = v; }, { placeholder: '-0.75', inputmode: 'decimal' }), 'Astigmatism, when you have it.')),
    el('p', { class: 'muted' }, 'Optional, from your prescription; with two eyes, the stronger value. It matters only for what is not corrected at the screen. It stays in this page: foreman does not save or send it.'),
    state.problem && el('p', { class: 'status-error', role: 'alert' }, state.problem),
    el('button', { type: 'button', class: 'btn', onclick: recommend }, 'Recommend'));

  const adjust = () => {
    const after = el('div', {});
    const readouts = {};
    const redraw = () => {
      after.replaceChildren(preview(state.values, font));
      for (const k of keys) readouts[k].textContent = state.values[k];
      readouts.angle.textContent = `${angle(state.values.fontSize).toFixed(1)}'`;
    };
    const slider = (key, label, step) => {
      readouts[key] = el('output', {}, state.values[key]);
      return el('label', { class: 'field comfort-slider' }, el('span', {}, label, ' ', readouts[key], key === 'fontSize' ? [' · x-height ', readouts.angle] : []),
        el('input', { type: 'range', min: LIMITS[key][0], max: LIMITS[key][1], step, value: state.values[key], oninput: (ev) => { state.values[key] = Number(ev.target.value); redraw(); } }));
    };
    readouts.angle = el('output', {});
    const sliders = el('div', { class: 'comfort-sliders' },
      slider('fontSize', 'Size', 1), slider('lineHeight', 'Line height', 0.05), slider('letterSpacing', 'Letter spacing', 1), slider('fontWeight', 'Weight', 100));
    redraw();
    return el('div', { class: 'comfort-result' },
      el('ul', {}, state.result.reasons.map((r) => el('li', {}, r))),
      state.result.advice.map((a) => el('p', { class: 'comfort-advice' }, a)),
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

  return panel('Find your size', 'How large text should be depends on how far you sit and how large a pixel is, then on your eyes. Nothing changes until Use these and Save.',
    screen(),
    el('div', { class: 'row' }, method('test', 'Reading test'), method('eyes', 'Your eyes')),
    state.method === 'test' ? readingTest() : eyes(),
    state.values && adjust(),
    el('p', { class: 'muted' }, 'A help for comfort, not a substitute for eye care: if strain, headaches or blurred vision go on, see an optometrist or ophthalmologist.'));
}
