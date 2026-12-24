#!/bin/sh
# Builds both macOS releases on Linux, the way the release workflow does: from the official macOS Node of this Node's
# version, checked against nodejs.org's SHASUMS256.txt, and signed ad hoc with rcodesign 0.29.0, checked against its
# published SHA-256. A macOS executable can be built anywhere; only a Mac can run it.
set -eu

case "$(uname -m)" in
  x86_64 | amd64) rcodesign=x86_64 sum=dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002 ;;
  aarch64 | arm64) rcodesign=aarch64 sum=4af92c87ddf52f5f2d1258a3b4e56c7dcb8f1b2468df744976c5f139e031961f ;;
  *) echo "build-macos: no rcodesign for $(uname -m)" >&2; exit 1 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
archive="apple-codesign-0.29.0-$rcodesign-unknown-linux-musl.tar.gz"
curl -fsSL -o "$tmp/$archive" "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/$archive"
echo "$sum  $tmp/$archive" | sha256sum -c -
tar -xzf "$tmp/$archive" -C "$tmp" --strip-components=1
PATH="$tmp:$PATH"

# The blob this Node makes runs only in a Node of the same version, so the macOS Node is this one's version.
v=$(node -p process.version)
curl -fsSL -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/$v/SHASUMS256.txt"
for arch in arm64 x64; do
  f="node-$v-darwin-$arch.tar.gz"
  curl -fsSL -o "$tmp/$f" "https://nodejs.org/dist/$v/$f"
  (cd "$tmp" && grep " $f\$" SHASUMS256.txt | sha256sum -c -)
  tar -xzf "$tmp/$f" -C "$tmp"
  node scripts/build.js --target "darwin-$arch" --node "$tmp/node-$v-darwin-$arch/bin/node"
done
