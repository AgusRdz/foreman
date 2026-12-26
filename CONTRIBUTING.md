# Contributing to foreman

Thanks for helping. foreman is small on purpose: a local tool, no build step for the page, few dependencies. Changes
that keep it that way are the easiest to take.

## Before you start

- **Bugs**: open an issue with the bug template. `foreman doctor` output and the steps to see it help most.
- **Features**: open an issue with the feature template first, so we can agree on the shape before you write code.
- **Security problems**: do not open a public issue. Use GitHub's private vulnerability reporting, under the
  repository's Security tab.

## Setting up

You do not need Node on your machine: the `Makefile` runs it in a container.

```sh
make install   # builds the container and installs the dependencies
make test      # runs the tests
make build     # a release for this machine, in dist/
```

foreman itself runs on the host, since it starts `claude` and receives its hooks: build a release with `make build`
(or `make build-macos` on a Mac) and run it from `dist/`, or use Node on the host with `npm install` and `npm start`.
[Development](docs/wiki/Development.md) in the wiki has the rest.

## Making a change

- Keep a change to one thing, and match the code around it: plain modules, no frameworks, the same naming and comment
  style (comments say why, not what).
- Add or update tests in `test/` for what you change. They use `node --test` and synthetic fixtures only: never real
  tokens, accounts, repositories or transcripts.
- A change people can see needs its line in the README and the wiki page it belongs to.
- Text in the interface is plain and short, and says what happens, not what it is.
- Run `make test` before you open the pull request.

## Commits and pull requests

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`,
  `chore:`, `test:`, and describe the change in words a user would understand.
- Commits must be signed, with an SSH or a GPG key added to your GitHub account as a signing key, so they show as
  **Verified**: anyone can write your name and email on a commit, but not your signature. GitHub explains
  [how to set it up](https://docs.github.com/en/authentication/managing-commit-signature-verification).
- A pull request says what changed, why, and how you checked it. Screenshots help for anything on screen.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
