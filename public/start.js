// Loads foreman's page once this browser holds the key, and asks for it otherwise.
import { keyHeader, onKeySaved, saveKey } from './key.js';

const $ = (id) => document.getElementById(id);
const codeOf = (text) => /(?:^|#unlock=)([0-9a-f]{32})$/.exec(text.trim())?.[1];

async function post(url, body = {}) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

async function unlock(code) {
  saveKey((await post('/api/unlock', { code })).key);
  location.replace(location.pathname);
}

function showLocked(problem = '') {
  const say = (text) => { $('locked-problem').textContent = text; };
  const attempt = (fn) => async (ev) => {
    ev.preventDefault();
    say('');
    await fn().catch((err) => say(err.message));
  };
  say(problem);
  $('locked').hidden = false;
  onKeySaved(() => location.reload());
  $('unlock').onclick = attempt(() => post('/api/open'));
  $('unlock-code').onsubmit = attempt(async () => {
    const code = codeOf($('unlock-code').elements.code.value);
    if (!code) throw new Error('That is not a code of foreman open --code.');
    await unlock(code);
  });
  $('unlock').focus();
}

// A link that foreman open opened, also one that the installed app took over (launch_handler in the manifest).
const linked = codeOf(location.hash);
window.launchQueue?.setConsumer((params) => {
  const code = params.targetURL && codeOf(new URL(params.targetURL).hash);
  if (code && code !== linked) unlock(code).catch((err) => showLocked(err.message));
});

async function start() {
  const { status } = await fetch('/api/sessions', { headers: keyHeader() });
  if (status !== 401) {
    if (linked) history.replaceState(null, '', location.pathname);
    await import('./app.js');
  } else if (linked) {
    history.replaceState(null, '', location.pathname);
    await unlock(linked).catch((err) => showLocked(err.message));
  } else showLocked();
}
start();
