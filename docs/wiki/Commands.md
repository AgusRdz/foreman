# Commands

`foreman help` lists them. From a checkout each one is an npm script: `npm start`, `npm run doctor`,
`npm run stop -- --all`.

| Command | Does |
| - | - |
| `foreman` or `foreman start` | Runs the server, by default on `http://127.0.0.1:7430`. When another foreman already answers on the port it says so and ends without error; when another program holds the port it fails. |
| `foreman stop` | Stops the server. Sessions keep running in the pty-host. |
| `foreman stop --all` | Also stops the pty-host, ending every session in it. Each conversation can be resumed later. |
| `foreman open [--code]` | Opens the page in your default browser and connects that browser to foreman. `--code` prints a one-time code instead, to paste in another browser or in a Safari web app. |
| `foreman doctor` | A checklist of what foreman needs; exits 1 when a required check fails. |
| `foreman install-hooks [settings file]` | Adds foreman's hooks to Claude Code's settings, by default `~/.claude/settings.json` and those of each account in Settings, keeping a `.bak` copy. |
| `foreman install-autostart [--desktop]` | Starts the server at logon, and on macOS right away ([Getting started](Getting-started.md#autostart)). |
| `foreman uninstall-autostart` | Removes it. |
| `foreman update [--check] [--force]` | Installs the latest release after checking its signature and hash; `--check` only tells, `--force` installs even when it is not newer. |
| `foreman version` | The version. |

Two more are run by foreman itself: `foreman hook`, which Claude Code runs on every hook event, and `foreman pty-host`,
the process that holds the sessions' terminals.

## doctor

`foreman doctor` checks:

- Node.js: built into the release, or 22 or newer for a checkout
- `claude` on `PATH`, with its version
- `gh` and `glab` installed and logged in; required only for an inbox you turned on, and it never prints account names or
  tokens
- foreman's hooks in `~/.claude/settings.json` and in the settings of each account, and that they run this copy of foreman
- the port free, or answered by foreman

The same checklist is in Settings, Integrations, with whether autostart is installed.

## The pty-host

The sessions' terminals live in a separate process, the pty-host, which the server starts when it needs it. That is
why sessions survive `foreman stop`, a crash of the server and `foreman update`. Only `foreman stop --all`, **Quit and
end every session** in the page, or the machine shutting down end them.

On Windows, a session that ends by itself leaves its console process (`conhost.exe`, about 8 MB) in the pty-host. The
server closes it 30 to 60 minutes later, with any program still running in it. While no session is open it waits, because
it finds the pty-host through one.
