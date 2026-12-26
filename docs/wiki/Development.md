# Development

## Without Node on your machine

The `Makefile` runs Node in the `dev` container from `docker-compose.yml`, which keeps its own Linux `node_modules` in a
volume.

```sh
make install       # builds the container and installs the dependencies
make up            # starts the container; make down stops it
make shell         # a shell in the container
make logs          # the container's output
make test          # the tests
make build         # the Linux release of this machine's architecture, in dist/
make build-macos   # both macOS releases, built on Linux as the release workflow does, in dist/
make uninstall     # removes the container, its image and its volumes
```

The container only holds Node. foreman starts `claude` and receives its hooks, so foreman itself runs on the host: from
a release built with `make build` or `make build-macos`, or with Node there. `make npm CMD="..."` and
`make npx CMD="..."` pass a command on, and refuse the scripts that would run foreman in the container.

## With Node

```sh
npm install
npm test
npm start
```

## The code

- `src/cli.js` and `src/commands/`: the `foreman` commands
- `src/server/`: the server, the session manager, the Inbox, schedules, auto-review, config, themes, sounds and fonts
- `src/pty-host/`: the process that holds the terminals
- `hook/foreman-hook.js`: what Claude Code runs on each hook event
- `public/`: the page, plain modules with no build step
- `scripts/`: the build, the macOS build and the install script

Tests use `node --test` and synthetic fixtures only.

## How far it scales

With 36 live sessions all printing output, on a laptop: the page lists them 0.1 s after loading, opening one shows its
terminal in about 50 ms, the page keeps 60 frames a second while every session sends a hook each second, and the
palette filters them in under 30 ms. The server stays near 80 MB, the pty-host grows by about a quarter of a megabyte a
session, and the page holds about 10 MB. Each session keeps at most 1 MB of output for when it is opened again.

## The release

The release is one folder: the `foreman` executable, a Node single executable application with foreman inside, next to
node-pty, the page and xterm.

A release is a `v*` tag that matches the version in `package.json`: set the version, commit, then `git tag v0.2.0` and
`git push origin v0.2.0`. The release workflow:

1. builds Linux (x64 and arm64) and Windows (x64) on their own runners, runs the tests and a smoke test of each
   executable;
2. builds macOS (arm64 and x64) on Linux, from the official macOS Node of the same version, signed ad hoc with
   `rcodesign`, since macOS runners can wait long in the queue;
3. signs `SHA256SUMS` with the release key, attests each archive and publishes them. Then a separate workflow, `check-release`, checks the published release as people get it:
both macOS executables run on a macOS runner, a session in a pty included, and the install scripts install it on
Windows and Linux. The release never waits for those runners.

Started by hand from the Actions tab, it only builds, and keeps the archives as artifacts of the run.
`node scripts/build.js --target darwin-arm64 --node <path>` does a macOS build by hand.

The release key's private half is the secret `SIGNING_KEY` of the `release` environment, which only `v*` tags reach once the owner approves the run; its public half is in `src/commands/update.js`.

The same environment holds `MANIFESTS_KEY`, the private half of a deploy key with write access: with it the release writes
the Homebrew and Scoop manifests to `main`, which only the owner may change otherwise, by merging a pull request for one.
Without that secret the release pushes with the workflow's own token, which works only while `main` is open to it.

There is no `CODEOWNERS` on purpose: GitHub would ask the owner to review every pull request, a stranger's too, and that
starts auto-review in the owner's foreman.

## The wiki

The wiki's pages live in `docs/wiki`, its images in `docs/images`. `scripts/publish-wiki.sh` copies them to the GitHub
wiki, with the links and images adjusted for it; run it after the change is on main.
