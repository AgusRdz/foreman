# Themes and fonts

## Themes

Settings, Appearance picks light, dark or following the system, with one theme for each side. It applies at once,
terminal included; Save keeps it.

| Light | Dark |
| - | - |
| Light | Dark |
| Harmonia Light | Dusk |
| Daybreak | Harmonia Dark |
| Paper White | Moonlit |
| | Aurora |
| | Noir |
| | Dark High Contrast |
| | OLED True Black |

The Harmonia themes come from [harmonia-terminal](https://github.com/AgusRdz/harmonia-terminal), ANSI colors included.
Every built-in theme keeps text, buttons, pills and the terminal at a contrast of 4.5:1 or more. A config that names
Paper, a theme foreman had before, gets Paper White.

### Your own themes

1. Copy the template, `public/theme-template.css` in the repository, to `~/.foreman/themes/<name>.css`. The name takes
   lowercase letters, digits and dashes, and cannot be that of a built-in theme.
2. Change the colors in the copy. Each line says what it colors: the page, the session states, the terminal and its 16
   ANSI colors. `color-scheme` says whether it is offered as a light or a dark theme.
3. In Settings, Appearance, press **Look for new themes**, pick it and press Save.

After a later edit, reload the page. A file that cannot be used is listed there with the reason. An ANSI color you
delete goes back to the terminal's default, and any other color goes back to the Light or Dark theme.

For readable text, aim for 4.5:1 or more: `--text`, `--muted` and `--accent` on `--bg`, `--panel` and `--selected`;
`--on-accent` on `--accent`; `--on-pill` on each state color; and `--term-fg` on `--term-bg` and `--term-selection`.

## Terminal fonts

Settings, Appearance sets the terminal's font, its size (8 to 32) and its line height (1 to 2). The font is any font
installed on the computer, written as in CSS, such as `"JetBrains Mono", monospace`; empty is the default.

**Fonts for the terminal** lists four free monospaced fonts, each with whether it is installed:

- Cascadia Code
- Fira Code
- JetBrains Mono
- Victor Mono

**Install** downloads one that is missing, from a pinned commit of Google Fonts, checks every file against its SHA-256
before writing anything, and installs it for your user only:

| System | Folder |
| - | - |
| macOS | `~/Library/Fonts` |
| Linux | `~/.local/share/fonts`, then `fc-cache` |
| Windows | your own fonts folder, registered for your user |

**Use** puts the font in the Font box; Save applies it. A browser may need a restart to see a font installed while it
was open.

### Ligatures

Fonts such as these four draw `=>`, `!=`, `===` or `->` as one symbol. The terminal shows these ligatures by default;
**Ligatures**, under the font, turns them off, for seeing each character as typed. Two limits, as in other terminals: a
ligature does not span a change of color, and the cursor on one covers half of it.
