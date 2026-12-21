export const THEMES = [['system', 'System (follows the OS)'], ['light', 'Light'], ['dark', 'Dark'], ['dusk', 'Dusk'], ['paper', 'Paper']];

// "system" leaves the stylesheet's own light-dark() palette in charge.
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
  return theme;
}
