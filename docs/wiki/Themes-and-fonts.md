# Themes and fonts

## Themes

Settings, Appearance picks light, dark or following the system, with one theme for each side. It applies at once,
terminal included; Save keeps it.

![Settings, Appearance: themes, the terminal font and fonts to install](../images/themes.png)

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

Settings, Appearance sets the terminal's font, its size (8 to 32), its line height (1 to 2), the pixels between letters
(0 to 4) and the weight (300 to 700, in fonts that have it). The font is any font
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

## Find your size

How large text should be depends first on your screen: how far you sit from it and how large a pixel is. What matters
to the eye is the angle the text takes up. Reading is fluent from an x-height (the height of a lowercase x) of about
12 minutes of arc, and fastest from about 15'. 14 pixels on a laptop at 50 cm is about 10'; on a 27" monitor at 65 cm,
about 9'.

**Find your size**, under the fonts, works it out in three steps.

![Find your size: the reading test, each line with its size and angle](../images/find-your-size.png)

1. **Your screen**: how far your eyes are from it, and the size of a pixel. For the pixel, press **Calibrate with a
   card**, hold any bank or ID card flat on the screen, and move the slider until the box is as wide as the card.
   Without a calibration foreman guesses, and can be a fifth off. This browser keeps both.
2. A starting point, one of two ways:
   - **Reading test**: lines of code from 11 to 24 pixels in your terminal font, each with its angle. Sit as you
     usually do, with the glasses you use for the screen, and pick the smallest line you read without effort or leaning
     in. The recommendation is one size above it, as a margin for long sessions. It already includes your eyes.
   - **Your eyes**: whether you wear glasses or contacts at the screen, whether you are 45 or older without glasses for
     near, eye strain, soft or doubled letters, crowding, light sensitivity and, optionally, the sphere (SPH) and
     cylinder (CYL) of your prescription, written as on it, such as `-2.00`.
3. **Adjust by hand**: sliders for size (with its angle), line height, letter spacing and weight, with the terminal as
   it is now next to how it would look. **Use these** puts the values in the terminal settings, and Save keeps them.

How **Your eyes** decides:

- It aims for 12', or 15' for eyes that tire, at your distance and pixel size.
- Glasses worn at the screen correct the prescription, so then it changes nothing. Without them, a nearsighted eye sees
  sharply only out to 1/sphere (100 cm at -1.00, 50 cm at -2.00): the screen is blurred only past that. A farsighted eye
  needs more focus up close.
- From about 45, the eye keeps little comfortable near focus: a close screen without glasses for near blurs.
- Blur raises the size in step with how far out of focus the screen is, and soft letters add a little and a heavier
  weight. Crowding and uncorrected astigmatism add line height; crowding adds a pixel between letters.
- When glasses would help more than a larger size, or even 32 pixels is not enough, it says so.

Each recommendation says why. The prescription stays in the page, in memory: foreman does not save or send it, and only
the sizes reach the settings. It is a help for comfort, not a substitute for eye care: if strain, headaches or blurred
vision go on, see an optometrist or ophthalmologist.

The angles come from reading research: Legge and Bigelow, *Does print size matter for reading?* (2011), and Legge and
Cheung, *Psychophysics of reading* (2004).
