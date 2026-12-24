# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.6"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.6/foreman-darwin-arm64.tar.gz"
      sha256 "d9bf0b16c619871c5d3b7119e481124fd3718dec5bbfd06d0d882b28dd226d92"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.6/foreman-darwin-x64.tar.gz"
      sha256 "0d08bac942c3ba97e5008fc1ccd58bc62237cce39a99e9df109267ce2f38b80a"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.6/foreman-linux-arm64.tar.gz"
      sha256 "61250934b8fcf7edbaeb6c6cb62824a73469200fc90980f80ec05a449a91a20b"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.6/foreman-linux-x64.tar.gz"
      sha256 "f75aaaeb6b75f0239e6bd360858bec44bc9b733d00e6972ccd9e40b5fa054d0c"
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
