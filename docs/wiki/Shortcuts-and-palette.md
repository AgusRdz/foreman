# Shortcuts and palette

## Everywhere

| Shortcut | Does |
| - | - |
| `Alt+1` to `Alt+9` | select the session listed in that position |
| `Alt+↑` / `Alt+↓` | select the live session above / below in the list, going round; a field you type in keeps them |
| `Alt+J` | select the next session waiting for you, or else the next one done |
| `Alt+I` / `Alt+,` | Inbox / Settings; `Alt+,` again goes back to where you were |
| `Alt+M` / `Alt+Shift+M` | the desktop; on one, the next desktop / the one before |
| `Alt+G` / `Alt+Shift+G` | on a desktop, the next session of it / the one before |
| `Alt+Z` | on a desktop, make the session in focus large, or as large as the others again |
| `Alt+Shift+Z` | on a desktop, open the session in focus on its own; there, go back to its tile |
| `Ctrl+Alt+1` to `Ctrl+Alt+9` | go to the desktop in that position (not with AltGr) |
| `Alt+N` | New session |
| `Alt+K` | the command palette |
| `Alt+S` | collapse or expand the sidebar |
| `Alt+Shift+S` | on a session or a desktop, [focus](Sessions.md#focus): hide the header and the sidebar, or bring them back |
| `F2` | on a card in the sidebar or a desktop's tab, rename it |
| `Shift+Enter` | in the terminal, a line break instead of sending the prompt |

On Windows, `Alt+Z` also opens NVIDIA's overlay where that is on; its settings can change the key.

In a browser tab some `Alt` shortcuts can meet the browser's own. In [the app](The-app.md)'s own window they do not.

The [Inbox](Inbox.md#keys) and the [Changes tab](Sessions.md#the-changes-tab) have keys of their own.

### On a Mac

Alt is Option, which also types characters: Option+N then n is `ñ`, Option+1 is `¡`. Settings, Sessions, Keyboard moves
foreman's shortcuts to Control+Option, so Option types again in the terminal: `⌃⌥N`, `⌃⌥J`, `⌃⌥1` to `⌃⌥9`, and the
desktops to Control+Option+Shift with their number: `⌃⌥⇧1`. Going back takes Shift there too: `⌃⌥⇧M`, `⌃⌥⇧G`, and so
do opening a tile, `⌃⌥⇧Z`, and focus, `⌃⌥⇧S`. Every hint in the page then shows the keys in use.

## Keyboard and screen readers

Everything in foreman can be reached from the keyboard: `Tab` moves through the page with a visible outline, the
shortcuts above go anywhere, and dialogs keep the keyboard inside them until `Esc`. Each release is checked with axe in
both light and dark themes, every view and dialog included.

The terminal is drawn on its own layer, which screen readers cannot see. **Screen reader support in the terminal**, in
Settings, Sessions, adds a text version that VoiceOver, NVDA or Orca read, of what the session prints and what you type.
It costs some speed, so it is off unless you turn it on.

## The palette

`Alt+K` opens the command palette. Type a few letters to find a session, an inbox item, an action to launch, a schedule
to run, a desktop or a command, then the arrows and `Enter`. With a session open it also offers what its card does.
Initials work too: `nw` finds "Go to the next waiting session".

Some things are only there: **Show the tour**, **Quit foreman**, and **Quit and end every session**.

![The command palette](../images/palette.png)

### Searching the conversations

What you type is also offered as **Search the conversations for "..."**, after everything it matches: `↑` goes
straight to it. **Search the conversations** opens it empty. `Enter` searches your prompts and Claude's answers, not tools or their output, in every
session listed, ended ones too, whatever the case or the accents. It shows the last three matches of each session, and
`Enter` on one opens the session, where an ended one has **Resume**. After a `/clear` it looks at the new
conversation only, once that has a prompt.
