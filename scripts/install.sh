#!/bin/sh
# Installs the latest foreman release in ~/.foreman/bin, on macOS or Linux, after checking its SHA-256. No Node needed.
#   curl -fsSL https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.sh | sh
# Once installed, `foreman update` replaces it with newer releases.
set -eu

REPO=AgusRdz/foreman
DIR="$HOME/.foreman/bin"

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "foreman: this script installs on macOS and Linux; on Windows, see the README." >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) arch=arm64 ;;
  x86_64 | amd64) arch=x64 ;;
  *) echo "foreman: no release for $(uname -m)." >&2; exit 1 ;;
esac

if [ -x "$DIR/foreman" ]; then
  echo "foreman $("$DIR/foreman" version) is already installed in $DIR. Run: $DIR/foreman update"
  exit 0
fi

name="foreman-$os-$arch.tar.gz"
base="https://github.com/$REPO/releases/latest/download"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading $name..."
curl -fsSL -o "$tmp/$name" "$base/$name"
curl -fsSL -o "$tmp/SHA256SUMS" "$base/SHA256SUMS"
expected=$(awk -v f="$name" '$2 == f || $2 == "*" f { print $1 }' "$tmp/SHA256SUMS")
if command -v sha256sum > /dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$name" | awk '{ print $1 }')
else
  actual=$(shasum -a 256 "$tmp/$name" | awk '{ print $1 }')
fi
if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "foreman: $name does not match its SHA-256 in SHA256SUMS; nothing was installed." >&2
  exit 1
fi
# The attestation says the archive was built by this repository's release workflow. It needs gh, logged in.
if command -v gh > /dev/null 2>&1 && gh auth status > /dev/null 2>&1; then
  if ! gh attestation verify "$tmp/$name" --repo "$REPO" > /dev/null 2>&1; then
    echo "foreman: $name has no valid attestation from $REPO; nothing was installed." >&2
    exit 1
  fi
  echo "Attestation verified: built by the release workflow of $REPO."
else
  echo "Not checked where it was built: that needs gh, logged in (gh attestation verify)."
fi

mkdir -p "$DIR"
tar -xzf "$tmp/$name" -C "$DIR" --strip-components=1
echo "foreman $("$DIR/foreman" version) is installed in $DIR."
echo
echo "Next:"
echo "  $DIR/foreman install-hooks       # lets foreman see what Claude Code sessions do"
echo "  $DIR/foreman start               # then open http://127.0.0.1:7430"
[ "$os" = darwin ] && echo "  $DIR/foreman install-autostart   # start it at logon instead"
case ":$PATH:" in
  *":$DIR:"*) ;;
  *) echo; echo "To type just foreman, add $DIR to your PATH." ;;
esac
