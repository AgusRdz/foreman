# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.18"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.18/foreman-darwin-arm64.tar.gz"
      sha256 "f5a2eafd8e98ec6ca70398433a030998c5fd89aaefabbae9b99524f520369e8a"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.18/foreman-darwin-x64.tar.gz"
      sha256 "b9e3e56a251846a8a8ca8e3b7dd8c5c2a47ba3c9e3b7c3b713456684c3b7d9cb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.18/foreman-linux-arm64.tar.gz"
      sha256 "335ef0e0df51a185018fbd19125db835422d4d4df9cdaf5044c1b6c52414d623"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.18/foreman-linux-x64.tar.gz"
      sha256 "e5eb11064598d402f3970e942ca70b17e54c602354bd2838e4d8fd2a77180df7"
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
