# Screenshots

The pictures in `docs/images`, which the README and the wiki show, come from here. Nothing in them is real: the
sessions run a fake `claude` in sample repositories of a made-up organization, `acme`, and the Inbox reads a fake `gh`.

```sh
make install       # once: the dev container and its node_modules volume
make screenshots   # builds the screenshots image, then writes every picture to dist/shots
```

Then make each one 1800 pixels wide, as the others are, and put it in place:

```sh
for f in dist/shots/*.png; do sips -Z 1800 "$f" --out "docs/images/$(basename "$f")"; done        # macOS
for f in dist/shots/*.png; do magick "$f" -resize 1800x "docs/images/$(basename "$f")"; done      # elsewhere, ImageMagick
```

Look at each picture before you commit it, and copy only the ones that changed.

## What is here

| File | Does |
| - | - |
| `Dockerfile` | the dev image plus Playwright's Chromium |
| `run.sh` | runs in the container: makes the sample repositories, the fake `gh` and `claude`, starts foreman with its own state in `/tmp/fh`, then runs `shots.mjs` |
| `gh-fake.sh` | answers foreman's GraphQL searches with review requests, pull requests of yours and assigned issues |
| `shots.mjs` | the sample sessions and their states (through the hooks API), the Inbox, then each picture: `session`, `inbox`, `desktop`, `palette`, `new-session`, `find-your-size` and `themes` |

The fake `claude` answers `-p "/usage"` with sample numbers for the usage meter, and draws a conversation in each repository; in `web-app` it also keeps two pasted images where Claude
keeps them, so the session shows them beside its tabs. They are mock-ups of a dashboard card that `shots.mjs` draws.

## Changing a picture

- A new state or a new screen: add it to `plan` or to the steps at the end of `shots.mjs`.
- New Inbox items: `gh-fake.sh`, one function for pull requests and one for issues.
- The theme and the terminal font are set in `shots.mjs`'s `config`: Harmonia dark, JetBrains Mono at 13.
- Pictures are taken at 1440x900 with a device scale of 2, so they stay sharp when shrunk to 1800.
