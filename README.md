<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="" width="96">
  </picture>
</p>

<h1 align="center">foreman</h1>

<p align="center">
  A local workspace for running and supervising parallel Claude Code sessions.<br>
  Every terminal in one place, side by side when you want, and your pull requests one click from a session.
</p>

<p align="center">
  <a href="https://github.com/AgusRdz/foreman/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/AgusRdz/foreman?sort=semver"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/AgusRdz/foreman"></a>
  <img alt="macOS, Windows, Linux, WSL" src="https://img.shields.io/badge/runs%20on-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20WSL-555">
</p>

![A session open in foreman: the session list grouped by repository on the left, the session's terminal on the right, with a tab for the images pasted into it](docs/images/session.png)

foreman runs on your machine only, on `127.0.0.1`, under your own `claude`, `gh` and `glab` logins. Nothing is uploaded.
Only a phone you pair can reach it from elsewhere, over your own private network.

## What it does

- **Every session in one list.** Each one is a real `claude` in its own terminal, with its state (working, waiting for
  you, idle), how full its context is, and what it did since you last looked. Sessions of one repository sit together.
- **Know when you are needed.** One notification when a session waits for you, a sound if you like, a count on the app
  icon, `Alt+J` to jump to the next one waiting, and **done** on a session that finished while you looked elsewhere.
  foreman also tells you when one of your own pull requests needs you: a failed CI, requested changes, conflicts, or
  ready to merge. And, if you ask, when little of your Claude usage is left.
- **A board.** Every session as a card in a column: waiting for you, working, done or idle.
- **Each repository in one place.** Its sessions, your pull requests, its branches and its worktrees, together.
- **What happened while you were away.** A timeline of each day: when a session worked or waited, its commits and tests.
- **Desktops.** Up to 16 sessions side by side, each in its own terminal, on up to nine desktops. Drag a
  tile onto another to swap them, or make one large with the others beside it. `Alt+Shift+S` leaves only the terminals
  on screen, and tells you when another session waits.
- **Find what was said.** `Alt+K` finds any session or command, and searches your prompts and Claude's answers in every
  session listed.
- **Your pull requests as an inbox.** GitHub and GitLab review requests, your own, and the issues assigned to you, with
  buttons that start a session on one: a review, a fix, whatever your actions say. An action's prompt can be a Claude
  Code skill, such as `/review-pr {url}`.
- **Actions, schedules and auto-review.** Named prompts that start a session, on demand or on a cron schedule, and
  reviews that start by themselves when a pull request is ready, each with the model, effort and permission mode you
  choose.
- **Work and personal apart.** A session or an action can run with another Claude account, next to those of the first,
  and a repository can choose its own.
- **Worktrees** for sessions that need a checkout of their own, removed from Settings when nothing in them would be
  lost, and a **Changes** tab with what each session did.
- **On your phone.** Your sessions as chats, to read, answer and allow what they ask from the sofa or the street, over your
  own Tailscale network. Off until you turn it on, and only for the devices you pair.
- **Drop files on a terminal**, images, PDFs or text, and Claude gets them.
- **The images you paste** in a tab of their own, and in a card when you point at an `[Image #N]` in the terminal.
- **Tidy by choice.** Sessions that end with `exit` or Kill can leave the list by themselves, and Settings can clear what
  a dismissed session left in Claude's temp folder, a removed worktree's branch and old server logs.
- **Sessions survive restarts.** They live in their own process, through a server restart and an update, and foreman
  tells you when a new release is out and installs it in one click.
- **Yours to shape.** Twelve themes or your own, terminal fonts installed in one click, ligatures, your own sounds, and
  a guide to the text size that suits your eyes and screen.

<table>
  <tr>
    <td><img src="docs/images/desktop.png" alt="Four sessions side by side on a desktop"></td>
    <td><img src="docs/images/palette.png" alt="The command palette, listing sessions and commands"></td>
  </tr>
  <tr>
    <td align="center">Desktops: sessions side by side</td>
    <td align="center"><code>Alt+K</code>: any session or command from a few letters</td>
  </tr>
  <tr>
    <td><img src="docs/images/new-session.png" alt="The New session dialog, picking a repository"></td>
    <td><img src="docs/images/find-your-size.png" alt="Find your size: a reading test with each line's size and angle"></td>
  </tr>
  <tr>
    <td align="center">New session in any of your repositories</td>
    <td align="center">Find your size: text that suits your eyes</td>
  </tr>
  <tr>
    <td><img src="docs/images/inbox.png" alt="The Inbox: pull requests waiting for review, your own and the issues assigned to you, with CI, conflicts and action buttons"></td>
    <td><img src="docs/images/themes.png" alt="Settings, Appearance: themes, the terminal font and fonts to install"></td>
  </tr>
  <tr>
    <td align="center">The Inbox: a session on any pull request in one click</td>
    <td align="center">Themes, terminal fonts and ligatures</td>
  </tr>
</table>

## Install

You need [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on your `PATH`), and for the Inbox the
[GitHub CLI](https://cli.github.com/) or the [GitLab CLI](https://gitlab.com/gitlab-org/cli), logged in. The release
has Node built in.

**macOS and Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.sh | sh
```

It checks the download against its signed SHA-256 (and its attestation, when `gh` is logged in), installs foreman in
`~/.foreman/bin`, adds its hooks to Claude Code's settings (keeping a backup) and starts it, and again at every logon
(on Linux, with systemd). Then it opens **http://127.0.0.1:7430**, where **Install app** puts foreman in a window of
its own.

**Windows**, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.ps1 | iex
```

**With a package manager**, which then updates it:

```sh
brew tap agusrdz/foreman https://github.com/AgusRdz/foreman && brew install agusrdz/foreman/foreman   # macOS, Linux
scoop bucket add foreman https://github.com/AgusRdz/foreman; scoop install foreman/foreman           # Windows
foreman install-hooks && foreman install-autostart
```

The full name `agusrdz/foreman/foreman` matters: Homebrew's own `foreman` is another tool. When a release listens to
more of Claude Code's hooks, the header says so, and **Install hooks** in Settings, Integrations adds them.

**WSL**: see [Getting started](https://github.com/AgusRdz/foreman/wiki/Getting-started).

foreman is free and not signed by Apple or Microsoft: with the script there is nothing to do, but an archive
downloaded with a browser makes the system ask first. See
[If your system blocks foreman](https://github.com/AgusRdz/foreman/wiki/Getting-started#if-your-system-blocks-foreman).

## Using it

1. Add the folder where you keep your clones in Settings, Repositories (`Alt+,`).
2. Press **+** (`Alt+N`), pick a repository, and **Launch**.
3. Start more, and let foreman tell you which one needs you.

| Shortcut | Does |
| - | - |
| `Alt+1` … `Alt+9` | open the session in that place |
| `Alt+↑` / `Alt+↓` | the session above / below in the list |
| `Alt+J` | the next session waiting for you, or else the next one done |
| `Alt+N` / `Alt+K` | New session / the command palette |
| `Alt+M` / `Ctrl+Alt+1` … `9` | the desktop, and then the next one / a desktop by its place |
| `Alt+G` | on a desktop, the next session of it; `Alt+Shift+G` and `Alt+Shift+M` go back |
| `Alt+Z` | on a desktop, make the session in focus large, or as large as the others again |
| `Alt+Shift+Z` | on a desktop, open the session in focus on its own; there, go back to its tile |
| `Alt+I` / `Alt+,` | Inbox / Settings |

```sh
foreman doctor   # checks that everything is in place
foreman update   # installs the latest release, checking its signature
foreman stop     # stops the server; sessions keep running (--all ends them)
```

## Documentation

The [wiki](https://github.com/AgusRdz/foreman/wiki) covers everything:
[getting started](https://github.com/AgusRdz/foreman/wiki/Getting-started),
[sessions](https://github.com/AgusRdz/foreman/wiki/Sessions),
[desktops](https://github.com/AgusRdz/foreman/wiki/Desktops),
[the Inbox](https://github.com/AgusRdz/foreman/wiki/Inbox),
[actions](https://github.com/AgusRdz/foreman/wiki/Actions),
[schedules](https://github.com/AgusRdz/foreman/wiki/Schedules),
[auto-review](https://github.com/AgusRdz/foreman/wiki/Auto-review),
[notifications and sounds](https://github.com/AgusRdz/foreman/wiki/Notifications-and-sounds),
[themes and fonts](https://github.com/AgusRdz/foreman/wiki/Themes-and-fonts),
[every setting](https://github.com/AgusRdz/foreman/wiki/Settings),
[security and privacy](https://github.com/AgusRdz/foreman/wiki/Security-and-privacy) and
[troubleshooting](https://github.com/AgusRdz/foreman/wiki/Troubleshooting).
The same pages are in [`docs/wiki`](docs/wiki/Home.md).

## Security

foreman listens on `127.0.0.1` only, and answers only to browsers you connected, its hooks and its own commands: each shows
a key that only your user can read. Its hooks send it session events, never a command's text or a file's content.
Every release's `SHA256SUMS` is signed with foreman's release key, which `foreman update` checks, and each archive has
a GitHub attestation of the workflow that built it:

```sh
gh attestation verify foreman-darwin-arm64.tar.gz --repo AgusRdz/foreman
```

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Development needs only
Docker: `make install`, then `make test`.

## License

[MIT](LICENSE), by AgusRdz.
