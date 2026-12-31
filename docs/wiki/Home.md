# foreman

foreman is a local workspace for running and supervising parallel Claude Code sessions. You start sessions from your
repositories or from the pull and merge requests waiting on you, watch every terminal in one place, see how full each
session's context is, run sessions on a schedule, and let it review pull requests by itself.

It runs on your own machine, on `127.0.0.1`, under your own `claude`, `gh` and `glab` logins. Nothing is uploaded, and only a phone you pair can reach it from elsewhere.

![A session open in foreman, with the session list grouped by repository](../images/session.png)

## Pages

**Start**

- [Getting started](Getting-started.md): install, first run, the app window, autostart and updates
- [Commands](Commands.md): every `foreman` command

**Use**

- [Sessions](Sessions.md): the session list, states, names, groups, parking, the Changes tab
- [Launching sessions](Launching-sessions.md): New session, worktrees, the sessions already in a repository
- [Desktops](Desktops.md): sessions side by side, and several desktops
- [Inbox](Inbox.md): your pull and merge requests and assigned issues, with buttons that start sessions on them
- [Actions](Actions.md), [Schedules](Schedules.md) and [Auto-review](Auto-review.md)
- [Shortcuts and palette](Shortcuts-and-palette.md)
- [The app](The-app.md): foreman in a window of its own, its icon badge, when the server is not running, quitting
- [On your phone](Phone.md): your sessions as chats, over your own private network

**Make it yours**

- [Notifications and sounds](Notifications-and-sounds.md)
- [Themes and fonts](Themes-and-fonts.md): the built-in themes, your own, and terminal fonts
- [Settings](Settings.md): every tab
- [Configuration reference](Configuration-reference.md): `config.json`, environment variables and files

**Underneath**

- [Security and privacy](Security-and-privacy.md): what foreman reads, sends and writes, and how releases are checked
- [Troubleshooting](Troubleshooting.md)
- [Development](Development.md): building, testing and releasing foreman
