# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.29"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.29/foreman-darwin-arm64.tar.gz"
      sha256 "bce6c199b9edf8f7e2e27c4fcfbc3978801b545ebbc5242a322e337838d1b103"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.29/foreman-darwin-x64.tar.gz"
      sha256 "b5804f64561250ea3e91adefb812d123867cd6131d5d3a06709d4bdf1f201e30"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.29/foreman-linux-arm64.tar.gz"
      sha256 "1555f0c5666225a30ab0efa81aacdcbf859e17158889a4125583f5390b894f58"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.29/foreman-linux-x64.tar.gz"
      sha256 "526d77ffe471ab041fcd5d782b3b559c1c51d3df2c1ab74ddd7dd8f05a299184"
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
