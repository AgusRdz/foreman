import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installAgent, installWindows, launchAgent, loadAgent, serverCommand, startAgent, startScript, uninstallAgent, uninstallWindows, wslServerCommand } from '../src/autostart.js';

const command = serverCommand({ node: 'C:\\Program Files\\nodejs\\node.exe', script: 'C:\\dev\\my repo\\src\\server\\index.js' });
const LOGS = 'C:\\Users\\me\\.foreman';
const url = 'http://127.0.0.1:7430/';

const decode = (file) => {
  const bytes = fs.readFileSync(file);
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
  return bytes.subarray(2).toString('utf16le');
};
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `foreman-${name}-`));

function windows() {
  const root = tmp('as');
  const folders = Object.fromEntries(['startup', 'programs', 'desktop', 'local'].map((name) => {
    fs.mkdirSync(path.join(root, name));
    return [name, { win: `C:\\${name}`, dir: path.join(root, name) }];
  }));
  const icon = path.join(root, 'icon.ico');
  fs.writeFileSync(icon, 'icon');
  const made = [];
  const shortcut = async (file, spec) => { made.push([file, spec]); fs.writeFileSync(path.join(root, file.split('\\')[1], 'foreman.lnk'), ''); };
  const install = (more) => installWindows({ folders, command, logs: LOGS, url, icon, shortcut, ...more });
  return { root, folders, made, install };
}

test('the script runs the server hidden, with its output appended to the logs, and quotes paths with spaces', () => {
  const run = startScript(command, LOGS).split('\r\n')[1];
  const line = /^shell\.Run "(.*)", 0, False$/.exec(run)[1].replaceAll('""', '"');
  assert.equal(line, 'cmd /c ""C:\\Program Files\\nodejs\\node.exe" "C:\\dev\\my repo\\src\\server\\index.js" >>"C:\\Users\\me\\.foreman\\server.out.log" 2>>"C:\\Users\\me\\.foreman\\server.err.log""');
});

test('on Windows it installs the startup script and a Start menu shortcut with the icon, and the desktop one only when asked', async () => {
  const { folders, made, install } = windows();
  const spec = { script: 'C:\\local\\foreman\\open.vbs', icon: 'C:\\local\\foreman\\foreman.ico' };
  await install({ desktop: true });
  assert.deepEqual(made, [['C:\\programs\\foreman.lnk', spec], ['C:\\desktop\\foreman.lnk', spec]]);
  assert.equal(decode(path.join(folders.startup.dir, 'foreman.vbs')), startScript(command, LOGS));
  assert.match(decode(path.join(folders.local.dir, 'foreman', 'open.vbs')), /shell\.Run "http:\/\/127\.0\.0\.1:7430\/"/);
  assert.equal(fs.readFileSync(path.join(folders.local.dir, 'foreman', 'foreman.ico'), 'utf8'), 'icon');
  await install();
  assert.deepEqual(fs.readdirSync(folders.desktop.dir), []);
});

test('uninstall removes only foreman\'s files, and says so when there was nothing to remove', async () => {
  const { folders, install } = windows();
  fs.writeFileSync(path.join(folders.startup.dir, 'other.lnk'), 'keep');
  await install({ desktop: true });
  assert.equal(uninstallWindows({ folders }).length, 5);
  assert.deepEqual(fs.readdirSync(folders.startup.dir), ['other.lnk']);
  assert.deepEqual(uninstallWindows({ folders }), []);
});

test('from WSL Windows starts the server inside the distro, with the Linux folders of PATH and System32', () => {
  assert.equal(
    wslServerCommand({ node: '/home/me/node', script: '/home/me/foreman/src/server/index.js', distro: 'Ubuntu', path: '/home/me/bin:/mnt/c/Program Files/nodejs:/mnt/c/Windows/System32:/usr/bin' }),
    '"wsl.exe" "-d" "Ubuntu" "--cd" "/" "--exec" "/usr/bin/env" "PATH=/home/me/bin:/mnt/c/Windows/System32:/usr/bin" "/home/me/node" "/home/me/foreman/src/server/index.js"',
  );
});

test('on macOS it is one launch agent, with this shell\'s PATH, and uninstall removes it', () => {
  const dir = path.join(tmp('as-mac'), 'LaunchAgents');
  const spec = { node: '/opt/node', script: '/dev/a & b/index.js', home: tmp('as-home'), path: '/opt/bin:/usr/bin' };
  const [file] = installAgent({ dir, ...spec });
  assert.equal(fs.readFileSync(file, 'utf8'), launchAgent(spec));
  assert.match(launchAgent(spec), /<string>\/dev\/a &amp; b\/index\.js<\/string>/);
  assert.match(launchAgent(spec), /<key>PATH<\/key><string>\/opt\/bin:\/usr\/bin<\/string>/);
  assert.match(launchAgent(spec), /<key>KeepAlive<\/key><dict><key>SuccessfulExit<\/key><false\/><\/dict>/);
  assert.deepEqual(uninstallAgent({ dir }), [file]);
  assert.deepEqual(uninstallAgent({ dir }), []);
});

test('loading the launch agent takes out any loaded one first, then starts it in the user\'s session', async () => {
  const calls = [];
  const launchctl = async (file, args) => { calls.push([file, ...args]); if (args[0] === 'bootout') throw new Error('not loaded'); };
  await loadAgent('/Users/me/Library/LaunchAgents/foreman.server.plist', { launchctl, uid: 501 });
  assert.deepEqual(calls, [
    ['launchctl', 'bootout', 'gui/501/foreman.server'],
    ['launchctl', 'bootstrap', 'gui/501', '/Users/me/Library/LaunchAgents/foreman.server.plist'],
  ]);
});

test('after an update the server starts through its launch agent: kickstart, else loading it, else not at all', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-agent-'));
  const calls = [];
  const ok = async (cmd, args) => { calls.push(args.join(' ')); };
  assert.equal(await startAgent({ dir, launchctl: ok, uid: 501 }), false, 'no agent installed');
  fs.writeFileSync(path.join(dir, 'foreman.server.plist'), '<plist/>');
  assert.equal(await startAgent({ dir, launchctl: ok, uid: 501 }), true);
  assert.deepEqual(calls, ['kickstart -k gui/501/foreman.server']);
  calls.length = 0;
  const unloaded = async (cmd, args) => { calls.push(args[0]); if (args[0] === 'kickstart') throw new Error('not loaded'); };
  assert.equal(await startAgent({ dir, launchctl: unloaded, uid: 501 }), true);
  assert.deepEqual(calls, ['kickstart', 'bootout', 'bootstrap']);
  assert.equal(await startAgent({ dir, launchctl: async () => { throw new Error('no launchd'); }, uid: 501 }), false);
});
