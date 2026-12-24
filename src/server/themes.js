import fs from 'node:fs';
import path from 'node:path';

export const LIGHT_THEMES = ['light', 'harmonia-light', 'daybreak', 'paper-white'];
export const DARK_THEMES = ['dark', 'dusk', 'harmonia-dark', 'moonlit', 'aurora', 'noir', 'high-contrast', 'oled'];
export const THEME_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

const BUILT_IN = new Set(['system', ...LIGHT_THEMES, ...DARK_THEMES]);

// A theme file is one ":root { ... }" with its colors. The block is served under the theme's own name, so several can be
// on the page at once.
function readTheme(dir, file) {
  const id = file.slice(0, -'.css'.length);
  if (!THEME_NAME.test(id)) return { id, problem: 'its name must be lowercase letters, digits and dashes' };
  if (BUILT_IN.has(id)) return { id, problem: 'its name is that of a built-in theme' };
  let text;
  try {
    text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  } catch (err) {
    return { id, problem: `it cannot be read: ${err.code}` };
  }
  const body = /:root[^{]*\{([^}]*)\}/.exec(text)?.[1];
  if (!body) return { id, problem: 'it has no ":root { ... }" block' };
  const scheme = /(?:^|[;\s])color-scheme:\s*(light|dark)\s*(?:;|$)/.exec(body)?.[1];
  if (!scheme) return { id, problem: 'it needs "color-scheme: light;" or "color-scheme: dark;"' };
  return { id, scheme, css: `:root[data-theme="${id}"] {${body}}\n` };
}

export function readThemes(dir) {
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.css')).sort();
  } catch {
    // no folder: no themes of one's own
  }
  return files.map((file) => readTheme(dir, file));
}
