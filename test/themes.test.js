import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DARK_THEMES, LIGHT_THEMES } from '../src/server/themes.js';
import { DARK, LIGHT, pickTheme } from '../public/themes.js';

const read = (name) => fs.readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const css = read('style.css');
const template = read('theme-template.css').replace(':root {', ':root[data-theme="custom"] {');

const PALETTE_BLOCK = /:root(?:\[data-theme="([\w-]+)"\])?\s*\{([^}]*)\}/g;
const palettes = [...`${css}${template}`.matchAll(PALETTE_BLOCK)].map(([, theme, body]) => ({ theme: theme ?? 'base', body }));
const varsOf = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
const LIGHT_DARK = /^light-dark\(\s*(#\w+|rgba?\([^)]*\))\s*,\s*(#\w+|rgba?\([^)]*\))\s*\)$/;

// The colors one theme shows, with light-dark() settled to the side the theme's color-scheme picks.
function colorsOf(id, scheme) {
  const base = varsOf(palettes.find((p) => p.theme === 'base').body);
  const own = palettes.find((p) => p.theme === id);
  const merged = { ...base, ...(own ? varsOf(own.body) : {}) };
  return Object.fromEntries(Object.entries(merged).filter(([name]) => name !== 'color-scheme' && name.startsWith('--')).map(([name, value]) => {
    const pair = LIGHT_DARK.exec(value);
    return [name, pair ? pair[scheme === 'dark' ? 2 : 1] : value];
  }));
}

const channels = (hex) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
};
const linear = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex) => { const [r, g, b] = channels(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const mix = (fg, bg, share) => `#${channels(fg).map((c, i) => Math.round(c * share + channels(bg)[i] * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

// "light" and "dark" are one palette each; "system" shows either, so both must hold.
const VARIANTS = [
  ['system', 'light'], ['system', 'dark'], ['light', 'light'], ['dark', 'dark'], ['dusk', 'dark'], ['moonlit', 'dark'], ['aurora', 'dark'],
  ['noir', 'dark'], ['daybreak', 'light'], ['harmonia-dark', 'dark'], ['harmonia-light', 'light'], ['high-contrast', 'dark'], ['oled', 'dark'],
  ['paper-white', 'light'], ['custom', 'dark'],
];

const WITH_ANSI = ['moonlit', 'aurora', 'noir', 'daybreak', 'harmonia-dark', 'harmonia-light', 'high-contrast', 'oled', 'paper-white', 'custom'];
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

test('every built-in theme has a palette of its side in the stylesheet, and the page offers the same lists', () => {
  assert.deepEqual([LIGHT, DARK].map((list) => list.map(([id]) => id)), [LIGHT_THEMES, DARK_THEMES]);
  for (const [scheme, ids] of [['light', LIGHT_THEMES], ['dark', DARK_THEMES]]) {
    for (const id of ids) assert.match(palettes.find((p) => p.theme === id).body, new RegExp(`color-scheme: ${scheme};`), id);
  }
});

test('the theme shown is the one of the side in use, and a missing one or one of the other side gives way to the plain one', () => {
  const theme = { mode: 'system', light: 'paper-white', dark: 'sea' };
  const own = [{ id: 'sea', scheme: 'dark' }];
  assert.equal(pickTheme(theme, own, false), 'paper-white');
  assert.equal(pickTheme(theme, own, true), 'sea');
  assert.equal(pickTheme(theme, [], true), 'dark');
  assert.equal(pickTheme({ ...theme, mode: 'light', light: 'sea' }, own, true), 'light');
});

test('a theme with its own palette defines every color of the base one', () => {
  const base = Object.keys(varsOf(palettes.find((p) => p.theme === 'base').body)).filter((n) => n.startsWith('--'));
  for (const id of ['dusk', ...WITH_ANSI]) {
    const own = varsOf(palettes.find((p) => p.theme === id).body);
    assert.deepEqual(base.filter((n) => !(n in own)), [], id);
  }
});

test('body text, muted text, links, buttons, pills, warnings, CI tags and the terminal meet WCAG AA (4.5:1) in every theme', () => {
  for (const [id, scheme] of VARIANTS) {
    const c = colorsOf(id, scheme);
    const pairs = [
      ['--text', '--bg'], ['--text', '--panel'], ['--text', '--selected'],
      ['--muted', '--bg'], ['--muted', '--panel'], ['--muted', '--selected'],
      ['--accent', '--bg'], ['--accent', '--panel'], ['--on-accent', '--accent'],
      ['--ok', '--bg'], ['--bad', '--bg'], ['--ok', '--panel'], ['--bad', '--panel'],
      ['--waiting', '--bg'], ['--waiting', '--panel'], ['--accent', '--selected'],
      ['--term-fg', '--term-bg'], ['--term-fg', '--term-selection'],
      ...['--idle', '--working', '--waiting', '--starting', '--ended', '--ok', '--bad'].map((state) => ['--on-pill', state]),
    ];
    for (const [fg, bg] of pairs) assert.ok(contrast(c[fg], c[bg]) >= 4.5, `${id}/${scheme} ${fg} on ${bg}: ${contrast(c[fg], c[bg]).toFixed(2)}`);
    for (const ground of ['--bg', '--panel']) {
      const tinted = mix(c['--waiting'], c[ground], 0.18);
      assert.ok(contrast(c['--waiting'], tinted) >= 4.5, `${id}/${scheme} warning text on its tint over ${ground}: ${contrast(c['--waiting'], tinted).toFixed(2)}`);
    }
    const hovered = mix(c['--text'], c['--accent'], 0.15);
    assert.ok(contrast(c['--on-accent'], hovered) >= 4.5, `${id}/${scheme} primary button text on hover: ${contrast(c['--on-accent'], hovered).toFixed(2)}`);
  }
});

test('the Harmonia themes and the template set all 16 ANSI colors, readable on the terminal background except black', () => {
  for (const id of WITH_ANSI) {
    const own = varsOf(palettes.find((p) => p.theme === id).body);
    for (const name of [...ANSI, ...ANSI.map((n) => `bright-${n}`)]) {
      assert.ok(own[`--ansi-${name}`], `${id} ${name}`);
      if (name !== 'black') assert.ok(contrast(own[`--ansi-${name}`], own['--term-bg']) >= 4.5, `${id} ${name}`);
    }
  }
});

test('colors live only in the palettes: the rest of the stylesheet and the scripts use the variables', () => {
  const outside = css.replace(PALETTE_BLOCK, '');
  assert.deepEqual(outside.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) ?? [], []);
  for (const name of fs.readdirSync(new URL('../public', import.meta.url)).filter((f) => f.endsWith('.js'))) {
    assert.deepEqual(read(name).match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?!\w)/gi) ?? [], [], name);
  }
});
