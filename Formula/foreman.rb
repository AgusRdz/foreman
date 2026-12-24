# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.10"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.10/foreman-darwin-arm64.tar.gz"
      sha256 "0d42003a505cd893dc2997676fc9f833c40d39cdbb0b8c817122425e685c61f9"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.10/foreman-darwin-x64.tar.gz"
      sha256 "586946132ca7758a85c230c006d611847d54b29884650657bb63281398643b08"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.10/foreman-linux-arm64.tar.gz"
      sha256 "3ed9391d7f38371e53063e276a67f04bf89477f3215e42120dcc430ca625cc98"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.10/foreman-linux-x64.tar.gz"
      sha256 "faa2626ffefa894343ec28f05e56b9b61c2c2cb2a5fbd763e4c8a956b66af27e"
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
