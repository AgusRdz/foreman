#!/bin/sh
# Writes the Homebrew formula (Formula/foreman.rb) and the Scoop manifest (bucket/foreman.json) of a release, from its
# SHA256SUMS. This repository is itself the tap and the bucket:
#   brew install agusrdz/foreman/foreman        (after: brew tap agusrdz/foreman https://github.com/AgusRdz/foreman)
#   scoop bucket add foreman https://github.com/AgusRdz/foreman; scoop install foreman/foreman
# Usage: scripts/package-manifests.sh v0.9.7 path/to/SHA256SUMS [repo]
set -eu
tag=$1
sums=$2
repo=${3:-AgusRdz/foreman}
version=${tag#v}
root=$(cd "$(dirname "$0")/.." && pwd)
base="https://github.com/$repo/releases/download/$tag"

sum() {
  value=$(awk -v f="foreman-$1.tar.gz" '$2 == f || $2 == "*" f { print $1 }' "$sums")
  [ -n "$value" ] || { echo "package-manifests: no foreman-$1.tar.gz in $sums" >&2; exit 1; }
  echo "$value"
}

mkdir -p "$root/Formula" "$root/bucket"
cat > "$root/Formula/foreman.rb" <<RUBY
# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/$repo"
  version "$version"
  license "MIT"

  on_macos do
    on_arm do
      url "$base/foreman-darwin-arm64.tar.gz"
      sha256 "$(sum darwin-arm64)"
    end
    on_intel do
      url "$base/foreman-darwin-x64.tar.gz"
      sha256 "$(sum darwin-x64)"
    end
  end

  on_linux do
    on_arm do
      url "$base/foreman-linux-arm64.tar.gz"
      sha256 "$(sum linux-arm64)"
    end
    on_intel do
      url "$base/foreman-linux-x64.tar.gz"
      sha256 "$(sum linux-x64)"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
RUBY

cat > "$root/bucket/foreman.json" <<JSON
{
  "version": "$version",
  "description": "Local workspace for running and supervising parallel Claude Code sessions",
  "homepage": "https://github.com/$repo",
  "license": "MIT",
  "architecture": {
    "64bit": {
      "url": "$base/foreman-win32-x64.tar.gz",
      "hash": "$(sum win32-x64)",
      "extract_dir": "foreman-win32-x64"
    }
  },
  "bin": "foreman.exe",
  "notes": [
    "To finish, add foreman's hooks to Claude Code and start it at every logon:",
    "  foreman install-hooks",
    "  foreman install-autostart",
    "Then open http://127.0.0.1:7430. Scoop updates it: scoop update foreman"
  ]
}
JSON
echo "wrote Formula/foreman.rb and bucket/foreman.json for $tag"
