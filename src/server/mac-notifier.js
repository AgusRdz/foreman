import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const VERSION = '2';
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
// Where Chromium browsers put the apps installed from a page.
const APP_FOLDERS = ['Chrome Apps.localized', 'Edge Apps.localized', 'Brave Browser Apps.localized', 'Chromium Apps.localized'];

// foreman's notifier for macOS: a small app, compiled on this Mac with the Command Line Tools' swiftc, so macOS shows
// foreman's notifications as foreman's, asks once for permission in foreman's name, and hands a click back to foreman.
// It is built here, not shipped, so no download marks it and Gatekeeper has nothing to ask. Started with a title, a
// body, a link and the foreman app installed from the browser (or nothing), it posts one notification and quits;
// started by a click on one, it opens the link in that app, or in the browser, and quits.
export const NOTIFIER_SWIFT = `import Cocoa
import UserNotifications

final class Notifier: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  var clicked = false

  func applicationWillFinishLaunching(_ note: Notification) {
    UNUserNotificationCenter.current().delegate = self
  }

  func applicationDidFinishLaunching(_ note: Notification) {
    let args = Array(CommandLine.arguments.dropFirst())
    guard args.count >= 3 else {
      DispatchQueue.main.asyncAfter(deadline: .now() + 5) { if !self.clicked { NSApp.terminate(nil) } }
      return
    }
    let center = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
      guard granted else { DispatchQueue.main.async { NSApp.terminate(nil) }; return }
      let content = UNMutableNotificationContent()
      content.title = args[0]
      content.body = args[1]
      content.sound = .default
      content.userInfo = ["url": args[2], "app": args.count > 3 ? args[3] : ""]
      let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
      center.add(request) { _ in DispatchQueue.main.asyncAfter(deadline: .now() + 1) { NSApp.terminate(nil) } }
    }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    clicked = true
    let info = response.notification.request.content.userInfo
    if let link = info["url"] as? String, let url = URL(string: link) {
      let app = info["app"] as? String ?? ""
      if !app.isEmpty, FileManager.default.fileExists(atPath: app) {
        NSWorkspace.shared.open([url], withApplicationAt: URL(fileURLWithPath: app), configuration: NSWorkspace.OpenConfiguration()) { _, error in
          if error != nil { NSWorkspace.shared.open(url) }
        }
      } else {
        NSWorkspace.shared.open(url)
      }
    }
    done()
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { NSApp.terminate(nil) }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
    done([.banner, .sound])
  }
}

let app = NSApplication.shared
let notifier = Notifier()
app.delegate = notifier
app.setActivationPolicy(.prohibited)
app.run()
`;

export const notifierPlist = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>dev.foreman.notifier</string>
  <key>CFBundleName</key><string>foreman</string>
  <key>CFBundleDisplayName</key><string>foreman</string>
  <key>CFBundleExecutable</key><string>foreman-notifier</string>
  <key>CFBundleIconFile</key><string>foreman</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSUIElement</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
</dict>
</plist>
`;

const oneLine = (text) => String(text).replace(/[\r\n]+/g, ' ').trim();

export function createMacNotifier({ home, icon, origin, appsDir = path.join(os.homedir(), 'Applications'), run = promisify(execFile), files = fs }) {
  const dir = path.join(home, 'notifier');
  const app = path.join(dir, 'foreman.app');
  const marker = path.join(dir, 'version');
  let building = null;

  async function build() {
    files.rmSync(app, { recursive: true, force: true });
    const contents = path.join(app, 'Contents');
    files.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
    files.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
    const source = path.join(dir, 'notifier.swift');
    files.writeFileSync(source, NOTIFIER_SWIFT);
    files.writeFileSync(path.join(contents, 'Info.plist'), notifierPlist());
    await run('xcrun', ['swiftc', '-O', '-o', path.join(contents, 'MacOS', 'foreman-notifier'), source], { timeout: 180_000 });
    if (icon && files.existsSync(icon)) await run('sips', ['-s', 'format', 'icns', icon, '--out', path.join(contents, 'Resources', 'foreman.icns')]);
    await run('codesign', ['--force', '--sign', '-', app]);
    // Registered, macOS knows it as an app it may ask notification permission for.
    await run(LSREGISTER, ['-f', app]);
    files.writeFileSync(marker, VERSION);
  }

  const ready = () => {
    const current = files.existsSync(path.join(app, 'Contents', 'MacOS', 'foreman-notifier')) && files.existsSync(marker) && files.readFileSync(marker, 'utf8') === VERSION;
    if (current) return Promise.resolve();
    building ??= build().finally(() => { building = null; });
    return building;
  };

  // The foreman app installed from a Chromium browser, found by the address it opens.
  async function installedApp() {
    for (const folder of APP_FOLDERS) {
      let names = [];
      try {
        names = files.readdirSync(path.join(appsDir, folder)).filter((n) => n.endsWith('.app'));
      } catch {
        continue;
      }
      for (const name of names) {
        const candidate = path.join(appsDir, folder, name);
        try {
          const { stdout } = await run('plutil', ['-extract', 'CrAppModeShortcutURL', 'raw', '-o', '-', path.join(candidate, 'Contents', 'Info.plist')]);
          if (String(stdout).trim().startsWith(origin)) return candidate;
        } catch {
          // not an app with an address
        }
      }
    }
    return '';
  }

  return {
    app,
    ready,
    installedApp,
    async notify({ title, body, url }) {
      await ready();
      const installed = await installedApp();
      // Any other link belongs in the browser.
      await run('open', ['-n', '-g', app, '--args', oneLine(title), oneLine(body), oneLine(url), url.startsWith(origin) ? installed : '']);
    },
  };
}
