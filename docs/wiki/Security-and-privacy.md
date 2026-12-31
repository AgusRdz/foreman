# Security and privacy

## Local only

The server listens on `127.0.0.1` only, and nothing else reaches it unless you turn on [phone access](#phone-access).
foreman runs `claude`, `gh` and `glab` under your own logins and uploads nothing.
It reaches the internet itself for three things only: GitHub's latest release, to tell you when there is a newer one
(at start and every 12 hours; Settings, Integrations turns it off); a release, when you update; and Google Fonts'
repository at a pinned commit, when you install a [font](Themes-and-fonts.md#terminal-fonts). None of them sends
anything about you or your work. Everything else goes through your own `gh` and `glab`.

Listening on `127.0.0.1` does not keep everyone out: a container of Docker Desktop, and the other users of the computer,
reach it too, and whoever talks to foreman can run commands as you. So the server answers only to who shows its key,
`~/.foreman/page.key`, which only your user can read. The hooks and foreman's commands read it there. A browser gets it
once, from a link with a one-time code that foreman opens in your default browser: press **Connect** in the page, or run
[`foreman open`](Commands.md). It keeps the key in its own storage for foreman's address, not in a cookie, which every
other port of `127.0.0.1` would see. A program that already runs as your user can read the key, as it can read your files.

No other site can show foreman inside its own page.

The page shows the images you pasted into a session from the copies Claude keeps in its temp folder. The server hands
over a file only when it is an image in the images folder of a session foreman knows, inside a temp folder, and not
larger than 30 MB; a link that leads anywhere else is refused.

[Searching the conversations](Shortcuts-and-palette.md#searching-the-conversations) reads the transcripts of the sessions
listed, on this computer and only when you search. foreman keeps no copy or index of them.

`foreman doctor` never prints account names or tokens.

## Phone access

[Phone access](Phone.md) is off until you turn it on. Then Tailscale answers at the address your computer has in your
private network, with a certificate of its own, and passes requests on to foreman, which still listens on `127.0.0.1`
only.

- The conversations go from your computer to your phone, encrypted between the two. foreman sends them nowhere else.
- Being in your network is not enough: only a device you paired gets in, with a key of its own. foreman keeps a hash of
  it, and `page.key` never leaves the computer and does not work from outside it.
- A paired device can read the sessions, write to them and use their terminals, which is as good as running commands as
  you. It cannot reach Settings, start sessions, pair another device or do anything else.
- What comes from the internet through Tailscale Funnel is refused, and so is what does not come from foreman's own page.
- The name of the computer in Tailscale ends up in the public certificate logs, as every certificate does.

## The hooks

`foreman install-hooks` adds one foreman entry for each of eleven events (session start and end, prompt submit, tool use,
permission request, notification, and a turn that stops, fails or is interrupted) to `~/.claude/settings.json`, and to the `settings.json` of each account you added in Settings. It leaves every other hook and setting as it was, keeps a `.bak` copy,
and running it again, from a moved checkout or from a release after a checkout, replaces only foreman's own entries.
Tool-use hooks run in the background, so they never slow a tool call.

The hook runs for every `claude` on the computer. It exits 0 whatever happens, and a stopped server is the normal case. It
prints nothing, except the answer you give to a permission on your phone. It talks only to `127.0.0.1`, shows the server foreman's key, and sends:

- the session id, Claude's own id of the conversation, the event name, the notification type and the tool name
- when a conversation starts or ends, why, such as `startup` or `clear`
- at session start, the working directory and the transcript path; for a session started outside foreman, the working
  directory each time
- on prompt submit, the first 300 characters of the prompt
- on a notification, the first 200 characters of its message
- when a turn ends, how many subagents and shells still run, or the kind of API error that ended it, never its text
- after a tool, the path of an edited file, the name of a skill, or that a command was a commit or a test run and whether
  it passed: never a command's text, a file's content or any other tool input

Only while [phone access](#phone-access) is on with a device paired, it also sends what a session asks leave for: the whole
command, change, question or plan, so that you can read it on the phone before you answer. The server keeps it in memory
until it is answered, and writes it nowhere.

With `FOREMAN_IGNORE` set in its environment, it does nothing. Sessions started outside foreman are kept in memory only,
and not at all when they are turned off.

## What foreman writes

- `~/.foreman`, its own state ([files](Configuration-reference.md#files))
- `~/.claude/settings.json`, its hooks, with a `.bak` copy, and the same file of each account you added in Settings
- in a repository, only `.claude/worktrees/` for a session in a [worktree](Launching-sessions.md#worktrees), and that
  folder in `.git/info/exclude`, and `.worktreeinclude` only when you press **Copy into worktrees**; a worktree is
  removed only when you press its button, and its branch with it only when
  Settings, Sessions, Cleanup says so
- with autostart, its launch agent, Startup file or shortcut
- what Settings, Sessions, Cleanup turns on, and nothing of it otherwise: a dismissed session's folders in Claude's temp
  folder are removed, and the server's logs past 5 MB are kept as `.1` and emptied
- a font you install, in your own fonts folder
- on macOS, its notifier app in `~/.foreman/notifier`, compiled on your Mac from source in foreman, signed ad hoc and
  registered with macOS so it can ask for notification permission

## Releases

Every release carries:

- `SHA256SUMS`, the hash of each archive, signed with foreman's release key (Ed25519) in `SHA256SUMS.sig`
- a GitHub attestation of each archive, which says it was built by this repository's release workflow

`foreman update` checks both the signature and the hash, and changes nothing when either fails. The install script
checks the hash, and the attestation when `gh` is logged in. To check an archive by hand:

```sh
gh attestation verify foreman-darwin-arm64.tar.gz --repo AgusRdz/foreman
```

### Checking a release by hand

Everything `foreman update` checks can be checked with standard tools. The release key's public half is
[`docs/foreman-release.pub`](https://github.com/AgusRdz/foreman/blob/main/docs/foreman-release.pub) in the repository
(the same key is in `src/commands/update.js`):

```
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnTZYjke/vCnRZnFNlO1kacZkf7bcFORg1S8ExGoidWQ=
-----END PUBLIC KEY-----
```

With the archive, `SHA256SUMS`, `SHA256SUMS.sig` and that key saved as `foreman-release.pub` in one folder:

```sh
# 1. SHA256SUMS is signed by foreman's release key (the signature is written in hex)
xxd -r -p SHA256SUMS.sig > SHA256SUMS.sig.bin
openssl pkeyutl -verify -pubin -inkey foreman-release.pub -rawin -in SHA256SUMS -sigfile SHA256SUMS.sig.bin
# Signature Verified Successfully

# 2. the archive is the one listed in it
shasum -a 256 -c SHA256SUMS --ignore-missing          # sha256sum on Linux
# foreman-darwin-arm64.tar.gz: OK

# 3. it was built by this repository's release workflow
gh attestation verify foreman-darwin-arm64.tar.gz --repo AgusRdz/foreman
```

On Windows, PowerShell compares the hash: `(Get-FileHash foreman-win32-x64.tar.gz).Hash.ToLower()` against its line in
`SHA256SUMS`; the signature check needs OpenSSL, which Git for Windows includes.

## Unsigned by Apple and Microsoft

foreman is free and has no paid code signing: the macOS executable is signed ad hoc, not notarized by Apple, and the
Windows one is not signed. What vouches for a release is the signature and attestation above, which you can check.
The cost is a warning when a file comes from a browser download:

- **The install script and `foreman update` never meet it.** `curl` and foreman's own download do not mark the file as
  downloaded from the internet, so neither macOS nor Windows asks.
- **A browser download is marked**, and the system then asks before running it. Check the archive first, as above, then
  clear the mark: see [Getting started](Getting-started.md#if-your-system-blocks-foreman).

The release workflow pins every action to a commit, and the macOS build pins the Node it starts from and its signing
tool to their hashes.

## Secrets

`ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are left out of every session and scheduled command. The server and the
pty-host share a secret, `~/.foreman/host.token`, readable by your user only. On macOS and Linux the whole of
`~/.foreman`, with its logs, pasted images and dropped files, is closed to other users.
