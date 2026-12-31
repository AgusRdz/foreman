# Configuration reference

## config.json

`~/.foreman/config.json` is optional: without it foreman uses the defaults. Settings writes it, and it can be edited by
hand while foreman runs; a value foreman cannot use is refused with the reason.

| Key | Default | Value |
| - | - | - |
| `roots` | `[]` | folders with your clones |
| `accounts` | `[]` | other [Claude accounts](Launching-sessions.md#another-claude-account): `{ name, folder }`, and `repos`, the folders whose repositories use it |
| `actions` | `[]` | [actions](Actions.md) |
| `inbox.github.enabled`, `inbox.gitlab.enabled` | `false` | the [Inbox](Inbox.md) lists |
| `inbox.gitlab.host` | none | a self-hosted GitLab, such as `git.example.org` |
| `inbox.pollMinutes` | `5` | 1 to 1440 |
| `inbox.activeHours` | `null` | `{ days: [1..7], start: "08:00", end: "18:00" }`, Monday is 1 |
| `schedules` | `[]` | [schedules](Schedules.md) |
| `autoReview.enabled` | `false` | [auto-review](Auto-review.md) |
| `autoReview.action` | `null` | the id of a review action |
| `autoReview.maxParallel` | `2` | 1 to 10 |
| `autoReview.maxRoundsPerPr` | `3` | 1 to 20 |
| `autoReview.rereviewOnPush` | `false` | |
| `autoReview.closeFinished` | `null` | minutes after which a review that [said it finished](Auto-review.md#closing-finished-reviews) is closed, 0 to 1440; `null` leaves it open |
| `autoReview.usageMax5h`, `autoReview.usageMax7d` | `null` | 1 to 100 |
| `autoReview.activeHours` | `null` | as `inbox.activeHours` |
| `theme.mode` | `"system"` | `"system"`, `"light"` or `"dark"` |
| `theme.light`, `theme.dark` | `"light"`, `"dark"` | a [theme](Themes-and-fonts.md) id |
| `notifications.system` | `true` | [notifications](Notifications-and-sounds.md) |
| `notifications.sound` | `true` | sounds in the page |
| `notifications.waitingSound`, `notifications.doneSound` | `"nudge"`, `"settle"` | a built-in sound, or `own:<name>` |
| `notifications.lowUsage` | `null` | percentage left at which [little usage](Notifications-and-sounds.md#little-usage-left) is told, 1 to 50; `null` never does |
| `notifications.ownPrs` | `true` | tell when [one of your own pull requests](Notifications-and-sounds.md#your-own-pull-requests) needs you |
| `terminal.fontFamily` | `""` | a CSS font list |
| `terminal.fontSize` | `14` | 8 to 32 |
| `terminal.lineHeight` | `1` | 1 to 2 |
| `terminal.letterSpacing` | `0` | pixels between letters, 0 to 4 |
| `terminal.fontWeight` | `400` | 300, 400, 500, 600 or 700 |
| `terminal.ligatures` | `true` | ligatures in fonts that have them |
| `terminal.screenReader` | `false` | let screen readers read the terminal |
| `terminal.writingTools` | `false` | the system's writing and dictation tools in the terminal |
| `showExternalSessions` | `true` | list sessions started outside foreman |
| `desktopSessions` | `4` | sessions a desktop holds, 1 to 16 |
| `dismissEnded` | `null` | minutes after which a session that ended with `exit` or Kill leaves the list, 0 to 1440; `null` keeps it |
| `timelineDays` | `7` | days the [timeline](Sessions.md#the-timeline) keeps, 1 to 30; `null` turns it off and deletes them |
| `shortcuts.controlOption` | `false` | on a Mac, foreman's shortcuts on Control+Option, and desktops on Control+Option+Shift |
| `cleanup.sessionTemp` | `false` | remove Claude's temp files of a session when it is dismissed, except those of a conversation still open elsewhere |
| `cleanup.worktreeBranches` | `false` | delete a worktree's branch when you remove the worktree |
| `cleanup.serverLogs` | `false` | keep the server's logs under 5 MB |
| `updates.check` | `true` | check GitHub for a newer release, at start and every 12 hours |
| `port` | `7430` | 1024 to 65535 |

## Environment variables

| Variable | Does |
| - | - |
| `FOREMAN_PORT` | the port, over `port` in `config.json` |
| `FOREMAN_HOME` | the folder of foreman's state, `~/.foreman` by default |
| `FOREMAN_PIPE` | the pty-host's named pipe or socket file |
| `FOREMAN_IGNORE` | set in a `claude`'s environment, its hooks do nothing |

`FOREMAN_HOME`, `FOREMAN_PORT` and `FOREMAN_PIPE` together give you a second, separate foreman.

## Files

Everything is under `~/.foreman`, or `FOREMAN_HOME`:

| File | Holds |
| - | - |
| `config.json` | your settings |
| `sessions.json` | the session list, with each session's real directory and transcript path |
| `favorite-repos.json` | starred repositories |
| `snoozed.json`, `project-ids.json` | snoozed review requests, and the ids that find renamed projects |
| `held-reviews.json` | links of the review requests on [hold](Auto-review.md#hold-a-review) |
| `schedules.json`, `schedule-runs/` | schedule history and run logs |
| `timeline/` | what each session did, a file a day, for the days in `timelineDays`; delete it to clear the [timeline](Sessions.md#the-timeline) |
| `auto-review.json` | pull request heads already reviewed |
| `own-prs.json` | what was already told about your own open pull requests |
| `phone-access.json` | whether [phone access](Phone.md) is on, and its address |
| `devices.json` | the paired phone and tablet, with a hash of the key of each |
| `phone-read.json` | which finished turns you have read, while phone access is on |
| `themes/` | your own themes |
| `sounds/` | your own sounds |
| `pastes/` | copies of the images pasted into a terminal and the files dropped on one; the next paste or drop deletes those older than a day |
| `page.key` | the key a browser, a hook or a command shows the server; delete it and start foreman again to lock every browser out |
| `host.token` | the secret the server uses to talk to the pty-host |
| `server.pid` | the running server |
| `server.out.log`, `server.err.log` | output of an autostarted server; with `cleanup.serverLogs`, the part before 5 MB is in `.1` |
| `notifier/` | foreman's notifier app for macOS, built on this Mac |
| `update.log` | output of an update started from the page |
| `bin/` | the installed release; replaced by `foreman update` |

The browser keeps a few things of its own: the desktops, folded groups, and which tour you saw.
