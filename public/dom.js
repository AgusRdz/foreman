// Builds an element; props named on* are listeners, the rest are properties, and string children become text.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else if (name === 'for') node.htmlFor = value;
    else if (name in node) node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== undefined && c !== null && c !== false));
  return node;
}

// A redraw between a press and its release takes the pressed element away, and its click with it, and every hook asks
// for one. The returned function draws at once, or, while a pointer is down in root, once it is released, after the
// click has run. Space presses a button too, and clicks it when it is let go.
export function deferWhilePressed(root, draw) {
  let held = false;
  let pending = false;
  root.addEventListener('pointerdown', () => { held = true; });
  root.addEventListener('keydown', (ev) => { if (ev.key === ' ') held = true; });
  const release = () => {
    if (!held) return;
    held = false;
    if (pending) {
      pending = false;
      setTimeout(draw);
    }
  };
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);
  addEventListener('keyup', (ev) => { if (ev.key === ' ') release(); }, true);
  addEventListener('blur', release);
  return () => {
    if (held) pending = true;
    else draw();
  };
}
