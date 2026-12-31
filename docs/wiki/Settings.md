# Settings

Settings (`Alt+,`) are stored in `~/.foreman/config.json`. Nothing changes until **Save**, the one button for every tab;
**Discard** goes back to what is saved, and leaving with unsaved changes asks first. A save that meets a file changed
elsewhere, by hand or from another tab, asks you to reload first.

| Tab | Holds |
| - | - |
| Repositories | folders searched, three levels deep, for git repositories, with how many clones each holds. Type a path (`~` works) or pick one with the magnifying glass. They find the local clone of an inbox item and the folders New session offers. Under it, the [worktrees](Launching-sessions.md#removing-worktrees) that sessions left, to remove. |
| [Actions](Actions.md) | named prompts that start a session |
| [Schedules](Schedules.md) | actions or commands on a cron schedule |
| [Auto-review](Auto-review.md) | reviews that start by themselves |
| Appearance | light, dark or system, and a [theme](Themes-and-fonts.md) for each; the terminal's font, size, line height, letter spacing, weight and ligatures; [fonts to install](Themes-and-fonts.md#terminal-fonts); [Find your size](Themes-and-fonts.md#find-your-size) |
| Sessions | the system's writing and dictation tools in the terminal (off by default); screen reader support in the terminal (off by default); whether sessions started outside foreman are listed; whether a session that ends cleanly is kept, removed at once or removed some minutes later; how many days the [timeline](Sessions.md#the-timeline) keeps, or that it is off; Keyboard, on a Mac: foreman's shortcuts on Control+Option so Option types characters such as `ñ`; Cleanup, each off until turned on: Claude's temp files of a dismissed session, a removed worktree's branch, the server's logs kept under 5 MB; how many sessions a [desktop](Desktops.md) holds; [Quit](The-app.md#quitting) |
| [Notifications](Notifications-and-sounds.md) | notifications, sounds, your own sounds |
| Integrations | GitHub and GitLab for the [Inbox](Inbox.md), how often and when to poll; other [Claude accounts](Launching-sessions.md#another-claude-account); the health checklist (`foreman doctor` and autostart), with **Install hooks** when they are missing; checking for updates; the server port, which takes effect after a restart |
| [Phone access](Phone.md) | turning it on and off, and the phone and tablet paired. It does not wait for **Save**. |

A warning in the header says when Claude Code's hooks are missing or belong to another copy of foreman.

Every value is in the [configuration reference](Configuration-reference.md).
