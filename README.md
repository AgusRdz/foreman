<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo-light.svg" alt="" width="96">
</picture>

# foreman

A local workspace for running and supervising parallel Claude Code sessions. Start sessions from your GitHub and GitLab
work, watch every terminal in one place, see how full each session's context is, run sessions on a schedule, and let it
review the pull requests waiting on you.

It runs on your machine only, on `127.0.0.1`, under your own `claude`, `gh` and `glab` logins. Nothing is uploaded.

The [wiki](docs/wiki/Home.md) covers each part in more depth: getting started, sessions, desktops, the Inbox, the app,
notifications, themes and fonts, every setting, security and development.

## Requirements

- [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on `PATH`)
- Optional: [GitHub CLI](https://cli.github.com/) (`gh`) and [GitLab CLI](https://gitlab.com/gitlab-org/cli) (`glab`),
  logged in, for the Inbox
- Windows, macOS, Linux or [WSL](#wsl). [Autostart](#autostart) covers all but plain Linux.
- Node.js 22 or newer only to run it from a checkout: the release has Node built in.

foreman runs on the same machine as `claude`, not in a container: it starts each session and receives its hooks.

## Install and run

On macOS or Linux, one command installs the latest release in `~/.foreman/bin`, after checking its SHA-256, and leaves
it ready: foreman's hooks in Claude Code's settings (the old file kept as `settings.json.bak`) and the server running.
On macOS (and in WSL) it also sets up [autostart](#autostart), so foreman starts again at every logon:

```sh
curl -fsSL https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.sh | sh
```

On Windows, download `foreman-win32-x64.tar.gz` and `SHA256SUMS` from the
[latest release](https://github.com/AgusRdz/foreman/releases/latest), check the hash with
`Get-FileHash foreman-win32-x64.tar.gz`, and unpack it in `%USERPROFILE%\.foreman\bin` with
`tar -xzf foreman-win32-x64.tar.gz -C "$env:USERPROFILE\.foreman\bin" --strip-components=1`.

On Windows, and to do any of it by hand, with `~/.foreman/bin` on your `PATH` or by its full path:

```sh
foreman install-hooks   # adds foreman's hooks to ~/.claude/settings.json (backup: settings.json.bak)
foreman start           # http://127.0.0.1:7430 by default
foreman doctor          # checks that everything above is in place
foreman stop            # stops the server; --all also stops the pty-host and ends its sessions
foreman update          # installs the latest release, checking its SHA-256; --check only tells
```

Each release carries `SHA256SUMS`, signed with foreman's release key (`SHA256SUMS.sig`, Ed25519), and a GitHub
attestation of each archive that says it was built by this repository's release workflow. `foreman update` refuses a
release whose `SHA256SUMS` is not signed by that key, or whose archive does not match it. The install script checks the
SHA-256, and the attestation when `gh` is logged in. To check an archive by hand:

```sh
gh attestation verify foreman-darwin-arm64.tar.gz --repo AgusRdz/foreman
```

`foreman help` lists every command. From a checkout with Node, the same commands are npm scripts: `npm install`, then
`npm run install-hooks`, `npm start`, `npm run doctor`, and so on (`npm run stop -- --all`). A checkout updates with
`git pull` and `npm install`, not `foreman update`.

To have foreman in a window of its own, with its icon in the Dock or the taskbar and no browser around it, install the
page as an app: in Chrome, Edge or Brave, **Install foreman** in the address bar or the menu; in Safari, **File, Add to
Dock**. The app is the page at that address: while the server is stopped it shows that foreman is not running and how
to start it, and it comes back on its own when the server does, loading again if the server is a newer one, after
`foreman update` for instance. Changing the port means installing it again from the new address. In its own window
the `Alt` shortcuts no longer meet the browser's, and its icon shows how many sessions wait for you while the window
is open, even minimized.

Open the address in a browser. The session list is always on the left; the area beside it shows the **Inbox** (your pull
and merge requests, and what is shown when no session is selected), the selected **session**, or **Settings**. The header
holds the sidebar toggle, how many sessions are waiting or working, the usage meter, and the Inbox, Settings and New session
buttons.

| Shortcut | Does |
| - | - |
| `Alt+1` to `Alt+9` | select the session listed in that position |
| `Alt+I` / `Alt+,` | Inbox / Settings |
| `Alt+M` | the desktop: sessions side by side |
| `Ctrl+Alt+1` to `Ctrl+Alt+9` | go to the desktop in that position (not with AltGr) |
| `Alt+N` | New session |
| `Alt+K` | the command palette |
| `Alt+J` | select the next session waiting for you |
| `Shift+Enter` | in the terminal, a line break instead of sending the prompt |
| `Alt+S` | collapse or expand the sidebar |
| `F2` | on a card in the sidebar or a desktop's tab, rename it |
| `/` | in the Inbox, focus the filter box |
| `j` / `k`, `Enter`, `o` | in the Inbox, move, run the first action (or show its session), open in the browser |
| `s` / `r` | in the Inbox, snooze a review request, refresh |

The port is `FOREMAN_PORT` if set, else `port` (1024-65535) in `~/.foreman/config.json`, else 7430.

Sessions run in a separate pty-host process, so they survive a server restart, `foreman stop` and `foreman update`.

## Sessions

Each session is a real `claude` process in its own terminal. Its card in the sidebar shows a dot for its state (starting,
working, waiting for you, idle, ended), a title, the repository folder, how long since its last activity, and how full its
context window is; hover the percentage for the tokens read or written fresh, written to and read from the cache. The chips
above the list filter by how the session was started (plain, or by an action). Live sessions come first, in the order they
were opened, so a session keeps its place and its `Alt` number; ended ones follow under "Ended".

Live sessions in the same repository sit together, where the oldest of them is, under a heading with the repository's
name, how many there are, and the dot of the one that most needs you (waiting, then working). Its worktrees count as the
repository, and so does a folder inside it for a session started outside foreman. Click the heading to fold the group;
this browser remembers it, and a folded group still opens for the session selected in it. A repository with one live
session has no heading. `Alt+1` to `Alt+9` and `Alt+J` follow this order, folded or not.

Selecting a card shows its name with **Rename** (saved as the session's name, up to 80 characters), **Restart** (stops
and resumes it) and **Kill**, which both ask first, or **Resume** and **Dismiss** (forgets it) for an ended one, then
the folder it runs in, the context line (`Context 131.8k of 1M (13%) · 2.5k out · model`), what the session asks while
it waits for you, and your last prompt, over the terminal. The window is 1M tokens for current models and 200K for Haiku
and the generations before 4.6, or when the model id ends in `[1m]`.

`F2` on a card in the sidebar renames it there: `Enter` saves, `Esc` or leaving the field cancels, and an empty name goes
back to the generated title. A `/rename` typed in the session names it here too, read from its transcript, and the
later of the two wins: a name given here stays until the next `/rename`. A plain session with no name shows the title
Claude Code gave the conversation; one started by an action keeps its action and number. A session started outside
foreman can be renamed while it runs, but that name is forgotten when foreman restarts, unless it came from `/rename`.

The context numbers read the session's transcript file in `~/.claude/projects`, only the bytes added since the last look,
every ten seconds while the page is visible. A transcript that is missing or unreadable shows nothing. The last prompt is
the first 300 characters of what you last submitted, taken from the prompt-submit hook.

The context percentage turns amber at 80% and red at 90%. The card also sums up what the session did since you last had it
open for three seconds or more: prompts, edits and files, commits, test runs, subagents and the last skill. A dot after a
name in the list means there is something new. When a turn ends but subagents or shells it started still run, the session
shows "working · N in background".

**Park** sets a session aside with a reason, for one that waits on somebody else. Parked sessions are listed under the live
ones and left out of `Alt+J` and the header counts; after two working days they show "stale". A park ends with your next
prompt, when the session starts a new wait, or with **Unpark**.

Sessions you start outside foreman, with `claude` in any terminal, are listed too while they run. Their terminal is where
you opened them, so here they can only be watched and parked. Turn them off in Settings, Sessions.

In the terminal, web links open in a new tab, and what Claude copies in its fullscreen mode reaches your clipboard.

In the **Inbox** each item shows its CI, conflicts, approvals, whether someone else asked for changes and, on a review
request, what your own review says. **Snooze** hides a review request until it changes in any way; the "snoozed" button next
to the heading shows the hidden ones. When a project was renamed or moved, a clone with the old address is still found, and
the item says "origin uses old path".

The **Changes** tab next to **Terminal** shows what the session did to its repository: the branch and how far it is from
the default one, the commits ahead (up to 50), and every changed file, committed or not, with its added and removed lines.
Click a file for its diff. It is read-only, never fetches, and reads again when you open it, when the session finishes a
turn, or with the refresh button. Keys: `j`/`k` or the arrows move, `Enter` opens a diff, `Esc` goes back to the files and
then to the terminal, `r` refreshes. It also says when another live session works in the same folder.

The **desktop** (`Alt+M` or the grid button in the header) shows sessions side by side, each in its own terminal, four
by default and up to 16 (Settings, Sessions): one fills it, two sit next to each other, three or four make two rows, and
more make a grid. **Add to** and the desktop's name on a session's card
puts it there, and the × on its tile takes it off. Only the tile you clicked takes the keyboard, and it has an accent
border; a tile waiting for you has an amber one. On the desktop, `Alt+1` to `Alt+9`, `Alt+J` and a click on a card focus
the session's tile when it has one, and open the session on its own otherwise. **Open** on a tile does that too. A session
shows in one place at a time and its terminal takes the size of where it is, so it narrows in a tile and widens again on
its own. Sessions started outside foreman cannot go on it.

There can be up to nine desktops, as tabs above the tiles: **+** adds one, `F2` on a tab renames it, and its × closes it
(its sessions go on; the last desktop stays). `Ctrl+Alt+1` to `Ctrl+Alt+9` or the palette go to one, and **Add to** on a
session's card names the desktop on screen. A tab shows how many sessions it holds and an amber dot when one of them waits
for you. On a desktop, `Alt+J` and a click on a card go to the desktop a session is on, the current one first. A session
can be on more than one. This browser keeps the desktops, their names and which one was last on screen.

`Alt+K` opens the **command palette**: type a few letters to find a session, an inbox item, an action to launch, a schedule
to run or a command, then the arrows and `Enter`. With a session open it also offers what its card does. Initials work too:
`nw` finds "Go to the next waiting session".

**New session** opens a dialog: pick a repository (or a folder from Settings, Repositories, to start a plain session where
several repositories live), then Plain session or an action that needs no inbox item (an action whose prompt uses only
`{key}` asks for the number), and optionally a name. The box under it shows the command that will start. The star on a
repository adds it to **Favorites**, the tab the dialog then opens on. In the filter box, up and down move, `Enter` chooses,
and left and right switch tabs while it is empty.

When the chosen repository already has sessions, **Already here** lists the live ones with **Open** and the last three that
ended with **Resume**, so you can go back to one instead of starting another.

**In a new worktree** gives the session its own checkout, `.claude/worktrees/<name>` in the repository, so it can run next
to another one. An action that is not isolated needs the repository to itself: when a session already holds the checkout,
the box is ticked for you (you can untick it), and if the launch is still refused, foreman offers to show that session or
to start in a worktree. A worktree stays on disk after its session ends; `git worktree remove` deletes
it. The first time, foreman adds `.claude/worktrees/` to the repository's `.git/info/exclude`, so the main checkout does not
list it as untracked. That is the only thing foreman itself writes in a repository.

`ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are left out of every session and scheduled command, so they use the plan
`claude` is logged in to instead of paying the API per token.

Resuming an ended session starts `claude --resume` in the directory the session really ran in, which for an isolated
action is a worktree under the repository, and falls back to the folder it was started from if that is gone.

## Settings

Every section saves with the one Save button. Settings are stored in `~/.foreman/config.json`; a save that meets a file
changed elsewhere asks you to reload first.

- **Repositories**: folders searched, three levels deep, for git repositories, with how many clones each holds. Type a
  path (`~` works) or pick one with Browse. Foreman uses them to find the local clone of an inbox item and to offer
  folders in New session.
- **Actions**: named prompts that start a session. A prompt may use `{key}` (the pull request or merge request number),
  `{url}` (its link), `{repo}` (`owner/name` or `group/project`) and `{title}`. **Applies to** picks the inbox lists the
  action appears on (GitHub or GitLab, review requested or mine). **Isolated** runs the session in its own git worktree
  named after the action and the number, so several reviews of one repository can run at once; a non-isolated action waits
  until the repository has no other live session. With a **Folder** the action always opens there, also from the inbox (even
  with no local clone) and from schedules. The arrows set the order, which is the order of the buttons.
- **Schedules**: start an action, or run a shell command, on a five-field cron schedule while foreman runs, with an
  optional time zone. The form says the time in words and previews the next runs. A command is stopped after 30 minutes, or
  the limit you set, and **Open session** goes to the session an action last started. A schedule can catch up one run missed in the last 12 hours when
  foreman starts. Each run keeps a log; the last 20 are kept.
- **Auto-review**: starts a chosen review action on each pull request waiting for your review that has a local clone, is not
  a draft, and whose CI has finished (it waits up to 90 minutes for a running CI). Limits: how many reviews run at once,
  how many rounds per pull request, whether to review again when the author pushes after your review, pause above a 5-hour or
  7-day usage percentage, and optional active hours by weekday. A head already reviewed is written to
  `~/.foreman/auto-review.json` and never launched twice.
- **Appearance**: light, dark or following the system, with one theme for each side: Light, or Harmonia Light, Daybreak
  or Paper White; Dark, Dusk, or Harmonia Dark, Moonlit, Aurora, Noir, Dark High Contrast or OLED True Black; or [your
  own](#custom-themes). The Harmonia ones come from [harmonia-terminal](https://github.com/AgusRdz/harmonia-terminal),
  ANSI colors included, and every theme keeps text, buttons, pills and the terminal at 4.5:1 or more. It applies at once,
  terminal included; Save keeps it. A config that names Paper, a theme foreman had before, gets Paper White. Under it,
  the terminal's font, size, line height, letter spacing and weight, and its ligatures (`=>` and `!=` drawn as one symbol, in fonts that have
  them; on by default), which apply when you save. **Fonts for the terminal** lists Cascadia Code, Fira Code, JetBrains
  Mono and Victor Mono: **Install** downloads one that is missing, from a pinned commit of Google Fonts, checks its
  SHA-256 and installs it for your user only (`~/Library/Fonts`, `~/.local/share/fonts` or your own Windows fonts), and
  **Use** puts it in the Font box. **Find your size** recommends a size, from a reading test (the smallest line you read
  without effort, plus one) or from your eyes (myopia, astigmatism, eye strain and so on, and optionally the sphere and
  cylinder of your prescription, with the engine of [harmonia-vision](https://github.com/AgusRdz/harmonia-vision)), then
  lets you adjust size, line height, letter spacing and weight by hand against a preview. The prescription stays in the
  page and is never saved or sent; **Use these** puts only the sizes in the terminal settings.
- **Sessions**: whether sessions started outside foreman are listed, and how many sessions one desktop holds. The
  system's writing and dictation tools are off in the terminal, so their button does not sit at the
  cursor; a switch turns them on, for dictating a prompt to Claude. **Quit foreman** stops the server from the page: closing the window does not, and leaves
  your sessions and their notifications going. **Quit and end every session** also stops the pty-host, after asking;
  each conversation can be resumed later. Both are in the palette too. After a quit, foreman starts again with
  `foreman start`, or at the next logon with autostart.
- **Notifications**: a notification when a session waits for you, and a sound in the page when a session waits for you or
  finishes a turn, with a choice of sound for each. You get one notification, never two: with a foreman window open,
  even minimized or behind others, that window shows it, as foreman, and a click opens the session; with none open, the
  system does. The window needs your permission once, asked by **Allow notifications** in the header or in this tab,
  and the same permission lets the app icon count the sessions waiting. A window in front of you shows none, since you
  see foreman already. The system's own: on Windows a click opens the session; macOS shows it as coming from Script
  Editor and a click does not open foreman; Linux needs `notify-send`.
  Sounds of your own go in `~/.foreman/sounds`, one file each, named with lowercase letters, digits and dashes, and are
  offered next to the built-in ones after **Look for new sounds**. Short ones work best: 0.3 to 1.5 seconds and under 1 MB
  (larger files are not offered). MP3 and WAV play in every browser, OGG and M4A in most. They play a little below full
  volume, so trim any silence at the start and keep them about as loud as the built-in ones. If the file chosen is gone or
  cannot play, the built-in default for that event plays instead.
- **Integrations**: turns GitHub (`gh`) and GitLab (`glab`, with an optional self-hosted host name) on and sets how often to
  poll, and optionally only during some hours and while the screen is unlocked, which also holds back auto-review, since it
  starts from a refresh (items with a local clone get the action buttons); the Health checklist, the same as `foreman doctor`, plus whether
  autostart is installed and the command to change it; and the server port, which takes effect after a restart.

Nothing changes until **Save**; **Discard** goes back to what is saved, and leaving with unsaved changes asks first.

A warning in the header says when the Claude Code hooks are missing or belong to another foreman. The tour of the first visit
can be run again from the command palette (`Alt+K`, **Show the tour**); a later version that adds steps shows only the
new ones, once.

## Custom themes

1. Copy the template, [`public/theme-template.css`](public/theme-template.css), to `~/.foreman/themes/<name>.css`. The name
   takes lowercase letters, digits and dashes, and cannot be that of a built-in theme. From the foreman folder:

   ```sh
   mkdir -p ~/.foreman/themes && cp public/theme-template.css ~/.foreman/themes/my-theme.css
   ```

2. Change the colors in the copy. Each line says what it colors: the page, the session states, the terminal and its 16 ANSI
   colors. `color-scheme` says whether it is offered as a light or as a dark theme.
3. Under Settings, Appearance, press **Look for new themes**, pick it and press Save.

Make as many as you like. After a later edit, reload the page. A file that cannot be used is listed there with the reason. An
ANSI color you delete goes back to the terminal's default, and any other goes back to the Light or Dark theme.

For readable text, aim for a contrast of 4.5:1 or more: `--text`, `--muted` and `--accent` on `--bg`, `--panel` and `--selected`;
`--on-accent` on `--accent`; `--on-pill` on each state color; and `--term-fg` on `--term-bg` and `--term-selection`.

## Autostart

```sh
foreman install-autostart     # starts the server now on macOS, and at every logon
foreman uninstall-autostart   # removes it
```

- **macOS**: one launch agent, `~/Library/LaunchAgents/foreman.server.plist`. It starts the server again if it
  stops on a failure; `foreman stop` stops it for good, and a second start while one already runs ends quietly.
- **Windows**: `foreman.vbs` in your Startup folder, which starts the server hidden, and **foreman** in the Start menu, with
  its icon, which starts the server if it is not running and opens the page. `foreman install-autostart --desktop` adds
  the same shortcut to the desktop; installing again without the flag removes it.
- **WSL**: the same as Windows; Windows starts the server inside the distro.
- **Linux**: not supported.

Output is appended to `server.out.log` and `server.err.log` in `~/.foreman`, or in `%LOCALAPPDATA%\foreman` from WSL (they are
not rotated). What is installed holds the path of the foreman executable (or of the checkout and `node`), the port, and on macOS and WSL your shell's
`PATH`, so install again after changing any of them. Uninstall removes only foreman's files.

## WSL

Install `claude`, and `gh` or `glab`, inside the distro, then foreman with the install script above, in the distro too, and
run `foreman install-hooks` and `foreman start` there. A checkout goes in the Linux file system (not under `/mnt/c`). Open `http://localhost:7430` in the Windows browser.

- Programs are looked up only in the Linux folders of `PATH`, so one installed only on Windows counts as missing.
- Notifications are Windows ones, sent through `powershell.exe`, which needs WSL interop (on by default).
- A foreman on Windows and one in WSL are separate and want the same port: stop one before starting the other.

## Doctor

`foreman doctor` prints a checklist and exits 1 when a required check fails:

- Node.js 22 or newer (built into the release), and `claude` on `PATH` with its version
- `gh` and `glab` installed and logged in (required only for an inbox you turned on; it never prints account names or tokens)
- foreman's hooks in `~/.claude/settings.json`, pointing at this copy of foreman (read-only; fix with `foreman install-hooks`)
- the port free, or answered by foreman

## Other Claude Code hooks

`foreman install-hooks` adds one foreman entry for each of eight events (session start and end, prompt submit, tool use,
notification, stop) to `~/.claude/settings.json`. It leaves every other hook and setting as it was, keeps a `.bak` copy, and
running it again, from a moved checkout or from the release after a checkout, replaces only foreman's own entries. Tool-use hooks run in the background so they
never slow a tool call.

The hook runs for every `claude` on this computer, exits 0 and prints nothing whatever happens, and a stopped server is the
normal case. It talks only to `127.0.0.1`, and sends:

- the session id, the event name, the notification type and the tool name
- at session start the working directory and transcript path; for a session started outside foreman, the working directory
  each time
- on prompt submit the first 300 characters of the prompt (shown as the session's last prompt)
- on a notification the first 200 characters of its message (shown as what the session asks)
- when a turn ends, how many subagents and shells still run
- after a tool, the path of an edited file, the name of a skill, or that a command was a commit or a test run and whether it
  passed: never a command's text, a file's content or any other tool input

With `FOREMAN_IGNORE` set in its environment it does nothing. Sessions started outside foreman are kept in memory only, and
not at all when they are turned off.

## Where state lives

Everything is under `~/.foreman` (or `FOREMAN_HOME`):

| File | Holds |
| - | - |
| `config.json` | your settings (optional; foreman reads defaults without it) |
| `sessions.json` | the session list, with each session's real directory and transcript path |
| `favorite-repos.json` | starred repositories |
| `snoozed.json`, `project-ids.json` | snoozed review requests, and the ids that find renamed projects |
| `schedules.json`, `schedule-runs/` | schedule history and run logs |
| `auto-review.json` | pull request heads already reviewed |
| `themes/` | your own themes |
| `sounds/` | your own notification sounds |
| `pastes/` | images pasted into a terminal; the next paste deletes those older than a day |
| `host.token` | secret the server uses to talk to the pty-host |
| `server.pid` | the running server |
| `server.out.log`, `server.err.log` | output of an autostarted server |
| `bin/` | the release installed by the install script: the executable, node-pty, the page; replaced by `foreman update` |

The pty-host listens on a named pipe (a socket file on other systems); set `FOREMAN_PIPE` to use another one, which together
with `FOREMAN_HOME` and `FOREMAN_PORT` gives you a second, separate foreman.

## Troubleshooting

- **Run `foreman doctor` first.** It names what is missing and how to fix it.
- **Port already in use.** Another program, or another foreman, holds it. Set `FOREMAN_PORT` or `port` in `config.json`.
- **The usage meter says "usage unavailable".** Foreman asks `claude -p "/usage"`. From Git Bash, a bare `/usage` argument
  is rewritten into a Windows path before `claude` sees it, so try that command from PowerShell, `cmd` or Node instead.
  Foreman itself starts `claude` without a shell and is not affected.
- **A session never leaves "starting", or no `ctx` meter appears.** The hooks are missing or point at another copy of
  foreman: run `foreman install-hooks`, then start a new session.
- **No system notification appears.** On macOS allow notifications for Script Editor in System Settings, Notifications, and
  check that no Focus mode is on.
- **No sound plays.** The browser holds sound back until you click or type in the page once after loading it.
- **Settings say they changed elsewhere.** The file was edited by hand or from another tab; press Reload.

## Development

Node can stay off the host: the `Makefile` runs it in the `dev` container from `docker-compose.yml`, which keeps its
own Linux `node_modules` in a volume.

```sh
make install       # builds the container and installs the dependencies
make up            # starts the container; make down stops it
make shell         # a shell in the container
make logs          # the container's output
make test          # the tests
make build         # the Linux release of this machine's architecture, in dist/
make build-macos   # both macOS releases, built on Linux as the release workflow does, in dist/
make uninstall     # removes the container, its image and its volumes
```

The container only holds Node: foreman starts `claude` and receives its hooks, so it runs on the host, from a release
or with Node there. `make npm CMD="..."` and `make npx CMD="..."` pass a command on, for a shell function that sends
npm to make, and refuse the scripts that would run foreman in the container. With Node on the host, `npm install` and
`npm test` work as well.

Tests use `node --test` and synthetic fixtures only; the frontend is plain modules with no build step.

A release is a `v*` tag that matches the version in `package.json`: set the version, commit, then `git tag v0.2.0`
and `git push origin v0.2.0`. The release workflow builds Linux (x64 and arm64) and Windows (x64)
on their own runners, runs the tests and a smoke test of each executable, and builds macOS (arm64 and x64) on Linux
from the official macOS Node of the same version, signed ad hoc with `rcodesign`, since macOS runners can wait long
in the queue. A macOS runner then runs both macOS executables, a session in a pty included, without holding up the
release. It publishes the archives with one signed `SHA256SUMS`. Started by hand from the Actions tab, it only
builds, and keeps the archives as artifacts of the run. `node scripts/build.js --target darwin-arm64 --node <path>`
does the same macOS build by hand.

## License

[MIT](LICENSE), by AgusRdz.
