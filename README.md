# foreman

A local workspace for running and supervising parallel Claude Code sessions. Start sessions from your GitHub and GitLab
work, watch every terminal in one place, see how full each session's context is, run sessions on a schedule, and let it
review the pull requests waiting on you.

It runs on your machine only, on `127.0.0.1`, under your own `claude`, `gh` and `glab` logins. Nothing is uploaded.

## Requirements

- Node.js 22 or newer
- [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on `PATH`)
- Optional: [GitHub CLI](https://cli.github.com/) (`gh`) and [GitLab CLI](https://gitlab.com/gitlab-org/cli) (`glab`),
  logged in, for the Inbox
- Windows, macOS or Linux. Autostart is Windows only.

## Install and run

```sh
npm install
npm run install-hooks   # adds foreman's hooks to ~/.claude/settings.json (backup: settings.json.bak)
npm start               # http://127.0.0.1:7430 by default
npm run doctor          # checks that everything above is in place
npm run stop            # stops the server; add -- --all to stop the pty-host and end its sessions too
```

Open the address in a browser. **Sessions** lists your terminals, **Inbox** your pull and merge requests, **Settings**
everything below.

The port is `FOREMAN_PORT` if set, else `port` (1024-65535) in `~/.foreman/config.json`, else 7430.

Sessions run in a separate pty-host process, so they survive a server restart and `npm run stop`.

## Sessions

Each session is a real `claude` process in its own terminal. The row shows its state (starting, working, waiting for you,
idle, ended), its age, and a compact meter such as `ctx 34% · 1.2M tok`: how full the context window of the latest answer
is, and the tokens read or written fresh so far (what came from the prompt cache is left out; hover for the full breakdown).
The same line sits above the terminal. The window is 1M tokens for current models and 200K for Haiku and the generations
before 4.6, or when the model id ends in `[1m]`.

The meter reads the session's transcript file in `~/.claude/projects`, only the bytes added since the last look, every ten
seconds while the Sessions tab is visible. A transcript that is missing or unreadable shows nothing.

Resuming an ended session starts `claude --resume` in the directory the session really ran in, which for an isolated
action is a worktree under the repository, and falls back to the folder it was started from if that is gone.

## Settings

Every section saves with the one Save button. Settings are stored in `~/.foreman/config.json`; a save that meets a file
changed elsewhere asks you to reload first.

- **Health**: the same checklist as `npm run doctor`, plus whether autostart is installed and the command to change it.
- **Roots**: folders searched, three levels deep, for git repositories. Foreman uses them to find the local clone of an
  inbox item and to offer folders in New session.
- **Actions**: named prompts that start a session. A prompt may use `{key}` (the pull request or merge request number),
  `{url}` (its link), `{repo}` (`owner/name` or `group/project`) and `{title}`. **Applies to** picks the inbox lists the
  action appears on (GitHub or GitLab, review requested or mine). **Isolated** runs the session in its own git worktree
  named after the action and the number, so several reviews of one repository can run at once; a non-isolated action waits
  until the repository has no other live session.
- **Inbox**: turns GitHub (`gh`) and GitLab (`glab`, with an optional self-hosted host name) on, and sets how often to poll.
  Items with a local clone get the action buttons.
- **Schedules**: start an action, or run a shell command, on a five-field cron schedule while foreman runs, with an
  optional time zone. The form previews the next runs. A schedule can catch up one run missed in the last 12 hours when
  foreman starts. Each run keeps a log; the last 20 are kept.
- **Auto-review**: starts a chosen review action on each pull request waiting for your review that has a local clone, is not
  a draft, and whose CI has finished (it waits up to 90 minutes for a running CI). Limits: how many reviews run at once,
  how many rounds per pull request, whether to review again when the author pushes after your review, pause above a 5-hour or
  7-day usage percentage, and optional active hours by weekday. A head already reviewed is written to
  `~/.foreman/auto-review.json` and never launched twice.
- **Theme**: System (follows the OS), Light, Dark, Dusk or Paper. It applies at once, terminal included; Save keeps it.
- **Port**: the server port; takes effect after a restart.

## Autostart on Windows

```sh
npm run install-autostart     # adds foreman.vbs to your Startup folder
npm run uninstall-autostart   # removes it
```

At logon the script starts `node src/server/index.js` hidden and appends its output to `~/.foreman/server.out.log` and
`server.err.log` (they are not rotated). Both commands are safe to repeat, and uninstall removes only foreman's file. On
other systems they print "not supported" and do nothing.

## Doctor

`npm run doctor` prints a checklist and exits 1 when a required check fails:

- Node.js 22 or newer, and `claude` on `PATH` with its version
- `gh` and `glab` installed and logged in (required only for an inbox you turned on; it never prints account names or tokens)
- foreman's hooks in `~/.claude/settings.json`, pointing at this checkout (read-only; fix with `npm run install-hooks`)
- the port free, or answered by foreman
- `~/.foreman/forbidden.txt` present (development only, optional)

## Other Claude Code hooks

`npm run install-hooks` adds one foreman entry for each of eight events (session start and end, prompt submit, tool use,
notification, stop) to `~/.claude/settings.json`. It leaves every other hook and setting as it was, keeps a `.bak` copy, and
running it again, or from a moved checkout, replaces only foreman's own entries. Tool-use hooks run in the background so they
never slow a tool call.

The hook does nothing unless `claude` was started by foreman (it looks for the `FOREMAN_SESSION` variable), exits 0 and prints
nothing whatever happens, and a stopped server is the normal case. What it sends to `127.0.0.1` is only the event name, the
notification type, the tool name and, at session start, the working directory and transcript path: never a prompt, a tool
input or any message text.

## Where state lives

Everything is under `~/.foreman` (or `FOREMAN_HOME`):

| File | Holds |
| - | - |
| `config.json` | your settings (optional; foreman reads defaults without it) |
| `sessions.json` | the session list, with each session's real directory and transcript path |
| `schedules.json`, `schedule-runs/` | schedule history and run logs |
| `auto-review.json` | pull request heads already reviewed |
| `pastes/` | images pasted into a terminal |
| `host.token` | secret the server uses to talk to the pty-host |
| `server.pid` | the running server |
| `server.out.log`, `server.err.log` | output of an autostarted server |

The pty-host listens on a named pipe (a socket file on other systems); set `FOREMAN_PIPE` to use another one, which together
with `FOREMAN_HOME` and `FOREMAN_PORT` gives you a second, separate foreman.

## Troubleshooting

- **Run `npm run doctor` first.** It names what is missing and how to fix it.
- **Port already in use.** Another program, or another foreman, holds it. Set `FOREMAN_PORT` or `port` in `config.json`.
- **The usage meter says "usage unavailable".** Foreman asks `claude -p "/usage"`. From Git Bash, a bare `/usage` argument
  is rewritten into a Windows path before `claude` sees it, so try that command from PowerShell, `cmd` or Node instead.
  Foreman itself starts `claude` without a shell and is not affected.
- **A session never leaves "starting", or no `ctx` meter appears.** The hooks are missing or point at another checkout:
  run `npm run install-hooks`, then start a new session.
- **Settings say they changed elsewhere.** The file was edited by hand or from another tab; press Reload.

## Development

```sh
npm install
npm test
```

Tests use `node --test` and synthetic fixtures only; the frontend is plain modules with no build step.

Before every push, run `npm run check-clean`. It fails if any file, or the commit history, contains a term listed in
`~/.foreman/forbidden.txt` (one term per line, `#` for comments). The list stays outside the repo.
