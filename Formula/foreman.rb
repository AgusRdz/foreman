# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.11"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.11/foreman-darwin-arm64.tar.gz"
      sha256 "5f0d02730ded1807207bd72f570350acfb25d59c61e271230702d3bb296918e6"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.11/foreman-darwin-x64.tar.gz"
      sha256 "2f7d87873301b75b716375abc21460dc3c89195b59cb3fc576d09818309b58af"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.11/foreman-linux-arm64.tar.gz"
      sha256 "460a384f5f28fcef82fd1127b7f1b062287afc25fc695e5f157f37dea64e7d03"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.11/foreman-linux-x64.tar.gz"
      sha256 "cd9056dd21416d47631236c7c6777c73c6b74a9a029435bed25435372682af71"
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
