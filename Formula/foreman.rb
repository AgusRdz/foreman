# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.9"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.9/foreman-darwin-arm64.tar.gz"
      sha256 "80010f6f7a9bdedf33978fedce5f62e1daa8c5efb31b103c8120dda30eced0dd"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.9/foreman-darwin-x64.tar.gz"
      sha256 "50c7a39630e2284b18997a882b35b333a13a7ac36cf27785edd304c27190e5c6"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.9/foreman-linux-arm64.tar.gz"
      sha256 "472a0313668280915267c74dcf7c9d27b9700ddf30235960261c5fb6fae18549"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.9/foreman-linux-x64.tar.gz"
      sha256 "1f905340846e0699bbe3339fca930e2db7691491cbe2a0a9136569b81a82a866"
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
