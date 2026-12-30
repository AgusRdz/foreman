# Sessions

Each session is a real `claude` process in a terminal of its own. foreman starts it, keeps it in the pty-host, and learns
what it does from Claude Code's hooks.

![The session list and an open session, with a tab for the images pasted into it](../images/session.png)

## The list

The sidebar lists every session. A card shows:

- a dot for its state: starting, working, waiting for you, idle, ended
- its name, the repository folder, and how long since its last activity
- how full its context window is; hover the percentage for the tokens read or written fresh, written to and read from
  the cache. It turns amber at 80% and red at 90%.
- a summary of what it did since you last had it open for three seconds or more: prompts, edits and files, commits,
  test runs, subagents and the last skill. A dot after the name means there is something new.

With sessions of more than one kind, chips above the list filter by how a session was started: plain, by one of your
[actions](Actions.md), or outside foreman. When they run with more than one
[Claude account](Launching-sessions.md#another-claude-account), another row filters by account; those started outside
foreman are only under **All accounts**. The `Alt` numbers count what is listed. Live
sessions come first, in the order they were opened, so a session keeps its place and its `Alt` number. Ended ones follow
under **Ended**, until you dismiss them. Settings, Sessions can remove one that ended cleanly, with `exit` or **Kill**, at
once or some minutes later; one that failed by itself stays, so you can read why. **Restart** never removes it.

When a turn ends but subagents or shells it started still run, the session shows **working, N in background**.

A session that finished a turn while you were not looking at it shows **done**, in green, and the header counts them
(**2 done**). It is plain **idle** again once you have looked at it, in its own view or as the focused tile of a
desktop, for a few seconds.

After the computer restarts, or the pty-host is stopped, the sessions it ran end with it. A notice at the top of the list
says how many, with **Resume them**, which brings them all back in their conversations, and **Not now**.

A turn that stopped short leaves the session idle and says why: **idle, interrupted**, or the API error that ended it,
such as **idle, usage or rate limit reached**. It goes away with your next prompt. This needs the hooks of this version:
when the header says **Hooks need an update**, click it and press **Install hooks**. Interruptions need Claude Code 2.1.335 or later.

## Groups

Live sessions in one repository sit together, where the oldest of them is, under a heading with the repository's name,
how many there are, and the dot of the one that most needs you (waiting, then working). Its worktrees count as the
repository, and so does a folder inside it.

Click a heading to fold or unfold the group, also with one of its sessions selected. The browser remembers it, and a
folded group opens when you select a session in it, until you select one elsewhere. A repository with one live session has no heading. `Alt+1` to `Alt+9`, `Alt+↑` / `Alt+↓` and `Alt+J` follow this order, folded or not; `Alt+J` goes to the next session waiting for you, or with
none waiting, to the next one done.

### On a desktop

While a [desktop](Desktops.md) is on screen, the list goes by desktop instead. The one you are on is open, with its
sessions; each other desktop with sessions is a folded heading with its name, how many it holds and the dot of the one
that most needs you, and so are the sessions **Not on a desktop** and those that **Ended**. Click a heading to look
inside, and a session there to go to its desktop. A session on several desktops is listed once, under the one on screen
when it is there. Changing desktop folds the rest again. The `Alt` numbers do not change. With the sidebar collapsed,
only the sessions of the desktop on screen show.

## The board

**Board** in the views menu of the header, or **Open the board** in the palette, shows every live session as a card in the column
of its state, over the whole window: **Waiting for you**, the one that waits longest first, with what it asks;
**Working**; **Done**, finished while you looked elsewhere; and **Idle**, where parked ones go last. A card changes
column by itself. Press one to open its session; the arrow keys go from card to card and `Enter` opens one.

It shows the sessions of every kind and account, each with its `Alt` number. Ended ones stay in the list of any other view.

foreman opens on the board, the [repositories](#repositories), the [timeline](#the-timeline) or the [Inbox](Inbox.md), the one you opened last.

## Repositories

**Repositories** in the views menu of the header, or **Open the repositories** in the palette, puts what belongs to one repository
together, over the whole window: its sessions, your pull requests and issues in it, its ten latest branches and its
worktrees. **New session** on one opens the dialog with it already picked.

- It lists the repositories with a session, live or ended, those with a [favorite](Launching-sessions.md) star, and
  those with something of yours in the Inbox. The ones with a live session go first.
- A session or a clone in a worktree goes under its main checkout.
- A branch says when it is checked out or in a worktree, how many commits it has to push or is behind, when no remote
  has one of its name, and when the one it followed is gone.
- Pull requests and issues come from the Inbox, so they need GitHub or GitLab on in Settings, Integrations.

foreman only reads the repositories, and never fetches: the counts are those of your last fetch. It reads them when you
open the view, when a session finishes a turn, and with the refresh button. It needs git 2.36 or later.

## The timeline

**Timeline** in the views menu of the header, or **Open the timeline** in the palette, shows what each session did today, over the
whole window: when it worked and when it waited for you, its commits, and its test runs in green or red. Under each one
is a summary; open it for the steps with their time. Press a name to open the session.

foreman keeps the last seven days, one button each. **Settings, Sessions** changes how many, up to 30, or turns the
timeline off, which deletes what there was. It saves when each step happened, its kind, how many edits there
were, and the session's name or title and its repository: never a prompt, a command or a file's name. A session you
dismissed stays in its days. Those started outside foreman are not in it, and the time when foreman was not running or the
computer slept is left empty.

## A session open

Selecting a card shows, over the terminal:

- its name, with **Rename**, **Restart** (stops and resumes it) and **Kill**, which both ask first; for an ended one,
  **Resume** and **Dismiss** (forgets it)
- **Add to desktop**, which puts it on a [desktop](Desktops.md)
- the folder it runs in
- the context line, such as `Context 131.8k of 1M (13%), 2.5k out, model`. The window is 1M tokens for current models,
  and 200K for Haiku and the generations before 4.6, or when the model id ends in `[1m]`.
- what the session asks while it waits for you, and your last prompt

In the terminal, web links open in a new tab, selecting text copies it, what Claude copies in its fullscreen mode reaches
your clipboard, an image you paste goes to Claude, and `Shift+Enter` is a line break instead of sending the prompt.

### Files you drop

Drop files from your computer on a terminal, here or in a desktop's tile, and their paths are typed into it, without
sending the prompt; Claude turns those of images into `[Image #N]`. It takes images, PDFs and text files, up to 20 at a
time and 20 MB each, and no folders. A browser does not tell where a file is, so what Claude gets is a copy in
`~/.foreman/pastes`: changes Claude makes to it do not reach your file.

### Images you paste

The images you paste into a session are in its **Images (3)** tab, next to **Changes**, the newest first, each with its
size and format. The tab is there only when the conversation has some, up to the last 100. Click one to open it large; `Esc`
closes it, and `Esc` again goes back to the terminal. Pointing at an `[Image #N]` Claude prints in the terminal shows it
too, and a click there opens it.

They are the copies Claude keeps in its temp folder, so they are gone once it clears it. After a `/clear`, the tab starts
over with those of the new conversation.

The system's writing and dictation tools are off in the terminal, so their button does not sit at its cursor.
Settings, Sessions turns them on, for dictating a prompt.

## Focus

`Alt+Shift+S` on a session or a desktop hides the header and the sidebar and gives their room to the terminals; again
brings them back, and so do **Leave focus** in the corner and `Alt+S`. It is in the palette too.

Every shortcut works as before. When another session waits for you, one that is not on screen, the corner says so: press
it to go there. The Inbox and Settings always show the header, and a session opened from there is in focus
again. foreman opens with it off.

## Names

**Rename**, or `F2` on a card, names a session, up to 80 characters. In the sidebar `Enter` saves, `Esc` or leaving the
field cancels, and an empty name goes back to the generated title.

A `/rename` typed in the session names it here too, read from its transcript, and the later of the two wins. A plain
session with no name shows the title Claude Code gave the conversation; one started by an action keeps its action and
number.

## Parking

**Park** sets a session aside with a reason, for one that waits on somebody else. Parked sessions are listed under the
live ones and left out of `Alt+J` and the header counts; after two working days they show **stale**. A park ends with your
next prompt, when the session starts a new wait, or with **Unpark**.

## Sessions started outside foreman

Sessions you start with `claude` in any terminal are listed too, while they run. Their terminal is where you opened them,
so here they can be watched, renamed and parked, not typed into, and they cannot go on a desktop. A name given here is
forgotten when foreman restarts, unless it came from `/rename`. Turn them off in Settings, Sessions.

## The Changes tab

**Changes**, next to **Terminal**, shows what the session did to its repository: the branch and how far it is from the
default one, the commits ahead (up to 50), and every changed file, committed or not, with its added and removed lines.
Click a file for its diff.

It is read-only, never fetches, and reads again when you open it, when the session finishes a turn, or with the refresh
button. It also says when another live session works in the same folder.

| Key | Does |
| - | - |
| `j` / `k`, arrows | move |
| `Enter` | open the diff |
| `Esc` | back to the files, then to the terminal |
| `r` | refresh |

## Where the numbers come from

The context numbers come from the session's transcript in `~/.claude/projects`, reading only the bytes added since the
last look, every ten seconds while the page is visible. A missing or unreadable transcript shows nothing. The last
prompt is the first 300 characters of what you last sent, taken from the prompt-submit hook.

Sessions survive `foreman stop`, a crash of the server and `foreman update`; see [Commands](Commands.md#the-pty-host).
