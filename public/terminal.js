import { imagePreview, isClaudeImage } from './image-preview.js';
import { request } from './api.js';
import { pathsText, pickFiles, takeFiles, uploadFile } from './file-drop.js';
import { clipboardActionOf } from './keys.js';
import { readTermTheme } from './themes.js';

const REPAINT_MS = 150;

function openLink(uri) {
  if (/^https?:\/\//i.test(uri)) window.open(uri, '_blank', 'noopener,noreferrer');
}


// One session terminal: links, the copies Claude's fullscreen mode makes, Ctrl+C and Shift+Enter, pasted images and
// dropped files. It shows one session at a time, and says which in onInput and onResize.
export function createTerminal(host, { onInput, onResize, onError }) {
  const term = new Terminal({
    cursorBlink: true, fontSize: 14, scrollback: 5000, allowProposedApi: true,
    theme: readTermTheme(),
    // Links a program marks as such; the ones it only prints are found by the add-on. Claude marks each [Image #N] with a
    // link to the file, which is no web address: pointing at it shows the picture, and a click opens it large.
    linkHandler: {
      allowNonHttpProtocols: true,
      activate: (_ev, uri) => (isClaudeImage(uri) ? imagePreview().open(uri) : openLink(uri)),
      hover: (ev, uri) => { if (isClaudeImage(uri)) imagePreview().show(uri, ev); },
      leave: (_ev, uri) => { if (isClaudeImage(uri)) imagePreview().hide(); },
    },
  });
  const defaultFont = term.options.fontFamily;
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon.Unicode11Addon());
  term.loadAddon(new WebLinksAddon.WebLinksAddon((_ev, uri) => openLink(uri)));
  // Images a program prints in iTerm2's protocol or as sixels; a desktop holds many terminals, so each keeps less.
  term.loadAddon(new ImageAddon.ImageAddon({ iipSupport: true, sixelSupport: true, storageLimit: 32 }));
  term.unicode.activeVersion = '11';
  let shown = null;
  let ended = false;

  // Claude's fullscreen mode copies by printing the text in an OSC 52. The replay of old output must not copy again, and
  // a program asking to read the clipboard ("?") gets no answer.
  let replaying = false;
  term.parser.registerOscHandler(52, (data) => {
    const text = data.slice(data.indexOf(';') + 1);
    if (replaying || !document.hasFocus() || !/^[A-Za-z0-9+/]+=*$/.test(text) || text.length % 4 === 1) return true;
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    navigator.clipboard.writeText(new TextDecoder().decode(bytes)).catch((err) => onError(`Could not copy: ${err.message}`));
    return true;
  });

  term.open(host);
  // A terminal takes commands more than prose: unless Settings turns them on, the field xterm types through asks the
  // system and the browser for no writing or dictation tools, whose button would otherwise sit at the cursor.
  const field = host.querySelector('.xterm-helper-textarea');
  const writingTools = (on) => (on ? field?.removeAttribute('writingsuggestions') : field?.setAttribute('writingsuggestions', 'false'));
  writingTools(false);
  term.onData((data) => shown && onInput(shown, data));
  term.onResize(({ cols, rows }) => shown && onResize(shown, cols, rows));

  // A hidden view collapses the pane to nothing, and fitting then would shrink the running pty to a sliver.
  function refit() {
    if (host.offsetWidth > 0) fit.fit();
  }
  const observer = new ResizeObserver(refit);
  observer.observe(host);

  // Ctrl+C copies a selection; Ctrl+V is left to the browser so the paste event can see an image.
  term.attachCustomKeyEventHandler((ev) => {
    const action = clipboardActionOf(ev, term.hasSelection());
    if (action === 'copy') navigator.clipboard.writeText(term.getSelection());
    if (action === 'newline') {
      // Stops the keypress that follows, which xterm would send as Enter.
      ev.preventDefault();
      term.input('\n');
    }
    return action === null;
  });

  // Selecting copies, once the button is up rather than at every step of the drag, which may end outside the terminal.
  host.addEventListener('mousedown', (down) => {
    if (down.button !== 0) return;
    document.addEventListener('mouseup', () => {
      if (!shown || !term.hasSelection()) return;
      navigator.clipboard.writeText(term.getSelection()).catch((err) => onError(`Could not copy: ${err.message}`));
    }, { capture: true, once: true });
  }, true);

  host.addEventListener('paste', async (ev) => {
    const image = [...(ev.clipboardData?.items ?? [])].find((item) => item.type.startsWith('image/'));
    if (!image) return;
    ev.preventDefault();
    ev.stopPropagation();
    try {
      const res = await request('/api/paste-image', { method: 'POST', headers: { 'content-type': image.type }, body: image.getAsFile() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      term.paste(data.path);
    } catch (err) {
      onError(err.message);
    }
  }, true);

  // The session may end, or another take its place, while the files go up: their paths are for the one they were
  // dropped on.
  takeFiles(host, async (entries) => {
    const id = shown;
    if (!id || ended) return onError('This session has ended, so it takes no files');
    const { files, problems } = pickFiles(entries);
    const results = await Promise.allSettled(files.map(uploadFile));
    const paths = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    results.forEach((r, i) => { if (r.status === 'rejected') problems.push(`${files[i].name}: ${r.reason.message}`); });
    if (paths.length && (shown !== id || ended)) problems.push('The session ended or was closed before its files arrived');
    else if (paths.length) {
      term.paste(pathsText(paths));
      term.focus();
    }
    if (problems.length) onError(problems.join('. '));
  });

  return {
    get id() { return shown; },
    get size() { return { cols: term.cols, rows: term.rows }; },
    // Clears the screen for a session whose scrollback is about to be replayed.
    show(id) {
      shown = id;
      ended = false;
      term.reset();
    },
    receive(msg) {
      ended = msg.type === 'exit' || msg.type === 'problem';
      if (msg.type === 'scrollback') {
        replaying = true;
        term.write(msg.data, () => { replaying = false; });
      } else if (msg.type === 'data') {
        term.write(msg.data);
      } else if (msg.type === 'exit') {
        term.write(`\r\n\x1b[2m[session ended${msg.code == null ? '' : `, exit code ${msg.code}`}]\x1b[0m\r\n`);
      } else if (msg.type === 'problem') {
        term.write(`\r\n\x1b[2m[${msg.message}]\x1b[0m\r\n`);
      }
    },
    refit,
    // For a pane laid out only for the moment of measuring, which refit would take for hidden.
    measure() {
      fit.fit();
      return { cols: term.cols, rows: term.rows };
    },
    // Claude only prints what changes, and the kept output of a long session no longer has the parts that never do. It
    // draws them again when its size changes, and misses a change that is undone at once.
    repaint() {
      const id = shown;
      if (!id) return;
      onResize(id, term.cols, Math.max(1, term.rows - 1));
      setTimeout(() => { if (shown === id) onResize(id, term.cols, term.rows); }, REPAINT_MS);
    },
    focus: () => term.focus(),
    paint() { term.options.theme = readTermTheme(); },
    // The terminal part of the config: its font, ligatures, and whether writing tools may offer themselves. The browser
    // draws ligatures itself, from runs of text in one style, so turning them off is a class for the stylesheet.
    setOptions({ fontFamily, fontSize, lineHeight, letterSpacing = 0, fontWeight = 400, ligatures, writingTools: tools, screenReader = false }) {
      Object.assign(term.options, { fontFamily: fontFamily || defaultFont, fontSize, lineHeight, letterSpacing, fontWeight, fontWeightBold: Math.min(900, fontWeight + 300), screenReaderMode: screenReader });
      host.classList.toggle('no-ligatures', ligatures === false);
      writingTools(tools === true);
      refit();
    },
    dispose() {
      shown = null;
      observer.disconnect();
      term.dispose();
    },
  };
}
