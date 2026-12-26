// foreman open [--code]: opens foreman's page in the browser and unlocks it there; --code prints a code to paste in a
// window that the system's browser does not share its storage with, such as a Safari web app.
import { openBrowser } from '../browser.js';
import { keyHeader, serverPort } from '../paths.js';
import { isWsl } from '../wsl.js';

export async function run(args, { port = serverPort(), headers = keyHeader(), open = openBrowser, wsl = isWsl(), log = console.log } = {}) {
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}/api/code`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
  } catch {
    log('foreman is not running: start it with foreman start');
    return 1;
  }
  if (!res.ok) throw new Error(`port ${port} did not accept this user's key (${res.status}); is it another foreman, or an earlier version?`);
  const { code } = await res.json();
  if (args.includes('--code')) {
    log(`${code}\n\nPaste it in foreman's page within two minutes. It works once.`);
    return 0;
  }
  const url = `http://${wsl ? 'localhost' : '127.0.0.1'}:${port}/#unlock=${code}`;
  if (await open(url)) return 0;
  log(`No browser could be opened from here. Open this within two minutes; it works once:\n${url}`);
  return 0;
}
