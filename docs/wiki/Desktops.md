# Desktops

A desktop shows several sessions side by side, each in its own terminal. Open it with `Alt+M` or the grid button in the
header.

![Four sessions side by side on a desktop](../images/desktop.png)

## Tiles

One session fills the desktop, two sit next to each other, three or four make two rows, and more make a grid. A desktop
holds four sessions by default; Settings, Sessions sets it from 1 to 16.

- **Add to desktop** on a session's card puts it there, and asks which desktop when there is more than one. The × on a
  tile takes it off.
- Drag a tile by its top bar onto another and they swap places. From the keyboard, the palette (`Alt+K`) has **Move this
  session back** and **forward on the desktop** for the tile in focus.
- The arrows on a tile make it large: it takes the left side, twice as wide as each of the others, which stack beside
  it. Drag another onto it, or press them there, to make that one large instead. Press them again and it goes back to
  its place, as large as the rest. `Alt+Z` does both for the tile in focus, and each desktop can have one large tile.
- Only the tile you clicked takes the keyboard, and it has an accent border. A tile waiting for you has an amber one.
- A session started with New session (`Alt+N`), or resumed from it, while a desktop is on screen goes on that desktop,
  with the keyboard in it. When the desktop is full it opens on its own, and a notice says so.
- `Alt+G` takes the keyboard to the next tile, in the order they are on screen, and from the last to the first.
  `Alt+Shift+G` goes back.
- On the desktop, `Alt+1` to `Alt+9`, `Alt+J`, `Alt+↑` / `Alt+↓` and a click on a card focus the session's tile when it has
  one, and open the session on its own otherwise. The arrows go through the sessions of this desktop first, as the list does.
- **Open** on a tile, or `Alt+Shift+Z` for the one in focus, opens the session on its own. `Alt+Shift+Z` there goes back
  to its tile, on the current desktop first when it is on several.
- A session shows in one place at a time, and its terminal takes the size of where it is: it narrows in a tile and widens
  again on its own.
- Sessions started outside foreman cannot go on a desktop.

## Several desktops

There can be up to nine desktops, as tabs above the tiles. The sidebar opens the sessions of the one on screen and folds
[the others](Sessions.md#on-a-desktop):

- **+** adds one. Double-click a tab, or `F2` on it, to rename it. Its × closes it, after asking when it holds
  sessions: they go on, and the last desktop stays.
- `Alt+M` goes to the next one, and from the last to the first. `Alt+Shift+M` goes back.
- `Ctrl+Alt+1` to `Ctrl+Alt+9` (not with AltGr), or the palette, go to one.
- A tab shows how many sessions it holds, and an amber dot when one of them waits for you.
- On a desktop, `Alt+J` and a click on a card go to the desktop the session is on, the current one first. A session can
  be on more than one.

The browser keeps the desktops, their names, the order of their tiles, the large ones and which desktop was last on
screen.
