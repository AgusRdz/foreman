# Security and privacy

## Local only

The server listens on `127.0.0.1` only. foreman runs `claude`, `gh` and `glab` under your own logins and uploads nothing.
It reaches the internet itself for three things only: GitHub's latest release, to tell you when there is a newer one
(at start and every 12 hours; Settings, Integrations turns it off); a release, when you update; and Google Fonts'
repository at a pinned commit, when you install a [font](Themes-and-fonts.md#terminal-fonts). None of them sends
anything about you or your work. Everything else goes through your own `gh` and `glab`.

`foreman doctor` never prints account names or tokens.

## The hooks

`foreman install-hooks` adds one foreman entry for each of eight events (session start and end, prompt submit, tool use,
notification, stop) to `~/.claude/settings.json`. It leaves every other hook and setting as it was, keeps a `.bak` copy,
and running it again, from a moved checkout or from a release after a checkout, replaces only foreman's own entries.
Tool-use hooks run in the background, so they never slow a tool call.

The hook runs for every `claude` on the computer. It exits 0 and prints nothing whatever happens, and a stopped server is
the normal case. It talks only to `127.0.0.1`, and sends:

- the session id, the event name, the notification type and the tool name
- at session start, the working directory and the transcript path; for a session started outside foreman, the working
  directory each time
- on prompt submit, the first 300 characters of the prompt
- on a notification, the first 200 characters of its message
- when a turn ends, how many subagents and shells still run
- after a tool, the path of an edited file, the name of a skill, or that a command was a commit or a test run and whether
  it passed: never a command's text, a file's content or any other tool input

With `FOREMAN_IGNORE` set in its environment, it does nothing. Sessions started outside foreman are kept in memory only,
and not at all when they are turned off.

## What foreman writes

- `~/.foreman`, its own state ([files](Configuration-reference.md#files))
- `~/.claude/settings.json`, its hooks, with a `.bak` copy
- in a repository, only `.claude/worktrees/` for a session in a [worktree](Launching-sessions.md#worktrees), and that
  folder in `.git/info/exclude`
- with autostart, its launch agent, Startup file or shortcut
- a font you install, in your own fonts folder

## Releases

Every release carries:

- `SHA256SUMS`, the hash of each archive, signed with foreman's release key (Ed25519) in `SHA256SUMS.sig`
- a GitHub attestation of each archive, which says it was built by this repository's release workflow

`foreman update` checks both the signature and the hash, and changes nothing when either fails. The install script
checks the hash, and the attestation when `gh` is logged in. To check an archive by hand:

```sh
gh attestation verify foreman-darwin-arm64.tar.gz --repo AgusRdz/foreman
```

The release workflow pins every action to a commit, and the macOS build pins the Node it starts from and its signing
tool to their hashes.

## Secrets

`ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are left out of every session and scheduled command. The server and the
pty-host share a secret, `~/.foreman/host.token`, readable by your user only.
