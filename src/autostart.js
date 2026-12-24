import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { isWindowsDir, isWsl } from './wsl.js';

const run = promisify(execFile);
const LABEL = 'foreman.server';
const FOLDERS = { startup: 'Startup', programs: 'Programs', desktop: 'DesktopDirectory', local: 'LocalApplicationData' };

const powershell = (script, env = {}) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`, 'utf16le').toString('base64')], {
  windowsHide: true, env: { ...process.env, ...env, WSLENV: [process.env.WSLENV, ...Object.keys(env)].filter(Boolean).join(':') },
});

// Windows says where its folders are, since the desktop may live in OneDrive. From WSL each one has two paths: win is
// what goes inside a script or a shortcut, dir is where this process writes.
export async function windowsFolders({ wsl = isWsl() } = {}) {
  const { stdout } = await powershell(Object.values(FOLDERS).map((f) => `[Environment]::GetFolderPath('${f}')`).join('; '));
  const found = stdout.split(/\r?\n/).filter(Boolean);
  const entries = await Promise.all(Object.keys(FOLDERS).map(async (name, i) => [name, { win: found[i], dir: wsl ? (await run('wslpath', ['-u', found[i]])).stdout.trim() : found[i] }]));
  return Object.fromEntries(entries);
}

const quoted = (args) => args.map((a) => `"${a}"`).join(' ');

// The Linux folders of this shell's PATH go along: a program started by Windows does not read the shell's profile. Of the
// Windows ones only System32, for notifications.
export const wslServerCommand = ({ node, script, distro, path: list }) => quoted(['wsl.exe', '-d', distro, '--cd', '/', '--exec', '/usr/bin/env',
  `PATH=${list.split(':').filter((d) => !isWindowsDir(d) || /\/system32/i.test(d)).join(':')}`, node, script]);
export const serverCommand = ({ node, script }) => quoted([node, script]);

// A VBScript string doubles its quotes. The command is wrapped in one more pair because cmd /c strips the outer quotes of a
// line that starts with one, which would otherwise break a quoted path with a space.
const startLine = (command, logs) => {
  const line = `cmd /c "${command} >>"${path.win32.join(logs, 'server.out.log')}" 2>>"${path.win32.join(logs, 'server.err.log')}""`;
  return `shell.Run "${line.replaceAll('"', '""')}", 0, False`;
};

export const startScript = (command, logs) => ['Set shell = CreateObject("WScript.Shell")', startLine(command, logs), ''].join('\r\n');

// What the shortcuts run: starts the server unless it already answers, waits for it and opens the page.
export const openScript = (command, logs, url) => [
  'Set shell = CreateObject("WScript.Shell")',
  'Function Answers()',
  '  On Error Resume Next',
  '  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")',
  '  http.setTimeouts 1000, 1000, 1000, 1000',
  `  http.open "GET", "${url}", False`,
  '  http.send',
  '  Answers = (Err.Number = 0)',
  'End Function',
  'If Not Answers() Then',
  `  ${startLine(command, logs)}`,
  '  For i = 1 To 30',
  '    WScript.Sleep 500',
  '    If Answers() Then Exit For',
  '  Next',
  'End If',
  `shell.Run "${url}"`,
  '',
].join('\r\n');

// UTF-16 with a byte-order mark is how wscript reads a script whose paths hold characters outside the ANSI page.
const encode = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

const saveShortcut = (file, { script, icon }) => powershell(
  "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:FOREMAN_LNK); $s.TargetPath = \"$env:SystemRoot\\System32\\wscript.exe\"; $s.Arguments = '\"' + $env:FOREMAN_OPEN + '\"'; $s.IconLocation = $env:FOREMAN_ICON; $s.Save()",
  { FOREMAN_LNK: file, FOREMAN_OPEN: script, FOREMAN_ICON: icon });

const windowsFiles = ({ startup, programs, desktop, local }) => ({
  start: path.join(startup.dir, 'foreman.vbs'),
  shortcuts: { programs: path.join(programs.dir, 'foreman.lnk'), desktop: path.join(desktop.dir, 'foreman.lnk') },
  own: path.join(local.dir, 'foreman'),
});

export async function installWindows({ folders, command, logs, url, icon, desktop = false, shortcut = saveShortcut }) {
  const files = windowsFiles(folders);
  const own = path.win32.join(folders.local.win, 'foreman');
  for (const dir of [files.own, path.dirname(files.start)]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(files.start, encode(startScript(command, logs ?? own)));
  fs.writeFileSync(path.join(files.own, 'open.vbs'), encode(openScript(command, logs ?? own, url)));
  fs.copyFileSync(icon, path.join(files.own, 'foreman.ico'));
  const wanted = desktop ? ['programs', 'desktop'] : ['programs'];
  for (const name of wanted) await shortcut(path.win32.join(folders[name].win, 'foreman.lnk'), { script: path.win32.join(own, 'open.vbs'), icon: path.win32.join(own, 'foreman.ico') });
  if (!desktop) fs.rmSync(files.shortcuts.desktop, { force: true });
  return [files.start, ...wanted.map((name) => files.shortcuts[name])];
}

export function uninstallWindows({ folders }) {
  const files = windowsFiles(folders);
  const all = [files.start, ...Object.values(files.shortcuts), path.join(files.own, 'open.vbs'), path.join(files.own, 'foreman.ico')].filter((f) => fs.existsSync(f));
  for (const file of all) fs.rmSync(file);
  return all;
}

const agentsDir = () => path.join(os.homedir(), 'Library', 'LaunchAgents');
const agentFile = (dir) => path.join(dir, `${LABEL}.plist`);
const xml = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

// launchd starts it with a bare PATH, so this shell's goes along: claude, gh and glab are looked up there. It starts the
// server again when it ends in failure; foreman stop ends it cleanly, and then it stays stopped.
export const launchAgent = ({ node, script, home, path: list }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(script)}</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(list)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>${xml(path.join(home, 'server.out.log'))}</string>
  <key>StandardErrorPath</key><string>${xml(path.join(home, 'server.err.log'))}</string>
</dict>
</plist>
`;

export function installAgent({ dir = agentsDir(), home, ...spec }) {
  for (const folder of [dir, home]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(agentFile(dir), launchAgent({ home, ...spec }));
  return [agentFile(dir)];
}

// launchd reads a new agent at the next logon. Loading it now starts the server at once, and loading it again, after
// taking the old one out, picks up a changed one; a server it starts while one runs ends quietly.
export async function loadAgent(file, { launchctl = run, uid = process.getuid() } = {}) {
  await launchctl('launchctl', ['bootout', `gui/${uid}/${LABEL}`]).catch(() => {});
  await launchctl('launchctl', ['bootstrap', `gui/${uid}`, file]);
}

// Starts the server through its launch agent, when there is one, so launchd keeps watching it: kickstart when the job is
// loaded, which it stays after a clean stop, else loading it. -k replaces an instance launchd still counts as running:
// the server just stopped may not have exited yet, and a plain kickstart would then do nothing. False when there is no
// agent, or launchd would not.
export async function startAgent({ dir = agentsDir(), launchctl = run, uid = process.getuid?.() } = {}) {
  const file = agentFile(dir);
  if (!fs.existsSync(file)) return false;
  try {
    await launchctl('launchctl', ['kickstart', '-k', `gui/${uid}/${LABEL}`]);
    return true;
  } catch {
    try {
      await loadAgent(file, { launchctl, uid });
      return true;
    } catch {
      return false;
    }
  }
}

export function uninstallAgent({ dir = agentsDir() } = {}) {
  const file = agentFile(dir);
  if (!fs.existsSync(file)) return [];
  fs.rmSync(file);
  return [file];
}

export async function autostartState({ platform = process.platform, wsl = isWsl() } = {}) {
  if (platform === 'darwin') return { supported: true, installed: fs.existsSync(agentFile(agentsDir())) };
  if (platform !== 'win32' && !wsl) return { supported: false, installed: false };
  try {
    return { supported: true, installed: fs.existsSync(windowsFiles(await windowsFolders({ wsl })).start) };
  } catch {
    return { supported: false, installed: false };
  }
}
