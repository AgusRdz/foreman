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
  *) echo "foreman: this script installs on macOS and Linux; on Windows, run in PowerShell: irm https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.ps1 | iex" >&2; exit 1 ;;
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

# Ready to use from here: its hooks in Claude Code's settings (the old file kept as settings.json.bak), and the server
# running, with autostart where there is one so it also starts at every logon.
"$DIR/foreman" install-hooks
if [ "$os" = darwin ] || grep -qi microsoft /proc/version 2> /dev/null; then
  "$DIR/foreman" install-autostart
  [ "$os" = darwin ] || nohup "$DIR/foreman" start >> "$HOME/.foreman/server.out.log" 2>> "$HOME/.foreman/server.err.log" &
elif [ -d /run/systemd/system ] && systemctl --user show-environment > /dev/null 2>&1; then
  "$DIR/foreman" install-autostart
else
  nohup "$DIR/foreman" start >> "$HOME/.foreman/server.out.log" 2>> "$HOME/.foreman/server.err.log" &
  echo "No systemd user session here, so no autostart: run $DIR/foreman start after you log in."
fi

# The page opens in the browser once the server answers, where Install app puts foreman in a window of its own.
# FOREMAN_NO_OPEN=1 leaves the browser alone.
url=http://127.0.0.1:7430
i=0
while [ $i -lt 40 ] && ! curl -fs -o /dev/null "$url/"; do sleep 0.25; i=$((i + 1)); done
echo
if [ -z "${FOREMAN_NO_OPEN:-}" ]; then
  if "$DIR/foreman" open 2> /dev/null; then :
  elif [ "$os" = darwin ]; then open "$url" 2> /dev/null || true
  elif grep -qi microsoft /proc/version 2> /dev/null; then cmd.exe /c start "" "http://localhost:7430" > /dev/null 2>&1 || true
  elif [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open > /dev/null; then xdg-open "$url" > /dev/null 2>&1 || true
  fi
fi
echo "foreman is running at $url. Press Install app in its header (or, in Safari, File, Add to Dock) to have it in a"
echo "window of its own."
case ":$PATH:" in
  *":$DIR:"*) ;;
  *) echo; echo "To type just foreman, add $DIR to your PATH." ;;
esac
