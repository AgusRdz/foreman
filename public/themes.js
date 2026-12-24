export const LIGHT = [['light', 'Light'], ['harmonia-light', 'Harmonia Light'], ['daybreak', 'Harmonia Daybreak'], ['paper-white', 'Harmonia Paper White']];
export const DARK = [
  ['dark', 'Dark'], ['dusk', 'Dusk'], ['harmonia-dark', 'Harmonia Dark'], ['moonlit', 'Harmonia Moonlit'], ['aurora', 'Harmonia Aurora'], ['noir', 'Harmonia Noir'],
  ['high-contrast', 'Harmonia Dark High Contrast'], ['oled', 'Harmonia OLED True Black'],
];

// The theme to show now. One that is gone, broken or of the other kind falls back to the plain light or dark one.
export function pickTheme({ mode, light, dark }, own, prefersDark) {
  const scheme = mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
  const [name, builtIn] = scheme === 'dark' ? [dark, DARK] : [light, LIGHT];
  return builtIn.some(([id]) => id === name) || own.some((t) => t.id === name && t.scheme === scheme) ? name : scheme;
}

const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

export const applyTheme = (id, root = document.documentElement) => { root.dataset.theme = id; };

// The terminal takes its colors from the same variables as the page. A probe element is read instead of the variables
// themselves because light-dark() only turns into a color once an element uses it.
export function readTermTheme(doc = document) {
  const probe = doc.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;background-color:var(--term-bg);color:var(--term-fg);border:0 solid var(--term-cursor);outline:0 solid var(--term-selection)';
  doc.body.append(probe);
  const style = getComputedStyle(probe);
  const theme = { background: style.backgroundColor, foreground: style.color, cursor: style.borderTopColor, selectionBackground: style.outlineColor };
  probe.remove();
  // Only some palettes set the ANSI colors; xterm keeps its own for the rest.
  const root = getComputedStyle(doc.documentElement);
  for (const name of ANSI) {
    theme[name] = root.getPropertyValue(`--ansi-${name}`).trim() || undefined;
    theme[`bright${name[0].toUpperCase()}${name.slice(1)}`] = root.getPropertyValue(`--ansi-bright-${name}`).trim() || undefined;
  }
  return theme;
}
