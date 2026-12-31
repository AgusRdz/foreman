import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { listFolders } from './folders.js';
import { FONTS, installFont, installedFamilies } from './fonts.js';
import { saveDrop, savePaste } from './pastes.js';
import { readSounds, soundFile } from './sounds.js';
import { readThemes } from './themes.js';
import { checkRequest, readBody } from './security.js';
import { nextRuns } from './schedules.js';

const PUBLIC_FILES = new Set([
  'index.html', 'favicon.svg', 'manifest.webmanifest', 'sw.js', 'offline.html', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'style.css', 'start.js', 'key.js', 'app.js', 'api.js', 'dom.js', 'form.js', 'icons.js', 'keys.js', 'model.js', 'themes.js', 'toast.js', 'tour.js', 'theme-template.css', 'tokens.js', 'usage.js',
  'sessions-list.js', 'terminal.js', 'file-drop.js', 'desk.js', 'board.js', 'repositories.js', 'timeline.js', 'detail.js', 'changes.js', 'seen.js', 'own-news.js', 'palette.js', 'search.js', 'sounds.js', 'inbox.js', 'new-session.js', 'folder-chooser.js', 'settings.js', 'accounts-settings.js', 'schedules-settings.js', 'auto-review-settings.js', 'health-settings.js', 'worktrees-settings.js', 'image-preview.js', 'images.js', 'comfort.js', 'comfort-settings.js',
  'phone.html', 'phone.css', 'phone.js', 'phone-model.js', 'phone-asks.js', 'phone-chat.js', 'phone-terminal.js', 'phone-settings.js', 'qr.js',
]);
const PAGES = { '/': 'index.html', '/phone': 'phone.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' };
const SESSION_PATH = /^\/api\/sessions\/([\w-]+)\/(resume|kill|rename|dismiss|park|unpark|finish)$/;
const SESSION_CHAT = /^\/api\/sessions\/([\w-]+)\/(conversation|say|read)$/;
// What a phone may ask for with its key, and the files of its page, which need none.
const PHONE_ROUTES = /^(?:GET \/api\/(?:phone|sessions|last-lines|sessions\/[\w-]+\/conversation)|POST \/api\/sessions\/[\w-]+\/(?:say|read)|POST \/api\/permissions\/[\w-]+)$/;
const PERMISSION = /^\/api\/permissions\/([\w-]+)$/;
// After these nothing of the turn waits for an answer.
const TURN_ENDS = new Set(['UserPromptSubmit', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd']);
const PHONE_FILES = new Set([
  '/', '/themes.css', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/style.css', '/phone.css',
  '/phone.js', '/phone-model.js', '/phone-asks.js', '/phone-chat.js', '/phone-terminal.js', '/api.js', '/dom.js', '/icons.js', '/key.js', '/keys.js', '/model.js', '/themes.js',
]);
const SESSION_CHANGES = /^\/api\/sessions\/([\w-]+)\/(changes|diff)$/;
const SCHEDULE_RUNS = /^\/api\/schedules\/([a-z0-9-]+)\/runs(?:\/([\w.-]+))?$/;
const OWN_SOUND_PATH = /^\/sounds\/([a-z0-9][a-z0-9-]{0,39})$/;
// Long enough for the answer to reach the page before the server goes.
const QUIT_DELAY_MS = 100;
const SCHEDULE_RUN = /^\/api\/schedules\/([a-z0-9-]+)\/run$/;
const PREVIEW_COUNT = 5;
// The routes whose body is not JSON.
const BODY_TYPES = { '/api/paste-image': 'image', '/api/drop-file': 'file' };
const INPUT_MAX = 1024 * 1024;
// What a browser without the key may ask for: to be let in.
const OPEN_PATHS = new Set(['/api/unlock', '/api/open']);
// The code a WebSocket closes with when its key is wrong; 4000 and up are an application's own.
const LOCKED = 4401;
const DEFAULT_SIZE = { cols: 120, rows: 30 };

const fail = (status, message) => Object.assign(new Error(message), { status });
const isDim = (n) => Number.isInteger(n) && n > 0 && n <= 1000;

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

// One of the sounds of one's own, which soundFile found in its folder, or a 404.
function sendSound(res, sound) {
  if (!sound) return sendJson(res, 404, { error: 'not found' });
  return fs.readFile(sound.file, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': sound.type, 'cache-control': 'no-cache' });
    return res.end(data);
  });
}

function sendFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    return res.end(data);
  });
}

export function createApp({ access, manager, conversations, changes, repositories, timeline, search, worktrees, worktreeInclude, skills, images, favorites, configStore, repos, inbox, scheduler, autoReview, usage, tokens, doctor, hooks, installHooks, openHost, publicDir, vendor, home, onQuit = () => {}, updates = null, phone = null, onPaired = () => {}, fonts = { installed: installedFamilies, install: installFont }, bodyLimit = 64 * 1024, imageLimit = 15 * 1024 * 1024, fileLimit = 20 * 1024 * 1024 }) {
  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * INPUT_MAX });
  const themesDir = path.join(home, 'themes');
  const soundsDir = path.join(home, 'sounds');
  // Tells a page that reconnects whether this is still the server it loaded from, or one started since.
  const boot = randomUUID();
  const portOf = () => server.address().port;

  async function jsonBody(req) {
    const raw = await readBody(req, bodyLimit);
    try {
      return raw.length ? JSON.parse(raw) : {};
    } catch {
      throw fail(400, 'body is not valid JSON');
    }
  }

  async function pasteImage(req, res) {
    const ext = IMAGE_EXT[String(req.headers['content-type']).split(';')[0].trim().toLowerCase()];
    if (!ext) throw fail(415, 'unsupported image type');
    const bytes = await readBody(req, imageLimit);
    if (!bytes.length) throw fail(400, 'empty image');
    sendJson(res, 200, { path: savePaste(home, ext, bytes) });
  }

  async function dropFile(req, res, name) {
    const bytes = await readBody(req, fileLimit);
    if (!bytes.length) throw fail(400, 'the file is empty');
    sendJson(res, 200, { path: saveDrop(home, name, bytes) });
  }

  const sessionList = () => (phone?.access.isOn() ? phone.unread.mark(manager.list()) : manager.list());
  const phoneStatus = () => ({ ...phone.access.status(), devices: phone.devices.list() });

  async function changePhoneAccess({ on, tablet }) {
    if (typeof tablet === 'boolean') {
      if (!tablet && phone.devices.list().some((d) => d.kind === 'tablet')) throw fail(409, 'remove the tablet first');
      phone.access.setTablet(tablet);
    }
    if (on === true) {
      await phone.access.turnOn();
      if (phone.access.isOn()) phone.unread.start();
    } else if (on === false) {
      const off = phone.access.turnOff();
      phone.devices.dropCode();
      closePhones();
      phone.permissions.dropAll();
      await off;
    }
    sendAll(sessionsMessage());
    return phoneStatus();
  }

  const canAnswer = () => Boolean(phone?.access.isOn() && phone.devices.list().length);

  // Claude waits in its hook until the phone answers, or until it is answered in the terminal, which ends the hook.
  async function askPhone(req, res) {
    const { session, conversation, tool, input, cut } = await jsonBody(req);
    if (typeof tool !== 'string' || input === null || typeof input !== 'object') throw fail(400, 'tool and input are required');
    if (!canAnswer() || !manager.isCurrent(session, conversation)) return sendJson(res, 200, {});
    const { id, answer } = phone.permissions.ask({ session, tool, input, cut });
    res.on('close', () => phone.permissions.drop(id));
    return sendJson(res, 200, await answer ?? {});
  }

  function newPairing(kind) {
    if (!phone.access.address()) throw fail(409, 'turn phone access on first');
    if (kind === 'tablet' && !phone.access.hasTablet()) throw fail(409, 'turn the tablet on first');
    const pairing = phone.devices.newCode(kind);
    return { ...pairing, url: `https://${phone.access.address()}/#pair=${pairing.code}` };
  }

  function pair({ code, name }) {
    const { key, device, replaced } = phone.devices.redeem(code, name);
    if (replaced) closePhones(replaced);
    tellPhoneAccess();
    onPaired(device);
    return { key };
  }

  const configView = ({ config, version, problem }) => ({ ...config, version, ...(problem && { problem }) });

  async function repoList(refresh) {
    const found = await (refresh ? repos.rescan() : repos.list());
    const starred = new Set(favorites.list());
    return found.map(({ path: repoPath, name, remote }) => ({ path: repoPath, name, remote, favorite: starred.has(repoPath) }));
  }

  function sendRuns(res, id, file) {
    if (!file) return sendJson(res, 200, scheduler.logs(id).map((log) => ({ ...log, href: access.sign(`/api/schedules/${id}/runs/${log.file}`) })));
    const text = scheduler.readLog(id, file);
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(text);
  }

  // The meter asks for the session on screen, by its id: the page names no folder of its own.
  function usageOf(id) {
    if (!id) return usage.read();
    const session = manager.list().find((s) => s.id === id);
    if (!session) throw fail(404, 'unknown session');
    return usage.read({ claudeDir: session.claudeDir });
  }

  async function route(req, res, device) {
    const url = new URL(req.url, 'http://x');
    const { pathname } = url;
    if (req.method === 'GET') {
      if (pathname === '/api/sessions') return sendJson(res, 200, sessionList());
      if (pathname === '/api/config') return sendJson(res, 200, configView(configStore.read()));
      if (pathname === '/api/repos') return sendJson(res, 200, await repoList(url.searchParams.has('refresh')));
      if (pathname === '/api/repositories') return sendJson(res, 200, await repositories.list());
      if (pathname === '/api/timeline') return sendJson(res, 200, timeline.read(url.searchParams.get('day') ?? undefined));
      if (pathname === '/api/worktrees') return sendJson(res, 200, await worktrees.list());
      if (pathname === '/api/worktree-include') return sendJson(res, 200, await worktreeInclude.check(url.searchParams.get('repo')));
      if (pathname === '/api/skill') return sendJson(res, 200, skills.find(url.searchParams.get('name'), url.searchParams.get('account')));
      if (pathname === '/api/claude-images') return sendJson(res, 200, images.list(url.searchParams.get('session')).map((image) => ({ ...image, src: access.sign(`/api/claude-image?url=${encodeURIComponent(image.url)}`) })));
      if (pathname === '/api/claude-image') {
        const { file, type, bytes } = images.find(url.searchParams.get('url'));
        res.writeHead(200, { 'content-type': type, 'content-length': bytes, 'cache-control': 'private, max-age=3600' });
        return fs.createReadStream(file).pipe(res);
      }
      if (pathname === '/api/folders') return sendJson(res, 200, await listFolders(url.searchParams.get('path') ?? ''));
      if (pathname === '/api/search') return sendJson(res, 200, await search.find(url.searchParams.get('q')));
      if (pathname === '/api/inbox') return sendJson(res, 200, inbox.snapshot());
      if (pathname === '/api/schedules') return sendJson(res, 200, scheduler.list());
      if (pathname === '/api/usage') return sendJson(res, 200, await usageOf(url.searchParams.get('session')));
      if (pathname === '/api/tokens') return sendJson(res, 200, await tokens.read());
      if (pathname === '/api/doctor') return sendJson(res, 200, await doctor.check());
      if (pathname === '/api/hooks') return sendJson(res, 200, hooks());
      if (pathname === '/api/themes') return sendJson(res, 200, { folder: themesDir, themes: readThemes(themesDir).map(({ css, ...theme }) => theme) });
      if (pathname === '/api/sounds') return sendJson(res, 200, { folder: soundsDir, sounds: readSounds(soundsDir) });
      if (pathname === '/api/update') return sendJson(res, 200, updates?.status() ?? null);
      if (pathname === '/api/fonts') {
        const have = fonts.installed();
        return sendJson(res, 200, FONTS.map(({ id, family }) => ({ id, family, installed: have.has(id) })));
      }
      if (pathname === '/api/auto-review') return sendJson(res, 200, autoReview.status());
      if (pathname === '/api/phone') return sendJson(res, 200, { device, theme: configStore.read().config.theme, themes: readThemes(themesDir).map(({ id, scheme }) => ({ id, scheme })) });
      if (pathname === '/api/phone-access') {
        await phone.access.check();
        return sendJson(res, 200, phoneStatus());
      }
      if (pathname === '/api/last-lines') return sendJson(res, 200, await conversations.lastLines());
      const chat = SESSION_CHAT.exec(pathname);
      if (chat?.[2] === 'conversation') return sendJson(res, 200, await conversations.read(chat[1], Object.fromEntries(url.searchParams)));
      const changed = SESSION_CHANGES.exec(pathname);
      if (changed) return sendJson(res, 200, changed[2] === 'changes' ? await changes.list(changed[1]) : await changes.diff(changed[1], url.searchParams.get('file')));
      const runs = SCHEDULE_RUNS.exec(pathname);
      if (runs) return sendRuns(res, runs[1], runs[2]);
      const sound = OWN_SOUND_PATH.exec(pathname);
      if (sound) return sendSound(res, soundFile(soundsDir, sound[1]));
      if (pathname === '/themes.css') {
        res.writeHead(200, { 'content-type': TYPES['.css'], 'cache-control': 'no-cache' });
        return res.end(readThemes(themesDir).map((t) => t.css ?? '').join(''));
      }
      const name = PAGES[pathname] ?? pathname.slice(1);
      if (PUBLIC_FILES.has(name)) return sendFile(res, path.join(publicDir, name));
      if (Object.hasOwn(vendor, pathname)) return sendFile(res, vendor[pathname]);
      throw fail(404, 'not found');
    }
    if (req.method === 'PUT' && pathname === '/api/config') return sendJson(res, 200, configView(configStore.write(await jsonBody(req))));
    if (req.method !== 'POST') throw fail(405, 'method not allowed');
    if (pathname === '/api/unlock') return sendJson(res, 200, { key: access.redeem((await jsonBody(req)).code) });
    if (pathname === '/api/open') {
      await access.open(req.headers.host);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/code') return sendJson(res, 200, { code: access.newCode() });
    if (pathname === '/api/paste-image') return pasteImage(req, res);
    if (pathname === '/api/drop-file') return dropFile(req, res, url.searchParams.get('name') ?? '');
    if (pathname === '/api/sessions') return sendJson(res, 201, await manager.create(await jsonBody(req)));
    if (pathname === '/api/sessions/resume-cut') return sendJson(res, 200, await manager.resumeCut(await jsonBody(req)));
    if (pathname === '/api/sessions/forget-cut') {
      manager.forgetCut();
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/repos/favorite') {
      const { path: repo, favorite } = await jsonBody(req);
      if (!(await repos.list()).some((r) => r.path === repo)) throw fail(404, 'unknown repository');
      favorites.set(repo, favorite === true);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/skill/open') {
      const { name, account } = await jsonBody(req);
      return sendJson(res, 200, skills.open(name, account));
    }
    if (pathname === '/api/hooks/install') {
      try {
        installHooks();
      } catch (err) {
        throw fail(500, err.message);
      }
      return sendJson(res, 200, hooks());
    }
    if (pathname === '/api/worktree-include') return sendJson(res, 200, await worktreeInclude.add((await jsonBody(req)).repo));
    if (pathname === '/api/worktrees/remove') {
      return sendJson(res, 200, { ok: true, ...await worktrees.remove((await jsonBody(req)).path) });
    }
    if (pathname === '/api/launch') return sendJson(res, 201, await manager.launchAction(await jsonBody(req)));
    if (pathname === '/api/inbox/snooze') {
      const { url: itemUrl, snoozed } = await jsonBody(req);
      inbox.snooze(itemUrl, snoozed === true);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/inbox/hold') {
      const { url: itemUrl, held } = await jsonBody(req);
      inbox.hold(itemUrl, held === true);
      return sendJson(res, 200, { ok: true });
    }
    // Quit foreman from its page: the server stops after it answers, and with all the pty-host stops first, ending every
    // session in it.
    if (pathname === '/api/quit') {
      const { all } = await jsonBody(req);
      if (all === true) (await openHost()).shutdown();
      sendJson(res, 202, { quitting: true });
      setTimeout(onQuit, QUIT_DELAY_MS);
      return undefined;
    }
    if (pathname === '/api/update/check') return sendJson(res, 200, await updates.check());
    if (pathname === '/api/update/install') return sendJson(res, 202, updates.install());
    if (pathname === '/api/fonts/install') {
      const { id } = await jsonBody(req);
      return sendJson(res, 200, { installed: await fonts.install(id) });
    }
    if (pathname === '/api/inbox/refresh') {
      await inbox.refresh();
      return sendJson(res, 200, inbox.snapshot());
    }
    if (pathname === '/api/schedules/preview') {
      const { cron, timezone } = await jsonBody(req);
      const zone = typeof timezone === 'string' ? timezone.trim() : '';
      return sendJson(res, 200, { runs: nextRuns(cron, zone || undefined, PREVIEW_COUNT, new Date()) });
    }
    const runNow = SCHEDULE_RUN.exec(pathname);
    if (runNow) {
      scheduler.runNow(runNow[1]);
      return sendJson(res, 202, { started: true });
    }
    if (pathname === '/api/phone-access') return sendJson(res, 200, await changePhoneAccess(await jsonBody(req)));
    if (pathname === '/api/phone-access/pair') return sendJson(res, 200, newPairing((await jsonBody(req)).kind));
    if (pathname === '/api/phone-access/remove') {
      const { id } = await jsonBody(req);
      phone.devices.remove(id);
      closePhones(id);
      if (!canAnswer()) phone.permissions.dropAll();
      return sendJson(res, 200, phoneStatus());
    }
    if (pathname === '/api/hook') {
      const event = await jsonBody(req);
      if (typeof event.session !== 'string' || typeof event.event !== 'string') throw fail(400, 'session and event are required');
      const isCurrent = Boolean(phone) && !event.external && manager.isCurrent(event.session, event.conversation);
      if (!manager.hook(event)) throw fail(404, 'unknown session');
      if (isCurrent && TURN_ENDS.has(event.event)) phone.permissions.dropAll(event.session);
      return sendJson(res, 200, { ok: true, ...(event.event === 'PermissionRequest' && isCurrent && canAnswer() && { asks: true }) });
    }
    if (pathname === '/api/permission') return askPhone(req, res);
    const permission = PERMISSION.exec(pathname);
    if (permission) {
      manager.answered(phone.permissions.answer(permission[1], await jsonBody(req)));
      return sendJson(res, 200, { ok: true });
    }
    const chat = SESSION_CHAT.exec(pathname);
    if (chat?.[2] === 'say') {
      await manager.say(chat[1], (await jsonBody(req)).text);
      return sendJson(res, 200, { ok: true });
    }
    if (chat?.[2] === 'read') {
      if (phone?.unread.read(chat[1], manager.list())) sendAll(sessionsMessage());
      return sendJson(res, 200, { ok: true });
    }
    const match = SESSION_PATH.exec(pathname);
    if (match) {
      const body = await jsonBody(req);
      const [, id, action] = match;
      if (action === 'resume') return sendJson(res, 200, await manager.resume(id, body));
      if (action === 'rename') await manager.rename(id, body.name);
      else if (action === 'park') manager.park(id, body.reason);
      else if (action === 'kill') await manager.kill(id, { restart: body.restart === true });
      else await manager[action](id);
      return sendJson(res, 200, { ok: true });
    }
    throw fail(404, 'not found');
  }

  const isAllowed = (req, pathname) => !pathname.startsWith('/api/') || OPEN_PATHS.has(pathname)
    || access.isKey(req.headers['x-foreman-key']) || (req.method === 'GET' && access.isSigned(req.url));

  // A phone gets its own page and little else: the key of this computer's page does nothing there, nor its key here.
  async function routePhone(req, res, pathname) {
    if (req.method === 'GET' && (PHONE_FILES.has(pathname) || Object.hasOwn(vendor, pathname))) {
      if (pathname === '/') return sendFile(res, path.join(publicDir, 'phone.html'));
      return route(req, res);
    }
    if (req.method === 'POST' && pathname === '/api/pair') return sendJson(res, 200, pair(await jsonBody(req)));
    const device = phone.devices.find(req.headers['x-foreman-key']);
    if (!device) return sendJson(res, 401, { error: 'this device is not paired with foreman' });
    if (!PHONE_ROUTES.test(`${req.method} ${pathname}`)) throw fail(404, 'not found');
    return route(req, res, device);
  }

  const phoneAddress = () => phone?.access.address() ?? null;

  server.on('request', async (req, res) => {
    // Shown inside another site's page, foreman could be clicked by someone who thinks they click that page.
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "frame-ancestors 'none'");
    const { pathname } = new URL(req.url, 'http://x');
    const verdict = checkRequest({ method: req.method, headers: req.headers, port: portOf(), bodyType: BODY_TYPES[pathname], phoneAddress: phoneAddress() });
    if (!verdict.ok) return sendJson(res, verdict.status, { error: verdict.reason });
    if (!verdict.remote && !isAllowed(req, pathname)) return sendJson(res, 401, { error: 'this browser is not connected to foreman; run foreman open' });
    try {
      return await (verdict.remote ? routePhone(req, res, pathname) : route(req, res));
    } catch (err) {
      if (!err.status) console.error(err);
      return sendJson(res, err.status ?? 500, { error: err.status ? err.message : 'internal error', session: err.session, worktree: err.worktree });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const verdict = checkRequest({ method: 'GET', headers: req.headers, port: portOf(), upgrade: true, phoneAddress: phoneAddress() });
    if (!verdict.ok || new URL(req.url, 'http://x').pathname !== '/ws') {
      socket.write(`HTTP/1.1 ${verdict.ok ? 404 : verdict.status} Refused\r\nConnection: close\r\n\r\n`);
      return socket.destroy();
    }
    return wss.handleUpgrade(req, socket, head, (ws) => onSocket(ws, verdict.remote));
  });

  const sessionsMessage = () => JSON.stringify({ type: 'sessions', sessions: sessionList() });
  const inboxMessage = () => JSON.stringify({ type: 'inbox', ...inbox.snapshot() });
  const permissionsMessage = () => JSON.stringify({ type: 'permissions', asks: phone.permissions.list() });
  const autoReviewMessage = (status) => JSON.stringify({ type: 'auto-review', ...status });

  // The pages that showed the key, each with the device it is on, or null for this computer.
  const unlocked = new Map();

  function sendTo(text, wants) {
    for (const [ws, device] of unlocked) if (wants(device) && ws.readyState === ws.OPEN) ws.send(text);
  }
  const sendAll = (text) => sendTo(text, () => true);
  // A phone is told of its sessions only.
  const sendHere = (text) => sendTo(text, (device) => device === null);
  const tellPhoneAccess = () => sendHere(JSON.stringify({ type: 'phone-access' }));

  // Those of one device, or all of them. What one still sends while it closes is not taken.
  function closePhones(id = null) {
    for (const [ws, device] of unlocked) {
      if (!device || (id !== null && device !== id)) continue;
      unlocked.delete(ws);
      ws.close(LOCKED, 'locked');
    }
  }

  // The size each terminal was last given, and who only watches it: the phone page shows it as it is, since fitting it to a
  // small screen would shrink it on the computer too.
  const sizes = new Map();
  const watchers = new Map();
  function sized(id, cols, rows) {
    sizes.set(id, { cols, rows });
    for (const [ws, ids] of watchers) if (ids.has(id) && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'size', id, cols, rows }));
  }

  // One pty-host connection per page: the host replays scrollback per attach, so a second page needs its own. A page
  // shows several terminals at once, so it attaches each and detaches the ones it stops showing.
  function onSocket(ws, remote) {
    let host;
    const attached = new Set();
    const out = (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
    ws.send(JSON.stringify({ type: 'hello', boot }));

    // A browser cannot put the key in a WebSocket's request, so it comes first, and until then only hello was said.
    function unlock({ type, key }) {
      const device = remote ? phone.access.isOn() && phone.devices.find(key)?.id : null;
      if (type !== 'key' || (remote ? !device : !access.isKey(key))) return ws.close(LOCKED, 'locked');
      unlocked.set(ws, device);
      if (phone) ws.send(permissionsMessage());
      ws.send(sessionsMessage());
      if (remote) return undefined;
      ws.send(inboxMessage());
      return ws.send(autoReviewMessage(autoReview.status()));
    }

    async function attach(id, watch) {
      if (!manager.list().some((s) => s.id === id)) return out({ type: 'problem', id, message: 'unknown session' });
      if (!host) {
        try {
          host = await openHost();
        } catch (err) {
          return out({ type: 'problem', id, message: `pty-host unavailable: ${err.message}` });
        }
        host.on('scrollback', ({ id: of, data, cols, rows }) => {
          if (!attached.has(of)) return;
          // A pty-host started before an update does not say its size.
          if (watchers.get(ws)?.has(of)) out({ type: 'size', id: of, ...(isDim(cols) && isDim(rows) ? { cols, rows } : sizes.get(of) ?? DEFAULT_SIZE) });
          out({ type: 'scrollback', id: of, data });
        });
        host.on('data', (m) => attached.has(m.id) && out({ type: 'data', ...m }));
        host.on('exit', (m) => attached.has(m.id) && out({ type: 'exit', id: m.id, code: m.code }));
        host.on('problem', (m) => attached.has(m.id) && out({ type: 'problem', ...m }));
      }
      // Attaching again replays the scrollback, which a page asks for when it shows the terminal afresh.
      if (attached.has(id)) host.detach(id);
      attached.add(id);
      if (watch) watchers.set(ws, new Set([...(watchers.get(ws) ?? []), id]));
      return host.attach(id);
    }

    function detach(id) {
      watchers.get(ws)?.delete(id);
      if (attached.delete(id)) host.detach(id);
    }

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!unlocked.has(ws)) unlock(msg ?? {});
      else if (msg.type === 'page') {
        // One on a phone must not take the notifications of this computer.
        if (!remote) page(ws, msg);
      }
      else if (msg.type === 'attach' && typeof msg.id === 'string') attach(msg.id, remote || msg.watch === true);
      else if (!attached.has(msg.id) || !host) return;
      else if (msg.type === 'detach') detach(msg.id);
      else if (msg.type === 'input' && typeof msg.data === 'string' && msg.data.length <= INPUT_MAX) host.input(msg.id, msg.data);
      else if (msg.type === 'resize' && isDim(msg.cols) && isDim(msg.rows) && !watchers.get(ws)?.has(msg.id)) {
        host.resize(msg.id, msg.cols, msg.rows);
        sized(msg.id, msg.cols, msg.rows);
      }
    });
    ws.on('close', () => {
      unlocked.delete(ws);
      pages.delete(ws);
      watchers.delete(ws);
      host?.close();
    });
  }

  // What each open page said it can do: show notifications itself, and when it was last in use.
  const pages = new Map();
  function page(ws, { canNotify, active }) {
    const known = pages.get(ws) ?? { canNotify: false, activeAt: 0 };
    pages.set(ws, { canNotify: canNotify === true, activeAt: active === true ? Date.now() : known.activeAt });
  }

  function tellPage(message) {
    const open = [...pages].filter(([ws, p]) => p.canNotify && ws.readyState === ws.OPEN);
    if (!open.length) return false;
    const [ws] = open.reduce((a, b) => (b[1].activeAt > a[1].activeAt ? b : a));
    ws.send(JSON.stringify(message));
    return true;
  }

  return {
    server,
    broadcastSessions: () => sendAll(sessionsMessage()),
    broadcastInbox: () => sendHere(inboxMessage()),
    broadcastAutoReview: (status) => sendHere(autoReviewMessage(status)),
    broadcastPhoneAccess: tellPhoneAccess,
    broadcastPermissions: () => sendAll(permissionsMessage()),
    broadcastSchedules: () => sendHere(JSON.stringify({ type: 'schedules' })),
    broadcastToast: ({ title, body, url, prs }) => sendHere(JSON.stringify({ type: 'toast', title, body, url, prs })),
    // A session that waits is told by one page, the one used last among those that can, so it shows as foreman and a
    // click opens it. False when no page can: then the system tells it, once.
    notifyInPage: ({ id, title, asks }) => tellPage({ type: 'notify', id, title, asks: asks ?? null }),
    // The same for something that is not about a session.
    noticeInPage: ({ title, body, url, prs }) => tellPage({ type: 'notice', title, body, url, prs }),
    close() {
      for (const ws of wss.clients) ws.terminate();
      server.close();
      server.closeAllConnections();
    },
  };
}
