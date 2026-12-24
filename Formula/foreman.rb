# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.16"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.16/foreman-darwin-arm64.tar.gz"
      sha256 "3c64d87f3904eb29a7f17fd7a8c610bb71519119c4690347c692d1a9fd9cb5a0"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.16/foreman-darwin-x64.tar.gz"
      sha256 "aa2af5a4267bbbec67ac2f9ac4e319b298502fb2bda55ccca6336c287f3581b5"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.16/foreman-linux-arm64.tar.gz"
      sha256 "10c37107eee2aa7e7b89f16087bb96c7305311db0875de0d380c9e15651fa402"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.16/foreman-linux-x64.tar.gz"
      sha256 "eb4d492cdb40532f959cd83140e77e64c456704b8671668886328d6e373bc0d4"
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
