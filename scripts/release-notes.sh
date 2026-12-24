#!/bin/sh
# Writes the notes of a release from its commits since the tag before it, which follow Conventional Commits: new
# features, fixes and documentation, each subject as written, then how to update and how to check the archives.
# Usage: scripts/release-notes.sh v0.9.3 [repo]
set -eu
tag=$1
repo=${2:-AgusRdz/foreman}
previous=$(git describe --tags --abbrev=0 --match 'v*' "$tag^" 2> /dev/null || true)
range=${previous:+$previous..}$tag

section() {
  title=$1
  kind=$2
  lines=$(git log --no-merges --format=%s "$range" | sed -n -E "s/^$kind(\\([^)]*\\))?!?: //p" | sed -E 's/[;,] (and )?the version is [0-9.]+$//' | awk '{ first = substr($0, 1, 1); if ($1 != "foreman") first = toupper(first); print "- " first substr($0, 2) }')
  [ -z "$lines" ] || printf '## %s\n\n%s\n\n' "$title" "$lines"
}

section New feat
section Fixed fix
section Documentation docs

cat <<NOTES
## Updating

foreman says in its header that this release is out, and **Update now** installs it. From a terminal:
\`foreman update\`. A first install: see [Getting started](https://github.com/$repo/wiki/Getting-started).

## Checking the archives

\`SHA256SUMS\` is signed with foreman's release key (\`SHA256SUMS.sig\`), which \`foreman update\` checks, and each archive
has an attestation of the workflow that built it: \`gh attestation verify <archive> --repo $repo\`. To check by hand,
see [Security and privacy](https://github.com/$repo/wiki/Security-and-privacy#checking-a-release-by-hand).
NOTES
[ -z "$previous" ] || printf '\n**All changes**: https://github.com/%s/compare/%s...%s\n' "$repo" "$previous" "$tag"
