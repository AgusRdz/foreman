# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.12"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.12/foreman-darwin-arm64.tar.gz"
      sha256 "5289939c15c8d1e917ab5b552e2a3e0e91b20489c50199dec47d6659914190bd"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.12/foreman-darwin-x64.tar.gz"
      sha256 "38d79b4992869cb2d9ff9a2ff66469ff3903e49a1203ebc256ce407bfa24cac6"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.12/foreman-linux-arm64.tar.gz"
      sha256 "0a7bff990dcd4da01792a0189a491c9a71aa46f12ee2d026bd12ca521a988dae"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.12/foreman-linux-x64.tar.gz"
      sha256 "944d2848a1efd41b65c1323fedc1f5704e26394085af5cc13185cce05f013553"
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
