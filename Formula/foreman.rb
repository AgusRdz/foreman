# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.28"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.28/foreman-darwin-arm64.tar.gz"
      sha256 "916461fce050dfc4738c0155c04e9fc922efd04e193c5eba6ffc38eef9313600"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.28/foreman-darwin-x64.tar.gz"
      sha256 "880eba52f937543ebfcbaed3cd543e7437e9d242360c7c9c9cd5c3d5bc991eeb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.28/foreman-linux-arm64.tar.gz"
      sha256 "18c2cebc47af0d63a462fc1f5e4588df31f0b667a752b37fc9c1fb0ed544041b"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.28/foreman-linux-x64.tar.gz"
      sha256 "81d34f6ff3a3019f37159b700ff22e1f2e373f184213f7e0ce1405b183998abf"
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
