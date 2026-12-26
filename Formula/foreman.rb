# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.31"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.31/foreman-darwin-arm64.tar.gz"
      sha256 "7a93e23047bb860ec99ddd16cf1f3f2945d1f7f4ef186f2d598b455dd5601cd3"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.31/foreman-darwin-x64.tar.gz"
      sha256 "7a895bbf4e7ff860fcb15153ae0b651983b1f9fd6ac5a3e562cbf004685a17fb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.31/foreman-linux-arm64.tar.gz"
      sha256 "e2b2cf4b1d1c6869828b5961b8ec33465bffb4d458aaaecc56cbf87a6899de22"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.31/foreman-linux-x64.tar.gz"
      sha256 "d336211152c145fecead79ae664c92d6a304828dfd0cd9024245c959cc918687"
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
