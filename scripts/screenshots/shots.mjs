// The README's screenshots, from run.sh's sample sessions: each one is written to /shots under its name in docs/images.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/pw/')('playwright');
const base = 'http://127.0.0.1:7430';
const key = fs.readFileSync('/tmp/fh/page.key', 'utf8');
const post = (path, body = {}) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-foreman-key': key }, body: JSON.stringify(body) }).then((r) => r.json());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch();

// Two mock images of a dashboard card, loading and loaded: what someone would paste to show the change they want.
fs.mkdirSync('/tmp/samples', { recursive: true });
const mock = await browser.newPage({ viewport: { width: 560, height: 340 }, deviceScaleFactor: 2 });
const card = (body) => `<body style="margin:0;background:#eef1f6;font:15px system-ui;display:grid;place-items:center;height:100vh">
  <div style="width:460px;background:#fff;border-radius:14px;box-shadow:0 6px 24px #0002;padding:22px">${body}</div></body>`;
const bar = (w, h = 14) => `<div style="height:${h}px;width:${w}%;background:linear-gradient(90deg,#e3e7ee,#f1f3f7,#e3e7ee);border-radius:7px;margin:12px 0"></div>`;
await mock.setContent(card(`${bar(40, 20)}${bar(92)}${bar(78)}${bar(85)}<div style="display:flex;gap:12px;margin-top:20px">${bar(30, 34)}${bar(30, 34)}</div>`));
await mock.screenshot({ path: '/tmp/samples/1.png' });
await mock.setContent(card(`<div style="font-weight:600;font-size:18px;color:#1d2330">Monthly revenue</div>
  <div style="font-size:34px;font-weight:700;color:#1d2330;margin:10px 0">$48,210</div>
  <div style="color:#1a8f5a;font-weight:600">+12.4% from last month</div>
  <svg width="416" height="90" style="margin-top:14px"><polyline fill="none" stroke="#6c5ce7" stroke-width="3" points="0,70 50,62 100,66 150,44 200,50 250,30 300,36 350,18 416,22"/></svg>`));
await mock.screenshot({ path: '/tmp/samples/2.png' });
await mock.close();

await post('/api/fonts/install', { id: 'jetbrains-mono' }).catch(() => {});
const config = (extra = {}) => fs.writeFileSync('/tmp/fh/config.json', JSON.stringify({
  roots: ['/home/dev/code'], desktopSessions: 4, theme: { mode: 'dark', light: 'harmonia-light', dark: 'harmonia-dark' },
  terminal: { fontFamily: '"JetBrains Mono", monospace', fontSize: 13, lineHeight: 1.1 },
  inbox: { github: { enabled: true }, gitlab: { enabled: false }, pollMinutes: 5 },
  actions: [
    { id: 'review', label: 'Review', prompt: '/review-pr {url}', appliesTo: ['github-review'], isolated: true },
    { id: 'fix-ci', label: 'Fix CI', prompt: 'Fix the failing CI of {url}', appliesTo: ['github-mine'], isolated: true },
    { id: 'deliver', label: 'Deliver', prompt: '/deliver {url}', appliesTo: ['github-issue'], isolated: true },
  ],
  ...extra,
}));
config();
await post('/api/hooks/install');

const code = (r) => `/home/dev/code/${r}`;
const plan = [
  ['web-app', 'Dashboard skeletons', 'working', 'Add a loading skeleton to the dashboard cards, like the mock'],
  ['web-app', 'Checkout copy review', 'idle', 'Review the copy on the checkout page'],
  ['api-gateway', 'Search rate limits', 'working', 'Rate limit the /search endpoint per API key'],
  ['billing-service', 'Annual refunds', 'waiting', 'Why do refunds fail for annual plans?'],
  ['design-system', 'Focus ring', 'working', 'Make the Button focus ring meet WCAG 2.2'],
  ['docs-site', 'Getting started guide', 'idle', 'Write the getting started guide'],
];
const ids = [];
for (const [repo, name, state, prompt] of plan) {
  const { id } = await post('/api/sessions', { cwd: code(repo), cols: 110, rows: 32 });
  ids.push(id);
  await post(`/api/sessions/${id}/rename`, { name });
  await post('/api/hook', { session: id, event: 'SessionStart', cwd: code(repo) });
  await post('/api/hook', { session: id, event: 'UserPromptSubmit', prompt });
  for (const f of ['src/components/DashboardCard.tsx', 'src/components/CardSkeleton.tsx']) await post('/api/hook', { session: id, event: 'PostToolUse', toolName: 'Edit', edit: f });
  if (state === 'waiting') await post('/api/hook', { session: id, event: 'Notification', notificationType: 'permission_prompt', message: 'Claude needs your permission to run rspec spec/services/refunds_spec.rb' });
  if (state === 'idle') await post('/api/hook', { session: id, event: 'Stop' });
}
// The clones were indexed before the config named their folder.
await fetch(`${base}/api/repos?refresh`, { headers: { 'x-foreman-key': key } });
await post('/api/inbox/refresh');
await wait(1500);

const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.addInitScript((k) => { localStorage.setItem('foreman.toured', '4'); localStorage.setItem('foreman.key', k); }, key);
await page.goto(base);
await page.waitForTimeout(1500);
const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `/shots/${name}.png` }); console.log('shot', name); };

await page.click(`[data-id="${ids[0]}"]`);
await page.waitForSelector('#detail-tabs button:has-text("Images")', { timeout: 8000 });
await page.mouse.move(1430, 890);
await shot('session');

await page.keyboard.press('Alt+KeyI');
await page.waitForSelector('text=Export invoices as CSV', { timeout: 15000 });
await shot('inbox');

for (const id of [ids[0], ids[2], ids[3], ids[4]]) {
  await page.click(`[data-id="${id}"]`);
  await page.click('#detail-card button:text-is("Add to desktop")');
  await page.waitForTimeout(200);
}
await page.keyboard.press('Alt+KeyM');
await page.waitForTimeout(1500);
await shot('desktop');

await page.keyboard.press('Alt+KeyK');
await page.keyboard.type('re');
await shot('palette');
// The first Escape only clears what was typed.
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');

await page.keyboard.press('Alt+KeyN');
await page.waitForTimeout(600);
await shot('new-session');
await page.keyboard.press('Escape');

await page.emulateMedia({ colorScheme: 'light' });
config({ theme: { mode: 'light', light: 'harmonia-light', dark: 'harmonia-dark' } });
await page.reload();
await page.waitForTimeout(1000);
await page.keyboard.press('Alt+Comma');
await page.click('button:text-is("Appearance")');
await page.waitForTimeout(500);
// Scrolls Settings until the top of what is found is that far down the window.
const scrollTo = (locator, y) => locator.evaluate((node, at) => { document.querySelector('#settings-view').scrollTop += node.getBoundingClientRect().top - at; }, y);
await page.click('.comfort-line:has-text("14px")');
await scrollTo(page.locator('.comfort-line:has-text("14px")'), 168);
await page.mouse.move(1430, 890);
await shot('find-your-size');
await scrollTo(page.locator('.panel h2:text-is("Terminal")'), 320);
await shot('themes');
await browser.close();
