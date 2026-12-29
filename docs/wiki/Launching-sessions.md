# Launching sessions

## New session

**+** in the header, or `Alt+N`, opens the New session dialog:

![The New session dialog](../images/new-session.png)

1. Pick a repository from the folders in Settings, Repositories, or one of those folders itself, to start a plain session
   where several repositories live.
2. Pick **Plain session**, or an [action](Actions.md) that needs no inbox item. An action whose prompt uses only `{key}`
   asks for the number.
3. Optionally, give the session a name.
4. Optionally, open **Options** to choose the model, effort and permission mode of this launch, and its
   [Claude account](#another-claude-account) when Settings has any. They start from those of
   the [action](Actions.md#options), or from Claude Code's defaults, and choosing another action starts them again.

From a [desktop](Desktops.md), the session goes on that desktop.

The box under it shows the command that will start. The star on a repository adds it to **Favorites**, the tab the dialog
then opens on. In the filter box, up and down move, `Enter` chooses, and left and right switch tabs while it is empty.

Sessions also start from the buttons on an [Inbox](Inbox.md) item, from [schedules](Schedules.md), from
[auto-review](Auto-review.md) and from the palette (`Alt+K`).

## Already here

When the chosen repository already has sessions, **Already here** lists the live ones with **Open**, and the last three
that ended with **Resume**, so you can go back to one instead of starting another.

## Worktrees

**In a new worktree** gives the session a checkout of its own, `.claude/worktrees/<name>` in the repository, so it can run
next to another one.

An action that is not isolated needs the repository to itself. When a session already holds the checkout, the box is
ticked for you (you can untick it), and if the launch is still refused, foreman offers to show that session or to start
in a worktree.

The first time, foreman adds `.claude/worktrees/` to the repository's `.git/info/exclude`, so the main checkout does not
list it as untracked. Besides removing a worktree when you ask, and `.worktreeinclude` when you press its button, that is
the only thing foreman itself writes in a repository.

A new worktree has none of the files git ignores, such as a `.env`. Claude Code copies the ones the repository's
`.worktreeinclude` names. When a repository has a `.env` that git ignores and `.worktreeinclude` does not name, New
session (with a worktree) and Settings, Repositories, Worktrees say so, and **Copy into worktrees** adds it to that file,
keeping every line already there. foreman installs no dependencies: that is for the session to do, with the project's
own tool.

### Removing worktrees

A worktree stays on disk after its session ends. Settings, Repositories lists the ones in `.claude/worktrees` of your
repositories, and of those your sessions ran in, with a **Remove** button on each that can go. foreman keeps one, and
says why, when:

- a session is using it, started here or in any terminal
- it has uncommitted or untracked files
- it has commits that are on no other branch and no remote
- it is locked by something other than a Claude session that has ended

The branch stays after the worktree goes, unless Settings, Sessions, Cleanup deletes it too; it never deletes the
default branch, `main` or `master`. The commits matter all the same: Claude Code starts that branch afresh when a
worktree of the same name is made again. After a squash merge the original commits are on no other branch, so foreman
keeps the worktree; `git worktree remove` deletes it by hand.

Files git ignores, such as `node_modules` or a `.env`, go with the worktree. A session that ran in it then resumes in the
folder it was started from. The list needs git 2.36 or later.

## Resuming

Resuming an ended session starts `claude --resume` in the directory the session really ran in, which for an isolated
action is a worktree, and falls back to the folder it was started from if that is gone.
After a `/clear` or a `/resume` in the session, it goes back to the conversation you were in last.
It stays in the Claude account it was launched with, also when that one was renamed or removed in Settings.
It passes the model, effort and permission mode the session was launched with again, so one changed later in the
terminal, with `/model` for example, goes back to what it was.

## Another Claude account

To keep work and personal apart, Claude Code can have [several accounts](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts),
each in a folder of its own. To use them in foreman:

1. In Settings, Integrations, **Claude accounts**, add a name and a folder, such as *Work* and `~/.claude-work`, and save.
2. Press **Install hooks** under Health, or run `foreman install-hooks`: each account has its own Claude Code settings.
3. Choose the account in New session, under **Options**, or in an [action](Actions.md#options), which then uses it from
   the Inbox, schedules and auto-review too. The first session of an account asks you to log in.
4. To have it chosen for you, list under the account the folders of its repositories, such as `~/work`. A session started
   in one of them, or in a repository inside it, uses that account; with several that match, the closest folder counts.

With folders listed, the choice **By repository** is what New session and the actions start with, in place of Default. New
session says which account that is, and you can still choose another, or Default. An action that names an account keeps
it wherever it runs. A folder is compared as it is written, without following links.

**Default** is the account you already use, in `~/.claude`. Sessions of different accounts can be open at the same time,
and the card of each says its account; one started outside foreman does not. A session never changes account. foreman passes only the folder, as
`CLAUDE_CONFIG_DIR`, and never reads a login. Default never sets it, and with an account in
Settings it drops one foreman was started with.

Settings, skills and `CLAUDE.md` in `~/.claude` are those of Default: another account has its own, in its folder.

The [usage in the header](The-app.md#claude-usage) is that of the account of the session on screen, the usage limits of
[auto-review](Auto-review.md#limits) look at the account of its action, and **Open skill** at the folder of that account.
A [scheduled command](Schedules.md) runs with Default, unless it sets `CLAUDE_CONFIG_DIR` itself. Separate folders do not
keep two Claude Console logins without an API key apart.

## The plan, not the API

`ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are left out of every session and scheduled command, so they use the plan
`claude` is logged in to instead of paying the API per token.
