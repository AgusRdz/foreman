import { execFile } from 'node:child_process';
import { isWsl } from '../wsl.js';
import { resolveExecutable } from './resolve.js';

const TITLE_MAX = 80;
const BODY_MAX = 120;

// The text reaches each program as an argument or a variable, never as part of a script.
const MAC = ['on run argv', 'display notification (item 2 of argv) with title (item 1 of argv)', 'end run'].flatMap((line) => ['-e', line]);

const WINDOWS = `
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$title, $body, $url = $env:FOREMAN_TOAST_TITLE, $env:FOREMAN_TOAST_BODY, $env:FOREMAN_TOAST_URL | ForEach-Object { [Security.SecurityElement]::Escape($_) }
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast activationType='protocol' launch='$url'><visual><binding template='ToastGeneric'><text>$title</text><text>$body</text></binding></visual></toast>")
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show((New-Object Windows.UI.Notifications.ToastNotification $xml))
`;

// Under WSL the notification is a Windows one, and only the variables WSLENV names cross over.
export function notifyCommand({ title, body, url }, platform, wsl = false) {
  if (platform === 'darwin') return { name: 'osascript', args: [...MAC, '--', title, body] };
  if (platform === 'win32' || wsl) {
    return {
      name: wsl ? 'powershell.exe' : 'powershell',
      args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(WINDOWS, 'utf16le').toString('base64')],
      env: { FOREMAN_TOAST_TITLE: title, FOREMAN_TOAST_BODY: body, FOREMAN_TOAST_URL: url, ...(wsl && { WSLENV: [process.env.WSLENV, 'FOREMAN_TOAST_TITLE', 'FOREMAN_TOAST_BODY', 'FOREMAN_TOAST_URL'].filter(Boolean).join(':') }) },
    };
  }
  return { name: 'notify-send', args: ['--', title, body] };
}

// The server raises these, not the page, so one shows with no page open. A system that cannot show one is left quiet:
// the session list still says who waits.
// On macOS it goes through foreman's own notifier applet when it can be built, so it says foreman and a click opens the
// session, and through osascript otherwise.
export function createNotifier({ port, isOn, platform = process.platform, wsl = isWsl(), resolve = resolveExecutable, run = execFile, mac = null }) {
  return {
    waiting(session) {
      this.show({
        title: `${session.title.slice(0, TITLE_MAX)} needs you`,
        body: (session.asks ?? 'It waits for your answer in the terminal.').slice(0, BODY_MAX),
        url: `http://127.0.0.1:${port}/#session=${session.id}`,
      });
    },
    // One about no session: a click opens its link, or foreman.
    tell({ title, body, url = `http://127.0.0.1:${port}/` }) {
      this.show({ title: title.slice(0, TITLE_MAX), body: body.slice(0, BODY_MAX), url });
    },
    show(message) {
      if (!isOn()) return;
      if (platform === 'darwin' && mac) {
        mac.notify(message).catch(() => this.plain(message));
        return;
      }
      this.plain(message);
    },
    plain(message) {
      const { name, args, env } = notifyCommand(message, platform, wsl);
      const file = resolve(name);
      if (file) run(file, args, { windowsHide: true, timeout: 15_000, env: { ...process.env, ...env } }, () => {});
    },
  };
}
