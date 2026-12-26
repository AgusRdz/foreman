# Getting started

## What you need

- [Claude Code](https://docs.claude.com/en/docs/claude-code), with `claude` on your `PATH`.
- Optional, for the [Inbox](Inbox.md): the [GitHub CLI](https://cli.github.com/) (`gh`) and the
  [GitLab CLI](https://gitlab.com/gitlab-org/cli) (`glab`), logged in.
- macOS, Windows, Linux or WSL.

The release has Node built in. Node 22 or newer is needed only to run foreman from a checkout of its repository.

foreman runs on the same machine as `claude`, not in a container: it starts each session in a terminal of its own and
receives Claude Code's hooks from every session on the machine.

## Install

### macOS and Linux

```sh
curl -fsSL https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.sh | sh
```

The script:

1. picks the release for your system and processor, downloads it with its `SHA256SUMS`, and stops if the archive does not
   match its hash;
2. when `gh` is logged in, also checks the archive's attestation, which says it was built by this repository's release
   workflow ([Security and privacy](Security-and-privacy.md));
3. unpacks it in `~/.foreman/bin`;
4. adds foreman's hooks to `~/.claude/settings.json`, keeping the old file as `settings.json.bak`;
5. sets up [autostart](#autostart) where there is one (macOS, WSL, and Linux with systemd), which also starts foreman
   right away; elsewhere, starts it;
6. opens `http://127.0.0.1:7430` in your browser (`FOREMAN_NO_OPEN=1` skips it), where **Install app** puts foreman in
   a window of its own.
 If foreman is already installed, the script says so and points to `foreman update`.

### Windows

In PowerShell:

```powershell
irm https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.ps1 | iex
```

The script does what the macOS and Linux one does: it downloads the latest release with its `SHA256SUMS` and stops if
the archive does not match its hash, checks the attestation when `gh` is logged in, unpacks it in
`%USERPROFILE%\.foreman\bin`, adds foreman's hooks, sets up autostart, starts foreman and opens it in the browser. It
ends by showing how to add that folder to your `PATH`.

By hand: download `foreman-win32-x64.tar.gz` and `SHA256SUMS` from the
[latest release](https://github.com/AgusRdz/foreman/releases/latest), compare the archive's hash
(`Get-FileHash foreman-win32-x64.tar.gz`) with its line in `SHA256SUMS`, then:

```powershell
mkdir "$env:USERPROFILE\.foreman\bin"
tar -xzf foreman-win32-x64.tar.gz -C "$env:USERPROFILE\.foreman\bin" --strip-components=1
& "$env:USERPROFILE\.foreman\bin\foreman.exe" install-hooks
& "$env:USERPROFILE\.foreman\bin\foreman.exe" install-autostart
& "$env:USERPROFILE\.foreman\bin\foreman.exe" start
```

### With Homebrew or Scoop

This repository is also a Homebrew tap and a Scoop bucket, updated with each release.

```sh
# macOS and Linux
brew tap agusrdz/foreman https://github.com/AgusRdz/foreman
brew install agusrdz/foreman/foreman
```

```powershell
# Windows
scoop bucket add foreman https://github.com/AgusRdz/foreman
scoop install foreman/foreman
```

Then `foreman install-hooks` and `foreman install-autostart`. Use the full name `agusrdz/foreman/foreman` with
Homebrew: its own `foreman` is a different tool, which also installs a `foreman` command, so the two cannot be linked at
once. The package manager updates foreman (`brew upgrade agusrdz/foreman/foreman`, `scoop update foreman`): `foreman
update` and the page's **Update now** say so instead of replacing its files. Hooks and autostart point at the path that
outlives an upgrade, Homebrew's `opt/foreman` and Scoop's `current`.

### If your system blocks foreman

foreman is not signed by Apple or Microsoft ([why](Security-and-privacy.md#unsigned-by-apple-and-microsoft)). With the
install script, `foreman update` or **Update now** there is nothing to do. When you downloaded the archive with a
browser, the system marks it, and asks before running it. First [check the archive](Security-and-privacy.md#checking-a-release-by-hand),
then:

**macOS** says *"foreman" cannot be opened because Apple cannot check it for malicious software*, or *Apple could not
verify "foreman" is free of malware*. Clear the browser's mark from the whole folder, which also covers the terminal
library inside it:

```sh
xattr -dr com.apple.quarantine ~/.foreman/bin
```

The other way is System Settings, Privacy & Security, **Open Anyway** under the message about foreman, then **Open** in
the dialog; macOS may ask again for files inside the folder, which the command above avoids.

**Windows** shows *Windows protected your PC* (SmartScreen). Either choose **More info**, then **Run anyway**, or clear
the mark from every file before the first run, in PowerShell:

```powershell
Get-ChildItem -Recurse "$env:USERPROFILE\.foreman\bin" | Unblock-File
```

### WSL

Install `claude`, and `gh` or `glab` if you use them, inside the distro, then foreman with the install script above,
also inside the distro. Open `http://localhost:7430` in the Windows browser.

- Programs are looked up only in the Linux folders of `PATH`, so a tool installed only on Windows counts as missing.
- Notifications are Windows ones, sent through `powershell.exe`, which needs WSL interop (on by default).
- A foreman on Windows and one in WSL are separate and want the same port: stop one before starting the other.

### From a checkout

With Node 22 or newer:

```sh
git clone https://github.com/AgusRdz/foreman && cd foreman
npm install
npm run install-hooks
npm start
```

Every [command](Commands.md) is an npm script there (`npm run doctor`, `npm run stop -- --all`). A checkout updates
with `git pull` and `npm install`. To develop foreman without Node on your machine, see [Development](Development.md).

## First run

Open `http://127.0.0.1:7430`. The first time in each browser, press **Unlock** ([why](Security-and-privacy.md#local-only)). A short tour points at each part of the page; run it again from the palette (`Alt+K`,
**Show the tour**). A later version that adds steps shows only the new ones, once.

1. If the header says **Hooks not installed**, click it and press **Install hooks**, or run `foreman install-hooks`.
   Without the hooks foreman cannot tell what a session does. After an update that listens to more events it says
   **Hooks need an update**, fixed the same way.
2. In Settings, Repositories (`Alt+,`), add the folder where you keep your clones.
3. Press **+** (`Alt+N`), pick a repository and **Launch**.

`foreman doctor` prints a checklist of all of the above.

## The app window

Install the page as an app to have foreman in a window of its own, with its icon in the Dock or the taskbar: in Chrome,
Edge or Brave, **Install foreman** in the address bar or the menu; in Safari, **File, Add to Dock**. See
[The app](The-app.md) for the icon badge and for what it shows while the server is stopped.

## Autostart

```sh
foreman install-autostart     # starts the server now on macOS, and at every logon
foreman uninstall-autostart   # removes it
```

- **macOS**: a launch agent, `~/Library/LaunchAgents/foreman.server.plist`. It starts the server at logon and again if
  it stops on a failure. `foreman stop` stops it for good until the next logon.
- **Windows**: `foreman.vbs` in your Startup folder, which starts the server hidden, and **foreman** in the Start menu,
  with its icon, which starts the server if needed and opens the page. `--desktop` adds the same shortcut to the
  desktop.
- **WSL**: the same as Windows; Windows starts the server inside the distro.
- **Linux**: a systemd user service, `~/.config/systemd/user/foreman.service`, which starts the server when you log in
  and again if it stops on a failure; `foreman stop` stops it until the next login. It needs systemd with a user
  session (`systemctl --user` works); without one, add `foreman start` to your session's startup. To keep it running
  while you are logged out, `loginctl enable-linger`.

The server's output goes to `server.out.log` and `server.err.log` in `~/.foreman` (in `%LOCALAPPDATA%\foreman` from WSL),
and they are not rotated. Autostart holds the path of the foreman executable, the port and, on macOS and WSL, your
shell's `PATH`: install it again after changing any of them.

## Updating

Installed with Homebrew or Scoop, foreman is updated by them; what follows is for the install scripts.

foreman tells you when a new release is out, in its header, and **Update now** installs it ([The app](The-app.md#updates)).
From a terminal:

```sh
foreman update          # installs the latest release, then starts the server again if it was running
foreman update --check  # only says whether there is a newer one
```

`foreman update` refuses a release whose `SHA256SUMS` is not signed by foreman's release key, or whose archive does not
match it, and changes nothing then. Your sessions keep running through an update: the pty-host that holds them keeps the
earlier version until `foreman stop --all`. An open app window reloads by itself on the new version.

After an update from 0.9.32 or earlier, the page asks each browser once to be unlocked: press **Unlock**
([why](Security-and-privacy.md#local-only)).

## Uninstalling

```sh
foreman stop --all
foreman uninstall-autostart
```

Then take foreman's entries out of `~/.claude/settings.json` (they run `~/.foreman/bin/foreman hook`; the `.bak` copy
is the file from before `install-hooks`), and delete `~/.foreman`, which holds the release and all of foreman's state.
